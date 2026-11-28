#!/usr/bin/env node
/**
 * 產生「私人教師題庫審核中心」（本機工具，不部署、不進學生版）。
 *   node scripts/bank/build-review-center.mjs --bank <題庫_經濟學上.json> --overlay <overlay> --game-questions <game-only>
 *        [--review private/review/questions] [--out private/review-center]
 * 輸出：<out>/index.html、app.js、style.css、START-review-center.bat、使用說明.txt、data/review-data.js、assets/economics/*.svg
 * 直接雙擊 index.html 就能用（不需要伺服器）；審核進度自動存在瀏覽器，並可匯出／匯入進度檔。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const BANK = arg('bank'), OVERLAY = arg('overlay'), GQ = arg('game-questions');
const REVIEW = arg('review', 'private/review/questions'), OUT = arg('out', 'private/review-center');
const TEMPLATE = arg('template', 'tools/review-center'), ASSETS = arg('assets', 'public');
if (!BANK || !OVERLAY || !GQ) { console.error('需要 --bank、--overlay、--game-questions'); process.exit(2); }

const bankRaw = readFileSync(BANK);
const bank = JSON.parse(bankRaw.toString('utf8'));
const byId = new Map(bank.items.map((it) => [it.id, it]));
const sel = new Set(bank.meta?.current?.sel ?? []);
const ov = JSON.parse(readFileSync(OVERLAY, 'utf8')).items ?? {};
const gq = JSON.parse(readFileSync(GQ, 'utf8')).items ?? [];
const season = JSON.parse(readFileSync('public/data/seasons/season-01.json', 'utf8'));
const lex = JSON.parse(readFileSync('public/data/lexicon.json', 'utf8'));
const questions = readdirSync(REVIEW).filter((f) => f.endsWith('.json')).sort().flatMap((f) => JSON.parse(readFileSync(join(REVIEW, f), 'utf8')).questions);

const nodeOf = (sec) => season.nodes.find((n) => n.id === sec || (Array.isArray(season.sectionWhitelist?.[n.id]) && season.sectionWhitelist[n.id].includes(sec)))?.id ?? sec;
const letters = 'ABCDEFGH';
const items = questions.map((q) => {
  const isGame = q.origin?.source === 'game-only';
  const g = isGame ? gq.find((x) => x.question?.id === q.id) : null;
  const o = isGame ? g : ov[q.id] ?? {};
  const origId = isGame ? g?.derivedFrom : q.id;
  const b = origId ? byId.get(origId) : null;
  const node = nodeOf(q.section);
  return {
    id: q.id, chapter: q.chapter, node, trial: lex.trials?.[node]?.zh ?? node, region: lex.regions?.[q.chapter]?.zh ?? q.chapter,
    type: q.type, difficulty: q.difficulty, revision: q.revision, contentHash: q.contentHash,
    source: isGame ? (origId ? `遊戲專用變式（衍生自主題庫 ${origId}）` : '遊戲專用新增題') : `主題庫 ${q.id}${b?.src ? `｜${b.src}` : ''}`,
    isGameOnly: isGame, derivedFrom: isGame ? (origId ?? null) : null,
    protection: { usedInExam: (b?.used ?? []).length > 0, used: b?.used ?? [], inUpcomingSelection: !!b && sel.has(b.id) },
    conceptTags: q.conceptTags ?? [], textFormat: q.textFormat ?? 'plain',
    game: { stem: q.stem, options: q.options ?? null, answer: q.answer, explanation: q.explanation, hint: q.hint ?? '', media: q.media ?? [], table: q.table ?? null },
    explanationSource: isGame ? 'game-only' : (q.explanationSource ?? 'bank'),
    original: b ? { id: b.id, stem: b.stem, options: (b.opts ?? []).map((t, i) => `(${letters[i]}) ${t}`), answer: b.ans, explanation: b.ex ?? '', section: b.sec, type: b.type } : null,
    originalHasExplanation: !!(b?.ex && String(b.ex).replace(/<[^>]*>/g, '').trim()),
    overlay: { publish: o?.publish ?? 'hold', gameStatus: o?.gameStatus ?? 'draft', publishCategory: o?.publishCategory ?? '', reviewedBy: o?.reviewedBy ?? '', reviewedAt: o?.reviewedAt ?? '', approvedHash: o?.approvedHash ?? '',
      approvedCurrent: o?.publish === 'student' && o?.approvedHash === q.contentHash },
    chatgptNotes: o?.reviewNotes ?? o?.notes ?? '',
  };
});
const media = [...new Set(items.flatMap((it) => it.game.media.map((m) => m.src)))];
const datasetId = createHash('sha256').update(items.map((i) => i.id + i.contentHash).join('|')).digest('hex').slice(0, 12);
const data = {
  tool: 'ECONORIA 私人教師題庫審核中心', schema: 1, generatedAt: new Date().toISOString(), datasetId,
  bankFile: BANK.split(/[\\/]/).pop(), bankSha256: createHash('sha256').update(bankRaw).digest('hex'),
  seasonId: season.id, chapters: season.regions.map((r) => ({ id: r.chapter, name: lex.regions?.[r.chapter]?.zh ?? r.chapter })),
  nodes: season.nodes.map((n) => ({ id: n.id, chapter: n.chapter, name: lex.trials?.[n.id]?.zh ?? n.id })),
  publishCategories: [['practice', '一般練習'], ['public-past-exam', '公開歷屆試題'], ['school-exam-finished', '已考完的校內試題']],
  items,
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'data'), { recursive: true });
for (const f of ['index.html', 'app.js', 'style.css', 'START-review-center.bat', '使用說明.txt']) copyFileSync(join(TEMPLATE, f), join(OUT, f));
// 資料以 JS 載入（file:// 可直接開啟；不需要伺服器）
writeFileSync(join(OUT, 'data/review-data.js'), '/* 私人資料：含未核准題目，請勿上傳或公開 */\nwindow.ECONORIA_REVIEW_DATA = ' + JSON.stringify(data) + ';\n');
let copied = 0;
for (const src of media) {
  const from = join(ASSETS, src);
  if (!existsSync(from)) { console.warn('找不到圖形：' + src); continue; }
  mkdirSync(dirname(join(OUT, src)), { recursive: true }); copyFileSync(from, join(OUT, src)); copied++;
}
console.log(`審核中心：${items.length} 題、圖形 ${copied} 張、資料集 ${datasetId} → ${OUT}`);
