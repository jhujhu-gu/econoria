import type { BattleConfig, BattleModeId, BattleModeRules, Question, RewardConfig, SeasonData, ShopConfig, SubmittedAnswer } from '../types.ts';
import type { QuestionBank } from '../data/bank.ts';
import type { Encounter, RewardGrant, SaveData } from '../store/save.ts';
import { grade, rng, shuffle } from './grading.ts';

export interface EngineDeps {
  save: SaveData;
  season: SeasonData;
  bank: QuestionBank;
  rewards: RewardConfig;
  battle: BattleConfig;
  shop?: ShopConfig;
  now?: () => string;
  /** 每次作答完成時呼叫（雲端學習紀錄用）；不影響判分與獎勵 */
  onAttempt?: (r: AttemptEvent) => void;
  /** 寫入存檔；回傳 false 表示寫入失敗（唯讀或儲存空間錯誤）。商店交易據此回滾。 */
  persist?: () => boolean | void;
}

/** 作答事件（練習性學習紀錄）：記錄實際選項 ID（不是 A／B／C／D 字母）與畫面上的選項順序 */
export interface AttemptEvent {
  attemptId: string; encounterId: string; questionId: string; revision: number; contentHash: string;
  seasonId: string; chapter: string; nodeId: string; conceptTags: string[];
  answer: SubmittedAnswer; displayOrder: string[]; correct: boolean; firstAttempt: boolean;
  context: 'normal' | 'guardian' | 'repair' | 'final'; poolKind: 'demo' | 'official' | 'review';
  timeMs: number; heartsBefore: number; heartsAfter: number; clientTime: string;
}
export interface SubmitMeta { displayOrder?: string[]; timeMs?: number }

export type FinalStatus = { available: boolean; kind: 'official' | 'review' | 'demo' | null; reason: string; perRegion: Record<string, number>; guardiansCleared: number; regions: number };
export type BuyResult = { ok: true; duplicate: boolean; coins: number; count: number } | { ok: false; reason: string };

/** rescued：愛心歸零由導師救援；guidance：連續答錯的學習引導（同回合救援優先，不同時出現） */
export interface SubmitResult { correct: boolean; duplicate: boolean; rewards: RewardGrant[]; repaired: string[]; damage: number; rescued: boolean; guidance: boolean; hearts: number; ended: boolean }
export type KibbleResult = { ok: true; healed: number; hearts: number; left: number } | { ok: false; reason: string };

/** 等級：下一級所需 XP = base + perLevel × (等級−1)（暫定值，見 rewards.json） */
export function levelInfo(xp: number, cfg: RewardConfig['level']) {
  let level = 1, rest = xp;
  for (;;) {
    const need = cfg.base + cfg.perLevel * (level - 1);
    if (rest < need) return { level, into: rest, need };
    rest -= need; level++;
  }
}

export function outcomeOf(correct: number, total: number): 'full' | 'partial' | 'pending' {
  if (total > 0 && correct === total) return 'full';
  return correct > 0 ? 'partial' : 'pending';
}
export const OUTCOME_LABEL = { full: '完整修復', partial: '部分修復', pending: '待修復' } as const;

export class GameEngine {
  private d: EngineDeps;
  constructor(d: EngineDeps) {
    this.d = d;
    const s = d.save;
    s.inventory ??= {}; s.itemLog ??= []; s.storySeen ??= {}; s.shards ??= {};
    // 起始貓乾乾：每份存檔只發一次（事件 ID 去重）
    const k = d.battle.kibble;
    const g = this.grant(`starter-kit:${d.season.id}`, 0, 0, '起始補給', k.starterCount ? { [k.itemId]: k.starterCount } : undefined);
    if (g) this.persist();
  }
  private now() { return this.d.now ? this.d.now() : new Date().toISOString(); }
  private persist(): boolean { return this.d.persist?.() !== false; }
  get save() { return this.d.save; }

