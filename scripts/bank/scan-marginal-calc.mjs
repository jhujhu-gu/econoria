#!/usr/bin/env node
/**
 * 邊際量計算解析掃描（只列出，不修改）：找出把邊際量直接寫成「總量變化量」、省略 ÷ 投入量／產量變化量的解析。
 *   node scripts/bank/scan-marginal-calc.mjs <題目 JSON 或資料夾…> [--json out.json]
 * 規範：MU＝ΔTU÷ΔQ、MP＝ΔTP÷ΔL、MC＝ΔTC÷ΔQ＝ΔTVC÷ΔQ、MR＝ΔTR÷ΔQ（變化量為 1 也要寫出分母）。
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const argv = process.argv.slice(2);
const ji = argv.indexOf('--json'); const JSON_OUT = ji >= 0 ? argv[ji + 1] : null;
const paths = argv.filter((a, i) => a !== '--json' && (ji < 0 || i !== ji + 1));
const files = paths.flatMap((p) => statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.json')).map((f) => join(p, f)) : [p]);
const plain = (s) => String(s ?? '').replace(/<sub>(.*?)<\/sub>/g, '$1').replace(/<sup>(.*?)<\/sup>/g, '^$1').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const M = '(MU|MP|MC|MR|邊際效用|邊際產量|邊際成本|邊際收益)';
const hits = []; let n = 0;
for (const f of files) for (const q of JSON.parse(readFileSync(f, 'utf8')).questions ?? []) {
  n++;
  for (const field of ['explanation', 'hint']) {
    const t = plain(q[field]);
    if (!t) continue;
    for (const sent of t.split(/[。；;\n]/)) {
      if (!new RegExp(M).test(sent)) continue;
      const hasDiv = /[÷／/]|除以|Δ.{0,6}[÷／/]/.test(sent);
      // 邊際量＝（數字或總量符號）－（…）、或邊際量＝數字差，且句中沒有除號
      const calc = new RegExp(M + '[₀-₉0-9]*\\s*[＝=][^，,]*?(T[UPRC]|TVC|總|[0-9０-９]+)\\s*[－\\-−]\\s*').test(sent)
        || new RegExp(M + '[₀-₉0-9]*\\s*[＝=]\\s*[(（]?\\s*[0-9０-９.]+\\s*[－\\-−]\\s*[0-9０-９.]+').test(sent)
        || /(增加|變動|變化)(了)?[^，,。]{0,8}(就是|即為|即|為)\s*(MU|MP|MC|MR|邊際)/.test(sent);
      if (calc && !hasDiv) hits.push({ id: q.id, section: q.section, field, file: f.split('/').pop(), text: sent.trim() });
    }
  }
}
const md = [`# 邊際量計算解析掃描`, '', `掃描 ${n} 題（${files.length} 檔），可能省略「÷ 變化量」者 ${hits.length} 處。`, '', '| 題目 | 節點 | 欄位 | 原句 |', '|---|---|---|---|',
  ...hits.map((h) => `| ${h.id} | ${h.section} | ${h.field} | ${h.text.replace(/\|/g, '｜')} |`)].join('\n');
console.log(md);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ scanned: n, hits }, null, 1));
