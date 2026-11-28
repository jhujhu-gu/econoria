import type { Question, SeasonData } from '../types.ts';

const TYPES = ['single_choice', 'true_false', 'error_spot', 'numeric', 'table', 'graph'];
const STATUS = ['draft', 'reviewed', 'published', 'retired'];

/** 檢查單題是否符合 QUESTION_BANK_SCHEMA；回傳錯誤訊息陣列（空陣列＝通過） */
export function validateQuestion(q: Question): string[] {
  const e: string[] = [];
  const isStr = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  if (!isStr(q?.id)) return ['缺少 id'];
  if (!Number.isInteger(q.revision) || q.revision < 1) e.push('revision 必須為正整數');
  if (!isStr(q.chapter)) e.push('缺少 chapter');
  if (q.section !== null && typeof q.section !== 'string') e.push('section 必須為字串或 null');
  if (!Array.isArray(q.conceptTags)) e.push('conceptTags 必須為陣列');
  if (!TYPES.includes(q.type)) e.push('type 不支援：' + q.type);
  if (![1, 2, 3].includes(q.difficulty)) e.push('difficulty 必須為 1–3');
  if (!isStr(q.stem)) e.push('缺少 stem');
  if (!isStr(q.explanation)) e.push('缺少 explanation');
  if (!STATUS.includes(q.status)) e.push('status 不正確');
  const a = q.answer as Question['answer'] | undefined;
  if (!a || (a.kind !== 'option' && a.kind !== 'numeric')) e.push('answer.kind 必須為 option 或 numeric');
  else if (a.kind === 'option') {
    const opts = q.options;
    if (!Array.isArray(opts) || opts.length < 2) e.push('選項題至少 2 個選項');
    else {
      const ids = opts.map((o) => o?.id);
      if (new Set(ids).size !== ids.length) e.push('選項 id 重複');
      if (opts.some((o) => !isStr(o?.id) || !isStr(o?.text))) e.push('選項需有 id 與 text');
      if (!ids.includes(a.optionId)) e.push('答案 optionId 不在選項中');
      if (q.type === 'true_false' && opts.length !== 2) e.push('是非題固定 2 個選項');
    }
  } else {
    if (typeof a.value !== 'number' || !Number.isFinite(a.value)) e.push('numeric value 必須為有限數字');
    if (typeof a.tolerance !== 'number' || !(a.tolerance >= 0)) e.push('numeric tolerance 必須為非負數');
  }
  if (q.media !== undefined) {
    if (!Array.isArray(q.media)) e.push('media 必須為陣列');
    else for (const m of q.media) {
      if (m?.kind !== 'svg' || !isStr(m.src) || !isStr(m.alt)) e.push('media 需為 {kind:"svg",src,alt}');
    }
  }
  if (q.type === 'graph' && !(q.media && q.media.length)) e.push('graph 題需要 media');
  if (q.table !== undefined) {
    const t = q.table;
    if (!Array.isArray(t?.columns) || !Array.isArray(t?.rows)) e.push('table 需有 columns 與 rows');
    else if (t.rows.some((r) => !Array.isArray(r) || r.length !== t.columns.length)) e.push('table 每列欄數需與 columns 一致');
  }
  if (q.type === 'table' && !q.table && q.textFormat !== 'html-subset') e.push('table 題需要 table');
  return e;
}

/** 題目小節是否屬於賽季某節點；回傳節點 ID 或 null */
export function nodeForSection(season: SeasonData, section: string | null): string | null {
  if (!section) return null;
  for (const n of season.nodes) {
    if (n.id === section) return n.id;
    const wl: string[] | string | undefined = season.sectionWhitelist[n.id];
    if (Array.isArray(wl) && wl.includes(section)) return n.id;
  }
  return null;
}
