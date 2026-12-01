/**
 * CloudSession：雲端登入、班級成員狀態、雲端存檔同步、作答事件上傳。
 * 同步規則（詳見 docs/CLOUD_SAVE_MIGRATION.md）：
 *  - 本機只是快取：依帳號分開存放（econoria.cloud.<uid>.*），登出時清除；切換帳號不會讀到前一位玩家。
 *  - 雲端存檔以 rev 樂觀鎖：寫入時雲端 rev 必須等於本機 baseRev，否則＝衝突（不自動覆蓋、不自動合併資產）。
 *  - 衝突：兩份都保留（被捨棄的那份寫入 backups），由玩家選擇；學習作答紀錄另存在 attempts，不會因選擇而遺失。
 *  - 作答事件以「uid_戰鬥ID:題目ID」為唯一 ID，重送不會重複；只上傳正式題池。
 *  - 寫入時機：戰鬥結束、購買、重要劇情、閒置 N 秒後（debounce），不會每次點擊都寫入。
 */
import type { SaveData } from '../store/save.ts';
import { migrate, SAVE_VERSION } from '../store/save.ts';
import type { AttemptEvent } from '../engine/game.ts';
import type { AttemptRecord, CloudBackend, CloudConfig, CloudUser, Membership, ProgressDoc, ProgressSummary, SaveDoc, UserDoc } from './types.ts';

export type SyncStatus = 'signed-out' | 'synced' | 'syncing' | 'offline' | 'error' | 'conflict' | 'pending-local';
export const SYNC_LABEL: Record<SyncStatus, string> = {
  'signed-out': '未登入', synced: '已同步', syncing: '同步中', offline: '離線暫存', error: '同步失敗', conflict: '存檔衝突待處理', 'pending-local': '等待同步',
};
export type Stage = 'signed-out' | 'need-privacy' | 'need-join' | 'pending' | 'rejected' | 'removed' | 'ready';

interface Cache { uid: string; baseRev: number; dirty: boolean; data: SaveData | null; savedAt: string }

/** 雲端只存精簡存檔：作答明細另存 attempts 集合；進行中戰鬥與最近 30 場保留 */
export function compactSave(s: SaveData): SaveData {
  const encs = Object.values(s.encounters).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const keep = new Set([...(s.activeEncounterId ? [s.activeEncounterId] : []), ...encs.slice(0, 30).map((e) => e.id)]);
  return { ...s, attempts: [], encounters: Object.fromEntries(Object.entries(s.encounters).filter(([id]) => keep.has(id))), itemLog: s.itemLog.slice(-50) };
}
/** 訪客存檔能否匯入正式雲端：不得含教師測試題或私人審閱題的進度 */
export function guestImportable(s: SaveData): { ok: boolean; reason: string } {
  const bad = Object.keys(s.ledger.events).some((k) => /:(demo|review)$/.test(k)) || s.attempts.some((a) => a.mode !== 'official')
    || Object.values(s.encounters).some((e) => e.poolKind !== 'official') || Object.keys(s.shards ?? {}).some((k) => !k.endsWith(':official'));
  if (bad) return { ok: false, reason: '這份本機存檔含有教師測試題或審閱題的進度，不能匯入正式學習紀錄。' };
  if (!s.profile) return { ok: false, reason: '本機沒有可匯入的進度。' };
  return { ok: true, reason: '' };
}

export class CloudSession {
  readonly backend: CloudBackend;
  readonly cfg: CloudConfig;
  private appVersion: string; private seasonId: string;
  user: CloudUser | null = null;
  userDoc: UserDoc | null = null;
  membership: Membership | null = null;
  status: SyncStatus = 'signed-out';
  lastError = '';
  conflictRemote: SaveDoc | null = null;
  baseRev = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pushing: Promise<boolean> | null = null;
  private listeners: (() => void)[] = [];
  readonly deviceId: string;

