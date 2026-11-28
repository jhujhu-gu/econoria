#!/usr/bin/env node
/**
 * 把 ChatGPT 的補充資料或教師核准結果，依題目 ID 合併回遊戲專用對照檔（overlay）。
 * 主題庫永遠唯讀，本工具不會寫入主題庫。
 *
 * 用法（預設只預覽，加 --apply 才寫入；寫入前自動備份 overlay）：
 *   node scripts/bank/merge-overlay-patch.mjs --bank <題庫_經濟學上.json> --overlay <econoria-overlay.json> --patch <patch.json> [--apply]
 *   node scripts/bank/merge-overlay-patch.mjs --bank ... --overlay ... --teacher-csv <approvals.csv> [--apply]
 *   有任何拒絕項目時不寫入；加 --allow-partial 才只寫入通過的欄位。
 *
 * patch.json 格式見 schemas/overlay-patch.schema.json。
 * - author=chatgpt：只接受內容欄位（解析、提示、觀念標籤、小節、圖形建議、答案容許誤差、審題建議）。
 *   公開核准相關欄位一律剔除並列出。
 * - author=teacher（或 --teacher-csv）：可設定公開核准欄位，但仍需逐題列出，不支援批次解除。
 */
import { readFileSync, writeFileSync, existsSync, appendFileSync, copyFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { validateQuestion, nodeForSection } from '../../src/data/validate.ts';
import { contentHash } from '../../src/data/contentHash.ts';

const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };
const APPLY = argv.includes('--apply');
const BANK = arg('bank'), OVERLAY = arg('overlay'), PATCH = arg('patch'), CSV = arg('teacher-csv');
const SEASON = arg('season') ?? 'public/data/seasons/season-01.json';
const GAME_Q = arg('game-questions');
const REVIEW_DIR = arg('review'); // 轉換後的審閱題（核對 contentHash，用於核准與題目版本綁定） // 遊戲專用新增題：教師核准欄位寫入此檔（題目內容不經本工具修改）
// 素材根目錄：專案 public/（含 assets/）或私人專案的 04_正式遊戲素材（不含 assets/ 前綴）皆可
const ASSETS = arg('assets') ?? 'public';
if (!BANK || !OVERLAY || (!PATCH && !CSV)) {
  console.error('需要 --bank、--overlay，以及 --patch 或 --teacher-csv'); process.exit(2);
}
const bank = JSON.parse(readFileSync(BANK, 'utf8'));
const season = JSON.parse(readFileSync(SEASON, 'utf8'));
const overlay = existsSync(OVERLAY) ? JSON.parse(readFileSync(OVERLAY, 'utf8')) : { schemaVersion: 1, items: {} };
overlay.items ??= {};
const byId = new Map(bank.items.map((it) => [it.id, it]));
const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

const CONTENT_FIELDS = ['explanation', 'explanationOverride', 'hint', 'conceptTags', 'section', 'media', 'answer', 'recommendation', 'reviewNotes', 'notes'];
const TEACHER_FIELDS = ['publish', 'gameStatus', 'reviewedBy', 'reviewedAt', 'publishCategory', 'allowExamUsed', 'confirmNotUpcomingExam', 'mediaConfirmed', 'revision', 'approvedHash'];
const APPROVAL_FIELDS = ['publish', 'gameStatus', 'reviewedBy', 'reviewedAt', 'publishCategory', 'approvedHash'];
const SUBSTANTIVE = ['explanation', 'explanationOverride', 'hint', 'conceptTags', 'section', 'media', 'answer'];
const RECS = ['approve', 'revise', 'reject', 'defer', 'needs-figure', 'needs-split'];
const CATS = ['practice', 'public-past-exam', 'school-exam-finished'];
const sections = new Set(season.nodes.flatMap((n) => [n.id, ...(Array.isArray(season.sectionWhitelist?.[n.id]) ? season.sectionWhitelist[n.id] : [])]));

// ---- 讀入 patch ----
let patch;
if (PATCH) patch = JSON.parse(readFileSync(PATCH, 'utf8'));
else {
  // RFC 4180 CSV（支援引號、逗號與換行）；「參考_」開頭的欄位只供對照，不匯入
  const text = readFileSync(CSV, 'utf8').replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((c) => c.trim())) rows.push(row); row = []; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); if (row.some((c) => c.trim())) rows.push(row); }
  const head = rows.shift().map((x) => x.trim());
  const items = {};
  for (const cells of rows) {
    const r = Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? '').trim()]));
    if (!r.id) continue;
    const o = {};
    for (const [k, v] of Object.entries(r)) {
      if (k === 'id' || k.startsWith('參考_') || v === '') continue;
      if (k === 'contentHash') { o.approvedHash = v; continue; }
      o[k] = v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) && k === 'revision' ? Number(v) : v;
    }
    // 只有預填的 contentHash（教師沒填核准欄位）＝不變更
    if (Object.keys(o).some((k) => k !== 'approvedHash')) items[r.id] = o;
  }
  patch = { patchVersion: 1, author: 'teacher', createdAt: new Date().toISOString().slice(0, 10), description: 'CSV：' + basename(CSV), items };
}
if (patch.patchVersion !== 1 || !patch.items || typeof patch.items !== 'object') { console.error('patch 格式錯誤：需要 patchVersion=1 與 items'); process.exit(2); }
const author = patch.author === 'teacher' ? 'teacher' : 'chatgpt';

