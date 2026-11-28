#!/usr/bin/env node
// 自動由 scripts/bank/export-chatgpt-review-pack.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/export-chatgpt-review-pack.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync, statSync, rmSync } from "node:fs";
import { join, dirname, basename, relative } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
var argv = process.argv.slice(2);
var arg = (k, d) => {
  const i = argv.indexOf("--" + k);
  return i >= 0 ? argv[i + 1] : d;
};
var args = (k) => argv.flatMap((a, i) => a === "--" + k ? [argv[i + 1]] : []);
var BANK = arg("bank");
var OVERLAY = arg("overlay");
var GQ = arg("game-questions");
var REVIEW = arg("review", "private/review/questions");
var SPECS = arg("specs");
var VERSION = arg("version", "MVP-04.1");
var OUT = arg("out", "private/chatgpt-pack");
var REPORTS = args("reports");
if (!BANK || !OVERLAY || !GQ) {
  console.error("\u9700\u8981 --bank\u3001--overlay\u3001--game-questions");
  process.exit(2);
}
var stamp = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10).replace(/-/g, "");
var NAME = `ECONORIA_${VERSION}_ChatGPT_review_private_${stamp}`;
var W = join(OUT, NAME);
rmSync(W, { recursive: true, force: true });
mkdirSync(W, { recursive: true });
var put = (rel, content) => {
  const p = join(W, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
};
var cp = (from, rel) => {
  if (!existsSync(from)) {
    console.warn("\u7565\u904E\uFF08\u4E0D\u5B58\u5728\uFF09\uFF1A" + from);
    return false;
  }
  const p = join(W, rel);
  mkdirSync(dirname(p), { recursive: true });
  copyFileSync(from, p);
  return true;
};
var walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
var plain = (s) => String(s ?? "").replace(/<\/t[dh]>/g, " | ").replace(/<\/tr>/g, " / ").replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
var bank = JSON.parse(readFileSync(BANK, "utf8"));
var bankSha = createHash("sha256").update(readFileSync(BANK)).digest("hex");
var byId = new Map(bank.items.map((it) => [it.id, it]));
var sel = new Set(bank.meta?.current?.sel ?? []);
var ov = JSON.parse(readFileSync(OVERLAY, "utf8"));
var gq = JSON.parse(readFileSync(GQ, "utf8"));
var season = JSON.parse(readFileSync("public/data/seasons/season-01.json", "utf8"));
var lex = JSON.parse(readFileSync("public/data/lexicon.json", "utf8"));
var rewards = JSON.parse(readFileSync("public/data/config/rewards.json", "utf8"));
var pkg = JSON.parse(readFileSync("package.json", "utf8"));
var questions = readdirSync(REVIEW).filter((f) => f.endsWith(".json")).sort().flatMap((f) => JSON.parse(readFileSync(join(REVIEW, f), "utf8")).questions);
var nodeOf = (sec) => season.nodes.find((n) => n.id === sec || Array.isArray(season.sectionWhitelist?.[n.id]) && season.sectionWhitelist[n.id].includes(sec))?.id ?? sec;
var cands = questions.map((q) => {
  const isGame = q.origin?.source === "game-only";
  const g = isGame ? gq.items.find((x) => x.question?.id === q.id) : null;
  const o = isGame ? g : ov.items[q.id] ?? {};
  const b = byId.get(isGame ? g?.derivedFrom : q.id);
  const node = nodeOf(q.section);
  return {
    id: q.id,
    chapter: q.chapter,
    node,
    trial: lex.trials?.[node]?.zh ?? "",
    type: q.type,
    difficulty: q.difficulty,
    revision: q.revision,
    contentHash: q.contentHash,
    source: isGame ? { kind: "game-only", derivedFrom: g?.derivedFrom ?? null } : { kind: "master-bank", id: q.id, ref: b?.src ?? null },
    protection: { usedInExam: (b?.used ?? []).length > 0, usedIn: b?.used ?? [], inCurrentSelection: !!b && sel.has(b.id) },
    conceptTags: q.conceptTags,
    textFormat: q.textFormat ?? "plain",
    stem: q.stem,
    options: q.options ?? null,
    answer: q.answer,
    table: q.table ?? null,
    media: q.media ?? [],
    gameExplanation: q.explanation,
    explanationSource: isGame ? "game-only" : q.explanationSource ?? "bank",
    hint: q.hint ?? "",
    originalExplanation: b ? b.ex ?? "" : null,
    originalStem: b && isGame ? b.stem : void 0,
    approval: { publish: o?.publish ?? "hold", gameStatus: o?.gameStatus ?? "draft", publishCategory: o?.publishCategory ?? null, reviewedBy: o?.reviewedBy ?? null, reviewedAt: o?.reviewedAt ?? null },
    recommendation: o?.recommendation ?? null,
    chatgptNotes: o?.reviewNotes ?? o?.notes ?? ""
  };
});
put("03_\u984C\u76EE/S01_candidates_full.json", JSON.stringify({ generatedAt: (/* @__PURE__ */ new Date()).toISOString(), count: cands.length, note: "\u7B2C\u4E00\u5B63\u79C1\u4EBA\u5019\u9078\u984C\u5B8C\u6574\u5167\u5BB9\uFF08\u672A\u6838\u51C6\uFF0C\u79C1\u4EBA\uFF09\u3002\u53EA\u542B\u5019\u9078\u984C\uFF1B\u975E\u5019\u9078\u7684\u4E3B\u984C\u5EAB\u984C\u76EE\uFF08\u542B\u53D7\u4FDD\u8B77\u6BB5\u8003\u984C\uFF09\u4E0D\u5728\u6B64\u5305\u3002", items: cands }, null, 1));
var mdQ = ["# \u7B2C\u4E00\u5B63\u79C1\u4EBA\u5019\u9078\u984C\uFF08\u53EF\u8B80\u7248\uFF09", "", `\u5171 ${cands.length} \u984C\u3002\u5B8C\u6574\u6B04\u4F4D\u898B S01_candidates_full.json\u3002`, ""];
for (const n of season.nodes) {
  const list = cands.filter((c) => c.node === n.id);
  mdQ.push(`## ${n.id} ${lex.trials?.[n.id]?.zh ?? ""}\uFF08${list.length} \u984C\uFF09`, "");
  for (const c of list) {
    mdQ.push(
      `### ${c.id}\uFF5C${c.type}\uFF5C\u89C0\u5FF5\uFF1A${c.conceptTags.join("\u3001")}${c.protection.usedInExam || c.protection.inCurrentSelection ? "\uFF5C\u26A0 \u8A55\u91CF\u4FDD\u8B77" : ""}`,
      "",
      plain(c.stem),
      "",
      ...(c.options ?? []).map((o) => `- (${o.id.toUpperCase()}) ${plain(o.text)}`),
      "",
      `\u7B54\u6848\uFF1A${c.answer.kind === "option" ? c.answer.optionId.toUpperCase() : `${c.answer.value}${c.answer.unit ?? ""}\uFF08\u8AA4\u5DEE ${c.answer.tolerance}\uFF09`}`,
      ...c.media.length ? [`\u5716\u5F62\uFF1A${c.media.map((m) => m.src).join("\u3001")}`] : [],
      `\u904A\u6232\u89E3\u6790\uFF08${c.explanationSource}\uFF09\uFF1A${plain(c.gameExplanation)}`,
      `\u539F\u59CB\u89E3\u6790\uFF1A${c.originalExplanation == null ? "\uFF08\u7121\u539F\u984C\uFF09" : plain(c.originalExplanation) || "\uFF08\u539F\u984C\u7121\u89E3\u6790\uFF09"}`,
      `\u63D0\u793A\uFF1A${c.hint || "\uFF08\u7121\uFF09"}`,
      ""
    );
  }
}
put("03_\u984C\u76EE/S01_candidates_readable.md", mdQ.join("\n"));
mkdirSync(join(W, "05_\u8A18\u61B6\u4FEE\u5FA9"), { recursive: true });
execFileSync(process.execPath, ["scripts/bank/repair-variant-check.ts", REVIEW, join(W, "05_\u8A18\u61B6\u4FEE\u5FA9/repair-variant-check.md"), join(W, "05_\u8A18\u61B6\u4FEE\u5FA9/repair-gaps.json")].map(String), { stdio: "ignore", env: process.env });
cp(OVERLAY, "07_\u904A\u6232\u5C08\u7528\u984C\u5EAB/econoria-overlay.json");
cp(GQ, "07_\u904A\u6232\u5C08\u7528\u984C\u5EAB/game-only-questions.json");
for (const f of existsSync("docs/schemas") ? readdirSync("docs/schemas") : []) cp(join("docs/schemas", f), "09_\u8CC7\u6599\u5951\u7D04/schemas/" + f);
cp("docs/DATA_CONTRACT.md", "09_\u8CC7\u6599\u5951\u7D04/DATA_CONTRACT.md");
put("09_\u8CC7\u6599\u5951\u7D04/MERGE_PATCH_CONTRACT.md", [
  "# merge-overlay-patch.mjs \u8CC7\u6599\u5951\u7D04\uFF08ChatGPT \u4EA4\u56DE\u6A94\u6848\u7684\u683C\u5F0F\uFF09",
  "",
  "\u4E00\u5F8B\u4F9D\u300C\u984C\u76EE ID\u300D\u5408\u4F75\u3002\u4E3B\u984C\u5EAB\u6C38\u9060\u552F\u8B80\uFF1B\u5DE5\u5177\u9810\u8A2D\u53EA\u9810\u89BD\uFF0C\u6559\u5E2B\u78BA\u8A8D\u5F8C\u624D --apply\uFF08\u5BEB\u5165\u524D\u81EA\u52D5\u5099\u4EFD\uFF09\u3002\u4EFB\u4F55\u4E00\u7B46\u88AB\u62D2\u7D55\u6642\u6574\u4EFD\u4E0D\u5BEB\u5165\u3002",
  "",
  "```json",
  JSON.stringify({ patchVersion: 1, author: "chatgpt", createdAt: "YYYY-MM-DD", description: "\u8AAA\u660E", items: { "<\u4E3B\u984C\u5EAB\u984C\u76EEID>": { explanation: "\u539F\u984C\u7121\u89E3\u6790\u6642\u88DC\u5BEB", explanationOverride: "\u539F\u984C\u6709\u89E3\u6790\u3001\u904A\u6232\u7AEF\u6539\u7528\u65B0\u89E3\u6790\u6642", hint: "\u63D0\u793A", conceptTags: ["\u89C0\u5FF5\u6A19\u7C64"], section: "CH06-02", media: [{ kind: "svg", src: "assets/economics/ch06/xxx.svg", alt: "\u5716\u5F62\u8AAA\u660E" }], answer: { kind: "numeric", value: 6, tolerance: 0 }, recommendation: "approve|revise|reject|defer|needs-figure|needs-split", reviewNotes: "\u5BE9\u984C\u610F\u898B" } }, gameQuestions: { add: [{ derivedFrom: "<\u4E3B\u984C\u5EABID \u6216 null>", recommendation: "approve", notes: "\u8AAA\u660E", question: { id: "CH06-NEW-004", chapter: "CH06", section: "CH06-02", conceptTags: ["\u908A\u969B\u6536\u76CA"], type: "single_choice", difficulty: 2, stem: "\u984C\u5E79", options: [{ id: "a", text: "\u2026" }], answer: { kind: "option", optionId: "a" }, explanation: "\u89E3\u6790", hint: "\u63D0\u793A" } }], edit: { "<\u904A\u6232\u5C08\u7528\u984CID>": { stem: "\u2026", options: [{ id: "a", text: "\u2026" }], explanation: "\u2026", hint: "\u2026", conceptTags: ["\u2026"] } } } }, null, 1),
  "```",
  "",
  "\u898F\u5247\uFF1A",
  "- author=chatgpt \u53EA\u80FD\u63D0\u4F9B\u5167\u5BB9\u6B04\u4F4D\uFF1Bpublish\u3001gameStatus\u3001reviewedBy\u3001reviewedAt\u3001publishCategory\u3001approvedHash \u7B49\u6838\u51C6\u6B04\u4F4D\u4E00\u5F8B\u5254\u9664\uFF08\u53EA\u6709\u6559\u5E2B\u80FD\u6838\u51C6\uFF09\u3002",
  "- \u4E3B\u984C\u5EAB\u984C\u76EE\u7684\u984C\u5E79\uFF0F\u9078\u9805\u4E0D\u80FD\u76F4\u63A5\u6539\uFF1A\u8ACB\u7528 gameQuestions.add \u5EFA\u7ACB\u300C\u884D\u751F\u8B8A\u5F0F\u300D\uFF08derivedFrom\uFF1D\u539F\u984C ID\uFF09\uFF0C\u6703\u7E7C\u627F\u539F\u984C\u7684\u8A55\u91CF\u4FDD\u8B77\u3002",
  "- \u904A\u6232\u5C08\u7528\u984C\uFF08game-only\uFF09\u7684\u5167\u5BB9\u4FEE\u6539\u7528 gameQuestions.edit\u3002\u65B0\u589E\u984C\u4E00\u5F8B\u5F9E\u300C\u5F85\u5BE9\u6838\u300D\u958B\u59CB\u3002",
  "- \u4EFB\u4F55\u5BE6\u8CEA\u5167\u5BB9\u4FEE\u6539\u90FD\u6703\u8B93\u8A72\u984C\u6838\u51C6\u5931\u6548\u3001\u7248\u672C\uFF0B1\uFF08\u6838\u51C6\u7D81\u5B9A\u984C\u76EE\u5167\u5BB9\u6307\u7D0B contentHash\uFF09\u3002",
  "- section \u5FC5\u9808\u5728\u7B2C\u4E00\u5B63\u767D\u540D\u55AE\uFF08CH03-03 \u81F3 CH07-01-02\uFF09\uFF1Bmedia \u7684 SVG \u5FC5\u9808\u5B58\u5728\u65BC assets/economics/\u3002",
  "- \u89C0\u5FF5\u6A19\u7C64\uFF1A\u8A18\u61B6\u4FEE\u5FA9\u63A1\u56B4\u683C\u914D\u5C0D\uFF0C\u8B8A\u5316\u984C\u5FC5\u9808\u8207\u539F\u984C\u5171\u7528\u81F3\u5C11\u4E00\u500B\u89C0\u5FF5\u6A19\u7C64\uFF1B\u540C\u4E00\u89C0\u5FF5\u8ACB\u4F7F\u7528\u5B8C\u5168\u76F8\u540C\u7684\u6A19\u7C64\u6587\u5B57\u3002",
  ""
].join("\n"));
var svgs = walk("public/assets/economics").filter((f) => f.endsWith(".svg"));
for (const f of svgs) cp(f, "10_\u7D20\u6750/" + relative("public", f).replace(/\\/g, "/"));
cp("docs/ASSET_MAP.md", "10_\u7D20\u6750/ASSET_MAP.md");
var usage = {};
for (const c of cands) for (const m of c.media) (usage[m.src] ??= []).push(c.id);
put("10_\u7D20\u6750/svg-index.json", JSON.stringify(svgs.map((f) => {
  const src = relative("public", f).replace(/\\/g, "/");
  return { src, bytes: statSync(f).size, usedBy: usage[src] ?? [] };
}), null, 1));
if (SPECS) for (const f of ["CURRICULUM_MAP.md", "SEASON_01_DESIGN.md", "QUESTION_BANK_SCHEMA.md", "WORLD_LORE_AND_NAMING_V1.1.md", "AI_COLLABORATION_WORKFLOW.md"]) cp(join(SPECS, f), "11_\u8AB2\u7A0B\u8207\u898F\u683C/" + f);
cp("public/data/seasons/season-01.json", "11_\u8AB2\u7A0B\u8207\u898F\u683C/season-01.json");
cp("public/data/lexicon.json", "11_\u8AB2\u7A0B\u8207\u898F\u683C/lexicon.json");
cp("public/data/config/rewards.json", "11_\u8AB2\u7A0B\u8207\u898F\u683C/rewards.json");
for (const r of REPORTS) {
  if (!existsSync(r)) continue;
  for (const f of statSync(r).isDirectory() ? walk(r) : [r]) if (/\.(md|json|txt|csv)$/.test(f) && !/review-data|overlay\.backup/.test(f)) cp(f, "12_\u5831\u544A/" + basename(f));
}
put("01_PROJECT_INDEX.md", [
  "# ECONORIA \u5C08\u6848\u76EE\u9304\u8207\u91CD\u8981\u6A94\u6848\u7D22\u5F15",
  "",
  `\u7522\u751F\uFF1A${(/* @__PURE__ */ new Date()).toISOString()}\uFF5C\u7248\u672C ${VERSION}\uFF08package ${pkg.version}\uFF09`,
  "",
  "\u6B63\u5F0F\u958B\u767C\u4F4D\u7F6E\uFF1A`D:\\ECONORIA \u827E\u53EF\u8AFE\u4E9E`\uFF08\u6559\u5E2B\u96FB\u8166\uFF09\u3002",
  "",
  "| \u4F4D\u7F6E | \u5167\u5BB9 |",
  "|---|---|",
  "| 01_\u958B\u767C\u898F\u683C\\ | \u898F\u683C\uFF1AMASTER_PLAN\u3001CURRICULUM_MAP\u3001SEASON_01_DESIGN\u3001WORLD_LORE_AND_NAMING_V1.1\u3001S01_STORY\u3001AI_COLLABORATION_WORKFLOW |",
  "| 04_\u6B63\u5F0F\u904A\u6232\u7D20\u6750\\ | \u6B63\u5F0F\u7F8E\u8853\u8207\u7D93\u6FDF\u5B78 SVG\uFF08manifest \u6838\u5C0D\uFF09 |",
  "| 05_\u7A0B\u5F0F\u8207\u7248\u672C\u5099\u4EFD\\ | \u5404\u7248\u6559\u5E2B\u6E2C\u8A66\u7248\u8207\u539F\u59CB\u78BC zip\uFF08MVP-02\u300103\u300104\u300104.1\u2026\uFF0C\u4E0D\u8986\u84CB\uFF09 |",
  "| 06_\u6E2C\u8A66\u8207\u4FEE\u6539\u7D00\u9304\\<\u7248\u672C>\\ | \u958B\u767C\u5831\u544A\u3001\u6E2C\u8A66\u7D50\u679C\u3001\u622A\u5716 |",
  "| 07_\u984C\u5EAB\u8207\u51FA\u984C\u7CFB\u7D71\\\u984C\u5EAB_\u7D93\u6FDF\u5B78\u4E0A.json | \u4E3B\u984C\u5EAB\uFF08\u552F\u8B80\uFF0C\u4E0D\u5728\u672C\u5305\uFF09 |",
  "| 07_\u984C\u5EAB\u8207\u51FA\u984C\u7CFB\u7D71\\\u904A\u6232\u5C08\u7528\u984C\u5EAB\\econoria-overlay.json | \u904A\u6232\u7AEF\u5C0D\u7167\uFF1A\u89E3\u6790\u3001\u63D0\u793A\u3001\u89C0\u5FF5\u3001\u6838\u51C6\u72C0\u614B\uFF08\u672C\u5305 07_\u904A\u6232\u5C08\u7528\u984C\u5EAB\uFF09 |",
  "| 07_\u984C\u5EAB\u8207\u51FA\u984C\u7CFB\u7D71\\\u904A\u6232\u5C08\u7528\u984C\u5EAB\\game-only-questions.json | \u904A\u6232\u5C08\u7528\u65B0\u589E\u984C\u8207\u884D\u751F\u8B8A\u5F0F |",
  "| 07_\u984C\u5EAB\u8207\u51FA\u984C\u7CFB\u7D71\\\u904A\u6232\u5C08\u7528\u984C\u5EAB\\MVP-04.1_\u5BE9\u6838\u4E2D\u5FC3\\ | \u79C1\u4EBA\u6559\u5E2B\u984C\u5EAB\u5BE9\u6838\u4E2D\u5FC3 |",
  "| 07_\u984C\u5EAB\u8207\u51FA\u984C\u7CFB\u7D71\\\u904A\u6232\u5C08\u7528\u984C\u5EAB\\ChatGPT_\u5354\u4F5C\u4EA4\u63A5\\ | \u672C\u5354\u4F5C\u5305\u6B77\u6B21\u7248\u672C |",
  "| Google Drive\uFF1AECONORIA_AI\u5354\u4F5C\uFF0F01_Claude\u7D66ChatGPT\u300102_ChatGPT\u7D66Claude | \u96F2\u7AEF\u4EA4\u63A5\u5340 |",
  "",
  "\u7A0B\u5F0F\uFF08\u539F\u59CB\u78BC zip \u5167\uFF09\uFF1Asrc/\uFF08\u5F15\u64CE\u3001\u5B58\u6A94\u3001\u756B\u9762\uFF09\u3001public/data/\uFF08\u4E16\u754C\u3001\u8CFD\u5B63\u3001\u8A2D\u5B9A\u3001\u5287\u60C5\u3001\u984C\u76EE\uFF09\u3001scripts/bank/\uFF08\u984C\u5EAB\u5DE5\u5177\uFF09\u3001tests/\u3002",
  ""
].join("\n"));
put("02_VERSION_AND_PROGRESS.md", [
  `# \u7248\u672C\u8CC7\u8A0A\u8207\u958B\u767C\u9032\u5EA6\uFF08${VERSION}\uFF09`,
  "",
  `- \u7522\u751F\u6642\u9593\uFF1A${(/* @__PURE__ */ new Date()).toISOString()}`,
  `- \u7A0B\u5F0F\u7248\u672C\uFF1A${pkg.version}`,
  `- \u4E3B\u984C\u5EAB\uFF1A${basename(BANK)}\uFF0C${bank.items.length} \u984C\uFF0CSHA-256 ${bankSha.slice(0, 16)}\u2026\uFF08\u552F\u8B80\uFF0C\u672A\u4FEE\u6539\uFF09`,
  `- \u7B2C\u4E00\u5B63\u5019\u9078\uFF1A${cands.length} \u984C\uFF08\u5B78\u751F\u7AEF\u516C\u958B ${cands.filter((c) => c.approval.publish === "student").length} \u984C\uFF09`,
  `- \u8A18\u61B6\u4FEE\u5FA9\u914D\u5C0D\uFF1A${rewards.repair.variantMatch}\uFF08\u56B4\u683C\uFF09`,
  "",
  "## \u5DF2\u5B8C\u6210",
  "",
  "- \u7B2C\u4E00\u5B63\u4E94\u5340\u300118 \u500B\u77E5\u8B58\u8A66\u7149\u3001\u5340\u57DF\u5B88\u8B77\u8005\u3001\u8AFE\u7DAD\u65AF\u6700\u7D42\u8A66\u7149\u3001\u5287\u60C5\u3001\u5192\u96AA\u88DC\u7D66\u5546\u5E97\uFF08MVP-04\uFF09",
  "- MVP-04.1\uFF1A\u6559\u5E2B\u5BE9\u6838\u4E2D\u5FC3\u3001\u6838\u51C6\u8207\u984C\u76EE\u7248\u672C\u7D81\u5B9A\u3001\u5340\u57DF\u8A18\u61B6\u788E\u7247\u8207\u7B2C\u4E00\u5B63\u901A\u95DC\u6210\u5C31\u3001\u56B4\u683C\u914D\u5C0D\u3001c6_069 \u8B8A\u5F0F\u3001\u659C\u7387\u7528\u8A9E\u4FEE\u6B63",
  "- MVP-04.2\uFF1A\u6559\u5E2B\u8A66\u73A9 Batch 01 \u4FEE\u6B63\uFF08\u662F\u975E\u984C\u6B63\u5F0F\u5716\u793A\u3001\u79FB\u9664\u591A\u9918\u52FE\u53C9\u3001\u5C0E\u5E2B\u7684\u63D0\u9EDE\u6587\u5B57\u3001\u908A\u969B\u91CF\u8A08\u7B97\u89E3\u6790\u5B8C\u6574\u5448\u73FE \xF7 \u8B8A\u5316\u91CF\uFF09",
  "",
  "## \u5C1A\u672A\u5B8C\u6210",
  "",
  "- \u6559\u5E2B\u9010\u984C\u6838\u51C6\uFF08\u76EE\u524D\u5B78\u751F\u7AEF 0 \u984C\uFF09",
  "- \u8A18\u61B6\u4FEE\u5FA9\u7F3A\u53E3\u88DC\u984C\uFF08\u898B 05_\u8A18\u61B6\u4FEE\u5FA9\uFF09",
  "- \u6C34\u8207\u947D\u77F3\u3001CH03-QA-G002\uFF08\u7B49\u5F85\u6559\u6750\u5C0F\u7BC0\u78BA\u8A8D\uFF09",
  "- Vite \u6B63\u5F0F\u5EFA\u7F6E\u3001\u5BE6\u9AD4\u624B\u6A5F\u6E2C\u8A66\u3001\u6B63\u5F0F\u90E8\u7F72",
  ""
].join("\n"));
var gaps = JSON.parse(readFileSync(join(W, "05_\u8A18\u61B6\u4FEE\u5FA9/repair-gaps.json"), "utf8"));
put("README_FOR_CHATGPT.md", [
  `# ECONORIA ${VERSION} ChatGPT \u5354\u4F5C\u5305\uFF08\u79C1\u4EBA\uFF09`,
  "",
  "> \u79C1\u4EBA\u8CC7\u6599\uFF1A\u542B\u5C1A\u672A\u6838\u51C6\u7684\u984C\u76EE\u3002\u4E0D\u53EF\u653E\u5165\u516C\u958B\u7DB2\u7AD9\u3001\u516C\u958B GitHub \u6216\u5206\u4EAB\u9023\u7D50\u3002",
  "",
  "## \u9019\u6B21\u9700\u8981 ChatGPT \u5354\u52A9\u7684\u5DE5\u4F5C",
  "",
  `1. **\u8A18\u61B6\u4FEE\u5FA9\u7F3A\u53E3\uFF08\u6700\u91CD\u8981\uFF09**\uFF1A\u56B4\u683C\u914D\u5C0D\u4E0B\u6709 ${gaps.stat.strict.insufficient} \u984C\u627E\u4E0D\u5230 2 \u9053\u300C\u540C\u89C0\u5FF5\u300D\u7684\u8B8A\u5316\u984C\uFF0C\u53E6\u5217\u51FA MVP-04 \u6A19\u8A18\u7684 16 \u984C\u3002\u8ACB\u8B80 \`05_\u8A18\u61B6\u4FEE\u5FA9/repair-gaps.json\`\uFF08\u6BCF\u984C\u6709\u5B8C\u6574\u984C\u5E79\u3001\u9078\u9805\u3001\u7B54\u6848\u3001\u89E3\u6790\u3001\u76EE\u524D\u914D\u5230\u7684\u8B8A\u5F0F\u3001\u540C\u7BC0\u9EDE\u540C\u89C0\u5FF5\u5019\u9078\uFF09\uFF0C\u9010\u984C\u5224\u65B7\uFF1A`,
  "   - \u73FE\u6709\u984C\u76EE\u5176\u5BE6\u662F\u540C\u4E00\u6559\u5B78\u6838\u5FC3 \u2192 \u63D0\u51FA\u89C0\u5FF5\u6A19\u7C64\u4FEE\u6B63\uFF08patch.items[ID].conceptTags \u6216 gameQuestions.edit\uFF09\u3002",
  "   - \u78BA\u5BE6\u4E0D\u8DB3 \u2192 \u65B0\u589E\u540C\u89C0\u5FF5\u8B8A\u5F0F\uFF08patch.gameQuestions.add\uFF09\uFF0C\u6BCF\u984C\u81F3\u5C11\u88DC\u5230 2 \u9053\u3002",
  "   - \u8ACB\u8AAA\u660E\u5224\u65B7\u7406\u7531\uFF1B\u4E0D\u8981\u53EA\u6539\u6A19\u7C64\u6E4A\u6578\u3002",
  "2. **\u7528\u8A9E**\uFF1A\u5168\u5B63\u89E3\u6790\u9808\u7CBE\u78BA\u5340\u5206\u300C\u5207\u7DDA\u659C\u7387\u300D\uFF08MP\u3001MC\u3001MR\uFF09\u8207\u300C\u539F\u9EDE\u81F3\u25CB\u25CB\u7DDA\u4E0A\u5404\u9EDE\u9023\u7DDA\u7684\u659C\u7387\u300D\uFF08AP\u3001AC\u3001AR\uFF09\u3002\u908A\u969B\u91CF\u8A08\u7B97\u4E00\u5F8B\u5BEB\u51FA\u5206\u6BCD\uFF1AMU\uFF1D\u0394TU\xF7\u0394Q\u3001MP\uFF1D\u0394TP\xF7\u0394L\u3001MC\uFF1D\u0394TC\xF7\u0394Q\uFF1D\u0394TVC\xF7\u0394Q\u3001MR\uFF1D\u0394TR\xF7\u0394Q\uFF08\u8B8A\u5316\u91CF\u70BA 1 \u4E5F\u8981\u5BEB\uFF09\u3002\u65B0\u88DC\u7684\u8B8A\u5316\u984C\u8ACB\u9075\u5B88\uFF1B\u6383\u63CF\u7D50\u679C\u898B 12_\u5831\u544A/slope-scan.md\u3001marginal-scan.after.md\u3002",
  "3. **\u66AB\u7DE9\u9805\u76EE\u4E0D\u8981\u81EA\u884C\u5B9A\u6848**\uFF1A\u300C\u6C34\u8207\u947D\u77F3\u50F9\u503C\u77DB\u76FE\u300D\u8207 CH03-QA-G002\uFF08\u7B49\u5F85\u6559\u6750\u5C0F\u7BC0\u78BA\u8A8D\uFF09\u3002",
  "",
  "## \u4EA4\u56DE\u65B9\u5F0F",
  "",
  "- \u4F9D `09_\u8CC7\u6599\u5951\u7D04/MERGE_PATCH_CONTRACT.md` \u7522\u751F\u4E00\u4EFD patch JSON\uFF08author=chatgpt\uFF09\uFF0C\u6A94\u540D\u6A19\u8A3B\u7248\u672C\u8207\u65E5\u671F\uFF0C\u4F8B\u5982 `ChatGPT_patch_repair-gaps_MVP-04.1_YYYYMMDD.json`\uFF0C\u53E6\u9644\u4E00\u4EFD\u8AAA\u660E md\u3002",
  "- \u4E0A\u50B3\u5230 Google Drive\u300CECONORIA_AI\u5354\u4F5C\uFF0F02_ChatGPT\u7D66Claude\u300D\u3002\u4E0D\u8981\u8986\u84CB\u820A\u6A94\u3002",
  "- \u4E0D\u8981\u63D0\u4F9B\u6838\u51C6\u6B04\u4F4D\uFF08publish\u3001gameStatus\u3001reviewedBy\u2026\uFF09\uFF1B\u6838\u51C6\u53EA\u7531\u6559\u5E2B\u5728\u5BE9\u6838\u4E2D\u5FC3\u9032\u884C\u3002",
  "",
  "## \u5305\u5167\u76EE\u9304",
  "",
  "| \u7DE8\u865F | \u5167\u5BB9 |",
  "|---|---|",
  "| 01 | \u5C08\u6848\u76EE\u9304\u8207\u91CD\u8981\u6A94\u6848\u7D22\u5F15 |",
  "| 02 | \u7248\u672C\u8CC7\u8A0A\u8207\u958B\u767C\u9032\u5EA6 |",
  "| 03_\u984C\u76EE | \u5168\u90E8\u7B2C\u4E00\u5B63\u5019\u9078\u984C\u5B8C\u6574\u5167\u5BB9\uFF08json\uFF0B\u53EF\u8B80\u7248 md\uFF09 |",
  "| 05_\u8A18\u61B6\u4FEE\u5FA9 | \u7F3A\u53E3\u5B8C\u6574\u8CC7\u6599\uFF08repair-gaps.json\uFF09\u8207\u56B4\u683C\u914D\u5C0D\u7D50\u679C\uFF08md\uFF09 |",
  "| 07_\u904A\u6232\u5C08\u7528\u984C\u5EAB | econoria-overlay.json\u3001game-only-questions.json |",
  "| 09_\u8CC7\u6599\u5951\u7D04 | JSON Schema\u3001DATA_CONTRACT\u3001merge-overlay-patch \u5951\u7D04 |",
  "| 10_\u7D20\u6750 | 30 \u5F35\u6B63\u5F0F\u7D93\u6FDF\u5B78 SVG\u3001svg-index\uFF08\u54EA\u4E9B\u984C\u76EE\u4F7F\u7528\uFF09\u3001ASSET_MAP |",
  "| 11_\u8AB2\u7A0B\u8207\u898F\u683C | \u8AB2\u7A0B\u5730\u5716\u3001\u7B2C\u4E00\u5B63\u8A2D\u8A08\u3001\u984C\u5EAB schema\u3001\u547D\u540D\u3001season\uFF0Flexicon\uFF0Frewards \u8A2D\u5B9A |",
  "| 12_\u5831\u544A | \u958B\u767C\u5831\u544A\u3001\u6E2C\u8A66\u7D50\u679C\u3001\u5F85\u6C7A\u4E8B\u9805\u3001\u7528\u8A9E\u6383\u63CF |",
  "| MANIFEST.json | \u7248\u672C\u3001\u7522\u751F\u6642\u9593\u3001\u6BCF\u500B\u6A94\u6848\u7684 SHA-256 |",
  "",
  "## \u4E0D\u5728\u672C\u5305",
  "",
  "- \u4E3B\u984C\u5EAB\u539F\u6A94\uFF08\u984C\u5EAB_\u7D93\u6FDF\u5B78\u4E0A.json\uFF0C\u552F\u8B80\uFF1B\u5019\u9078\u984C\u7684\u539F\u984C\u5167\u5BB9\u5DF2\u653E\u5728 03_\u984C\u76EE\uFF09",
  "- \u975E\u5019\u9078\u7684\u53D7\u4FDD\u8B77\u6BB5\u8003\u984C\u3001Firebase \u8A2D\u5B9A\u3001\u5E33\u865F\u8207\u91D1\u9470\u3001\u7A0B\u5F0F\u539F\u59CB\u78BC\u5099\u4EFD",
  ""
].join("\n"));
var files = walk(W);
var bad = [];
for (const f of files) {
  if (/firebase-config|service-account|adminsdk|\.env|\.pem$|\.key$|node_modules/i.test(f)) bad.push("\u4E0D\u5141\u8A31\u7684\u6A94\u6848\uFF1A" + f);
  if (/\.(json|md|txt|csv|js)$/.test(f)) {
    const t = readFileSync(f, "utf8");
    if (/"private_key"|BEGIN (RSA )?PRIVATE KEY|AIza[0-9A-Za-z_-]{20,}|"apiKey"\s*:/.test(t)) bad.push("\u7591\u4F3C\u6191\u8B49\uFF1A" + f);
  }
}
var candIds = new Set(cands.flatMap((c) => [c.id, c.source.derivedFrom].filter(Boolean)));
var protectedOthers = bank.items.filter((b) => !candIds.has(b.id) && ((b.used ?? []).length || sel.has(b.id)));
var allText = files.filter((f) => /\.(json|md)$/.test(f) && !/repair-gaps|svg-index/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
for (const b of protectedOthers) {
  const s = plain(b.stem).slice(0, 24);
  if (s.length > 12 && allText.includes(s)) bad.push(`\u7591\u4F3C\u5305\u542B\u975E\u5019\u9078\u7684\u53D7\u4FDD\u8B77\u984C\uFF1A${b.id}`);
}
if (bad.length) {
  console.error("\u5B89\u5168\u6AA2\u67E5\u5931\u6557\uFF1A\n" + bad.join("\n"));
  process.exit(1);
}
var manifest = {
  name: NAME,
  version: VERSION,
  appVersion: pkg.version,
  generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
  seasonId: season.id,
  candidateCount: cands.length,
  masterBank: { file: basename(BANK), sha256: bankSha, included: false },
  private: true,
  files: walk(W).map((f) => ({ path: relative(W, f).replace(/\\/g, "/"), bytes: statSync(f).size, sha256: createHash("sha256").update(readFileSync(f)).digest("hex") }))
};
put("MANIFEST.json", JSON.stringify(manifest, null, 1));
var zip = join(OUT, NAME + ".zip");
if (existsSync(zip)) {
  console.error("\u540C\u540D\u5354\u4F5C\u5305\u5DF2\u5B58\u5728\uFF08\u4E0D\u8986\u84CB\uFF09\uFF1A" + zip);
  process.exit(1);
}
execFileSync("python3", ["-I", "scripts/winzip.py", W, zip, NAME], { stdio: "ignore" });
console.log(JSON.stringify({ zip, files: manifest.files.length, candidates: cands.length, strictGaps: gaps.stat.strict.insufficient }));
