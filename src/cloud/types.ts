/** ECONORIA 雲端資料型別（對應 docs/FIRESTORE_DATA_MODEL.md）。時間一律以 ISO 字串在用戶端流通。 */
import type { SubmittedAnswer } from '../types.ts';

export interface CloudConfig {
  enabled: boolean;
  provider: 'firebase';
  sdkVersion: string;
  /** Firebase Web App 的公開初始化參數（不是秘密；但不得放入憑證或服務帳戶金鑰） */
  firebase: { apiKey: string; authDomain: string; projectId: string; appId: string; messagingSenderId?: string; storageBucket?: string };
  /** 本機 Emulator（開發用）；正式環境保持 null */
  emulator: { authUrl: string; firestoreHost: string; firestorePort: number } | null;
  allowGuest: boolean;
  allowPlayWhilePending: boolean;
  /** 訪客（單機）存檔匯入雲端；正式學生版暫停（MVP-05.0.1 決策） */
  allowGuestImport?: boolean;
  /** 戰鬥進行中的同步間隔（毫秒）；戰鬥結束、切到背景、購買時仍會立即同步 */
  battleSyncDebounceMs?: number;
  syncDebounceMs: number;
}

export interface CloudUser { uid: string; email: string | null; displayName: string | null }
export interface UserDoc { nickname?: string; characterId?: string; activeClassId?: string | null; privacyAckAt?: string | null; createdAt?: string | null; lastLoginAt?: string | null; appVersion?: string }
export interface JoinCodeInfo { code: string; classId: string; className: string; schoolYear: number; semester: number; active: boolean; expiresAt?: string | null }
export type MembershipStatus = 'pending' | 'active' | 'rejected' | 'removed';
export interface Membership {
  id: string; uid: string; classId: string; code: string; seatNo: number; realName: string; nickname: string; status: MembershipStatus;
  requestedAt?: string | null; reviewedBy?: string; reviewedAt?: string | null; teacherNote?: string;
}
export interface SaveDoc { uid: string; rev: number; schemaVersion: number; appVersion: string; deviceId: string; data: any; updatedAt?: string | null }
export type WriteSaveResult = { ok: true; rev: number } | { ok: false; conflict: true; remote: SaveDoc | null } | { ok: false; conflict: false; offline: boolean; error: string };

export interface AttemptRecord {
  id: string; uid: string; classId: string; seasonId: string; chapter: string; nodeId: string; conceptTags: string[];
  questionId: string; revision: number; contentHash: string; answer: SubmittedAnswer; displayOrder: string[];
  correct: boolean; firstAttempt: boolean; context: 'normal' | 'guardian' | 'repair' | 'final'; encounterId: string; attemptId: string;
  timeMs: number; heartsBefore: number; heartsAfter: number; appVersion: string; clientTime: string; serverTime?: string | null;
  poolKind: 'official'; trust: 'client';
}

export interface ProgressSummary {
  level: number; xp: number; coins: number;
  attempts: number; correct: number; distinctQuestions: number; firstAttempted: number; firstCorrect: number;
  trialsCompleted: string[]; shards: string[]; guardians: string[];
  repairsPending: number; repairsDone: number;
  finalAttempts: number; finalPassed: boolean; seasonClear: boolean;
  perNode: Record<string, { attempts: number; correct: number; distinct: number }>;
  lastActiveAt: string;
}
export interface ProgressDoc { uid: string; classId: string; nickname: string; seasonId: string; summary: ProgressSummary; updatedAt?: string | null; appVersion: string }

