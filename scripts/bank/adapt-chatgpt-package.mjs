#!/usr/bin/env node
/**
 * 把 ChatGPT 審題整合包（overlay-proposal / explanation-proposals / new-question-proposals / deferred）
 * 轉成本專案的標準格式：
 *   - overlay-patch.json（author=chatgpt；以主題庫 ID 為鍵，交給 merge-overlay-patch.mjs 預覽與合併）
 *   - game-only-questions.json（遊戲專用新增題，私人題源）
 * 不讀寫主題庫內容以外的任何正式檔案；主題庫唯讀。
 *
 * 用法：node scripts/bank/adapt-chatgpt-package.mjs --package <ECONORIA_CH04_MVP_private> --bank <題庫_經濟學上.json> --out <輸出資料夾>
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };
const PKG = arg('package'), BANK = arg('bank'), OUT = arg('out');
if (!PKG || !BANK || !OUT) { console.error('需要 --package、--bank、--out'); process.exit(2); }
const read = (f) => (existsSync(join(PKG, f)) ? JSON.parse(readFileSync(join(PKG, f), 'utf8')) : null);
const bank = new Map(JSON.parse(readFileSync(BANK, 'utf8')).items.map((it) => [it.id, it]));
const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, '').trim();
const overlayProp = read('overlay-proposal.json')?.items ?? {};
const exps = new Map((read('explanation-proposals.json')?.items ?? []).map((x) => [x.id, x.proposedExplanation]));
const deferred = new Map((read('deferred.json') ?? []).map((x) => [x.id, x]));
const newQs = read('new-question-proposals.json')?.items ?? [];
const summary = read('review-summary.json');

const items = {};
const log = { approve: [], defer: [], explanation: [], override: [], unknown: [] };
for (const [id, o] of Object.entries(overlayProp)) {
  if (!bank.has(id)) { log.unknown.push(id); continue; }
  const e = {};
  for (const k of ['section', 'conceptTags', 'hint']) if (o[k] !== undefined && o[k] !== '') e[k] = o[k];
  if (o.notes) e.reviewNotes = o.notes;
  const d = deferred.get(id);
  if (d) { e.recommendation = 'defer'; e.reviewNotes = `暫緩：${d.reason}${d.protected ? '（受評量保護）' : ''}`; log.defer.push(id); }
  else { e.recommendation = 'approve'; log.approve.push(id); }
  items[id] = e;
}
for (const [id, text] of exps) {
  if (!bank.has(id)) { log.unknown.push(id); continue; }
  items[id] ??= {};
  if (plain(bank.get(id).ex)) { items[id].explanationOverride = text; log.override.push(id); }
  else { items[id].explanation = text; log.explanation.push(id); }
}
const gameOnly = { schemaVersion: 1, note: '遊戲專用新增題（私人題源，不寫回主題庫）。由 ChatGPT 草擬，教師逐題核准後才可公開。', items: newQs.map((n) => ({
  question: n.question, derivedFrom: n.derivedFrom ?? null, publish: 'hold', gameStatus: 'draft', recommendation: 'approve', notes: 'ChatGPT 新增草稿；教師尚未核准。',
})) };
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'overlay-patch.ch04.json'), JSON.stringify({ patchVersion: 1, author: 'chatgpt', createdAt: new Date().toISOString().slice(0, 10),
  description: `ChatGPT CH04 MVP 私人候選包轉換：初審採用 ${log.approve.length}、暫緩 ${log.defer.length}、補解析 ${log.explanation.length}、改寫解析 ${log.override.length}`, items }, null, 1) + '\n');
writeFileSync(join(OUT, 'game-only-questions.json'), JSON.stringify(gameOnly, null, 1) + '\n');
console.log(JSON.stringify({ approve: log.approve.length, defer: log.defer.length, explanation: log.explanation.length, explanationOverride: log.override.length, newQuestions: gameOnly.items.length, unknownIds: log.unknown, packageSummary: summary?.candidateCounts }));