const log = { accepted: [], rejected: [], stripped: [], changed: [] };
const next = structuredClone(overlay);
const gq = GAME_Q && existsSync(GAME_Q) ? JSON.parse(readFileSync(GAME_Q, 'utf8')) : null;
const gqNext = gq ? structuredClone(gq) : null;
const GAME_FIELDS = ['publish', 'gameStatus', 'publishCategory', 'reviewedBy', 'reviewedAt', 'recommendation', 'notes', 'approvedHash', 'allowExamUsed', 'confirmNotUpcomingExam'];
// 目前轉換後的題目指紋（--review）：核准時必須與此相同
const currentHash = new Map();
if (REVIEW_DIR && existsSync(REVIEW_DIR)) {
  const { readdirSync } = await import('node:fs');
  for (const f of readdirSync(REVIEW_DIR).filter((x) => x.endsWith('.json'))) for (const q of JSON.parse(readFileSync(join(REVIEW_DIR, f), 'utf8')).questions ?? []) currentHash.set(q.id, q.contentHash);
}
const checkApproval = (id, fields) => {
  if (fields.publish !== 'student') return null;
  if (!fields.approvedHash) return '核准公開需附 contentHash（approvedHash），以綁定題目版本';
  if (currentHash.size && currentHash.get(id) !== fields.approvedHash) return `核准的題目版本（${fields.approvedHash}）與目前內容（${currentHash.get(id) ?? '不在審閱題池'}）不同，請重新審核`;
  return null;
};
const resetApproval = (obj, id, why) => {
  if (obj.publish === 'student' || obj.approvedHash || obj.gameStatus === 'published') {
    for (const k of APPROVAL_FIELDS) delete obj[k];
    obj.publish = 'hold'; obj.gameStatus = 'draft';
    log.changed.push([id, '核准狀態', `（${why}，已退回待審核）`]);
  }
};
for (const [id, fields] of Object.entries(patch.items ?? {})) {
  const it = byId.get(id);
  const g = gqNext?.items.find((x) => x.question?.id === id);
  if (!it && g) {
    // 遊戲專用新增題：只接受核准欄位（教師）與審題建議（題目內容請用 patch.gameQuestions.edit）
    const ae = author === 'teacher' ? checkApproval(id, fields) : null;
    if (ae) { log.rejected.push([id, ae]); continue; }
    for (const [k, v] of Object.entries(fields)) {
      if (!GAME_FIELDS.includes(k)) { log.rejected.push([id, `遊戲新增題不接受欄位 ${k}（題目內容請直接修改 game-only-questions.json）`]); continue; }
      if (k !== 'recommendation' && k !== 'notes' && author !== 'teacher') { log.stripped.push([id, k]); continue; }
      if (k === 'publishCategory' && !CATS.includes(v)) { log.rejected.push([id, 'publishCategory 不正確']); continue; }
      if (k === 'reviewedAt' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) { log.rejected.push([id, 'reviewedAt 需為 YYYY-MM-DD']); continue; }
      if (JSON.stringify(g[k]) !== JSON.stringify(v)) log.changed.push([id, k, '（遊戲新增題）']);
      g[k] = v;
    }
    log.accepted.push(id);
    continue;
  }
  if (!it) { log.rejected.push([id, '主題庫與遊戲新增題都沒有這個 ID']); continue; }
  if (!fields || typeof fields !== 'object') { log.rejected.push([id, '內容不是物件']); continue; }
  const cur = { ...(next.items[id] ?? { publish: 'hold', gameStatus: 'draft' }) };
  const ae = author === 'teacher' ? checkApproval(id, fields) : null;
  if (ae) { log.rejected.push([id, ae]); continue; }
  let ok = true;
  let substantive = false;
  let applied = 0;
  for (const [k, v] of Object.entries(fields)) {
    if (TEACHER_FIELDS.includes(k) && author !== 'teacher') { log.stripped.push([id, k]); continue; }
    if (!CONTENT_FIELDS.includes(k) && !TEACHER_FIELDS.includes(k)) { log.rejected.push([id, `不允許的欄位 ${k}`]); ok = false; continue; }
    // 欄位檢查
    let err = null;
    if (k === 'section' && !sections.has(v)) err = `section ${v} 不在第一季白名單`;
    if (k === 'section' && /^CH07-01-0[3-9]/.test(v)) err = 'CH07-01-03 以後不在第一季範圍';
    if (k === 'explanation' && plain(it.ex)) err = '原題已有解析；要在遊戲中改用新解析，請用 explanationOverride（需教師核准該題）';
    if (k === 'explanation' && !plain(v)) err = '解析不可為空';
    if (k === 'explanationOverride' && !plain(it.ex)) err = '原題無解析，請改用 explanation 欄位';
    if (k === 'explanationOverride' && !plain(v)) err = '解析不可為空';
    if (k === 'conceptTags' && !(Array.isArray(v) && v.every((t) => typeof t === 'string' && t.trim()))) err = 'conceptTags 必須為字串陣列';
    if (k === 'media') {
      if (!Array.isArray(v) || !v.every((m) => m?.kind === 'svg' && typeof m.src === 'string' && plain(m.alt))) err = 'media 需為 [{kind:"svg",src,alt}]';
      else for (const m of v) if (!existsSync(join(ASSETS, m.src)) && !existsSync(join(ASSETS, m.src.replace(/^assets\//, '')))) err = `圖形不存在：${m.src}`;
    }
    if (k === 'answer' && !(v?.kind === 'numeric' && Number.isFinite(v.value) && v.tolerance >= 0) && !(v?.kind === 'option' && typeof v.optionId === 'string')) err = 'answer 格式錯誤';
    if (k === 'recommendation' && !RECS.includes(v)) err = `recommendation 必須是 ${RECS.join('/')}`;
    if (k === 'publish' && !['hold', 'student'].includes(v)) err = 'publish 必須是 hold 或 student';
    if (k === 'gameStatus' && !['draft', 'reviewed', 'published', 'retired'].includes(v)) err = 'gameStatus 不正確';
    if (k === 'publishCategory' && !CATS.includes(v)) err = `publishCategory 必須是 ${CATS.join('/')}`;
    if (k === 'reviewedAt' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) err = 'reviewedAt 需為 YYYY-MM-DD';
    if (['allowExamUsed', 'confirmNotUpcomingExam', 'mediaConfirmed'].includes(k) && typeof v !== 'boolean') err = `${k} 必須是 true/false`;
    if (err) { log.rejected.push([id, `${k}：${err}`]); ok = false; continue; }
    if (JSON.stringify(cur[k]) !== JSON.stringify(v)) { log.changed.push([id, k, cur[k] === undefined ? '（新增）' : '（覆寫）']); if (SUBSTANTIVE.includes(k)) substantive = true; }
    cur[k] = v; applied++;
  }
  // 實質內容在核准後被修改：核准失效、版本 +1（同一份 patch 同時重新核准者除外）
  if (substantive && fields.publish !== 'student') { resetApproval(cur, id, '內容已修改'); cur.revision = (cur.revision ?? 1) + 1; }
  // ChatGPT 提出的圖形一律視為「建議」，需教師確認
  if (author !== 'teacher' && fields.media) cur.mediaConfirmed = false;
  if (applied) { next.items[id] = cur; log.accepted.push(id); }
  void ok;
}

// ---- 遊戲專用題目：新增（衍生變式／教師修正提案）與內容修改 ----
const GQ_EDIT_FIELDS = ['stem', 'options', 'answer', 'explanation', 'hint', 'conceptTags', 'media', 'section', 'difficulty', 'type', 'table', 'textFormat'];
const gqp = patch.gameQuestions;
if (gqp && !gqNext) log.rejected.push(['gameQuestions', '需要 --game-questions 才能新增或修改遊戲專用題目']);
else if (gqp) {
  for (const add of gqp.add ?? []) {
    const q = add?.question;
    const id = q?.id ?? '?';
    if (!q?.id) { log.rejected.push([id, '新增題缺少 question.id']); continue; }
    if (byId.has(q.id) || gqNext.items.some((x) => x.question?.id === q.id)) { log.rejected.push([id, 'ID 已存在（主題庫或遊戲專用題）']); continue; }
    if (add.derivedFrom && !byId.has(add.derivedFrom)) { log.rejected.push([id, `derivedFrom ${add.derivedFrom} 不在主題庫`]); continue; }
    const full = { revision: 1, status: 'draft', mode: 'official', ...q };
    const errs = validateQuestion(full);
    if (errs.length) { log.rejected.push([id, '題目驗證失敗：' + errs.join('；')]); continue; }
    if (!nodeForSection(season, full.section)) { log.rejected.push([id, `section ${full.section} 不在第一季白名單`]); continue; }
    for (const m of full.media ?? []) if (!existsSync(join(ASSETS, m.src)) && !existsSync(join(ASSETS, m.src.replace(/^assets\//, '')))) { log.rejected.push([id, `圖形不存在：${m.src}`]); }
    if (log.rejected.some(([x]) => x === id)) continue;
    // 新增題一律從「待審核」開始：不接受任何核准欄位
    gqNext.items.push({ question: full, derivedFrom: add.derivedFrom ?? null, publish: 'hold', gameStatus: 'draft', recommendation: RECS.includes(add.recommendation) ? add.recommendation : 'approve', notes: add.notes ?? '' });
    log.accepted.push(id); log.changed.push([id, '新增遊戲專用題', add.derivedFrom ? `（衍生自 ${add.derivedFrom}）` : '（新編）']);
  }
  for (const [id, fields] of Object.entries(gqp.edit ?? {})) {
    const g = gqNext.items.find((x) => x.question?.id === id);
    if (!g) { log.rejected.push([id, '遊戲專用題沒有這個 ID（主題庫題目的題幹／選項修改請用 gameQuestions.add 建立衍生變式）']); continue; }
    const bad = Object.keys(fields).filter((k) => !GQ_EDIT_FIELDS.includes(k));
    if (bad.length) { log.rejected.push([id, `不可修改的欄位：${bad.join('、')}`]); continue; }
    const before = contentHash(g.question);
    const q = { ...g.question, ...fields };
    const errs = validateQuestion(q);
    if (errs.length) { log.rejected.push([id, '修改後驗證失敗：' + errs.join('；')]); continue; }
    if (!nodeForSection(season, q.section)) { log.rejected.push([id, `section ${q.section} 不在第一季白名單`]); continue; }
    if (contentHash(q) === before && JSON.stringify(q.conceptTags) === JSON.stringify(g.question.conceptTags)) continue;
    for (const k of Object.keys(fields)) if (JSON.stringify(g.question[k]) !== JSON.stringify(fields[k])) log.changed.push([id, k, '（遊戲專用題內容）']);
    q.revision = (g.question.revision ?? 1) + 1;
    g.question = q;
    resetApproval(g, id, '內容已修改');
    log.accepted.push(id);
  }
}

// ---- 報告 ----
const L = [`# overlay 合併${APPLY ? '' : '預覽（未寫入）'}`, '', `- 來源：${PATCH ?? CSV}（author=${author}，${patch.createdAt ?? ''}）`, `- 題數：${Object.keys(patch.items ?? {}).length}${patch.gameQuestions ? `＋遊戲專用題 新增 ${(patch.gameQuestions.add ?? []).length}／修改 ${Object.keys(patch.gameQuestions.edit ?? {}).length}` : ''}；接受 ${new Set(log.accepted).size}；欄位變更 ${log.changed.length}；拒絕 ${log.rejected.length}；剔除（非教師不可設定）${log.stripped.length}`, ''];
if (log.rejected.length) L.push('## 拒絕', '', ...log.rejected.map(([id, r]) => `- ${id}：${r}`), '');
if (log.stripped.length) L.push('## 剔除的核准欄位（需由教師設定）', '', ...log.stripped.map(([id, k]) => `- ${id}：${k}`), '');
if (log.changed.length) L.push('## 變更', '', ...log.changed.map(([id, k, how]) => `- ${id}.${k} ${how}`), '');
const report = L.join('\n') + '\n';
console.log(report);
if (APPLY && log.rejected.length && !argv.includes('--allow-partial')) {
  console.log('有被拒絕的項目，未寫入。請修正 patch，或加 --allow-partial 只寫入通過的欄位。');
  process.exit(1);
} else if (APPLY) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (existsSync(OVERLAY)) copyFileSync(OVERLAY, OVERLAY.replace(/\.json$/, `.backup-${stamp}.json`));
  writeFileSync(OVERLAY, JSON.stringify(next, null, 1) + '\n');
  if (gqNext && JSON.stringify(gqNext) !== JSON.stringify(gq)) {
    copyFileSync(GAME_Q, GAME_Q.replace(/\.json$/, `.backup-${stamp}.json`));
    writeFileSync(GAME_Q, JSON.stringify(gqNext, null, 1) + '\n');
  }
  appendFileSync(join(dirname(OVERLAY), 'overlay-changelog.md'), `\n## ${new Date().toISOString()}\n\n` + report);
  console.log(`已寫入 ${OVERLAY}（舊檔已備份）。下一步：執行 convert-bank.mjs 重新產生遊戲題目。`);
} else {
  console.log('預覽模式：確認無誤後加上 --apply 寫入。');
}
process.exit(0);
