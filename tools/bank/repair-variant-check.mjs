// 自動由 scripts/bank/repair-variant-check.ts 打包

// scripts/bank/repair-variant-check.ts
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// src/data/validate.ts
var TYPES = ["single_choice", "true_false", "error_spot", "numeric", "table", "graph"];
var STATUS = ["draft", "reviewed", "published", "retired"];
function validateQuestion(q) {
  const e = [];
  const isStr = (v) => typeof v === "string" && v.trim() !== "";
  if (!isStr(q?.id)) return ["\u7F3A\u5C11 id"];
  if (!Number.isInteger(q.revision) || q.revision < 1) e.push("revision \u5FC5\u9808\u70BA\u6B63\u6574\u6578");
  if (!isStr(q.chapter)) e.push("\u7F3A\u5C11 chapter");
  if (q.section !== null && typeof q.section !== "string") e.push("section \u5FC5\u9808\u70BA\u5B57\u4E32\u6216 null");
  if (!Array.isArray(q.conceptTags)) e.push("conceptTags \u5FC5\u9808\u70BA\u9663\u5217");
  if (!TYPES.includes(q.type)) e.push("type \u4E0D\u652F\u63F4\uFF1A" + q.type);
  if (![1, 2, 3].includes(q.difficulty)) e.push("difficulty \u5FC5\u9808\u70BA 1\u20133");
  if (!isStr(q.stem)) e.push("\u7F3A\u5C11 stem");
  if (!isStr(q.explanation)) e.push("\u7F3A\u5C11 explanation");
  if (!STATUS.includes(q.status)) e.push("status \u4E0D\u6B63\u78BA");
  const a = q.answer;
  if (!a || a.kind !== "option" && a.kind !== "numeric") e.push("answer.kind \u5FC5\u9808\u70BA option \u6216 numeric");
  else if (a.kind === "option") {
    const opts = q.options;
    if (!Array.isArray(opts) || opts.length < 2) e.push("\u9078\u9805\u984C\u81F3\u5C11 2 \u500B\u9078\u9805");
    else {
      const ids = opts.map((o) => o?.id);
      if (new Set(ids).size !== ids.length) e.push("\u9078\u9805 id \u91CD\u8907");
      if (opts.some((o) => !isStr(o?.id) || !isStr(o?.text))) e.push("\u9078\u9805\u9700\u6709 id \u8207 text");
      if (!ids.includes(a.optionId)) e.push("\u7B54\u6848 optionId \u4E0D\u5728\u9078\u9805\u4E2D");
      if (q.type === "true_false" && opts.length !== 2) e.push("\u662F\u975E\u984C\u56FA\u5B9A 2 \u500B\u9078\u9805");
    }
  } else {
    if (typeof a.value !== "number" || !Number.isFinite(a.value)) e.push("numeric value \u5FC5\u9808\u70BA\u6709\u9650\u6578\u5B57");
    if (typeof a.tolerance !== "number" || !(a.tolerance >= 0)) e.push("numeric tolerance \u5FC5\u9808\u70BA\u975E\u8CA0\u6578");
  }
  if (q.media !== void 0) {
    if (!Array.isArray(q.media)) e.push("media \u5FC5\u9808\u70BA\u9663\u5217");
    else for (const m of q.media) {
      if (m?.kind !== "svg" || !isStr(m.src) || !isStr(m.alt)) e.push('media \u9700\u70BA {kind:"svg",src,alt}');
    }
  }
  if (q.type === "graph" && !(q.media && q.media.length)) e.push("graph \u984C\u9700\u8981 media");
  if (q.table !== void 0) {
    const t = q.table;
    if (!Array.isArray(t?.columns) || !Array.isArray(t?.rows)) e.push("table \u9700\u6709 columns \u8207 rows");
    else if (t.rows.some((r) => !Array.isArray(r) || r.length !== t.columns.length)) e.push("table \u6BCF\u5217\u6B04\u6578\u9700\u8207 columns \u4E00\u81F4");
  }
  if (q.type === "table" && !q.table && q.textFormat !== "html-subset") e.push("table \u984C\u9700\u8981 table");
  return e;
}
function nodeForSection(season2, section) {
  if (!section) return null;
  for (const n of season2.nodes) {
    if (n.id === section) return n.id;
    const wl = season2.sectionWhitelist[n.id];
    if (Array.isArray(wl) && wl.includes(section)) return n.id;
  }
  return null;
}

