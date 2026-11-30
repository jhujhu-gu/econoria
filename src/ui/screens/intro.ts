import type { App } from '../../app.ts';
import { h, img } from '../dom.ts';
import { npcSay, chapterState } from '../common.ts';
import { storyStepper } from '../story.ts';
import { L, characterName, regionName } from '../../lexicon.ts';

export function renderTitle(app: App, root: HTMLElement) {
  const p = app.save.profile;
  const start = () => {
    if (app.cloud && app.cloudStage !== 'ready') { location.hash = '#/account'; return; }
    location.hash = p ? (app.save.tutorialDone ? '#/world' : '#/tutorial') : '#/select';
  };
  root.append(h('section', { class: 'title-screen' },
    h('h1', { class: 'sr-only' }, `${L.game.zh} ${L.game.en}`),
    img('assets/brand/logo-full.webp', `${L.game.zh} ${L.game.en} 標誌`, 'title-logo'),
    h('p', { class: 'tagline' }, L.game.tagline),
    h('div', { class: 'stack' },
      h('button', { class: 'btn primary big', 'data-testid': 'start', on: { click: start } },
        app.cloud ? (app.cloudStage === 'signed-out' ? '使用 Google 帳號登入' : app.cloudStage !== 'ready' ? '繼續帳號設定' : p ? `繼續冒險（${p.nickname}）` : '開始冒險') : p ? `繼續冒險（${p.nickname}）` : '訪客開始'),
      h('p', { class: 'muted small' }, app.cloud ? '正式學習模式：進度存在雲端，換裝置也能繼續。' : '訪客模式：進度只存在這台裝置。')),
    h('div', { class: 'paper note' },
      h('p', null, `第一季「${L.game.season}」`),
      h('p', null, app.cloud ? '登入後的作答屬於練習性學習紀錄，任課老師可以查看；這不是正式成績。' : '訪客進度只儲存在這台裝置的瀏覽器中，清除瀏覽資料會遺失；這是練習紀錄，不是正式成績。'),
      h('p', null, openRegionsText(app)))));
}

function openRegionsText(app: App) {
  const open = app.season.regions.map((r) => r.chapter).filter((c) => chapterState(app, c) === 'playable');
  return open.length ? `目前開放：${open.map((c) => regionName(c)).join('、')}。` : '題目正在教師審核中，各區域內容準備中。';
}

export function renderSelect(app: App, root: HTMLElement) {
  let chosen = app.save.profile?.characterId ?? '';
  const err = h('p', { class: 'error', role: 'alert' });
  const input = h('input', { id: 'nick', maxLength: 12, autocomplete: 'off', value: app.save.profile?.nickname ?? '', placeholder: '例如：小橘', 'data-testid': 'nickname' });
  const detail = h('div', { class: 'paper char-detail', 'aria-live': 'polite' });
  const showDetail = () => {
    if (!chosen) { detail.replaceChildren(h('p', { class: 'muted' }, `選一位${L.terms.player}，看看他的介紹。`)); return; }
    const c = characterName(chosen);
    detail.replaceChildren(...[
      h('p', { class: 'char-name' }, h('b', null, c.zh), ` ${c.en}｜${c.title}`),
      c.trait ? h('p', { class: 'char-trait-line' }, h('span', { class: 'trait-tag' }, c.trait.zh), c.blurb ? ' ' + c.blurb : '') : null,
      h('p', { class: 'small muted' }, `${c.fur}・${c.personality}`),
      h('p', { class: 'char-line' }, `「${c.line}」`)].filter((x): x is HTMLParagraphElement => !!x));
  };
  const cards = L.characterOrder.map((id) => {
    const c = characterName(id);
    const b = h('button', { class: 'char-card', 'aria-pressed': String(id === chosen), 'data-testid': 'char-' + id, 'aria-label': `${c.zh} ${c.en}，${c.title}`,
      on: { click: () => { chosen = id; cards.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.id === chosen))); showDetail(); } } },
      img(`assets/characters/${id}/portrait.webp`, `${c.zh}（${c.fur}）`, 'char-portrait', { loading: 'lazy' }),
      h('strong', null, c.zh, h('span', { class: 'en' }, ' ' + c.en)), h('small', null, c.title),
      c.trait ? h('span', { class: 'char-trait', 'data-testid': 'trait-' + id }, c.trait.zh) : null);
    b.dataset.id = id;
    return b;
  });
  showDetail();
  const confirm = () => {
    const nick = input.value.trim();
    if (!chosen) { err.textContent = `請先選擇一位${L.terms.player}。`; return; }
    if (!nick) { err.textContent = '請輸入暱稱（1–12 字）。'; input.focus(); return; }
    if ([...nick].length > 12) { err.textContent = '暱稱最多 12 字。'; return; }
    app.save.profile = { nickname: nick, characterId: chosen };
    app.persist();
    if (app.cloud && app.cloud.user) void app.cloud.backend.setUserDoc(app.cloud.user.uid, { nickname: nick, characterId: chosen }, { create: false }).catch(() => undefined);
    location.hash = app.save.tutorialDone ? '#/world' : '#/tutorial';
  };
  root.append(h('section', { class: 'page' },
    h('h1', null, `選擇你的${L.terms.player}`),
    h('p', { class: 'muted' }, '每一位冒險者，都擁有屬於自己的天賦。'),
    h('p', { class: 'small muted', 'data-testid': 'trait-note' }, '職稱與角色特質僅為背景設定，所有角色的初始能力相同，也不影響難度或獎勵。'),
    h('div', { class: 'char-grid', role: 'group', 'aria-label': '角色' }, cards),
    detail,
    h('label', { for: 'nick', class: 'field-label' }, '你的暱稱（請勿使用真實姓名）'),
    input, err,
    h('button', { class: 'btn primary big', 'data-testid': 'confirm-char', on: { click: confirm } }, '確定出發')));
}

