import type { App } from '../../app.ts';
import type { Question, SubmittedAnswer } from '../../types.ts';
import type { Encounter } from '../../store/save.ts';
import { displayOptions, parseNumericInput } from '../../engine/grading.ts';
import { h, img, asset, rich, confirmDialog, openZoom, toast } from '../dom.ts';
import { enemySprite, poolBadge, TYPE_LABEL, backLink, icon, itemIcon, heartsView } from '../common.ts';
import { L, enemyName, trialName, itemName, rewardLabel, regionName, shardName } from '../../lexicon.ts';
import { storyStepper, storyList, interpolate, regionStory, nodeStory } from '../story.ts';
import { openReport } from './account.ts';

const CONFIRM_GAP_MS = 300;
export const animationsOn = (app: App) => app.save.settings.animations && !document.documentElement.classList.contains('reduce-motion');

function encounterVisuals(app: App, enc: Encounter) {
  if (enc.kind === 'final') {
    const F = app.season.finalBoss;
    return { bg: F.background, enemy: F.enemy, boss: true, final: true, title: `${L.terms.finalTrial}・${L.finalBoss.zh}`, node: null };
  }
  const region = app.season.regions.find((r) => r.chapter === enc.chapter)!;
  const node = enc.nodeId ? app.season.nodes.find((n) => n.id === enc.nodeId) : null;
  const boss = enc.kind === 'guardian';
  const enemy = boss ? region.guardian.enemy : node?.enemy ?? region.enemies[enc.kind === 'repair' ? 1 : 0] ?? region.enemies[0];
  return { bg: boss ? region.bossBg : region.battleBg, enemy, boss, final: false, title: boss ? enemyName(region.guardian.enemy) : node ? trialName(node.id) : L.terms.repair, node };
}

function startFor(app: App, target: string): Encounter | null {
  if (target === 'repair') return app.engine.startRepair();
  if (target === 'final') return app.engine.startFinal();
  const region = app.season.regions.find((r) => r.guardian.id === target);
  if (region) return app.engine.startGuardian(region.chapter);
  return app.engine.startNormal(target);
}

/** 探索：播放節點／守護者／最終試煉劇情（可跳過）後進入戰鬥。記憶修復沿用短旁白並自動開始。 */
export function renderExplore(app: App, root: HTMLElement, target: string) {
  const isFinal = target === 'final';
  const region = app.season.regions.find((r) => r.guardian.id === target);
  const node = app.season.nodes.find((n) => n.id === target);
  const chapter = region?.chapter ?? node?.chapter ?? 'CH04';
  if (target !== 'repair' && !isFinal && !region && !node) { root.append(h('p', null, '找不到這個節點。'), backLink('#/world', L.nav.map)); return; }
  const active = app.save.activeEncounterId ? app.save.encounters[app.save.activeEncounterId] : null;
  // 教師決定（2026-11-29）：離開戰鬥去探索其他關卡＝放棄上一場。已提交的作答保留在日誌，未作答的不計，不扣任何資產。
  if (active?.status === 'active') { app.engine.abandon(active.id); toast('上一場未完成的戰鬥已視為放棄（已作答的題目都有保存）。'); }
  const backHref = isFinal ? '#/final' : target === 'repair' ? '#/repair' : `#/region/${chapter}`;
  const ready = target === 'repair' ? true : isFinal ? app.engine.finalStatus().available : (region ? app.bank.chapterPool(chapter) : app.bank.nodePool(target)).questions.length > 0;
  if (!ready) {
    root.append(h('section', { class: 'page' }, backLink(backHref, '返回'), h('h1', null, '內容準備中'), h('p', { class: 'paper note' }, '這裡的題目還在教師審核中，暫時無法答題。')));
    return;
  }
  const F = app.season.finalBoss;
  const r = isFinal ? null : app.season.regions.find((x) => x.chapter === chapter)!;
  const enemy = isFinal ? F.enemy : region ? r!.guardian.enemy : node?.enemy ?? r!.enemies[0];
  const bg = isFinal ? F.background : region ? r!.bossBg : r!.battleBg;
  const cat = app.save.profile!.characterId;
  // 劇情來源
  const st = app.story;
  let storyKey = '';
  let lines = st ? (isFinal ? st.finale.intro : region ? regionStory(app, chapter)?.guardian.intro ?? [] : node ? (nodeStory(app, node.id)?.explore ?? []) : []) : [];
  if (isFinal) storyKey = 'final:intro';
  else if (region) storyKey = `guardian:${chapter}`;
  else if (node) { storyKey = `node:${node.id}`; if (app.engine.storySeen(storyKey) && st?.events.repeat.length) lines = st.events.repeat; }
  let started = false;
  const msg = h('p', { class: 'explore-text', 'aria-live': 'polite' });
  const go = () => {
    if (started) return; started = true;
    if (storyKey) app.engine.markStory(storyKey);
    const enc = startFor(app, target);
    if (!enc) { started = false; msg.textContent = target === 'repair' ? '目前沒有可用的變式題。' : '題池不足，無法開始。'; return; }
    location.replace(`#/battle/${enc.id}`);
  };
  const title = isFinal ? `${L.terms.finalTrial}・${L.finalBoss.zh}` : region ? `${L.terms.guardian}的試煉場` : node ? trialName(node.id) : L.terms.repair;
  const panel = h('div', { class: 'paper explore-panel' }, h('p', { class: 'explore-title' }, h('b', null, title), ` — ${enemyName(enemy)} 出現了！`), msg);
  if (target !== 'repair' && lines.length) {
    panel.append(storyStepper(app, lines, { testid: 'explore-story', doneLabel: '開始試煉', skipLabel: '跳過劇情', onDone: go }));
  }
  panel.append(h('button', { class: 'btn primary', 'data-testid': 'skip-explore', on: { click: go } }, icon('battle', 'ic sm'), lines.length && target !== 'repair' ? '直接開始' : '跳過，直接開始'));
  root.append(h('section', { class: 'explore' + (isFinal ? ' is-final' : '') },
    h('div', { class: 'stage' },
      img(bg, '探索場景', 'stage-bg'),
      h('div', { class: 'actor player walking' }, img(`assets/characters/${cat}/idle.webp`, '你的角色', 'sprite')),
      h('div', { class: 'actor enemy appear' + (isFinal ? ' boss final' : '') }, img(enemySprite(enemy, 'idle'), isFinal ? L.finalBoss.zh : enemyName(enemy), 'sprite'))),
    panel));
  // 記憶修復（或無劇情）時維持原本的短旁白自動開始
  if (target === 'repair' || !lines.length) {
    const seq = [`${app.save.profile!.nickname} 翻開${L.terms.journal}，準備進行${L.terms.repair}……`, L.events.encounter, L.events.trialStart];
    msg.textContent = seq[0];
    const delays = animationsOn(app) ? [900, 1800, 2700] : [0, 0, 300];
    setTimeout(() => { if (!started) msg.textContent = seq[1]; }, delays[0]);
    setTimeout(() => { if (!started) msg.textContent = seq[2]; }, delays[1]);
    setTimeout(go, delays[2]);
  }
}