// src/data/bank.ts
var QuestionBank = class {
  byId = /* @__PURE__ */ new Map();
  pools = /* @__PURE__ */ new Map();
  issues = [];
  missingFiles = [];
  season;
  opts;
  constructor(season2, opts) {
    this.season = season2;
    this.opts = opts;
    for (const n of season2.nodes) this.pools.set(n.id, { official: [], demo: [], review: [] });
  }
  add(file, data, source) {
    if (!data || data.schemaVersion !== 1 || !Array.isArray(data.questions)) {
      this.missingFiles.push(file);
      return;
    }
    for (const q of data.questions) {
      const errs = validateQuestion(q);
      if (errs.length) {
        this.issues.push({ questionId: q?.id ?? "?", file, reason: errs.join("\uFF1B") });
        continue;
      }
      if (this.byId.has(q.id)) {
        this.issues.push({ questionId: q.id, file, reason: "\u984C\u76EE ID \u91CD\u8907\uFF0C\u7565\u904E" });
        continue;
      }
      const nodeId = nodeForSection(this.season, q.section);
      if (!nodeId) {
        this.issues.push({ questionId: q.id, file, reason: `section ${q.section ?? "null"} \u4E0D\u5728\u672C\u5B63\u7BC4\u570D\uFF0C\u4E0D\u5165\u6C60` });
        continue;
      }
      let kind = null;
      if (source === "review") kind = this.opts.reviewMode && q.status !== "retired" ? "review" : null;
      else if (q.mode === "demo") kind = this.opts.allowDemo && q.status !== "retired" ? "demo" : null;
      else if (q.status === "published") kind = "official";
      if (!kind) {
        this.issues.push({ questionId: q.id, file, reason: `\u72C0\u614B ${q.status}${q.mode ? "/" + q.mode : ""} \u4E0D\u958B\u653E` });
        continue;
      }
      this.byId.set(q.id, q);
      this.pools.get(nodeId)[kind].push(q);
    }
  }
  nodePool(nodeId) {
    const p = this.pools.get(nodeId);
    if (!p) return { nodeId, kind: null, questions: [] };
    for (const k of ["official", "review", "demo"]) {
      if (p[k].length) return { nodeId, kind: k, questions: p[k] };
    }
    return { nodeId, kind: null, questions: [] };
  }
  /** 區域守護者：整區同一種池（取該區第一個可用池種類） */
  chapterPool(chapter) {
    const nodes = this.season.nodes.filter((n) => n.chapter === chapter);
    for (const k of ["official", "review", "demo"]) {
      const qs = nodes.flatMap((n) => this.pools.get(n.id)?.[k] ?? []);
      if (qs.length) return { kind: k, questions: qs };
    }
    return { kind: null, questions: [] };
  }
  /** 指定池種類的整區題目（最終試煉用：全區同一種池） */
  chapterPoolOfKind(chapter, kind) {
    return this.season.nodes.filter((n) => n.chapter === chapter).flatMap((n) => this.pools.get(n.id)?.[kind] ?? []);
  }
  nodeOf(q) {
    return nodeForSection(this.season, q.section);
  }
};

// src/engine/grading.ts
function grade(q, submitted) {
  const a = q.answer;
  if (a.kind === "option") {
    if (submitted.kind !== "option") return false;
    if (!q.options?.some((o) => o.id === submitted.optionId)) return false;
    return submitted.optionId === a.optionId;
  }
  if (submitted.kind !== "numeric" || !Number.isFinite(submitted.value)) return false;
  return Math.abs(submitted.value - a.value) <= Math.max(0, a.tolerance) + 1e-9;
}
function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = h << 13 | h >>> 19;
  }
  return h >>> 0;
}
function rng(seed) {
  let a = hashSeed(seed);
  return () => {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rand) {
  const out2 = arr.slice();
  for (let i = out2.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out2[i], out2[j]] = [out2[j], out2[i]];
  }
  return out2;
}