export const REPORT_CATEGORIES = {
  'stem-unclear': '題目敘述不清楚', 'answer-wrong': '正確答案可能有誤', 'explanation-wrong': '解析或計算有誤', 'figure-wrong': '圖形或數值有誤',
  display: '文字或圖片顯示異常', hearts: '愛心異常', 'coins-items': '喵幣或道具異常', 'save-system': '存檔或其他系統問題',
} as const;
export type ReportCategory = keyof typeof REPORT_CATEGORIES;
export const REPORT_STATUS = { pending: '待審核', reviewing: '審核中', confirmed: '確認問題', 'no-fix': '無需修正', replied: '已回覆', closed: '已結案' } as const;
export type ReportStatus = keyof typeof REPORT_STATUS;
export interface ReportContext {
  kind: 'question' | 'system';
  questionId?: string; revision?: number; contentHash?: string; attemptId?: string; encounterId?: string;
  answer?: SubmittedAnswer | null; correct?: boolean | null; displayOrder?: string[];
  /** 本次已公開作答題目的快照（只有這一題，不含私人題庫） */
  snapshot?: { stem: string; options: { id: string; text: string }[] | null; answer: unknown; explanation: string } | null;
  appVersion: string; hearts?: number; coins?: number; inventory?: Record<string, number>; recentItemLog?: unknown[]; route?: string;
}
export interface ReportDoc {
  id: string; uid: string; classId: string; category: ReportCategory; message: string; context: ReportContext; status: ReportStatus;
  createdAt?: string | null; appVersion: string; nickname: string;
  teacherNote?: string; needsCompensation?: boolean; erratumProposal?: string; handledBy?: string; updatedAt?: string | null;
}
export interface ReportResponse { id: string; message: string; by: string; at?: string | null }

export interface ClassDoc { id: string; name: string; schoolYear: number; semester: number; teacherUids: string[]; archived: boolean; joinCode?: string | null; createdAt?: string | null; updatedAt?: string | null; createdBy?: string }
export interface TeacherRole { role: 'teacher' | 'admin'; active: boolean; email?: string }
export interface AuditEntry { action: string; classId: string | null; target: string; detail: Record<string, unknown> }

export type SignInResult = { ok: true; user: CloudUser } | { ok: false; code: string; message: string; redirecting?: boolean };

/** 資料存取介面：FirebaseBackend（正式／Emulator）與 MockBackend（只供本機介面流程測試）都實作這個介面 */
export interface CloudBackend {
  readonly kind: 'firebase' | 'mock';
  init(): Promise<void>;
  currentUser(): CloudUser | null;
  onAuthChange(cb: (u: CloudUser | null) => void): void;
  signIn(mode?: 'popup' | 'redirect'): Promise<SignInResult>;
  signOut(): Promise<void>;
  // 學生
  getUserDoc(uid: string): Promise<UserDoc | null>;
  setUserDoc(uid: string, data: UserDoc, opts: { create: boolean }): Promise<void>;
  lookupJoinCode(code: string): Promise<JoinCodeInfo | null>;
  requestJoin(uid: string, m: { classId: string; code: string; seatNo: number; realName: string; nickname: string }, existing: boolean): Promise<void>;
  getMembership(classId: string, uid: string): Promise<Membership | null>;
  getSave(uid: string): Promise<SaveDoc | null>;
  writeSave(uid: string, doc: Omit<SaveDoc, 'updatedAt' | 'rev'>, expectedRev: number): Promise<WriteSaveResult>;
  backupSave(uid: string, data: unknown, rev: number, reason: string, deviceId: string): Promise<void>;
  writeAttempts(records: AttemptRecord[]): Promise<{ written: string[]; failed: { id: string; error: string }[] }>;
  writeProgress(p: ProgressDoc): Promise<void>;
  /** reportKey：開啟回報視窗時產生一次；重送用同一個 key，不會產生重複回報 */
  createReport(r: Omit<ReportDoc, 'id' | 'status' | 'createdAt'>, reportKey: string): Promise<string>;
  listMyReports(uid: string): Promise<ReportDoc[]>;
  listResponses(reportId: string): Promise<ReportResponse[]>;
  // 教師
  getTeacherRole(uid: string): Promise<TeacherRole | null>;
  listMyClasses(uid: string): Promise<ClassDoc[]>;
  createClass(uid: string, c: { name: string; schoolYear: number; semester: number }): Promise<string>;
  updateClass(classId: string, patch: Partial<Pick<ClassDoc, 'name' | 'schoolYear' | 'semester' | 'archived' | 'joinCode'>>): Promise<void>;
  setJoinCode(code: string, data: { classId: string; className: string; schoolYear: number; semester: number; active: boolean; createdBy: string }): Promise<void>;
  updateJoinCode(code: string, patch: { active?: boolean; className?: string }): Promise<void>;
  listMemberships(classId: string): Promise<Membership[]>;
  reviewMembership(m: Membership, patch: { status: MembershipStatus; seatNo?: number; realName?: string; teacherNote?: string }, teacherUid: string): Promise<{ ok: true } | { ok: false; error: string }>;
  listProgress(classId: string): Promise<ProgressDoc[]>;
  listAttempts(classId: string, opts: { uid?: string; limit: number; after?: string | null }): Promise<{ items: AttemptRecord[]; next: string | null }>;
  listClassReports(classId: string): Promise<ReportDoc[]>;
  updateReport(id: string, patch: { status: ReportStatus; teacherNote?: string; needsCompensation?: boolean; erratumProposal?: string }, teacherUid: string): Promise<void>;
  respondReport(id: string, message: string, teacherUid: string): Promise<void>;
  audit(teacherUid: string, e: AuditEntry): Promise<void>;
}

