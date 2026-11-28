import type { App } from '../app.ts';
import type { StoryLine } from '../types.ts';
import { h, img } from './dom.ts';
import { enemySprite } from './common.ts';
import { L, enemyName } from '../lexicon.ts';

/** 劇情占位符只允許 {playerName}、{hint}；一律以文字節點輸出（textContent），不解析 HTML */
export function interpolate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(playerName|hint)\}/g, (_, k: string) => vars[k] ?? '').replace(/\s+$/, '');
}

/** 說話者 → 頭像。旁白、系統不顯示頭像；守護者以名稱「・」前的短名對應。 */
export function speakerAvatar(app: App, speaker: string): string | null {
  const m = L.npc.mentor, c = L.npc.companion;
  if (speaker === m.zh) return `assets/npc/${m.assetId}/avatar.webp`;
  if (speaker === c.zh) return `assets/npc/${c.assetId}/avatar.webp`;
  if (speaker === L.finalBoss?.zh) return enemySprite(app.season.finalBoss.enemy, 'portrait');
  for (const r of app.season.regions) {
    const full = enemyName(r.guardian.enemy);
    if (speaker === full || speaker === full.split('・')[0]) return enemySprite(r.guardian.enemy, 'idle');
  }
  return null;
}

function lineView(app: App, ln: StoryLine, vars: Record<string, string>) {
  const av = speakerAvatar(app, ln.speaker);
  const narr = ln.speaker === L.narrator || ln.speaker === L.system;
  return h('div', { class: 'story-line' + (narr ? ' narr' : ''), 'data-speaker': ln.speaker },
    av ? img(av, ln.speaker, 'story-avatar') : null,
    h('div', { class: 'story-bubble' }, narr ? null : h('strong', { class: 'story-speaker' }, ln.speaker), h('p', null, interpolate(ln.text, vars))));
}

/** 靜態對話（結算、事件卡）：一次列出全部台詞 */
export function storyList(app: App, lines: StoryLine[] | undefined, vars: Record<string, string> = {}, testid = 'story') {
  if (!lines?.length) return null;
  return h('div', { class: 'story-list', 'data-testid': testid }, lines.map((ln) => lineView(app, ln, vars)));
}

/** 逐句對話（序章、區域開場、探索）：可「下一句」或「跳過」。onDone 只會呼叫一次。 */
export function storyStepper(app: App, lines: StoryLine[], opts: { vars?: Record<string, string>; doneLabel?: string; skipLabel?: string; onDone: (skipped: boolean) => void; testid?: string }) {
  let i = 0, done = false;
  const vars = { playerName: app.save.profile?.nickname ?? '', ...(opts.vars ?? {}) };
  const box = h('div', { class: 'story-stepper paper', 'data-testid': opts.testid ?? 'story-stepper', 'aria-live': 'polite' });
  const finish = (skipped: boolean) => { if (done) return; done = true; opts.onDone(skipped); };
  const draw = () => {
    const last = i >= lines.length - 1;
    box.replaceChildren(
      ...(lines.length ? [lineView(app, lines[i], vars)] : []),
      h('div', { class: 'row between' },
        h('button', { class: 'btn ghost small', 'data-testid': 'story-skip', on: { click: () => finish(true) } }, opts.skipLabel ?? '跳過劇情'),
        h('span', { class: 'muted small' }, `${Math.min(i + 1, lines.length)} / ${lines.length}`),
        h('button', { class: 'btn primary', 'data-testid': 'story-next', on: { click: () => { if (!last) { i++; draw(); (box.querySelector('[data-testid=story-next]') as HTMLElement)?.focus(); } else finish(false); } } },
          last ? (opts.doneLabel ?? '繼續') : '下一句')));
  };
  if (!lines.length) queueMicrotask(() => finish(false)); else draw();
  return box;
}

export const regionStory = (app: App, chapter: string) => app.story?.regions.find((r) => r.chapterId === chapter) ?? null;
export const nodeStory = (app: App, nodeId: string) => app.story?.regions.flatMap((r) => r.nodes).find((n) => n.nodeId === nodeId) ?? null;