  constructor(backend: CloudBackend, cfg: CloudConfig, appVersion: string, seasonId: string) {
    this.backend = backend; this.cfg = cfg; this.appVersion = appVersion; this.seasonId = seasonId;
    let d = ''; try { d = localStorage.getItem('econoria.device') ?? ''; if (!d) { d = 'dev-' + Math.random().toString(36).slice(2, 10); localStorage.setItem('econoria.device', d); } } catch { d = 'dev-volatile'; }
    this.deviceId = d;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => { if (this.user && this.status !== 'conflict') void this.push(); });
      window.addEventListener('offline', () => { if (this.user && this.status !== 'conflict') this.setStatus('offline'); });
    }
  }
  onChange(cb: () => void) { this.listeners.push(cb); }
  private setStatus(s: SyncStatus, err = '') { this.status = s; this.lastError = err; for (const l of this.listeners) l(); }
  private key(kind: string) { return `econoria.cloud.${this.user!.uid}.${kind}`; }
  private readCache(): Cache | null { try { const c = JSON.parse(localStorage.getItem(this.key('save')) ?? 'null'); return c && c.uid === this.user!.uid ? c : null; } catch { return null; } }
  private writeCache(c: Cache) { try { localStorage.setItem(this.key('save'), JSON.stringify(c)); return true; } catch { return false; } }
  private outbox(): AttemptRecord[] { try { return JSON.parse(localStorage.getItem(this.key('outbox')) ?? '[]'); } catch { return []; } }
  private setOutbox(o: AttemptRecord[]) { try { localStorage.setItem(this.key('outbox'), JSON.stringify(o)); } catch { /* ignore */ } }
  pendingAttempts() { return this.user ? this.outbox().length : 0; }
  hasUnsynced() { return !!this.user && (!!this.readCache()?.dirty || this.outbox().length > 0); }

  /** 登入後判斷目前流程階段 */
  async bootstrap(): Promise<Stage> {
    this.user = this.backend.currentUser();
    if (!this.user) { this.setStatus('signed-out'); return 'signed-out'; }
    try {
      this.userDoc = await this.backend.getUserDoc(this.user.uid);
      if (!this.userDoc?.privacyAckAt) return 'need-privacy';
      if (!this.userDoc.activeClassId) return 'need-join';
      this.membership = await this.backend.getMembership(this.userDoc.activeClassId, this.user.uid);
      if (!this.membership) return 'need-join';
      if (this.membership.status === 'active') return 'ready';
      return this.membership.status === 'pending' ? 'pending' : this.membership.status;
    } catch (e: any) {
      // 離線：有本機快取的成員狀態就先用快取繼續
      const m = (() => { try { return JSON.parse(localStorage.getItem(this.key('membership')) ?? 'null'); } catch { return null; } })();
      if (m?.status === 'active') { this.membership = m; this.setStatus('offline'); return 'ready'; }
      this.setStatus('error', e?.code ?? 'unknown'); throw e;
    }
  }
  rememberMembership() { if (this.user && this.membership) try { localStorage.setItem(this.key('membership'), JSON.stringify(this.membership)); } catch { /* ignore */ } }

  async ackPrivacy() { await this.backend.setUserDoc(this.user!.uid, { privacyAckAt: 'now', appVersion: this.appVersion }, { create: !this.userDoc }); this.userDoc = { ...(this.userDoc ?? {}), privacyAckAt: new Date().toISOString() }; }
  async join(info: { classId: string; code: string; seatNo: number; realName: string; nickname: string }) {
    const existing = await this.backend.getMembership(info.classId, this.user!.uid);
    await this.backend.requestJoin(this.user!.uid, info, !!existing);
    await this.backend.setUserDoc(this.user!.uid, { activeClassId: info.classId }, { create: false });
    this.userDoc = { ...(this.userDoc ?? {}), activeClassId: info.classId };
  }

  /** 讀取雲端存檔並與本機快取比對 */
  async loadSave(): Promise<{ save: SaveData | null; notice: string }> {
    const local = this.readCache();
    let remote: SaveDoc | null = null;
    try { remote = await this.backend.getSave(this.user!.uid); }
    catch {
      if (local?.data) { this.baseRev = local.baseRev; this.setStatus('offline'); return { save: migrate(local.data).data, notice: '目前離線：先使用這台裝置上的存檔，恢復連線後會自動同步。' }; }
      this.setStatus('error', 'offline'); throw Object.assign(new Error('offline'), { code: 'unavailable' });
    }
    if (!remote) {
      if (local?.data && local.baseRev === 0) { this.baseRev = 0; this.setStatus('pending-local'); return { save: migrate(local.data).data, notice: '' }; }
      this.baseRev = 0; this.setStatus('synced'); return { save: null, notice: '' };
    }
    if (local?.dirty && local.data) {
      if (local.baseRev === remote.rev) { this.baseRev = local.baseRev; this.setStatus('pending-local'); return { save: migrate(local.data).data, notice: '這台裝置有尚未同步的進度，正在上傳。' }; }
      // 本機有改動、雲端也被別的裝置更新 → 衝突（不自動覆蓋）
      this.baseRev = local.baseRev; this.conflictRemote = remote; this.setStatus('conflict');
      return { save: migrate(local.data).data, notice: '' };
    }
    this.baseRev = remote.rev;
    this.writeCache({ uid: this.user!.uid, baseRev: remote.rev, dirty: false, data: remote.data, savedAt: new Date().toISOString() });
    this.setStatus('synced');
    return { save: migrate(remote.data).data, notice: '' };
  }

  /** app.persist() 呼叫：寫入本機快取並排程同步 */
  persistLocal(save: SaveData): boolean {
    if (!this.user) return false;
    save.updatedAt = new Date().toISOString(); // 與訪客模式的 writeSave 一致
    const ok = this.writeCache({ uid: this.user.uid, baseRev: this.baseRev, dirty: true, data: save, savedAt: new Date().toISOString() });
    if (this.status === 'synced') this.setStatus('pending-local');
    // 戰鬥進行中不必每題上傳存檔（作答事件另外排隊）：等戰鬥結束、切到背景或閒置較久再同步 → 省下大部分寫入
    this.schedule(save.activeEncounterId ? this.cfg.battleSyncDebounceMs ?? Math.max(this.cfg.syncDebounceMs, 120000) : this.cfg.syncDebounceMs);
    return ok;
  }
  private schedule(ms = this.cfg.syncDebounceMs) { if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(() => { void this.push(); }, ms); }

  /** 立即上傳存檔（戰鬥結束、購買時呼叫）。回傳是否已確認寫入雲端。 */
  /** 先玩後審：學生畫面開著時老師才核准，也要能偵測到並開始上傳（一般同步時最多每 15 秒查一次） */
  private lastMembershipCheck = 0;
  async refreshPendingMembership(force = false) {
    const m = this.membership;
    if (!this.user || !m || m.status !== 'pending') return;
    const now = Date.now();
    if (!force && now - this.lastMembershipCheck < 15_000) return;
    this.lastMembershipCheck = now;
    try {
      const fresh = await this.backend.getMembership(m.classId, this.user.uid);
      if (fresh) this.membership = fresh;
      if (fresh?.status === 'active') { this.stopPendingWatch(); for (const l of this.approvedListeners) l(); }
    } catch { /* 離線時下次再查 */ }
  }
  private approvedListeners: (() => void)[] = [];
  /** 老師核准（待審核 → 已加入）時通知畫面更新 */
  onApproved(cb: () => void) { this.approvedListeners.push(cb); }
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  /** 待審核期間每 30 秒、或學生切回遊戲畫面時，確認老師是否已核准（不需要學生重新整理） */
  startPendingWatch() {
    if (this.watchTimer || this.membership?.status !== 'pending') return;
    this.watchTimer = setInterval(() => { void this.refreshPendingMembership(true); }, 30_000);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisible);
  }
  private onVisible = () => { if (document.visibilityState === 'visible') void this.refreshPendingMembership(); };
  stopPendingWatch() {
    if (this.watchTimer) { clearInterval(this.watchTimer); this.watchTimer = null; }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisible);
  }

  async push(): Promise<boolean> {
    if (!this.user || this.status === 'conflict') return false;
    if (this.pushing) return this.pushing;
    this.pushing = (async () => {
      if (this.timer) { clearTimeout(this.timer); this.timer = null; }
      const c = this.readCache();
      await this.refreshPendingMembership();
      const netFail = await this.flushAttempts();
      if (!c?.dirty || !c.data) { this.setStatus(netFail ? 'offline' : this.outbox().length ? 'pending-local' : 'synced'); return !c?.dirty && !netFail; }
      this.setStatus('syncing');
      const r = await this.backend.writeSave(this.user!.uid, { uid: this.user!.uid, schemaVersion: SAVE_VERSION, appVersion: this.appVersion, deviceId: this.deviceId, data: compactSave(c.data) }, c.baseRev);
      if (r.ok) {
        this.baseRev = r.rev;
        const now = this.readCache();
        // 上傳期間又有新改動：保持 dirty，下一輪再傳
        const stillDirty = !!now && now.savedAt !== c.savedAt;
        this.writeCache({ ...(now ?? c), baseRev: r.rev, dirty: stillDirty });
        // 存檔已上傳，但作答紀錄仍在待上傳清單（例如連線不穩只送出一部分）→ 不能顯示「已同步」
        const pendingAttempts = this.outbox().length > 0;
        this.setStatus(pendingAttempts ? (netFail ? 'offline' : 'pending-local') : stillDirty ? 'pending-local' : 'synced');
        if (stillDirty) this.schedule();
        return true;
      }
      if (r.conflict) { this.conflictRemote = r.remote; this.setStatus('conflict'); return false; }
      this.setStatus(r.offline ? 'offline' : 'error', r.error);
      return false;
    })().finally(() => { this.pushing = null; });
    return this.pushing;
  }

  /** 衝突處理：remote＝使用雲端（本機那份存入備份）；local＝使用這台裝置（雲端那份存入備份） */
  async resolveConflict(choice: 'remote' | 'local'): Promise<SaveData | null> {
    const remote = this.conflictRemote; const local = this.readCache();
    if (!this.user || this.status !== 'conflict') return null;
    try {
      if (choice === 'remote') {
        if (local?.data) await this.backend.backupSave(this.user.uid, compactSave(local.data), local.baseRev, 'conflict-kept-cloud', this.deviceId);
        const data = remote?.data ?? null;
        this.baseRev = remote?.rev ?? 0;
        this.writeCache({ uid: this.user.uid, baseRev: this.baseRev, dirty: false, data, savedAt: new Date().toISOString() });
        this.conflictRemote = null; this.setStatus('synced');
        return data ? migrate(data).data : null;
      }
      if (remote) await this.backend.backupSave(this.user.uid, remote.data, remote.rev, 'conflict-kept-device', this.deviceId);
      this.baseRev = remote?.rev ?? 0;
      if (local) this.writeCache({ ...local, baseRev: this.baseRev, dirty: true });
      this.conflictRemote = null; this.setStatus('pending-local');
      await this.push();
      return local?.data ? migrate(local.data).data : null;
    } catch (e: any) { this.setStatus('error', e?.code ?? 'unknown'); return null; }
  }

  /** 作答事件：只記錄正式題池；先放入本機待上傳清單 */
  recordAttempt(ev: AttemptEvent) {
    // 等待老師核准期間（allowPlayWhilePending）也先記錄在本機，核准後再上傳
    if (!this.user || !this.membership || !['active', 'pending'].includes(this.membership.status) || ev.poolKind !== 'official') return;
    const rec: AttemptRecord = {
      id: `${this.user.uid}_${ev.attemptId}`, uid: this.user.uid, classId: this.membership.classId, seasonId: ev.seasonId, chapter: ev.chapter, nodeId: ev.nodeId,
      conceptTags: ev.conceptTags, questionId: ev.questionId, revision: ev.revision, contentHash: ev.contentHash, answer: ev.answer, displayOrder: ev.displayOrder,
      correct: ev.correct, firstAttempt: ev.firstAttempt, context: ev.context, encounterId: ev.encounterId, attemptId: ev.attemptId, timeMs: ev.timeMs,
      heartsBefore: ev.heartsBefore, heartsAfter: ev.heartsAfter, appVersion: this.appVersion, clientTime: ev.clientTime, poolKind: 'official', trust: 'client',
    };
    const o = this.outbox();
    if (!o.some((x) => x.id === rec.id)) { o.push(rec); this.setOutbox(o); }
  }
  /** 上傳待上傳的作答紀錄；回傳 true 表示有因網路問題未送出的紀錄 */
  async flushAttempts(): Promise<boolean> {
    if (!this.user) return false;
    const o = this.outbox();
    if (!o.length) return false;
    // 尚未核准：規則不允許寫入作答紀錄，先留在本機，不送出（避免被當成權限錯誤丟棄）
    if (this.membership?.status !== 'active') return false;
    const { written, failed } = await this.backend.writeAttempts(o);
    const left = this.outbox().filter((x) => !written.includes(x.id));
    // 權限錯誤（例如被移出班級）不再重送，避免無限重試；其他錯誤（離線）保留
    const drop = new Set(failed.filter((f) => f.error === 'permission-denied').map((f) => f.id));
    this.setOutbox(left.filter((x) => !drop.has(x.id)));
    const net = failed.some((f) => f.error !== 'permission-denied');
    if (net) this.setStatus('offline');
    return net;
  }
  private lastProgress = '';
  async pushProgress(summary: ProgressSummary, nickname: string) {
    if (!this.user || !this.membership || this.membership.status !== 'active') return;
    const p: ProgressDoc = { uid: this.user.uid, classId: this.membership.classId, nickname, seasonId: this.seasonId, summary, appVersion: this.appVersion };
    // 摘要沒有變（例如只是購買、閒置同步）就不寫，省寫入額度
    const sig = JSON.stringify([p.classId, nickname, summary]);
    if (sig === this.lastProgress) return;
    try { await this.backend.writeProgress(p); this.lastProgress = sig; } catch { /* 下次再寫 */ }
  }

  /** 登出：先嘗試同步；clear＝清除這台裝置上該帳號的快取（共用電腦建議清除） */
  async signOut(clear: boolean) {
    if (this.user) {
      await this.push().catch(() => false);
      if (clear) for (const k of ['save', 'outbox', 'membership']) try { localStorage.removeItem(this.key(k)); } catch { /* ignore */ }
    }
    await this.backend.signOut();
    this.stopPendingWatch();
    this.user = null; this.userDoc = null; this.membership = null; this.baseRev = 0; this.conflictRemote = null;
    this.setStatus('signed-out');
  }
}
