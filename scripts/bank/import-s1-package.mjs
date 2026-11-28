#!/usr/bin/env node
/**
 * 第一季（MVP-04）題庫整合包轉換：產生可預覽／合併的標準檔案，不直接寫入 overlay。
 *   - patch.CH03/05/06/07.json：各章 ChatGPT 補充檔（原樣，author=chatgpt）
 *   - patch.wording.json：5 題局部用語修正（解析已有者轉 explanationOverride）
 *   - game-only-questions.json：既有遊戲新增題＋本季新增題（依 ID 去重；修正版圖形題取代 QA 包原版）
 *
 * node scripts/bank/import-s1-package.mjs --bank <主題庫> --review-root <ChatGPT_審核資料> --handoff <ECONORIA_S1_RELEASE_HANDOFF>
 *        --game-questions <現行 game-only-questions.json> --out <輸出資料夾>
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateQuestion } from '../../src/data/validate.ts';

const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };
const BANK = arg('bank'), ROOT = arg('review-root'), HANDOFF = arg('handoff'), GQ = arg('game-questions'), OUT = arg('out');
const J = (p) => JSON.parse(readFileSync(p, 'utf8'));
const bank = new Map(J(BANK).items.map((it) => [it.id, it]));
const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, '').trim();
mkdirSync(OUT, { recursive: true });
const report = { patches: {}, wording: {}, gameOnly: { kept: [], added: [], replaced: [], skippedDuplicate: [], invalid: [] } };

// 1) 各章補充檔（CH04 已於 MVP-03 合併，不重複）
for (const c of ['CH03', 'CH05', 'CH06', 'CH07']) {
  const p = J(join(ROOT, `ECONORIA_${c}_MVP_private`, 'chatgpt-patch.json'));
  writeFileSync(join(OUT, `patch.${c}.json`), JSON.stringify(p, null, 1) + '\n');
  const recs = {}; for (const v of Object.values(p.items)) recs[v.recommendation ?? '—'] = (recs[v.recommendation ?? '—'] ?? 0) + 1;
  report.patches[c] = { items: Object.keys(p.items).length, recommendations: recs };
}

// 2) 用語修正（切線斜率／原點連線斜率）：原題已有解析 → explanationOverride
const w = J(join(HANDOFF, 'existing-question-wording-proposals.json')).items;
const wItems = {};
for (const [id, f] of Object.entries(w)) {
  if (!bank.has(id)) { report.wording[id] = '主題庫無此 ID，略過'; continue; }
  const e = {};
  if (f.hint) e.hint = f.hint;
  if (f.explanation) { if (plain(bank.get(id).ex)) e.explanationOverride = f.explanation; else e.explanation = f.explanation; }
  e.reviewNotes = '第一季用語修正（切線斜率與原點連線斜率）；內容已更新，需教師重新核准。';
  wItems[id] = e; report.wording[id] = Object.keys(e).filter((k) => k !== 'reviewNotes').join('、');
}
writeFileSync(join(OUT, 'patch.wording.json'), JSON.stringify({ patchVersion: 1, author: 'chatgpt', createdAt: '2026-11-28', description: 'S1 RELEASE：5 題既有題用語局部修正', items: wItems }, null, 1) + '\n');

// 3) 遊戲新增題：既有（CH04 4 題）＋ CH03 草稿 ＋ CH06/CH07 新題 ＋ 修正版圖形題 16 題
const cur = GQ ? J(GQ) : { schemaVersion: 1, items: [] };
const byId = new Map(cur.items.map((x) => [x.question.id, x]));
cur.items.forEach((x) => report.gameOnly.kept.push(x.question.id));
const add = (q, extra = {}) => {
  if (bank.has(q.id)) { report.gameOnly.invalid.push(`${q.id}：與主題庫 ID 衝突`); return; }
  const qq = { ...q, mode: 'official', status: 'draft' };
  const errs = validateQuestion(qq);
  if (errs.length) { report.gameOnly.invalid.push(`${q.id}：${errs.join('；')}`); return; }
  const entry = { question: qq, derivedFrom: extra.derivedFrom ?? null, publish: 'hold', gameStatus: 'draft', recommendation: extra.recommendation ?? 'approve', notes: extra.notes ?? 'ChatGPT 草稿；教師尚未核准。' };
  if (byId.has(q.id)) {
    if (extra.replace) { byId.set(q.id, entry); report.gameOnly.replaced.push(q.id); }
    else report.gameOnly.skippedDuplicate.push(q.id);
    return;
  }
  byId.set(q.id, entry); report.gameOnly.added.push(q.id);
};
for (const q of J(join(ROOT, 'ECONORIA_S1_question_QA_private', 'CH03-game-only-drafts.json')).questions) {
  add(q, q.id === 'CH03-REV-c3_027' ? { derivedFrom: 'c3_027', notes: 'c3_027 的獨立遊戲變式（教學方向已由教師確認；原題維持 hold）。' } : {});
}
for (const c of ['CH06', 'CH07']) for (const q of J(join(ROOT, `ECONORIA_${c}_MVP_private`, 'new-question-proposals.json')).questions) add(q);
// 修正版取代 QA 包原版（同 16 個 ID）；水與鑽石節點歸屬待確認 → defer
for (const q of J(join(HANDOFF, 'new-graph-questions.corrected.json')).questions) {
  const pending = q.id === 'CH03-QA-G002';
  add(q, { replace: true, recommendation: pending ? 'defer' : 'approve', notes: pending ? '水與鑽石價值矛盾的節點歸屬待教師確認（暫放 CH03-04），暫緩。' : '修正版圖形題（new-graph-questions.corrected.json）；ChatGPT 草稿，教師尚未核准。' });
}
const items = [...byId.values()];
writeFileSync(join(OUT, 'game-only-questions.json'), JSON.stringify({ schemaVersion: 1, note: '遊戲專用新增題（私人題源，不寫回主題庫）。教師逐題核准後才可公開。', items }, null, 1) + '\n');
report.gameOnly.total = items.length;
writeFileSync(join(OUT, 'import-report.json'), JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ patches: report.patches, wording: report.wording, gameOnly: { total: items.length, added: report.gameOnly.added.length, replaced: report.gameOnly.replaced, skippedDuplicate: report.gameOnly.skippedDuplicate, invalid: report.gameOnly.invalid } }, null, 1));
