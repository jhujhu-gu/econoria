import type { App } from '../../app.ts';
import { APP_VERSION } from '../../app.ts';
import { levelInfo } from '../../engine/game.ts';
import { h, img, confirmDialog, toast } from '../dom.ts';
import { chapterInfo, chapterState, nodeBadge, stateBadge, icon, itemIcon } from '../common.ts';
import { L, characterName, regionName, trialName, itemName, shardName } from '../../lexicon.ts';

const snippet = (s: string, n = 46) => { const t = s.replace(/<[^>]+>/g, ''); return t.length > n ? t.slice(0, n) + '…' : t; };

export function renderRepair(app: App, root: HTMLElement) {
  const items = Object.values(app.save.repairs);
  const pending = items.filter((r) => r.status === 'pending');
  const repaired = items.filter((r) => r.status === 'repaired');
  const plan = app.engine.planRepair();
  const available = plan.targets.filter((t) => t.variant).length;
  const noVariant = new Set(plan.targets.filter((t) => !t.variant).map((t) => t.target));
  const need = app.rewards.repair.variantsRequired;
  const active = app.save.activeEncounterId ? app.save.encounters[app.save.activeEncounterId] : null;
  root.append(h('section', { class: 'page' },
    h('h1', null, icon('repair', 'ic md'), L.terms.repair),
    h('p', { class: 'muted' }, `答對同一${L.terms.trial}、${app.rewards.repair.variantMatch === "shared-tag" ? "同一觀念的" : ""} ${need} 道「不同的」變化題即可修復；重答原題不計入。${L.terms.repair}免費，不消耗${L.terms.currency}、道具或${L.terms.heart}。`),
    active?.status === 'active' ? h('p', { class: 'paper banner' }, '你有一場未完成的戰鬥。', h('a', { href: `#/battle/${active.id}`, class: 'btn small' }, '繼續')) : null,
    pending.length
      ? h('div', { class: 'row' }, available
        ? h('a', { class: 'btn primary big', href: '#/explore/repair', 'data-testid': 'start-repair' }, icon('repair', 'ic sm'), `開始${L.terms.repair}（${available} 題）`)
        : h('p', { class: 'banner warn' }, '目前待修復題目都沒有可用的變化題（題池待補題）。'))
      : h('p', { class: 'paper note', 'data-testid': 'no-repair' }, '目前沒有待修復的題目，太棒了！'),
    pending.length ? h('h2', null, `待修復（${pending.length}）`) : null,
    h('ul', { class: 'list' }, pending.map((r) => {
      const q = app.bank.byId.get(r.questionId);
      return h('li', { class: 'list-item col' },
        h('span', null, h('b', null, trialName(r.nodeId)), ' ', q ? snippet(q.stem) : `（題目 ${r.questionId} 已不在題庫）`),
        h('span', { class: 'node-meta' }, h('span', { class: 'badge repair' }, `變化題 ${r.variantSuccesses.length} / ${need}`),
          noVariant.has(r.questionId) ? h('span', { class: 'badge warn' }, '變化題不足，待補題') : null));
    })),
    repaired.length ? h('h2', null, `已修復（${repaired.length}）`) : null,
    h('ul', { class: 'list' }, repaired.map((r) => {
      const q = app.bank.byId.get(r.questionId);
      return h('li', { class: 'list-item col' }, h('span', null, h('b', null, trialName(r.nodeId)), ' ', q ? snippet(q.stem) : r.questionId), h('span', { class: 'badge cleared' }, icon('complete', 'ic xs'), '記憶已修復（保留首次錯誤紀錄）'));
    }))));
}

