/**
 * FirebaseBackend：正式 Firebase（或本機 Emulator）。
 * Web SDK 由官方 CDN（www.gstatic.com/firebasejs/<版本>）動態載入並固定版本；網站不需 npm 安裝 SDK。
 * 只使用公開初始化參數；不含任何服務帳戶金鑰。
 * ⚠ 本檔在開發環境中無法連線 Firebase 實測（見 FIREBASE_INTEGRATION.md「未實測」）。
 */
import type { AttemptRecord, AuditEntry, ClassDoc, CloudBackend, CloudConfig, CloudUser, JoinCodeInfo, Membership, MembershipStatus, ProgressDoc, ReportDoc, ReportResponse, ReportStatus, SaveDoc, SignInResult, TeacherRole, UserDoc, WriteSaveResult } from './types.ts';
import { isInAppBrowser } from './types.ts';

type Any = any;
const iso = (v: Any): string | null => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : typeof v === 'string' ? v : null);
const norm = (o: Any): Any => {
  if (!o || typeof o !== 'object') return o;
  if (typeof o.toDate === 'function') return o.toDate().toISOString();
  if (Array.isArray(o)) return o.map(norm);
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, norm(v)]));
};
const codeOf = (e: Any) => String(e?.code ?? 'unknown').replace(/^firestore\//, '');

/** SDK 模組載入器：網站從官方 CDN 載入；Node 的 Emulator 整合測試改用 npm 的 firebase 套件（同一套程式碼路徑） */
export type SdkLoader = () => Promise<[Any, Any, Any]>;
export const cdnLoader = (version: string): SdkLoader => () => {
  const base = `https://www.gstatic.com/firebasejs/${version}`;
  // 以變數組成網址，避免打包工具把 SDK 打包進來
  const load = (m: string) => import(/* @vite-ignore */ `${base}/${m}`);
  return Promise.all([load('firebase-app.js'), load('firebase-auth.js'), load('firebase-firestore.js')]) as Promise<[Any, Any, Any]>;
};
/** Firestore 離線時 setDoc 會一直等到恢復連線才回應；加上逾時，讓畫面顯示「離線暫存」而不是卡住。
 *  逾時後 SDK 仍會在背景重送；下次同步遇到「已存在」會視為已寫入（ID 固定，不會重複）。 */
const WRITE_TIMEOUT_MS = 15000;
function withTimeout<T>(p: Promise<T>, ms = WRITE_TIMEOUT_MS): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'unavailable' })), ms); })]).finally(() => clearTimeout(t));
}
const isOnline = () => (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine);

export class FirebaseBackend implements CloudBackend {
  readonly kind = 'firebase' as const;
  private cfg: CloudConfig;
  private A: Any; private F: Any; private auth: Any; private db: Any;
  private user: CloudUser | null = null;
  private listeners: ((u: CloudUser | null) => void)[] = [];
  private loader: SdkLoader; private appName?: string;
  constructor(cfg: CloudConfig, opts: { loader?: SdkLoader; appName?: string } = {}) { this.cfg = cfg; this.loader = opts.loader ?? cdnLoader(cfg.sdkVersion); this.appName = opts.appName; }

