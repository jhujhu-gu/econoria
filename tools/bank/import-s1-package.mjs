#!/usr/bin/env node
// 自動由 scripts/bank/import-s1-package.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/import-s1-package.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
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

// scripts/bank/import-s1-package.mjs
var argv = process.argv.slice(2);
var arg = (k) => {
  const i = argv.indexOf("--" + k);
  return i >= 0 ? argv[i + 1] : void 0;
};
var BANK = arg("bank");
var ROOT = arg("review-root");
var HANDOFF = arg("handoff");
var GQ = arg("game-questions");
var OUT = arg("out");
var J = (p) => JSON.parse(readFileSync(p, "utf8"));
var bank = new Map(J(BANK).items.map((it) => [it.id, it]));
var plain = (s) => String(s ?? "").replace(/<[^>]*>/g, "").trim();
mkdirSync(OUT, { recursive: true });
var report = { patches: {}, wording: {}, gameOnly: { kept: [], added: [], replaced: [], skippedDuplicate: [], invalid: [] } };
for (const c of ["CH03", "CH05", "CH06", "CH07"]) {
  const p = J(join(ROOT, `ECONORIA_${c}_MVP_private`, "chatgpt-patch.json"));
  writeFileSync(join(OUT, `patch.${c}.json`), JSON.stringify(p, null, 1) + "\n");
  const recs = {};
  for (const v of Object.values(p.items)) recs[v.recommendation ?? "\u2014"] = (recs[v.recommendation ?? "\u2014"] ?? 0) + 1;
  report.patches[c] = { items: Object.keys(p.items).length, recommendations: recs };
}
var w = J(join(HANDOFF, "existing-question-wording-proposals.json")).items;
var wItems = {};
for (const [id, f] of Object.entries(w)) {
  if (!bank.has(id)) {
    report.wording[id] = "\u4E3B\u984C\u5EAB\u7121\u6B64 ID\uFF0C\u7565\u904E";
    continue;
  }
  const e = {};
  if (f.hint) e.hint = f.hint;
  if (f.explanation) {
    if (plain(bank.get(id).ex)) e.explanationOverride = f.explanation;
    else e.explanation = f.explanation;
  }
  e.reviewNotes = "\u7B2C\u4E00\u5B63\u7528\u8A9E\u4FEE\u6B63\uFF08\u5207\u7DDA\u659C\u7387\u8207\u539F\u9EDE\u9023\u7DDA\u659C\u7387\uFF09\uFF1B\u5167\u5BB9\u5DF2\u66F4\u65B0\uFF0C\u9700\u6559\u5E2B\u91CD\u65B0\u6838\u51C6\u3002";
  wItems[id] = e;
  report.wording[id] = Object.keys(e).filter((k) => k !== "reviewNotes").join("\u3001");
}
writeFileSync(join(OUT, "patch.wording.json"), JSON.stringify({ patchVersion: 1, author: "chatgpt", createdAt: "2026-11-28", description: "S1 RELEASE\uFF1A5 \u984C\u65E2\u6709\u984C\u7528\u8A9E\u5C40\u90E8\u4FEE\u6B63", items: wItems }, null, 1) + "\n");
var cur = GQ ? J(GQ) : { schemaVersion: 1, items: [] };
var byId = new Map(cur.items.map((x) => [x.question.id, x]));
cur.items.forEach((x) => report.gameOnly.kept.push(x.question.id));
var add = (q, extra = {}) => {
  if (bank.has(q.id)) {
    report.gameOnly.invalid.push(`${q.id}\uFF1A\u8207\u4E3B\u984C\u5EAB ID \u885D\u7A81`);
    return;
  }
  const qq = { ...q, mode: "official", status: "draft" };
  const errs = validateQuestion(qq);
  if (errs.length) {
    report.gameOnly.invalid.push(`${q.id}\uFF1A${errs.join("\uFF1B")}`);
    return;
  }
  const entry = { question: qq, derivedFrom: extra.derivedFrom ?? null, publish: "hold", gameStatus: "draft", recommendation: extra.recommendation ?? "approve", notes: extra.notes ?? "ChatGPT \u8349\u7A3F\uFF1B\u6559\u5E2B\u5C1A\u672A\u6838\u51C6\u3002" };
  if (byId.has(q.id)) {
    if (extra.replace) {
      byId.set(q.id, entry);
      report.gameOnly.replaced.push(q.id);
    } else report.gameOnly.skippedDuplicate.push(q.id);
    return;
  }
  byId.set(q.id, entry);
  report.gameOnly.added.push(q.id);
};
for (const q of J(join(ROOT, "ECONORIA_S1_question_QA_private", "CH03-game-only-drafts.json")).questions) {
  add(q, q.id === "CH03-REV-c3_027" ? { derivedFrom: "c3_027", notes: "c3_027 \u7684\u7368\u7ACB\u904A\u6232\u8B8A\u5F0F\uFF08\u6559\u5B78\u65B9\u5411\u5DF2\u7531\u6559\u5E2B\u78BA\u8A8D\uFF1B\u539F\u984C\u7DAD\u6301 hold\uFF09\u3002" } : {});
}
for (const c of ["CH06", "CH07"]) for (const q of J(join(ROOT, `ECONORIA_${c}_MVP_private`, "new-question-proposals.json")).questions) add(q);
for (const q of J(join(HANDOFF, "new-graph-questions.corrected.json")).questions) {
  const pending = q.id === "CH03-QA-G002";
  add(q, { replace: true, recommendation: pending ? "defer" : "approve", notes: pending ? "\u6C34\u8207\u947D\u77F3\u50F9\u503C\u77DB\u76FE\u7684\u7BC0\u9EDE\u6B78\u5C6C\u5F85\u6559\u5E2B\u78BA\u8A8D\uFF08\u66AB\u653E CH03-04\uFF09\uFF0C\u66AB\u7DE9\u3002" : "\u4FEE\u6B63\u7248\u5716\u5F62\u984C\uFF08new-graph-questions.corrected.json\uFF09\uFF1BChatGPT \u8349\u7A3F\uFF0C\u6559\u5E2B\u5C1A\u672A\u6838\u51C6\u3002" });
}
var items = [...byId.values()];
writeFileSync(join(OUT, "game-only-questions.json"), JSON.stringify({ schemaVersion: 1, note: "\u904A\u6232\u5C08\u7528\u65B0\u589E\u984C\uFF08\u79C1\u4EBA\u984C\u6E90\uFF0C\u4E0D\u5BEB\u56DE\u4E3B\u984C\u5EAB\uFF09\u3002\u6559\u5E2B\u9010\u984C\u6838\u51C6\u5F8C\u624D\u53EF\u516C\u958B\u3002", items }, null, 1) + "\n");
report.gameOnly.total = items.length;
writeFileSync(join(OUT, "import-report.json"), JSON.stringify(report, null, 1) + "\n");
console.log(JSON.stringify({ patches: report.patches, wording: report.wording, gameOnly: { total: items.length, added: report.gameOnly.added.length, replaced: report.gameOnly.replaced, skippedDuplicate: report.gameOnly.skippedDuplicate, invalid: report.gameOnly.invalid } }, null, 1));
