/**
 * MockBackend：本機模擬雲端（存在這個瀏覽器的 localStorage），只供介面流程測試與教師離線展示。
 * ⚠ 這不是 Firebase，也不能證明安全規則有效；真正的安全性由 firebase/firestore.rules 與 Emulator 測試驗證。
 * 為了讓流程測試有意義，這裡仿照規則做了相同的權限檢查（rev 樂觀鎖、成員審核、作答事件只能新增、回報權限…）。
 * 只在教師測試版以 ?cloud=mock 啟用；公開（學生）版不會啟用。
 */
import type { AttemptRecord, AuditEntry, ClassDoc, CloudBackend, CloudUser, JoinCodeInfo, Membership, MembershipStatus, ProgressDoc, ReportDoc, ReportResponse, ReportStatus, SaveDoc, SignInResult, TeacherRole, UserDoc, WriteSaveResult } from './types.ts';

const KEY = 'econoria.mock-cloud';
interface Store {
  users: Record<string, UserDoc>; roles: Record<string, TeacherRole>; classes: Record<string, ClassDoc>; seats: Record<string, { uid: string; membershipId: string }>;
  joinCodes: Record<string, JoinCodeInfo & { createdBy: string }>; memberships: Record<string, Membership>; saves: Record<string, SaveDoc>;
  backups: { uid: string; reason: string; rev: number; data: unknown; at: string }[]; attempts: Record<string, AttemptRecord>; progress: Record<string, ProgressDoc>;
  reports: Record<string, ReportDoc>; responses: Record<string, ReportResponse[]>; audit: { actorUid: string; action: string; classId: string | null; target: string; at: string }[]; seq: number;
}
export const MOCK_ACCOUNTS: Record<string, CloudUser> = {
  'mock-student-1': { uid: 'mock-student-1', email: 'student1@example.test', displayName: '測試學生一' },
  'mock-student-2': { uid: 'mock-student-2', email: 'student2@example.test', displayName: '測試學生二' },
  'mock-teacher-1': { uid: 'mock-teacher-1', email: 'teacher1@example.test', displayName: '測試教師一' },
  'mock-teacher-2': { uid: 'mock-teacher-2', email: 'teacher2@example.test', displayName: '測試教師二' },
};
const empty = (): Store => ({ users: {}, roles: { 'mock-teacher-1': { role: 'teacher', active: true }, 'mock-teacher-2': { role: 'teacher', active: true } }, classes: {}, seats: {}, joinCodes: {}, memberships: {}, saves: {}, backups: [], attempts: {}, progress: {}, reports: {}, responses: {}, audit: [], seq: 0 });
const denied = () => Object.assign(new Error('permission-denied'), { code: 'permission-denied' });
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** 模擬雲端專用：登入前選擇要扮演的測試帳號（只在 ?cloud=mock 顯示） */
export function mockAccountPicker(defaultUid: string): HTMLElement {
  const cur = localStorage.getItem(KEY + '.nextUser') || defaultUid;
  const sel = document.createElement('select'); sel.className = 'field'; sel.setAttribute('data-testid', 'mock-account'); sel.setAttribute('aria-label', '模擬帳號');
  for (const u of Object.values(MOCK_ACCOUNTS)) { const o = document.createElement('option'); o.value = u.uid; o.textContent = u.displayName ?? u.uid; o.selected = u.uid === cur; sel.append(o); }
  localStorage.setItem(KEY + '.nextUser', cur);
  sel.addEventListener('change', () => localStorage.setItem(KEY + '.nextUser', sel.value));
  const wrap = document.createElement('p'); wrap.className = 'banner warn small';
  wrap.append('模擬雲端（非 Firebase，資料只存在這個瀏覽器）：扮演 ', sel);
  return wrap;
}

