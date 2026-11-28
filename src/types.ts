// ECONORIA 資料契約（對應 docs/DATA_CONTRACT.md）

export type QuestionType = 'single_choice' | 'true_false' | 'error_spot' | 'numeric' | 'table' | 'graph';
export type QuestionStatus = 'draft' | 'reviewed' | 'published' | 'retired';
/** demo＝開發測試題；official＝由主題庫轉換的正式題 */
export type QuestionMode = 'demo' | 'official';

export interface QuestionOption { id: string; text: string }
export type QuestionAnswer =
  | { kind: 'option'; optionId: string }
  | { kind: 'numeric'; value: number; tolerance: number; unit?: string };
export interface QuestionMedia { kind: 'svg'; src: string; alt: string }
export interface QuestionTable { columns: string[]; rows: string[][] }

export interface Question {
  id: string;
  revision: number;
  chapter: string;
  section: string | null;
  conceptTags: string[];
  type: QuestionType;
  difficulty: number;
  stem: string;
  options?: QuestionOption[];
  answer: QuestionAnswer;
  explanation: string;
  hint?: string;
  media?: QuestionMedia[];
  table?: QuestionTable;
  sourceRef?: string | null;
  status: QuestionStatus;
  /** 擴充欄位（向下相容）：未提供時視為 official */
  mode?: QuestionMode;
  /** 擴充欄位：'html-subset' 表示 stem/options/explanation 含白名單 HTML（上下標、表格、填空） */
  textFormat?: 'plain' | 'html-subset';
  /** 擴充欄位：主題庫來源資訊（不含 sourceRef） */
  origin?: Record<string, unknown>;
  /** 擴充欄位：題目內容指紋（核准與版本綁定） */
  contentHash?: string;
}

export interface QuestionFile { schemaVersion: 1; questions: Question[]; note?: string }

export interface Hotspot { left: number; top: number; provisional?: boolean }

export interface WorldData {
  schemaVersion: 1;
  worldMap: { image: string; alt: string };
  islands: { id: string; image: string; alt: string; hotspot: Hotspot; chapters: string[] }[];
  chapters: { id: string; title: string; map?: string; islandHotspot?: Hotspot }[];
}

export interface SeasonNode { id: string; chapter: string; title: string; enemy?: string; hotspot?: Hotspot }
export interface SeasonRegion {
  chapter: string; battleBg: string; bossBg: string; enemies: string[];
  guardian: { id: string; enemy: string; hotspot?: Hotspot };
}
export interface SeasonData {
  schemaVersion: 1;
  id: string; name: string; status: string;
  questionBankVersion: string; rewardRulesVersion: string;
  /** true | false | 'teacher-only'（只在教師測試模式載入） */
  allowDemoQuestions: boolean | 'teacher-only';
  questionFiles: string[];
  reviewQuestionFiles?: string[];
  encounter: { normalQuestions: number; guardianQuestions: number };
  quotas: Record<string, unknown>;
  finalBoss: FinalBossConfig;
  regions: SeasonRegion[];
  nodes: SeasonNode[];
  sectionWhitelist: Record<string, string[] | string>;
}

export interface RewardConfig {
  schemaVersion: 1; status: string;
  firstCorrect: { xp: number; coins: number };
  firstRepair: { xp: number; coins: number };
  nodeFirstFullClear: { xp: number; coins: number; items?: Record<string, number> };
  repair: { variantsRequired: number; variantMatch?: 'node' | 'shared-tag' };
  level: { base: number; perLevel: number };
}

export interface BattleModeRules {
  enabled: boolean; label: string;
  maxHearts: number; refillEachBattle: boolean; carryOverBetweenBattles: boolean; endOnZero: boolean;
  damagePerWrong: { normal: number; guardian: number; repair: number; final?: number };
  rescue: { enabled: boolean; restoreHearts: number; costsAssets: boolean };
  kibble: { allowed: boolean; healHearts: number; maxUsesPerBattle: number; allowInRepair: boolean };
  affectsLearningProgress?: boolean;
}
export type BattleModeId = 'adventure' | 'challenge';
export interface BattleConfig {
  schemaVersion: 2; status: string;
  defaultMode: BattleModeId;
  modes: Record<BattleModeId, BattleModeRules>;
  kibble: { itemId: string; starterCount: number };
  guidance: { enabled: boolean; consecutiveWrong: number; repeatEvery: number; showHint: boolean; healsHearts: boolean; priority: 'rescue-first'; messages: string[] };
}

export interface ItemDef { id: string; unit: string; kind: 'currency' | 'consumable' | 'collection'; icon: string; description?: string }
export interface ItemsData { schemaVersion: 1; items: ItemDef[] }

export type SubmittedAnswer =
  | { kind: 'option'; optionId: string }
  | { kind: 'numeric'; raw: string; value: number };

/** 角色 ID（素材資料夾名稱，永久不變）。顯示名稱見 lexicon.json */
export const CHARACTER_IDS = ['orange-tabby', 'tortoiseshell', 'black-white', 'calico', 'gray-tabby'] as const;

/** 最終試煉（諾維斯）：題數、每區題數、通過門檻皆可調整（暫定） */
export interface FinalBossConfig {
  enabled: boolean; reason?: string; provisional?: boolean;
  enemy: string; background: string;
  questions: number; perRegion: number; passScore: number;
  allowEarly: boolean;
  poolPriority: ('official' | 'review' | 'demo')[];
  reward: { xp: number; coins: number; items?: Record<string, number> };
}

export interface ShopOffer { id: string; itemId: string; qty: number; price: number; icon: string; labelKey?: string; description?: string }
export interface ShopConfig { schemaVersion: 1; status: string; enabled: boolean; inventoryCap: number; offers: ShopOffer[]; note?: string }

export interface StoryLine { speaker: string; text: string }
export interface StoryData {
  version: string; status: string; seasonId: string;
  intro: StoryLine[];
  regions: { chapterId: string; name: string; intro: StoryLine[]; nodes: { nodeId: string; name: string; explore: StoryLine[] }[];
    guardian: { enemyId: string; intro: StoryLine[]; success: StoryLine[]; retry: StoryLine[] }; fragmentTheme: string }[];
  events: Record<'guidance' | 'guidanceFallback' | 'rescue' | 'complete' | 'partial' | 'pending' | 'repeat' | 'kibble' | 'chest', StoryLine[]>;
  finale: Record<'intro' | 'pass' | 'fail' | 'epilogue', StoryLine[]>;
}
