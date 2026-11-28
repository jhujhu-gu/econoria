#!/usr/bin/env node
// 自動由 scripts/bank/scan-marginal-calc.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/scan-marginal-calc.mjs
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
var argv = process.argv.slice(2);
var ji = argv.indexOf("--json");
var JSON_OUT = ji >= 0 ? argv[ji + 1] : null;
var paths = argv.filter((a, i) => a !== "--json" && (ji < 0 || i !== ji + 1));
var files = paths.flatMap((p) => statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith(".json")).map((f) => join(p, f)) : [p]);
var plain = (s) => String(s ?? "").replace(/<sub>(.*?)<\/sub>/g, "$1").replace(/<sup>(.*?)<\/sup>/g, "^$1").replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
var M = "(MU|MP|MC|MR|\u908A\u969B\u6548\u7528|\u908A\u969B\u7522\u91CF|\u908A\u969B\u6210\u672C|\u908A\u969B\u6536\u76CA)";
var hits = [];
var n = 0;
for (const f of files) for (const q of JSON.parse(readFileSync(f, "utf8")).questions ?? []) {
  n++;
  for (const field of ["explanation", "hint"]) {
    const t = plain(q[field]);
    if (!t) continue;
    for (const sent of t.split(/[。；;\n]/)) {
      if (!new RegExp(M).test(sent)) continue;
      const hasDiv = /[÷／/]|除以|Δ.{0,6}[÷／/]/.test(sent);
      const calc = new RegExp(M + "[\u2080-\u20890-9]*\\s*[\uFF1D=][^\uFF0C,]*?(T[UPRC]|TVC|\u7E3D|[0-9\uFF10-\uFF19]+)\\s*[\uFF0D\\-\u2212]\\s*").test(sent) || new RegExp(M + "[\u2080-\u20890-9]*\\s*[\uFF1D=]\\s*[(\uFF08]?\\s*[0-9\uFF10-\uFF19.]+\\s*[\uFF0D\\-\u2212]\\s*[0-9\uFF10-\uFF19.]+").test(sent) || /(增加|變動|變化)(了)?[^，,。]{0,8}(就是|即為|即|為)\s*(MU|MP|MC|MR|邊際)/.test(sent);
      if (calc && !hasDiv) hits.push({ id: q.id, section: q.section, field, file: f.split("/").pop(), text: sent.trim() });
    }
  }
}
var md = [
  `# \u908A\u969B\u91CF\u8A08\u7B97\u89E3\u6790\u6383\u63CF`,
  "",
  `\u6383\u63CF ${n} \u984C\uFF08${files.length} \u6A94\uFF09\uFF0C\u53EF\u80FD\u7701\u7565\u300C\xF7 \u8B8A\u5316\u91CF\u300D\u8005 ${hits.length} \u8655\u3002`,
  "",
  "| \u984C\u76EE | \u7BC0\u9EDE | \u6B04\u4F4D | \u539F\u53E5 |",
  "|---|---|---|---|",
  ...hits.map((h) => `| ${h.id} | ${h.section} | ${h.field} | ${h.text.replace(/\|/g, "\uFF5C")} |`)
].join("\n");
console.log(md);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ scanned: n, hits }, null, 1));
