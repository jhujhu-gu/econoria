import type { App } from '../../app.ts';
import { h, img, confirmDialog, toast } from '../dom.ts';
import { backLink, enemySprite, icon, poolBadge } from '../common.ts';
import { storyList } from '../story.ts';
import { L, islandName, regionName, itemName, shardName } from '../../lexicon.ts';
import { itemIcon } from '../common.ts';

/** 最終試煉頁：說明規則、各區準備狀況；允許提前挑戰（未解除全部守護者也可進入） */
export function renderFinal(app: App, root: HTMLElement) {
  const F = app.season.finalBoss;
  const st = app.engine.finalStatus();
  const name = `${L.finalBoss.zh} ${L.finalBoss.en}`;
  const active = app.save.activeEncounterId ? app.save.encounters[app.save.activeEncounterId] : null;
  const vars = { playerName: app.save.profile?.nickname ?? '' };
  const early = st.guardiansCleared < st.regions;
  const cleared = app.engine.seasonCleared();
  root.append(h('section', { class: 'page final-page' },
    backLink('#/island/microria', islandName('microria').zh),
    h('h1', null, L.terms.finalTrial, h('span', { class: 'en h1-en' }, ` ${name}`)),
    h('div', { class: 'final-hero', style: { backgroundImage: `url(./${F.background})` } },
      img(enemySprite(F.enemy, 'portrait'), `${name}｜${L.finalBoss.title}`, 'final-portrait')),
    cleared ? h('p', { class: 'paper banner', 'data-testid': 'season-cleared' }, itemIcon('achievement-badge', 'ic md'), `已達成${L.terms.seasonClear}`) : null,
    h('p', { class: 'muted' }, `${L.finalBoss.title}。從五個區域各出 ${F.perRegion} 題，共 ${F.questions} 題，答對 ${F.passScore} 題即通過。愛心、${L.events.rescue}與${L.events.guidance}規則和一般冒險相同。`),
    active?.status === 'active' ? h('p', { class: 'paper banner' }, '你有一場未完成的戰鬥。', h('a', { href: `#/battle/${active.id}`, class: 'btn small', 'data-testid': 'resume' }, '繼續')) : null,
    h('div', { class: 'paper' },
      h('h2', null, '各區準備狀況'),
      h('ul', { class: 'mini-list', 'data-testid': 'final-regions' }, app.season.regions.map((r) => h('li', null,
        h('span', null, regionName(r.chapter)),
        h('span', null,
          app.engine.hasShard(r.chapter, st.kind ?? undefined) ? h('span', { class: 'badge cleared' }, itemIcon('memory-shard', `ic xs shard-${r.chapter}`), shardName(r.chapter)) : h('span', { class: 'badge' }, '守護者未解除'),
          st.perRegion[r.chapter] !== undefined && (st.perRegion[r.chapter] ?? 0) < F.perRegion ? h('span', { class: 'badge warn' }, `題目 ${st.perRegion[r.chapter]}/${F.perRegion}`) : null)))),
      poolBadge(st.kind)),
    st.available
      ? h('div', { class: 'stack' },
        early ? h('p', { class: 'paper note', 'data-testid': 'final-early' }, `你目前找回 ${st.guardiansCleared}/${st.regions} 枚${itemName('memory-shard')}。可以提前挑戰；尾聲與${L.terms.seasonClear}需要集齊五枚碎片並通過試煉。`) : null,
        h('button', { class: 'btn primary big', 'data-testid': 'final-start', disabled: active?.status === 'active', on: { click: async () => {
          if (early && !(await confirmDialog(`還有 ${st.regions - st.guardiansCleared} 個區域守護者沒有解除。仍要提前挑戰${L.terms.finalTrial}嗎？`, '提前挑戰', '再準備一下'))) return;
          location.hash = '#/explore/final';
        } } }, icon('boss', 'ic sm'), app.engine.finalCleared() ? '再次挑戰' : `挑戰${L.finalBoss.zh}`))
      : h('p', { class: 'paper note', 'data-testid': 'final-preparing' }, st.reason),
    app.engine.epilogueUnlocked() && app.engine.storySeen('epilogue') && app.story?.finale.epilogue.length
      ? h('details', { class: 'paper story-replay' }, h('summary', null, icon('dialogue', 'ic sm'), '重看尾聲'), storyList(app, app.story.finale.epilogue, vars, 'epilogue-replay')) : null));
}

