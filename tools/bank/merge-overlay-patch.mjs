#!/usr/bin/env node
// 自動由 scripts/bank/merge-overlay-patch.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/merge-overlay-patch.mjs
import { readFileSync, writeFileSync, existsSync, appendFileSync, copyFileSync } from "node:fs";
import { dirname, join, basename } from "node:path";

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

// scripts/bank/merge-overlay-patch.mjs
var argv = process.argv.slice(2);
var arg = (k) => {
  const i = argv.indexOf("--" + k);
  return i >= 0 ? argv[i + 1] : void 0;
};
var APPLY = argv.includes("--apply");
var BANK = arg("bank");
var OVERLAY = arg("overlay");
var PATCH = arg("patch");
var CSV = arg("teacher-csv");
var SEASON = arg("season") ?? "public/data/seasons/season-01.json";
var GAME_Q = arg("game-questions");
var REVIEW_DIR = arg("review");
var ASSETS = arg("assets") ?? "public";
if (!BANK || !OVERLAY || !PATCH && !CSV) {
  console.error("\u9700\u8981 --bank\u3001--overlay\uFF0C\u4EE5\u53CA --patch \u6216 --teacher-csv");
  process.exit(2);
}
var bank = JSON.parse(readFileSync(BANK, "utf8"));
var season = JSON.parse(readFileSync(SEASON, "utf8"));
var overlay = existsSync(OVERLAY) ? JSON.parse(readFileSync(OVERLAY, "utf8")) : { schemaVersion: 1, items: {} };
overlay.items ??= {};
var byId = new Map(bank.items.map((it) => [it.id, it]));
var plain = (s) => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
var CONTENT_FIELDS = ["explanation", "explanationOverride", "hint", "conceptTags", "section", "media", "answer", "recommendation", "reviewNotes", "notes"];
var TEACHER_FIELDS = ["publish", "gameStatus", "reviewedBy", "reviewedAt", "publishCategory", "allowExamUsed", "confirmNotUpcomingExam", "mediaConfirmed", "revision", "approvedHash"];
var APPROVAL_FIELDS = ["publish", "gameStatus", "reviewedBy", "reviewedAt", "publishCategory", "approvedHash"];
var SUBSTANTIVE = ["explanation", "explanationOverride", "hint", "conceptTags", "section", "media", "answer"];
var RECS = ["approve", "revise", "reject", "defer", "needs-figure", "needs-split"];
var CATS = ["practice", "public-past-exam", "school-exam-finished"];
var sections = new Set(season.nodes.flatMap((n) => [n.id, ...Array.isArray(season.sectionWhitelist?.[n.id]) ? season.sectionWhitelist[n.id] : []]));
var patch;
if (PATCH) patch = JSON.parse(readFileSync(PATCH, "utf8"));
else {
  const text = readFileSync(CSV, "utf8").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    if (row.some((c) => c.trim())) rows.push(row);
  }
  const head = rows.shift().map((x) => x.trim());
  const items = {};
  for (const cells of rows) {
    const r = Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? "").trim()]));
    if (!r.id) continue;
    const o = {};
    for (const [k, v] of Object.entries(r)) {
      if (k === "id" || k.startsWith("\u53C3\u8003_") || v === "") continue;
      if (k === "contentHash") {
        o.approvedHash = v;
        continue;
      }
      o[k] = v === "true" ? true : v === "false" ? false : /^\d+$/.test(v) && k === "revision" ? Number(v) : v;
    }
    if (Object.keys(o).some((k) => k !== "approvedHash")) items[r.id] = o;
  }
  patch = { patchVersion: 1, author: "teacher", createdAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10), description: "CSV\uFF1A" + basename(CSV), items };
}
if (patch.patchVersion !== 1 || !patch.items || typeof patch.items !== "object") {
  console.error("patch \u683C\u5F0F\u932F\u8AA4\uFF1A\u9700\u8981 patchVersion=1 \u8207 items");
  process.exit(2);
}
var author = patch.author === "teacher" ? "teacher" : "chatgpt";
var log = { accepted: [], rejected: [], stripped: [], changed: [] };
var next = structuredClone(overlay);
var gq = GAME_Q && existsSync(GAME_Q) ? JSON.parse(readFileSync(GAME_Q, "utf8")) : null;
var gqNext = gq ? structuredClone(gq) : null;
var GAME_FIELDS = ["publish", "gameStatus", "publishCategory", "reviewedBy", "reviewedAt", "recommendation", "notes", "approvedHash", "allowExamUsed", "confirmNotUpcomingExam"];
var currentHash = /* @__PURE__ */ new Map();
if (REVIEW_DIR && existsSync(REVIEW_DIR)) {
  const { readdirSync } = await import("node:fs");
  for (const f of readdirSync(REVIEW_DIR).filter((x) => x.endsWith(".json"))) for (const q of JSON.parse(readFileSync(join(REVIEW_DIR, f), "utf8")).questions ?? []) currentHash.set(q.id, q.contentHash);
}
var checkApproval = (id, fields) => {
  if (fields.publish !== "student") return null;
  if (!fields.approvedHash) return "\u6838\u51C6\u516C\u958B\u9700\u9644 contentHash\uFF08approvedHash\uFF09\uFF0C\u4EE5\u7D81\u5B9A\u984C\u76EE\u7248\u672C";
  if (currentHash.size && currentHash.get(id) !== fields.approvedHash) return `\u6838\u51C6\u7684\u984C\u76EE\u7248\u672C\uFF08${fields.approvedHash}\uFF09\u8207\u76EE\u524D\u5167\u5BB9\uFF08${currentHash.get(id) ?? "\u4E0D\u5728\u5BE9\u95B1\u984C\u6C60"}\uFF09\u4E0D\u540C\uFF0C\u8ACB\u91CD\u65B0\u5BE9\u6838`;
  return null;
};
var resetApproval = (obj, id, why) => {
  if (obj.publish === "student" || obj.approvedHash || obj.gameStatus === "published") {
    for (const k of APPROVAL_FIELDS) delete obj[k];
    obj.publish = "hold";
    obj.gameStatus = "draft";
    log.changed.push([id, "\u6838\u51C6\u72C0\u614B", `\uFF08${why}\uFF0C\u5DF2\u9000\u56DE\u5F85\u5BE9\u6838\uFF09`]);
  }
};
for (const [id, fields] of Object.entries(patch.items ?? {})) {
  const it = byId.get(id);
  const g = gqNext?.items.find((x) => x.question?.id === id);
  if (!it && g) {
    const ae2 = author === "teacher" ? checkApproval(id, fields) : null;
    if (ae2) {
      log.rejected.push([id, ae2]);
      continue;
    }
    for (const [k, v] of Object.entries(fields)) {
      if (!GAME_FIELDS.includes(k)) {
        log.rejected.push([id, `\u904A\u6232\u65B0\u589E\u984C\u4E0D\u63A5\u53D7\u6B04\u4F4D ${k}\uFF08\u984C\u76EE\u5167\u5BB9\u8ACB\u76F4\u63A5\u4FEE\u6539 game-only-questions.json\uFF09`]);
        continue;
      }
      if (k !== "recommendation" && k !== "notes" && author !== "teacher") {
        log.stripped.push([id, k]);
        continue;
      }
      if (k === "publishCategory" && !CATS.includes(v)) {
        log.rejected.push([id, "publishCategory \u4E0D\u6B63\u78BA"]);
        continue;
      }
      if (k === "reviewedAt" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        log.rejected.push([id, "reviewedAt \u9700\u70BA YYYY-MM-DD"]);
        continue;
      }
      if (JSON.stringify(g[k]) !== JSON.stringify(v)) log.changed.push([id, k, "\uFF08\u904A\u6232\u65B0\u589E\u984C\uFF09"]);
      g[k] = v;
    }
    log.accepted.push(id);
    continue;
  }
  if (!it) {
    log.rejected.push([id, "\u4E3B\u984C\u5EAB\u8207\u904A\u6232\u65B0\u589E\u984C\u90FD\u6C92\u6709\u9019\u500B ID"]);
    continue;
  }
  if (!fields || typeof fields !== "object") {
    log.rejected.push([id, "\u5167\u5BB9\u4E0D\u662F\u7269\u4EF6"]);
    continue;
  }
  const cur = { ...next.items[id] ?? { publish: "hold", gameStatus: "draft" } };
  const ae = author === "teacher" ? checkApproval(id, fields) : null;
  if (ae) {
    log.rejected.push([id, ae]);
    continue;
  }
  let ok = true;
  let substantive = false;
  let applied = 0;
  for (const [k, v] of Object.entries(fields)) {
    if (TEACHER_FIELDS.includes(k) && author !== "teacher") {
      log.stripped.push([id, k]);
      continue;
    }
    if (!CONTENT_FIELDS.includes(k) && !TEACHER_FIELDS.includes(k)) {
      log.rejected.push([id, `\u4E0D\u5141\u8A31\u7684\u6B04\u4F4D ${k}`]);
      ok = false;
      continue;
    }
    let err = null;
    if (k === "section" && !sections.has(v)) err = `section ${v} \u4E0D\u5728\u7B2C\u4E00\u5B63\u767D\u540D\u55AE`;
    if (k === "section" && /^CH07-01-0[3-9]/.test(v)) err = "CH07-01-03 \u4EE5\u5F8C\u4E0D\u5728\u7B2C\u4E00\u5B63\u7BC4\u570D";
    if (k === "explanation" && plain(it.ex)) err = "\u539F\u984C\u5DF2\u6709\u89E3\u6790\uFF1B\u8981\u5728\u904A\u6232\u4E2D\u6539\u7528\u65B0\u89E3\u6790\uFF0C\u8ACB\u7528 explanationOverride\uFF08\u9700\u6559\u5E2B\u6838\u51C6\u8A72\u984C\uFF09";
    if (k === "explanation" && !plain(v)) err = "\u89E3\u6790\u4E0D\u53EF\u70BA\u7A7A";
    if (k === "explanationOverride" && !plain(it.ex)) err = "\u539F\u984C\u7121\u89E3\u6790\uFF0C\u8ACB\u6539\u7528 explanation \u6B04\u4F4D";
    if (k === "explanationOverride" && !plain(v)) err = "\u89E3\u6790\u4E0D\u53EF\u70BA\u7A7A";
    if (k === "conceptTags" && !(Array.isArray(v) && v.every((t) => typeof t === "string" && t.trim()))) err = "conceptTags \u5FC5\u9808\u70BA\u5B57\u4E32\u9663\u5217";
    if (k === "media") {
      if (!Array.isArray(v) || !v.every((m) => m?.kind === "svg" && typeof m.src === "string" && plain(m.alt))) err = 'media \u9700\u70BA [{kind:"svg",src,alt}]';
      else for (const m of v) if (!existsSync(join(ASSETS, m.src)) && !existsSync(join(ASSETS, m.src.replace(/^assets\//, "")))) err = `\u5716\u5F62\u4E0D\u5B58\u5728\uFF1A${m.src}`;
    }
    if (k === "answer" && !(v?.kind === "numeric" && Number.isFinite(v.value) && v.tolerance >= 0) && !(v?.kind === "option" && typeof v.optionId === "string")) err = "answer \u683C\u5F0F\u932F\u8AA4";
    if (k === "recommendation" && !RECS.includes(v)) err = `recommendation \u5FC5\u9808\u662F ${RECS.join("/")}`;
    if (k === "publish" && !["hold", "student"].includes(v)) err = "publish \u5FC5\u9808\u662F hold \u6216 student";
    if (k === "gameStatus" && !["draft", "reviewed", "published", "retired"].includes(v)) err = "gameStatus \u4E0D\u6B63\u78BA";
    if (k === "publishCategory" && !CATS.includes(v)) err = `publishCategory \u5FC5\u9808\u662F ${CATS.join("/")}`;
    if (k === "reviewedAt" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) err = "reviewedAt \u9700\u70BA YYYY-MM-DD";
    if (["allowExamUsed", "confirmNotUpcomingExam", "mediaConfirmed"].includes(k) && typeof v !== "boolean") err = `${k} \u5FC5\u9808\u662F true/false`;
    if (err) {
      log.rejected.push([id, `${k}\uFF1A${err}`]);
      ok = false;
      continue;
    }
    if (JSON.stringify(cur[k]) !== JSON.stringify(v)) {
      log.changed.push([id, k, cur[k] === void 0 ? "\uFF08\u65B0\u589E\uFF09" : "\uFF08\u8986\u5BEB\uFF09"]);
      if (SUBSTANTIVE.includes(k)) substantive = true;
    }
    cur[k] = v;
    applied++;
  }
  if (substantive && fields.publish !== "student") {
    resetApproval(cur, id, "\u5167\u5BB9\u5DF2\u4FEE\u6539");
    cur.revision = (cur.revision ?? 1) + 1;
  }
  if (author !== "teacher" && fields.media) cur.mediaConfirmed = false;
  if (applied) {
    next.items[id] = cur;
    log.accepted.push(id);
  }
  void ok;
}
var GQ_EDIT_FIELDS = ["stem", "options", "answer", "explanation", "hint", "conceptTags", "media", "section", "difficulty", "type", "table", "textFormat"];
var gqp = patch.gameQuestions;
if (gqp && !gqNext) log.rejected.push(["gameQuestions", "\u9700\u8981 --game-questions \u624D\u80FD\u65B0\u589E\u6216\u4FEE\u6539\u904A\u6232\u5C08\u7528\u984C\u76EE"]);
else if (gqp) {
  for (const add of gqp.add ?? []) {
    const q = add?.question;
    const id = q?.id ?? "?";
    if (!q?.id) {
      log.rejected.push([id, "\u65B0\u589E\u984C\u7F3A\u5C11 question.id"]);
      continue;
    }
    if (byId.has(q.id) || gqNext.items.some((x) => x.question?.id === q.id)) {
      log.rejected.push([id, "ID \u5DF2\u5B58\u5728\uFF08\u4E3B\u984C\u5EAB\u6216\u904A\u6232\u5C08\u7528\u984C\uFF09"]);
      continue;
    }
    if (add.derivedFrom && !byId.has(add.derivedFrom)) {
      log.rejected.push([id, `derivedFrom ${add.derivedFrom} \u4E0D\u5728\u4E3B\u984C\u5EAB`]);
      continue;
    }
    const full = { revision: 1, status: "draft", mode: "official", ...q };
    const errs = validateQuestion(full);
    if (errs.length) {
      log.rejected.push([id, "\u984C\u76EE\u9A57\u8B49\u5931\u6557\uFF1A" + errs.join("\uFF1B")]);
      continue;
    }
    if (!nodeForSection(season, full.section)) {
      log.rejected.push([id, `section ${full.section} \u4E0D\u5728\u7B2C\u4E00\u5B63\u767D\u540D\u55AE`]);
      continue;
    }
    for (const m of full.media ?? []) if (!existsSync(join(ASSETS, m.src)) && !existsSync(join(ASSETS, m.src.replace(/^assets\//, "")))) {
      log.rejected.push([id, `\u5716\u5F62\u4E0D\u5B58\u5728\uFF1A${m.src}`]);
    }
    if (log.rejected.some(([x]) => x === id)) continue;
    gqNext.items.push({ question: full, derivedFrom: add.derivedFrom ?? null, publish: "hold", gameStatus: "draft", recommendation: RECS.includes(add.recommendation) ? add.recommendation : "approve", notes: add.notes ?? "" });
    log.accepted.push(id);
    log.changed.push([id, "\u65B0\u589E\u904A\u6232\u5C08\u7528\u984C", add.derivedFrom ? `\uFF08\u884D\u751F\u81EA ${add.derivedFrom}\uFF09` : "\uFF08\u65B0\u7DE8\uFF09"]);
  }
  for (const [id, fields] of Object.entries(gqp.edit ?? {})) {
    const g = gqNext.items.find((x) => x.question?.id === id);
    if (!g) {
      log.rejected.push([id, "\u904A\u6232\u5C08\u7528\u984C\u6C92\u6709\u9019\u500B ID\uFF08\u4E3B\u984C\u5EAB\u984C\u76EE\u7684\u984C\u5E79\uFF0F\u9078\u9805\u4FEE\u6539\u8ACB\u7528 gameQuestions.add \u5EFA\u7ACB\u884D\u751F\u8B8A\u5F0F\uFF09"]);
      continue;
    }
    const bad = Object.keys(fields).filter((k) => !GQ_EDIT_FIELDS.includes(k));
    if (bad.length) {
      log.rejected.push([id, `\u4E0D\u53EF\u4FEE\u6539\u7684\u6B04\u4F4D\uFF1A${bad.join("\u3001")}`]);
      continue;
    }
    const before = contentHash(g.question);
    const q = { ...g.question, ...fields };
    const errs = validateQuestion(q);
    if (errs.length) {
      log.rejected.push([id, "\u4FEE\u6539\u5F8C\u9A57\u8B49\u5931\u6557\uFF1A" + errs.join("\uFF1B")]);
      continue;
    }
    if (!nodeForSection(season, q.section)) {
      log.rejected.push([id, `section ${q.section} \u4E0D\u5728\u7B2C\u4E00\u5B63\u767D\u540D\u55AE`]);
      continue;
    }
    if (contentHash(q) === before && JSON.stringify(q.conceptTags) === JSON.stringify(g.question.conceptTags)) continue;
    for (const k of Object.keys(fields)) if (JSON.stringify(g.question[k]) !== JSON.stringify(fields[k])) log.changed.push([id, k, "\uFF08\u904A\u6232\u5C08\u7528\u984C\u5167\u5BB9\uFF09"]);
    q.revision = (g.question.revision ?? 1) + 1;
    g.question = q;
    resetApproval(g, id, "\u5167\u5BB9\u5DF2\u4FEE\u6539");
    log.accepted.push(id);
  }
}
var L = [`# overlay \u5408\u4F75${APPLY ? "" : "\u9810\u89BD\uFF08\u672A\u5BEB\u5165\uFF09"}`, "", `- \u4F86\u6E90\uFF1A${PATCH ?? CSV}\uFF08author=${author}\uFF0C${patch.createdAt ?? ""}\uFF09`, `- \u984C\u6578\uFF1A${Object.keys(patch.items ?? {}).length}${patch.gameQuestions ? `\uFF0B\u904A\u6232\u5C08\u7528\u984C \u65B0\u589E ${(patch.gameQuestions.add ?? []).length}\uFF0F\u4FEE\u6539 ${Object.keys(patch.gameQuestions.edit ?? {}).length}` : ""}\uFF1B\u63A5\u53D7 ${new Set(log.accepted).size}\uFF1B\u6B04\u4F4D\u8B8A\u66F4 ${log.changed.length}\uFF1B\u62D2\u7D55 ${log.rejected.length}\uFF1B\u5254\u9664\uFF08\u975E\u6559\u5E2B\u4E0D\u53EF\u8A2D\u5B9A\uFF09${log.stripped.length}`, ""];
if (log.rejected.length) L.push("## \u62D2\u7D55", "", ...log.rejected.map(([id, r]) => `- ${id}\uFF1A${r}`), "");
if (log.stripped.length) L.push("## \u5254\u9664\u7684\u6838\u51C6\u6B04\u4F4D\uFF08\u9700\u7531\u6559\u5E2B\u8A2D\u5B9A\uFF09", "", ...log.stripped.map(([id, k]) => `- ${id}\uFF1A${k}`), "");
if (log.changed.length) L.push("## \u8B8A\u66F4", "", ...log.changed.map(([id, k, how]) => `- ${id}.${k} ${how}`), "");
var report = L.join("\n") + "\n";
console.log(report);
if (APPLY && log.rejected.length && !argv.includes("--allow-partial")) {
  console.log("\u6709\u88AB\u62D2\u7D55\u7684\u9805\u76EE\uFF0C\u672A\u5BEB\u5165\u3002\u8ACB\u4FEE\u6B63 patch\uFF0C\u6216\u52A0 --allow-partial \u53EA\u5BEB\u5165\u901A\u904E\u7684\u6B04\u4F4D\u3002");
  process.exit(1);
} else if (APPLY) {
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
  if (existsSync(OVERLAY)) copyFileSync(OVERLAY, OVERLAY.replace(/\.json$/, `.backup-${stamp}.json`));
  writeFileSync(OVERLAY, JSON.stringify(next, null, 1) + "\n");
  if (gqNext && JSON.stringify(gqNext) !== JSON.stringify(gq)) {
    copyFileSync(GAME_Q, GAME_Q.replace(/\.json$/, `.backup-${stamp}.json`));
    writeFileSync(GAME_Q, JSON.stringify(gqNext, null, 1) + "\n");
  }
  appendFileSync(join(dirname(OVERLAY), "overlay-changelog.md"), `
## ${(/* @__PURE__ */ new Date()).toISOString()}

` + report);
  console.log(`\u5DF2\u5BEB\u5165 ${OVERLAY}\uFF08\u820A\u6A94\u5DF2\u5099\u4EFD\uFF09\u3002\u4E0B\u4E00\u6B65\uFF1A\u57F7\u884C convert-bank.mjs \u91CD\u65B0\u7522\u751F\u904A\u6232\u984C\u76EE\u3002`);
} else {
  console.log("\u9810\u89BD\u6A21\u5F0F\uFF1A\u78BA\u8A8D\u7121\u8AA4\u5F8C\u52A0\u4E0A --apply \u5BEB\u5165\u3002");
}
process.exit(0);
