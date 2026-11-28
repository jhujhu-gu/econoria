#!/usr/bin/env node
/**
 * 匯出 ChatGPT 私人協作包（不重構題庫系統，只收集現有資料）。
 *   node scripts/bank/export-chatgpt-review-pack.mjs --bank <題庫_經濟學上.json> --overlay <overlay> --game-questions <game-only>
 *        [--review private/review/questions] [--specs <01_開發規格>] [--reports <資料夾>…] [--version MVP-04.1] [--out <輸出資料夾>]
 * 產出：<out>/ECONORIA_<版本>_ChatGPT_review_private_<日期>.zip（舊版保留，不覆蓋）
 * 禁止納入：firebase-config、金鑰／憑證、非候選的受保護段考題、node_modules、程式備份。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync, statSync, rmSync } from 'node:fs';
import { join, dirname, basename, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const args = (k) => argv.flatMap((a, i) => (a === '--' + k ? [argv[i + 1]] : []));
const BANK = arg('bank'), OVERLAY = arg('overlay'), GQ = arg('game-questions');
const REVIEW = arg('review', 'private/review/questions'), SPECS = arg('specs'), VERSION = arg('version', 'MVP-04.1');
const OUT = arg('out', 'private/chatgpt-pack');
const REPORTS = args('reports');
if (!BANK || !OVERLAY || !GQ) { console.error('需要 --bank、--overlay、--game-questions'); process.exit(2); }
const stamp = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ''); // 台北日期
const NAME = `ECONORIA_${VERSION}_ChatGPT_review_private_${stamp}`;
const W = join(OUT, NAME);
rmSync(W, { recursive: true, force: true }); mkdirSync(W, { recursive: true });
const put = (rel, content) => { const p = join(W, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, content); };
const cp = (from, rel) => { if (!existsSync(from)) { console.warn('略過（不存在）：' + from); return false; } const p = join(W, rel); mkdirSync(dirname(p), { recursive: true }); copyFileSync(from, p); return true; };
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const plain = (s) => String(s ?? '').replace(/<\/t[dh]>/g, ' | ').replace(/<\/tr>/g, ' / ').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

const bank = JSON.parse(readFileSync(BANK, 'utf8'));
const bankSha = createHash('sha256').update(readFileSync(BANK)).digest('hex');
const byId = new Map(bank.items.map((it) => [it.id, it]));
const sel = new Set(bank.meta?.current?.sel ?? []);
const ov = JSON.parse(readFileSync(OVERLAY, 'utf8'));
const gq = JSON.parse(readFileSync(GQ, 'utf8'));
const season = JSON.parse(readFileSync('public/data/seasons/season-01.json', 'utf8'));
const lex = JSON.parse(readFileSync('public/data/lexicon.json', 'utf8'));
const rewards = JSON.parse(readFileSync('public/data/config/rewards.json', 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const questions = readdirSync(REVIEW).filter((f) => f.endsWith('.json')).sort().flatMap((f) => JSON.parse(readFileSync(join(REVIEW, f), 'utf8')).questions);
const nodeOf = (sec) => season.nodes.find((n) => n.id === sec || (Array.isArray(season.sectionWhitelist?.[n.id]) && season.sectionWhitelist[n.id].includes(sec)))?.id ?? sec;

// 3–4. 全部第一季私人候選題（完整內容）
const cands = questions.map((q) => {
  const isGame = q.origin?.source === 'game-only';
  const g = isGame ? gq.items.find((x) => x.question?.id === q.id) : null;
  const o = isGame ? g : ov.items[q.id] ?? {};
  const b = byId.get(isGame ? g?.derivedFrom : q.id);
  const node = nodeOf(q.section);
  return {
    id: q.id, chapter: q.chapter, node, trial: lex.trials?.[node]?.zh ?? '', type: q.type, difficulty: q.difficulty, revision: q.revision, contentHash: q.contentHash,
    source: isGame ? { kind: 'game-only', derivedFrom: g?.derivedFrom ?? null } : { kind: 'master-bank', id: q.id, ref: b?.src ?? null },
    protection: { usedInExam: (b?.used ?? []).length > 0, usedIn: b?.used ?? [], inCurrentSelection: !!b && sel.has(b.id) },
    conceptTags: q.conceptTags, textFormat: q.textFormat ?? 'plain',
    stem: q.stem, options: q.options ?? null, answer: q.answer, table: q.table ?? null, media: q.media ?? [],
    gameExplanation: q.explanation, explanationSource: isGame ? 'game-only' : (q.explanationSource ?? 'bank'), hint: q.hint ?? '',
    originalExplanation: b ? (b.ex ?? '') : null, originalStem: b && isGame ? b.stem : undefined,
    approval: { publish: o?.publish ?? 'hold', gameStatus: o?.gameStatus ?? 'draft', publishCategory: o?.publishCategory ?? null, reviewedBy: o?.reviewedBy ?? null, reviewedAt: o?.reviewedAt ?? null },
    recommendation: o?.recommendation ?? null, chatgptNotes: o?.reviewNotes ?? o?.notes ?? '',
  };
});
put('03_題目/S01_candidates_full.json', JSON.stringify({ generatedAt: new Date().toISOString(), count: cands.length, note: '第一季私人候選題完整內容（未核准，私人）。只含候選題；非候選的主題庫題目（含受保護段考題）不在此包。', items: cands }, null, 1));
const mdQ = ['# 第一季私人候選題（可讀版）', '', `共 ${cands.length} 題。完整欄位見 S01_candidates_full.json。`, ''];
for (const n of season.nodes) {
  const list = cands.filter((c) => c.node === n.id);
  mdQ.push(`## ${n.id} ${lex.trials?.[n.id]?.zh ?? ''}（${list.length} 題）`, '');
  for (const c of list) {
    mdQ.push(`### ${c.id}｜${c.type}｜觀念：${c.conceptTags.join('、')}${c.protection.usedInExam || c.protection.inCurrentSelection ? '｜⚠ 評量保護' : ''}`, '', plain(c.stem), '',
      ...(c.options ?? []).map((o) => `- (${o.id.toUpperCase()}) ${plain(o.text)}`),
      '', `答案：${c.answer.kind === 'option' ? c.answer.optionId.toUpperCase() : `${c.answer.value}${c.answer.unit ?? ''}（誤差 ${c.answer.tolerance}）`}`,
      ...(c.media.length ? [`圖形：${c.media.map((m) => m.src).join('、')}`] : []),
      `遊戲解析（${c.explanationSource}）：${plain(c.gameExplanation)}`, `原始解析：${c.originalExplanation == null ? '（無原題）' : plain(c.originalExplanation) || '（原題無解析）'}`, `提示：${c.hint || '（無）'}`, '');
  }
}
put('03_題目/S01_candidates_readable.md', mdQ.join('\n'));

// 5–6. 記憶修復缺口（完整題目）＋嚴格配對結果
mkdirSync(join(W, '05_記憶修復'), { recursive: true });
execFileSync(process.execPath, ['scripts/bank/repair-variant-check.ts', REVIEW, join(W, '05_記憶修復/repair-variant-check.md'), join(W, '05_記憶修復/repair-gaps.json')].map(String), { stdio: 'ignore', env: process.env });

// 7–8. overlay、game-only
cp(OVERLAY, '07_遊戲專用題庫/econoria-overlay.json');
cp(GQ, '07_遊戲專用題庫/game-only-questions.json');

// 9. Schema 與資料契約
for (const f of existsSync('docs/schemas') ? readdirSync('docs/schemas') : []) cp(join('docs/schemas', f), '09_資料契約/schemas/' + f);
cp('docs/DATA_CONTRACT.md', '09_資料契約/DATA_CONTRACT.md');
put('09_資料契約/MERGE_PATCH_CONTRACT.md', [
  '# merge-overlay-patch.mjs 資料契約（ChatGPT 交回檔案的格式）', '',
  '一律依「題目 ID」合併。主題庫永遠唯讀；工具預設只預覽，教師確認後才 --apply（寫入前自動備份）。任何一筆被拒絕時整份不寫入。', '',
  '```json', JSON.stringify({ patchVersion: 1, author: 'chatgpt', createdAt: 'YYYY-MM-DD', description: '說明', items: { '<主題庫題目ID>': { explanation: '原題無解析時補寫', explanationOverride: '原題有解析、遊戲端改用新解析時', hint: '提示', conceptTags: ['觀念標籤'], section: 'CH06-02', media: [{ kind: 'svg', src: 'assets/economics/ch06/xxx.svg', alt: '圖形說明' }], answer: { kind: 'numeric', value: 6, tolerance: 0 }, recommendation: 'approve|revise|reject|defer|needs-figure|needs-split', reviewNotes: '審題意見' } }, gameQuestions: { add: [{ derivedFrom: '<主題庫ID 或 null>', recommendation: 'approve', notes: '說明', question: { id: 'CH06-NEW-004', chapter: 'CH06', section: 'CH06-02', conceptTags: ['邊際收益'], type: 'single_choice', difficulty: 2, stem: '題幹', options: [{ id: 'a', text: '…' }], answer: { kind: 'option', optionId: 'a' }, explanation: '解析', hint: '提示' } }], edit: { '<遊戲專用題ID>': { stem: '…', options: [{ id: 'a', text: '…' }], explanation: '…', hint: '…', conceptTags: ['…'] } } } }, null, 1), '```', '',
  '規則：',
  '- author=chatgpt 只能提供內容欄位；publish、gameStatus、reviewedBy、reviewedAt、publishCategory、approvedHash 等核准欄位一律剔除（只有教師能核准）。',
  '- 主題庫題目的題幹／選項不能直接改：請用 gameQuestions.add 建立「衍生變式」（derivedFrom＝原題 ID），會繼承原題的評量保護。',
  '- 遊戲專用題（game-only）的內容修改用 gameQuestions.edit。新增題一律從「待審核」開始。',
  '- 任何實質內容修改都會讓該題核准失效、版本＋1（核准綁定題目內容指紋 contentHash）。',
  '- section 必須在第一季白名單（CH03-03 至 CH07-01-02）；media 的 SVG 必須存在於 assets/economics/。',
  '- 觀念標籤：記憶修復採嚴格配對，變化題必須與原題共用至少一個觀念標籤；同一觀念請使用完全相同的標籤文字。', '',
].join('\n'));

// 10. 正式經濟學 SVG 與素材索引
const svgs = walk('public/assets/economics').filter((f) => f.endsWith('.svg'));
for (const f of svgs) cp(f, '10_素材/' + relative('public', f).replace(/\\/g, '/'));
cp('docs/ASSET_MAP.md', '10_素材/ASSET_MAP.md');
const usage = {};
for (const c of cands) for (const m of c.media) (usage[m.src] ??= []).push(c.id);
put('10_素材/svg-index.json', JSON.stringify(svgs.map((f) => { const src = relative('public', f).replace(/\\/g, '/'); return { src, bytes: statSync(f).size, usedBy: usage[src] ?? [] }; }), null, 1));

// 11. 課程地圖與教材範圍
if (SPECS) for (const f of ['CURRICULUM_MAP.md', 'SEASON_01_DESIGN.md', 'QUESTION_BANK_SCHEMA.md', 'WORLD_LORE_AND_NAMING_V1.1.md', 'AI_COLLABORATION_WORKFLOW.md']) cp(join(SPECS, f), '11_課程與規格/' + f);
cp('public/data/seasons/season-01.json', '11_課程與規格/season-01.json');
cp('public/data/lexicon.json', '11_課程與規格/lexicon.json');
cp('public/data/config/rewards.json', '11_課程與規格/rewards.json');

// 12. 開發報告、測試結果、待決事項
for (const r of REPORTS) {
  if (!existsSync(r)) continue;
  for (const f of statSync(r).isDirectory() ? walk(r) : [r]) if (/\.(md|json|txt|csv)$/.test(f) && !/review-data|overlay\.backup/.test(f)) cp(f, '12_報告/' + basename(f));
}

// 1–2. 目錄索引、版本資訊
put('01_PROJECT_INDEX.md', [
  '# ECONORIA 專案目錄與重要檔案索引', '', `產生：${new Date().toISOString()}｜版本 ${VERSION}（package ${pkg.version}）`, '',
  '正式開發位置：`D:\\ECONORIA 艾可諾亞`（教師電腦）。', '',
  '| 位置 | 內容 |', '|---|---|',
  '| 01_開發規格\\ | 規格：MASTER_PLAN、CURRICULUM_MAP、SEASON_01_DESIGN、WORLD_LORE_AND_NAMING_V1.1、S01_STORY、AI_COLLABORATION_WORKFLOW |',
  '| 04_正式遊戲素材\\ | 正式美術與經濟學 SVG（manifest 核對） |',
  '| 05_程式與版本備份\\ | 各版教師測試版與原始碼 zip（MVP-02、03、04、04.1…，不覆蓋） |',
  '| 06_測試與修改紀錄\\<版本>\\ | 開發報告、測試結果、截圖 |',
  '| 07_題庫與出題系統\\題庫_經濟學上.json | 主題庫（唯讀，不在本包） |',
  '| 07_題庫與出題系統\\遊戲專用題庫\\econoria-overlay.json | 遊戲端對照：解析、提示、觀念、核准狀態（本包 07_遊戲專用題庫） |',
  '| 07_題庫與出題系統\\遊戲專用題庫\\game-only-questions.json | 遊戲專用新增題與衍生變式 |',
  '| 07_題庫與出題系統\\遊戲專用題庫\\MVP-04.1_審核中心\\ | 私人教師題庫審核中心 |',
  '| 07_題庫與出題系統\\遊戲專用題庫\\ChatGPT_協作交接\\ | 本協作包歷次版本 |',
  '| Google Drive：ECONORIA_AI協作／01_Claude給ChatGPT、02_ChatGPT給Claude | 雲端交接區 |', '',
  '程式（原始碼 zip 內）：src/（引擎、存檔、畫面）、public/data/（世界、賽季、設定、劇情、題目）、scripts/bank/（題庫工具）、tests/。', ''].join('\n'));
put('02_VERSION_AND_PROGRESS.md', [
  `# 版本資訊與開發進度（${VERSION}）`, '',
  `- 產生時間：${new Date().toISOString()}`, `- 程式版本：${pkg.version}`,
  `- 主題庫：${basename(BANK)}，${bank.items.length} 題，SHA-256 ${bankSha.slice(0, 16)}…（唯讀，未修改）`,
  `- 第一季候選：${cands.length} 題（學生端公開 ${cands.filter((c) => c.approval.publish === 'student').length} 題）`,
  `- 記憶修復配對：${rewards.repair.variantMatch}（嚴格）`, '',
  '## 已完成', '', '- 第一季五區、18 個知識試煉、區域守護者、諾維斯最終試煉、劇情、冒險補給商店（MVP-04）',
  '- MVP-04.1：教師審核中心、核准與題目版本綁定、區域記憶碎片與第一季通關成就、嚴格配對、c6_069 變式、斜率用語修正',
  '- MVP-04.2：教師試玩 Batch 01 修正（是非題正式圖示、移除多餘勾叉、導師的提點文字、邊際量計算解析完整呈現 ÷ 變化量）', '',
  '## 尚未完成', '', '- 教師逐題核准（目前學生端 0 題）', '- 記憶修復缺口補題（見 05_記憶修復）', '- 水與鑽石、CH03-QA-G002（等待教材小節確認）', '- Vite 正式建置、實體手機測試、正式部署', ''].join('\n'));

// 13. README_FOR_CHATGPT
const gaps = JSON.parse(readFileSync(join(W, '05_記憶修復/repair-gaps.json'), 'utf8'));
put('README_FOR_CHATGPT.md', [
  `# ECONORIA ${VERSION} ChatGPT 協作包（私人）`, '',
  '> 私人資料：含尚未核准的題目。不可放入公開網站、公開 GitHub 或分享連結。', '',
  '## 這次需要 ChatGPT 協助的工作', '',
  `1. **記憶修復缺口（最重要）**：嚴格配對下有 ${gaps.stat.strict.insufficient} 題找不到 2 道「同觀念」的變化題，另列出 MVP-04 標記的 16 題。請讀 \`05_記憶修復/repair-gaps.json\`（每題有完整題幹、選項、答案、解析、目前配到的變式、同節點同觀念候選），逐題判斷：`,
  '   - 現有題目其實是同一教學核心 → 提出觀念標籤修正（patch.items[ID].conceptTags 或 gameQuestions.edit）。',
  '   - 確實不足 → 新增同觀念變式（patch.gameQuestions.add），每題至少補到 2 道。',
  '   - 請說明判斷理由；不要只改標籤湊數。',
  '2. **用語**：全季解析須精確區分「切線斜率」（MP、MC、MR）與「原點至○○線上各點連線的斜率」（AP、AC、AR）。邊際量計算一律寫出分母：MU＝ΔTU÷ΔQ、MP＝ΔTP÷ΔL、MC＝ΔTC÷ΔQ＝ΔTVC÷ΔQ、MR＝ΔTR÷ΔQ（變化量為 1 也要寫）。新補的變化題請遵守；掃描結果見 12_報告/slope-scan.md、marginal-scan.after.md。',
  '3. **暫緩項目不要自行定案**：「水與鑽石價值矛盾」與 CH03-QA-G002（等待教材小節確認）。', '',
  '## 交回方式', '',
  '- 依 `09_資料契約/MERGE_PATCH_CONTRACT.md` 產生一份 patch JSON（author=chatgpt），檔名標註版本與日期，例如 `ChatGPT_patch_repair-gaps_MVP-04.1_YYYYMMDD.json`，另附一份說明 md。',
  '- 上傳到 Google Drive「ECONORIA_AI協作／02_ChatGPT給Claude」。不要覆蓋舊檔。',
  '- 不要提供核准欄位（publish、gameStatus、reviewedBy…）；核准只由教師在審核中心進行。', '',
  '## 包內目錄', '',
  '| 編號 | 內容 |', '|---|---|',
  '| 01 | 專案目錄與重要檔案索引 |', '| 02 | 版本資訊與開發進度 |',
  '| 03_題目 | 全部第一季候選題完整內容（json＋可讀版 md） |',
  '| 05_記憶修復 | 缺口完整資料（repair-gaps.json）與嚴格配對結果（md） |',
  '| 07_遊戲專用題庫 | econoria-overlay.json、game-only-questions.json |',
  '| 09_資料契約 | JSON Schema、DATA_CONTRACT、merge-overlay-patch 契約 |',
  '| 10_素材 | 30 張正式經濟學 SVG、svg-index（哪些題目使用）、ASSET_MAP |',
  '| 11_課程與規格 | 課程地圖、第一季設計、題庫 schema、命名、season／lexicon／rewards 設定 |',
  '| 12_報告 | 開發報告、測試結果、待決事項、用語掃描 |',
  '| MANIFEST.json | 版本、產生時間、每個檔案的 SHA-256 |', '',
  '## 不在本包', '', '- 主題庫原檔（題庫_經濟學上.json，唯讀；候選題的原題內容已放在 03_題目）', '- 非候選的受保護段考題、Firebase 設定、帳號與金鑰、程式原始碼備份', ''].join('\n'));

// 安全檢查：不得含憑證或 Firebase 設定
const files = walk(W);
const bad = [];
for (const f of files) {
  if (/firebase-config|service-account|adminsdk|\.env|\.pem$|\.key$|node_modules/i.test(f)) bad.push('不允許的檔案：' + f);
  if (/\.(json|md|txt|csv|js)$/.test(f)) {
    const t = readFileSync(f, 'utf8');
    if (/"private_key"|BEGIN (RSA )?PRIVATE KEY|AIza[0-9A-Za-z_-]{20,}|"apiKey"\s*:/.test(t)) bad.push('疑似憑證：' + f);
  }
}
// 非候選的主題庫題目不得出現（以題幹抽查：受保護且非候選）
const candIds = new Set(cands.flatMap((c) => [c.id, c.source.derivedFrom].filter(Boolean)));
const protectedOthers = bank.items.filter((b) => !candIds.has(b.id) && ((b.used ?? []).length || sel.has(b.id)));
const allText = files.filter((f) => /\.(json|md)$/.test(f) && !/repair-gaps|svg-index/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
for (const b of protectedOthers) { const s = plain(b.stem).slice(0, 24); if (s.length > 12 && allText.includes(s)) bad.push(`疑似包含非候選的受保護題：${b.id}`); }
if (bad.length) { console.error('安全檢查失敗：\n' + bad.join('\n')); process.exit(1); }

// 14. MANIFEST
const manifest = { name: NAME, version: VERSION, appVersion: pkg.version, generatedAt: new Date().toISOString(), seasonId: season.id, candidateCount: cands.length,
  masterBank: { file: basename(BANK), sha256: bankSha, included: false }, private: true,
  files: walk(W).map((f) => ({ path: relative(W, f).replace(/\\/g, '/'), bytes: statSync(f).size, sha256: createHash('sha256').update(readFileSync(f)).digest('hex') })) };
put('MANIFEST.json', JSON.stringify(manifest, null, 1));

// 壓縮（Windows 相容：UTF-8 檔名）
const zip = join(OUT, NAME + '.zip');
if (existsSync(zip)) { console.error('同名協作包已存在（不覆蓋）：' + zip); process.exit(1); }
execFileSync('python3', ['-I', 'scripts/winzip.py', W, zip, NAME], { stdio: 'ignore' });
console.log(JSON.stringify({ zip, files: manifest.files.length, candidates: cands.length, strictGaps: gaps.stat.strict.insufficient }));