  /** 抽題：不重複；優先未作答 → 曾答錯 → 其他。不跨節點、不跨池補題。 */
  pick(pool: Question[], n: number, seed: string, exclude: Set<string> = new Set()): { picked: Question[]; shortage: number } {
    const stats = this.d.save.questionStats;
    const cand = shuffle(pool.filter((q) => !exclude.has(q.id)), rng(seed));
    const rank = (q: Question) => (!stats[q.id] ? 0 : !stats[q.id].lastCorrect ? 1 : 2);
    cand.sort((a, b) => rank(a) - rank(b));
    const picked = cand.slice(0, n);
    return { picked, shortage: Math.max(0, n - picked.length) };
  }

  private newId(prefix: string) {
    this.d.save.seq += 1;
    return `${prefix}-${Date.now().toString(36)}-${this.d.save.seq}`;
  }

  startNormal(nodeId: string): Encounter | null {
    const node = this.d.season.nodes.find((n) => n.id === nodeId);
    if (!node) return null;
    const pool = this.d.bank.nodePool(nodeId);
    if (!pool.kind || !pool.questions.length) return null;
    const id = this.newId('enc');
    const { picked, shortage } = this.pick(pool.questions, this.d.season.encounter.normalQuestions, id);
    return this.open({ id, kind: 'normal', nodeId, chapter: node.chapter, poolKind: pool.kind, questionIds: picked.map((q) => q.id), shortage });
  }

  startGuardian(chapter: string): Encounter | null {
    const pool = this.d.bank.chapterPool(chapter);
    if (!pool.kind || !pool.questions.length) return null;
    const id = this.newId('boss');
    const { picked, shortage } = this.pick(pool.questions, this.d.season.encounter.guardianQuestions, id);
    return this.open({ id, kind: 'guardian', nodeId: null, chapter, poolKind: pool.kind, questionIds: picked.map((q) => q.id), shortage });
  }

  /** 最終試煉可否開始：每區都要有 perRegion 題以上的「同一種」題池（依 poolPriority 取第一個符合者） */
  finalStatus(): FinalStatus {
    const F = this.d.season.finalBoss;
    const chapters = this.d.season.regions.map((r) => r.chapter);
    const base = (kind?: string | null) => ({ guardiansCleared: chapters.filter((c) => this.hasShard(c, kind)).length, regions: chapters.length });
    if (!F?.enabled) return { available: false, kind: null, reason: F?.reason ?? '最終試煉尚未開放', perRegion: {}, ...base() };
    for (const k of F.poolPriority) {
      const perRegion = Object.fromEntries(chapters.map((c) => [c, this.d.bank.chapterPoolOfKind(c, k).length]));
      if (chapters.every((c) => perRegion[c] >= F.perRegion)) return { available: true, kind: k, reason: '', perRegion, ...base(k) };
    }
    const k = F.poolPriority.find((x) => chapters.some((c) => this.d.bank.chapterPoolOfKind(c, x).length)) ?? null;
    const perRegion = k ? Object.fromEntries(chapters.map((c) => [c, this.d.bank.chapterPoolOfKind(c, k).length])) : {};
    return { available: false, kind: null, reason: `內容準備中：每個區域需要至少 ${F.perRegion} 道同類型的已開放題目。`, perRegion, ...base() };
  }

  startFinal(): Encounter | null {
    const F = this.d.season.finalBoss;
    const st = this.finalStatus();
    if (!st.available || !st.kind) return null;
    if (!F.allowEarly && st.guardiansCleared < st.regions) return null;
    const id = this.newId('final');
    const ids: string[] = []; const regionOf: Record<string, string> = {};
    for (const r of this.d.season.regions) {
      const { picked } = this.pick(this.d.bank.chapterPoolOfKind(r.chapter, st.kind), F.perRegion, id + r.chapter);
      for (const q of picked) { ids.push(q.id); regionOf[q.id] = r.chapter; }
    }
    // 若設定總題數少於 區域數×每區題數，依序截斷；多於則不跨區補題（以每區題數為準）
    const qids = ids.slice(0, Math.min(ids.length, F.questions));
    return this.open({ id, kind: 'final', nodeId: null, chapter: 'FINAL', poolKind: st.kind, questionIds: qids, regionOf, shortage: Math.max(0, F.questions - qids.length) });
  }

