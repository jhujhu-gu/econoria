import type { App } from '../app.ts';
import type { Question } from '../types.ts';
import { h, img } from './dom.ts';
import { L } from '../lexicon.ts';
export { enemyName } from '../lexicon.ts';

/** 魔物動作圖：season 設定中的魔物 ID（如 enemies/ch04/gear-spirit）→ 素材路徑 */
export const enemySprite = (id: string, pose: string) => `assets/${id}/${pose}.webp`;

export const TYPE_LABEL: Record<Question['type'], string> = {
  single_choice: '單選', true_false: '是非', error_spot: '找錯', numeric: '計算', table: '表格', graph: '圖形',
};

export type ChapterState = 'locked' | 'preparing' | 'playable';
export function chapterState(app: App, chapter: string): ChapterState {
  const nodes = app.season.nodes.filter((n) => n.chapter === chapter);
  if (!nodes.length) return 'locked';
  return nodes.some((n) => app.bank.nodePool(n.id).questions.length) ? 'playable' : 'preparing';
}
export function chapterInfo(app: App, chapter: string) {
  return app.world.chapters.find((c) => c.id === chapter) ?? { id: chapter, title: chapter } as { id: string; title: string; map?: string; islandHotspot?: { left: number; top: number } };
}

export const STATE_BADGE: Record<ChapterState, [string, string]> = {
  locked: ['未開放', 'badge locked'], preparing: ['內容準備中', 'badge preparing'], playable: ['可探索', 'badge open'],
};
const STATE_ICON: Record<string, string | null> = { locked: 'lock', preparing: null, playable: 'unlock', cleared: 'complete' };
export function stateBadge(st: ChapterState) {
  const [label, cls] = STATE_BADGE[st];
  const ic = STATE_ICON[st];
  return h('span', { class: cls }, ic ? icon(ic, 'ic xs') : null, label);
}
export function nodeBadge(status: string) {
  const [label, cls] = NODE_STATUS[status];
  return h('span', { class: cls }, status === 'cleared' ? icon('complete', 'ic xs') : null, label);
}
export const NODE_STATUS: Record<string, [string, string]> = {
  unexplored: ['未探索', 'badge'], practiced: ['已練習', 'badge practiced'], cleared: ['記憶已修復', 'badge cleared'],
};

export function poolBadge(kind: string | null) {
  if (kind === 'demo') return h('span', { class: 'badge demo', title: '開發測試題，非正式題庫' }, '測試題');
  if (kind === 'review') return h('span', { class: 'badge review', title: '教師審閱模式：未公開題' }, '審閱題');
  return null;
}

/** UI 圖示（裝飾用，文字另外提供，不只靠圖示傳達） */
export function icon(name: string, cls = 'ic') {
  return img(`assets/ui/icons/icon-${name}.webp`, '', cls, { 'aria-hidden': 'true' });
}
export function itemIcon(id: string, cls = 'ic') {
  return img(`assets/items/${id}.webp`, '', cls, { 'aria-hidden': 'true' });
}

export function backLink(href: string, label: string) {
  return h('a', { class: 'back', href }, icon('back', 'ic sm'), label);
}

export function mapWithPins(src: string, alt: string, pins: { left: number; top: number; label: string; href?: string; state: string; testid?: string }[]) {
  return h('div', { class: 'map-frame' },
    img(src, alt, 'map-img'),
    pins.map((p) => p.href
      ? h('a', { class: `pin ${p.state}`, href: p.href, style: { left: p.left + '%', top: p.top + '%' }, 'aria-label': p.label, 'data-testid': p.testid }, h('span', null, p.label))
      : h('span', { class: `pin ${p.state}`, style: { left: p.left + '%', top: p.top + '%' }, 'aria-label': p.label + '（不可進入）', 'data-testid': p.testid }, h('span', null, p.label))));
}

export function npcSay(pose: string, lines: (string | Node)[], who: 'mentor' | 'companion' = 'mentor') {
  const n = L.npc[who];
  const label = who === 'mentor' ? `${n.zh} ${n.en}` : `${n.zh} ${n.en}`;
  return h('div', { class: 'npc-say' + (who === 'companion' ? ' companion' : '') },
    img(`assets/npc/${n.assetId}/${pose}.webp`, `${n.zh}（${n.title}）`, 'npc-img'),
    h('div', { class: 'bubble' }, h('strong', null, icon('dialogue', 'ic sm'), label, h('small', { class: 'muted' }, '｜' + n.title)), ...lines.map((l) => h('p', null, l))));
}

/** 愛心（CSS／SVG 暫代，不依賴新美術）：實心＝剩餘、空心灰＝已失去；另附文字，不只靠顏色 */
export function heartsView(hearts: number, max: number) {
  const svg = (full: boolean) => {
    const ns = 'http://www.w3.org/2000/svg';
    const el = document.createElementNS(ns, 'svg');
    el.setAttribute('viewBox', '0 0 24 22'); el.setAttribute('class', 'heart ' + (full ? 'full' : 'empty')); el.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M12 20.5 2.9 11.6A5.4 5.4 0 0 1 12 4.3a5.4 5.4 0 0 1 9.1 7.3z');
    el.appendChild(p);
    return el;
  };
  return h('span', { class: 'hearts', role: 'img', 'aria-label': `${L.terms.heart} ${hearts} / ${max}`, 'data-testid': 'hearts', 'data-hearts': String(hearts) },
    Array.from({ length: max }, (_, i) => svg(i < hearts)),
    h('span', { class: 'hearts-text' }, `${hearts}/${max}`));
}
