#!/usr/bin/env node
/**
 * 全季「切線斜率／原點連線斜率」用語掃描（只列出，不修改）。
 *   node scripts/bank/scan-slope-terms.mjs <題目 JSON 或資料夾…> > report.md
 * 規則：
 *  1. 出現「射線」→ 應寫「原點至 ○○ 線上各點連線的斜率」
 *  2. 平均值（AP、AC、AVC、AFC、AR、平均…）談到斜率，卻沒有「原點」→ 平均值是原點連線斜率
 *  3. 邊際值（MP、MC、MR、邊際…）談到斜率，卻沒有「切線」→ 邊際值是切線斜率
 *  4. 「○○線的斜率」沒有說明切線或原點連線（直線除外，列為提醒）
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const files = process.argv.slice(2).flatMap((p) => statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.json')).map((f) => join(p, f)) : [p]);
const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const hits = [];
let n = 0;
for (const f of files) for (const q of JSON.parse(readFileSync(f, 'utf8')).questions ?? []) {
  n++;
  const fields = { stem: q.stem, explanation: q.explanation, hint: q.hint, options: (q.options ?? []).map((o) => o.text).join('／') };
  for (const [k, v] of Object.entries(fields)) {
    const t = plain(v);
    // 同一欄位已明確定義兩種斜率者，不再逐句要求重複說明；「正／負斜率」是曲線形狀，不在檢查範圍
    const definesOrigin = /原點\S{0,6}連線的斜率/.test(t), definesTangent = /切線斜率/.test(t);
    for (const sent0 of t.split(/[。；;！？\n]/)) {
      const sent = sent0.replace(/[正負]斜率/g, '');
      if (!/斜率|射線/.test(sent)) continue;
      if (k === 'hint' && /[？?]/.test(sent0 + '？') && /哪一種斜率/.test(sent)) continue;
      const r = [];
      if (/射線/.test(sent)) r.push('使用「射線」');
      if (!definesOrigin && /(AP|AC|AVC|AFC|ATC|AR|平均)/.test(sent) && /斜率/.test(sent) && !/原點/.test(sent)) r.push('平均值談斜率但未寫「原點連線」');
      if (!definesTangent && /(MP|MC|MR|邊際)/.test(sent) && /斜率/.test(sent) && !/切線/.test(sent)) r.push('邊際值談斜率但未寫「切線」');
      if (/(TP|TR|TC|TVC|TFC|總\S{0,2})(線|曲線)?的斜率/.test(sent) && !/切線|原點/.test(sent)) r.push('「總量線的斜率」未指明切線或原點連線');
      if (r.length) hits.push({ id: q.id, section: q.section, field: k, reason: r.join('、'), text: sent.trim().slice(0, 90) });
    }
  }
}
console.log(`# 切線斜率／原點連線斜率用語掃描\n\n掃描 ${n} 題（${files.length} 個檔），發現 ${hits.length} 處（只列出，不自動修改）。\n`);
console.log('| 題目 | 節點 | 欄位 | 問題 | 原句 |\n|---|---|---|---|---|');
for (const h of hits) console.log(`| ${h.id} | ${h.section} | ${h.field} | ${h.reason} | ${h.text.replace(/\|/g, '｜')} |`);