  /** 區域記憶碎片：kind 省略時以該區目前使用的題池種類判斷（測試／審閱／正式分開計算） */
  hasShard(chapter: string, kind?: string | null) {
    const k = kind === undefined ? this.d.bank.chapterPool(chapter).kind : kind;
    return !!k && !!this.d.save.shards[`${chapter}:${k}`];
  }
  shardChapters(kind?: string | null) { return this.d.season.regions.map((r) => r.chapter).filter((c) => this.hasShard(c, kind)); }
  finalCleared(kind?: string | null) {
    const k = kind === undefined ? this.finalStatus().kind : kind;
    return Object.keys(this.d.save.ledger.events).some((e) => k ? e === `final-clear:${this.d.season.id}:${k}` : e.startsWith(`final-clear:${this.d.season.id}:`));
  }
  /** 第一季通關成就＝尾聲條件：同一題池種類下通過最終試煉，且集齊五枚記憶碎片。事件 ID 去重，只取得一次。 */
  seasonCleared(kind?: string | null) {
    const k = kind === undefined ? this.finalStatus().kind : kind;
    return !!k && !!this.d.save.ledger.events[`season-clear:${this.d.season.id}:${k}`];
  }
  epilogueUnlocked(kind?: string | null) {
    const k = kind === undefined ? this.finalStatus().kind : kind;
    return !!k && this.finalCleared(k) && this.shardChapters(k).length === this.d.season.regions.length;
  }
  private checkSeasonClear(kind: string, enc: Encounter) {
    if (!this.epilogueUnlocked(kind)) return;
    const ev = `season-clear:${this.d.season.id}:${kind}`;
    if (this.d.save.ledger.events[ev]) return;
    this.d.save.ledger.events[ev] = { at: this.now(), xp: 0, coins: 0 };
    enc.seasonClear = true;
  }

  markStory(key: string) {
    if (this.d.save.storySeen[key]) return false;
    this.d.save.storySeen[key] = this.now();
    this.persist();
    return true;
  }
  storySeen(key: string) { return !!this.d.save.storySeen[key]; }

  /** 冒險補給商店：原子交易。txId 重複（雙擊、重送）只成交一次；寫入失敗則整筆回滾。 */
  buy(offerId: string, txId: string): BuyResult {
    const shop = this.d.shop;
    const s = this.d.save;
    const offer = shop?.offers.find((o) => o.id === offerId);
    if (!shop?.enabled || !offer) return { ok: false, reason: '商品不存在或商店未開放' };
    const ev = `purchase:${txId}`;
    if (s.ledger.events[ev]) return { ok: true, duplicate: true, coins: s.ledger.coins, count: this.count(offer.itemId) };
    if (!Number.isInteger(offer.price) || offer.price < 0 || !Number.isInteger(offer.qty) || offer.qty <= 0) return { ok: false, reason: '商品設定錯誤' };
    if (s.ledger.coins < offer.price) return { ok: false, reason: `餘額不足（需要 ${offer.price}，目前 ${s.ledger.coins}）` };
    if (this.count(offer.itemId) + offer.qty > shop.inventoryCap) return { ok: false, reason: `背包最多放 ${shop.inventoryCap} 個` };
    const snap = { coins: s.ledger.coins, inv: { ...s.inventory }, logLen: s.itemLog.length, log: s.itemLog.slice() };
    s.ledger.events[ev] = { at: this.now(), xp: 0, coins: -offer.price, items: { [offer.itemId]: offer.qty } };
    s.ledger.coins -= offer.price;
    this.changeItem(offer.itemId, offer.qty, `shop:${offer.id}:${txId}`);
    if (!this.persist()) {
      delete s.ledger.events[ev]; s.ledger.coins = snap.coins; s.inventory = snap.inv; s.itemLog = snap.log;
      return { ok: false, reason: '存檔寫入失敗，這次購買已取消，喵幣沒有扣除。' };
    }
    return { ok: true, duplicate: false, coins: s.ledger.coins, count: this.count(offer.itemId) };
  }

  purchases() {
    return Object.entries(this.d.save.ledger.events).filter(([k]) => k.startsWith('purchase:')).map(([k, v]) => ({ txId: k.slice(9), ...v })).sort((a, b) => b.at.localeCompare(a.at));
  }

