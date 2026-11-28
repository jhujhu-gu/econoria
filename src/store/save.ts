import type { SubmittedAnswer } from '../types.ts';

/** 訪客本機存檔（版本化、可遷移）。本機資料可被使用者修改，只能視為練習紀錄，不是正式成績。 */
export const SAVE_KEY = 'econoria.save';
export const LEGACY_KEYS = ['econoria-guest'];
export const SAVE_VERSION = 5;

export interface Attempt {
  attemptId: string;
  questionId: string;
  revision: number;
  seasonId: string;
  nodeId: string;
  encounterId: string;
  context: 'normal' | 'guardian' | 'repair' | 'final';
  submittedAnswer: SubmittedAnswer;
  correct: boolean;
  answeredAt: string;
  mode: 'demo' | 'official' | 'review';
}
export interface QuestionStat {
  attempts: number; wrong: number; lastCorrect: boolean; lastAnsweredAt: string;
  firstCorrectAt?: string; firstWrongAt?: string; revision: number;
}
export interface RepairItem {
  questionId: string; nodeId: string; conceptTags: string[];
  firstWrongAt: string; lastWrongAt: string;
  status: 'pending' | 'repaired';
  variantSuccesses: string[];
  repairedAt?: string;
}
export interface NodeProgress { status: 'practiced' | 'cleared'; bestScore: number; bestTotal: number; finished: number }
export interface Encounter {
  id: string;
  kind: 'normal' | 'guardian' | 'repair' | 'final';
  nodeId: string | null;
  chapter: string;
  poolKind: 'demo' | 'official' | 'review';
  questionIds: string[];
  /** 修復戰：變式題 → 欲修復的原題 */
  repairTargets?: Record<string, string>;
  answers: Record<string, { attemptId: string; correct: boolean; submitted: SubmittedAnswer }>;
  shortage: number;
  startedAt: string;
  finishedAt?: string;
  status: 'active' | 'finished' | 'abandoned';
  outcome?: 'full' | 'partial' | 'pending';
  rewards?: RewardGrant[];
  /** v3：愛心制（只影響演出與事件，不影響判分） */
  mode?: 'adventure' | 'challenge';
  hearts?: number;
  maxHearts?: number;
  kibbleUsed?: number;
  /** 導師救援次數（顯示於戰鬥結果） */
  rescues?: number;
  /** 連續答錯數（學習引導用） */
  wrongStreak?: number;
  guidanceShown?: number;
  /** 最終試煉：各區題目分配與結果 */
  regionOf?: Record<string, string>;
  /** 本場首次取得的區域碎片、是否達成第一季通關成就（結算顯示用） */
  newShard?: string;
  seasonClear?: boolean;
  finalResult?: { score: number; total: number; passScore: number; pass: boolean; weak: string[] };
}
export interface RewardGrant { eventId: string; xp: number; coins: number; label: string; items?: Record<string, number> }

export interface SaveData {
  version: 5;
  createdAt: string;
  updatedAt: string;
  profile: { nickname: string; characterId: string } | null;
  tutorialDone: boolean;
  settings: { reducedMotion: boolean | null; animations: boolean };
  attempts: Attempt[];
  questionStats: Record<string, QuestionStat>;
  repairs: Record<string, RepairItem>;
  nodes: Record<string, NodeProgress>;
  ledger: { events: Record<string, { at: string; xp: number; coins: number; items?: Record<string, number> }>; xp: number; coins: number };
  /** v2：道具數量（喵幣仍記在 ledger.coins） */
  inventory: Record<string, number>;
  /** v2：道具使用紀錄 */
  itemLog: { at: string; itemId: string; delta: number; reason: string; encounterId?: string }[];
  encounters: Record<string, Encounter>;
  activeEncounterId: string | null;
  seq: number;
  /** v4：已看過的劇情（key → 首次觀看時間）。只影響演出，不發獎勵。 */
  storySeen: Record<string, string>;
  /** v5：區域記憶碎片收藏（key＝<章>:<題池種類>）。測試題、審閱題、正式題各自分開，不混用。 */
  shards: Record<string, ShardRecord>;
}
export interface ShardRecord { chapter: string; poolKind: 'demo' | 'official' | 'review'; at: string; migrated?: boolean }

export function freshSave(now = new Date().toISOString()): SaveData {
  return {
    version: 5, createdAt: now, updatedAt: now, profile: null, tutorialDone: false,
    settings: { reducedMotion: null, animations: true },
    attempts: [], questionStats: {}, repairs: {}, nodes: {},
    ledger: { events: {}, xp: 0, coins: 0 }, inventory: {}, itemLog: [], encounters: {}, activeEncounterId: null, seq: 0, storySeen: {}, shards: {},
  };
}

