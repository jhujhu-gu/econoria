#!/usr/bin/env node
/**
 * 產生全季「待教師核准清單」（Markdown）與「教師核准表」（CSV：前 6 欄可匯入，「參考_」欄位只供對照）。
 *   node scripts/bank/build-approval-list.mjs --review <review 資料夾或單一檔> --overlay <overlay> --game-questions <game-only>
 *        --bank <主題庫> --lexicon public/data/lexicon.json --out <資料夾> [--prefix 第一季]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const REVIEW = arg('review'), OVERLAY = arg('overlay'), GQ = arg('game-questions'), OUT = arg('out'), PREFIX = arg('prefix', '第一季');
const BANK = arg('bank'), LEX = arg('lexicon', 'public/data/lexicon.json');
const files = statSync(REVIEW).isDirectory() ? readdirSync(REVIEW).filter((f) => f.endsWith('.json')).sort().map((f) => join(REVIEW, f)) : [REVIEW];
const qs = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).questions);
const ov = JSON.parse(readFileSync(OVERLAY, 'utf8')).items ?? {};
const gq = GQ && existsSync(GQ) ? JSON.parse(readFileSync(GQ, 'utf8')).items : [];
const bankData = BANK && existsSync(BANK) ? JSON.parse(readFileSync(BANK, 'utf8')) : null;
const bank = new Map((bankData?.items ?? []).map((it) => [it.id, it]));
const sel = new Set(bankData?.meta?.current?.sel ?? []);
const lex = existsSync(LEX) ? JSON.parse(readFileSync(LEX, 'utf8')) : { trials: {} };
const plain = (s) => String(s ?? '').replace(/<sub>(.*?)<\/sub>/g, '_$1').replace(/<sup>(.*?)<\/sup>/g, '^$1').replace(/<span class="blank"><\/span>/g, '＿＿').replace(/<\/t[dh]>/g, ' | ').replace(/<\/tr>/g, ' / ').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const SRC = { bank: '原題解析', overlay: 'ChatGPT 補寫（原題無解析）', 'overlay-override': 'ChatGPT 改寫（取代原題解析，僅遊戲端）' };
const exSrc = (q) => (q.origin?.source === 'game-only' ? 'ChatGPT 新增題' : SRC[q.explanationSource ?? 'bank'] ?? q.explanationSource);
const source = (q) => q.origin?.source === 'game-only' ? `遊戲新增題${q.origin.derivedFrom ? `（衍生自 ${q.origin.derivedFrom}）` : ''}` : `主題庫 ${q.id}`;
const flags = (q) => { const b = bank.get(q.origin?.derivedFrom ?? q.id); const f = []; if (b?.used?.length) f.push('曾用於段考'); if (sel.has(q.id)) f.push('目前出題選單'); return f.join('、') || '無'; };
const ansText = (q) => q.answer.kind === 'option' ? `${q.answer.optionId.toUpperCase()} ${plain(q.options.find((x) => x.id === q.answer.optionId)?.text)}` : `${q.answer.value}${q.answer.unit ?? ''}（容許誤差 ${q.answer.tolerance}）`;
const meta = (q) => ov[q.id] ?? gq.find((g) => g.question?.id === q.id) ?? {};
const nodes = [...new Set(qs.map((q) => q.section))].sort();
mkdirSync(OUT, { recursive: true });

const L = [`# ${PREFIX}待教師核准清單（${qs.length} 題）`, '',
  `產生時間：${new Date().toISOString()}。所有題目目前都是 hold／draft，**學生端 0 題**。`, '',
  '## 怎麼核准', '',
  `1. 用 Excel 開啟「${PREFIX}_教師核准表.csv」（建議改用「私人教師題庫審核中心」）。只填 publish～reviewedAt 五欄；contentHash 是題目版本指紋，**不要修改**（內容改過的題目指紋會不同，舊核准不會被套用）；保護題才需要填 allowExamUsed／confirmNotUpcomingExam＝true；「參考_」開頭的欄位只供對照。`,
  '2. 要公開的題目填：`publish`=student、`gameStatus`=published、`publishCategory`=practice（一般練習）／public-past-exam（公開歷屆）／school-exam-finished（已考完校內試題）、`reviewedBy`=審核人、`reviewedAt`=YYYY-MM-DD。',
  '3. 不填的題目維持不公開。存成 CSV（UTF-8）後交給 Claude 匯入並重新產生學生端題庫。',
  '- 「ChatGPT 改寫」的解析：核准該題即代表同意遊戲端使用新解析；主題庫原文不變。',
  '- 內容日後若再修改，必須重新核准。AI 的建議不等於教師核准。', ''];
for (const n of nodes) {
  const list = qs.filter((q) => q.section === n);
  L.push(`## ${n} ${lex.trials?.[n]?.zh ?? ''}（${list.length} 題）`, '');
  for (const q of list) {
    const m = meta(q);
    L.push(`### □ ${q.id}｜${q.type}｜難度 ${q.difficulty}｜${source(q)}｜保護旗標：${flags(q)}｜版本 ${q.revision}（${q.contentHash}）`, '',
      plain(q.stem), '',
      ...(q.options ?? []).map((x) => `- (${x.id.toUpperCase()}) ${plain(x.text)}`), '',
      `**答案**：${ansText(q)}`, '',
      ...(q.media ?? []).map((x) => `**圖形**：\`${x.src}\`（${x.alt}）`), '',
      `**解析**（${exSrc(q)}）：${plain(q.explanation)}`, '',
      `**提示**：${q.hint ?? '（無）'}｜**觀念**：${q.conceptTags.join('、') || '（無）'}`, '',
      m.reviewNotes || m.notes ? `**ChatGPT 審題**：${m.reviewNotes ?? m.notes}` : '', '');
  }
}
writeFileSync(join(OUT, `${PREFIX}_待教師核准清單.md`), L.join('\n'));

const esc = (v) => { const t = String(v ?? ''); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const head = ['id', 'publish', 'gameStatus', 'publishCategory', 'reviewedBy', 'reviewedAt', 'contentHash', 'allowExamUsed', 'confirmNotUpcomingExam', '參考_版本', '參考_節點', '參考_知識試煉', '參考_題型', '參考_來源', '參考_保護旗標', '參考_題幹', '參考_選項', '參考_答案', '參考_圖形', '參考_解析來源', '參考_解析', '參考_提示', '參考_ChatGPT意見'];
const rows = qs.map((q) => { const m = meta(q); return [q.id, '', '', '', '', '', q.contentHash ?? '', '', '', q.revision, q.section, lex.trials?.[q.section]?.zh ?? '', q.type, source(q), flags(q), plain(q.stem),
  (q.options ?? []).map((x) => `(${x.id.toUpperCase()}) ${plain(x.text)}`).join('\n'), ansText(q), (q.media ?? []).map((x) => x.src.split('/').pop()).join('、'),
  exSrc(q), plain(q.explanation), q.hint ?? '', m.reviewNotes ?? m.notes ?? ''].map(esc).join(','); });
writeFileSync(join(OUT, `${PREFIX}_教師核准表.csv`), '﻿' + [head.join(','), ...rows].join('\r\n') + '\r\n');
console.log(`清單 ${qs.length} 題（${nodes.length} 個節點）→ ${OUT}`);