  /**
   * 修復戰：每個待修復題配一道「不同的」變式題（同節點、同池、非原題、非已成功變式），
   * 同一場不重複使用同一變式。以二分圖最大匹配分配，避免貪婪分配漏掉可修復的題。
   */
  planRepair(max = 3): { targets: { target: string; variant: Question | null }[] } {
    const pending = Object.values(this.d.save.repairs).filter((r) => r.status === 'pending')
      .sort((a, b) => a.lastWrongAt.localeCompare(b.lastWrongAt));
    const cands = pending.map((r) => {
      const pool = this.d.bank.nodePool(r.nodeId).questions;
      const excluded = new Set([r.questionId, ...r.variantSuccesses]);
      const tagScore = (q: Question) => q.conceptTags.filter((t) => r.conceptTags.includes(t)).length;
      const strict = this.d.rewards.repair.variantMatch === 'shared-tag';
      return pool.filter((q) => !excluded.has(q.id) && (!strict || tagScore(q) > 0)).sort((a, b) => tagScore(b) - tagScore(a));
    });
    const owner = new Map<string, number>(); // variantId → pending index
    const tryAssign = (i: number, seen: Set<string>): boolean => {
      for (const q of cands[i]) {
        if (seen.has(q.id)) continue;
        seen.add(q.id);
        const cur = owner.get(q.id);
        if (cur === undefined || tryAssign(cur, seen)) { owner.set(q.id, i); return true; }
      }
      return false;
    };
    let matched = 0;
    for (let i = 0; i < pending.length && matched < max; i++) if (tryAssign(i, new Set())) matched++;
    const byIdx = new Map<number, Question>();
    for (const [qid, i] of owner) byIdx.set(i, this.d.bank.byId.get(qid)!);
    return { targets: pending.map((r, i) => ({ target: r.questionId, variant: byIdx.get(i) ?? null })) };
  }

  startRepair(): Encounter | null {
    const plan = this.planRepair().targets.filter((t) => t.variant);
    if (!plan.length) return null;
    const first = this.d.bank.byId.get(plan[0].variant!.id)!;
    const pool = this.d.bank.nodePool(this.d.bank.nodeOf(first)!);
    const id = this.newId('rep');
    const repairTargets: Record<string, string> = {};
    for (const t of plan) repairTargets[t.variant!.id] = t.target;
    return this.open({ id, kind: 'repair', nodeId: null, chapter: first.chapter, poolKind: pool.kind ?? 'demo', questionIds: plan.map((t) => t.variant!.id), repairTargets, shortage: 0 });
  }

  private open(e: Omit<Encounter, 'answers' | 'startedAt' | 'status'>): Encounter {
    const mode: BattleModeId = this.d.battle.defaultMode;
    const max = this.d.battle.modes[mode].maxHearts;
    // 一般冒險：每場開始回滿（refillEachBattle）。挑戰試煉的跨戰鬥保留尚未實作入口。
    const enc: Encounter = { ...e, answers: {}, startedAt: this.now(), status: 'active', mode, hearts: max, maxHearts: max, kibbleUsed: 0, rescues: 0, wrongStreak: 0, guidanceShown: 0 };
    this.d.save.encounters[enc.id] = enc;
    this.d.save.activeEncounterId = enc.id;
    this.persist();
    return enc;
  }

  attemptIdFor(enc: Encounter, qid: string) { return `${enc.id}:${qid}`; }

  private grant(eventId: string, xp: number, coins: number, label: string, items?: Record<string, number>): RewardGrant | null {
    const L = this.d.save.ledger;
    if (L.events[eventId]) return null;
    const hasItems = items && Object.values(items).some((n) => n > 0);
    L.events[eventId] = { at: this.now(), xp, coins, ...(hasItems ? { items } : {}) };
    if (xp === 0 && coins === 0 && !hasItems) return null;
    L.xp += xp; L.coins += coins;
    if (hasItems) for (const [id, n] of Object.entries(items!)) this.changeItem(id, n, 'reward:' + eventId);
    return { eventId, xp, coins, label, ...(hasItems ? { items } : {}) };
  }

  private changeItem(itemId: string, delta: number, reason: string, encounterId?: string) {
    const s = this.d.save;
    s.inventory[itemId] = Math.max(0, (s.inventory[itemId] ?? 0) + delta);
    s.itemLog.push({ at: this.now(), itemId, delta, reason, ...(encounterId ? { encounterId } : {}) });
    if (s.itemLog.length > 300) s.itemLog.splice(0, s.itemLog.length - 300);
  }