export function renderJournal(app: App, root: HTMLElement) {
  const s = app.save;
  const p = s.profile!;
  const ch = characterName(p.characterId);
  const lv = levelInfo(s.ledger.xp, app.rewards.level);
  const chapters = [...new Set(app.season.nodes.map((n) => n.chapter))];
  const firstCorrect = Object.values(s.questionStats).filter((x) => x.firstCorrectAt).length;
  root.append(h('section', { class: 'page' },
    h('h1', null, icon('quest', 'ic md'), L.terms.journal),
    h('div', { class: 'paper profile' },
      img(`assets/characters/${p.characterId}/avatar.webp`, `${ch.zh}（${ch.fur}）`, 'avatar-lg'),
      h('div', null,
        h('p', { class: 'big-name' }, p.nickname), h('p', { class: 'muted', 'data-testid': 'journal-char' }, `${ch.zh} ${ch.en}｜${ch.title}`),
        h('p', null, `${L.terms.levelShort} ${lv.level}　${L.terms.currency} ${s.ledger.coins}`),
        h('div', { class: 'xpbar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(lv.need), 'aria-valuenow': String(lv.into), 'aria-label': L.terms.exp },
          h('span', { style: { width: `${(lv.into / lv.need) * 100}%` } })),
        h('p', { class: 'small muted' }, `${L.terms.exp} ${L.terms.expShort} ${lv.into} / ${lv.need}（總計 ${s.ledger.xp}）`))),
    h('div', { class: 'stats' },
      h('div', { class: 'stat paper' }, h('b', null, String(Math.max(s.attempts.length, Object.values(s.questionStats).reduce((n, x) => n + x.attempts, 0)))), h('span', null, '作答次數')),
      h('div', { class: 'stat paper' }, h('b', null, String(firstCorrect)), h('span', null, '首次答對題數')),
      h('div', { class: 'stat paper' }, h('b', null, String(app.engine.pendingRepairs())), h('span', null, '待修復')),
      h('div', { class: 'stat paper' }, h('b', null, `${app.engine.trialsCompleted()}/${app.season.nodes.length}`), h('span', null, L.terms.trialComplete)),
      h('div', { class: 'stat paper' }, h('b', null, `${app.engine.shardChapters().length}/${app.season.regions.length}`), h('span', null, itemName('memory-shard')))),
    app.engine.seasonCleared() ? h('p', { class: 'paper banner', 'data-testid': 'journal-season-clear' }, `${L.terms.seasonClear}：已達成`) : null,
    h('h2', null, `${L.terms.trial}進度`),
    chapters.map((c) => {
      const st = chapterState(app, c);
      return h('details', { class: 'paper chapter', open: st === 'playable' },
        h('summary', null, `${regionName(c)}（${c}・${chapterInfo(app, c).title}）`, ' ', stateBadge(st)),
        h('ul', { class: 'mini-list' }, app.season.nodes.filter((n) => n.chapter === c).map((n) => {
          const status = app.engine.nodeStatus(n.id);
          const pend = app.engine.pendingRepairs(n.id);
          return h('li', null, h('span', null, `${trialName(n.id)}`, h('small', { class: 'muted' }, ` ${n.id}`)), h('span', null, nodeBadge(status), pend ? h('span', { class: 'badge repair' }, `待修復 ${pend}`) : null));
        })));
    }),
    h('h2', null, '最近作答'),
    s.attempts.length ? h('ol', { class: 'paper attempts', reversed: true }, s.attempts.slice(-15).reverse().map((a) => {
      const q = app.bank.byId.get(a.questionId);
      return h('li', { class: a.correct ? 'ok' : 'ng' }, h('span', { class: 'mark' }, a.correct ? '✓' : '✗'), ' ', q ? snippet(q.stem, 30) : a.questionId,
        h('small', { class: 'muted' }, ` ${trialName(a.nodeId)}・${new Date(a.answeredAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}${a.mode !== 'official' ? `・${a.mode === 'demo' ? '測試題' : '審閱題'}` : ''}`));
    })) : h('p', { class: 'muted' }, '還沒有作答紀錄。'),
    h('p', { class: 'muted small' }, '本機日誌可被使用者修改，只作為練習紀錄，不作為正式成績證據。')));
}

export function renderSettings(app: App, root: HTMLElement, rerender: () => void) {
  const s = app.save.settings;
  const setRM = (v: boolean | null) => { s.reducedMotion = v; app.persist(); applyMotion(app); rerender(); };
  const exportSave = () => {
    const blob = new Blob([JSON.stringify(app.save, null, 1)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `econoria-save-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.appendChild(a); a.click(); a.remove();
    toast('已匯出存檔 JSON');
  };
  root.append(h('section', { class: 'page' },
    h('h1', null, icon('settings', 'ic md'), '設定'),
    h('div', { class: 'paper' },
      h('h2', null, '動態效果'),
      h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: s.animations, 'data-testid': 'toggle-anim', on: { change: (e: Event) => { s.animations = (e.target as HTMLInputElement).checked; app.persist(); } } }), ' 播放戰鬥與探索動畫'),
      h('fieldset', null, h('legend', null, '減少動態效果'),
        ...([[null, '跟隨裝置設定'], [true, '開啟'], [false, '關閉']] as [boolean | null, string][]).map(([val, label]) =>
          h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'rm', checked: s.reducedMotion === val, on: { change: () => setRM(val) } }), ' ', label)))),
    h('div', { class: 'paper' },
      h('h2', null, '帳號與存檔'),
      app.cloud ? h('p', null, h('a', { class: 'btn', href: '#/account', 'data-testid': 'settings-account' }, '帳號、雲端同步與登出'), ' ', h('a', { class: 'btn', href: '#/reports' }, '我的回報')) : h('p', null, '目前為訪客或教師測試模式，進度只存在這台裝置。'),
      h('p', { class: 'muted small' }, `存檔版本 v${app.save.version}；建立於 ${new Date(app.save.createdAt).toLocaleString('zh-TW', { hour12: false })}`),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn', on: { click: exportSave } }, '匯出存檔'),
        h('a', { class: 'btn', href: '#/select' }, `更換${L.terms.player}／暱稱`),
        h('button', { class: 'btn danger', 'data-testid': 'reset', on: { click: async () => {
          if (!(await confirmDialog(`重置會刪除這台裝置上的所有訪客進度（作答、${L.terms.repair}、${L.terms.exp}、${L.terms.currency}、背包），無法復原。確定嗎？`, '我確定要重置'))) return;
          app.resetSave();
        } } }, '重置存檔'))),
    h('div', { class: 'paper' },
      h('h2', null, '關於'),
      h('p', null, `${L.game.zh} ${APP_VERSION}・第一季「${L.game.season}」・題庫 ${app.season.questionBankVersion}・獎勵規則 ${app.season.rewardRulesVersion}`),
      h('p', { class: 'muted small' }, '© 2026 啾啾菇｜經濟學圖形與角色素材為本專案原創。'))));
}

export function renderInventory(app: App, root: HTMLElement) {
  const s = app.save;
  const shards = app.engine.shardChapters().length;
  const badges = app.engine.seasonCleared() ? 1 : 0;
  const counts: Record<string, string> = {
    coin: String(s.ledger.coins),
    'cat-kibble': String(app.engine.count(app.battle.kibble.itemId)),
    'memory-shard': `${shards} / ${app.season.regions.length}`,
    'achievement-badge': String(badges),
  };
  const k = app.battle.modes[app.battle.defaultMode].kibble;
  const kibId = app.battle.kibble.itemId;
  const uses = s.itemLog.filter((l) => l.itemId === kibId).slice(-8).reverse();
  const kib = itemName(kibId), H = L.terms.heart, mentor = L.npc.mentor.zh, bubu = L.npc.companion;
  root.append(h('section', { class: 'page' },
    h('h1', null, icon('inventory', 'ic md'), L.terms.backpack),
    app.shop?.enabled ? h('a', { class: 'btn primary shop-link', href: '#/shop', 'data-testid': 'open-shop' }, icon('shop', 'ic sm'), L.terms.shop) : null,
    h('ul', { class: 'inv-grid' }, app.items.items.filter((it) => it.id in counts).map((it) => h('li', { class: 'paper inv', 'data-testid': 'inv-' + it.id },
      itemIcon(it.id, 'inv-icon'),
      h('div', null, h('b', null, itemName(it.id)), h('p', { class: 'inv-count' }, counts[it.id], ' ', it.unit), it.description ? h('p', { class: 'small muted' }, it.description) : null,
)))),
    h('div', { class: 'paper' }, h('h2', null, itemIcon('memory-shard', 'ic md'), `${itemName('memory-shard')}（${shards} / ${app.season.regions.length}）`),
      h('ul', { class: 'shard-list', 'data-testid': 'shard-list' }, app.season.regions.map((r) => {
        const has = app.engine.hasShard(r.chapter);
        return h('li', { class: has ? 'has' : 'missing' }, itemIcon('memory-shard', `ic md shard-${r.chapter}${has ? '' : ' dim'}`), h('b', null, shardName(r.chapter)), h('small', { class: 'muted' }, has ? '　已取得' : `　${regionName(r.chapter)}的區域守護者解除後取得`));
      }))),
    h('p', { class: 'paper small', 'data-testid': 'trials-complete' }, icon('complete', 'ic sm'), `${L.terms.trialComplete}：${app.engine.trialsCompleted()} / ${app.season.nodes.length}（學習完成紀錄，不是記憶碎片）`),
    h('div', { class: 'paper' },
      h('h2', null, `${kib}怎麼用？`),
      h('p', null, `每場戰鬥有 ${app.battle.modes[app.battle.defaultMode].maxHearts} 顆${H}，答錯會失去 1 顆。戰鬥中按「${kib}」可恢復 ${k.healHearts} 顆${H}，每場最多 ${k.maxUsesPerBattle} 個；${H}全滿時不能使用。${H}用完時${mentor}會來救援，不影響分數、獎勵或學習紀錄。`),
      h('p', { class: 'small muted' }, `${bubu.zh}（${bubu.en}）最喜歡${kib}。取得方式：起始補給、${L.terms.trial}首次完整修復、${L.terms.shop}。`)),
    uses.length ? h('div', { class: 'paper' }, h('h2', null, `${kib}紀錄`), h('ul', { class: 'mini-list' }, uses.map((l) => h('li', null,
      h('span', null, l.delta > 0 ? `${l.reason.startsWith('shop:') ? '購買' : '取得'} ${l.delta} 個` : `使用 ${-l.delta} 個`), h('small', { class: 'muted' }, new Date(l.at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })))))) : null));
}

export function applyMotion(app: App) {
  const pref = app.save.settings.reducedMotion;
  const sys = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  document.documentElement.classList.toggle('reduce-motion', pref === null ? sys : pref);
}
