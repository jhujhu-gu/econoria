#!/usr/bin/env node
/**
 * 產生「ChatGPT 題庫協作包」（私人資料，不可放入公開 repo）。
 * 先執行 convert-bank.mjs，再執行：
 *   node scripts/bank/build-collab-pack.mjs --bank <題庫_經濟學上.json> --overlay <econoria-overlay.json> --out <輸出資料夾>
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const BANK = arg('bank'), OVERLAY = arg('overlay', 'private/bank/econoria-overlay.json'), OUT = arg('out', 'private/collab-pack');
const REPORT = arg('report', 'private/reports/bank-conversion-report.json');
const REVIEW = arg('review', 'private/review/questions');
const bank = JSON.parse(readFileSync(BANK, 'utf8'));
const season = JSON.parse(readFileSync('public/data/seasons/season-01.json', 'utf8'));
const report = JSON.parse(readFileSync(REPORT, 'utf8'));
const overlay = existsSync(OVERLAY) ? JSON.parse(readFileSync(OVERLAY, 'utf8')) : { schemaVersion: 1, items: {} };
const demo = JSON.parse(readFileSync('public/data/questions/ch04.json', 'utf8'));
const ch04Review = JSON.parse(readFileSync(join(REVIEW, 'ch04.review.json'), 'utf8'));
const svgManifest = JSON.parse(readFileSync('public/assets/asset-map.json', 'utf8')).entries.filter((e) => e.output.endsWith('.svg'));
const byId = new Map(bank.items.map((it) => [it.id, it]));
const rep = new Map(report.items.map((r) => [r.id, r]));
const plain = (s) => String(s ?? '').replace(/<sub>(.*?)<\/sub>/g, '_$1').replace(/<sup>(.*?)<\/sup>/g, '^$1').replace(/<span class="blank"><\/span>/g, '＿＿').replace(/<\/(td|th)>/g, ' | ').replace(/<\/tr>/g, ' / ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const chOf = (it) => 'CH' + String(it.ch).replace(/^c/, '').padStart(2, '0');
const inS01 = (it) => season.nodes.some((n) => n.chapter === chOf(it));
const original = (it) => ({ id: it.id, ch: it.ch, sec: it.sec, type: it.type, d: it.d, lv: it.lv, pts: it.pts, stem: it.stem, opts: it.opts ?? null, ans: it.ans, ex: it.ex, src: it.src, used: it.used, inCurrentSelection: (bank.meta?.current?.sel ?? []).includes(it.id) });
const optLines = (it) => (it.opts ?? []).map((o, i) => `  (${'ABCD'[i]}) ${plain(o)}`).join('\n');
mkdirSync(OUT, { recursive: true });
const W = (name, data) => writeFileSync(join(OUT, name), typeof data === 'string' ? data : JSON.stringify(data, null, 1) + '\n');

// 01 報告
copyFileSync('MVP_IMPLEMENTATION_REPORT.md', join(OUT, '01_MVP_IMPLEMENTATION_REPORT.md'));

// 02 測試題
W('02_測試題18題.json', demo);
W('02_測試題18題.md', ['# 18 題 CH04 測試題（Claude 原創，status=draft、mode=demo）', '', '僅供教師內部測試，學生端不顯示。請審題：答案、解析、用語是否符合課本與課堂；有問題請在補充檔的 reviewNotes 說明（這些題目不在主題庫，修改由 Claude 直接改 ch04.json）。', '',
  ...demo.questions.map((q) => [`## ${q.id}｜${q.section}｜${q.type}｜難度 ${q.difficulty}`, '', q.stem, '',
    q.table ? q.table.columns.join(' | ') + '\n' + q.table.rows.map((r) => r.join(' | ')).join('\n') + '\n' : '',
    q.media ? q.media.map((m) => `圖形：${m.src}（${m.alt}）`).join('\n') + '\n' : '',
    q.options ? q.options.map((o) => `- (${o.id}) ${o.text}`).join('\n') : '',
    '', `**答案**：${q.answer.kind === 'option' ? q.answer.optionId : q.answer.value + (q.answer.unit ?? '') + `（容許誤差 ${q.answer.tolerance}）`}`, '', `**解析**：${q.explanation}`, '', `**提示**：${q.hint ?? ''}`, `**觀念**：${q.conceptTags.join('、')}`, ''].join('\n'))].join('\n'));

// 03 CH04 可轉換題
W('03_CH04可轉換37題.json', { note: '主題庫轉換後的遊戲格式（含 sourceRef，私人）。origin 為原題欄位。', questions: ch04Review.questions });
W('03_CH04可轉換37題.md', ['# CH04 可轉換題（' + ch04Review.questions.length + ' 題）', '', '已可在遊戲中作答（教師審閱模式）。請補 conceptTags、hint，並給 recommendation（approve/revise/reject）。原題文字不可改；若需修改，請寫在 reviewNotes，由教師在出題工作台更正後重新轉換。', '',
  '| ID | 節點 | 題型 | 段考/選單 | 題幹 | 答案 |', '|---|---|---|---|---|---|',
  ...ch04Review.questions.map((q) => { const it = byId.get(q.id); const flag = [(it.used ?? []).length ? '段考' : '', (bank.meta?.current?.sel ?? []).includes(q.id) ? '選單' : ''].filter(Boolean).join('、'); return `| ${q.id} | ${q.section} | ${q.type} | ${flag} | ${plain(q.stem).replace(/\|/g, '／')} | ${q.answer.kind === 'option' ? q.answer.optionId : q.answer.value} |`; })].join('\n') + '\n');

// 04 節點知識點與缺口
const design = {
  'CH04-01': ['工坊材料庫', '生產的一般概念', '四種效用情境辨識；生產要素'],
  'CH04-02': ['商販的天秤', '生產者剩餘', '願收最低金額與實收金額；PS 圖形面積；夜市跨區（CS+PS）'],
  'CH04-03': ['工坊擴建計畫', '生產函數', '固定與變動要素、長短期'],
  'CH04-04': ['產量齒輪', '短期產量分析', 'TP/AP/MP 表格與曲線、相互關係'],
  'CH04-05': ['三階段迷宮', '生產三階段', '區分報酬三階段（MP）與生產三階段（AP 最高、MP=0）'],
  'CH04-06': ['糧食之谷', '人口論', '馬爾薩斯：幾何級數與算術級數、積極與預防抑制'],
};
const c4items = report.items.filter((r) => r.id.startsWith('c4_'));
const rows = Object.entries(design).map(([node, [quest, title, goal]]) => {
  const all = c4items.filter((r) => r.node === node || (r.sec && `CH04-0${r.sec.split('-')[1]}` === node));
  const conv = all.filter((r) => r.convertible);
  const noEx = all.filter((r) => r.reasons.some((x) => x.includes('解析')));
  const fig = all.filter((r) => r.needsFigure || r.type === '繪圖');
  const exam = conv.filter((r) => r.pending.some((p) => p.includes('段考') || p.includes('選單')));
  const demoN = demo.questions.filter((q) => q.section === node).length;
  const typeMix = [...new Set(conv.map((r) => r.type))].join('、') || '—';
  const gapMin = Math.max(0, 3 - (conv.length - exam.length));
  const gapRec = Math.max(0, 6 - (conv.length - exam.length));
  return { node, quest, title, goal, total: all.length, convertible: conv.length, examFlag: exam.length, missingEx: noEx.length, figure: fig.length, demo: demoN, typeMix, gapMin, gapRec };
});
W('04_CH04節點知識點與缺口.json', rows);
W('04_CH04節點知識點與缺口.md', ['# CH04 各節點知識點、題量與缺口', '',
  '- 「可轉換」＝目前能直接進遊戲的主題庫題；「段考/選單」＝曾用於段考或在目前出題選單，預設不公開。',
  '- 最低需求：每節點 3 題（一場普通戰鬥）。建議 6 題以上，錯題修復才有足夠的不同變化題（需答對 2 道不同變式）。',
  '- 缺口以「可轉換且不受段考限制」的題數計算。補題方式：①補寫缺解析題的解析（最快）②改寫多格計算題為單一數值題 ③教師在出題工作台新增題目。', '',
  '| 節點 | 任務 | 知識點 | 主題庫題數 | 可轉換 | 其中段考/選單 | 缺解析 | 需圖形 | 測試題 | 可轉換題型 | 最低缺口 | 建議缺口 |', '|---|---|---|---:|---:|---:|---:|---:|---:|---|---:|---:|',
  ...rows.map((r) => `| ${r.node} ${r.title} | ${r.quest} | ${r.goal} | ${r.total} | ${r.convertible} | ${r.examFlag} | ${r.missingEx} | ${r.figure} | ${r.demo} | ${r.typeMix} | ${r.gapMin} | ${r.gapRec} |`)].join('\n') + '\n');

// 05 缺解析清單（第一季範圍）
const noEx = bank.items.filter((it) => inS01(it) && !plain(it.ex));
W('05_S01缺解析題目清單.json', { note: '第一季範圍內原題無解析的題目。請以 explanation 欄位補寫（overlay），不要修改原題。convertible 表示補上解析後即可轉換；其他題另有題型或圖形問題。', count: noEx.length,
  items: noEx.map((it) => ({ id: it.id, chapter: chOf(it), sec: it.sec, type: it.type, stem: it.stem, opts: it.opts ?? null, ans: it.ans, otherBlockers: (rep.get(it.id)?.reasons ?? []).filter((x) => !x.includes('解析')) })) });
const byCh = {};
for (const it of noEx) (byCh[chOf(it)] ??= []).push(it);
W('05_S01缺解析題目清單.md', ['# 第一季缺解析題目（' + noEx.length + ' 題）', '', '優先順序：CH04 → 其他章；「僅缺解析」的題補完即可上線。', '',
  ...Object.entries(byCh).sort().flatMap(([ch, list]) => [`## ${ch}（${list.length} 題；僅缺解析 ${list.filter((it) => (rep.get(it.id)?.reasons ?? []).every((x) => x.includes('解析'))).length} 題）`, '',
    ...list.map((it) => { const other = (rep.get(it.id)?.reasons ?? []).filter((x) => !x.includes('解析')); return `### ${it.id}｜${it.sec}｜${it.type}${other.length ? '｜另需：' + other.join('；') : ''}\n\n${plain(it.stem)}\n${it.opts ? '\n' + optLines(it) + '\n' : ''}\n答案：${it.ans}\n`; })])].join('\n'));

// 06 CH07 待分類
const c7 = bank.items.filter((it) => it.ch === 'c7');
W('06_CH07待分類37題.json', { note: '原小節皆為 7-1。請逐題指定 section：CH07-01-01（廠商均衡的決定）或 CH07-01-02（短期均衡三種情形）；屬於 7-1-3 以後（歇業決策、短期供給曲線）或長期均衡者標 out-of-scope，不得放入第一季。', items: c7.map(original) });
W('06_CH07待分類37題.md', ['# CH07 待重新分類（' + c7.length + ' 題）', '', '分類選項：`CH07-01-01` 廠商均衡的決定（MR=MC 且 MC 由下往上穿過 MR）｜`CH07-01-02` 短期均衡三情形（超額利潤／正常利潤／經濟損失）｜`out-of-scope`（歇業點、短期供給曲線、長期均衡等）。', '',
  ...c7.map((it) => `## ${it.id}｜${it.type}${(it.used ?? []).length ? '｜曾用於段考' : ''}\n\n${plain(it.stem)}\n${it.opts ? '\n' + optLines(it) + '\n' : ''}\n答案：${it.ans}\n\n解析：${plain(it.ex) || '（無）'}\n`)].join('\n'));

// 07 SVG 候選
const figItems = report.items.filter((r) => r.needsFigure || r.type === '繪圖');
mkdirSync(join(OUT, '07_svg'), { recursive: true });
for (const e of svgManifest) { const dst = join(OUT, '07_svg', e.output.replace('economics/', '').replace('/', '_')); copyFileSync(join('public/assets', e.output), dst); }
const svgText = (p) => { const t = readFileSync(join('public/assets', p), 'utf8'); return [...t.matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter(Boolean).join(' '); };
W('07_SVG候選對應26題.json', { note: '候選僅為關鍵字比對建議，未套用。請確認每題是否可用現有 SVG（是否需要 quiz 版、是否會洩漏答案、alt 文字），或列為需新繪。', items: figItems.map((r) => ({ id: r.id, sec: r.sec, type: r.type, stem: byId.get(r.id).stem, ans: byId.get(r.id).ans, candidates: r.svgSuggestions })),
  svgLibrary: svgManifest.map((e) => ({ src: 'assets/' + e.output, viewBox: e.viewBox, labels: svgText(e.output), file: '07_svg/' + e.output.replace('economics/', '').replace('/', '_') })) });
W('07_SVG候選對應26題.md', ['# 圖形對應需求（' + figItems.length + ' 題）', '', '規則：只有教師確認（mediaConfirmed=true）後才會在遊戲顯示圖形。答案圖（例如 production-stages、returns-stages 已標出階段）不可直接當題目圖。SVG 原檔在 07_svg/。', '',
  '| ID | 小節 | 題型 | 題幹 | 候選 SVG |', '|---|---|---|---|---|',
  ...figItems.map((r) => `| ${r.id} | ${r.sec} | ${r.type} | ${plain(byId.get(r.id).stem).slice(0, 80).replace(/\|/g, '／')} | ${r.svgSuggestions.map((s) => s.replace('assets/economics/', '')).join('<br>') || '需新繪'} |`),
  '', '## 現有 SVG 一覽', '', '| 檔案 | 圖上標示 |', '|---|---|', ...svgManifest.map((e) => `| ${e.output.replace('economics/', '')} | ${svgText(e.output).slice(0, 90)} |`)].join('\n') + '\n');

// 08 schemas
mkdirSync(join(OUT, '08_schemas'), { recursive: true });
for (const f of readdirSync('docs/schemas')) copyFileSync(join('docs/schemas', f), join(OUT, '08_schemas', f));
copyFileSync('docs/DATA_CONTRACT.md', join(OUT, '08_schemas', 'DATA_CONTRACT.md'));

// 09 overlay
W('09_目前使用的econoria-overlay.json', overlay);

// 10 匯入方式與範例
W('10_ChatGPT交回範例_overlay-patch.json', { patchVersion: 1, author: 'chatgpt', createdAt: '2026-12-01', description: 'CH04 第一批：補解析、觀念標籤、提示、CH07 分類、圖形建議', items: {
  c4_002: { explanation: '（範例）請依題目寫完整解析：說明正確選項為何正確、常見錯誤選項錯在哪裡。', conceptTags: ['四種效用'], hint: '想想改變的是物品的什麼。', recommendation: 'approve', reviewNotes: '' },
  c7_001: { section: 'CH07-01-02', recommendation: 'approve' },
  c4_069: { media: [{ kind: 'svg', src: 'assets/economics/ch04/production-full.svg', alt: '上下兩張對齊 L 軸的圖：上為 TP 曲線，標示 A 反曲點、B 切點、C 最高點；下為 AP、MP 曲線。' }], recommendation: 'needs-figure', reviewNotes: '原題圖的數值需確認是否與此 SVG 一致' },
} });
W('10_教師核准範例_approvals.csv', '﻿id,publish,gameStatus,publishCategory,reviewedBy,reviewedAt,allowExamUsed,confirmNotUpcomingExam,mediaConfirmed\nc4_017,student,published,practice,啾啾菇,2026-12-01,,,\n');
W('00_README_給ChatGPT.md', `# ECONORIA 題庫協作包（私人資料，請勿公開）

產生時間：${new Date().toISOString()}｜主題庫：${report.summary.bankFile}（${report.summary.bankItems} 題，SHA-256 ${report.summary.bankSha256.slice(0, 16)}…）

## 你的工作（ChatGPT：教學內容審核）

1. **不修改主題庫**（題庫_經濟學上.json）與出題工作台。所有成果寫成一份 **overlay 補充檔**（格式見 \`10_ChatGPT交回範例_overlay-patch.json\` 與 \`08_schemas/overlay-patch.schema.json\`），以題目 ID 為鍵。
2. 優先順序：
   - CH04 可轉換 37 題（03）：補 \`conceptTags\`、\`hint\`，給 \`recommendation\`（approve／revise／reject）與 \`reviewNotes\`。
   - CH04 缺解析題（05 中的 CH04）：補 \`explanation\`（僅限原題無解析者）。
   - CH04 節點缺口（04）：CH04-03、CH04-05、CH04-06 不足；請建議可改寫的題目，或列出需教師在出題工作台新增的題目草稿（放在 reviewNotes 或另附文件，不直接進遊戲）。
   - CH07 37 題（06）：每題給 \`section\`（CH07-01-01 或 CH07-01-02）；超出範圍者 \`recommendation: "reject"\` 並在 reviewNotes 寫 out-of-scope。
   - 圖形（07）：確認候選 SVG，提出 \`media\`（含 alt）；不可用或洩漏答案者寫 needs-figure。
   - 測試題 18 題（02）：檢查正確性，回饋寫在另一份文件即可。
3. **你不能設定的欄位**：publish、gameStatus、publishCategory、reviewedBy、reviewedAt、allowExamUsed、confirmNotUpcomingExam、mediaConfirmed、revision。就算填了也會被匯入工具剔除——公開核准只由教師逐題決定。
4. 曾用於段考或在目前出題選單中的題目，預設禁止公開，不要建議批次解除。
5. 解析寫法：完整說明正確答案的理由，必要時列算式；用語與課本一致；不要只寫答案。
6. 欄位只能用：explanation、hint、conceptTags、section、media、answer（數值容許誤差）、recommendation、reviewNotes、notes。

## 檔案

| 檔案 | 內容 |
|---|---|
| 01 | MVP 實作報告 |
| 02 | 18 題測試題（JSON＋閱讀版） |
| 03 | CH04 可轉換 ${ch04Review.questions.length} 題（遊戲格式） |
| 04 | CH04 各節點知識點、題量、缺口 |
| 05 | 第一季缺解析 ${noEx.length} 題（ID、題幹、選項、答案） |
| 06 | CH07 待分類 ${c7.length} 題（完整原題資料） |
| 07 | 圖形對應 ${figItems.length} 題候選清單＋30 張 SVG 原檔 |
| 08 | JSON Schema（題庫檔、overlay、補充檔）與資料契約 |
| 09 | 目前使用的 overlay |
| 10 | 交回範例、教師核准 CSV 範例、匯入方式 |

## 交回後的匯入方式（由教師／Claude 執行）

\`\`\`bash
# 1) 預覽（不寫入）
node scripts/bank/merge-overlay-patch.mjs --bank "<07_題庫與出題系統>/題庫_經濟學上.json" \\
  --overlay "<07_題庫與出題系統>/遊戲專用題庫/econoria-overlay.json" --patch chatgpt-patch.json
# 2) 確認後寫入（自動備份 overlay，記錄 overlay-changelog.md）
...同上 --apply
# 3) 教師逐題核准（CSV 或 author=teacher 的 patch）
node scripts/bank/merge-overlay-patch.mjs --bank ... --overlay ... --teacher-csv approvals.csv --apply
# 4) 重新轉換，產生遊戲題目與報告
node scripts/bank/convert-bank.mjs --bank ... --overlay ... --report-out "<遊戲專用題庫>/報告"
\`\`\`

- 有任何拒絕項目時不會寫入（可加 \`--allow-partial\`）。
- 公開到學生端需同時具備：publish=student、gameStatus=published、publishCategory（practice／public-past-exam／school-exam-finished）、reviewedBy、reviewedAt；段考／選單題另需逐題 allowExamUsed／confirmNotUpcomingExam。
`);
console.log('協作包完成：' + OUT);
