import type { App } from '../../app.ts';
import { h, confirmDialog, img } from '../dom.ts';
import { backLink, enemySprite, chapterInfo, chapterState, mapWithPins, nodeBadge, poolBadge, stateBadge, icon, itemIcon } from '../common.ts';
import { L, islandName, regionName, regionEn, trialName, enemyName, shardName } from '../../lexicon.ts';
import { storyStepper, storyList, regionStory } from '../story.ts';

const islandLabel = (id: string) => { const i = islandName(id); return `${i.zh} ${i.en}`; };

export function renderWorld(app: App, root: HTMLElement) {
  const w = app.world;
  const isOpen = (chapters: string[]) => chapters.some((c) => chapterState(app, c) !== 'locked');
  root.append(h('section', { class: 'page' },
    h('h1', null, `${L.world.continent.zh} ${L.world.continent.en}`),
    h('p', { class: 'muted' }, `第一季「${L.game.season}」的冒險在${islandName('microria').zh}展開。`),
    app.teacherMode ? h('p', { class: 'muted small teacher-only' }, '教師資訊：第一季範圍 CH03-03 至 CH07-01-02。') : null,
    mapWithPins(w.worldMap.image, w.worldMap.alt, w.islands.map((i) => {
      const open = isOpen(i.chapters);
      return { left: i.hotspot.left, top: i.hotspot.top, label: islandLabel(i.id), href: open ? `#/island/${i.id}` : undefined, state: open ? 'open' : 'locked', testid: 'island-' + i.id };
    })),
    h('ul', { class: 'list' }, w.islands.map((i) => {
      const open = isOpen(i.chapters);
      const tb = app.teacherMode ? h('small', null, `教材 ${islandName(i.id).textbook}`) : null;
      return h('li', null, open
        ? h('a', { class: 'list-item', href: `#/island/${i.id}` }, h('span', null, icon('map', 'ic sm'), islandLabel(i.id), tb), h('span', { class: 'badge open' }, icon('unlock', 'ic xs'), '本季開放'))
        : h('div', { class: 'list-item disabled', 'aria-disabled': 'true' }, h('span', null, islandLabel(i.id), tb), h('span', { class: 'badge locked' }, icon('lock', 'ic xs'), '未開放')));
    }))));
}

function chapterLabel(app: App, c: string) {
  const info = chapterInfo(app, c);
  const inSeason = !!L.regions[c];
  return h('span', null, h('b', null, regionName(c)), inSeason ? h('span', { class: 'en' }, ' ' + regionEn(c)) : null,
    h('small', null, inSeason || app.teacherMode ? `${c}・${info.title}` : c));
}

export function renderIsland(app: App, root: HTMLElement, id: string) {
  const isl = app.world.islands.find((i) => i.id === id);
  if (!isl) { root.append(h('p', null, '找不到島嶼。'), backLink('#/world', L.terms.map)); return; }
  const pins = isl.chapters.map((c) => ({ c, info: chapterInfo(app, c), state: chapterState(app, c) }))
    .filter((x) => x.info.islandHotspot && x.state !== 'locked')
    .map((x) => ({ left: x.info.islandHotspot!.left, top: x.info.islandHotspot!.top, label: regionName(x.c), href: `#/region/${x.c}`, state: x.state, testid: 'region-' + x.c }));
  root.append(h('section', { class: 'page' },
    backLink('#/world', L.world.continent.zh),
    h('h1', null, islandLabel(isl.id)),
    app.teacherMode ? h('p', { class: 'muted small teacher-only' }, `教師資訊：教材 ${islandName(isl.id).textbook}`) : null,
    mapWithPins(isl.image, isl.alt, pins),
    isl.id === 'microria' ? finalCard(app) : null,
    h('ul', { class: 'list' }, isl.chapters.map((c) => {
      const st = chapterState(app, c);
      const inner = [chapterLabel(app, c), stateBadge(st)];
      return h('li', null, st === 'locked' ? h('div', { class: 'list-item disabled', 'aria-disabled': 'true' }, inner) : h('a', { class: 'list-item', href: `#/region/${c}` }, inner));
    }))));
}

/** 最終試煉入口（米克羅亞島頁）：允許提前挑戰；題池不足時顯示內容準備中 */
export function finalCard(app: App) {
  const F = app.season.finalBoss;
  if (!F?.enabled) return null;
  const st = app.engine.finalStatus();
  const name = `${L.finalBoss.zh} ${L.finalBoss.en}｜${L.finalBoss.title}`;
  const body = [
    h('span', null, img(enemySprite(F.enemy, 'idle'), name, 'mini-sprite'), h('b', null, L.terms.finalTrial), h('small', null, name)),
    h('span', { class: 'node-meta' },
      st.available ? h('span', { class: 'badge boss' }, icon('boss', 'ic xs'), `${F.questions} 題・${F.passScore} 題通過`) : h('span', { class: 'badge preparing' }, '內容準備中'),
      h('span', { class: 'badge' }, `${L.items['memory-shard']} ${st.guardiansCleared}/${st.regions}`),
      app.engine.finalCleared() ? h('span', { class: 'badge cleared' }, icon('complete', 'ic xs'), '已通過') : null,
      poolBadge(st.kind)),
  ];
  return h('div', { class: 'list final-entry' }, h('a', { class: 'list-item boss', href: '#/final', 'data-testid': 'final-entry' }, body));
}

