import { friendlyError } from './cloud/types.ts';
import type { BattleConfig, ItemsData, QuestionFile, RewardConfig, SeasonData, ShopConfig, StoryData, WorldData } from './types.ts';
import { QuestionBank } from './data/bank.ts';
import { GameEngine } from './engine/game.ts';
import { loadSave, writeSave, freshSave, type SaveData, type StorageLike } from './store/save.ts';
import type { CloudConfig } from './cloud/types.ts';
import { chooseCloudMode, setupCloud, type CloudMode } from './cloud/index.ts';
import type { CloudSession, Stage } from './cloud/session.ts';
import { buildSummary } from './cloud/progress.ts';
import { setLexicon, type Lexicon } from './lexicon.ts';

export const APP_VERSION = '0.5.1-s3';

export interface App {
  world: WorldData;
  season: SeasonData;
  rewards: RewardConfig;
  battle: BattleConfig;
  items: ItemsData;
  shop: ShopConfig | null;
  story: StoryData | null;
  readOnly: boolean;
  bank: QuestionBank;
  teacherMode: boolean;
  save: SaveData;
  engine: GameEngine;
  reviewMode: boolean;
  notices: string[];
  persist(): boolean;
  resetSave(): void;
  /** MVP-05 雲端：off＝訪客／教師測試（只存本機）；firebase／emulator／mock＝需登入 */
  cloudMode: CloudMode;
  cloud: CloudSession | null;
  cloudStage: Stage | 'off';
  /** 先玩後審：已送出申請、老師尚未核准，但設定允許先玩（作答紀錄核准後才上傳） */
  pendingApproval: boolean;
  cloudCfg: CloudConfig | null;
  /** 戰鬥結束、購買後：上傳存檔與學習摘要 */
  syncNow(reason: string): Promise<boolean>;
}

async function getJSON<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch('./' + path, { cache: 'no-cache' });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch { return null; }
}

function storage(): StorageLike | null {
  try { const k = '__econoria_probe'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return localStorage; } catch { return null; }
}

