/* ECONORIA 私人教師題庫審核中心（純前端，不需伺服器；資料在 data/review-data.js） */
'use strict';
(function () {
  const D = window.ECONORIA_REVIEW_DATA;
  const $ = (s) => document.querySelector(s);
  if (!D) { document.body.textContent = '找不到 data/review-data.js，請重新產生審核中心。'; return; }
  const KEY = 'econoria-review-center:v1:' + D.seasonId;
  const STATUS = { pending: '待審核', approved: '核准', revise: '待修改', defer: '暫緩' };
  const CAT = Object.fromEntries(D.publishCategories);
  const byId = new Map(D.items.map((it) => [it.id, it]));
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const nowIso = () => new Date().toISOString();

  // ---------- 狀態與自動保存 ----------
  let state;
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { state = null; }
  if (!state || typeof state !== 'object') state = { reviewer: '', lastId: null, decisions: {} };
  state.decisions = state.decisions || {};
  const fresh = (it) => ({ status: 'pending', notes: '', edits: {}, baseHash: it.contentHash, publishCategory: '', allowExamUsed: false, confirmNotUpcomingExam: false, approvedAt: '', updatedAt: '' });
  const dec = (id) => (state.decisions[id] = state.decisions[id] || fresh(byId.get(id)));
  // 題目內容已更新（指紋不同）：核准失效、退回待審核
  for (const [id, d] of Object.entries(state.decisions)) {
    const it = byId.get(id);
    if (!it) continue;
    if (d.baseHash !== it.contentHash) {
      if (d.status === 'approved') d.status = 'pending';
      d.stale = true; d.baseHash = it.contentHash; d.approvedAt = '';
    }
  }
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(state)); $('#saved').textContent = '已自動儲存 ' + new Date().toLocaleTimeString('zh-TW', { hour12: false }); }
      catch (e) { $('#saved').textContent = '⚠ 無法自動儲存（瀏覽器儲存空間不可用），請記得匯出審核進度'; }
    }, 250);
  }

  // ---------- 安全顯示（白名單 HTML） ----------
  const ALLOWED = { SUB: [], SUP: [], P: [], BR: [], SPAN: ['blank'], TABLE: ['q'], TBODY: [], THEAD: [], TR: [], TD: [], TH: [], DIV: ['tblwrap'] };
  function rich(text, format) {
    const frag = document.createDocumentFragment();
    if (format !== 'html-subset') { frag.append(String(text ?? '')); return frag; }
    const doc = new DOMParser().parseFromString('<body>' + String(text ?? '') + '</body>', 'text/html');
    const walk = (src, dst) => {
      for (const n of src.childNodes) {
        if (n.nodeType === 3) dst.append(n.textContent);
        else if (n.nodeType === 1) {
          const cls = ALLOWED[n.tagName];
          if (!cls) { walk(n, dst); continue; }
          const el = document.createElement(n.tagName.toLowerCase());
          const c = (n.getAttribute('class') || '').split(/\s+/).filter((x) => cls.includes(x));
          if (c.length) el.className = c.join(' ');
          walk(n, el); dst.append(el);
        }
      }
    };
    walk(doc.body, frag);
    return frag;
  }
  const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'on') for (const [e, f] of Object.entries(v)) el.addEventListener(e, f);
      else if (k === 'class') el.className = v;
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
    return el;
  }

  // ---------- 修改判定 ----------
  const optionTexts = (it) => (it.game.options || []).map((o) => o.text);
  function changes(it) {
    const d = state.decisions[it.id]; if (!d) return {};
    const e = d.edits || {}, c = {};
    if (e.explanation != null && e.explanation !== it.game.explanation) c.explanation = e.explanation;
    if (e.hint != null && e.hint !== (it.game.hint || '')) c.hint = e.hint;
    if (e.stem != null && e.stem !== it.game.stem) c.stem = e.stem;
    if (e.options && JSON.stringify(e.options) !== JSON.stringify(optionTexts(it))) c.options = e.options;
    return c;
  }
  const isEdited = (it) => Object.keys(changes(it)).length > 0;
  const statusOf = (id) => (state.decisions[id] ? state.decisions[id].status : 'pending');
  const protectedOf = (it) => it.protection.usedInExam || it.protection.inUpcomingSelection;

  // ---------- 篩選與清單 ----------
  const F = { chapter: '', status: '', q: '', prot: false, graph: false };
  const fc = $('#f-chapter');
  fc.append(h('option', { value: '' }, '全部章節'), ...D.chapters.map((c) => h('option', { value: c.id }, `${c.id} ${c.name}`)), ...D.nodes.map((n) => h('option', { value: n.id }, `　${n.id} ${n.name}`)));
  function filtered() {
    const q = F.q.trim().toLowerCase();
    return D.items.filter((it) => {
      if (F.chapter && it.chapter !== F.chapter && it.node !== F.chapter) return false;
      if (F.status === 'edited' ? !isEdited(it) : F.status && statusOf(it.id) !== F.status) return false;
      if (F.prot && !protectedOf(it)) return false;
      if (F.graph && !(it.game.media || []).length) return false;
      if (q) {
        const d = state.decisions[it.id];
        const hay = [it.id, it.trial, it.source, it.conceptTags.join(' '), plain(it.game.stem), plain(it.game.explanation), it.game.hint, it.original ? plain(it.original.explanation) : '', d ? d.notes : '', (it.game.options || []).map((o) => plain(o.text)).join(' ')].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }
  function renderList() {
    const list = filtered();
    $('#count').textContent = `顯示 ${list.length} / ${D.items.length} 題`;
    $('#list').replaceChildren(...list.map((it) => {
      const st = statusOf(it.id), d = state.decisions[it.id];
      return h('li', null, h('button', { type: 'button', 'aria-current': String(it.id === current), 'data-id': it.id, on: { click: () => select(it.id) } },
        h('b', null, it.id), h('span', { class: 'chip st-' + st }, STATUS[st]),
        h('small', null, `${it.trial}｜${plain(it.game.stem).slice(0, 34)}`),
        h('span', null, protectedOf(it) ? h('span', { class: 'chip prot' }, '保護') : null, ' ', isEdited(it) ? h('span', { class: 'chip edit' }, '已修改') : null, ' ', d && d.stale ? h('span', { class: 'chip stale' }, '內容已更新') : null)));
    }));
  }
  function renderStats() {
    const rows = D.chapters.map((c) => {
      const its = D.items.filter((i) => i.chapter === c.id);
      const n = (s) => its.filter((i) => statusOf(i.id) === s).length;
      const pct = (x) => (its.length ? (x / its.length) * 100 : 0);
      const a = n('approved'), r = n('revise'), f = n('defer');
      return h('div', { class: 'statrow', title: `核准 ${a}、待修改 ${r}、暫緩 ${f}、待審核 ${its.length - a - r - f}` },
        h('span', null, `${c.id}`),
        h('span', { class: 'bar', 'aria-hidden': 'true' }, h('span', { style: `width:${pct(a)}%;background:var(--ok)` }), h('span', { style: `width:${pct(r)}%;background:var(--warn)` }), h('span', { style: `width:${pct(f)}%;background:var(--defer)` })),
        h('span', null, `${a + r + f}/${its.length}`));
    });
    const all = (s) => D.items.filter((i) => statusOf(i.id) === s).length;
    $('#stats').replaceChildren(h('b', null, '審核進度'),
      h('p', { class: 'small' }, `核准 ${all('approved')}｜待修改 ${all('revise')}｜暫緩 ${all('defer')}｜待審核 ${all('pending')}｜已修改 ${D.items.filter(isEdited).length}`), ...rows,
      h('p', { class: 'muted small' }, `資料產生：${new Date(D.generatedAt).toLocaleString('zh-TW', { hour12: false })}｜共 ${D.items.length} 題`));
  }

  // ---------- 題目詳細 ----------
  let current = null;
  function select(id) {
    current = id; state.lastId = id; save();
    renderDetail(); renderList();
    const btn = document.querySelector(`#list button[data-id="${CSS.escape(id)}"]`); if (btn) btn.scrollIntoView({ block: 'nearest' });
  }
  function move(step) {
    const list = filtered(); if (!list.length) return;
    const i = list.findIndex((x) => x.id === current);
    select(list[Math.min(list.length - 1, Math.max(0, i + step))].id);
  }
  function touch(it) {
    const d = dec(it.id);
    d.updatedAt = nowIso();
    if (d.status === 'approved' && isEdited(it)) { d.status = 'pending'; d.approvedAt = ''; d.revokedNote = '內容已修改，核准失效'; }
    save(); renderStats(); renderList();
  }
  function renderDetail() {
    const it = byId.get(current);
    const root = $('#detail');
    if (!it) { root.replaceChildren(h('p', { class: 'muted' }, '請從左側選擇題目。')); return; }
    const d = dec(it.id);
    const ans = it.game.answer;
    const correctId = ans.kind === 'option' ? ans.optionId : null;
    const edits = d.edits;
    const ta = (field, value, rows = 4) => h('textarea', { rows, 'aria-label': field, on: { input: (e) => { edits[field] = e.target.value; touch(it); renderStatusBox(); } } }, value);

    const statusBox = h('div');
    function renderStatusBox() {
      const edited = isEdited(it), prot = protectedOf(it);
      const reasons = [];
      if (edited) reasons.push('此題內容已修改：請先匯出修正 patch，由 Claude 合併並重新產生題目後，再核准新版本。');
      if (!state.reviewer.trim()) reasons.push('請先在右上角填寫審核人。');
      if (!d.publishCategory) reasons.push('請選擇公開類別。');
      if (it.protection.usedInExam && !d.allowExamUsed) reasons.push('此題（或原題）曾用於正式段考：需逐題勾選確認。');
      if (it.protection.inUpcomingSelection && !d.confirmNotUpcomingExam) reasons.push('此題（或原題）在目前出題選單：需逐題勾選確認。');
      const btn = (s) => h('button', { type: 'button', 'aria-pressed': String(d.status === s), 'data-status': s, disabled: s === 'approved' && d.status !== 'approved' && reasons.length > 0,
        on: { click: () => { d.status = s; d.updatedAt = nowIso(); d.stale = false; d.revokedNote = ''; if (s === 'approved') { d.approvedAt = today(); d.approvedBy = state.reviewer.trim(); d.baseHash = it.contentHash; } else d.approvedAt = ''; save(); renderStatusBox(); renderStats(); renderList(); } } }, STATUS[s]);
      statusBox.replaceChildren(...[
        h('div', { class: 'status-row' }, h('b', null, '審核狀態：'), btn('pending'), btn('approved'), btn('revise'), btn('defer')),
        d.stale ? h('p', { class: 'bad small' }, '⚠ 題目內容在上次審核後已更新，已退回待審核，請重新確認。') : null,
        d.revokedNote ? h('p', { class: 'warn small' }, '⚠ ' + d.revokedNote) : null,
        h('div', { class: 'approve-box' },
          h('label', null, '公開類別 ', h('select', { on: { change: (e) => { d.publishCategory = e.target.value; touch(it); renderStatusBox(); } } },
            h('option', { value: '' }, '（請選擇）'), ...D.publishCategories.map(([v, t]) => h('option', { value: v, selected: d.publishCategory === v }, t)))),
          it.protection.usedInExam ? h('label', { class: 'bad' }, h('input', { type: 'checkbox', checked: d.allowExamUsed, on: { change: (e) => { d.allowExamUsed = e.target.checked; touch(it); renderStatusBox(); } } }),
            ` 我確認：此題${it.derivedFrom ? '的原題' : ''}曾用於段考（${it.protection.used.join('、')}），該次考試已結束，可以公開給學生練習。`) : null,
          it.protection.inUpcomingSelection ? h('label', { class: 'bad' }, h('input', { type: 'checkbox', checked: d.confirmNotUpcomingExam, on: { change: (e) => { d.confirmNotUpcomingExam = e.target.checked; touch(it); renderStatusBox(); } } }),
            ' 我確認：此題不是即將進行的正式評量題目。') : null,
          d.status === 'approved' ? h('p', { class: 'ok small' }, `✓ 已核准（${d.approvedBy || state.reviewer}，${d.approvedAt}，版本 ${it.revision}・${it.contentHash}）`)
            : reasons.length ? h('ul', { class: 'warn small' }, reasons.map((r) => h('li', null, r))) : h('p', { class: 'muted small' }, '可以核准。核准只綁定目前這個版本的內容。'))].filter(Boolean));
    }
    renderStatusBox();

    const optEdits = edits.options || optionTexts(it);
    root.replaceChildren(...[
      h('div', { class: 'nav' }, h('button', { type: 'button', on: { click: () => move(-1) } }, '← 上一題'), h('h1', { style: 'margin:0;font-size:1.25rem' }, it.id), h('button', { type: 'button', on: { click: () => move(1) } }, '下一題 →')),
      h('div', { class: 'meta' },
        h('span', null, `${it.chapter} ${it.region}`), h('span', null, `知識試煉：${it.node} ${it.trial}`), h('span', null, `題型：${it.type}｜難度 ${it.difficulty}`),
        h('span', null, `來源：${it.source}`), h('span', null, `版本 ${it.revision}・指紋 ${it.contentHash}`),
        h('span', null, `觀念：${it.conceptTags.join('、') || '（無）'}`),
        it.protection.usedInExam ? h('span', { class: 'chip prot' }, `曾用於段考：${it.protection.used.join('、')}`) : null,
        it.protection.inUpcomingSelection ? h('span', { class: 'chip prot' }, '目前出題選單') : null,
        h('span', null, `目前題庫狀態：${it.overlay.approvedCurrent ? '已核准公開' : it.overlay.publish === 'student' ? '曾核准（版本不符，需重新核准）' : '未公開'}`)),
      h('section', { class: 'card' }, statusBox),
      h('section', { class: 'card' },
        h('div', { class: 'stem' }, rich(it.game.stem, it.textFormat)),
        it.game.table ? h('table', { class: 'q' }, h('tr', null, it.game.table.columns.map((c) => h('th', null, c))), it.game.table.rows.map((r) => h('tr', null, r.map((c) => h('td', null, c))))) : null,
        (it.game.media || []).length ? h('div', { class: 'figs' }, it.game.media.map((m) => h('figure', null, h('img', { src: m.src, alt: m.alt, loading: 'lazy' }), h('figcaption', null, `${m.src.split('/').pop()}｜${m.alt}`)))) : null,
        it.game.options ? h('ol', { class: 'opts' }, it.game.options.map((o, i) => h('li', { class: o.id === correctId ? 'correct' : '' }, `(${'ABCDEFGH'[i]}) `, rich(o.text, it.textFormat), o.id === correctId ? '　✓ 正確答案' : ''))) : null,
        ans.kind === 'numeric' ? h('p', { class: 'ok' }, `正確答案：${ans.value}${ans.unit || ''}（容許誤差 ${ans.tolerance}）`) : null),
      h('section', { class: 'card' }, h('div', { class: 'cmp' },
        h('div', null, h('h3', null, '原始解析（主題庫，唯讀）'), h('div', { class: 'orig' }, it.original ? (it.original.explanation ? rich(it.original.explanation, 'html-subset') : h('span', { class: 'muted' }, '（原題沒有解析）')) : h('span', { class: 'muted' }, '（遊戲專用新增題，沒有主題庫原題）')),
          it.original ? h('details', { class: 'small' }, h('summary', null, `主題庫原題 ${it.original.id}（${it.original.type}，小節 ${it.original.section}）`), h('div', null, rich(it.original.stem, 'html-subset')), h('ul', null, it.original.options.map((o) => h('li', null, rich(o, 'html-subset')))), h('p', null, `原答案：${it.original.answer}`)) : null),
        h('div', null, h('h3', null, `遊戲版解析（${{ bank: '原題解析', overlay: 'ChatGPT 補寫', 'overlay-override': 'ChatGPT 改寫', 'game-only': '遊戲專用題' }[it.explanationSource] || it.explanationSource}）— 可修改`),
          ta('explanation', edits.explanation != null ? edits.explanation : it.game.explanation, 5),
          h('h3', null, '提示 — 可修改'), ta('hint', edits.hint != null ? edits.hint : it.game.hint, 2)))),
      h('section', { class: 'card' },
        h('details', { open: edits.stem != null || edits.options != null },
          h('summary', null, '題幹／選項修正提案', it.isGameOnly ? '（遊戲專用題：直接修改）' : '（主題庫題目：會建立遊戲專用修正版，不改主題庫）'),
          h('p', { class: 'muted small' }, '純文字題請直接輸入文字；含表格或上下標的題目會保留原有標記。'),
          h('label', null, '題幹', ta('stem', edits.stem != null ? edits.stem : it.game.stem, 3)),
          it.game.options ? h('div', null, optEdits.map((t, i) => h('label', { style: 'display:block' }, `(${'ABCDEFGH'[i]}) `, h('input', { value: t, style: 'width:85%', on: { input: (e) => { const arr = (edits.options || optionTexts(it)).slice(); arr[i] = e.target.value; edits.options = arr; touch(it); renderStatusBox(); } } })))) : null,
          h('button', { type: 'button', on: { click: () => { delete edits.stem; delete edits.options; delete edits.explanation; delete edits.hint; touch(it); renderDetail(); } } }, '還原所有修改'))),
      h('section', { class: 'card' }, h('h3', null, '教師備註'), ta('__notes', d.notes, 2)),
      it.chatgptNotes ? h('section', { class: 'card small' }, h('b', null, 'ChatGPT 審題意見：'), it.chatgptNotes) : null].filter(Boolean));
    // 備註另存（不算內容修改）
    const notesTa = root.querySelector('textarea[aria-label="__notes"]');
    notesTa.setAttribute('aria-label', '教師備註');
    notesTa.replaceWith(h('textarea', { rows: 2, 'aria-label': '教師備註', on: { input: (e) => { d.notes = e.target.value; d.updatedAt = nowIso(); save(); } } }, d.notes));
    root.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  // ---------- 整關快速核准（教師逐關瀏覽後一次核准；保護題、已修改題不納入） ----------
  function showBulk() {
    const node = D.nodes.find((n) => n.id === F.chapter);
    const dlg = $('#dlg');
    if (!node) { alert('請先在左側「章節」選單選一個知識試煉（縮排的項目），再按「整關快速核准」。'); return; }
    if (!state.reviewer.trim()) { alert('請先在右上角填寫審核人。'); return; }
    const all = D.items.filter((it) => it.node === node.id);
    const cand = all.filter((it) => statusOf(it.id) === 'pending' && !isEdited(it) && !protectedOf(it));
    const skipped = all.filter((it) => !cand.includes(it) && statusOf(it.id) === 'pending');
    const picked = new Set(cand.map((it) => it.id));
    let cat = 'practice';
    const countEl = h('b');
    const okBtn = h('button', { type: 'button', class: 'primary', on: { click: () => {
      if (!picked.size) return;
      if (!confirm(`確定核准「${node.id} ${node.name}」勾選的 ${picked.size} 題？\n（核准綁定目前版本；之後若修改內容會自動失效）`)) return;
      const who = state.reviewer.trim(), t = today(), now = nowIso();
      for (const id of picked) { const it = byId.get(id); const d = dec(id); Object.assign(d, { status: 'approved', publishCategory: cat, approvedAt: t, approvedBy: who, baseHash: it.contentHash, updatedAt: now, stale: false, revokedNote: '', bulk: true }); }
      save(); renderStats(); renderList(); renderDetail(); dlg.close();
      alert(`已核准 ${picked.size} 題。全部審完後，記得按「匯出核准 CSV／修正 patch」交給 Claude。`);
    } } });
    const refresh = () => { countEl.textContent = `已勾選 ${picked.size} / ${cand.length} 題`; okBtn.textContent = `核准勾選的 ${picked.size} 題`; okBtn.disabled = !picked.size; };
    const ansText = (it) => { const a = it.game.answer; if (a.kind === 'numeric') return `${a.value}${a.unit || ''}`; const i = (it.game.options || []).findIndex((o) => o.id === a.optionId); return i >= 0 ? `(${'ABCDEFGH'[i]}) ${plain(it.game.options[i].text)}` : a.optionId; };
    const card = (it) => h('div', { class: 'bulk-item' },
      h('label', { class: 'bulk-head' }, h('input', { type: 'checkbox', checked: true, on: { change: (e) => { e.target.checked ? picked.add(it.id) : picked.delete(it.id); refresh(); } } }),
        h('b', null, ` ${it.id}`), h('span', { class: 'muted small' }, `　${it.type}｜難度 ${it.difficulty}｜${it.conceptTags.join('、')}`)),
      h('div', { class: 'stem' }, rich(it.game.stem, it.textFormat)),
      (it.game.media || []).length ? h('div', { class: 'figs' }, it.game.media.map((m) => h('img', { src: m.src, alt: m.alt, loading: 'lazy', style: 'max-height:220px' }))) : null,
      it.game.options ? h('ol', { class: 'opts small' }, it.game.options.map((o, i) => h('li', { class: o.id === it.game.answer.optionId ? 'correct' : '' }, `(${'ABCDEFGH'[i]}) `, rich(o.text, it.textFormat)))) : null,
      h('p', { class: 'ok small' }, '答案：', ansText(it)),
      it.game.explanation ? h('p', { class: 'small' }, h('b', null, '解析：'), plain(it.game.explanation)) : null,
      h('button', { type: 'button', class: 'small', on: { click: () => { dlg.close(); select(it.id); } } }, '逐題細看'));
    dlg.replaceChildren(...[
      h('h2', null, `整關快速核准：${node.id} ${node.name}`),
      h('p', { class: 'small' }, '快速瀏覽每題的題幹、答案與解析，取消勾選有疑問的題目（它們會維持待審核，之後可逐題處理），其餘一次核准。'),
      skipped.length ? h('p', { class: 'warn small' }, `另有 ${skipped.length} 題不列入（評量保護題或已修改題），需逐題處理。`) : null,
      cand.length ? null : h('p', { class: 'muted' }, '這一關沒有可快速核准的待審核題目。'),
      h('label', null, '公開類別 ', h('select', { on: { change: (e) => { cat = e.target.value; } } }, ...D.publishCategories.map(([v, t]) => h('option', { value: v, selected: v === cat }, t)))),
      h('div', { class: 'bulk-list' }, cand.map(card)),
      h('div', { class: 'nav bulk-foot' }, h('button', { type: 'button', on: { click: () => dlg.close() } }, '取消'), countEl, okBtn)].filter(Boolean));
    refresh(); dlg.showModal(); dlg.scrollTop = 0;
  }

  // ---------- 匯出：預覽、驗證、下載 ----------
  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove();
  }
  const csvCell = (v) => { const t = String(v ?? ''); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  function buildExport() {
    const errors = [], warnings = [], rows = [], items = {}, add = [], edit = {}, summary = [];
    const usedIds = new Set(D.items.map((i) => i.id));
    for (const it of D.items) {
      const d = state.decisions[it.id]; if (!d) continue;
      const c = changes(it);
      if (d.status === 'approved') {
        if (Object.keys(c).length) errors.push(`${it.id}：已核准但內容有修改（核准應已失效，請重新選擇狀態）`);
        if (!d.publishCategory) errors.push(`${it.id}：核准缺少公開類別`);
        if (!(d.approvedBy || state.reviewer).trim()) errors.push(`${it.id}：核准缺少審核人`);
        if (d.baseHash !== it.contentHash) errors.push(`${it.id}：核准的版本與目前題目不同`);
        if (it.protection.usedInExam && !d.allowExamUsed) errors.push(`${it.id}：評量保護題未逐題確認`);
        if (it.protection.inUpcomingSelection && !d.confirmNotUpcomingExam) errors.push(`${it.id}：出題選單題未逐題確認`);
        rows.push([it.id, 'student', 'published', d.publishCategory, d.approvedBy || state.reviewer.trim(), d.approvedAt || today(), it.contentHash, it.protection.usedInExam ? 'true' : '', it.protection.inUpcomingSelection ? 'true' : '', it.revision, it.node, it.trial, plain(it.game.stem).slice(0, 80)]);
        summary.push(`核准 ${it.id}（${CAT[d.publishCategory] || d.publishCategory}）`);
      }
      // 內容修改
      if (c.explanation != null && !plain(c.explanation)) errors.push(`${it.id}：解析不可為空`);
      if (c.stem != null && !plain(c.stem)) errors.push(`${it.id}：題幹不可為空`);
      if (c.options) { if (c.options.some((t) => !plain(t))) errors.push(`${it.id}：選項不可為空`); if (new Set(c.options.map(plain)).size !== c.options.length) errors.push(`${it.id}：選項重複`); }
      const noteOnly = d.notes && d.notes.trim();
      if (it.isGameOnly) {
        const e = {};
        if (c.explanation != null) e.explanation = c.explanation;
        if (c.hint != null) e.hint = c.hint;
        if (c.stem != null) e.stem = c.stem;
        if (c.options) e.options = it.game.options.map((o, i) => ({ id: o.id, text: c.options[i] }));
        if (Object.keys(e).length) { edit[it.id] = e; summary.push(`修改遊戲專用題 ${it.id}：${Object.keys(e).join('、')}`); }
        if (noteOnly) items[it.id] = { ...(items[it.id] || {}), notes: `[教師] ${d.notes.trim()}` };
      } else {
        const o = {};
        if (c.explanation != null) o[it.originalHasExplanation ? 'explanationOverride' : 'explanation'] = c.explanation;
        if (c.hint != null) o.hint = c.hint;
        if (noteOnly) o.notes = `[教師] ${d.notes.trim()}`;
        if (Object.keys(o).length) { items[it.id] = o; if (c.explanation != null || c.hint != null) summary.push(`修改 ${it.id}：${Object.keys(o).filter((k) => k !== 'notes').join('、')}`); }
        if (c.stem != null || c.options) {
          let nid = `${it.chapter}-REV-${it.id}`, k = 2;
          while (usedIds.has(nid)) nid = `${it.chapter}-REV-${it.id}-${k++}`;
          usedIds.add(nid);
          const q = { id: nid, chapter: it.chapter, section: it.node, conceptTags: it.conceptTags, type: it.type, difficulty: it.difficulty, textFormat: it.textFormat,
            stem: c.stem != null ? c.stem : it.game.stem, answer: it.game.answer, explanation: c.explanation != null ? c.explanation : it.game.explanation,
            ...(it.game.options ? { options: it.game.options.map((op, i) => ({ id: op.id, text: c.options ? c.options[i] : op.text })) } : {}),
            ...((c.hint != null ? c.hint : it.game.hint) ? { hint: c.hint != null ? c.hint : it.game.hint } : {}),
            ...(it.game.media && it.game.media.length ? { media: it.game.media } : {}), ...(it.game.table ? { table: it.game.table } : {}) };
          add.push({ derivedFrom: it.id, recommendation: 'approve', notes: `教師修正提案（審核中心 ${today()}）${d.notes ? '：' + d.notes.trim() : ''}`, question: q });
          summary.push(`新增遊戲專用修正版 ${nid}（衍生自 ${it.id}；主題庫不變）`);
          warnings.push(`${it.id}：題幹／選項修改會建立新題 ${nid}，原題仍保留，請另外決定原題是否暫緩。`);
        }
      }
    }
    const head = ['id', 'publish', 'gameStatus', 'publishCategory', 'reviewedBy', 'reviewedAt', 'contentHash', 'allowExamUsed', 'confirmNotUpcomingExam', '參考_版本', '參考_節點', '參考_知識試煉', '參考_題幹'];
    const csv = '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
    const patch = { patchVersion: 1, author: 'teacher', createdAt: today(), description: `私人教師題庫審核中心匯出（審核人：${state.reviewer || '未填'}；資料集 ${D.datasetId}）`, items,
      ...(add.length || Object.keys(edit).length ? { gameQuestions: { add, edit } } : {}) };
    return { errors, warnings, summary, csv, patch, approved: rows.length, contentChanges: Object.keys(items).length + add.length + Object.keys(edit).length };
  }
  function showExport() {
    const x = buildExport();
    const dlg = $('#dlg');
    dlg.replaceChildren(...[h('h2', null, '匯出預覽與驗證'),
      h('p', null, `核准 ${x.approved} 題（CSV）｜內容修正 ${x.contentChanges} 項（patch）`),
      x.errors.length ? h('div', { class: 'bad' }, h('b', null, `驗證錯誤 ${x.errors.length} 項（修正後才能下載）`), h('ul', null, x.errors.map((e) => h('li', null, e)))) : h('p', { class: 'ok' }, '✓ 驗證通過'),
      x.warnings.length ? h('div', { class: 'warn' }, h('b', null, '提醒'), h('ul', null, x.warnings.map((e) => h('li', null, e)))) : null,
      h('details', { open: true }, h('summary', null, `變更摘要（${x.summary.length}）`), h('ul', { class: 'small' }, x.summary.map((s) => h('li', null, s)))),
      h('details', null, h('summary', null, 'patch 內容'), h('pre', null, JSON.stringify(x.patch, null, 1))),
      h('p', { class: 'muted small' }, '交給 Claude 後會再以 merge-overlay-patch 產生合併預覽並驗證，經你確認才寫入；主題庫永遠唯讀。'),
      h('div', { class: 'nav' },
        h('button', { type: 'button', on: { click: () => dlg.close() } }, '關閉'),
        h('span', null,
          h('button', { type: 'button', disabled: !!x.errors.length || !x.approved, on: { click: () => download(`教師核准表_審核中心_${today()}.csv`, x.csv, 'text/csv') } }, '下載核准 CSV'), ' ',
          h('button', { type: 'button', class: 'primary', disabled: !!x.errors.length || !x.contentChanges, on: { click: () => download(`題庫修正patch_審核中心_${today()}.json`, JSON.stringify(x.patch, null, 1), 'application/json') } }, '下載修正 patch')))].filter(Boolean));
    dlg.showModal();
  }

  // ---------- 進度匯出／匯入 ----------
  $('#btn-export-progress').addEventListener('click', () => download(`審核進度_${today()}.json`, JSON.stringify({ tool: D.tool, kind: 'review-progress', schema: 1, seasonId: D.seasonId, datasetId: D.datasetId, exportedAt: nowIso(), ...state }, null, 1), 'application/json'));
  $('#import-progress').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const x = JSON.parse(await f.text());
      if (x.kind !== 'review-progress' || x.seasonId !== D.seasonId || typeof x.decisions !== 'object') throw new Error('不是本工具的審核進度檔');
      let merged = 0, stale = 0;
      for (const [id, d] of Object.entries(x.decisions)) {
        const it = byId.get(id); if (!it) continue;
        const cur = state.decisions[id];
        if (cur && (cur.updatedAt || '') >= (d.updatedAt || '')) continue;
        const nd = { ...fresh(it), ...d };
        if (nd.baseHash !== it.contentHash) { if (nd.status === 'approved') nd.status = 'pending'; nd.stale = true; nd.baseHash = it.contentHash; nd.approvedAt = ''; stale++; }
        state.decisions[id] = nd; merged++;
      }
      if (!state.reviewer && x.reviewer) state.reviewer = x.reviewer;
      save(); $('#reviewer').value = state.reviewer; renderStats(); renderList(); renderDetail();
      alert(`已匯入 ${merged} 題的審核紀錄${stale ? `（其中 ${stale} 題內容已更新，已退回待審核）` : ''}。`);
    } catch (err) { alert('匯入失敗：' + err.message); }
  });

  // ---------- 啟動 ----------
  $('#reviewer').value = state.reviewer || '';
  $('#reviewer').addEventListener('input', (e) => { state.reviewer = e.target.value; save(); renderDetail(); });
  $('#btn-export').addEventListener('click', showExport);
  $('#btn-bulk').addEventListener('click', showBulk);
  fc.addEventListener('change', (e) => { F.chapter = e.target.value; renderList(); });
  $('#f-status').addEventListener('change', (e) => { F.status = e.target.value; renderList(); });
  $('#f-q').addEventListener('input', (e) => { F.q = e.target.value; renderList(); });
  $('#f-protected').addEventListener('change', (e) => { F.prot = e.target.checked; renderList(); });
  $('#f-graph').addEventListener('change', (e) => { F.graph = e.target.checked; renderList(); });
  document.addEventListener('keydown', (e) => { if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); move(1); } if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); move(-1); } });
  window.addEventListener('beforeunload', () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } });
  current = byId.has(state.lastId) ? state.lastId : D.items[0] && D.items[0].id;
  renderStats(); renderList(); renderDetail();
  window.__review = { state, buildExport, D, showBulk }; // 測試用
})();
