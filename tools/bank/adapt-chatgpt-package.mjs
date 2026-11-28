#!/usr/bin/env node
// 自動由 scripts/bank/adapt-chatgpt-package.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/adapt-chatgpt-package.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
var argv = process.argv.slice(2);
var arg = (k) => {
  const i = argv.indexOf("--" + k);
  return i >= 0 ? argv[i + 1] : void 0;
};
var PKG = arg("package");
var BANK = arg("bank");
var OUT = arg("out");
if (!PKG || !BANK || !OUT) {
  console.error("\u9700\u8981 --package\u3001--bank\u3001--out");
  process.exit(2);
}
var read = (f) => existsSync(join(PKG, f)) ? JSON.parse(readFileSync(join(PKG, f), "utf8")) : null;
var bank = new Map(JSON.parse(readFileSync(BANK, "utf8")).items.map((it) => [it.id, it]));
var plain = (s) => String(s ?? "").replace(/<[^>]*>/g, "").trim();
var overlayProp = read("overlay-proposal.json")?.items ?? {};
var exps = new Map((read("explanation-proposals.json")?.items ?? []).map((x) => [x.id, x.proposedExplanation]));
var deferred = new Map((read("deferred.json") ?? []).map((x) => [x.id, x]));
var newQs = read("new-question-proposals.json")?.items ?? [];
var summary = read("review-summary.json");
var items = {};
var log = { approve: [], defer: [], explanation: [], override: [], unknown: [] };
for (const [id, o] of Object.entries(overlayProp)) {
  if (!bank.has(id)) {
    log.unknown.push(id);
    continue;
  }
  const e = {};
  for (const k of ["section", "conceptTags", "hint"]) if (o[k] !== void 0 && o[k] !== "") e[k] = o[k];
  if (o.notes) e.reviewNotes = o.notes;
  const d = deferred.get(id);
  if (d) {
    e.recommendation = "defer";
    e.reviewNotes = `\u66AB\u7DE9\uFF1A${d.reason}${d.protected ? "\uFF08\u53D7\u8A55\u91CF\u4FDD\u8B77\uFF09" : ""}`;
    log.defer.push(id);
  } else {
    e.recommendation = "approve";
    log.approve.push(id);
  }
  items[id] = e;
}
for (const [id, text] of exps) {
  if (!bank.has(id)) {
    log.unknown.push(id);
    continue;
  }
  items[id] ??= {};
  if (plain(bank.get(id).ex)) {
    items[id].explanationOverride = text;
    log.override.push(id);
  } else {
    items[id].explanation = text;
    log.explanation.push(id);
  }
}
var gameOnly = { schemaVersion: 1, note: "\u904A\u6232\u5C08\u7528\u65B0\u589E\u984C\uFF08\u79C1\u4EBA\u984C\u6E90\uFF0C\u4E0D\u5BEB\u56DE\u4E3B\u984C\u5EAB\uFF09\u3002\u7531 ChatGPT \u8349\u64EC\uFF0C\u6559\u5E2B\u9010\u984C\u6838\u51C6\u5F8C\u624D\u53EF\u516C\u958B\u3002", items: newQs.map((n) => ({
  question: n.question,
  derivedFrom: n.derivedFrom ?? null,
  publish: "hold",
  gameStatus: "draft",
  recommendation: "approve",
  notes: "ChatGPT \u65B0\u589E\u8349\u7A3F\uFF1B\u6559\u5E2B\u5C1A\u672A\u6838\u51C6\u3002"
})) };
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "overlay-patch.ch04.json"), JSON.stringify({
  patchVersion: 1,
  author: "chatgpt",
  createdAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
  description: `ChatGPT CH04 MVP \u79C1\u4EBA\u5019\u9078\u5305\u8F49\u63DB\uFF1A\u521D\u5BE9\u63A1\u7528 ${log.approve.length}\u3001\u66AB\u7DE9 ${log.defer.length}\u3001\u88DC\u89E3\u6790 ${log.explanation.length}\u3001\u6539\u5BEB\u89E3\u6790 ${log.override.length}`,
  items
}, null, 1) + "\n");
writeFileSync(join(OUT, "game-only-questions.json"), JSON.stringify(gameOnly, null, 1) + "\n");
console.log(JSON.stringify({ approve: log.approve.length, defer: log.defer.length, explanation: log.explanation.length, explanationOverride: log.override.length, newQuestions: gameOnly.items.length, unknownIds: log.unknown, packageSummary: summary?.candidateCounts }));
