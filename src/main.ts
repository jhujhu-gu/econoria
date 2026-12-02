import './styles.css';
import { createApp, type App } from './app.ts';
import { h, img, toast } from './ui/dom.ts';
import { levelInfo } from './engine/game.ts';
import { L } from './lexicon.ts';
import { renderTitle, renderSelect, renderTutorial } from './ui/screens/intro.ts';
import { renderWorld, renderIsland, renderRegion } from './ui/screens/maps.ts';
import { renderExplore, renderBattle, renderResult } from './ui/screens/battle.ts';
import { renderFinal, renderShop } from './ui/screens/season.ts';
import { renderAccount, renderMyReports } from './ui/screens/account.ts';
import { SYNC_LABEL } from './cloud/session.ts';
import { APP_VERSION } from './app.ts';
import { renderRepair, renderJournal, renderSettings, renderInventory, applyMotion } from './ui/screens/meta.ts';

const NO_CHROME = new Set(['', 'select', 'tutorial', 'explore', 'battle']);


function layout(app: App, route: string, view: HTMLElement): HTMLElement {
  const p = app.save.profile;
  const showChrome = !!p && !NO_CHROME.has(route);
  const pending = app.engine.pendingRepairs();
  const lv = levelInfo(app.save.ledger.xp, app.rewards.level);
  const nav = (href: string, label: string, key: string, ic: string, extra?: string) =>
    h('a', { href, class: 'nav-item' + (route === key || (key === 'world' && ['island', 'region', 'result', 'final'].includes(route)) || (key === 'inventory' && route === 'shop') ? ' active' : ''), 'aria-current': route === key ? 'page' : undefined },
      img(`assets/ui/icons/icon-${ic}.webp`, '', 'nav-ic', { 'aria-hidden': 'true' }), h('span', null, label), extra ? h('span', { class: 'nav-badge' }, extra) : null);
  const kib = app.engine.count(app.battle.kibble.itemId);
  return h('div', { class: 'shell' + (showChrome ? ' with-nav' : '') },
    showChrome ? h('header', { class: 'topbar' },
      h('a', { href: '#/journal', class: 'me', 'aria-label': L.terms.journal }, img(`assets/characters/${p!.characterId}/avatar.webp`, '', 'avatar'), h('span', null, p!.nickname)),
      h('span', { class: 'chips' },
        app.cloud ? h('a', { class: 'chip sync sync-' + app.cloud.status, href: '#/account', 'data-testid': 'sync-chip', title: '雲端存檔狀態' }, SYNC_LABEL[app.cloud.status]) : null,
        h('span', { class: 'chip', title: L.terms.level }, `${L.terms.levelShort} ${lv.level}`),
        h('a', { class: 'chip coin', href: '#/inventory', 'aria-label': `${L.items.coin} ${app.save.ledger.coins}` }, img('assets/items/coin.webp', '', 'chip-ic', { 'aria-hidden': 'true' }), String(app.save.ledger.coins)),
        h('a', { class: 'chip', href: '#/inventory', 'aria-label': `${L.items['cat-kibble']} ${kib} 個` }, img('assets/items/cat-kibble.webp', '', 'chip-ic', { 'aria-hidden': 'true' }), String(kib)))) : null,
    app.notices.length && route !== 'battle' ? h('div', { class: 'notices' }, app.notices.map((n) => h('p', { class: 'banner' }, n))) : null,
    h('main', { id: 'view' }, view),
    showChrome ? h('nav', { class: 'bottomnav', 'aria-label': '主選單' },
      nav('#/world', L.nav.map, 'world', 'map'), nav('#/journal', L.nav.journal, 'journal', 'quest'), nav('#/inventory', L.nav.backpack, 'inventory', 'inventory'),
      nav('#/repair', L.nav.repair, 'repair', 'repair', pending ? String(pending) : undefined), nav('#/settings', L.nav.settings, 'settings', 'settings')) : null);
}

function route(app: App) {
  const root = document.getElementById('app')!;
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  let [r, arg] = parts;
  r = r ?? '';
  // 雲端模式：未登入或尚未通過班級審核時只能在標題／帳號頁
  if (app.cloud && app.cloudStage !== 'ready' && !['', 'account'].includes(r)) { location.replace('#/account'); return; }
  // 進入條件：未建立角色只能在標題/選角（雲端模式另可進帳號、回報頁）
  if (!app.save.profile && r !== '' && r !== 'select' && !(app.cloud && ['account', 'reports'].includes(r))) { location.replace('#/'); return; }
  if (app.save.profile && !app.save.tutorialDone && !['', 'select', 'tutorial'].includes(r)) { location.replace('#/tutorial'); return; }
  const view = h('div', { class: 'view' });
  const rerender = () => route(app);
  switch (r) {
    case '': renderTitle(app, view); break;
    case 'select': renderSelect(app, view); break;
    case 'tutorial': renderTutorial(app, view); break;
    case 'world': renderWorld(app, view); break;
    case 'island': renderIsland(app, view, arg); break;
    case 'region': renderRegion(app, view, arg); break;
    case 'explore': renderExplore(app, view, arg); break;
    case 'battle': renderBattle(app, view, arg); break;
    case 'result': renderResult(app, view, arg); break;
    case 'repair': renderRepair(app, view); break;
    case 'journal': renderJournal(app, view); break;
    case 'settings': renderSettings(app, view, rerender); break;
    case 'inventory': renderInventory(app, view); break;
    case 'shop': renderShop(app, view, rerender); break;
    case 'final': renderFinal(app, view); break;
    case 'account': renderAccount(app, view); break;
    case 'reports': renderMyReports(app, view); break;
    default: view.append(h('section', { class: 'page' }, h('h1', null, '找不到頁面'), h('a', { class: 'btn', href: '#/world' }, '回到地圖')));
  }
  root.replaceChildren(layout(app, r, view));
  window.scrollTo(0, 0);
  const h1 = root.querySelector('h1');
  if (h1 && r !== '') { h1.setAttribute('tabindex', '-1'); (h1 as HTMLElement).focus({ preventScroll: true }); }
}

createApp().then((app) => {
  applyMotion(app);
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => applyMotion(app));
  window.addEventListener('hashchange', () => route(app));
  // 老師核准後：提示學生，並重畫目前頁面（例如帳號頁的「老師稍後確認」提示會消失）
  window.addEventListener('econoria:approved', () => { toast('老師已確認你加入班級！\n作答紀錄開始同步。'); if (!/^#\/(battle|explore)/.test(location.hash)) route(app); });
  window.addEventListener('econoria:render', () => route(app));
  (window as any).__econoria = app; // 測試與除錯用
  (window as any).__econoriaVersion = APP_VERSION;
  app.cloud?.onChange(() => { const chip = document.querySelector('[data-testid=sync-chip]'); if (chip && app.cloud) { chip.textContent = SYNC_LABEL[app.cloud.status]; chip.className = 'chip sync sync-' + app.cloud.status; } });
  route(app);
}).catch((err) => {
  document.getElementById('app')!.replaceChildren(h('div', { class: 'page' }, h('h1', null, '載入失敗'), h('p', null, String(err?.message ?? err)), h('button', { class: 'btn', on: { click: () => location.reload() } }, '重新整理')));
});
