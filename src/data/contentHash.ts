/**
 * 題目內容指紋：核准資料與「實際題目版本」綁定用。
 * 涵蓋學生看得到、會影響作答與學習的內容（題型、小節、題幹、選項、答案、解析、提示、圖形、表格）。
 * 純 JS（cyrb53 雙 32 位元），Node 與瀏覽器結果相同。改任一字都會改變指紋，核准即失效。
 */
export function contentHash(q: { type?: unknown; section?: unknown; stem?: unknown; options?: unknown; answer?: unknown; explanation?: unknown; hint?: unknown; media?: unknown; table?: unknown }): string {
  const s = JSON.stringify([q.type ?? null, q.section ?? null, q.stem ?? null, q.options ?? null, q.answer ?? null, q.explanation ?? null, q.hint ?? null, q.media ?? null, q.table ?? null]);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}