// src/engine/game.ts
function outcomeOf(correct, total) {
  if (total > 0 && correct === total) return "full";
  return correct > 0 ? "partial" : "pending";
}
var GameEngine = class {
  d;
  constructor(d) {
    this.d = d;
    const s = d.save;
    s.inventory ??= {};
    s.itemLog ??= [];
    s.storySeen ??= {};
    s.shards ??= {};
    const k = d.battle.kibble;
    const g = this.grant(`starter-kit:${d.season.id}`, 0, 0, "\u8D77\u59CB\u88DC\u7D66", k.starterCount ? { [k.itemId]: k.starterCount } : void 0);
    if (g) this.persist();
  }
  now() {
    return this.d.now ? this.d.now() : (/* @__PURE__ */ new Date()).toISOString();
  }
  persist() {
    return this.d.persist?.() !== false;
  }
  get save() {
    return this.d.save;
  }
  /** 抽題：不重複；優先未作答 → 曾答錯 → 其他。不跨節點、不跨池補題。 */
  pick(pool, n, seed, exclude = /* @__PURE__ */ new Set()) {
    const stats = this.d.save.questionStats;
    const cand = shuffle(pool.filter((q) => !exclude.has(q.id)), rng(seed));
    const rank = (q) => !stats[q.id] ? 0 : !stats[q.id].lastCorrect ? 1 : 2;
    cand.sort((a, b) => rank(a) - rank(b));
    const picked = cand.slice(0, n);
    return { picked, shortage: Math.max(0, n - picked.length) };
  }
  newId(prefix) {
    this.d.save.seq += 1;
    return `${prefix}-${Date.now().toString(36)}-${this.d.save.seq}`;
  }
  startNormal(nodeId) {
    const node = this.d.season.nodes.find((n) => n.id === nodeId);
    if (!node) return null;
    const pool = this.d.bank.nodePool(nodeId);
    if (!pool.kind || !pool.questions.length) return null;
    const id = this.newId("enc");
    const { picked, shortage } = this.pick(pool.questions, this.d.season.encounter.normalQuestions, id);
    return this.open({ id, kind: "normal", nodeId, chapter: node.chapter, poolKind: pool.kind, questionIds: picked.map((q) => q.id), shortage });
  }
  startGuardian(chapter) {
    const pool = this.d.bank.chapterPool(chapter);
    if (!pool.kind || !pool.questions.length) return null;
    const id = this.newId("boss");
    const { picked, shortage } = this.pick(pool.questions, this.d.season.encounter.guardianQuestions, id);
    return this.open({ id, kind: "guardian", nodeId: null, chapter, poolKind: pool.kind, questionIds: picked.map((q) => q.id), shortage });
  }
  /** 最終試煉可否開始：每區都要有 perRegion 題以上的「同一種」題池（依 poolPriority 取第一個符合者） */
  finalStatus() {
    const F = this.d.season.finalBoss;
    const chapters = this.d.season.regions.map((r) => r.chapter);
    const base = (kind) => ({ guardiansCleared: chapters.filter((c) => this.hasShard(c, kind)).length, regions: chapters.length });
    if (!F?.enabled) return { available: false, kind: null, reason: F?.reason ?? "\u6700\u7D42\u8A66\u7149\u5C1A\u672A\u958B\u653E", perRegion: {}, ...base() };
    for (const k2 of F.poolPriority) {
      const perRegion2 = Object.fromEntries(chapters.map((c) => [c, this.d.bank.chapterPoolOfKind(c, k2).length]));
      if (chapters.every((c) => perRegion2[c] >= F.perRegion)) return { available: true, kind: k2, reason: "", perRegion: perRegion2, ...base(k2) };
    }
    const k = F.poolPriority.find((x) => chapters.some((c) => this.d.bank.chapterPoolOfKind(c, x).length)) ?? null;
    const perRegion = k ? Object.fromEntries(chapters.map((c) => [c, this.d.bank.chapterPoolOfKind(c, k).length])) : {};
    return { available: false, kind: null, reason: `\u5167\u5BB9\u6E96\u5099\u4E2D\uFF1A\u6BCF\u500B\u5340\u57DF\u9700\u8981\u81F3\u5C11 ${F.perRegion} \u9053\u540C\u985E\u578B\u7684\u5DF2\u958B\u653E\u984C\u76EE\u3002`, perRegion, ...base() };
  }
  startFinal() {
    const F = this.d.season.finalBoss;
    const st = this.finalStatus();
    if (!st.available || !st.kind) return null;
    if (!F.allowEarly && st.guardiansCleared < st.regions) return null;
    const id = this.newId("final");
    const ids = [];
    const regionOf = {};
    for (const r of this.d.season.regions) {
      const { picked } = this.pick(this.d.bank.chapterPoolOfKind(r.chapter, st.kind), F.perRegion, id + r.chapter);
      for (const q of picked) {
        ids.push(q.id);
        regionOf[q.id] = r.chapter;
      }
    }
    const qids = ids.slice(0, Math.min(ids.length, F.questions));
    return this.open({ id, kind: "final", nodeId: null, chapter: "FINAL", poolKind: st.kind, questionIds: qids, regionOf, shortage: Math.max(0, F.questions - qids.length) });
  }
  /** 區域記憶碎片：kind 省略時以該區目前使用的題池種類判斷（測試／審閱／正式分開計算） */
  hasShard(chapter, kind) {
    const k = kind === void 0 ? this.d.bank.chapterPool(chapter).kind : kind;
    return !!k && !!this.d.save.shards[`${chapter}:${k}`];
  }
  shardChapters(kind) {
    return this.d.season.regions.map((r) => r.chapter).filter((c) => this.hasShard(c, kind));
  }
  finalCleared(kind) {
    const k = kind === void 0 ? this.finalStatus().kind : kind;
    return Object.keys(this.d.save.ledger.events).some((e) => k ? e === `final-clear:${this.d.season.id}:${k}` : e.startsWith(`final-clear:${this.d.season.id}:`));
  }
  /** 第一季通關成就＝尾聲條件：同一題池種類下通過最終試煉，且集齊五枚記憶碎片。事件 ID 去重，只取得一次。 */
  seasonCleared(kind) {
    const k = kind === void 0 ? this.finalStatus().kind : kind;
    return !!k && !!this.d.save.ledger.events[`season-clear:${this.d.season.id}:${k}`];
  }
  epilogueUnlocked(kind) {
    const k = kind === void 0 ? this.finalStatus().kind : kind;
    return !!k && this.finalCleared(k) && this.shardChapters(k).length === this.d.season.regions.length;
  }
  checkSeasonClear(kind, enc) {
    if (!this.epilogueUnlocked(kind)) return;
    const ev = `season-clear:${this.d.season.id}:${kind}`;
    if (this.d.save.ledger.events[ev]) return;
    this.d.save.ledger.events[ev] = { at: this.now(), xp: 0, coins: 0 };
    enc.seasonClear = true;
  }
  markStory(key) {
    if (this.d.save.storySeen[key]) return false;
    this.d.save.storySeen[key] = this.now();
    this.persist();
    return true;
  }
  storySeen(key) {
    return !!this.d.save.storySeen[key];
  }
  /** 冒險補給商店：原子交易。txId 重複（雙擊、重送）只成交一次；寫入失敗則整筆回滾。 */
  buy(offerId, txId) {
    const shop = this.d.shop;
    const s = this.d.save;
    const offer = shop?.offers.find((o) => o.id === offerId);
    if (!shop?.enabled || !offer) return { ok: false, reason: "\u5546\u54C1\u4E0D\u5B58\u5728\u6216\u5546\u5E97\u672A\u958B\u653E" };
    const ev = `purchase:${txId}`;
    if (s.ledger.events[ev]) return { ok: true, duplicate: true, coins: s.ledger.coins, count: this.count(offer.itemId) };
    if (!Number.isInteger(offer.price) || offer.price < 0 || !Number.isInteger(offer.qty) || offer.qty <= 0) return { ok: false, reason: "\u5546\u54C1\u8A2D\u5B9A\u932F\u8AA4" };
    if (s.ledger.coins < offer.price) return { ok: false, reason: `\u9918\u984D\u4E0D\u8DB3\uFF08\u9700\u8981 ${offer.price}\uFF0C\u76EE\u524D ${s.ledger.coins}\uFF09` };
    if (this.count(offer.itemId) + offer.qty > shop.inventoryCap) return { ok: false, reason: `\u80CC\u5305\u6700\u591A\u653E ${shop.inventoryCap} \u500B` };
    const snap = { coins: s.ledger.coins, inv: { ...s.inventory }, logLen: s.itemLog.length, log: s.itemLog.slice() };
    s.ledger.events[ev] = { at: this.now(), xp: 0, coins: -offer.price, items: { [offer.itemId]: offer.qty } };
    s.ledger.coins -= offer.price;
    this.changeItem(offer.itemId, offer.qty, `shop:${offer.id}:${txId}`);
    if (!this.persist()) {
      delete s.ledger.events[ev];
      s.ledger.coins = snap.coins;
      s.inventory = snap.inv;
      s.itemLog = snap.log;
      return { ok: false, reason: "\u5B58\u6A94\u5BEB\u5165\u5931\u6557\uFF0C\u9019\u6B21\u8CFC\u8CB7\u5DF2\u53D6\u6D88\uFF0C\u55B5\u5E63\u6C92\u6709\u6263\u9664\u3002" };
    }
    return { ok: true, duplicate: false, coins: s.ledger.coins, count: this.count(offer.itemId) };
  }
  purchases() {
    return Object.entries(this.d.save.ledger.events).filter(([k]) => k.startsWith("purchase:")).map(([k, v]) => ({ txId: k.slice(9), ...v })).sort((a, b) => b.at.localeCompare(a.at));
  }
  /**
   * 修復戰：每個待修復題配一道「不同的」變式題（同節點、同池、非原題、非已成功變式），
   * 同一場不重複使用同一變式。以二分圖最大匹配分配，避免貪婪分配漏掉可修復的題。
   */
  planRepair(max = 3) {
    const pending = Object.values(this.d.save.repairs).filter((r) => r.status === "pending").sort((a, b) => a.lastWrongAt.localeCompare(b.lastWrongAt));
    const cands = pending.map((r) => {
      const pool = this.d.bank.nodePool(r.nodeId).questions;
      const excluded = /* @__PURE__ */ new Set([r.questionId, ...r.variantSuccesses]);
      const tagScore = (q) => q.conceptTags.filter((t) => r.conceptTags.includes(t)).length;
      const strict = this.d.rewards.repair.variantMatch === "shared-tag";
      return pool.filter((q) => !excluded.has(q.id) && (!strict || tagScore(q) > 0)).sort((a, b) => tagScore(b) - tagScore(a));
    });
    const owner = /* @__PURE__ */ new Map();
    const tryAssign = (i, seen) => {
      for (const q of cands[i]) {
        if (seen.has(q.id)) continue;
        seen.add(q.id);
        const cur = owner.get(q.id);
        if (cur === void 0 || tryAssign(cur, seen)) {
          owner.set(q.id, i);
          return true;
        }
      }
      return false;
    };
    let matched = 0;
    for (let i = 0; i < pending.length && matched < max; i++) if (tryAssign(i, /* @__PURE__ */ new Set())) matched++;
    const byIdx = /* @__PURE__ */ new Map();
    for (const [qid, i] of owner) byIdx.set(i, this.d.bank.byId.get(qid));
    return { targets: pending.map((r, i) => ({ target: r.questionId, variant: byIdx.get(i) ?? null })) };
  }
  startRepair() {
    const plan = this.planRepair().targets.filter((t) => t.variant);
    if (!plan.length) return null;
    const first = this.d.bank.byId.get(plan[0].variant.id);
    const pool = this.d.bank.nodePool(this.d.bank.nodeOf(first));
    const id = this.newId("rep");
    const repairTargets = {};
    for (const t of plan) repairTargets[t.variant.id] = t.target;
    return this.open({ id, kind: "repair", nodeId: null, chapter: first.chapter, poolKind: pool.kind ?? "demo", questionIds: plan.map((t) => t.variant.id), repairTargets, shortage: 0 });
  }
  open(e) {
    const mode = this.d.battle.defaultMode;
    const max = this.d.battle.modes[mode].maxHearts;
    const enc = { ...e, answers: {}, startedAt: this.now(), status: "active", mode, hearts: max, maxHearts: max, kibbleUsed: 0, rescues: 0, wrongStreak: 0, guidanceShown: 0 };
    this.d.save.encounters[enc.id] = enc;
    this.d.save.activeEncounterId = enc.id;
    this.persist();
    return enc;
  }
  attemptIdFor(enc, qid) {
    return `${enc.id}:${qid}`;
  }
  grant(eventId, xp, coins, label, items) {
    const L = this.d.save.ledger;
    if (L.events[eventId]) return null;
    const hasItems = items && Object.values(items).some((n) => n > 0);
    L.events[eventId] = { at: this.now(), xp, coins, ...hasItems ? { items } : {} };
    if (xp === 0 && coins === 0 && !hasItems) return null;
    L.xp += xp;
    L.coins += coins;
    if (hasItems) for (const [id, n] of Object.entries(items)) this.changeItem(id, n, "reward:" + eventId);
    return { eventId, xp, coins, label, ...hasItems ? { items } : {} };
  }
  changeItem(itemId, delta, reason, encounterId) {
    const s = this.d.save;
    s.inventory[itemId] = Math.max(0, (s.inventory[itemId] ?? 0) + delta);
    s.itemLog.push({ at: this.now(), itemId, delta, reason, ...encounterId ? { encounterId } : {} });
    if (s.itemLog.length > 300) s.itemLog.splice(0, s.itemLog.length - 300);
  }
  count(itemId) {
    return this.d.save.inventory[itemId] ?? 0;
  }
  rules(enc) {
    return this.d.battle.modes[enc.mode ?? this.d.battle.defaultMode] ?? this.d.battle.modes.adventure;
  }
  heartsOf(enc) {
    const max = enc.maxHearts ?? this.rules(enc).maxHearts;
    return { hearts: enc.hearts ?? max, max };
  }
  /** 貓乾乾：戰鬥中恢復愛心。檢查數量、每場上限、愛心已滿、記憶修復是否允許。 */
  kibbleStatus(encId) {
    const enc = this.d.save.encounters[encId];
    const left = this.count(this.d.battle.kibble.itemId);
    const k = enc ? this.rules(enc).kibble : this.d.battle.modes.adventure.kibble;
    const used = enc?.kibbleUsed ?? 0;
    const base = { left, usedThisBattle: used, limit: k.maxUsesPerBattle };
    if (!enc || enc.status !== "active") return { usable: false, reason: "\u6230\u9B25\u5DF2\u7D50\u675F", ...base };
    if (!k.allowed || enc.kind === "repair" && !k.allowInRepair) return { usable: false, reason: "\u8A18\u61B6\u4FEE\u5FA9\u4E0D\u6703\u5931\u53BB\u611B\u5FC3\uFF0C\u4E0D\u9700\u8981\u8C93\u4E7E\u4E7E", ...base };
    if (left <= 0) return { usable: false, reason: "\u6C92\u6709\u8C93\u4E7E\u4E7E\u4E86", ...base };
    if (used >= k.maxUsesPerBattle) return { usable: false, reason: `\u672C\u5834\u5DF2\u7528 ${used} \u500B\uFF08\u4E0A\u9650 ${k.maxUsesPerBattle}\uFF09`, ...base };
    const { hearts, max } = this.heartsOf(enc);
    if (hearts >= max) return { usable: false, reason: "\u611B\u5FC3\u5DF2\u6EFF", ...base };
    return { usable: true, reason: "", ...base };
  }
  useKibble(encId) {
    const st = this.kibbleStatus(encId);
    if (!st.usable) return { ok: false, reason: st.reason };
    const enc = this.d.save.encounters[encId];
    const itemId = this.d.battle.kibble.itemId;
    const { hearts, max } = this.heartsOf(enc);
    const healed = Math.min(this.rules(enc).kibble.healHearts, max - hearts);
    enc.hearts = hearts + healed;
    enc.maxHearts = max;
    enc.kibbleUsed = (enc.kibbleUsed ?? 0) + 1;
    this.changeItem(itemId, -1, "use:battle", enc.id);
    this.persist();
    return { ok: true, healed, hearts: enc.hearts, left: this.count(itemId) };
  }
  /** 提交作答。同一 attemptId 重複提交（雙擊、重送）不會重複記錄或發獎。 */
  submit(encId, qid, submitted) {
    const s = this.d.save;
    const enc = s.encounters[encId];
    if (!enc || enc.status !== "active" || !enc.questionIds.includes(qid)) throw new Error("\u6230\u9B25\u4E0D\u5B58\u5728\u6216\u5DF2\u7D50\u675F");
    const prev = enc.answers[qid];
    if (prev) return { correct: prev.correct, duplicate: true, rewards: [], repaired: [], damage: 0, rescued: false, guidance: false, hearts: this.heartsOf(enc).hearts, ended: false };
    const q = this.d.bank.byId.get(qid);
    if (!q) throw new Error("\u984C\u76EE\u4E0D\u5B58\u5728\uFF1A" + qid);
    const correct = grade(q, submitted);
    const at = this.now();
    const attemptId = this.attemptIdFor(enc, qid);
    const nodeId = this.d.bank.nodeOf(q);
    enc.answers[qid] = { attemptId, correct, submitted };
    s.attempts.push({
      attemptId,
      questionId: q.id,
      revision: q.revision,
      seasonId: this.d.season.id,
      nodeId,
      encounterId: enc.id,
      context: enc.kind,
      submittedAnswer: submitted,
      correct,
      answeredAt: at,
      mode: enc.poolKind
    });
    const st = s.questionStats[q.id] ?? { attempts: 0, wrong: 0, lastCorrect: false, lastAnsweredAt: at, revision: q.revision };
    st.attempts++;
    st.lastCorrect = correct;
    st.lastAnsweredAt = at;
    st.revision = q.revision;
    if (!correct) {
      st.wrong++;
      st.firstWrongAt ??= at;
    }
    const rewards2 = [];
    const repaired = [];
    const R = this.d.rewards;
    if (correct && !st.firstCorrectAt) {
      st.firstCorrectAt = at;
    }
    s.questionStats[q.id] = st;
    if (correct) {
      const g = this.grant(`first-correct:${this.d.season.id}:${q.id}`, R.firstCorrect.xp, R.firstCorrect.coins, "\u9996\u6B21\u7B54\u5C0D");
      if (g) rewards2.push(g);
    } else {
      const r = s.repairs[q.id];
      if (r) {
        r.lastWrongAt = at;
        if (r.status === "repaired") {
          r.status = "pending";
          r.variantSuccesses = [];
          delete r.repairedAt;
        }
      } else s.repairs[q.id] = { questionId: q.id, nodeId, conceptTags: q.conceptTags, firstWrongAt: at, lastWrongAt: at, status: "pending", variantSuccesses: [] };
    }
    const target = enc.repairTargets?.[q.id];
    if (correct && target && target !== q.id) {
      const r = s.repairs[target];
      if (r && r.status === "pending" && !r.variantSuccesses.includes(q.id)) {
        r.variantSuccesses.push(q.id);
        if (r.variantSuccesses.length >= R.repair.variantsRequired) {
          r.status = "repaired";
          r.repairedAt = at;
          repaired.push(target);
          const g = this.grant(`first-repair:${this.d.season.id}:${target}`, R.firstRepair.xp, R.firstRepair.coins, "\u9996\u6B21\u4FEE\u5FA9");
          if (g) rewards2.push(g);
        }
      }
    }
    (enc.rewards ??= []).push(...rewards2);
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
          next = Math.min(max, rules.rescue.restoreHearts);
          rescued = true;
          enc.rescues = (enc.rescues ?? 0) + 1;
          enc.wrongStreak = 0;
        } else if (rules.endOnZero) ended = true;
      }
      enc.hearts = next;
      enc.maxHearts = max;
      const n = enc.wrongStreak ?? 0;
      if (!rescued && G.enabled && n >= G.consecutiveWrong && (n - G.consecutiveWrong) % Math.max(1, G.repeatEvery) === 0) {
        guidance = true;
        enc.guidanceShown = (enc.guidanceShown ?? 0) + 1;
      }
    }
    this.persist();
    return { correct, duplicate: false, rewards: rewards2, repaired, damage, rescued, guidance, hearts: this.heartsOf(enc).hearts, ended };
  }
  finish(encId) {
    const s = this.d.save;
    const enc = s.encounters[encId];
    if (!enc) throw new Error("\u6230\u9B25\u4E0D\u5B58\u5728");
    if (enc.status !== "active") return enc;
    const answered = enc.questionIds.filter((id) => enc.answers[id]);
    if (answered.length < enc.questionIds.length) throw new Error("\u5C1A\u6709\u672A\u4F5C\u7B54\u984C\u76EE");
    const correct = answered.filter((id) => enc.answers[id].correct).length;
    enc.status = "finished";
    enc.finishedAt = this.now();
    enc.outcome = outcomeOf(correct, enc.questionIds.length);
    enc.rewards ??= [];
    if (enc.kind === "normal" && enc.nodeId) {
      const np = s.nodes[enc.nodeId] ?? { status: "practiced", bestScore: 0, bestTotal: 0, finished: 0 };
      np.finished++;
      if (correct > np.bestScore || np.bestTotal === 0) {
        np.bestScore = correct;
        np.bestTotal = enc.questionIds.length;
      }
      if (enc.outcome === "full" && enc.shortage === 0) {
        np.status = "cleared";
        const R = this.d.rewards.nodeFirstFullClear;
        const g = this.grant(`node-clear:${this.d.season.id}:${enc.nodeId}:${enc.poolKind}`, R.xp, R.coins, "\u7BC0\u9EDE\u9996\u6B21\u5B8C\u6574\u4FEE\u5FA9", R.items);
        if (g) enc.rewards.push(g);
      }
      s.nodes[enc.nodeId] = np;
    }
    if (enc.kind === "guardian" && enc.outcome === "full" && enc.shortage === 0) {
      this.grant(`guardian-clear:${this.d.season.id}:${enc.chapter}:${enc.poolKind}`, 0, 0, "\u5B88\u8B77\u8005\u89E3\u9664\u8FF7\u9727");
      const key = `${enc.chapter}:${enc.poolKind}`;
      if (!s.shards[key]) {
        s.shards[key] = { chapter: enc.chapter, poolKind: enc.poolKind, at: this.now() };
        enc.newShard = enc.chapter;
      }
      this.checkSeasonClear(enc.poolKind, enc);
    }
    if (enc.kind === "final") {
      const F = this.d.season.finalBoss;
      const weak = [...new Set(enc.questionIds.filter((id) => !enc.answers[id].correct).map((id) => enc.regionOf?.[id]).filter((x) => !!x))];
      const pass = enc.shortage === 0 && correct >= F.passScore;
      enc.finalResult = { score: correct, total: enc.questionIds.length, passScore: F.passScore, pass, weak };
      if (pass) {
        const g = this.grant(`final-clear:${this.d.season.id}:${enc.poolKind}`, F.reward.xp, F.reward.coins, "\u6700\u7D42\u8A66\u7149\u9996\u6B21\u901A\u904E", F.reward.items);
        if (g) enc.rewards.push(g);
        this.checkSeasonClear(enc.poolKind, enc);
      }
    }
    if (s.activeEncounterId === encId) s.activeEncounterId = null;
    this.persist();
    return enc;
  }
  /** 放棄未完成戰鬥：已提交題目保留於日誌，未提交不算 */
  abandon(encId) {
    const enc = this.d.save.encounters[encId];
    if (enc && enc.status === "active") {
      enc.status = "abandoned";
      enc.finishedAt = this.now();
    }
    if (this.d.save.activeEncounterId === encId) this.d.save.activeEncounterId = null;
    this.persist();
  }
  /** 守護者已解除＝已取得該區記憶碎片（依目前題池種類） */
  guardianCleared(chapter) {
    return this.hasShard(chapter);
  }
  trialsCompleted() {
    return this.d.season.nodes.filter((n) => this.nodeStatus(n.id) === "cleared").length;
  }
  nodeStatus(nodeId) {
    return this.d.save.nodes[nodeId]?.status ?? "unexplored";
  }
  pendingRepairs(nodeId) {
    return Object.values(this.d.save.repairs).filter((r) => r.status === "pending" && (!nodeId || r.nodeId === nodeId)).length;
  }
};