  count(itemId: string) { return this.d.save.inventory[itemId] ?? 0; }

  rules(enc: Encounter): BattleModeRules { return this.d.battle.modes[enc.mode ?? this.d.battle.defaultMode] ?? this.d.battle.modes.adventure; }
  heartsOf(enc: Encounter) { const max = enc.maxHearts ?? this.rules(enc).maxHearts; return { hearts: enc.hearts ?? max, max }; }

  /** 貓乾乾：戰鬥中恢復愛心。檢查數量、每場上限、愛心已滿、記憶修復是否允許。 */
  kibbleStatus(encId: string): { usable: boolean; reason: string; left: number; usedThisBattle: number; limit: number } {
    const enc = this.d.save.encounters[encId];
    const left = this.count(this.d.battle.kibble.itemId);
    const k = enc ? this.rules(enc).kibble : this.d.battle.modes.adventure.kibble;
    const used = enc?.kibbleUsed ?? 0;
    const base = { left, usedThisBattle: used, limit: k.maxUsesPerBattle };
    if (!enc || enc.status !== 'active') return { usable: false, reason: '戰鬥已結束', ...base };
    if (!k.allowed || (enc.kind === 'repair' && !k.allowInRepair)) return { usable: false, reason: '記憶修復不會失去愛心，不需要貓乾乾', ...base };
    if (left <= 0) return { usable: false, reason: '沒有貓乾乾了', ...base };
    if (used >= k.maxUsesPerBattle) return { usable: false, reason: `本場已用 ${used} 個（上限 ${k.maxUsesPerBattle}）`, ...base };
    const { hearts, max } = this.heartsOf(enc);
    if (hearts >= max) return { usable: false, reason: '愛心已滿', ...base };
    return { usable: true, reason: '', ...base };
  }

  useKibble(encId: string): KibbleResult {
    const st = this.kibbleStatus(encId);
    if (!st.usable) return { ok: false, reason: st.reason };
    const enc = this.d.save.encounters[encId];
    const itemId = this.d.battle.kibble.itemId;
    const { hearts, max } = this.heartsOf(enc);
    const healed = Math.min(this.rules(enc).kibble.healHearts, max - hearts);
    enc.hearts = hearts + healed; enc.maxHearts = max;
    enc.kibbleUsed = (enc.kibbleUsed ?? 0) + 1;
    this.changeItem(itemId, -1, 'use:battle', enc.id);
    this.persist();
    return { ok: true, healed, hearts: enc.hearts, left: this.count(itemId) };
  }