function rewardText(r: { eventId: string; label: string; xp: number; coins: number; items?: Record<string, number> }) {
  const parts = [r.xp ? `${L.terms.expShort} +${r.xp}` : '', r.coins ? `${L.terms.currency} +${r.coins}` : '', ...Object.entries(r.items ?? {}).map(([id, n]) => `${itemName(id)} +${n}`)].filter(Boolean);
  return `${rewardLabel(r.eventId, r.label)}：${parts.join(' ')}`;
}

function describeAnswer(q: Question, a: SubmittedAnswer | { kind: 'correct' }): string {
  if (a.kind === 'correct') {
    if (q.answer.kind === 'option') { const id = q.answer.optionId; return q.options?.find((o) => o.id === id)?.text.replace(/<[^>]+>/g, '') ?? id; }
    return `${q.answer.value}${q.answer.unit ?? ''}${q.answer.tolerance ? `（容許誤差 ±${q.answer.tolerance}）` : ''}`;
  }
  if (a.kind === 'option') return q.options?.find((o) => o.id === a.optionId)?.text.replace(/<[^>]+>/g, '') ?? a.optionId;
  return a.raw;
}

export function renderBattle(app: App, root: HTMLElement, encId: string) {
  const enc = app.save.encounters[encId];
  if (!enc) { root.append(h('section', { class: 'page' }, h('p', null, '找不到這場戰鬥。'), backLink('#/world', L.nav.map))); return; }
  if (enc.status !== 'active') { location.replace(`#/result/${encId}`); return; }
  const v = encounterVisuals(app, enc);
  const cat = app.save.profile!.characterId;
  const playerImg = img(`assets/characters/${cat}/thinking.webp`, '你的角色', 'sprite') as HTMLImageElement;
  const enemyImg = img(enemySprite(v.enemy, 'idle'), enemyName(v.enemy), 'sprite') as HTMLImageElement;
  for (const p of ['idle', 'attack', 'hurt', 'victory']) new Image().src = asset(`assets/characters/${cat}/${p}.webp`);
  for (const p of ['attack', 'hurt', ...(v.boss ? ['defeated'] : []), ...(v.final ? ['restored'] : [])]) new Image().src = asset(enemySprite(v.enemy, p));
  const playerBox = h('div', { class: 'actor player' }, playerImg);
  const enemyBox = h('div', { class: 'actor enemy' + (v.boss ? ' boss' : '') + (v.final ? ' final' : '') }, enemyImg);
  const fog = h('div', { class: 'fog', role: 'img' });
  const fogMini = h('div', { class: 'fog fog-mini', 'aria-hidden': 'true' });
  const heartsBox = h('div', { class: 'hearts-wrap' }, h('span', { class: 'hearts-label' }, L.terms.heart));
  const kibbleCount = h('span', { class: 'kib-count' });
  const kibbleReason = h('span', { class: 'kib-reason muted small', id: 'kib-reason', 'aria-live': 'polite' });
  const kibbleBtn = h('button', { class: 'btn small kibble', 'data-testid': 'kibble', 'aria-describedby': 'kib-reason', on: { click: () => {
    const r = app.engine.useKibble(enc.id);
    if (!r.ok) { kibbleReason.textContent = r.reason; return; }
    toast(`${itemName('cat-kibble')} −1｜${L.events.heal}`);
    floatText(playerBox, '+♥', 'heal');
    drawHearts();
  } } }, itemIcon('cat-kibble', 'ic'), h('span', null, itemName('cat-kibble')), kibbleCount);
  const drawHearts = () => {
    const { hearts, max } = app.engine.heartsOf(enc);
    heartsBox.replaceChildren(h('span', { class: 'hearts-label' }, L.terms.heart), heartsView(hearts, max));
    const zh = heartsView(hearts, max) as HTMLElement; zh.removeAttribute('data-testid'); zoomHearts.replaceChildren(zh);
    const st = app.engine.kibbleStatus(enc.id);
    kibbleCount.textContent = `×${st.left}`;
    kibbleBtn.disabled = !st.usable;
    kibbleBtn.setAttribute('aria-label', `${itemName('cat-kibble')}，剩 ${st.left} 個，本場已用 ${st.usedThisBattle}/${st.limit}`);
    kibbleReason.textContent = st.usable ? `恢復 ${app.engine.rules(enc).kibble.healHearts} 顆${L.terms.heart}（本場 ${st.usedThisBattle}/${st.limit}）` : st.reason;
  };
  const floatText = (box: HTMLElement, text: string, cls: string) => {
    if (!animationsOn(app)) return;
    const f = h('span', { class: 'float ' + cls, 'aria-hidden': 'true' }, text);
    box.appendChild(f); setTimeout(() => f.remove(), 900);
  };
  const card = h('div', { class: 'qcard paper' });
  // 題目放大（滿版）：細條顯示縮小按鈕、愛心與迷霧；整場戰鬥維持學生選的狀態
  let zoomed = false;
  const zoomHearts = h('span', { class: 'zoom-hearts' });
  const zoomBar = h('div', { class: 'zoom-bar', 'data-testid': 'zoom-bar' },
    h('button', { class: 'btn small', 'data-testid': 'q-shrink', on: { click: () => setZoom(false) } }, '⛶ 縮小'),
    zoomHearts, fogMini);
  const qwrap = h('div', { class: 'qwrap', 'data-testid': 'qwrap' }, zoomBar, card);
  const setZoom = (on: boolean) => {
    zoomed = on;
    qwrap.classList.toggle('is-zoomed', on);
    qwrap.setAttribute('role', on ? 'dialog' : '');
    if (on) { qwrap.setAttribute('aria-label', '題目（放大）'); qwrap.scrollTop = 0; (zoomBar.querySelector('button') as HTMLElement).focus({ preventScroll: true }); }
    else { qwrap.removeAttribute('aria-label'); qwrap.removeAttribute('role'); window.scrollTo({ top: 0 }); }
    const zb = card.querySelector('[data-testid=q-zoom]');
    if (zb) zb.textContent = on ? '⛶ 縮小' : '⛶ 放大';
  };
  let timer: number | undefined;
  let drawn = false;

  const pose = (player: string, enemy: string, pc = '', ec = '') => {
    if ((playerImg as any).tagName === 'IMG') playerImg.src = asset(`assets/characters/${cat}/${player}.webp`);
    if ((enemyImg as any).tagName === 'IMG') enemyImg.src = asset(enemySprite(v.enemy, enemy));
    playerBox.className = 'actor player ' + (animationsOn(app) ? pc : '');
    enemyBox.className = 'actor enemy' + (v.boss ? ' boss ' : ' ') + (v.final ? 'final ' : '') + (v.final && enemy === 'attack' ? 'front-attack ' : '') + (animationsOn(app) ? ec : '');
  };
  const drawFog = () => {
    const total = enc.questionIds.length;
    const cleared = enc.questionIds.filter((id) => enc.answers[id]?.correct).length;
    fog.setAttribute('aria-label', `${L.terms.fog} ${total - cleared} / ${total}（已驅散 ${cleared} 格）`);
    const segs = (cls: string) => enc.questionIds.map((id) => {
      const a = enc.answers[id];
      return h('span', { class: cls + ' ' + (a ? (a.correct ? 'clear' : 'miss') : '') }, a ? (a.correct ? '✓' : '✗') : '');
    });
    fog.replaceChildren(h('span', { class: 'fog-label' }, L.terms.fog), ...segs('fog-seg'));
    fogMini.replaceChildren(...segs('fog-dot'));
  };

  const draw = () => {
    drawFog();
    const idx = enc.questionIds.findIndex((id) => !enc.answers[id]);
    if (idx === -1) return drawDone();
    const qid = enc.questionIds[idx];
    const q = app.bank.byId.get(qid);
    if (!q) { card.replaceChildren(h('p', { class: 'error' }, `題目 ${qid} 已不在目前題庫中。`), h('button', { class: 'btn', on: { click: () => { app.engine.abandon(enc.id); location.hash = '#/world'; } } }, '結束這場戰鬥')); return; }
    const attemptId = app.engine.attemptIdFor(enc, qid);
    const shownAt = performance.now();
    let displayOrder: string[] = (q.options ?? []).map((o) => o.id);
    pose('thinking', 'idle');
    let selected: string | null = null;
    let selectedAt = 0;
    let locked = false;
    const err = h('p', { class: 'error', role: 'alert' });
    const confirmBtn = h('button', { class: 'btn primary big', 'data-testid': 'submit', disabled: q.answer.kind === 'option' }, '確認作答');
    let input: HTMLInputElement | null = null;
    let optionBtns: HTMLButtonElement[] = [];
    let answerArea: HTMLElement;
    if (q.answer.kind === 'option') {
      const opts = displayOptions(q, attemptId);
      displayOrder = opts.map((o) => o.id); // 畫面實際順序（記錄用；判分一律用選項 ID）
      optionBtns = opts.map((o, i) => {
        const b = h('button', { class: 'option', role: 'radio', 'aria-checked': 'false', 'data-option': o.id, 'data-testid': 'option',
          // 教師決定（2026-12-01）：點一次＝選取，再點同一個選項＝送出；0.3 秒內的連點不算確認，避免手滑
          on: { click: () => {
            if (locked) return;
            const now = performance.now();
            if (selected === o.id) { if (now - selectedAt >= CONFIRM_GAP_MS) submit(); return; }
            selected = o.id; selectedAt = now;
            optionBtns.forEach((x) => x.setAttribute('aria-checked', String(x.dataset.option === selected)));
            err.textContent = '';
          } } },
          q.type === 'true_false'
            ? h('span', { class: 'opt-key tf', 'data-testid': 'tf-icon' }, img(`assets/ui/icons/icon-${o.id === 't' ? 'complete' : 'close'}.webp`, '', 'tf-icon', { 'aria-hidden': 'true' }))
            : h('span', { class: 'opt-key' }, 'ABCDEFGH'[i]),
          h('span', { class: 'opt-text' }, rich(o.text, q.textFormat)),
          h('span', { class: 'opt-confirm', 'aria-hidden': 'true' }, '再點一次確認'),
          h('span', { class: 'sr-only opt-result', 'aria-live': 'off' }));
        return b;
      });
      answerArea = h('div', { class: 'options', role: 'radiogroup', 'aria-label': '選項（點選答案，再點一次確認送出）' }, optionBtns);
    } else {
      input = h('input', { class: 'num-input', inputMode: 'decimal', autocomplete: 'off', 'aria-label': '輸入答案', placeholder: '輸入數字', 'data-testid': 'numeric',
        on: { keydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }, input: () => { err.textContent = ''; } } });
      answerArea = h('div', { class: 'numeric' }, input, q.answer.unit ? h('span', { class: 'unit' }, q.answer.unit) : null);
    }
    const hint = q.hint ? h('details', { class: 'hint' }, h('summary', null, icon('hint', 'ic sm'), '需要提示嗎？'), h('p', null, q.hint)) : null;
    const submit = () => {
      if (locked) return;
      let sub: SubmittedAnswer;
      if (q.answer.kind === 'option') {
        if (!selected) { err.textContent = '請先選擇一個選項。'; return; }
        sub = { kind: 'option', optionId: selected };
      } else {
        const p = parseNumericInput(input!.value);
        if (!p.ok) { err.textContent = p.error; input!.focus(); return; }
        sub = { kind: 'numeric', raw: input!.value.trim(), value: p.value };
      }
      locked = true; confirmBtn.disabled = true;
      optionBtns.forEach((b) => (b.disabled = true)); if (input) input.disabled = true;
      const res = app.engine.submit(enc.id, qid, sub, { displayOrder, timeMs: performance.now() - shownAt });
      if (res.damage) floatText(playerBox, '−♥', 'dmg');
      if (res.rescued) setTimeout(() => floatText(playerBox, '+♥♥', 'heal'), 500);
      drawHearts();
      showFeedback(q, sub, res.correct, res.rewards.map(rewardText), res.repaired.length, res.rescued, res.guidance, res.damage);
    };
    confirmBtn.addEventListener('click', submit);
    const keyHandler = (e: KeyboardEvent) => {
      if (locked || !optionBtns.length || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      const n = Number(e.key);
      if (n >= 1 && n <= optionBtns.length) { optionBtns[n - 1].click(); optionBtns[n - 1].focus(); }
    };
    document.addEventListener('keydown', keyHandler);
    cleanupKey = () => document.removeEventListener('keydown', keyHandler);
    card.replaceChildren(h('div', { class: 'qbody' },
      h('div', { class: 'qhead' }, h('span', null, icon('question', 'ic sm'), `第 ${idx + 1} / ${enc.questionIds.length} 題`), h('span', { class: 'badge' }, TYPE_LABEL[q.type]), poolBadge(enc.poolKind),
        h('button', { class: 'btn small ghost q-zoom', 'data-testid': 'q-zoom', 'aria-pressed': String(zoomed), on: { click: () => setZoom(!zoomed) } }, zoomed ? '⛶ 縮小' : '⛶ 放大')),
      h('div', { class: 'stem' }, rich(q.stem, q.textFormat)),
      q.table ? h('div', { class: 'table-scroll', tabIndex: 0 }, h('table', { class: 'qtable' },
        h('thead', null, h('tr', null, q.table.columns.map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', null, q.table.rows.map((r) => h('tr', null, r.map((c) => h('td', null, c))))))) : null,
      (q.media ?? []).map((m) => h('figure', { class: 'graph' },
        h('button', { class: 'graph-btn', 'aria-label': '放大圖形：' + m.alt, 'data-testid': 'zoom', on: { click: () => openZoom(m.src, m.alt) } }, img(m.src, m.alt, 'graph-img')),
        h('figcaption', { class: 'muted small' }, '點圖可放大'))),
      q.answer.kind === 'option' ? h('p', { class: 'tap-tip muted small', 'data-testid': 'tap-tip' }, '點選答案，再點一次確認送出') : null,
      answerArea, err, q.answer.kind === 'option' ? null : confirmBtn, hint));
    (optionBtns[0] ?? input)?.focus({ preventScroll: true });
    // 換下一題時平順回到最上方（戰鬥畫面恢復原尺寸），不先跳到別處
    if (drawn) {
      if (zoomed) qwrap.scrollTo({ top: 0, behavior: animationsOn(app) ? 'smooth' : 'auto' });
      else if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: animationsOn(app) ? 'smooth' : 'auto' });
    }
    drawn = true;
  };
  let cleanupKey = () => {};

  const mentor = L.npc.mentor;
  const eventCard = (kind: 'rescue' | 'guidance', q: Question) => {
    if (kind === 'rescue') {
      const n = app.engine.rules(enc).rescue.restoreHearts;
      return h('div', { class: 'event-card rescue', role: 'status', 'data-testid': 'rescue' },
        img(`assets/npc/${mentor.assetId}/announce.webp`, `${mentor.zh}（${mentor.title}）`, 'event-avatar'),
        h('div', null, h('p', { class: 'event-title' }, icon('complete', 'ic sm'), L.events.rescue),
          h('p', null, app.story?.events.rescue[0] ? interpolate(app.story.events.rescue[0].text, {}) : `${L.terms.heart}用完了，${mentor.zh}恢復了 ${n} 顆${L.terms.heart}。`),
          h('p', { class: 'small' }, `${L.terms.heart}恢復為 ${n} 顆；${L.terms.currency}、${L.terms.exp}和學習紀錄都不受影響。`),
          h('p', { class: 'small muted' }, '想知道為什麼，可以點下面的「看解析」。')));
    }
    const G = app.battle.guidance;
    // 劇情台詞：{hint} 只帶入「剛作答完」這題的提示；無提示時用後備台詞
    const ev = app.story?.events;
    const storyLine = ev ? (q.hint && G.showHint ? ev.guidance[0] : ev.guidanceFallback[0]) : undefined;
    const msg = storyLine ? interpolate(storyLine.text, { hint: q.hint ?? '' }) : G.messages[((enc.guidanceShown ?? 1) - 1) % Math.max(1, G.messages.length)] ?? '';
    // 只引用「剛作答完、已公布解析」的這題觀念與提示，不涉及尚未作答的題目
    const tags = q.conceptTags.length ? `這題的關鍵觀念：${q.conceptTags.join('、')}。` : '';
    return h('div', { class: 'event-card guidance', role: 'status', 'data-testid': 'guidance' },
      img(`assets/npc/${mentor.assetId}/thinking.webp`, `${mentor.zh}（${mentor.title}）`, 'event-avatar'),
      h('div', null, h('p', { class: 'event-title' }, icon('hint', 'ic sm'), L.events.guidance),
        h('p', null, msg), tags ? h('p', { class: 'small' }, tags) : null,
        !storyLine && G.showHint && q.hint ? h('p', { class: 'small' }, '提醒：', q.hint) : null));
  };

  const showFeedback = (q: Question, sub: SubmittedAnswer, correct: boolean, rewardText: string[], repairedCount: number, rescued = false, guidance = false, damage = 0) => {
    cleanupKey();
    drawFog();
    if (correct) pose('attack', 'hurt', 'lunge', 'shake'); else pose('hurt', 'attack', 'shake', 'lunge-left');
    clearTimeout(timer);
    timer = window.setTimeout(() => pose('idle', 'idle'), animationsOn(app) ? 900 : 0);
    const last = enc.questionIds.every((id) => enc.answers[id]);
    card.querySelectorAll('.option').forEach((b) => {
      const id = (b as HTMLElement).dataset.option;
      const sr = b.querySelector('.opt-result');
      if (q.answer.kind === 'option' && id === q.answer.optionId) { b.classList.add('is-correct'); if (sr) sr.textContent = sub.kind === 'option' && id === sub.optionId ? '（你的答案，正確）' : '（正確答案）'; }
      else if (sub.kind === 'option' && id === sub.optionId) { b.classList.add('is-wrong'); if (sr) sr.textContent = '（你的答案，錯誤）'; }
    });
    const verdict = correct ? `✓ 答對了！${L.events.correct}`
      : `✗ 答錯了。${damage ? `${L.events.wrong}失去 ${damage} 顆${L.terms.heart}。` : ''}這題已加入${L.terms.repair}。`;
    const fb = h('div', { class: 'feedback ' + (correct ? 'ok' : 'ng'), role: 'status', 'data-testid': 'feedback' },
      h('p', { class: 'verdict' }, verdict),
      // 同回合救援優先，引導不重複出現（引擎已保證 rescued 與 guidance 不同時為 true）
      rescued ? eventCard('rescue', q) : guidance ? eventCard('guidance', q) : null,
      h('p', null, '你的答案：', h('b', null, describeAnswer(q, sub))),
      correct ? null : h('p', null, '正確答案：', h('b', null, describeAnswer(q, { kind: 'correct' }))),
      rewardText.length ? h('p', { class: 'reward' }, rewardText.join('　')) : null,
      repairedCount ? h('p', { class: 'reward' }, `${L.terms.repair}完成 ${repairedCount} 題！`) : null,
      h('button', { class: 'btn primary big', 'data-testid': 'next', on: { click: () => draw() } }, last ? '前往結算' : '下一題'),
      // 教師決定（2026-12-01）：解析預設收合，學生需要時自己點開；「下一題」放在解析上方，不必每題往下滑
      h('details', { class: 'explain-toggle', 'data-testid': 'explain-toggle' },
        h('summary', null, '看解析'),
        h('div', { class: 'explain' }, h('div', null, rich(q.explanation, q.textFormat)))),
      app.cloud && app.cloudStage === 'ready' && !app.pendingApproval && enc.poolKind === 'official' ? h('p', { class: 'report-link' }, h('button', { class: 'btn ghost small', 'data-testid': 'report-question', on: { click: () => openReport(app, {
        kind: 'question', questionId: q.id, revision: q.revision, contentHash: q.contentHash ?? '', attemptId: app.engine.attemptIdFor(enc, q.id), encounterId: enc.id,
        answer: sub, correct, displayOrder: [...card.querySelectorAll<HTMLElement>('.option')].map((b) => b.dataset.option ?? ''), appVersion: (window as any).__econoriaVersion ?? '', hearts: app.engine.heartsOf(enc).hearts,
        // 只附上這一題（已公開、已作答）的內容快照
        snapshot: { stem: q.stem, options: q.options ?? null, answer: q.answer, explanation: q.explanation },
      }) } }, '回報題目問題')) : null);
    card.querySelector('[data-testid=submit]')?.remove();
    card.querySelector('[data-testid=tap-tip]')?.remove();
    card.querySelector('details.hint')?.remove();
    const area = card.querySelector('.options, .numeric');
    if (area) area.after(fb); else card.append(fb);
    const nextBtn = fb.querySelector('[data-testid=next]') as HTMLElement;
    nextBtn.focus({ preventScroll: true });
    // 只在「下一題」不在畫面內時才微幅捲動，讓它剛好出現在畫面底部
    try { nextBtn.scrollIntoView({ block: 'nearest', behavior: animationsOn(app) ? 'smooth' : 'auto' }); } catch { /* 舊瀏覽器 */ }
  };

  const drawDone = () => {
    const done = app.engine.finish(enc.id);
    window.dispatchEvent(new CustomEvent('econoria:battle-finished', { detail: enc.id }));
    const won = done.kind === 'final' ? !!done.finalResult?.pass : done.outcome === 'full';
    if (won) pose('victory', v.boss ? 'defeated' : 'hurt', 'hop', v.boss ? '' : 'fade');
    location.replace(`#/result/${enc.id}`);
  };

  const exit = async () => {
    // 教師決定（2026-11-29）：離開＝放棄這場戰鬥（重新整理頁面不算離開，仍可繼續）
    if (await confirmDialog('離開就等於放棄這場戰鬥。已提交的題目會保存在日誌，未作答的不算，也不會扣除任何喵幣或道具。確定離開？', '放棄並離開', '繼續作答')) {
      cleanupKey();
      app.engine.abandon(enc.id);
      location.hash = enc.kind === 'repair' ? '#/repair' : enc.kind === 'final' ? '#/final' : `#/region/${enc.chapter}`;
    }
  };

  // 教師決定（2026-12-01）：上方列＋戰鬥畫面＋愛心／貓乾乾整塊固定在畫面上方、大小不變，只有題目區滑動
  const stageEl = h('div', { class: 'stage' }, img(v.bg, '戰鬥背景', 'stage-bg'), playerBox, enemyBox);
  const head = h('div', { class: 'battle-head', 'data-testid': 'battle-head' },
    h('div', { class: 'battle-top' },
      h('button', { class: 'btn small ghost', 'data-testid': 'exit', on: { click: exit } }, icon('back', 'ic sm'), '離開'),
      h('strong', null, v.boss ? icon('boss', 'ic sm') : null, v.title), fog),
    enc.shortage ? h('p', { class: 'banner warn', role: 'status' }, `題池不足：本場只有 ${enc.questionIds.length} 題（需要 ${enc.questionIds.length + enc.shortage} 題），結果不計入完整修復。待補題。`) : null,
    stageEl,
    h('div', { class: 'battle-tools' }, heartsBox, h('div', { class: 'kib-wrap' }, kibbleBtn, kibbleReason)));
  // 固定區的實際高度給「捲動到可見範圍」用，避免被捲到固定區後面
  try {
    const ro = new ResizeObserver(() => {
      if (!head.isConnected) return;
      document.documentElement.style.setProperty('--battle-head', head.offsetHeight + 'px');
    });
    ro.observe(head);
  } catch { /* 舊瀏覽器 */ }

  root.append(h('section', { class: 'battle' + (v.boss ? ' is-boss' : '') }, head, qwrap));
  drawHearts();
  draw();
}

export function renderResult(app: App, root: HTMLElement, encId: string) {
  const enc = app.save.encounters[encId];
  if (!enc) { root.append(h('p', null, '找不到戰鬥紀錄。'), backLink('#/world', L.nav.map)); return; }
  if (enc.status === 'active') { location.replace(`#/battle/${encId}`); return; }
  const v = encounterVisuals(app, enc);
  const answered = enc.questionIds.filter((id) => enc.answers[id]);
  const correct = answered.filter((id) => enc.answers[id].correct).length;
  const outcome = enc.outcome ?? 'pending';
  const cat = app.save.profile!.characterId;
  const msg = outcome === 'full' ? (v.boss ? `${L.events.regionClear}！守護者恢復了清醒。` : L.events.shard) : outcome === 'partial' ? `${L.terms.fog}散去了一部分，答錯的題目已放進${L.terms.repair}。` : `${L.terms.fog}還很濃，沒關係，先看解析再試一次！`;
  const pending = app.engine.pendingRepairs();
  if (enc.kind === 'final') { renderFinalResult(app, root, enc, correct); return; }
  // 結算劇情：守護者 success/retry；一般節點 complete/partial/pending（不發額外獎勵）
  const ev = app.story?.events;
  const rs = enc.kind === 'guardian' ? regionStory(app, enc.chapter) : null;
  const storyLines = enc.status === 'abandoned' ? [] : rs ? (outcome === 'full' && !enc.shortage ? rs.guardian.success : rs.guardian.retry) : enc.kind === 'normal' ? ev?.[outcome === 'full' ? 'complete' : outcome] : [];
  root.append(h('section', { class: 'page result' },
    h('h1', null, enc.status === 'abandoned' ? '戰鬥已中止' : '戰鬥結果'),
    h('div', { class: 'result-hero paper' },
      img(`assets/characters/${cat}/${outcome === 'full' ? 'victory' : outcome === 'partial' ? 'idle' : 'defeat'}.webp`, '你的角色', 'sprite result-sprite'),
      h('div', null,
        h('p', { class: 'score', 'data-testid': 'score' }, `${correct} / ${enc.questionIds.length}`),
        h('p', { class: 'outcome ' + outcome, 'data-testid': 'outcome' }, enc.kind === 'repair' ? `${L.terms.repair}練習完成` : L.outcomes[outcome]),
        h('p', null, enc.kind === 'repair' ? '答對的變化題已記入修復進度。' : msg),
        enc.kind !== 'repair' ? h('p', { class: 'small', 'data-testid': 'rescues' }, `${L.events.rescue}：${enc.rescues ?? 0} 次`, (enc.rescues ?? 0) ? '（不影響獎勵與學習紀錄）' : '') : null),
      v.boss && outcome === 'full' ? img(enemySprite(v.enemy, 'defeated'), `${v.title}（${L.events.regionClear}）`, 'sprite result-sprite') : null),
    enc.shortage ? h('p', { class: 'banner warn' }, '本場題池不足，不計入節點完整修復。') : null,
    storyList(app, storyLines, { playerName: app.save.profile!.nickname }, 'result-story'),
    h('div', { class: 'paper reward-box' }, h('h2', null, itemIcon('treasure-chest', 'ic md'), `${itemName('treasure-chest')}：獲得獎勵`),
      enc.rewards?.length ? storyList(app, ev?.chest, {}, 'chest-line') : null,
      enc.kind === 'normal' && outcome === 'full' && !enc.shortage ? h('p', { class: 'shard-line', 'data-testid': 'trial-complete' }, icon('complete', 'ic md'), `${L.terms.trialComplete}：「${v.title}」`) : null,
      shardLine(enc, outcome),
      seasonClearLine(enc),
      enc.rewards?.length ? h('ul', { 'data-testid': 'rewards' }, enc.rewards.map((r) => h('li', null, rewardText(r))))
        : h('p', { class: 'muted' }, '本場沒有新的首次獎勵（同一題的首次獎勵只發一次）。'),
      h('p', { class: 'muted small' }, '遊戲獎勵只在遊戲中使用，不是正式成績或加分。')),
    h('div', { class: 'paper' }, h('h2', null, '作答回顧'),
      h('ol', { class: 'review' }, enc.questionIds.map((id) => {
        const q = app.bank.byId.get(id); const a = enc.answers[id];
        return h('li', { class: a ? (a.correct ? 'ok' : 'ng') : 'skip' },
          h('span', { class: 'mark' }, a ? (a.correct ? '✓ 正確' : '✗ 錯誤') : '— 未作答'), ' ',
          q ? q.stem.replace(/<[^>]+>/g, '').slice(0, 40) + (q.stem.length > 40 ? '…' : '') : id);
      }))),
    h('div', { class: 'row wrap' },
      pending ? h('a', { class: 'btn primary', href: '#/repair', 'data-testid': 'go-repair' }, icon('repair', 'ic sm'), `${L.terms.repair}（${pending}）`) : null,
      enc.kind === 'normal' && enc.nodeId ? h('a', { class: 'btn', href: `#/explore/${enc.nodeId}`, 'data-testid': 'retry' }, '再挑戰（換題）') : null,
      h('a', { class: 'btn', href: `#/region/${enc.chapter}`, 'data-testid': 'back-map' }, icon('map', 'ic sm'), `返回${L.terms.map}`))));
}

/** 區域記憶碎片：首次解除守護者取得；重複挑戰只顯示已擁有 */
function shardLine(enc: Encounter, outcome: string) {
  if (enc.kind !== 'guardian' || outcome !== 'full' || enc.shortage) return null;
  const name = shardName(enc.chapter);
  return enc.newShard
    ? h('p', { class: 'shard-line new', 'data-testid': 'shard-new' }, itemIcon('memory-shard', `ic md shard-${enc.chapter}`), `${L.events.shardGet}「${name}」`)
    : h('p', { class: 'shard-line', 'data-testid': 'shard-owned' }, itemIcon('memory-shard', `ic md shard-${enc.chapter}`), `已擁有「${name}」（每區只取得一次）`);
}
function seasonClearLine(enc: Encounter) {
  return enc.seasonClear ? h('p', { class: 'shard-line new', 'data-testid': 'season-clear' }, itemIcon('achievement-badge', 'ic md'), L.events.seasonClear) : null;
}

/** 最終試煉結算：通過才顯示諾維斯的 defeated／restored；未通過列出需要加強的區域 */
function renderFinalResult(app: App, root: HTMLElement, enc: Encounter, correct: number) {
  const F = app.season.finalBoss;
  const fr = enc.finalResult;
  const pass = !!fr?.pass;
  const cat = app.save.profile!.characterId;
  const fin = app.story?.finale;
  const vars = { playerName: app.save.profile!.nickname };
  const epiBox = h('div');
  if (pass && app.engine.epilogueUnlocked() && fin?.epilogue.length) {
    if (!app.engine.storySeen('epilogue')) epiBox.append(h('h2', null, '尾聲'), storyStepper(app, fin.epilogue, { testid: 'epilogue', doneLabel: '記入冒險日誌', onDone: () => { app.engine.markStory('epilogue'); epiBox.replaceChildren(h('h2', null, '尾聲'), storyList(app, fin.epilogue, vars, 'epilogue-list')!); } }));
    else epiBox.append(h('h2', null, '尾聲'), storyList(app, fin.epilogue, vars, 'epilogue-list')!);
  } else if (pass) {
    const st = app.engine.finalStatus();
    epiBox.append(h('p', { class: 'paper note', 'data-testid': 'epilogue-locked' }, `尾聲與${L.terms.seasonClear}：集齊五枚${itemName('memory-shard')}（目前 ${st.guardiansCleared}/${st.regions}）後即可取得。`));
  }
  root.append(h('section', { class: 'page result final-result' },
    h('h1', null, enc.status === 'abandoned' ? '試煉已中止' : `${L.terms.finalTrial}結果`),
    h('div', { class: 'result-hero paper' },
      img(`assets/characters/${cat}/${pass ? 'victory' : 'idle'}.webp`, '你的角色', 'sprite result-sprite'),
      h('div', null,
        h('p', { class: 'score', 'data-testid': 'score' }, `${correct} / ${enc.questionIds.length}`),
        h('p', { class: 'outcome ' + (pass ? 'full' : 'partial'), 'data-testid': 'final-outcome' }, enc.status === 'abandoned' ? '未完成' : pass ? L.events.finalPass : L.events.finalFail),
        h('p', { class: 'small' }, `通過門檻：${fr?.passScore ?? F.passScore} / ${enc.questionIds.length} 題`),
        h('p', { class: 'small', 'data-testid': 'rescues' }, `${L.events.rescue}：${enc.rescues ?? 0} 次`)),
      pass ? img(enemySprite(F.enemy, 'restored'), `${L.finalBoss.zh}（恢復記憶）`, 'sprite result-sprite') : img(enemySprite(F.enemy, 'idle'), L.finalBoss.zh, 'sprite result-sprite')),
    enc.status === 'abandoned' ? null : storyList(app, pass ? fin?.pass : fin?.fail, vars, 'final-story'),
    !pass && fr?.weak.length ? h('div', { class: 'paper', 'data-testid': 'weak-regions' }, h('h2', null, '建議加強的區域'),
      h('ul', null, fr.weak.map((c) => h('li', null, h('a', { href: `#/region/${c}` }, regionName(c)), `：${enc.questionIds.filter((id) => enc.regionOf?.[id] === c && !enc.answers[id]?.correct).length} 題答錯`))),
      h('p', { class: 'small muted' }, `答錯的題目已加入${L.terms.repair}，學習成果都會保留。`)) : null,
    epiBox,
    h('div', { class: 'paper reward-box' }, h('h2', null, itemIcon('treasure-chest', 'ic md'), '獎勵'),
      seasonClearLine(enc),
      enc.rewards?.length ? h('ul', { 'data-testid': 'rewards' }, enc.rewards.map((r) => h('li', null, rewardText(r)))) : h('p', { class: 'muted' }, pass ? '首次通過獎勵已領取過。' : '通過後可獲得首次通過獎勵。'),
      h('p', { class: 'muted small' }, '遊戲獎勵只在遊戲中使用，不是正式成績或加分。')),
    h('div', { class: 'paper' }, h('h2', null, '作答回顧'),
      h('ol', { class: 'review' }, enc.questionIds.map((id) => {
        const q = app.bank.byId.get(id); const a = enc.answers[id];
        return h('li', { class: a ? (a.correct ? 'ok' : 'ng') : 'skip' },
          h('span', { class: 'mark' }, a ? (a.correct ? '✓ 正確' : '✗ 錯誤') : '— 未作答'), ' ', h('small', { class: 'muted' }, `[${regionName(enc.regionOf?.[id] ?? '')}] `),
          q ? q.stem.replace(/<[^>]+>/g, '').slice(0, 40) + (q.stem.length > 40 ? '…' : '') : id);
      }))),
    h('div', { class: 'row wrap' },
      app.engine.pendingRepairs() ? h('a', { class: 'btn primary', href: '#/repair' }, icon('repair', 'ic sm'), `${L.terms.repair}（${app.engine.pendingRepairs()}）`) : null,
      h('a', { class: 'btn', href: '#/explore/final', 'data-testid': 'final-retry' }, '再次挑戰（換題）'),
      h('a', { class: 'btn', href: '#/island/microria', 'data-testid': 'back-map' }, icon('map', 'ic sm'), `返回${L.terms.map}`))));
}
