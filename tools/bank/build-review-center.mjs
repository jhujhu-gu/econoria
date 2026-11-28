#!/usr/bin/env node
// 自動由 scripts/bank/build-review-center.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/build-review-center.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
var argv = process.argv.slice(2);
var arg = (k, d) => {
  const i = argv.indexOf("--" + k);
  return i >= 0 ? argv[i + 1] : d;
};
var BANK = arg("bank");
var OVERLAY = arg("overlay");
var GQ = arg("game-questions");
var REVIEW = arg("review", "private/review/questions");
var OUT = arg("out", "private/review-center");
var TEMPLATE = arg("template", "tools/review-center");
var ASSETS = arg("assets", "public");
if (!BANK || !OVERLAY || !GQ) {
  console.error("\u9700\u8981 --bank\u3001--overlay\u3001--game-questions");
  process.exit(2);
}
var bankRaw = readFileSync(BANK);
var bank = JSON.parse(bankRaw.toString("utf8"));
var byId = new Map(bank.items.map((it) => [it.id, it]));
var sel = new Set(bank.meta?.current?.sel ?? []);
var ov = JSON.parse(readFileSync(OVERLAY, "utf8")).items ?? {};
var gq = JSON.parse(readFileSync(GQ, "utf8")).items ?? [];
var season = JSON.parse(readFileSync("public/data/seasons/season-01.json", "utf8"));
var lex = JSON.parse(readFileSync("public/data/lexicon.json", "utf8"));
var questions = readdirSync(REVIEW).filter((f) => f.endsWith(".json")).sort().flatMap((f) => JSON.parse(readFileSync(join(REVIEW, f), "utf8")).questions);
var nodeOf = (sec) => season.nodes.find((n) => n.id === sec || Array.isArray(season.sectionWhitelist?.[n.id]) && season.sectionWhitelist[n.id].includes(sec))?.id ?? sec;
var letters = "ABCDEFGH";
var items = questions.map((q) => {
  const isGame = q.origin?.source === "game-only";
  const g = isGame ? gq.find((x) => x.question?.id === q.id) : null;
  const o = isGame ? g : ov[q.id] ?? {};
  const origId = isGame ? g?.derivedFrom : q.id;
  const b = origId ? byId.get(origId) : null;
  const node = nodeOf(q.section);
  return {
    id: q.id,
    chapter: q.chapter,
    node,
    trial: lex.trials?.[node]?.zh ?? node,
    region: lex.regions?.[q.chapter]?.zh ?? q.chapter,
    type: q.type,
    difficulty: q.difficulty,
    revision: q.revision,
    contentHash: q.contentHash,
    source: isGame ? origId ? `\u904A\u6232\u5C08\u7528\u8B8A\u5F0F\uFF08\u884D\u751F\u81EA\u4E3B\u984C\u5EAB ${origId}\uFF09` : "\u904A\u6232\u5C08\u7528\u65B0\u589E\u984C" : `\u4E3B\u984C\u5EAB ${q.id}${b?.src ? `\uFF5C${b.src}` : ""}`,
    isGameOnly: isGame,
    derivedFrom: isGame ? origId ?? null : null,
    protection: { usedInExam: (b?.used ?? []).length > 0, used: b?.used ?? [], inUpcomingSelection: !!b && sel.has(b.id) },
    conceptTags: q.conceptTags ?? [],
    textFormat: q.textFormat ?? "plain",
    game: { stem: q.stem, options: q.options ?? null, answer: q.answer, explanation: q.explanation, hint: q.hint ?? "", media: q.media ?? [], table: q.table ?? null },
    explanationSource: isGame ? "game-only" : q.explanationSource ?? "bank",
    original: b ? { id: b.id, stem: b.stem, options: (b.opts ?? []).map((t, i) => `(${letters[i]}) ${t}`), answer: b.ans, explanation: b.ex ?? "", section: b.sec, type: b.type } : null,
    originalHasExplanation: !!(b?.ex && String(b.ex).replace(/<[^>]*>/g, "").trim()),
    overlay: {
      publish: o?.publish ?? "hold",
      gameStatus: o?.gameStatus ?? "draft",
      publishCategory: o?.publishCategory ?? "",
      reviewedBy: o?.reviewedBy ?? "",
      reviewedAt: o?.reviewedAt ?? "",
      approvedHash: o?.approvedHash ?? "",
      approvedCurrent: o?.publish === "student" && o?.approvedHash === q.contentHash
    },
    chatgptNotes: o?.reviewNotes ?? o?.notes ?? ""
  };
});
var media = [...new Set(items.flatMap((it) => it.game.media.map((m) => m.src)))];
var datasetId = createHash("sha256").update(items.map((i) => i.id + i.contentHash).join("|")).digest("hex").slice(0, 12);
var data = {
  tool: "ECONORIA \u79C1\u4EBA\u6559\u5E2B\u984C\u5EAB\u5BE9\u6838\u4E2D\u5FC3",
  schema: 1,
  generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
  datasetId,
  bankFile: BANK.split(/[\\/]/).pop(),
  bankSha256: createHash("sha256").update(bankRaw).digest("hex"),
  seasonId: season.id,
  chapters: season.regions.map((r) => ({ id: r.chapter, name: lex.regions?.[r.chapter]?.zh ?? r.chapter })),
  nodes: season.nodes.map((n) => ({ id: n.id, chapter: n.chapter, name: lex.trials?.[n.id]?.zh ?? n.id })),
  publishCategories: [["practice", "\u4E00\u822C\u7DF4\u7FD2"], ["public-past-exam", "\u516C\u958B\u6B77\u5C46\u8A66\u984C"], ["school-exam-finished", "\u5DF2\u8003\u5B8C\u7684\u6821\u5167\u8A66\u984C"]],
  items
};
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "data"), { recursive: true });
for (const f of ["index.html", "app.js", "style.css", "START-review-center.bat", "\u4F7F\u7528\u8AAA\u660E.txt"]) copyFileSync(join(TEMPLATE, f), join(OUT, f));
writeFileSync(join(OUT, "data/review-data.js"), "/* \u79C1\u4EBA\u8CC7\u6599\uFF1A\u542B\u672A\u6838\u51C6\u984C\u76EE\uFF0C\u8ACB\u52FF\u4E0A\u50B3\u6216\u516C\u958B */\nwindow.ECONORIA_REVIEW_DATA = " + JSON.stringify(data) + ";\n");
var copied = 0;
for (const src of media) {
  const from = join(ASSETS, src);
  if (!existsSync(from)) {
    console.warn("\u627E\u4E0D\u5230\u5716\u5F62\uFF1A" + src);
    continue;
  }
  mkdirSync(dirname(join(OUT, src)), { recursive: true });
  copyFileSync(from, join(OUT, src));
  copied++;
}
console.log(`\u5BE9\u6838\u4E2D\u5FC3\uFF1A${items.length} \u984C\u3001\u5716\u5F62 ${copied} \u5F35\u3001\u8CC7\u6599\u96C6 ${datasetId} \u2192 ${OUT}`);
