#!/usr/bin/env node
// 自動由 scripts/bank/scan-slope-terms.mjs 打包（請在專案根目錄執行）；請改原始碼後重新打包。

// scripts/bank/scan-slope-terms.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
var files = process.argv.slice(2).flatMap((p) => statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith(".json")).map((f) => join(p, f)) : [p]);
var plain = (s) => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
var hits = [];
var n = 0;
for (const f of files) for (const q of JSON.parse(readFileSync(f, "utf8")).questions ?? []) {
  n++;
  const fields = { stem: q.stem, explanation: q.explanation, hint: q.hint, options: (q.options ?? []).map((o) => o.text).join("\uFF0F") };
  for (const [k, v] of Object.entries(fields)) {
    const t = plain(v);
    const definesOrigin = /原點\S{0,6}連線的斜率/.test(t), definesTangent = /切線斜率/.test(t);
    for (const sent0 of t.split(/[。；;！？\n]/)) {
      const sent = sent0.replace(/[正負]斜率/g, "");
      if (!/斜率|射線/.test(sent)) continue;
      if (k === "hint" && /[？?]/.test(sent0 + "\uFF1F") && /哪一種斜率/.test(sent)) continue;
      const r = [];
      if (/射線/.test(sent)) r.push("\u4F7F\u7528\u300C\u5C04\u7DDA\u300D");
      if (!definesOrigin && /(AP|AC|AVC|AFC|ATC|AR|平均)/.test(sent) && /斜率/.test(sent) && !/原點/.test(sent)) r.push("\u5E73\u5747\u503C\u8AC7\u659C\u7387\u4F46\u672A\u5BEB\u300C\u539F\u9EDE\u9023\u7DDA\u300D");
      if (!definesTangent && /(MP|MC|MR|邊際)/.test(sent) && /斜率/.test(sent) && !/切線/.test(sent)) r.push("\u908A\u969B\u503C\u8AC7\u659C\u7387\u4F46\u672A\u5BEB\u300C\u5207\u7DDA\u300D");
      if (/(TP|TR|TC|TVC|TFC|總\S{0,2})(線|曲線)?的斜率/.test(sent) && !/切線|原點/.test(sent)) r.push("\u300C\u7E3D\u91CF\u7DDA\u7684\u659C\u7387\u300D\u672A\u6307\u660E\u5207\u7DDA\u6216\u539F\u9EDE\u9023\u7DDA");
      if (r.length) hits.push({ id: q.id, section: q.section, field: k, reason: r.join("\u3001"), text: sent.trim().slice(0, 90) });
    }
  }
}
console.log(`# \u5207\u7DDA\u659C\u7387\uFF0F\u539F\u9EDE\u9023\u7DDA\u659C\u7387\u7528\u8A9E\u6383\u63CF

\u6383\u63CF ${n} \u984C\uFF08${files.length} \u500B\u6A94\uFF09\uFF0C\u767C\u73FE ${hits.length} \u8655\uFF08\u53EA\u5217\u51FA\uFF0C\u4E0D\u81EA\u52D5\u4FEE\u6539\uFF09\u3002
`);
console.log("| \u984C\u76EE | \u7BC0\u9EDE | \u6B04\u4F4D | \u554F\u984C | \u539F\u53E5 |\n|---|---|---|---|---|");
for (const h of hits) console.log(`| ${h.id} | ${h.section} | ${h.field} | ${h.reason} | ${h.text.replace(/\|/g, "\uFF5C")} |`);