const newTxId = () => {
  try { return crypto.randomUUID(); } catch { return `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }
};

/** 冒險補給商店：從背包進入。確認後才成交；同一次點擊只產生一個交易編號，連點不會重複扣款。 */
export function renderShop(app: App, root: HTMLElement, rerender: () => void) {
  const shop = app.shop;
  const coins = app.save.ledger.coins;
  if (!shop?.enabled) {
    root.append(h('section', { class: 'page' }, backLink('#/inventory', L.terms.backpack), h('h1', null, L.terms.shop), h('p', { class: 'paper note' }, '商店暫停營業。')));
    return;
  }
  let busy = false;
  const status = h('p', { class: 'muted small', role: 'status', 'aria-live': 'polite', 'data-testid': 'shop-status' });
  const card = (o: typeof shop.offers[number]) => {
    const label = o.labelKey ? itemName(o.labelKey) : itemName(o.itemId);
    const have = app.engine.count(o.itemId);
    const lack = coins < o.price;
    const full = have + o.qty > shop.inventoryCap;
    const reason = app.readOnly ? '存檔為唯讀，暫時不能購買' : lack ? `還差 ${o.price - coins} ${L.terms.currency}` : full ? `背包最多 ${shop.inventoryCap} 個` : '';
    const btn = h('button', { class: 'btn primary', 'data-testid': 'buy-' + o.id, disabled: !!reason, 'aria-describedby': 'why-' + o.id, on: { click: async () => {
      if (busy) return;
      busy = true; btn.disabled = true;
      const txId = newTxId();
      const ok = await confirmDialog(`購買「${label}」（${itemName(o.itemId)} ×${o.qty}）\n價格：${o.price} ${L.terms.currency}\n目前持有：${itemName(o.itemId)} ${have} 個 → ${have + o.qty} 個\n${L.terms.currency}：${coins} → ${coins - o.price}`, '確認購買', '取消');
      if (!ok) { busy = false; btn.disabled = false; return; }
      // 雲端模式：跨裝置資產一致性無法確認時（離線、衝突）暫停交易；購買後須等雲端確認，失敗就整筆回滾
      if (app.cloud && app.cloudStage === 'ready') {
        if (!navigator.onLine || ['conflict', 'error', 'offline'].includes(app.cloud.status)) { status.textContent = '目前無法確認雲端存檔（離線或存檔衝突），為了避免喵幣與道具不一致，暫時不能購買。'; busy = false; btn.disabled = false; return; }
        const before = JSON.parse(JSON.stringify(app.save));
        const r = app.engine.buy(o.id, txId);
        if (!r.ok) { status.textContent = r.reason; busy = false; btn.disabled = false; return; }
        status.textContent = '正在向雲端確認…';
        const ok = await app.syncNow('purchase');
        if (!ok) {
          for (const k of Object.keys(app.save)) delete (app.save as any)[k];
          Object.assign(app.save, before); app.persist();
          status.textContent = '雲端沒有確認這筆交易，購買已取消，喵幣沒有扣除。'; busy = false; btn.disabled = false; return;
        }
        toast(`已放入${L.terms.backpack}：${itemName(o.itemId)} ×${o.qty}`); rerender(); return;
      }
      const r = app.engine.buy(o.id, txId);
      if (r.ok) { toast(`已放入${L.terms.backpack}：${itemName(o.itemId)} ×${o.qty}`); rerender(); }
      else { status.textContent = r.reason; busy = false; btn.disabled = false; }
    } } }, '購買');
    return h('li', { class: 'paper shop-item', 'data-testid': 'offer-' + o.id },
      img(o.icon, label, 'shop-icon'),
      h('div', null,
        h('b', null, label), h('p', { class: 'small' }, `${itemName(o.itemId)} ×${o.qty}`),
        h('p', { class: 'price' }, img('assets/items/coin.webp', '', 'chip-ic', { 'aria-hidden': 'true' }), `${o.price} ${L.terms.currency}`),
        h('p', { class: 'small muted', id: 'why-' + o.id }, reason || `持有 ${have} 個`)),
      btn);
  };
  const log = app.engine.purchases().slice(0, 8);
  root.append(h('section', { class: 'page shop-page' },
    backLink('#/inventory', L.terms.backpack),
    h('h1', null, icon('shop', 'ic md'), L.terms.shop),
    h('div', { class: 'shop-hero', style: { backgroundImage: 'url(./assets/backgrounds/shop/shop.webp)' } },
      h('p', { class: 'shop-balance', 'data-testid': 'shop-balance' }, img('assets/items/coin.webp', '', 'chip-ic', { 'aria-hidden': 'true' }), `${L.terms.currency} ${coins}`)),
    h('ul', { class: 'shop-grid' }, shop.offers.map(card)),
    status,
    h('p', { class: 'muted small' }, `購買後立即放入${L.terms.backpack}。訪客存檔只在這台裝置，購買紀錄不會跨裝置同步。${L.terms.repair}永遠免費，不需要購買任何道具。`),
    log.length ? h('div', { class: 'paper' }, h('h2', null, '購買紀錄'), h('ul', { class: 'mini-list', 'data-testid': 'purchase-log' }, log.map((p) => h('li', null,
      h('span', null, Object.entries(p.items ?? {}).map(([id, n]) => `${itemName(id)} ×${n}`).join('、')),
      h('small', { class: 'muted' }, `${-p.coins} ${L.terms.currency}・${new Date(p.at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}`))))) : null));
}