  async init() {
    let mods: [Any, Any, Any];
    // SDK 載入失敗（學校網路擋 gstatic、離線、廣告阻擋）→ 明確的錯誤代碼，畫面顯示中文說明，不會卡住
    try { mods = await this.loader(); } catch { throw Object.assign(new Error('sdk-load-failed'), { code: 'sdk-load-failed' }); }
    const [appMod, authMod, fsMod] = mods;
    this.A = authMod; this.F = fsMod;
    const app = this.appName ? appMod.initializeApp(this.cfg.firebase, this.appName) : appMod.initializeApp(this.cfg.firebase);
    this.auth = authMod.getAuth(app);
    await authMod.setPersistence(this.auth, authMod.browserLocalPersistence).catch(() => undefined);
    // ignoreUndefinedProperties：存檔與作答紀錄中的選填欄位可能是 undefined，Firestore 預設會整筆拒絕寫入
    this.db = fsMod.initializeFirestore(app, { ignoreUndefinedProperties: true });
    if (this.cfg.emulator) {
      authMod.connectAuthEmulator(this.auth, this.cfg.emulator.authUrl, { disableWarnings: true });
      fsMod.connectFirestoreEmulator(this.db, this.cfg.emulator.firestoreHost, this.cfg.emulator.firestorePort);
    }
    // 整頁登入（redirect）回來時取得結果
    await authMod.getRedirectResult(this.auth).catch(() => undefined);
    await new Promise<void>((resolve) => {
      let first = true;
      authMod.onAuthStateChanged(this.auth, (u: Any) => {
        this.user = u ? { uid: u.uid, email: u.email ?? null, displayName: u.displayName ?? null } : null;
        for (const l of this.listeners) l(this.user);
        if (first) { first = false; resolve(); }
      });
    });
  }
  currentUser() { return this.user; }
  onAuthChange(cb: (u: CloudUser | null) => void) { this.listeners.push(cb); }

