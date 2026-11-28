#!/usr/bin/env node
/**
 * ECONORIA 題庫轉換工具：主題庫（出題工作台格式）→ ECONORIA 題目 JSON
 *
 * 原則
 * - 主題庫唯讀：本工具只讀取 題庫_經濟學上.json，絕不寫回或覆蓋。
 * - 保留原題 id、題幹、選項、答案、解析、章節、小節等既有欄位；遊戲專用欄位放在 overlay（預設 private/bank/econoria-overlay.json；建議正本存於私人專案 07_題庫與出題系統/遊戲專用題庫/）。
 * - 只匯入第一季範圍（season-01.json 的節點與子節白名單）。
 * - 圖形：只採用 overlay 中 mediaConfirmed=true 的對應；報告僅「建議」候選 SVG，不自動替換。
 * - 公開篩選：只有 overlay 明確標示 publish=student 且 gameStatus=published 的題目才會輸出到 public/（學生端）。
 *   已用於段考（used）或列在目前出題選單（meta.current.sel）的題目，另需明確解除，否則一律不公開。
 *
 * 用法（在專案根目錄）：
 *   node scripts/bank/convert-bank.mjs --bank "<題庫_經濟學上.json>" [--overlay private/bank/econoria-overlay.json]
 *        [--season public/data/seasons/season-01.json] [--public-out public/data/questions]
 *        [--review-out private/review/questions] [--report-out private/reports] [--chapters CH04]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { validateQuestion, nodeForSection } from '../../src/data/validate.ts';
import { contentHash } from '../../src/data/contentHash.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
  return acc;
}, []));
const BANK = args.bank;
if (!BANK) { console.error('需要 --bank <主題庫 JSON 路徑>'); process.exit(2); }
const OVERLAY = args.overlay ?? 'private/bank/econoria-overlay.json';
const SEASON = args.season ?? 'public/data/seasons/season-01.json';
const PUBLIC_OUT = args['public-out'] ?? 'public/data/questions';
const REVIEW_OUT = args['review-out'] ?? 'private/review/questions';
const REPORT_OUT = args['report-out'] ?? 'private/reports';
const ONLY = args.chapters ? args.chapters.split(',') : null;
const GAME_Q = args['game-questions'] ?? null; // 遊戲專用新增題（私人，不寫回主題庫）
// 候選限定：只有 overlay 明確 recommendation=approve 的題目進入審閱題池（第一季起預設開啟；--all-convertible 可關閉）
const CANDIDATES_ONLY = !process.argv.includes('--all-convertible');

const bankText = readFileSync(BANK, 'utf8');
const bankSha = createHash('sha256').update(bankText).digest('hex');
const bank = JSON.parse(bankText);
const season = JSON.parse(readFileSync(SEASON, 'utf8'));
const overlay = existsSync(OVERLAY) ? JSON.parse(readFileSync(OVERLAY, 'utf8')) : { schemaVersion: 1, items: {} };
const ov = overlay.items ?? {};
if (bank.format !== '出題系統題庫' || !Array.isArray(bank.items)) { console.error('主題庫格式不符（需 format=出題系統題庫）'); process.exit(2); }
const upcomingSel = new Set(bank.meta?.current?.sel ?? []);
// 教師決策（2026-11-28）：只允許三類題目在逐題核准後公開；不支援批次解除
const PUBLISH_CATEGORIES = ['practice', 'public-past-exam', 'school-exam-finished'];
if (overlay.defaults && Object.keys(overlay.defaults).length) console.warn('overlay.defaults 會被忽略：公開核准必須逐題設定。');

// ---------- 文字：保留原題 HTML 中的白名單標記 ----------
const ALLOWED = { sub: [], sup: [], p: [], br: [], span: ['blank'], table: ['q'], tbody: [], thead: [], tr: [], td: [], th: [], div: ['tblwrap'] };
export function sanitize(html) {
  if (html == null) return '';
  let out = '';
  let i = 0;
  const s = String(html);
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>/y;
  while (i < s.length) {
    if (s[i] === '<') {
      re.lastIndex = i;
      const m = re.exec(s);
      if (m && Object.hasOwn(ALLOWED, m[2].toLowerCase())) {
        const tag = m[2].toLowerCase();
        const cls = (/class\s*=\s*"([^"]*)"/.exec(m[3])?.[1] ?? '').split(/\s+/).filter((c) => ALLOWED[tag].includes(c));
        out += m[1] ? `</${tag}>` : `<${tag}${cls.length ? ` class="${cls.join(' ')}"` : ''}>`;
        i = re.lastIndex;
        continue;
      }
      out += '&lt;'; i++; continue;
    }
    out += s[i++];
  }
  return out;
}
const hasMarkup = (s) => /<[a-z]/.test(s);
/** 是否含白名單標記（不含 'MP < 0' 這類數學比較符號） */
const hasAllowedMarkup = (s) => { const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)[^<>]*>/g; let m; while ((m = re.exec(String(s ?? '')))) if (Object.hasOwn(ALLOWED, m[1].toLowerCase())) return true; return false; };
const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const countBlanks = (s) => (String(s).match(/class="blank"/g) ?? []).length;