/** 遷移表：key = 舊版本號。v0 為早期原型格式 {nickname, cat, xp, coins}（無 version 欄位）。 */
const MIGRATIONS: Record<number, (old: any) => any> = {
  0: (old) => {
    const s = freshSave(old?.createdAt ?? new Date().toISOString());
    if (old?.nickname && old?.cat) s.profile = { nickname: String(old.nickname).slice(0, 12), characterId: String(old.cat) };
    // v0 的 xp/coins 無事件 ID 可稽核，不轉入，避免無法去重
    return s;
  },
  /** v1 → v2：新增背包與道具紀錄；起始貓乾乾由引擎以事件 ID 發放一次 */
  1: (old) => ({ ...old, version: 2, inventory: {}, itemLog: [] }),
  /** v2 → v3：HP（滿 100）改為愛心（滿 3）。保留喵幣、經驗、背包、作答、修復與節點進度。 */
  2: (old) => {
    const encounters: Record<string, any> = {};
    for (const [id, e] of Object.entries<any>(old.encounters ?? {})) {
      const { hp, maxHp, revives, ...rest } = e;
      const max = 3;
      let hearts = max;
      if (typeof hp === 'number' && typeof maxHp === 'number' && maxHp > 0 && hp < maxHp) hearts = Math.min(max, Math.max(1, Math.round((hp / maxHp) * max)));
      encounters[id] = { ...rest, mode: 'adventure', hearts, maxHearts: max, rescues: revives ?? 0, wrongStreak: 0, guidanceShown: 0 };
    }
    return { ...old, version: 3, encounters };
  },
  /** v3 → v4：新增劇情觀看紀錄；已完成教學者視為已看過序章。商店購買以 ledger 事件 purchase:<txId> 記錄，不需額外欄位。 */
  /** v4 → v5：守護者解除紀錄（ledger 事件 guardian-clear:<季>:<章>:<題池>）轉為區域記憶碎片收藏；題池種類照舊分開 */
  4: (old) => {
    const shards: Record<string, any> = {};
    for (const [k, v] of Object.entries<any>(old.ledger?.events ?? {})) {
      const m = /^guardian-clear:[^:]+:(CH\d+):(demo|official|review)$/.exec(k);
      if (m && !shards[`${m[1]}:${m[2]}`]) shards[`${m[1]}:${m[2]}`] = { chapter: m[1], poolKind: m[2], at: v?.at ?? old.updatedAt, migrated: true };
    }
    return { ...old, version: 5, shards };
  },
  3: (old) => ({ ...old, version: 4, storySeen: old.tutorialDone ? { intro: old.updatedAt ?? new Date().toISOString() } : {} }),
};

export function migrate(raw: any): { data: SaveData; migratedFrom: number | null } {
  let v = typeof raw?.version === 'number' ? raw.version : 0;
  const from = v;
  let cur = raw;
  while (v < SAVE_VERSION) {
    const fn = MIGRATIONS[v];
    if (!fn) throw new Error('缺少遷移步驟 v' + v);
    cur = fn(cur);
    // v0 遷移直接產生最新格式
    v = cur.version;
  }
  return { data: cur as SaveData, migratedFrom: from === SAVE_VERSION ? null : from };
}

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export interface LoadResult { data: SaveData; notice: string | null; readOnly: boolean; migrated?: boolean }

export function loadSave(storage: StorageLike | null): LoadResult {
  if (!storage) return { data: freshSave(), notice: '此瀏覽器無法使用本機儲存，進度只在本次分頁有效。', readOnly: false };
  let text: string | null = null;
  let legacy = false;
  try {
    text = storage.getItem(SAVE_KEY);
    if (text == null) for (const k of LEGACY_KEYS) { text = storage.getItem(k); if (text != null) { legacy = true; break; } }
  } catch {
    return { data: freshSave(), notice: '無法讀取本機儲存空間。', readOnly: false };
  }
  if (text == null) return { data: freshSave(), notice: null, readOnly: false };
  let raw: any;
  try { raw = JSON.parse(text); } catch {
    try { storage.setItem(SAVE_KEY + '.corrupt-' + Date.now(), text); } catch { /* ignore */ }
    return { data: freshSave(), notice: '偵測到損毀的存檔，已另存備份並建立新存檔。', readOnly: false };
  }
  if (typeof raw?.version === 'number' && raw.version > SAVE_VERSION) {
    return { data: freshSave(), notice: `存檔版本 v${raw.version} 比本程式新，為避免覆蓋，本次不寫入存檔。請更新頁面。`, readOnly: true };
  }
  try {
    const { data, migratedFrom } = migrate(raw);
    const migrated = migratedFrom !== null || legacy;
    return { data, notice: migrated ? `已將舊版存檔（v${migratedFrom ?? 0}）轉換為 v${SAVE_VERSION}，原有進度與資產都已保留。` : null, readOnly: false, migrated };
  } catch (err) {
    try { storage.setItem(SAVE_KEY + '.unmigrated-' + Date.now(), text); } catch { /* ignore */ }
    return { data: freshSave(), notice: '舊存檔無法轉換，已另存備份並建立新存檔。', readOnly: false };
  }
}

export function writeSave(storage: StorageLike | null, data: SaveData): boolean {
  if (!storage) return false;
  data.updatedAt = new Date().toISOString();
  try { storage.setItem(SAVE_KEY, JSON.stringify(data)); return true; } catch { return false; }
}
