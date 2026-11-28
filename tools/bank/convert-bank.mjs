#!/usr/bin/env node
// 自動由 scripts/bank/convert-bank.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/convert-bank.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { createHash } from "node:crypto";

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

// src/data/contentHash.ts
function contentHash(q) {
  const s = JSON.stringify([q.type ?? null, q.section ?? null, q.stem ?? null, q.options ?? null, q.answer ?? null, q.explanation ?? null, q.hint ?? null, q.media ?? null, q.table ?? null]);
  let h1 = 3735928559, h2 = 1103547991;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

// scripts/bank/convert-bank.mjs
var args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith("--")) acc.push([a.slice(2), arr[i + 1]]);
  return acc;
}, []));
var BANK = args.bank;
if (!BANK) {
  console.error("\u9700\u8981 --bank <\u4E3B\u984C\u5EAB JSON \u8DEF\u5F91>");
  process.exit(2);
}
var OVERLAY = args.overlay ?? "private/bank/econoria-overlay.json";
var SEASON = args.season ?? "public/data/seasons/season-01.json";
var PUBLIC_OUT = args["public-out"] ?? "public/data/questions";
var REVIEW_OUT = args["review-out"] ?? "private/review/questions";
var REPORT_OUT = args["report-out"] ?? "private/reports";
var ONLY = args.chapters ? args.chapters.split(",") : null;
var GAME_Q = args["game-questions"] ?? null;
var CANDIDATES_ONLY = !process.argv.includes("--all-convertible");
var bankText = readFileSync(BANK, "utf8");
var bankSha = createHash("sha256").update(bankText).digest("hex");
var bank = JSON.parse(bankText);
var season = JSON.parse(readFileSync(SEASON, "utf8"));
var overlay = existsSync(OVERLAY) ? JSON.parse(readFileSync(OVERLAY, "utf8")) : { schemaVersion: 1, items: {} };
var ov = overlay.items ?? {};
if (bank.format !== "\u51FA\u984C\u7CFB\u7D71\u984C\u5EAB" || !Array.isArray(bank.items)) {
  console.error("\u4E3B\u984C\u5EAB\u683C\u5F0F\u4E0D\u7B26\uFF08\u9700 format=\u51FA\u984C\u7CFB\u7D71\u984C\u5EAB\uFF09");
  process.exit(2);
}
var upcomingSel = new Set(bank.meta?.current?.sel ?? []);
var PUBLISH_CATEGORIES = ["practice", "public-past-exam", "school-exam-finished"];
if (overlay.defaults && Object.keys(overlay.defaults).length) console.warn("overlay.defaults \u6703\u88AB\u5FFD\u7565\uFF1A\u516C\u958B\u6838\u51C6\u5FC5\u9808\u9010\u984C\u8A2D\u5B9A\u3002");
var ALLOWED = { sub: [], sup: [], p: [], br: [], span: ["blank"], table: ["q"], tbody: [], thead: [], tr: [], td: [], th: [], div: ["tblwrap"] };
function sanitize(html) {
  if (html == null) return "";
  let out = "";
  let i = 0;
  const s = String(html);
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>/y;
  while (i < s.length) {
    if (s[i] === "<") {
      re.lastIndex = i;
      const m = re.exec(s);
      if (m && Object.hasOwn(ALLOWED, m[2].toLowerCase())) {
        const tag = m[2].toLowerCase();
        const cls = (/class\s*=\s*"([^"]*)"/.exec(m[3])?.[1] ?? "").split(/\s+/).filter((c) => ALLOWED[tag].includes(c));
        out += m[1] ? `</${tag}>` : `<${tag}${cls.length ? ` class="${cls.join(" ")}"` : ""}>`;
        i = re.lastIndex;
        continue;
      }
      out += "&lt;";
      i++;
      continue;
    }
    out += s[i++];
  }
  return out;
}
var hasAllowedMarkup = (s) => {
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)[^<>]*>/g;
  let m;
  while (m = re.exec(String(s ?? ""))) if (Object.hasOwn(ALLOWED, m[1].toLowerCase())) return true;
  return false;
};
var plain = (s) => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
var countBlanks = (s) => (String(s).match(/class="blank"/g) ?? []).length;
function mapSection(item, o) {
  if (o?.section) return { section: o.section, note: "overlay \u6307\u5B9A" };
  const m = /^(\d+)-(\d+)$/.exec(item.sec ?? "");
  if (!m) return { section: null, note: `\u539F\u5C0F\u7BC0\u300C${item.sec}\u300D\u7121\u6CD5\u81EA\u52D5\u5C0D\u61C9\uFF0C\u9700\u65BC overlay \u6307\u5B9A section` };
  const id = `CH${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  if (id === "CH07-01") return { section: null, note: "\u539F\u5C0F\u7BC0 7-1 \u70BA\u5BB9\u5668\uFF0C\u9700\u65BC overlay \u6307\u5B9A CH07-01-01 \u6216 CH07-01-02\uFF08\u4E0D\u5F97\u542B 7-1-3 \u4EE5\u5F8C\uFF09" };
  return { section: id, note: null };
}
var FIG_RE = /如圖|右圖|左圖|下圖|上圖|附圖|原圖|圖中|見圖|圖示/;
var SVG_HINTS = [
  [/社會福利|總剩餘/, ["ch04/social-welfare.svg", "ch04/surplus-quiz.svg"]],
  [/生產者剩餘/, ["ch04/producer-surplus.svg", "ch04/surplus-quiz.svg"]],
  [/報酬遞增|報酬遞減|負報酬|報酬三階段/, ["ch04/returns-stages.svg", "ch04/production-full.svg"]],
  [/第[一二三ⅠⅡⅢ]階段|生產三階段|合理生產/, ["ch04/production-stages.svg", "ch04/production-full.svg"]],
  [/TP|AP|MP|總產量|平均產量|邊際產量|反曲點/, ["ch04/production-full.svg", "ch04/production-blank.svg"]],
  [/水與鑽石|價值矛盾|鑽石/, ["ch03/water-diamond.svg", "ch03/water-diamond-quiz.svg"]],
  [/消費者剩餘/, ["ch03/consumer-surplus.svg", "ch03/consumer-surplus-quiz.svg"]],
  [/外部經濟|外部不經濟/, ["ch05/external-economies.svg"]],
  [/LAC|LTC|長期/, ["ch05/long-run-unit-cost.svg", "ch05/long-run-total-cost.svg", "ch05/long-run-cost-quiz.svg"]],
  [/固定成本|TFC|AFC/, ["ch05/fixed-cost.svg", "ch05/cost-correspondence.svg"]],
  [/AVC|AC|MC|平均成本|邊際成本/, ["ch05/unit-cost.svg", "ch05/cost-correspondence.svg", "ch05/cost-quiz.svg"]],
  [/TC|TVC|總成本/, ["ch05/total-cost.svg", "ch05/cost-correspondence.svg"]],
  [/超額利潤/, ["ch07/supernormal-profit.svg", "ch07/short-run-equilibrium-quiz.svg"]],
  [/正常利潤/, ["ch07/normal-profit.svg", "ch07/short-run-equilibrium-quiz.svg"]],
  [/虧損|損失/, ["ch07/economic-loss.svg", "ch07/short-run-equilibrium-quiz.svg"]],
  [/MR\s*[=＝]\s*MC|利潤最大/, ["ch07/profit-maximization.svg"]],
  [/獨占|寡占|獨占性競爭|不完全競爭/, ["ch06/imperfect-competition-revenue.svg", "ch06/revenue-comparison-quiz.svg"]],
  [/完全競爭.*(TR|總收益)/, ["ch06/perfect-competition-tr.svg"]],
  [/AR|MR|平均收益|邊際收益/, ["ch06/perfect-competition-ar-mr.svg", "ch06/revenue-comparison-quiz.svg"]],
  [/市場.*需求|廠商.*需求/, ["ch06/market-firm-demand.svg"]]
];
function suggestSvgs(item) {
  const text = plain(item.stem) + " " + (item.opts ?? []).join(" ") + " " + plain(item.ex);
  const chapterPrefix = "ch" + String(item.ch).replace(/^c/, "").padStart(2, "0") + "/";
  const out = [];
  for (const [re, files] of SVG_HINTS) if (re.test(text)) {
    for (const f of files) if (!out.includes(f)) out.push(f);
  }
  return out.sort((a, b) => (b.startsWith(chapterPrefix) ? 1 : 0) - (a.startsWith(chapterPrefix) ? 1 : 0)).slice(0, 4).map((f) => "assets/economics/" + f);
}
function parseSingleNumber(ans) {
  const s = String(ans).trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[．]/g, ".").replace(/[－]/g, "-");
  const m = /^(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*(元|%|％|杯|個|單位|人|件|份|斤|公斤|次|倍)?$/.exec(s);
  if (!m) return null;
  return { value: Number(m[1].replace(/,/g, "")), unit: m[2] ?? void 0 };
}
function convert(item) {
  const o = ov[item.id] ?? null;
  const reasons = [];
  const pending = [];
  const missing = [];
  const gameMissing = [];
  for (const f of ["id", "ch", "sec", "type", "stem", "ans"]) if (item[f] === void 0 || item[f] === "") missing.push(f);
  if (!plain(item.ex)) missing.push("ex\uFF08\u89E3\u6790\uFF09");
  const sec = mapSection(item, o);
  let nodeId = sec.section ? nodeForSection(season, sec.section) : null;
  if (!sec.section) reasons.push(sec.note);
  else if (!nodeId) reasons.push(`\u5C0F\u7BC0 ${sec.section} \u4E0D\u5728\u7B2C\u4E00\u5B63\u7BC4\u570D`);
  let type = null, options, answer;
  const exText = o?.explanationOverride && plain(o.explanationOverride) ? o.explanationOverride : plain(item.ex) ? item.ex : o?.explanation ?? "";
  const exSource = o?.explanationOverride && plain(o.explanationOverride) ? "overlay-override" : plain(item.ex) ? "bank" : o?.explanation ? "overlay" : "none";
  const textFormat = [item.stem, exText, ...item.opts ?? []].some((t) => hasAllowedMarkup(t)) ? "html-subset" : "plain";
  const fmt = (t) => textFormat === "html-subset" ? sanitize(t) : String(t ?? "");
  const stem = fmt(item.stem);
  const blanks = countBlanks(item.stem);
  if (o?.answer) answer = o.answer;
  switch (item.type) {
    case "\u9078\u64C7": {
      if (!Array.isArray(item.opts) || item.opts.length < 2) {
        reasons.push("\u9078\u64C7\u984C\u7F3A\u9078\u9805");
        break;
      }
      options = item.opts.map((t, i) => ({ id: "abcdefgh"[i], text: fmt(t) }));
      const L2 = String(item.ans).trim().toUpperCase();
      const idx = "ABCDEFGH".indexOf(L2);
      if (L2.length !== 1 || idx < 0 || idx >= options.length) {
        reasons.push(`\u9078\u64C7\u984C\u7B54\u6848\u300C${item.ans}\u300D\u7121\u6CD5\u5C0D\u61C9\u9078\u9805`);
        break;
      }
      answer ??= { kind: "option", optionId: options[idx].id };
      type = "single_choice";
      break;
    }
    case "\u662F\u975E": {
      options = [{ id: "t", text: "\u6B63\u78BA" }, { id: "f", text: "\u932F\u8AA4" }];
      const a = String(item.ans).trim().toUpperCase();
      const map = { O: "t", "\u25CB": "t", "\uFF2F": "t", X: "f", "\xD7": "f", "\uFF38": "f" };
      if (!map[a]) {
        reasons.push(`\u662F\u975E\u984C\u7B54\u6848\u300C${item.ans}\u300D\u7121\u6CD5\u8FA8\u8B58`);
        break;
      }
      answer ??= { kind: "option", optionId: map[a] };
      type = "true_false";
      break;
    }
    case "\u586B\u5145":
    case "\u8A08\u7B97":
    case "\u8868\u683C\u8A08\u7B97": {
      if (!answer) {
        const n = blanks <= 1 ? parseSingleNumber(item.ans) : null;
        if (!n) {
          reasons.push(blanks > 1 || /\(\d\)|、/.test(item.ans) ? `\u591A\u683C/\u591A\u5C0F\u984C\u4F5C\u7B54\uFF08${blanks || "\u591A"} \u683C\uFF09\uFF0CV1 \u50C5\u652F\u63F4\u55AE\u4E00\u6578\u503C` : "\u7B54\u6848\u975E\u55AE\u4E00\u6578\u503C\uFF08\u6587\u5B57\u586B\u5145\uFF09\uFF0CV1 \u4E0D\u652F\u63F4");
          break;
        }
        answer = { kind: "numeric", value: n.value, tolerance: 0, ...n.unit ? { unit: n.unit } : {} };
        if (!Number.isInteger(n.value)) pending.push("\u5C0F\u6578\u7B54\u6848\uFF1A\u8ACB\u78BA\u8A8D\u5BB9\u8A31\u8AA4\u5DEE tolerance \u8207\u56DB\u6368\u4E94\u5165\u898F\u5247");
      }
      type = item.type === "\u8868\u683C\u8A08\u7B97" || /<table/i.test(item.stem) ? "table" : "numeric";
      break;
    }
    case "\u7E6A\u5716":
      reasons.push("\u7E6A\u5716\u984C\u9700\u4E92\u52D5\u7E6A\u5716\u6216\u6539\u5BEB\u70BA\u5224\u8B80\u984C\uFF0CV1 \u4E0D\u652F\u63F4");
      break;
    case "\u914D\u5408":
      reasons.push("\u914D\u5408\u984C V1 \u4E0D\u652F\u63F4\uFF08\u53EF\u6539\u5BEB\u70BA\u591A\u9053\u55AE\u9078\uFF09");
      break;
    default:
      reasons.push("\u672A\u77E5\u984C\u578B\uFF1A" + item.type);
  }
  const needsFigure = FIG_RE.test(plain(item.stem));
  let media;
  if (o?.media && o.mediaConfirmed === true) media = o.media;
  const suggestions = needsFigure || item.type === "\u7E6A\u5716" ? suggestSvgs(item) : [];
  if (needsFigure && !media) reasons.push("\u984C\u76EE\u5F15\u7528\u5716\u5F62\uFF0C\u5C1A\u7121\u300C\u5DF2\u78BA\u8A8D\u300D\u7684 SVG \u5C0D\u61C9\uFF08\u4E0D\u81EA\u52D5\u66FF\u63DB\uFF09");
  if (media && type && type !== "table") type = "graph";
  if (!o?.conceptTags?.length) gameMissing.push("conceptTags");
  if (!o?.hint) gameMissing.push("hint");
  if (!plain(exText)) reasons.push("\u539F\u984C\u7F3A\u5C11\u89E3\u6790\uFF08\u904A\u6232\u5FC5\u9808\u986F\u793A\u89E3\u6790\uFF1B\u53EF\u7531 overlay.explanation \u88DC\u5145\uFF0C\u4E0D\u6539\u539F\u984C\uFF09");
  if (CANDIDATES_ONLY && !o?.recommendation) reasons.push("\u672A\u5217\u5165\u5019\u9078\uFF08\u672A\u7D93\u5BE9\u984C\u9078\u5165\uFF09");
  if (o?.recommendation && o.recommendation !== "approve") reasons.push(`\u5BE9\u984C\u66AB\u7DE9\uFF08${o.recommendation}\uFF09${o.reviewNotes ? "\uFF1A" + o.reviewNotes : ""}`);
  const exam = { usedInExam: (item.used ?? []).length > 0, inUpcomingSelection: upcomingSel.has(item.id) };
  const q = type && answer ? {
    id: item.id,
    revision: o?.revision ?? 1,
    chapter: "CH" + String(item.ch).replace(/^c/, "").padStart(2, "0"),
    section: sec.section,
    conceptTags: o?.conceptTags ?? [],
    type,
    difficulty: [1, 2, 3].includes(item.d) ? item.d : 1,
    stem,
    ...options ? { options } : {},
    answer,
    explanation: fmt(exText),
    ...exSource !== "bank" ? { explanationSource: exSource } : {},
    ...o?.hint ? { hint: o.hint } : {},
    ...media ? { media } : {},
    sourceRef: item.src ?? null,
    status: o?.gameStatus ?? "draft",
    mode: "official",
    textFormat,
    origin: {
      bank: basename(BANK),
      id: item.id,
      ch: item.ch,
      sec: item.sec,
      type: item.type,
      d: item.d,
      lv: item.lv,
      pts: item.pts,
      ...item.edited ? { edited: true } : {},
      ...item.conv ? { conv: true } : {},
      ...item.long ? { long: true } : {}
    }
  } : null;
  if (q && !reasons.length) {
    const errs = validateQuestion(q);
    if (errs.length) reasons.push("schema \u9A57\u8B49\u5931\u6557\uFF1A" + errs.join("\uFF1B"));
  }
  if (q) q.contentHash = contentHash(q);
  const pubBlock = [];
  if (o?.publish === "student" && q && o?.approvedHash !== q.contentHash) pubBlock.push("\u6838\u51C6\u7684\u984C\u76EE\u7248\u672C\u8207\u76EE\u524D\u5167\u5BB9\u4E0D\u540C\uFF08\u6216\u7F3A\u5C11 approvedHash\uFF09\uFF0C\u9700\u91CD\u65B0\u6838\u51C6");
  if (o?.publish !== "student") pubBlock.push("overlay \u672A\u6A19\u793A publish=student");
  if (o?.gameStatus !== "published") pubBlock.push("gameStatus \u4E0D\u662F published");
  if (exam.usedInExam && o?.allowExamUsed !== true) pubBlock.push("\u66FE\u7528\u65BC\u6B63\u5F0F\u6BB5\u8003");
  if (exam.inUpcomingSelection && o?.confirmNotUpcomingExam !== true) pubBlock.push("\u5217\u65BC\u76EE\u524D\u51FA\u984C\u9078\u55AE\uFF08\u53EF\u80FD\u70BA\u5373\u5C07\u9032\u884C\u7684\u6B63\u5F0F\u8A55\u91CF\uFF09");
  if (o?.publish === "student" && !o?.reviewedBy) pubBlock.push("\u7F3A\u5C11 reviewedBy\uFF08\u5BE9\u6838\u4EBA\uFF09");
  if (o?.publish === "student" && !o?.reviewedAt) pubBlock.push("\u7F3A\u5C11 reviewedAt\uFF08\u6838\u51C6\u65E5\u671F\uFF09");
  if (o?.publish === "student" && !PUBLISH_CATEGORIES.includes(o?.publishCategory)) pubBlock.push("publishCategory \u5FC5\u9808\u70BA practice\uFF0Fpublic-past-exam\uFF0Fschool-exam-finished");
  if (exam.usedInExam) pending.push("\u66FE\u7528\u65BC\u6BB5\u8003");
  if (exam.inUpcomingSelection) pending.push("\u5217\u65BC\u76EE\u524D\u51FA\u984C\u9078\u55AE");
  return { item, q, nodeId, reasons, pending, missing, gameMissing, suggestions, needsFigure, exam, publicOk: !!q && !reasons.length && !pubBlock.length, pubBlock };
}
var S01 = new Set(season.nodes.map((n) => n.chapter));
var results = bank.items.filter((it) => S01.has("CH" + String(it.ch).replace(/^c/, "").padStart(2, "0"))).filter((it) => !ONLY || ONLY.includes("CH" + String(it.ch).replace(/^c/, "").padStart(2, "0"))).map(convert);
var gameOnly = [];
if (GAME_Q && existsSync(GAME_Q)) {
  const gq = JSON.parse(readFileSync(GAME_Q, "utf8"));
  for (const it of gq.items ?? []) {
    const q0 = it.question ?? {};
    const reasons = [], pubBlock = [];
    const ch = "c" + String(q0.chapter ?? "").replace(/^CH0?/, "");
    if (bank.items.some((b) => b.id === q0.id)) reasons.push("ID \u8207\u4E3B\u984C\u5EAB\u91CD\u8907");
    if (gameOnly.some((g) => g.item.id === q0.id)) reasons.push("ID \u91CD\u8907");
    const nodeId = nodeForSection(season, q0.section ?? null);
    if (!nodeId) reasons.push(`\u5C0F\u7BC0 ${q0.section} \u4E0D\u5728\u7B2C\u4E00\u5B63\u7BC4\u570D`);
    const q = { ...q0, mode: "official", status: it.gameStatus ?? "draft", textFormat: q0.textFormat ?? "plain", origin: { source: "game-only", file: basename(GAME_Q), ...it.derivedFrom ? { derivedFrom: it.derivedFrom } : {} } };
    delete q.sourceRef;
    if (it.recommendation && it.recommendation !== "approve") reasons.push(`\u5BE9\u984C\u66AB\u7DE9\uFF08${it.recommendation}\uFF09${it.notes ? "\uFF1A" + it.notes : ""}`);
    const errs = validateQuestion(q);
    if (errs.length) reasons.push("schema \u9A57\u8B49\u5931\u6557\uFF1A" + errs.join("\uFF1B"));
    q.contentHash = contentHash(q);
    const src = it.derivedFrom ? bank.items.find((b) => b.id === it.derivedFrom) : null;
    if (it.derivedFrom && !src) reasons.push(`derivedFrom ${it.derivedFrom} \u4E0D\u5728\u4E3B\u984C\u5EAB`);
    const exam = { usedInExam: (src?.used ?? []).length > 0, inUpcomingSelection: !!src && upcomingSel.has(src.id) };
    if (exam.usedInExam && it.allowExamUsed !== true) pubBlock.push(`\u539F\u984C ${src.id} \u66FE\u7528\u65BC\u6B63\u5F0F\u6BB5\u8003`);
    if (exam.inUpcomingSelection && it.confirmNotUpcomingExam !== true) pubBlock.push(`\u539F\u984C ${src.id} \u5217\u65BC\u76EE\u524D\u51FA\u984C\u9078\u55AE`);
    if (it.publish === "student" && it.approvedHash !== q.contentHash) pubBlock.push("\u6838\u51C6\u7684\u984C\u76EE\u7248\u672C\u8207\u76EE\u524D\u5167\u5BB9\u4E0D\u540C\uFF08\u6216\u7F3A\u5C11 approvedHash\uFF09\uFF0C\u9700\u91CD\u65B0\u6838\u51C6");
    if (it.publish !== "student") pubBlock.push("\u672A\u6A19\u793A publish=student");
    if (it.gameStatus !== "published") pubBlock.push("gameStatus \u4E0D\u662F published");
    if (it.publish === "student" && !it.reviewedBy) pubBlock.push("\u7F3A\u5C11 reviewedBy");
    if (it.publish === "student" && !it.reviewedAt) pubBlock.push("\u7F3A\u5C11 reviewedAt");
    if (it.publish === "student" && !PUBLISH_CATEGORIES.includes(it.publishCategory)) pubBlock.push("publishCategory \u4E0D\u6B63\u78BA");
    gameOnly.push({
      item: { id: q0.id, ch, sec: q0.section, type: "\u904A\u6232\u65B0\u589E", used: src?.used ?? [] },
      q,
      nodeId,
      reasons,
      pending: ["\u904A\u6232\u5C08\u7528\u65B0\u589E\u984C\uFF1A\u6559\u5E2B\u9010\u984C\u6838\u51C6", ...exam.usedInExam ? ["\u539F\u984C\u66FE\u7528\u65BC\u6BB5\u8003"] : [], ...exam.inUpcomingSelection ? ["\u539F\u984C\u5217\u65BC\u76EE\u524D\u51FA\u984C\u9078\u55AE"] : []],
      missing: [],
      gameMissing: [],
      suggestions: [],
      needsFigure: false,
      exam,
      publicOk: !reasons.length && !pubBlock.length,
      pubBlock,
      gameOnly: true
    });
  }
}
results.push(...gameOnly.filter((g) => !ONLY || ONLY.includes(g.q.chapter)));
var outOfSeason = bank.items.length - bank.items.filter((it) => S01.has("CH" + String(it.ch).replace(/^c/, "").padStart(2, "0"))).length;
var chapters = [...new Set(results.map((r) => "CH" + String(r.item.ch).replace(/^c/, "").padStart(2, "0")))].sort();
mkdirSync(PUBLIC_OUT, { recursive: true });
mkdirSync(REVIEW_OUT, { recursive: true });
mkdirSync(REPORT_OUT, { recursive: true });
var summary = { generatedAt: (/* @__PURE__ */ new Date()).toISOString(), bankFile: basename(BANK), bankSha256: bankSha, bankItems: bank.items.length, outOfSeasonChapters: outOfSeason, chapters: {} };
for (const ch of chapters) {
  const rs = results.filter((r) => "CH" + String(r.item.ch).replace(/^c/, "").padStart(2, "0") === ch);
  const convertible = rs.filter((r) => r.q && !r.reasons.length);
  const pub = convertible.filter((r) => r.publicOk).map((r) => {
    const { sourceRef, ...rest } = r.q;
    return rest;
  });
  const lower = ch.toLowerCase();
  writeFileSync(join(PUBLIC_OUT, `${lower}.official.json`), JSON.stringify({ schemaVersion: 1, note: `\u7531 convert-bank.mjs \u81EA\u4E3B\u984C\u5EAB\u7522\u751F\uFF1B\u50C5\u542B overlay \u6838\u51C6\u516C\u958B\uFF08publish=student & published\uFF09\u7684\u984C\u76EE\u3002\u8ACB\u52FF\u624B\u52D5\u7DE8\u8F2F\u3002`, questions: pub }, null, 1) + "\n");
  writeFileSync(join(REVIEW_OUT, `${lower}.review.json`), JSON.stringify({ schemaVersion: 1, note: "\u6559\u5E2B\u5BE9\u95B1\u7528\u79C1\u4EBA\u6A94\u6848\uFF0C\u4E0D\u53EF\u90E8\u7F72\u6216\u63D0\u4EA4\u516C\u958B repo\u3002", questions: convertible.map((r) => r.q) }, null, 1) + "\n");
  summary.chapters[ch] = {
    total: rs.length,
    convertible: convertible.length,
    public: pub.length,
    excluded: rs.length - convertible.length,
    byType: Object.fromEntries([...new Set(rs.map((r) => r.item.type))].map((t) => [t, { total: rs.filter((r) => r.item.type === t).length, convertible: convertible.filter((r) => r.item.type === t).length }]))
  };
}
var template = { schemaVersion: 1, note: "\u8907\u88FD\u9700\u8981\u7684\u9805\u76EE\u5230 bank/econoria-overlay.json \u5F8C\u4FEE\u6539\u3002publish: hold|student\uFF1BgameStatus: draft|reviewed|published\u3002", items: {} };
for (const r of results.filter((r2) => r2.q && !r2.reasons.length || r2.needsFigure || /7-1|、/.test(r2.item.sec))) {
  template.items[r.item.id] = {
    publish: "hold",
    gameStatus: "draft",
    ...r.q ? {} : {},
    section: r.q?.section ?? null,
    conceptTags: [],
    hint: "",
    ...r.needsFigure ? { media: r.suggestions.slice(0, 1).map((src) => ({ kind: "svg", src, alt: "" })), mediaConfirmed: false } : {},
    reviewedBy: "",
    notes: ""
  };
}
writeFileSync(join(REPORT_OUT, "overlay-template.json"), JSON.stringify(template, null, 1) + "\n");
var reasonCount = {};
for (const r of results) for (const x of r.reasons) {
  const k = x.replace(/「.*?」/g, "\u300C\u2026\u300D").replace(/（\d+ 格）|（多 格）/, "");
  reasonCount[k] = (reasonCount[k] ?? 0) + 1;
}
var L = [];
L.push("# \u984C\u5EAB\u8F49\u63DB\u5831\u544A\uFF08\u4E3B\u984C\u5EAB \u2192 ECONORIA\uFF09", "");
L.push(`- \u7522\u751F\u6642\u9593\uFF1A${summary.generatedAt}`);
L.push(`- \u4E3B\u984C\u5EAB\uFF1A${summary.bankFile}\uFF08${summary.bankItems} \u984C\uFF0CSHA-256 ${bankSha.slice(0, 16)}\u2026\uFF1B\u552F\u8B80\uFF0C\u672A\u4FEE\u6539\uFF09`);
L.push(`- overlay\uFF1A${existsSync(OVERLAY) ? OVERLAY : "\uFF08\u4E0D\u5B58\u5728\uFF0C\u5168\u90E8\u8996\u70BA\u672A\u6838\u51C6\uFF09"}\uFF0C${Object.keys(ov).length} \u7B46`);
L.push(`- \u7B2C\u4E00\u5B63\u7BC4\u570D\u5916\u7AE0\u7BC0\u984C\u6578\uFF1A${outOfSeason}`, "");
L.push("## \u6578\u91CF\u7E3D\u8868", "", "| \u7AE0 | \u984C\u6578 | \u53EF\u8F49\u63DB\uFF08\u5BE9\u95B1\u6A94\uFF09 | \u5DF2\u6838\u51C6\u516C\u958B\uFF08\u5B78\u751F\u7AEF\uFF09 | \u6392\u9664 |", "|---|---:|---:|---:|---:|");
for (const ch of chapters) {
  const c = summary.chapters[ch];
  L.push(`| ${ch} | ${c.total} | ${c.convertible} | ${c.public} | ${c.excluded} |`);
}
var tot = (k) => chapters.reduce((a, ch) => a + summary.chapters[ch][k], 0);
L.push(`| \u5408\u8A08 | ${tot("total")} | ${tot("convertible")} | ${tot("public")} | ${tot("excluded")} |`, "");
L.push("## \u4F9D\u984C\u578B\uFF08\u53EF\u8F49\u63DB\uFF0F\u7E3D\u6578\uFF09", "");
for (const ch of chapters) L.push(`- ${ch}\uFF1A` + Object.entries(summary.chapters[ch].byType).map(([t, v]) => `${t} ${v.convertible}/${v.total}`).join("\u3001"));
L.push("", "## \u6392\u9664\u539F\u56E0\u7D71\u8A08", "", "| \u539F\u56E0 | \u984C\u6578 |", "|---|---:|");
for (const [k, v] of Object.entries(reasonCount).sort((a, b) => b[1] - a[1])) L.push(`| ${k} | ${v} |`);
L.push("", "## \u539F\u984C\u7F3A\u6F0F\u6B04\u4F4D", "");
var miss = results.filter((r) => r.missing.length);
L.push(miss.length ? miss.map((r) => `- ${r.item.id}\uFF08${r.item.sec} ${r.item.type}\uFF09\uFF1A${r.missing.join("\u3001")}`).join("\n") : "- \u7121");
L.push("", "## \u516C\u958B\u5B89\u5168\u7BE9\u9078", "");
L.push(`- \u66FE\u7528\u65BC\u6B63\u5F0F\u6BB5\u8003\uFF08used \u975E\u7A7A\uFF09\uFF1A${results.filter((r) => r.exam.usedInExam).length} \u984C \u2192 \u9810\u8A2D\u4E0D\u516C\u958B`);
L.push(`- \u5217\u65BC\u76EE\u524D\u51FA\u984C\u9078\u55AE meta.current.sel\uFF1A${results.filter((r) => r.exam.inUpcomingSelection).length} \u984C \u2192 \u9810\u8A2D\u4E0D\u516C\u958B`);
L.push(`- \u76EE\u524D\u6838\u51C6\u516C\u958B\uFF1A${tot("public")} \u984C\uFF08\u9700 overlay\uFF1Apublish=student\u3001gameStatus=published\u3001reviewedBy\uFF09`);
L.push("", "## \u5F85\u5BE9\u6838\u984C\u76EE\uFF08\u53EF\u8F49\u63DB\uFF0C\u5C1A\u672A\u6838\u51C6\u516C\u958B\uFF09", "");
for (const ch of chapters) {
  const rs = results.filter((r) => r.q && !r.reasons.length && !r.publicOk && r.q.chapter === ch);
  if (!rs.length) continue;
  L.push(`### ${ch}\uFF08${rs.length} \u984C\uFF09`, "", "| ID | \u7BC0\u9EDE | \u984C\u578B | \u5F85\u8FA6 |", "|---|---|---|---|");
  for (const r of rs) L.push(`| ${r.item.id} | ${r.nodeId} | ${r.q.type} | ${[.../* @__PURE__ */ new Set([...r.pending, ...r.gameMissing.map((g) => "\u88DC " + g)])].join("\uFF1B")} |`);
  L.push("");
}
L.push("## \u5716\u5F62\u5C0D\u61C9\u9700\u6C42\uFF08\u53EA\u5217\u5EFA\u8B70\uFF0C\u672A\u81EA\u52D5\u5957\u7528\uFF09", "", "| ID | \u5C0F\u7BC0 | \u984C\u578B | \u984C\u5E79\u6458\u8981 | \u5019\u9078 SVG |", "|---|---|---|---|---|");
for (const r of results.filter((r2) => r2.needsFigure || r2.item.type === "\u7E6A\u5716")) {
  L.push(`| ${r.item.id} | ${r.item.sec} | ${r.item.type} | ${plain(r.item.stem).slice(0, 36).replace(/\|/g, "\uFF0F")}\u2026 | ${r.suggestions.map((s) => s.replace("assets/economics/", "")).join("<br>") || "\uFF08\u7121\u5019\u9078\uFF0C\u9700\u65B0\u7E6A\uFF09"} |`);
}
L.push("", "## \u904A\u6232\u5C08\u7528\u65B0\u589E\u984C\uFF08\u79C1\u4EBA\u984C\u6E90\uFF0C\u4E0D\u5BEB\u56DE\u4E3B\u984C\u5EAB\uFF09", "");
L.push(gameOnly.length ? ["| ID | \u7BC0\u9EDE | \u884D\u751F\u81EA | \u72C0\u614B |", "|---|---|---|---|", ...gameOnly.map((g) => `| ${g.item.id} | ${g.nodeId ?? "\u2014"} | ${g.q.origin.derivedFrom ?? "\u65B0\u7DE8"} | ${g.reasons.length ? "\u6392\u9664\uFF1A" + g.reasons.join("\uFF1B") : g.publicOk ? "\u5DF2\u6838\u51C6\u516C\u958B" : "\u53EF\u5BE9\u95B1\uFF0C\u5F85\u6559\u5E2B\u6838\u51C6"} |`)].join("\n") : "- \u7121");
L.push("", "## \u9700\u6307\u5B9A\u5C0F\u7BC0", "");
var needSec = results.filter((r) => !mapSection(r.item, ov[r.item.id]).section);
L.push(needSec.length ? `\u5171 ${needSec.length} \u984C\uFF1A` + needSec.map((r) => `${r.item.id}(${r.item.sec})`).join("\u3001") : "- \u7121");
L.push("", "## \u8F38\u51FA\u6A94", "", `- \u5B78\u751F\u7AEF\uFF08\u53EF\u90E8\u7F72\uFF09\uFF1A${PUBLIC_OUT}/chXX.official.json`, `- \u6559\u5E2B\u5BE9\u95B1\uFF08\u79C1\u4EBA\u3001\u4E0D\u90E8\u7F72\uFF09\uFF1A${REVIEW_OUT}/chXX.review.json`, `- overlay \u7BC4\u672C\uFF1A${REPORT_OUT}/overlay-template.json`);
writeFileSync(join(REPORT_OUT, "bank-conversion-report.md"), L.join("\n") + "\n");
writeFileSync(join(REPORT_OUT, "bank-conversion-report.json"), JSON.stringify({ summary, items: results.map((r) => ({ id: r.item.id, sec: r.item.sec, type: r.item.type, node: r.nodeId, convertible: !!r.q && !r.reasons.length, public: r.publicOk, reasons: r.reasons, publicBlockedBy: r.pubBlock, pending: r.pending, missing: r.missing, gameMissing: r.gameMissing, needsFigure: r.needsFigure, svgSuggestions: r.suggestions })) }, null, 1) + "\n");
console.log(JSON.stringify(summary.chapters));
export {
  sanitize
};