/** 中文錯誤訊息（Firebase Auth／Firestore 常見錯誤碼） */
export function friendlyError(code: string): string {
  const M: Record<string, string> = {
    'auth/popup-blocked': '瀏覽器擋住了登入視窗。請在網址列允許「彈出式視窗」後，再按一次登入。',
    'auth/popup-closed-by-user': '登入視窗已關閉，尚未完成登入。',
    'auth/cancelled-popup-request': '已有一個登入視窗開啟中。',
    'auth/unauthorized-domain': '這個網址尚未被加入 Firebase 授權網域，請通知老師。',
    'auth/network-request-failed': '網路連線中斷，請確認網路後再試一次。',
    'auth/operation-not-supported-in-environment': '這個瀏覽器不支援登入視窗，請改用整頁登入，或用 Chrome／Safari 開啟。',
    'auth/web-storage-unsupported': '瀏覽器關閉了網站儲存功能（例如無痕模式或內嵌瀏覽器），請改用一般的 Chrome／Safari。',
    'auth/internal-error': '登入服務暫時發生問題，請稍後再試。',
    'auth/too-many-requests': '嘗試次數太多，請稍後再試。',
    'permission-denied': '沒有權限執行這個動作（可能尚未通過班級審核，或資料不屬於你）。',
    unavailable: '目前無法連線到雲端，已先存在這台裝置，恢復連線後會自動同步。',
    'deadline-exceeded': '雲端回應逾時，請稍後再試。',
    'failed-precondition': '雲端資料設定尚未完成（可能缺少索引），請通知老師。',
    'not-configured': '雲端功能尚未設定，請通知老師。',
    'sdk-load-failed': '無法載入 Google 登入元件（可能是網路不穩、學校網路或廣告阻擋擋住了 www.gstatic.com）。請重新整理，或換一個網路再試。',
    'quota-exceeded': '今天的雲端免費額度已用完，進度先存在這台裝置，明天恢復後會自動上傳。',
    'resource-exhausted': '今天的雲端免費額度已用完，進度先存在這台裝置，明天恢復後會自動上傳。',
    'auth/user-disabled': '這個帳號已被停用，請通知老師。',
    'in-app-browser': '偵測到 LINE、Facebook 或 Instagram 等內嵌瀏覽器，Google 不允許在這裡登入。請按下方「用瀏覽器開啟」；如果沒有反應，請點畫面上的選單（「⋯」或分享圖示，位置依手機而不同，可能在右上角或右下角），選「用瀏覽器開啟」（Chrome 或 Safari），或按「複製網址」貼到 Chrome／Safari。',
  };
  return M[code] ?? `發生錯誤（${code}），請稍後再試或通知老師。`;
}

/** LINE、FB、IG 等 App 內嵌瀏覽器：Google 會拒絕登入（disallowed_useragent） */
export function isInAppBrowser(ua: string): boolean {
  return /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger|; wv\)|WebView/i.test(ua);
}

/** 回報代碼：R＋日期時間＋3 碼亂數（學生與教師看到的編號） */
export function newReportKey(now = new Date(), rand: () => number = Math.random): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return `R${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}-${[0, 1, 2].map(() => A[Math.floor(rand() * A.length)]).join('')}`;
}
/** 回報文件 ID（<uid>_<代碼>）→ 顯示用代碼 */
export const reportCode = (id: string) => (id.includes('_') ? id.slice(id.indexOf('_') + 1) : id);