/** 玩法說明（序章劇情之後）：數值取自設定檔 */
function ruleLines(app: App): { who: 'mentor' | 'companion'; pose: string; text: string }[] {
  const T = L.terms;
  const A = app.battle.modes[app.battle.defaultMode];
  return [
    { who: 'mentor', pose: 'explain', text: `在${T.map}上選擇開放的${T.trial}，就會自動探索。遇到${T.monster}時，用經濟學知識答題來驅散${T.fog}。` },
    { who: 'mentor', pose: 'announce', text: `每題先選好答案，再按「確認作答」鎖定。沒有倒數計時，慢慢想沒關係，答完一定會有解析。` },
    { who: 'mentor', pose: 'thinking', text: `每場戰鬥有 ${A.maxHearts} 顆${T.heart}，答錯會失去 1 顆；吃貓乾乾可以補回來。就算${T.heart}用完，我也會來幫你，你的${T.currency}和學習紀錄都不會被扣。答錯的題目會進入「${T.repair}」，答對 ${app.rewards.repair.variantsRequired} 道不同的變化題就能修復。` },
    { who: 'mentor', pose: 'celebrate', text: `${T.currency}可以在「${T.shop}」補充貓乾乾（從${T.backpack}進入）。五個區域都解除迷霧後，就去面對${T.finalTrial}吧！` },
  ];
}
export function renderTutorial(app: App, root: HTMLElement) {
  const lines = ruleLines(app);
  let i = 0;
  const box = h('div');
  const finish = () => { app.engine.markStory('intro'); app.save.tutorialDone = true; app.persist(); location.hash = '#/world'; };
  const draw = () => {
    const ln = lines[i];
    box.replaceChildren(
      npcSay(ln.pose, [ln.text], ln.who),
      h('div', { class: 'row between' },
        h('button', { class: 'btn ghost', on: { click: finish } }, '跳過教學'),
        h('span', { class: 'muted small' }, `${i + 1} / ${lines.length}`),
        h('button', { class: 'btn primary', 'data-testid': 'tutorial-next', on: { click: () => { if (i < lines.length - 1) { i++; draw(); } else finish(); } } }, i < lines.length - 1 ? '下一步' : '開始冒險')));
  };
  const h1 = h('h1', null, '序章：失落的記憶碎片');
  const intro = app.story?.intro ?? [];
  // 序章劇情（可跳過）→ 玩法說明。看過序章後重進教學直接從玩法說明開始。
  if (intro.length && !app.engine.storySeen('intro')) {
    box.append(storyStepper(app, intro, { testid: 'prologue', doneLabel: '聽導師說明玩法', onDone: () => { app.engine.markStory('intro'); h1.textContent = '導師的叮嚀'; draw(); } }));
  } else { h1.textContent = '導師的叮嚀'; draw(); }
  root.append(h('section', { class: 'page' }, h1, box));
}