export async function createApp(): Promise<App> {
  const params = new URLSearchParams(location.search);
  const reviewMode = params.get('review') === '1';
  // 教師測試模式：只用來決定是否載入測試題，不是權限機制（學生端不提供此網址）
  const teacherMode = reviewMode || params.get('teacher') === '1';
  const [world, season, rewards, battle, items, lexicon] = await Promise.all([
    getJSON<WorldData>('data/world.json'),
    getJSON<SeasonData>('data/seasons/season-01.json'),
    getJSON<RewardConfig>('data/config/rewards.json'),
    getJSON<BattleConfig>('data/config/battle.json'),
    getJSON<ItemsData>('data/config/items.json'),
    getJSON<Lexicon>('data/lexicon.json'),
  ]);
  // 商店與劇情為選用資料：缺檔時商店關閉、劇情略過，不影響答題
  const [shop, story] = await Promise.all([getJSON<ShopConfig>('data/config/shop.json'), getJSON<StoryData>('data/story/s01.json')]);
  if (!world || !season || !rewards || !battle || !items || !lexicon) throw new Error('遊戲資料載入失敗（world / season / rewards / battle / items / lexicon）。請確認網路連線後重新整理。');
  setLexicon(lexicon);
  const allowDemo = season.allowDemoQuestions === true || (season.allowDemoQuestions === 'teacher-only' && teacherMode);
  const bank = new QuestionBank(season, { allowDemo, reviewMode });
  // MVP-05.0.1 雲端驗收：教師測試版加 ?synthetic=1 才載入「合成驗收題」（SYN-…，非教學內容）；公開學生版建置會刪除這個檔案。
  // 驗收模式只用合成題，不混入正式核准題（避免測試班級出現真實題目、也避免把測試作答混進正式題目統計）
  const syntheticMode = params.get('synthetic') === '1' && season.allowDemoQuestions === 'teacher-only' && !teacherMode;
  const files = await Promise.all(season.questionFiles.filter((f) => !(syntheticMode && /\.official\.json$/.test(f))).map(async (f) => [f, await getJSON<QuestionFile>(f)] as const));
  for (const [f, d] of files) bank.add(f, d, 'public');
  const notices: string[] = [];
  if (syntheticMode) {
    const syn = await getJSON<QuestionFile>('data/questions/synthetic.official.json');
    if (syn) { bank.add('data/questions/synthetic.official.json', syn, 'public'); notices.push('雲端驗收模式：已載入合成驗收題（SYN-…），只用於測試班級，不是教學內容。'); }
  }
  if (teacherMode && !reviewMode) notices.push('教師內部測試模式：已載入 CH04 測試題（學生端不顯示）。');
  if (reviewMode) {
    const rf = await Promise.all((season.reviewQuestionFiles ?? []).map(async (f) => [f, await getJSON<QuestionFile>(f)] as const));
    let loaded = 0;
    for (const [f, d] of rf) if (d) { bank.add(f, d, 'review'); loaded++; }
    notices.push(loaded ? '教師審閱模式：載入未公開的主題庫轉換題，僅供本機審閱，不可提供學生。' : '教師審閱模式：找不到審閱檔（僅本機開發伺服器提供），已改用一般題庫。');
  }
  if (bank.issues.length) console.info('[ECONORIA] 題庫略過項目', bank.issues);
  // ---------- 雲端（MVP-05） ----------
  const cloudCfg = await getJSON<CloudConfig>('data/config/cloud.json');
  const pick = chooseCloudMode(cloudCfg, params, season, teacherMode, reviewMode);
  let cloud: CloudSession | null = null, cloudStage: Stage | 'off' = 'off', cloudSave: SaveData | null = null, pendingApproval = false;
  if (pick.mode !== 'off') {
    try {
      const setup = await setupCloud(cloudCfg, pick.mode, APP_VERSION, season.id);
      cloud = setup.session;
      if (pick.mode === 'mock') notices.push('模擬雲端模式：資料只存在這個瀏覽器，用於測試登入、班級與同步流程，不是 Firebase。');
      if (pick.mode === 'emulator') notices.push('Firebase Emulator 模式（本機開發）。');
      cloudStage = await cloud!.bootstrap();
      if (cloudStage === 'pending' && cloud!.cfg.allowPlayWhilePending) { pendingApproval = true; cloudStage = 'ready'; }
      if (cloudStage === 'ready') {
        cloud!.rememberMembership();
        const r = await cloud!.loadSave();
        cloudSave = r.save ?? freshSave();
        if (r.notice) notices.push(r.notice);
      }
    } catch (e: any) {
      notices.push('雲端連線失敗：' + friendlyError(e?.code ?? 'unknown'));
      if (!cloud) cloudStage = 'off';
    }
  }
  const st = storage();
  // 雲端模式不讀訪客存檔（econoria.save）：避免帳號之間或訪客／正式資料混用
  const loaded = cloud ? { data: cloudSave ?? freshSave(), notice: null, readOnly: false, migrated: false } : loadSave(st);
  if (loaded.notice) notices.push(loaded.notice);
  const app: App = {
    world, season, rewards, battle, items, shop, story, readOnly: loaded.readOnly, bank, reviewMode, teacherMode, notices,
    save: loaded.data,
    engine: null as unknown as GameEngine,
    // 無本機儲存時（隱私模式）進度只在本分頁有效，視為成功；唯讀（較新版本存檔）或寫入失敗回傳 false
    persist() {
      if (cloud) return cloudStage === 'ready' ? cloud.persistLocal(app.save) : true;
      if (loaded.readOnly) return false; if (!st) return true; return writeSave(st, app.save);
    },
    cloudMode: cloud ? pick.mode : 'off', cloud, cloudStage, pendingApproval, cloudCfg,
    async syncNow() {
      if (!cloud || cloudStage !== 'ready') return true;
      const ok = await cloud.push();
      if (ok && app.save.profile) void cloud.pushProgress(buildSummary(app.save, app.engine, bank, season, rewards), app.save.profile.nickname);
      return ok;
    },
    resetSave() {
      try { st?.removeItem('econoria.save'); } catch { /* ignore */ }
      location.hash = '#/';
      location.reload();
    },
  };
  app.engine = new GameEngine({ save: app.save, season, bank, rewards, battle, shop: shop ?? undefined, persist: () => app.persist(),
    onAttempt: cloud ? (ev) => cloud!.recordAttempt(ev) : undefined });
  if (cloud) {
    window.addEventListener('econoria:battle-finished', () => { void app.syncNow('battle'); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void cloud!.push(); });
    window.addEventListener('pagehide', () => { void cloud!.push(); });
    // 開啟遊戲時同步一次：老師核准後，先前暫存的作答紀錄與暱稱／學習摘要立即上傳（摘要沒變不重寫，省額度）
    if (cloudStage === 'ready' && !pendingApproval && app.save.profile) setTimeout(() => { void app.syncNow('battle'); }, 1500);
    // 先玩後審：老師一核准就自動切換成正式成員、上傳暫存作答與學習摘要，學生不必重新整理
    if (pendingApproval) {
      cloud.onApproved(() => {
        app.pendingApproval = false;
        void app.syncNow('battle');
        window.dispatchEvent(new CustomEvent('econoria:approved'));
      });
      cloud.startPendingWatch();
    }
  }
  // 遷移後立即寫回新版本，避免舊格式殘留（較新版本存檔為唯讀，不會被覆寫）
  if (loaded.migrated) app.persist();
  return app;
}
