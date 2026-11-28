#!/usr/bin/env node
// 自動由 scripts/bank/build-approval-list.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/build-approval-list.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";
var argv = process.argv.slice(2);
var arg = (k, d) => {
  const i = argv.indexOf("--" + k);
  return i >= 0 ? argv[i + 1] : d;
};
var REVIEW = arg("review");
var OVERLAY = arg("overlay");
var GQ = arg("game-questions");
var OUT = arg("out");
var PREFIX = arg("prefix", "\u7B2C\u4E00\u5B63");
var BANK = arg("bank");
var LEX = arg("lexicon", "public/data/lexicon.json");
var files = statSync(REVIEW).isDirectory() ? readdirSync(REVIEW).filter((f) => f.endsWith(".json")).sort().map((f) => join(REVIEW, f)) : [REVIEW];
var qs = files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")).questions);
var ov = JSON.parse(readFileSync(OVERLAY, "utf8")).items ?? {};
var gq = GQ && existsSync(GQ) ? JSON.parse(readFileSync(GQ, "utf8")).items : [];
var bankData = BANK && existsSync(BANK) ? JSON.parse(readFileSync(BANK, "utf8")) : null;
var bank = new Map((bankData?.items ?? []).map((it) => [it.id, it]));
var sel = new Set(bankData?.meta?.current?.sel ?? []);
var lex = existsSync(LEX) ? JSON.parse(readFileSync(LEX, "utf8")) : { trials: {} };
var plain = (s) => String(s ?? "").replace(/<sub>(.*?)<\/sub>/g, "_$1").replace(/<sup>(.*?)<\/sup>/g, "^$1").replace(/<span class="blank"><\/span>/g, "\uFF3F\uFF3F").replace(/<\/t[dh]>/g, " | ").replace(/<\/tr>/g, " / ").replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
var SRC = { bank: "\u539F\u984C\u89E3\u6790", overlay: "ChatGPT \u88DC\u5BEB\uFF08\u539F\u984C\u7121\u89E3\u6790\uFF09", "overlay-override": "ChatGPT \u6539\u5BEB\uFF08\u53D6\u4EE3\u539F\u984C\u89E3\u6790\uFF0C\u50C5\u904A\u6232\u7AEF\uFF09" };
var exSrc = (q) => q.origin?.source === "game-only" ? "ChatGPT \u65B0\u589E\u984C" : SRC[q.explanationSource ?? "bank"] ?? q.explanationSource;
var source = (q) => q.origin?.source === "game-only" ? `\u904A\u6232\u65B0\u589E\u984C${q.origin.derivedFrom ? `\uFF08\u884D\u751F\u81EA ${q.origin.derivedFrom}\uFF09` : ""}` : `\u4E3B\u984C\u5EAB ${q.id}`;
var flags = (q) => {
  const b = bank.get(q.origin?.derivedFrom ?? q.id);
  const f = [];
  if (b?.used?.length) f.push("\u66FE\u7528\u65BC\u6BB5\u8003");
  if (sel.has(q.id)) f.push("\u76EE\u524D\u51FA\u984C\u9078\u55AE");
  return f.join("\u3001") || "\u7121";
};
var ansText = (q) => q.answer.kind === "option" ? `${q.answer.optionId.toUpperCase()} ${plain(q.options.find((x) => x.id === q.answer.optionId)?.text)}` : `${q.answer.value}${q.answer.unit ?? ""}\uFF08\u5BB9\u8A31\u8AA4\u5DEE ${q.answer.tolerance}\uFF09`;
var meta = (q) => ov[q.id] ?? gq.find((g) => g.question?.id === q.id) ?? {};
var nodes = [...new Set(qs.map((q) => q.section))].sort();
mkdirSync(OUT, { recursive: true });
var L = [
  `# ${PREFIX}\u5F85\u6559\u5E2B\u6838\u51C6\u6E05\u55AE\uFF08${qs.length} \u984C\uFF09`,
  "",
  `\u7522\u751F\u6642\u9593\uFF1A${(/* @__PURE__ */ new Date()).toISOString()}\u3002\u6240\u6709\u984C\u76EE\u76EE\u524D\u90FD\u662F hold\uFF0Fdraft\uFF0C**\u5B78\u751F\u7AEF 0 \u984C**\u3002`,
  "",
  "## \u600E\u9EBC\u6838\u51C6",
  "",
  `1. \u7528 Excel \u958B\u555F\u300C${PREFIX}_\u6559\u5E2B\u6838\u51C6\u8868.csv\u300D\uFF08\u5EFA\u8B70\u6539\u7528\u300C\u79C1\u4EBA\u6559\u5E2B\u984C\u5EAB\u5BE9\u6838\u4E2D\u5FC3\u300D\uFF09\u3002\u53EA\u586B publish\uFF5EreviewedAt \u4E94\u6B04\uFF1BcontentHash \u662F\u984C\u76EE\u7248\u672C\u6307\u7D0B\uFF0C**\u4E0D\u8981\u4FEE\u6539**\uFF08\u5167\u5BB9\u6539\u904E\u7684\u984C\u76EE\u6307\u7D0B\u6703\u4E0D\u540C\uFF0C\u820A\u6838\u51C6\u4E0D\u6703\u88AB\u5957\u7528\uFF09\uFF1B\u4FDD\u8B77\u984C\u624D\u9700\u8981\u586B allowExamUsed\uFF0FconfirmNotUpcomingExam\uFF1Dtrue\uFF1B\u300C\u53C3\u8003_\u300D\u958B\u982D\u7684\u6B04\u4F4D\u53EA\u4F9B\u5C0D\u7167\u3002`,
  "2. \u8981\u516C\u958B\u7684\u984C\u76EE\u586B\uFF1A`publish`=student\u3001`gameStatus`=published\u3001`publishCategory`=practice\uFF08\u4E00\u822C\u7DF4\u7FD2\uFF09\uFF0Fpublic-past-exam\uFF08\u516C\u958B\u6B77\u5C46\uFF09\uFF0Fschool-exam-finished\uFF08\u5DF2\u8003\u5B8C\u6821\u5167\u8A66\u984C\uFF09\u3001`reviewedBy`=\u5BE9\u6838\u4EBA\u3001`reviewedAt`=YYYY-MM-DD\u3002",
  "3. \u4E0D\u586B\u7684\u984C\u76EE\u7DAD\u6301\u4E0D\u516C\u958B\u3002\u5B58\u6210 CSV\uFF08UTF-8\uFF09\u5F8C\u4EA4\u7D66 Claude \u532F\u5165\u4E26\u91CD\u65B0\u7522\u751F\u5B78\u751F\u7AEF\u984C\u5EAB\u3002",
  "- \u300CChatGPT \u6539\u5BEB\u300D\u7684\u89E3\u6790\uFF1A\u6838\u51C6\u8A72\u984C\u5373\u4EE3\u8868\u540C\u610F\u904A\u6232\u7AEF\u4F7F\u7528\u65B0\u89E3\u6790\uFF1B\u4E3B\u984C\u5EAB\u539F\u6587\u4E0D\u8B8A\u3002",
  "- \u5167\u5BB9\u65E5\u5F8C\u82E5\u518D\u4FEE\u6539\uFF0C\u5FC5\u9808\u91CD\u65B0\u6838\u51C6\u3002AI \u7684\u5EFA\u8B70\u4E0D\u7B49\u65BC\u6559\u5E2B\u6838\u51C6\u3002",
  ""
];
for (const n of nodes) {
  const list = qs.filter((q) => q.section === n);
  L.push(`## ${n} ${lex.trials?.[n]?.zh ?? ""}\uFF08${list.length} \u984C\uFF09`, "");
  for (const q of list) {
    const m = meta(q);
    L.push(
      `### \u25A1 ${q.id}\uFF5C${q.type}\uFF5C\u96E3\u5EA6 ${q.difficulty}\uFF5C${source(q)}\uFF5C\u4FDD\u8B77\u65D7\u6A19\uFF1A${flags(q)}\uFF5C\u7248\u672C ${q.revision}\uFF08${q.contentHash}\uFF09`,
      "",
      plain(q.stem),
      "",
      ...(q.options ?? []).map((x) => `- (${x.id.toUpperCase()}) ${plain(x.text)}`),
      "",
      `**\u7B54\u6848**\uFF1A${ansText(q)}`,
      "",
      ...(q.media ?? []).map((x) => `**\u5716\u5F62**\uFF1A\`${x.src}\`\uFF08${x.alt}\uFF09`),
      "",
      `**\u89E3\u6790**\uFF08${exSrc(q)}\uFF09\uFF1A${plain(q.explanation)}`,
      "",
      `**\u63D0\u793A**\uFF1A${q.hint ?? "\uFF08\u7121\uFF09"}\uFF5C**\u89C0\u5FF5**\uFF1A${q.conceptTags.join("\u3001") || "\uFF08\u7121\uFF09"}`,
      "",
      m.reviewNotes || m.notes ? `**ChatGPT \u5BE9\u984C**\uFF1A${m.reviewNotes ?? m.notes}` : "",
      ""
    );
  }
}
writeFileSync(join(OUT, `${PREFIX}_\u5F85\u6559\u5E2B\u6838\u51C6\u6E05\u55AE.md`), L.join("\n"));
var esc = (v) => {
  const t = String(v ?? "");
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
var head = ["id", "publish", "gameStatus", "publishCategory", "reviewedBy", "reviewedAt", "contentHash", "allowExamUsed", "confirmNotUpcomingExam", "\u53C3\u8003_\u7248\u672C", "\u53C3\u8003_\u7BC0\u9EDE", "\u53C3\u8003_\u77E5\u8B58\u8A66\u7149", "\u53C3\u8003_\u984C\u578B", "\u53C3\u8003_\u4F86\u6E90", "\u53C3\u8003_\u4FDD\u8B77\u65D7\u6A19", "\u53C3\u8003_\u984C\u5E79", "\u53C3\u8003_\u9078\u9805", "\u53C3\u8003_\u7B54\u6848", "\u53C3\u8003_\u5716\u5F62", "\u53C3\u8003_\u89E3\u6790\u4F86\u6E90", "\u53C3\u8003_\u89E3\u6790", "\u53C3\u8003_\u63D0\u793A", "\u53C3\u8003_ChatGPT\u610F\u898B"];
var rows = qs.map((q) => {
  const m = meta(q);
  return [
    q.id,
    "",
    "",
    "",
    "",
    "",
    q.contentHash ?? "",
    "",
    "",
    q.revision,
    q.section,
    lex.trials?.[q.section]?.zh ?? "",
    q.type,
    source(q),
    flags(q),
    plain(q.stem),
    (q.options ?? []).map((x) => `(${x.id.toUpperCase()}) ${plain(x.text)}`).join("\n"),
    ansText(q),
    (q.media ?? []).map((x) => x.src.split("/").pop()).join("\u3001"),
    exSrc(q),
    plain(q.explanation),
    q.hint ?? "",
    m.reviewNotes ?? m.notes ?? ""
  ].map(esc).join(",");
});
writeFileSync(join(OUT, `${PREFIX}_\u6559\u5E2B\u6838\u51C6\u8868.csv`), "\uFEFF" + [head.join(","), ...rows].join("\r\n") + "\r\n");
console.log(`\u6E05\u55AE ${qs.length} \u984C\uFF08${nodes.length} \u500B\u7BC0\u9EDE\uFF09\u2192 ${OUT}`);