  /** 整頁登入（redirect）只有在網站網域＝authDomain 時才可靠。GitHub Pages（jhujhu-gu.github.io）≠ econoria.firebaseapp.com，
   *  Safari 16.1+、Firefox 109+、Chrome M115+ 封鎖第三方儲存後 redirect 會「回來卻沒登入」→ 一律改用彈出視窗。 */
  redirectSupported(): boolean {
    if (this.cfg.emulator) return true;
    return typeof location !== 'undefined' && location.hostname === this.cfg.firebase.authDomain;
  }
  async signIn(mode: 'popup' | 'redirect' = 'popup'): Promise<SignInResult> {
    if (typeof navigator !== 'undefined' && isInAppBrowser(navigator.userAgent)) return { ok: false, code: 'in-app-browser', message: '' };
    if (mode === 'redirect' && !this.redirectSupported()) mode = 'popup';
    const provider = new this.A.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      if (mode === 'redirect') { await this.A.signInWithRedirect(this.auth, provider); return { ok: false, code: 'redirecting', message: '', redirecting: true }; }
      const r = await this.A.signInWithPopup(this.auth, provider);
      return { ok: true, user: { uid: r.user.uid, email: r.user.email ?? null, displayName: r.user.displayName ?? null } };
    } catch (e: Any) {
      const code = String(e?.code ?? 'auth/internal-error');
      // 彈出視窗被擋：網域相同時才改用整頁登入；否則請使用者允許彈出視窗後再按一次
      if (mode === 'popup' && this.redirectSupported() && ['auth/popup-blocked', 'auth/operation-not-supported-in-environment'].includes(code)) return this.signIn('redirect');
      return { ok: false, code, message: String(e?.message ?? '') };
    }
  }
  async signOut() { await this.A.signOut(this.auth); }
  /** 只在 Emulator 可用：以假的 Google 身分登入（Auth Emulator 接受未簽章的 id_token），供自動化整合測試。正式環境一律拒絕。 */
  async signInForEmulatorTest(sub: string, email: string): Promise<CloudUser> {
    if (!this.cfg.emulator) throw Object.assign(new Error('emulator-only'), { code: 'permission-denied' });
    const cred = this.A.GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true }));
    const r = await this.A.signInWithCredential(this.auth, cred);
    this.user = { uid: r.user.uid, email: r.user.email ?? null, displayName: r.user.displayName ?? null };
    return this.user;
  }
  /** 只在 Emulator 可用：模擬斷線／恢復連線（整合測試「網路中斷後恢復」） */
  async setNetworkForTest(on: boolean) { if (!this.cfg.emulator) return; await (on ? this.F.enableNetwork(this.db) : this.F.disableNetwork(this.db)); }
  /** 測試用：釋放連線（Node 測試結束時呼叫） */
  async dispose() { try { await this.F.terminate(this.db); } catch { /* ignore */ } }

  private d(path: string, ...rest: string[]) { return this.F.doc(this.db, path, ...rest); }
  private async get(path: string, ...rest: string[]) { const s = await this.F.getDoc(this.d(path, ...rest)); return s.exists() ? norm(s.data()) : null; }

  async getUserDoc(uid: string) { return (await this.get('users', uid)) as UserDoc | null; }
  async setUserDoc(uid: string, data: UserDoc, opts: { create: boolean }) {
    const ts = this.F.serverTimestamp();
    const payload: Any = { ...data, lastLoginAt: ts };
    if (data.privacyAckAt === 'now') payload.privacyAckAt = ts;
    if (opts.create) payload.createdAt = ts; else delete payload.createdAt;
    await this.F.setDoc(this.d('users', uid), payload, { merge: true });
  }
  async lookupJoinCode(code: string): Promise<JoinCodeInfo | null> {
    const c = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{8,16}$/.test(c)) return null;
    try { const d = await this.get('joinCodes', c); return d ? { code: c, ...d } : null; } catch { return null; }
  }
  async requestJoin(uid: string, m: { classId: string; code: string; seatNo: number; realName: string; nickname: string }, existing: boolean) {
    const ref = this.d('memberships', `${m.classId}_${uid}`);
    const data = { uid, classId: m.classId, code: m.code, seatNo: m.seatNo, realName: m.realName, nickname: m.nickname, status: 'pending', requestedAt: this.F.serverTimestamp() };
    if (existing) { const { uid: _u, classId: _c, ...rest } = data; await this.F.updateDoc(ref, rest); } else await this.F.setDoc(ref, data);
  }
  async getMembership(classId: string, uid: string) { const d = await this.get('memberships', `${classId}_${uid}`); return d ? ({ id: `${classId}_${uid}`, ...d } as Membership) : null; }
  async getSave(uid: string) { return (await this.get('playerSaves', uid)) as SaveDoc | null; }

  /** 樂觀鎖：交易中確認雲端 rev＝expectedRev 才寫入 rev＋1；規則也會強制 rev 連續 */
  async writeSave(uid: string, doc: Omit<SaveDoc, 'updatedAt' | 'rev'>, expectedRev: number): Promise<WriteSaveResult> {
    const ref = this.d('playerSaves', uid);
    try {
      return await this.F.runTransaction(this.db, async (tx: Any) => {
        const cur = await tx.get(ref);
        const curRev = cur.exists() ? cur.data().rev : 0;
        if (curRev !== expectedRev) return { ok: false, conflict: true, remote: cur.exists() ? norm(cur.data()) : null } as WriteSaveResult;
        tx.set(ref, { ...doc, uid, rev: expectedRev + 1, updatedAt: this.F.serverTimestamp() });
        return { ok: true, rev: expectedRev + 1 } as WriteSaveResult;
      });
    } catch (e: Any) {
      const c = codeOf(e);
      return { ok: false, conflict: false, offline: c === 'unavailable' || c === 'resource-exhausted' || !isOnline(), error: c };
    }
  }
  async backupSave(uid: string, data: unknown, rev: number, reason: string, deviceId: string) {
    await this.F.setDoc(this.F.doc(this.F.collection(this.db, 'playerSaves', uid, 'backups')), { reason, rev, data, deviceId, at: this.F.serverTimestamp() });
  }
  async writeAttempts(records: AttemptRecord[]) {
    const written: string[] = [], failed: { id: string; error: string }[] = [];
    for (const r of records) {
      const { id, serverTime: _s, ...data } = r;
      try { await withTimeout(this.F.setDoc(this.d('attempts', id), { ...data, serverTime: this.F.serverTimestamp() })); written.push(id); }
      catch (e: Any) {
        // 已存在的事件不能覆寫（規則拒絕）→ 讀得到就視為已同步（去重）
        if (codeOf(e) === 'unavailable') { failed.push({ id, error: 'unavailable' }); for (const rest of records.slice(records.indexOf(r) + 1)) failed.push({ id: rest.id, error: 'unavailable' }); break; }
        try { const ex = await this.F.getDoc(this.d('attempts', id)); if (ex.exists()) { written.push(id); continue; } } catch { /* ignore */ }
        failed.push({ id, error: codeOf(e) });
      }
    }
    return { written, failed };
  }
  async writeProgress(p: ProgressDoc) { await withTimeout(this.F.setDoc(this.d('learningProgress', p.uid), { ...p, updatedAt: this.F.serverTimestamp() })); }
  /** 回報 ID＝<uid>_<本次回報代碼>：重送（網路不穩、連按）不會產生重複回報；已存在就視為成功 */
  async createReport(r: Omit<ReportDoc, 'id' | 'status' | 'createdAt'>, reportKey: string) {
    const id = `${r.uid}_${reportKey}`;
    const ref = this.d('reports', id);
    try { await withTimeout(this.F.setDoc(ref, { uid: r.uid, classId: r.classId, category: r.category, message: r.message, context: r.context, status: 'pending', createdAt: this.F.serverTimestamp(), appVersion: r.appVersion, nickname: r.nickname })); }
    catch (e: Any) {
      if (codeOf(e) !== 'unavailable') { try { const ex = await this.F.getDoc(ref); if (ex.exists()) return id; } catch { /* ignore */ } }
      throw e;
    }
    return id;
  }
  private async list(q: Any) { const s = await this.F.getDocs(q); return s.docs.map((d: Any) => ({ id: d.id, ...norm(d.data()) })); }
  async listMyReports(uid: string) {
    const F = this.F;
    return (await this.list(F.query(F.collection(this.db, 'reports'), F.where('uid', '==', uid), F.orderBy('createdAt', 'desc'), F.limit(50)))) as ReportDoc[];
  }
  async listResponses(reportId: string) {
    const F = this.F;
    return (await this.list(F.query(F.collection(this.db, 'reports', reportId, 'responses'), F.orderBy('at', 'asc'), F.limit(20)))) as ReportResponse[];
  }
  // ---------- 教師 ----------
  async getTeacherRole(uid: string) { try { return (await this.get('teacherRoles', uid)) as TeacherRole | null; } catch { return null; } }
  async listMyClasses(uid: string) {
    const F = this.F;
    return (await this.list(F.query(F.collection(this.db, 'classes'), F.where('teacherUids', 'array-contains', uid)))) as ClassDoc[];
  }
  async createClass(uid: string, c: { name: string; schoolYear: number; semester: number }) {
    const ref = this.F.doc(this.F.collection(this.db, 'classes'));
    const ts = this.F.serverTimestamp();
    await this.F.setDoc(ref, { ...c, teacherUids: [uid], archived: false, createdAt: ts, updatedAt: ts, createdBy: uid });
    return ref.id as string;
  }
  async updateClass(classId: string, patch: Any) { await this.F.updateDoc(this.d('classes', classId), { ...patch, updatedAt: this.F.serverTimestamp() }); }
  async setJoinCode(code: string, data: Any) { await this.F.setDoc(this.d('joinCodes', code), { ...data, createdAt: this.F.serverTimestamp(), expiresAt: null }); }
  async updateJoinCode(code: string, patch: Any) { await this.F.updateDoc(this.d('joinCodes', code), patch); }
  async listMemberships(classId: string) {
    const F = this.F;
    return (await this.list(F.query(F.collection(this.db, 'memberships'), F.where('classId', '==', classId), F.limit(200)))) as Membership[];
  }
  /** 核准／更正座號：同一批次寫入 membership 與座號文件；座號文件已存在（他人佔用）時整批失敗 */
  async reviewMembership(m: Membership, patch: { status: MembershipStatus; seatNo?: number; realName?: string; teacherNote?: string }, teacherUid: string) {
    const F = this.F;
    const seat = patch.seatNo ?? m.seatNo;
    try {
      await F.runTransaction(this.db, async (tx: Any) => {
        const mref = this.d('memberships', m.id);
        const newSeat = this.d('classes', m.classId, 'seats', String(seat));
        const oldSeat = this.d('classes', m.classId, 'seats', String(m.seatNo));
        if (patch.status === 'active') {
          const s = await tx.get(newSeat);
          if (s.exists() && s.data().uid !== m.uid) throw Object.assign(new Error('seat-taken'), { code: 'seat-taken' });
          if (m.status === 'active' && seat !== m.seatNo) tx.delete(oldSeat);
          if (!s.exists()) tx.set(newSeat, { uid: m.uid, membershipId: m.id, at: F.serverTimestamp() });
        } else if (m.status === 'active') tx.delete(oldSeat);
        tx.update(mref, { status: patch.status, seatNo: seat, realName: patch.realName ?? m.realName, ...(patch.teacherNote != null ? { teacherNote: patch.teacherNote } : {}), reviewedBy: teacherUid, reviewedAt: F.serverTimestamp() });
      });
      return { ok: true as const };
    } catch (e: Any) { return { ok: false as const, error: e?.code === 'seat-taken' || e?.message === 'seat-taken' ? 'seat-taken' : codeOf(e) }; }
  }
  async listProgress(classId: string) {
    const F = this.F;
    return (await this.list(F.query(F.collection(this.db, 'learningProgress'), F.where('classId', '==', classId), F.limit(200)))) as ProgressDoc[];
  }
  private cursors = new Map<string, Any>();
  async listAttempts(classId: string, opts: { uid?: string; limit: number; after?: string | null }) {
    const F = this.F;
    const cons: Any[] = [F.where('classId', '==', classId)];
    if (opts.uid) cons.push(F.where('uid', '==', opts.uid));
    cons.push(F.orderBy('serverTime', 'desc'), F.limit(opts.limit));
    if (opts.after && this.cursors.has(opts.after)) cons.push(F.startAfter(this.cursors.get(opts.after)));
    const s = await F.getDocs(F.query(F.collection(this.db, 'attempts'), ...cons));
    const items = s.docs.map((d: Any) => ({ id: d.id, ...norm(d.data()) })) as AttemptRecord[];
    let next: string | null = null;
    if (s.docs.length === opts.limit) { next = `${classId}:${opts.uid ?? ''}:${Date.now()}`; this.cursors.set(next, s.docs[s.docs.length - 1]); }
    return { items, next };
  }
  async listClassReports(classId: string) {
    const F = this.F;
    return (await this.list(F.query(F.collection(this.db, 'reports'), F.where('classId', '==', classId), F.orderBy('createdAt', 'desc'), F.limit(200)))) as ReportDoc[];
  }
  async updateReport(id: string, patch: { status: ReportStatus; teacherNote?: string; needsCompensation?: boolean; erratumProposal?: string }, teacherUid: string) {
    await this.F.updateDoc(this.d('reports', id), { ...patch, handledBy: teacherUid, updatedAt: this.F.serverTimestamp() });
  }
  async respondReport(id: string, message: string, teacherUid: string) {
    await this.F.setDoc(this.F.doc(this.F.collection(this.db, 'reports', id, 'responses')), { message, by: teacherUid, at: this.F.serverTimestamp() });
  }
  async audit(teacherUid: string, e: AuditEntry) {
    await this.F.setDoc(this.F.doc(this.F.collection(this.db, 'auditLogs')), { actorUid: teacherUid, action: e.action, classId: e.classId, target: e.target, detail: e.detail, at: this.F.serverTimestamp() });
  }
}
export { iso };