export class MockBackend implements CloudBackend {
  readonly kind = 'mock' as const;
  private user: CloudUser | null = null;
  private listeners: ((u: CloudUser | null) => void)[] = [];
  /** 登入狀態依頁面分開（遊戲頁／教師管理中心），同一個瀏覽器可以一邊扮演學生、一邊扮演教師 */
  private readonly sessionKey = KEY + '.session' + (typeof location !== 'undefined' && /teacher\.html$/.test(location.pathname) ? '.teacher' : '');
  private load(): Store { try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return empty(); } }
  private save(s: Store) { localStorage.setItem(KEY, JSON.stringify(s)); }
  private tx<T>(fn: (s: Store) => T): T {
    if (localStorage.getItem(KEY + '.offline') === '1') throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
    const s = this.load(); const r = fn(s); this.save(s); return r;
  }
  private now() { return new Date().toISOString(); }
  private me() { if (!this.user) throw denied(); return this.user.uid; }
  private isTeacher(s: Store) { const r = this.user && s.roles[this.user.uid]; return !!r && r.active; }
  private isClassTeacher(s: Store, classId: string) { return this.isTeacher(s) && !!s.classes[classId]?.teacherUids.includes(this.user!.uid); }
  private isActive(s: Store, classId: string) { return s.memberships[`${classId}_${this.me()}`]?.status === 'active'; }

  async init() { const u = localStorage.getItem(this.sessionKey); this.user = u ? MOCK_ACCOUNTS[u] ?? null : null; }
  currentUser() { return this.user; }
  onAuthChange(cb: (u: CloudUser | null) => void) { this.listeners.push(cb); }
  async signIn(): Promise<SignInResult> {
    const want = localStorage.getItem(KEY + '.nextUser') || 'mock-student-1';
    const u = MOCK_ACCOUNTS[want];
    if (!u) return { ok: false, code: 'auth/internal-error', message: '' };
    this.user = u; localStorage.setItem(this.sessionKey, u.uid);
    for (const l of this.listeners) l(u);
    return { ok: true, user: u };
  }
  async signOut() { this.user = null; localStorage.removeItem(this.sessionKey); for (const l of this.listeners) l(null); }

  async getUserDoc(uid: string) { return this.tx((s) => { if (uid !== this.me()) throw denied(); return s.users[uid] ? clone(s.users[uid]) : null; }); }
  async setUserDoc(uid: string, data: UserDoc, opts: { create: boolean }) {
    this.tx((s) => {
      if (uid !== this.me()) throw denied();
      if ('role' in (data as any)) throw denied();
      if (data.activeClassId && !s.memberships[`${data.activeClassId}_${uid}`]) throw denied();
      const cur = s.users[uid] ?? {};
      s.users[uid] = { ...cur, ...data, ...(data.privacyAckAt === 'now' ? { privacyAckAt: this.now() } : {}), lastLoginAt: this.now(), ...(opts.create ? { createdAt: this.now() } : {}) };
    });
  }
  async lookupJoinCode(code: string) { return this.tx((s) => { this.me(); const c = s.joinCodes[code.trim().toUpperCase()]; return c ? clone(c) : null; }); }
  async requestJoin(uid: string, m: { classId: string; code: string; seatNo: number; realName: string; nickname: string }) {
    this.tx((s) => {
      if (uid !== this.me()) throw denied();
      const jc = s.joinCodes[m.code];
      if (!jc || !jc.active || jc.classId !== m.classId) throw denied();
      if (!(Number.isInteger(m.seatNo) && m.seatNo >= 1 && m.seatNo <= 99) || !m.realName.trim() || m.realName.length > 20) throw denied();
      const id = `${m.classId}_${uid}`;
      const cur = s.memberships[id];
      if (cur && !['pending', 'rejected'].includes(cur.status)) throw denied();
      s.memberships[id] = { id, uid, classId: m.classId, code: m.code, seatNo: m.seatNo, realName: m.realName, nickname: m.nickname, status: 'pending', requestedAt: this.now() };
    });
  }
  async getMembership(classId: string, uid: string) { return this.tx((s) => { const m = s.memberships[`${classId}_${uid}`]; if (m && m.uid !== this.me() && !this.isClassTeacher(s, classId)) throw denied(); return m ? clone(m) : null; }); }
  async getSave(uid: string) { return this.tx((s) => { if (uid !== this.me()) throw denied(); return s.saves[uid] ? clone(s.saves[uid]) : null; }); }
  async writeSave(uid: string, doc: Omit<SaveDoc, 'updatedAt' | 'rev'>, expectedRev: number): Promise<WriteSaveResult> {
    try {
      return this.tx((s) => {
        if (uid !== this.me()) throw denied();
        const cur = s.saves[uid];
        if ((cur?.rev ?? 0) !== expectedRev) return { ok: false, conflict: true, remote: cur ? clone(cur) : null };
        s.saves[uid] = { ...clone(doc), uid, rev: expectedRev + 1, updatedAt: this.now() };
        return { ok: true, rev: expectedRev + 1 };
      });
    } catch (e: any) { return { ok: false, conflict: false, offline: e?.code === 'unavailable', error: e?.code ?? 'unknown' }; }
  }
  async backupSave(uid: string, data: unknown, rev: number, reason: string) { this.tx((s) => { if (uid !== this.me()) throw denied(); s.backups.push({ uid, reason, rev, data: clone(data), at: this.now() }); }); }
  async writeAttempts(records: AttemptRecord[]) {
    const written: string[] = [], failed: { id: string; error: string }[] = [];
    for (const r of records) {
      try {
        this.tx((s) => {
          if (r.uid !== this.me() || r.id.split('_')[0] !== r.uid || r.poolKind !== 'official' || r.trust !== 'client' || !this.isActive(s, r.classId)) throw denied();
          if (s.attempts[r.id]) return; // 已存在＝已同步（不覆寫）
          s.attempts[r.id] = { ...clone(r), serverTime: this.now() };
        });
        written.push(r.id);
      } catch (e: any) { failed.push({ id: r.id, error: e?.code ?? 'unknown' }); }
    }
    return { written, failed };
  }
  async writeProgress(p: ProgressDoc) { this.tx((s) => { if (p.uid !== this.me() || !this.isActive(s, p.classId)) throw denied(); s.progress[p.uid] = { ...clone(p), updatedAt: this.now() }; }); }
  async createReport(r: Omit<ReportDoc, 'id' | 'status' | 'createdAt'>, reportKey: string) {
    return this.tx((s) => {
      if (r.uid !== this.me() || !this.isActive(s, r.classId) || !r.message.trim()) throw denied();
      const id = `${r.uid}_${reportKey}`;
      if (s.reports[id]) return id; // 重送：已存在就視為成功（不重複）
      s.reports[id] = { ...clone(r), id, status: 'pending', createdAt: this.now() };
      return id;
    });
  }
  async listMyReports(uid: string) { return this.tx((s) => { if (uid !== this.me()) throw denied(); return Object.values(s.reports).filter((r) => r.uid === uid).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(clone); }); }
  async listResponses(id: string) { return this.tx((s) => { const r = s.reports[id]; if (!r || (r.uid !== this.me() && !this.isClassTeacher(s, r.classId))) throw denied(); return clone(s.responses[id] ?? []); }); }
  // ---------- 教師 ----------
  async getTeacherRole(uid: string) { return this.tx((s) => { if (uid !== this.me()) throw denied(); return s.roles[uid] ? clone(s.roles[uid]) : null; }); }
  async listMyClasses(uid: string) { return this.tx((s) => { if (uid !== this.me() || !this.isTeacher(s)) throw denied(); return Object.values(s.classes).filter((c) => c.teacherUids.includes(uid)).map(clone); }); }
  async createClass(uid: string, c: { name: string; schoolYear: number; semester: number }) {
    return this.tx((s) => { if (uid !== this.me() || !this.isTeacher(s)) throw denied(); s.seq += 1; const id = `class-${s.seq}`; s.classes[id] = { id, ...c, teacherUids: [uid], archived: false, createdAt: this.now(), updatedAt: this.now(), createdBy: uid }; return id; });
  }
  async updateClass(classId: string, patch: Partial<ClassDoc>) { this.tx((s) => { if (!this.isClassTeacher(s, classId) || 'teacherUids' in patch) throw denied(); Object.assign(s.classes[classId], patch, { updatedAt: this.now() }); }); }
  async setJoinCode(code: string, data: { classId: string; className: string; schoolYear: number; semester: number; active: boolean; createdBy: string }) {
    this.tx((s) => { if (!this.isClassTeacher(s, data.classId) || !/^[A-Z0-9]{8,16}$/.test(code) || s.joinCodes[code]) throw denied(); s.joinCodes[code] = { code, ...data, expiresAt: null }; });
  }
  async updateJoinCode(code: string, patch: { active?: boolean; className?: string }) { this.tx((s) => { const c = s.joinCodes[code]; if (!c || !this.isClassTeacher(s, c.classId)) throw denied(); Object.assign(c, patch); }); }
  async listMemberships(classId: string) { return this.tx((s) => { if (!this.isClassTeacher(s, classId)) throw denied(); return Object.values(s.memberships).filter((m) => m.classId === classId).map(clone); }); }
  async reviewMembership(m: Membership, patch: { status: MembershipStatus; seatNo?: number; realName?: string; teacherNote?: string }, teacherUid: string) {
    try {
      this.tx((s) => {
        if (!this.isClassTeacher(s, m.classId) || teacherUid !== this.me()) throw denied();
        const cur = s.memberships[m.id];
        const seat = patch.seatNo ?? cur.seatNo;
        const sk = `${m.classId}/${seat}`, oldK = `${m.classId}/${cur.seatNo}`;
        if (patch.status === 'active') {
          if (s.seats[sk] && s.seats[sk].uid !== m.uid) throw Object.assign(new Error('seat-taken'), { code: 'seat-taken' });
          if (cur.status === 'active' && seat !== cur.seatNo) delete s.seats[oldK];
          s.seats[sk] = { uid: m.uid, membershipId: m.id };
        } else if (cur.status === 'active') delete s.seats[oldK];
        Object.assign(cur, { status: patch.status, seatNo: seat, realName: patch.realName ?? cur.realName, ...(patch.teacherNote != null ? { teacherNote: patch.teacherNote } : {}), reviewedBy: teacherUid, reviewedAt: this.now() });
      });
      return { ok: true as const };
    } catch (e: any) { return { ok: false as const, error: e?.code ?? 'unknown' }; }
  }
  async listProgress(classId: string) { return this.tx((s) => { if (!this.isClassTeacher(s, classId)) throw denied(); return Object.values(s.progress).filter((p) => p.classId === classId).map(clone); }); }
  async listAttempts(classId: string, opts: { uid?: string; limit: number; after?: string | null }) {
    return this.tx((s) => {
      if (!this.isClassTeacher(s, classId)) throw denied();
      const all = Object.values(s.attempts).filter((a) => a.classId === classId && (!opts.uid || a.uid === opts.uid)).sort((a, b) => String(b.serverTime).localeCompare(String(a.serverTime)));
      const start = opts.after ? Number(opts.after) : 0;
      const items = all.slice(start, start + opts.limit).map(clone);
      return { items, next: start + opts.limit < all.length ? String(start + opts.limit) : null };
    });
  }
  async listClassReports(classId: string) { return this.tx((s) => { if (!this.isClassTeacher(s, classId)) throw denied(); return Object.values(s.reports).filter((r) => r.classId === classId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(clone); }); }
  async updateReport(id: string, patch: { status: ReportStatus; teacherNote?: string; needsCompensation?: boolean; erratumProposal?: string }, teacherUid: string) {
    this.tx((s) => { const r = s.reports[id]; if (!r || !this.isClassTeacher(s, r.classId)) throw denied(); Object.assign(r, patch, { handledBy: teacherUid, updatedAt: this.now() }); });
  }
  async respondReport(id: string, message: string, teacherUid: string) {
    this.tx((s) => { const r = s.reports[id]; if (!r || !this.isClassTeacher(s, r.classId)) throw denied(); (s.responses[id] ??= []).push({ id: `x${(s.responses[id]?.length ?? 0) + 1}`, message, by: teacherUid, at: this.now() }); });
  }
  async audit(teacherUid: string, e: AuditEntry) { this.tx((s) => { if (!this.isTeacher(s) || teacherUid !== this.me()) throw denied(); s.audit.push({ actorUid: teacherUid, action: e.action, classId: e.classId, target: e.target, at: this.now() }); }); }
}
