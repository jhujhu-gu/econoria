import type { Question, QuestionOption, SubmittedAnswer } from '../types.ts';

export type ParseResult = { ok: true; value: number; normalized: string } | { ok: false; error: string };

/** 解析數值輸入：接受全形數字、千分位逗號；拒絕空白、非數字、科學記號、Infinity */
export function parseNumericInput(raw: string): ParseResult {
  let s = String(raw ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, '.')
    .replace(/[－−–]/g, '-')
    .replace(/[＋]/g, '+')
    .replace(/[，]/g, ',')
    .replace(/\s+/g, '');
  if (s === '') return { ok: false, error: '請先輸入數字再確認。' };
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return { ok: false, error: '只能輸入數字（可含小數點與負號），例如 90 或 12.5。' };
  const value = Number(s);
  if (!Number.isFinite(value)) return { ok: false, error: '數字無效，請重新輸入。' };
  return { ok: true, value, normalized: s };
}

/** 判分：選項題依 optionId，與顯示順序無關；數值題依 value ± tolerance */
export function grade(q: Question, submitted: SubmittedAnswer): boolean {
  const a = q.answer;
  if (a.kind === 'option') {
    if (submitted.kind !== 'option') return false;
    if (!q.options?.some((o) => o.id === submitted.optionId)) return false;
    return submitted.optionId === a.optionId;
  }
  if (submitted.kind !== 'numeric' || !Number.isFinite(submitted.value)) return false;
  return Math.abs(submitted.value - a.value) <= Math.max(0, a.tolerance) + 1e-9;
}

function hashSeed(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}
export function rng(seed: string): () => number {
  let a = hashSeed(seed);
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(arr: T[], rand: () => number): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 解析或選項引用選項代號／「以上皆是」等時，打亂會造成誤導，需固定順序 */
const ORDER_DEPENDENT = /[（(][A-Ha-h][)）]|選項\s*[A-H]|[A-H]\s*選項|以上皆|皆是|皆非|皆正確|皆錯|前述|上述選項|故選?\s*[A-H](?![A-Za-z])|(?<![A-Za-z])[A-H](?=\s*[錯對：:為是])/;
export function fixedOrder(q: Question): boolean {
  if (q.type === 'true_false') return true;
  return ORDER_DEPENDENT.test(q.explanation) || (q.options ?? []).some((o) => ORDER_DEPENDENT.test(o.text));
}

/** 選項顯示順序：同一 attemptId 固定；是非題及順序相依的題目不打亂 */
export function displayOptions(q: Question, seed: string): QuestionOption[] {
  const opts = q.options ?? [];
  if (fixedOrder(q)) return opts.slice();
  return shuffle(opts, rng(seed));
}

export function usesOptions(q: Question): boolean {
  return q.answer.kind === 'option';
}