  /** 提交作答。同一 attemptId 重複提交（雙擊、重送）不會重複記錄或發獎。 */
  submit(encId: string, qid: string, submitted: SubmittedAnswer, meta: SubmitMeta = {}): SubmitResult {
    const s = this.d.save;
    const enc = s.encounters[encId];
    if (!enc || enc.status !== 'active' || !enc.questionIds.includes(qid)) throw new Error('戰鬥不存在或已結束');
    const prev = enc.answers[qid];
    if (prev) return { correct: prev.correct, duplicate: true, rewards: [], repaired: [], damage: 0, rescued: false, guidance: false, hearts: this.heartsOf(enc).hearts, ended: false };
    const q = this.d.bank.byId.get(qid);
    if (!q) throw new Error('題目不存在：' + qid);
    const correct = grade(q, submitted);
    const at = this.now();
    const heartsBefore = this.heartsOf(enc).hearts;
    const firstAttempt = !s.questionStats[q.id];
    const attemptId = this.attemptIdFor(enc, qid);
    const nodeId = this.d.bank.nodeOf(q)!;
    enc.answers[qid] = { attemptId, correct, submitted };
    s.attempts.push({ attemptId, questionId: q.id, revision: q.revision, seasonId: this.d.season.id, nodeId, encounterId: enc.id,
      context: enc.kind, submittedAnswer: submitted, correct, answeredAt: at, mode: enc.poolKind });
    const st = s.questionStats[q.id] ?? { attempts: 0, wrong: 0, lastCorrect: false, lastAnsweredAt: at, revision: q.revision };
    st.attempts++; st.lastCorrect = correct; st.lastAnsweredAt = at; st.revision = q.revision;
    if (!correct) { st.wrong++; st.firstWrongAt ??= at; }
    const rewards: RewardGrant[] = [];
    const repaired: string[] = [];
    const R = this.d.rewards;
    if (correct && !st.firstCorrectAt) {
      st.firstCorrectAt = at;
    }
    s.questionStats[q.id] = st;
    if (correct) {
      const g = this.grant(`first-correct:${this.d.season.id}:${q.id}`, R.firstCorrect.xp, R.firstCorrect.coins, '首次答對');
      if (g) rewards.push(g);
    } else {
      const r = s.repairs[q.id];
      if (r) { r.lastWrongAt = at; if (r.status === 'repaired') { r.status = 'pending'; r.variantSuccesses = []; delete r.repairedAt; } }
      else s.repairs[q.id] = { questionId: q.id, nodeId, conceptTags: q.conceptTags, firstWrongAt: at, lastWrongAt: at, status: 'pending', variantSuccesses: [] };
    }
    // 修復：只有修復戰中、答對「不同於原題」的變式才計入
    const target = enc.repairTargets?.[q.id];
    if (correct && target && target !== q.id) {
      const r = s.repairs[target];
      if (r && r.status === 'pending' && !r.variantSuccesses.includes(q.id)) {
        r.variantSuccesses.push(q.id);
        if (r.variantSuccesses.length >= R.repair.variantsRequired) {
          r.status = 'repaired'; r.repairedAt = at; repaired.push(target);
          const g = this.grant(`first-repair:${this.d.season.id}:${target}`, R.firstRepair.xp, R.firstRepair.coins, '首次修復');
          if (g) rewards.push(g);
        }
      }
    }
    (enc.rewards ??= []).push(...rewards);
    // 愛心：答錯扣愛心（只影響演出與事件，不影響判分與獎勵）
    let damage = 0, rescued = false, guidance = false, ended = false;
    const rules = this.rules(enc);
    const G = this.d.battle.guidance;
    if (correct) enc.wrongStreak = 0;
    else {
      enc.wrongStreak = (enc.wrongStreak ?? 0) + 1;
      damage = rules.damagePerWrong[enc.kind] ?? rules.damagePerWrong.guardian;
      const { hearts, max } = this.heartsOf(enc);
      let next = Math.max(0, hearts - damage);
      if (next === 0 && damage > 0) {
        if (rules.rescue.enabled) {
          // 導師的守護：恢復愛心，不扣喵幣、經驗或學習成果
          next = Math.min(max, rules.rescue.restoreHearts); rescued = true; enc.rescues = (enc.rescues ?? 0) + 1;
          enc.wrongStreak = 0;
        } else if (rules.endOnZero) ended = true; // 挑戰試煉預留：歸零結束本次挑戰（尚無入口）
      }
      enc.hearts = next; enc.maxHearts = max;
      // 學習引導：連錯達門檻（之後每 repeatEvery 題一次）；同回合救援優先，不重複出現
      const n = enc.wrongStreak ?? 0;
      if (!rescued && G.enabled && n >= G.consecutiveWrong && (n - G.consecutiveWrong) % Math.max(1, G.repeatEvery) === 0) {
        guidance = true; enc.guidanceShown = (enc.guidanceShown ?? 0) + 1;
      }
    }
    this.persist();
    try {
      this.d.onAttempt?.({ attemptId, encounterId: enc.id, questionId: q.id, revision: q.revision, contentHash: q.contentHash ?? '', seasonId: this.d.season.id,
        chapter: q.chapter, nodeId, conceptTags: q.conceptTags, answer: submitted, displayOrder: meta.displayOrder ?? (q.options ?? []).map((o) => o.id),
        correct, firstAttempt, context: enc.kind, poolKind: enc.poolKind, timeMs: Math.max(0, Math.round(meta.timeMs ?? 0)), heartsBefore, heartsAfter: this.heartsOf(enc).hearts, clientTime: at });
    } catch { /* 紀錄失敗不影響作答 */ }
    return { correct, duplicate: false, rewards, repaired, damage, rescued, guidance, hearts: this.heartsOf(enc).hearts, ended };
  }