// src/store/save.ts
function freshSave(now = (/* @__PURE__ */ new Date()).toISOString()) {
  return {
    version: 5,
    createdAt: now,
    updatedAt: now,
    profile: null,
    tutorialDone: false,
    settings: { reducedMotion: null, animations: true },
    attempts: [],
    questionStats: {},
    repairs: {},
    nodes: {},
    ledger: { events: {}, xp: 0, coins: 0 },
    inventory: {},
    itemLog: [],
    encounters: {},
    activeEncounterId: null,
    seq: 0,
    storySeen: {},
    shards: {}
  };
}

// scripts/bank/repair-variant-check.ts
var [dir, out, outJson] = process.argv.slice(2);
var season = JSON.parse(readFileSync("public/data/seasons/season-01.json", "utf8"));
var rewards = JSON.parse(readFileSync("public/data/config/rewards.json", "utf8"));
var battle = JSON.parse(readFileSync("public/data/config/battle.json", "utf8"));
var lex = JSON.parse(readFileSync("public/data/lexicon.json", "utf8"));
var bank = new QuestionBank(season, { allowDemo: false, reviewMode: true });
for (const f of readdirSync(dir).filter((f2) => f2.endsWith(".json"))) bank.add(f, JSON.parse(readFileSync(join(dir, f), "utf8")), "review");
var plain = (s = "") => s.replace(/<\/t[dh]>/g, " | ").replace(/<\/tr>/g, " / ").replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
var ORIGINAL_16 = ["c3_24", "c4_006", "c4_071", "CH04-QA-G006", "c5_039", "c5_111", "c6_001", "c6_014", "c6_021", "c6_023", "c6_031", "c6_049", "c6_051", "c6_064", "CH06-NEW-001", "CH06-NEW-003"];
function picksFor(q, nodeId, mode) {
  const r = { ...rewards, repair: { ...rewards.repair, variantMatch: mode } };
  const save = freshSave();
  const engine = new GameEngine({ save, season, bank, rewards: r, battle });
  save.repairs[q.id] = { questionId: q.id, nodeId, conceptTags: q.conceptTags, firstWrongAt: "x", lastWrongAt: "x", status: "pending", variantSuccesses: [] };
  const picks = [];
  for (let round = 0; round < 2; round++) {
    const v = engine.planRepair().targets.find((t) => t.target === q.id)?.variant;
    if (!v) break;
    picks.push(v);
    save.repairs[q.id].variantSuccesses.push(v.id);
  }
  return picks;
}
var full = (q) => ({
  id: q.id,
  section: q.section,
  type: q.type,
  conceptTags: q.conceptTags,
  stem: plain(q.stem),
  options: (q.options ?? []).map((o) => `(${o.id.toUpperCase()}) ${plain(o.text)}`),
  answer: q.answer.kind === "option" ? q.answer.optionId.toUpperCase() : `${q.answer.value}${q.answer.unit ?? ""}\uFF08\u8AA4\u5DEE ${q.answer.tolerance}\uFF09`,
  explanation: plain(q.explanation),
  hint: q.hint ?? "",
  media: (q.media ?? []).map((m) => m.src),
  source: q.origin?.source === "game-only" ? `\u904A\u6232\u5C08\u7528\u984C${q.origin.derivedFrom ? `\uFF08\u884D\u751F\u81EA ${q.origin.derivedFrom}\uFF09` : ""}` : "\u4E3B\u984C\u5EAB"
});
var stat = { total: 0, node: { two: 0, bothShare: 0, oneShares: 0, noneShares: 0, insufficient: 0 }, strict: { two: 0, insufficient: 0 } };
var gaps = [];
for (const node of season.nodes) {
  const pool = bank.nodePool(node.id).questions;
  for (const q of pool) {
    stat.total++;
    const np = picksFor(q, node.id, "node");
    const sp = picksFor(q, node.id, "shared-tag");
    const share = np.map((v) => v.conceptTags.filter((t) => q.conceptTags.includes(t)));
    const sharedCount = share.filter((s) => s.length).length;
    if (np.length < 2) stat.node.insufficient++;
    else {
      stat.node.two++;
      if (sharedCount === 2) stat.node.bothShare++;
      else if (sharedCount === 1) stat.node.oneShares++;
      else stat.node.noneShares++;
    }
    if (sp.length < 2) stat.strict.insufficient++;
    else stat.strict.two++;
    if (sp.length < 2 || ORIGINAL_16.includes(q.id)) {
      const sameTag = pool.filter((x) => x.id !== q.id && x.conceptTags.some((t) => q.conceptTags.includes(t)));
      gaps.push({
        id: q.id,
        node: node.id,
        trial: lex.trials?.[node.id]?.zh ?? "",
        inOriginal16: ORIGINAL_16.includes(q.id),
        strictVariantsAvailable: sp.length,
        needMore: Math.max(0, 2 - sp.length),
        question: full(q),
        currentNodeModePicks: np.map((v, i) => ({ sharedTags: share[i], ...full(v) })),
        strictPicks: sp.map(full),
        sameNodeSameTagCandidates: sameTag.map(full),
        otherSameNodeCandidates: pool.filter((x) => x.id !== q.id && !sameTag.includes(x)).map((x) => ({ id: x.id, conceptTags: x.conceptTags, stem: plain(x.stem).slice(0, 60) }))
      });
    }
  }
}
var rows = gaps.map((g) => `| ${g.id}${g.inOriginal16 ? " \u2605" : ""} | ${g.node} ${g.trial} | ${g.question.conceptTags.join("\u3001")} | ${g.strictVariantsAvailable} / 2 | ${g.currentNodeModePicks.map((v) => `${v.id}\uFF08${v.sharedTags.length ? "\u5171\u7528\uFF1A" + v.sharedTags.join("\u3001") : "\u7121\u5171\u7528"}\uFF09`).join("<br>")} | ${g.question.stem.slice(0, 34)}\u2026 |`);
var md = [
  `# \u8A18\u61B6\u4FEE\u5FA9\u56B4\u683C\u914D\u5C0D\u6AA2\u67E5\uFF08\u7B2C\u4E00\u5B63 ${stat.total} \u5019\u9078\uFF09`,
  "",
  `\u7522\u751F\u6642\u9593\uFF1A${(/* @__PURE__ */ new Date()).toISOString()}\u3002\u76EE\u524D\u8A2D\u5B9A repair.variantMatch\uFF1D**${rewards.repair.variantMatch ?? "node"}**\uFF08\u6559\u5E2B\u6C7A\u7B56\uFF1A\u6B63\u5F0F\u5B78\u751F\u7248\u63A1\u56B4\u683C\u914D\u5C0D\uFF09\u3002`,
  "",
  "## \u7D50\u679C",
  "",
  `- **\u56B4\u683C\u914D\u5C0D\uFF08shared-tag\uFF09**\uFF1A\u53EF\u914D\u5230 2 \u9053\u540C\u89C0\u5FF5\u3001\u4E0D\u540C\u7684\u8B8A\u5316\u984C ${stat.strict.two} \u984C\uFF1B**\u4E0D\u8DB3 ${stat.strict.insufficient} \u984C**\uFF08\u904A\u6232\u4E2D\u986F\u793A\u300C\u8B8A\u5316\u984C\u4E0D\u8DB3\uFF0C\u5F85\u88DC\u984C\u300D\uFF0C\u4E0D\u6703\u5224\u5B9A\u70BA\u5B8C\u6574\u4FEE\u5FA9\uFF09`,
  `- \u5C0D\u7167\uFF08\u820A node \u6A21\u5F0F\uFF09\uFF1A\u53EF\u914D 2 \u9053 ${stat.node.two} \u984C\uFF1B\u5169\u9053\u90FD\u5171\u7528\u6A19\u7C64 ${stat.node.bothShare}\u3001\u53EA\u6709 1 \u9053 ${stat.node.oneShares}\u3001\u90FD\u4E0D\u5171\u7528 ${stat.node.noneShares}`,
  "- \u5B78\u751F\u7248\u53EA\u6703\u7528\u300C\u5DF2\u6838\u51C6\u300D\u984C\u76EE\u7576\u8B8A\u5316\u984C\uFF0C\u6838\u51C6\u8D8A\u5C11\u3001\u7F3A\u53E3\u8D8A\u591A\uFF1B\u4E0A\u8868\u4EE5\u5168\u90E8\u5019\u9078\u8A08\u7B97\uFF0C\u662F\u6700\u6A02\u89C0\u7684\u60C5\u6CC1\u3002",
  "",
  "## \u7F3A\u53E3\u660E\u7D30\uFF08\u2605\uFF1DMVP-04 \u5217\u51FA\u7684 16 \u984C\uFF09",
  "",
  "\u9700\u8981 ChatGPT \u5354\u52A9\uFF1A\u5224\u65B7\u8B8A\u5316\u984C\u662F\u5426\u5177\u6709\u76F8\u540C\u6559\u5B78\u6838\u5FC3 \u2192 \u4FEE\u6B63\u89C0\u5FF5\u6A19\u7C64\uFF08patch \u7684 conceptTags\uFF09\u6216\u65B0\u589E\u540C\u89C0\u5FF5\u8B8A\u5F0F\uFF08patch.gameQuestions.add\uFF09\u3002\u5B8C\u6574\u984C\u5E79\u3001\u9078\u9805\u3001\u7B54\u6848\u3001\u89E3\u6790\u5728\u540C\u540D JSON\u3002",
  "",
  "| \u539F\u984C | \u77E5\u8B58\u8A66\u7149 | \u539F\u984C\u89C0\u5FF5 | \u56B4\u683C\u53EF\u7528 | \u820A\u6A21\u5F0F\u914D\u5230\u7684\u8B8A\u5F0F | \u984C\u5E79 |",
  "|---|---|---|---|---|---|",
  ...rows,
  ""
];
writeFileSync(out, md.join("\n"));
if (outJson) writeFileSync(outJson, JSON.stringify({ generatedAt: (/* @__PURE__ */ new Date()).toISOString(), variantMatch: rewards.repair.variantMatch, stat, gaps }, null, 1));
console.log(JSON.stringify({ total: stat.total, strict: stat.strict, node: stat.node, gaps: gaps.length }));