// ---------- 小節對應 ----------
function mapSection(item, o) {
  if (o?.section) return { section: o.section, note: 'overlay 指定' };
  const m = /^(\d+)-(\d+)$/.exec(item.sec ?? '');
  if (!m) return { section: null, note: `原小節「${item.sec}」無法自動對應，需於 overlay 指定 section` };
  const id = `CH${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  if (id === 'CH07-01') return { section: null, note: '原小節 7-1 為容器，需於 overlay 指定 CH07-01-01 或 CH07-01-02（不得含 7-1-3 以後）' };
  return { section: id, note: null };
}

// ---------- 圖形判斷與候選 ----------
const FIG_RE = /如圖|右圖|左圖|下圖|上圖|附圖|原圖|圖中|見圖|圖示/;
const SVG_HINTS = [
  [/社會福利|總剩餘/, ['ch04/social-welfare.svg', 'ch04/surplus-quiz.svg']],
  [/生產者剩餘/, ['ch04/producer-surplus.svg', 'ch04/surplus-quiz.svg']],
  [/報酬遞增|報酬遞減|負報酬|報酬三階段/, ['ch04/returns-stages.svg', 'ch04/production-full.svg']],
  [/第[一二三ⅠⅡⅢ]階段|生產三階段|合理生產/, ['ch04/production-stages.svg', 'ch04/production-full.svg']],
  [/TP|AP|MP|總產量|平均產量|邊際產量|反曲點/, ['ch04/production-full.svg', 'ch04/production-blank.svg']],
  [/水與鑽石|價值矛盾|鑽石/, ['ch03/water-diamond.svg', 'ch03/water-diamond-quiz.svg']],
  [/消費者剩餘/, ['ch03/consumer-surplus.svg', 'ch03/consumer-surplus-quiz.svg']],
  [/外部經濟|外部不經濟/, ['ch05/external-economies.svg']],
  [/LAC|LTC|長期/, ['ch05/long-run-unit-cost.svg', 'ch05/long-run-total-cost.svg', 'ch05/long-run-cost-quiz.svg']],
  [/固定成本|TFC|AFC/, ['ch05/fixed-cost.svg', 'ch05/cost-correspondence.svg']],
  [/AVC|AC|MC|平均成本|邊際成本/, ['ch05/unit-cost.svg', 'ch05/cost-correspondence.svg', 'ch05/cost-quiz.svg']],
  [/TC|TVC|總成本/, ['ch05/total-cost.svg', 'ch05/cost-correspondence.svg']],
  [/超額利潤/, ['ch07/supernormal-profit.svg', 'ch07/short-run-equilibrium-quiz.svg']],
  [/正常利潤/, ['ch07/normal-profit.svg', 'ch07/short-run-equilibrium-quiz.svg']],
  [/虧損|損失/, ['ch07/economic-loss.svg', 'ch07/short-run-equilibrium-quiz.svg']],
  [/MR\s*[=＝]\s*MC|利潤最大/, ['ch07/profit-maximization.svg']],
  [/獨占|寡占|獨占性競爭|不完全競爭/, ['ch06/imperfect-competition-revenue.svg', 'ch06/revenue-comparison-quiz.svg']],
  [/完全競爭.*(TR|總收益)/, ['ch06/perfect-competition-tr.svg']],
  [/AR|MR|平均收益|邊際收益/, ['ch06/perfect-competition-ar-mr.svg', 'ch06/revenue-comparison-quiz.svg']],
  [/市場.*需求|廠商.*需求/, ['ch06/market-firm-demand.svg']],
];
function suggestSvgs(item) {
  const text = plain(item.stem) + ' ' + (item.opts ?? []).join(' ') + ' ' + plain(item.ex);
  const chapterPrefix = 'ch' + String(item.ch).replace(/^c/, '').padStart(2, '0') + '/';
  const out = [];
  for (const [re, files] of SVG_HINTS) if (re.test(text)) for (const f of files) if (!out.includes(f)) out.push(f);
  // 同章優先
  return out.sort((a, b) => (b.startsWith(chapterPrefix) ? 1 : 0) - (a.startsWith(chapterPrefix) ? 1 : 0)).slice(0, 4).map((f) => 'assets/economics/' + f);
}

// ---------- 答案轉換 ----------
function parseSingleNumber(ans) {
  const s = String(ans).trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[．]/g, '.').replace(/[－]/g, '-');
  const m = /^(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*(元|%|％|杯|個|單位|人|件|份|斤|公斤|次|倍)?$/.exec(s);
  if (!m) return null;
  return { value: Number(m[1].replace(/,/g, '')), unit: m[2] ?? undefined };
}

function convert(item) {
  const o = ov[item.id] ?? null;
  const reasons = [];   // 無法轉換（排除）
  const pending = [];   // 可轉換但需教師審核／補欄位
  const missing = [];   // 原題缺漏欄位
  const gameMissing = []; // 遊戲欄位待補（不阻擋）
  for (const f of ['id', 'ch', 'sec', 'type', 'stem', 'ans']) if (item[f] === undefined || item[f] === '') missing.push(f);
  if (!plain(item.ex)) missing.push('ex（解析）');

  const sec = mapSection(item, o);
  let nodeId = sec.section ? nodeForSection(season, sec.section) : null;
  if (!sec.section) reasons.push(sec.note);
  else if (!nodeId) reasons.push(`小節 ${sec.section} 不在第一季範圍`);

  let type = null, options, answer;
  // 解析來源：原題解析；原題無解析時用 overlay.explanation；教師核可的 overlay.explanationOverride 可取代原題解析（只在遊戲端，不改主題庫）
  const exText = o?.explanationOverride && plain(o.explanationOverride) ? o.explanationOverride : plain(item.ex) ? item.ex : (o?.explanation ?? '');
  const exSource = o?.explanationOverride && plain(o.explanationOverride) ? 'overlay-override' : plain(item.ex) ? 'bank' : (o?.explanation ? 'overlay' : 'none');
  // 任一欄位含白名單標記 → html-subset（全部欄位淨化並轉義）；否則保留原文為純文字
  const textFormat = [item.stem, exText, ...(item.opts ?? [])].some((t) => hasAllowedMarkup(t)) ? 'html-subset' : 'plain';
  const fmt = (t) => textFormat === 'html-subset' ? sanitize(t) : String(t ?? '');
  const stem = fmt(item.stem);
  const blanks = countBlanks(item.stem);
  if (o?.answer) answer = o.answer;
  switch (item.type) {
    case '選擇': {
      if (!Array.isArray(item.opts) || item.opts.length < 2) { reasons.push('選擇題缺選項'); break; }
      options = item.opts.map((t, i) => ({ id: 'abcdefgh'[i], text: fmt(t) }));
      const L = String(item.ans).trim().toUpperCase();
      const idx = 'ABCDEFGH'.indexOf(L);
      if (L.length !== 1 || idx < 0 || idx >= options.length) { reasons.push(`選擇題答案「${item.ans}」無法對應選項`); break; }
      answer ??= { kind: 'option', optionId: options[idx].id };
      type = 'single_choice';
      break;
    }
    case '是非': {
      options = [{ id: 't', text: '正確' }, { id: 'f', text: '錯誤' }];
      const a = String(item.ans).trim().toUpperCase();
      const map = { O: 't', '○': 't', 'Ｏ': 't', X: 'f', '×': 'f', 'Ｘ': 'f' };
      if (!map[a]) { reasons.push(`是非題答案「${item.ans}」無法辨識`); break; }
      answer ??= { kind: 'option', optionId: map[a] };
      type = 'true_false';
      break;
    }
    case '填充': case '計算': case '表格計算': {
      if (!answer) {
        const n = blanks <= 1 ? parseSingleNumber(item.ans) : null;
        if (!n) {
          reasons.push(blanks > 1 || /\(\d\)|、/.test(item.ans) ? `多格/多小題作答（${blanks || '多'} 格），V1 僅支援單一數值` : '答案非單一數值（文字填充），V1 不支援');
          break;
        }
        answer = { kind: 'numeric', value: n.value, tolerance: 0, ...(n.unit ? { unit: n.unit } : {}) };
        if (!Number.isInteger(n.value)) pending.push('小數答案：請確認容許誤差 tolerance 與四捨五入規則');
      }
      type = item.type === '表格計算' || /<table/i.test(item.stem) ? 'table' : 'numeric';
      break;
    }
    case '繪圖': reasons.push('繪圖題需互動繪圖或改寫為判讀題，V1 不支援'); break;
    case '配合': reasons.push('配合題 V1 不支援（可改寫為多道單選）'); break;
    default: reasons.push('未知題型：' + item.type);
  }

  // 圖形
  const needsFigure = FIG_RE.test(plain(item.stem));
  let media;
  if (o?.media && o.mediaConfirmed === true) media = o.media;
  const suggestions = needsFigure || item.type === '繪圖' ? suggestSvgs(item) : [];
  if (needsFigure && !media) reasons.push('題目引用圖形，尚無「已確認」的 SVG 對應（不自動替換）');
  if (media && type && type !== 'table') type = 'graph';

  if (!o?.conceptTags?.length) gameMissing.push('conceptTags');
  if (!o?.hint) gameMissing.push('hint');
  if (!plain(exText)) reasons.push('原題缺少解析（遊戲必須顯示解析；可由 overlay.explanation 補充，不改原題）');
  // 只有 approve（或尚未審題）的題目進入審閱題池；reject／defer／revise／needs-split／needs-figure 一律暫緩
  if (CANDIDATES_ONLY && !o?.recommendation) reasons.push('未列入候選（未經審題選入）');
  if (o?.recommendation && o.recommendation !== 'approve') reasons.push(`審題暫緩（${o.recommendation}）${o.reviewNotes ? '：' + o.reviewNotes : ''}`);

  const exam = { usedInExam: (item.used ?? []).length > 0, inUpcomingSelection: upcomingSel.has(item.id) };

  const q = type && answer ? {
    id: item.id,
    revision: o?.revision ?? 1,
    chapter: 'CH' + String(item.ch).replace(/^c/, '').padStart(2, '0'),
    section: sec.section,
    conceptTags: o?.conceptTags ?? [],
    type,
    difficulty: [1, 2, 3].includes(item.d) ? item.d : 1,
    stem,
    ...(options ? { options } : {}),
    answer,
    explanation: fmt(exText),
    ...(exSource !== 'bank' ? { explanationSource: exSource } : {}),
    ...(o?.hint ? { hint: o.hint } : {}),
    ...(media ? { media } : {}),
    sourceRef: item.src ?? null,
    status: o?.gameStatus ?? 'draft',
    mode: 'official',
    textFormat,
    origin: { bank: basename(BANK), id: item.id, ch: item.ch, sec: item.sec, type: item.type, d: item.d, lv: item.lv, pts: item.pts,
      ...(item.edited ? { edited: true } : {}), ...(item.conv ? { conv: true } : {}), ...(item.long ? { long: true } : {}) },
  } : null;
  if (q && !reasons.length) { const errs = validateQuestion(q); if (errs.length) reasons.push('schema 驗證失敗：' + errs.join('；')); }
  if (q) q.contentHash = contentHash(q);

  // 公開判定
  const pubBlock = [];
  // 核准與題目版本綁定：核准時記錄的指紋必須等於目前內容，否則內容已變更、需重新核准
  if (o?.publish === 'student' && q && o?.approvedHash !== q.contentHash) pubBlock.push('核准的題目版本與目前內容不同（或缺少 approvedHash），需重新核准');
  if (o?.publish !== 'student') pubBlock.push('overlay 未標示 publish=student');
  if (o?.gameStatus !== 'published') pubBlock.push('gameStatus 不是 published');
  if (exam.usedInExam && o?.allowExamUsed !== true) pubBlock.push('曾用於正式段考');
  if (exam.inUpcomingSelection && o?.confirmNotUpcomingExam !== true) pubBlock.push('列於目前出題選單（可能為即將進行的正式評量）');
  if (o?.publish === 'student' && !o?.reviewedBy) pubBlock.push('缺少 reviewedBy（審核人）');
  if (o?.publish === 'student' && !o?.reviewedAt) pubBlock.push('缺少 reviewedAt（核准日期）');
  if (o?.publish === 'student' && !PUBLISH_CATEGORIES.includes(o?.publishCategory)) pubBlock.push('publishCategory 必須為 practice／public-past-exam／school-exam-finished');
  if (exam.usedInExam) pending.push('曾用於段考');
  if (exam.inUpcomingSelection) pending.push('列於目前出題選單');

  return { item, q, nodeId, reasons, pending, missing, gameMissing, suggestions, needsFigure, exam, publicOk: !!q && !reasons.length && !pubBlock.length, pubBlock, approval: { publishCategory: o?.publishCategory, reviewedBy: o?.reviewedBy, reviewedAt: o?.reviewedAt } };
}

// ---------- 執行 ----------
const S01 = new Set(season.nodes.map((n) => n.chapter));
const results = bank.items
  .filter((it) => S01.has('CH' + String(it.ch).replace(/^c/, '').padStart(2, '0')))
  .filter((it) => !ONLY || ONLY.includes('CH' + String(it.ch).replace(/^c/, '').padStart(2, '0')))
  .map(convert);

// ---- 遊戲專用新增題：與主題庫分開管理，以相同的核准規則決定是否公開 ----
const gameOnly = [];
if (GAME_Q && existsSync(GAME_Q)) {
  const gq = JSON.parse(readFileSync(GAME_Q, 'utf8'));
  for (const it of gq.items ?? []) {
    const q0 = it.question ?? {};
    const reasons = [], pubBlock = [];
    const ch = 'c' + String(q0.chapter ?? '').replace(/^CH0?/, '');
    if (bank.items.some((b) => b.id === q0.id)) reasons.push('ID 與主題庫重複');
    if (gameOnly.some((g) => g.item.id === q0.id)) reasons.push('ID 重複');
    const nodeId = nodeForSection(season, q0.section ?? null);
    if (!nodeId) reasons.push(`小節 ${q0.section} 不在第一季範圍`);
    const q = { ...q0, mode: 'official', status: it.gameStatus ?? 'draft', textFormat: q0.textFormat ?? 'plain', origin: { source: 'game-only', file: basename(GAME_Q), ...(it.derivedFrom ? { derivedFrom: it.derivedFrom } : {}) } };
    delete q.sourceRef;
    if (it.recommendation && it.recommendation !== 'approve') reasons.push(`審題暫緩（${it.recommendation}）${it.notes ? '：' + it.notes : ''}`);
    const errs = validateQuestion(q); if (errs.length) reasons.push('schema 驗證失敗：' + errs.join('；'));
    q.contentHash = contentHash(q);
    // 衍生自主題庫的變式：繼承原題的評量保護，不得藉由改題繞過解除限制
    const src = it.derivedFrom ? bank.items.find((b) => b.id === it.derivedFrom) : null;
    if (it.derivedFrom && !src) reasons.push(`derivedFrom ${it.derivedFrom} 不在主題庫`);
    const exam = { usedInExam: (src?.used ?? []).length > 0, inUpcomingSelection: !!src && upcomingSel.has(src.id) };
    if (exam.usedInExam && it.allowExamUsed !== true) pubBlock.push(`原題 ${src.id} 曾用於正式段考`);
    if (exam.inUpcomingSelection && it.confirmNotUpcomingExam !== true) pubBlock.push(`原題 ${src.id} 列於目前出題選單`);
    if (it.publish === 'student' && it.approvedHash !== q.contentHash) pubBlock.push('核准的題目版本與目前內容不同（或缺少 approvedHash），需重新核准');
    if (it.publish !== 'student') pubBlock.push('未標示 publish=student');
    if (it.gameStatus !== 'published') pubBlock.push('gameStatus 不是 published');
    if (it.publish === 'student' && !it.reviewedBy) pubBlock.push('缺少 reviewedBy');
    if (it.publish === 'student' && !it.reviewedAt) pubBlock.push('缺少 reviewedAt');
    if (it.publish === 'student' && !PUBLISH_CATEGORIES.includes(it.publishCategory)) pubBlock.push('publishCategory 不正確');
    gameOnly.push({ item: { id: q0.id, ch, sec: q0.section, type: '遊戲新增', used: src?.used ?? [] }, q, nodeId, reasons, pending: ['遊戲專用新增題：教師逐題核准', ...(exam.usedInExam ? ['原題曾用於段考'] : []), ...(exam.inUpcomingSelection ? ['原題列於目前出題選單'] : [])], missing: [], gameMissing: [], suggestions: [], needsFigure: false,
      exam, publicOk: !reasons.length && !pubBlock.length, pubBlock, gameOnly: true, approval: { publishCategory: it.publishCategory, reviewedBy: it.reviewedBy, reviewedAt: it.reviewedAt } });
  }
}
results.push(...gameOnly.filter((g) => !ONLY || ONLY.includes(g.q.chapter)));
const outOfSeason = bank.items.length - bank.items.filter((it) => S01.has('CH' + String(it.ch).replace(/^c/, '').padStart(2, '0'))).length;

const chapters = [...new Set(results.map((r) => 'CH' + String(r.item.ch).replace(/^c/, '').padStart(2, '0')))].sort();
mkdirSync(PUBLIC_OUT, { recursive: true }); mkdirSync(REVIEW_OUT, { recursive: true }); mkdirSync(REPORT_OUT, { recursive: true });
const summary = { generatedAt: new Date().toISOString(), bankFile: basename(BANK), bankSha256: bankSha, bankItems: bank.items.length, outOfSeasonChapters: outOfSeason, chapters: {} };

for (const ch of chapters) {
  const rs = results.filter((r) => 'CH' + String(r.item.ch).replace(/^c/, '').padStart(2, '0') === ch);
  const convertible = rs.filter((r) => r.q && !r.reasons.length);
  // 公開題附上教師核准紀錄（公開類別、審核人、日期），供 check-public 驗證每題都經教師核准
  const pub = convertible.filter((r) => r.publicOk).map((r) => { const { sourceRef, ...rest } = r.q; return { ...rest, ...r.approval }; });
  const lower = ch.toLowerCase();
  // 學生端：只含核准公開題；sourceRef 移除
  writeFileSync(join(PUBLIC_OUT, `${lower}.official.json`), JSON.stringify({ schemaVersion: 1, note: `由 convert-bank.mjs 自主題庫產生；僅含 overlay 核准公開（publish=student & published）的題目。請勿手動編輯。`, questions: pub }, null, 1) + '\n');
  // 教師審閱（私人，不部署）：全部可轉換題，保留 sourceRef
  writeFileSync(join(REVIEW_OUT, `${lower}.review.json`), JSON.stringify({ schemaVersion: 1, note: '教師審閱用私人檔案，不可部署或提交公開 repo。', questions: convertible.map((r) => r.q) }, null, 1) + '\n');
  summary.chapters[ch] = {
    total: rs.length,
    convertible: convertible.length,
    public: pub.length,
    excluded: rs.length - convertible.length,
    byType: Object.fromEntries([...new Set(rs.map((r) => r.item.type))].map((t) => [t, { total: rs.filter((r) => r.item.type === t).length, convertible: convertible.filter((r) => r.item.type === t).length }])),
  };
}

// overlay 範本（教師填寫用；不覆蓋既有 overlay）
const template = { schemaVersion: 1, note: '複製需要的項目到 bank/econoria-overlay.json 後修改。publish: hold|student；gameStatus: draft|reviewed|published。', items: {} };
for (const r of results.filter((r) => r.q && !r.reasons.length || r.needsFigure || /7-1|、/.test(r.item.sec))) {
  template.items[r.item.id] = { publish: 'hold', gameStatus: 'draft', ...(r.q ? {} : {}), section: r.q?.section ?? null, conceptTags: [], hint: '',
    ...(r.needsFigure ? { media: r.suggestions.slice(0, 1).map((src) => ({ kind: 'svg', src, alt: '' })), mediaConfirmed: false } : {}),
    reviewedBy: '', notes: '' };
}
writeFileSync(join(REPORT_OUT, 'overlay-template.json'), JSON.stringify(template, null, 1) + '\n');

// ---------- 報告 ----------
const reasonCount = {};
for (const r of results) for (const x of r.reasons) { const k = x.replace(/「.*?」/g, '「…」').replace(/（\d+ 格）|（多 格）/, ''); reasonCount[k] = (reasonCount[k] ?? 0) + 1; }
const L = [];
L.push('# 題庫轉換報告（主題庫 → ECONORIA）', '');
L.push(`- 產生時間：${summary.generatedAt}`);
L.push(`- 主題庫：${summary.bankFile}（${summary.bankItems} 題，SHA-256 ${bankSha.slice(0, 16)}…；唯讀，未修改）`);
L.push(`- overlay：${existsSync(OVERLAY) ? OVERLAY : '（不存在，全部視為未核准）'}，${Object.keys(ov).length} 筆`);
L.push(`- 第一季範圍外章節題數：${outOfSeason}`, '');
L.push('## 數量總表', '', '| 章 | 題數 | 可轉換（審閱檔） | 已核准公開（學生端） | 排除 |', '|---|---:|---:|---:|---:|');
for (const ch of chapters) { const c = summary.chapters[ch]; L.push(`| ${ch} | ${c.total} | ${c.convertible} | ${c.public} | ${c.excluded} |`); }
const tot = (k) => chapters.reduce((a, ch) => a + summary.chapters[ch][k], 0);
L.push(`| 合計 | ${tot('total')} | ${tot('convertible')} | ${tot('public')} | ${tot('excluded')} |`, '');
L.push('## 依題型（可轉換／總數）', '');
for (const ch of chapters) L.push(`- ${ch}：` + Object.entries(summary.chapters[ch].byType).map(([t, v]) => `${t} ${v.convertible}/${v.total}`).join('、'));
L.push('', '## 排除原因統計', '', '| 原因 | 題數 |', '|---|---:|');
for (const [k, v] of Object.entries(reasonCount).sort((a, b) => b[1] - a[1])) L.push(`| ${k} | ${v} |`);
L.push('', '## 原題缺漏欄位', '');
const miss = results.filter((r) => r.missing.length);
L.push(miss.length ? miss.map((r) => `- ${r.item.id}（${r.item.sec} ${r.item.type}）：${r.missing.join('、')}`).join('\n') : '- 無');
L.push('', '## 公開安全篩選', '');
L.push(`- 曾用於正式段考（used 非空）：${results.filter((r) => r.exam.usedInExam).length} 題 → 預設不公開`);
L.push(`- 列於目前出題選單 meta.current.sel：${results.filter((r) => r.exam.inUpcomingSelection).length} 題 → 預設不公開`);
L.push(`- 目前核准公開：${tot('public')} 題（需 overlay：publish=student、gameStatus=published、reviewedBy）`);
L.push('', '## 待審核題目（可轉換，尚未核准公開）', '');
for (const ch of chapters) {
  const rs = results.filter((r) => r.q && !r.reasons.length && !r.publicOk && r.q.chapter === ch);
  if (!rs.length) continue;
  L.push(`### ${ch}（${rs.length} 題）`, '', '| ID | 節點 | 題型 | 待辦 |', '|---|---|---|---|');
  for (const r of rs) L.push(`| ${r.item.id} | ${r.nodeId} | ${r.q.type} | ${[...new Set([...r.pending, ...r.gameMissing.map((g) => '補 ' + g)])].join('；')} |`);
  L.push('');
}
L.push('## 圖形對應需求（只列建議，未自動套用）', '', '| ID | 小節 | 題型 | 題幹摘要 | 候選 SVG |', '|---|---|---|---|---|');
for (const r of results.filter((r) => r.needsFigure || r.item.type === '繪圖')) {
  L.push(`| ${r.item.id} | ${r.item.sec} | ${r.item.type} | ${plain(r.item.stem).slice(0, 36).replace(/\|/g, '／')}… | ${r.suggestions.map((s) => s.replace('assets/economics/', '')).join('<br>') || '（無候選，需新繪）'} |`);
}
L.push('', '## 遊戲專用新增題（私人題源，不寫回主題庫）', '');
L.push(gameOnly.length ? ['| ID | 節點 | 衍生自 | 狀態 |', '|---|---|---|---|', ...gameOnly.map((g) => `| ${g.item.id} | ${g.nodeId ?? '—'} | ${g.q.origin.derivedFrom ?? '新編'} | ${g.reasons.length ? '排除：' + g.reasons.join('；') : g.publicOk ? '已核准公開' : '可審閱，待教師核准'} |`)].join('\n') : '- 無');
L.push('', '## 需指定小節', '');
const needSec = results.filter((r) => !mapSection(r.item, ov[r.item.id]).section);
L.push(needSec.length ? `共 ${needSec.length} 題：` + needSec.map((r) => `${r.item.id}(${r.item.sec})`).join('、') : '- 無');
L.push('', '## 輸出檔', '', `- 學生端（可部署）：${PUBLIC_OUT}/chXX.official.json`, `- 教師審閱（私人、不部署）：${REVIEW_OUT}/chXX.review.json`, `- overlay 範本：${REPORT_OUT}/overlay-template.json`);
writeFileSync(join(REPORT_OUT, 'bank-conversion-report.md'), L.join('\n') + '\n');
writeFileSync(join(REPORT_OUT, 'bank-conversion-report.json'), JSON.stringify({ summary, items: results.map((r) => ({ id: r.item.id, sec: r.item.sec, type: r.item.type, node: r.nodeId, convertible: !!r.q && !r.reasons.length, public: r.publicOk, reasons: r.reasons, publicBlockedBy: r.pubBlock, pending: r.pending, missing: r.missing, gameMissing: r.gameMissing, needsFigure: r.needsFigure, svgSuggestions: r.suggestions })) }, null, 1) + '\n');
console.log(JSON.stringify(summary.chapters));