  finish(encId: string): Encounter {
    const s = this.d.save;
    const enc = s.encounters[encId];
    if (!enc) throw new Error('戰鬥不存在');
    if (enc.status !== 'active') return enc;
    const answered = enc.questionIds.filter((id) => enc.answers[id]);
    if (answered.length < enc.questionIds.length) throw new Error('尚有未作答題目');
    const correct = answered.filter((id) => enc.answers[id].correct).length;
    enc.status = 'finished'; enc.finishedAt = this.now();
    enc.outcome = outcomeOf(correct, enc.questionIds.length);
    enc.rewards ??= [];
    if (enc.kind === 'normal' && enc.nodeId) {
      const np = s.nodes[enc.nodeId] ?? { status: 'practiced', bestScore: 0, bestTotal: 0, finished: 0 };
      np.finished++;
      if (correct > np.bestScore || np.bestTotal === 0) { np.bestScore = correct; np.bestTotal = enc.questionIds.length; }
      // 題池不足（shortage>0）時不算完整修復節點，避免以 1 題冒充 3 題
      if (enc.outcome === 'full' && enc.shortage === 0) {
        np.status = 'cleared';
        const R = this.d.rewards.nodeFirstFullClear;
        const g = this.grant(`node-clear:${this.d.season.id}:${enc.nodeId}:${enc.poolKind}`, R.xp, R.coins, '節點首次完整修復', R.items);
        if (g) enc.rewards!.push(g);
      }
      s.nodes[enc.nodeId] = np;
    }
    if (enc.kind === 'guardian' && enc.outcome === 'full' && enc.shortage === 0) {
      this.grant(`guardian-clear:${this.d.season.id}:${enc.chapter}:${enc.poolKind}`, 0, 0, '守護者解除迷霧');
      // 區域記憶碎片：每區每種題池只取得一次
      const key = `${enc.chapter}:${enc.poolKind}`;
      if (!s.shards[key]) { s.shards[key] = { chapter: enc.chapter, poolKind: enc.poolKind, at: this.now() }; enc.newShard = enc.chapter; }
      this.checkSeasonClear(enc.poolKind, enc);
    }
    if (enc.kind === 'final') {
      const F = this.d.season.finalBoss;
      const weak = [...new Set(enc.questionIds.filter((id) => !enc.answers[id].correct).map((id) => enc.regionOf?.[id]).filter((x): x is string => !!x))];
      const pass = enc.shortage === 0 && correct >= F.passScore;
      enc.finalResult = { score: correct, total: enc.questionIds.length, passScore: F.passScore, pass, weak };
      if (pass) {
        const g = this.grant(`final-clear:${this.d.season.id}:${enc.poolKind}`, F.reward.xp, F.reward.coins, '最終試煉首次通過', F.reward.items);
        if (g) enc.rewards.push(g);
        this.checkSeasonClear(enc.poolKind, enc);
      }
    }
    if (s.activeEncounterId === encId) s.activeEncounterId = null;
    this.persist();
    return enc;
  }

  /** 放棄未完成戰鬥：已提交題目保留於日誌，未提交不算 */
  abandon(encId: string) {
    const enc = this.d.save.encounters[encId];
    if (enc && enc.status === 'active') { enc.status = 'abandoned'; enc.finishedAt = this.now(); }
    if (this.d.save.activeEncounterId === encId) this.d.save.activeEncounterId = null;
    this.persist();
  }

  /** 守護者已解除＝已取得該區記憶碎片（依目前題池種類） */
  guardianCleared(chapter: string) { return this.hasShard(chapter); }
  trialsCompleted() { return this.d.season.nodes.filter((n) => this.nodeStatus(n.id) === 'cleared').length; }

  nodeStatus(nodeId: string): 'unexplored' | 'practiced' | 'cleared' {
    return this.d.save.nodes[nodeId]?.status ?? 'unexplored';
  }
  pendingRepairs(nodeId?: string) {
    return Object.values(this.d.save.repairs).filter((r) => r.status === 'pending' && (!nodeId || r.nodeId === nodeId)).length;
  }
}