export function renderRegion(app: App, root: HTMLElement, chapter: string) {
  const info = chapterInfo(app, chapter);
  const st = chapterState(app, chapter);
  const back = backLink('#/island/microria', islandName('microria').zh);
  if (st === 'locked') {
    root.append(h('section', { class: 'page' }, back, h('h1', null, `${regionName(chapter)}（${chapter}）`), h('p', { class: 'paper note' }, '此區域不在本季範圍，尚未開放。')));
    return;
  }
  const region = app.season.regions.find((r) => r.chapter === chapter)!;
  const guardianName = enemyName(region.guardian.enemy);
  const nodes = app.season.nodes.filter((n) => n.chapter === chapter);
  const active = app.save.activeEncounterId ? app.save.encounters[app.save.activeEncounterId] : null;
  const resume = active && active.status === 'active' && active.chapter === chapter
    ? h('div', { class: 'paper banner', role: 'status' },
      h('p', null, `有一場未完成的戰鬥（已作答 ${Object.keys(active.answers).length} / ${active.questionIds.length} 題）。已提交的題目都已保存。`),
      h('div', { class: 'row' },
        h('a', { class: 'btn primary', href: `#/battle/${active.id}`, 'data-testid': 'resume' }, '繼續戰鬥'),
        h('button', { class: 'btn ghost', on: { click: async () => {
          if (await confirmDialog('放棄這場戰鬥？已提交的作答會保留在日誌，未作答的不計。')) { app.engine.abandon(active.id); window.dispatchEvent(new Event('econoria:render')); }
        } } }, '放棄')))
    : null;
  const guardianPool = app.bank.chapterPool(chapter);
  const nodePins = nodes.filter((n) => n.hotspot).map((n) => {
    const pool = app.bank.nodePool(n.id);
    return { left: n.hotspot!.left, top: n.hotspot!.top, label: n.id.replace(chapter + '-', ''), href: pool.questions.length ? `#/explore/${n.id}` : undefined, state: pool.questions.length ? app.engine.nodeStatus(n.id) : 'preparing', testid: 'pin-' + n.id };
  });
  if (region.guardian.hotspot) nodePins.push({ left: region.guardian.hotspot.left, top: region.guardian.hotspot.top, label: '守', href: guardianPool.questions.length ? `#/explore/${region.guardian.id}` : undefined, state: guardianPool.questions.length ? (app.engine.guardianCleared(chapter) ? 'cleared' : 'boss') : 'preparing', testid: 'pin-guardian' });
  // 區域開場劇情：第一次進入時逐句播放（可跳過）；之後可在下方重看
  const rs = regionStory(app, chapter);
  const storyKey = `region:${chapter}`;
  const storyBox = h('div');
  if (rs?.intro.length && !app.engine.storySeen(storyKey)) {
    storyBox.append(storyStepper(app, rs.intro, { testid: 'region-intro', doneLabel: '開始探索', onDone: () => { app.engine.markStory(storyKey); storyBox.replaceChildren(); } }));
  }
  root.append(h('section', { class: 'page' },
    back,
    h('h1', null, regionName(chapter), h('span', { class: 'en h1-en' }, ' ' + regionEn(chapter))),
    h('p', { class: 'muted' }, `${chapter}・${info.title}`),
    storyBox,
    resume,
    info.map ? mapWithPins(info.map, `${regionName(chapter)}區域地圖`, nodePins) : null,
    
    h('h2', null, L.terms.trial),
    h('ul', { class: 'list' }, nodes.map((n) => {
      const pool = app.bank.nodePool(n.id);
      const has = pool.questions.length > 0;
      const status = app.engine.nodeStatus(n.id);
      const pending = app.engine.pendingRepairs(n.id);
      const need = app.season.encounter.normalQuestions;
      const body = [
        h('span', { class: 'node-title' }, h('b', null, trialName(n.id)), h('small', null, `${n.id}・${n.title}`)),
        h('span', { class: 'node-meta' },
          has ? nodeBadge(status) : h('span', { class: 'badge preparing' }, '內容準備中'),
          poolBadge(pool.kind),
          has && pool.questions.length < need ? h('span', { class: 'badge warn' }, `題池 ${pool.questions.length}/${need}`) : null,
          pending ? h('span', { class: 'badge repair' }, `待修復 ${pending}`) : null),
      ];
      return h('li', null, has ? h('a', { class: 'list-item', href: `#/explore/${n.id}`, 'data-testid': 'node-' + n.id }, body) : h('div', { class: 'list-item disabled', 'aria-disabled': 'true' }, body));
    })),
    h('h2', null, L.terms.guardian),
    h('div', { class: 'list' }, guardianPool.questions.length
      ? h('a', { class: 'list-item boss', href: `#/explore/${region.guardian.id}`, 'data-testid': 'guardian' },
        h('span', null, img(enemySprite(region.guardian.enemy, 'idle'), guardianName, 'mini-sprite'), h('b', null, guardianName), h('small', null, `整區綜合${L.terms.trial} ${app.season.encounter.guardianQuestions} 題`)),
        h('span', { class: 'node-meta' }, h('span', { class: 'badge boss' }, icon('boss', 'ic xs'), L.terms.guardian), app.engine.guardianCleared(chapter) ? h('span', { class: 'badge cleared', 'data-testid': 'region-shard' }, itemIcon('memory-shard', `ic xs shard-${chapter}`), shardName(chapter)) : null, poolBadge(guardianPool.kind)))
      : h('div', { class: 'list-item disabled' }, h('span', null, guardianName), h('span', { class: 'badge preparing' }, '內容準備中'))),
    rs?.intro.length && app.engine.storySeen(storyKey) ? h('details', { class: 'paper story-replay' }, h('summary', null, icon('dialogue', 'ic sm'), '重看區域劇情'), storyList(app, rs.intro, { playerName: app.save.profile?.nickname ?? '' })) : null,
    h('p', { class: 'muted small' }, `${L.terms.finalTrial}入口在${islandName('microria').zh}頁面。`)));
}
