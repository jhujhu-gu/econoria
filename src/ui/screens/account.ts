import { mockAccountPicker } from '../../cloud/mock.ts';
import type { App } from '../../app.ts';
import { h, confirmDialog, toast } from '../dom.ts';
import { icon } from '../common.ts';
import { L, characterName } from '../../lexicon.ts';
import { friendlyError, isInAppBrowser, newReportKey, reportCode, REPORT_CATEGORIES, REPORT_STATUS, type ReportCategory, type ReportContext, type ReportDoc } from '../../cloud/types.ts';
import { SYNC_LABEL, guestImportable } from '../../cloud/session.ts';
import { loadSave, migrate, freshSave } from '../../store/save.ts';
import { levelInfo } from '../../engine/game.ts';

const reload = (hash = '#/account') => { location.hash = hash; location.reload(); };
// 登入或送出加入申請後重新載入：若已可遊玩，直接帶到「選擇喵險家」或地圖，學生不必自己找入口（教師 2026-11-29 回饋）
const AFTER_AUTH = 'econoria.afterAuth';
const markAfterAuth = () => { try { sessionStorage.setItem(AFTER_AUTH, '1'); } catch { /* 無法使用時維持原流程 */ } };

/** 學生資料使用說明（簡明版；完整版見 docs/STUDENT_DATA_NOTICE.md） */
export function privacyNotice() {
  return h('div', { class: 'paper privacy', 'data-testid': 'privacy-notice' },
    h('h2', null, '學生資料使用說明'),
    h('ul', null,
      h('li', null, '目的：記錄你在艾可諾亞的經濟學練習進度，讓你換裝置也能繼續，並讓任課老師了解學習情況。'),
      h('li', null, '收集的資料：Google 帳號的識別碼與電子郵件（用於登入）、班級、座號、姓名（由老師確認身分）、遊戲暱稱與角色、作答紀錄與遊戲進度、你送出的問題回報。'),
      h('li', null, '不收集：位置、電話、聯絡方式、Google 密碼，或與經濟學學習無關的資料。'),
      h('li', null, '誰看得到：只有你的任課老師能看到你的姓名、座號與學習紀錄；其他同學看不到。'),
      h('li', null, '性質：遊戲判分由你的裝置計算，屬於練習性學習紀錄，不是正式成績。'),
      h('li', null, '保存與刪除：學期結束後由老師封存；需要刪除時由老師依學校規定處理。')));
}

function loginBox(app: App, msg: HTMLElement) {
  const inApp = typeof navigator !== 'undefined' && isInAppBrowser(navigator.userAgent);
  const go = async (mode: 'popup' | 'redirect') => {
    msg.textContent = '登入中…';
    const r = await app.cloud!.backend.signIn(mode);
    if (r.ok) { markAfterAuth(); reload('#/account'); return; }
    if (r.redirecting) { msg.textContent = '正在前往 Google 登入頁…'; return; }
    msg.textContent = friendlyError(r.code);
  };
  return h('div', { class: 'stack' },
    inApp ? h('div', { class: 'banner warn', 'data-testid': 'inapp-warning' }, h('p', null, friendlyError('in-app-browser')),
      h('div', { class: 'row wrap' },
        // LINE 支援 openExternalBrowser=1：在 LINE 內開啟此網址會改用手機預設瀏覽器
        h('a', { class: 'btn primary', 'data-testid': 'open-external', href: (() => { const u = new URL(location.href); u.searchParams.set('openExternalBrowser', '1'); return u.toString(); })() }, '用瀏覽器開啟'),
        h('button', { class: 'btn', 'data-testid': 'copy-url', on: { click: async () => {
          const u = new URL(location.href); u.searchParams.delete('openExternalBrowser'); u.hash = '';
          try { await navigator.clipboard.writeText(u.toString()); toast('已複製網址，請貼到 Chrome 或 Safari 開啟。'); } catch { prompt('請長按複製這個網址，再貼到 Chrome 或 Safari：', u.toString()); }
        } } }, '複製網址'))) : null,
    app.cloud!.backend.kind === 'mock' ? mockAccountPicker('mock-student-1') : null,
    h('button', { class: 'btn primary big', 'data-testid': 'google-login', disabled: inApp, on: { click: () => go('popup') } }, '使用 Google 帳號登入'),
    (app.cloud!.backend as { redirectSupported?: () => boolean }).redirectSupported?.() === false ? h('p', { class: 'small muted' }, '登入視窗沒出現？請允許這個網站的彈出式視窗，再按一次登入。') : h('button', { class: 'btn ghost small', 'data-testid': 'google-login-redirect', disabled: inApp, on: { click: () => go('redirect') } }, '登入視窗沒出現？改用整頁登入'),
    msg);
}

export function renderAccount(app: App, root: HTMLElement) {
  const c = app.cloud;
  if (!c) { root.append(h('section', { class: 'page' }, h('h1', null, '帳號'), h('p', { class: 'paper note' }, '目前是訪客或教師測試模式，進度只存在這台裝置，不連雲端。'))); return; }
  const msg = h('p', { class: 'error', role: 'alert', 'data-testid': 'account-msg' });
  const stage = app.cloudStage;
  let after = false; try { after = sessionStorage.getItem(AFTER_AUTH) === '1'; } catch { /* ignore */ }
  if (after) { try { sessionStorage.removeItem(AFTER_AUTH); } catch { /* ignore */ } }
  if (after && stage === 'ready' && c.status !== 'conflict') {
    location.replace(!app.save.profile ? '#/select' : app.save.tutorialDone ? '#/world' : '#/tutorial');
    return;
  }
  const page = h('section', { class: 'page account' }, h('h1', null, icon('quest', 'ic md'), '冒險者帳號'));
  root.append(page);

  if (stage === 'signed-out') {
    page.append(h('p', { class: 'muted' }, '正式學習模式需要用學校提供的 Google 帳號登入，進度會存到雲端，換電腦或手機也能繼續。'), loginBox(app, msg));
    return;
  }
  const who = h('p', { class: 'muted small' }, `已登入：${c.user?.email ?? c.user?.uid}　`, h('button', { class: 'btn ghost small', on: { click: () => doSignOut(app) } }, '登出'));
  if (stage === 'need-privacy') {
    page.append(who, privacyNotice(), h('button', { class: 'btn primary big', 'data-testid': 'privacy-ack', on: { click: async () => {
      try { await c.ackPrivacy(); reload(); } catch (e: any) { msg.textContent = friendlyError(e?.code ?? 'unknown'); }
    } } }, '我已了解，繼續'), msg);
    return;
  }
  if (stage === 'need-join' || stage === 'rejected' || stage === 'removed') {
    page.append(...[who, stage !== 'need-join' ? h('p', { class: 'banner warn' }, stage === 'rejected' ? `老師退回了你的加入申請。${c.membership?.teacherNote ? '老師說明：' + c.membership.teacherNote : ''}請確認座號與姓名後重新申請。` : '你已被移出這個班級，無法再以這個班級身分記錄學習。如果是誤會，請老師在教師管理中心重新核准你；要加入其他班級，請輸入新班級的加入代碼。') : null,
      joinForm(app, msg)].filter((x): x is NonNullable<typeof x> => !!x) as Node[]);
    return;
  }
  if (stage === 'pending') {
    const m = c.membership!;
    page.append(who, h('div', { class: 'paper', 'data-testid': 'join-pending' },
      h('h2', null, '等待老師確認'),
      h('p', null, `已送出加入申請：座號 ${m.seatNo}、${m.realName}。老師確認後就能開始冒險。`),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn primary', 'data-testid': 'recheck', on: { click: () => reload() } }, '重新檢查'),
        h('button', { class: 'btn ghost', on: { click: () => { page.replaceChildren(h('h1', null, '修改加入申請'), joinForm(app, msg)); } } }, '修改申請'))), msg);
    return;
  }
  // ready
  const pend = app.pendingApproval;
  page.append(...[who,
    pend ? h('div', { class: 'paper banner warn', 'data-testid': 'pending-play' },
      h('h2', null, '可以先開始冒險，老師稍後確認'),
      h('p', null, `已送出加入申請：座號 ${c.membership?.seatNo}、${c.membership?.realName}。你的存檔會正常保存；作答紀錄會先存在這台裝置，老師確認後自動上傳，不會遺失。老師確認前請先用同一台裝置遊玩。`),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn', 'data-testid': 'recheck', on: { click: () => reload() } }, '重新檢查'),
        h('button', { class: 'btn ghost', on: { click: () => { page.replaceChildren(h('h1', null, '修改加入申請'), joinForm(app, msg)); } } }, '修改申請'))) : null,
    syncPanel(app), guestImportPanel(app), conflictPanel(app),
    h('div', { class: 'paper' }, h('h2', null, '我的班級'),
      h('p', { 'data-testid': 'my-class' }, `座號 ${c.membership?.seatNo}　${c.membership?.realName}${pend ? '（等待老師確認）' : ''}（只有你和任課老師看得到）`)),
    h('div', { class: 'row wrap' },
      pend ? null : h('a', { class: 'btn', href: '#/reports', 'data-testid': 'my-reports' }, '我的回報'),
      pend ? null : h('button', { class: 'btn', 'data-testid': 'system-report', on: { click: () => openReport(app, systemContext(app)) } }, '冒險問題回報'),
      !app.save.profile ? h('a', { class: 'btn primary', href: '#/select', 'data-testid': 'go-select' }, `選擇${L.terms.player}`) : h('a', { class: 'btn primary', href: '#/world' }, '回到冒險')),
    h('details', { class: 'paper' }, h('summary', null, '學生資料使用說明'), privacyNotice())].filter((x): x is NonNullable<typeof x> => !!x) as Node[]);
}

function joinForm(app: App, msg: HTMLElement) {
  const c = app.cloud!;
  const code = h('input', { class: 'field', maxLength: 16, autocomplete: 'off', placeholder: '例如 ABCD2345', 'data-testid': 'join-code', style: { textTransform: 'uppercase' } });
  const info = h('div');
  let found: { classId: string; code: string; className: string } | null = null;
  const seat = h('input', { class: 'field', type: 'number', min: 1, max: 99, inputMode: 'numeric', 'data-testid': 'join-seat', value: c.membership?.seatNo ?? '' });
  const name = h('input', { class: 'field', maxLength: 20, 'data-testid': 'join-name', value: c.membership?.realName ?? '' });
  const look = async () => {
    msg.textContent = '';
    const r = await c.backend.lookupJoinCode(code.value);
    if (!r || !r.active) { found = null; info.replaceChildren(h('p', { class: 'error' }, '找不到這個加入代碼，或代碼已停用。請向老師確認。')); return; }
    found = { classId: r.classId, code: r.code, className: r.className };
    info.replaceChildren(h('p', { class: 'paper note', 'data-testid': 'join-class' }, `${r.schoolYear} 學年度第 ${r.semester} 學期｜${r.className}`));
  };
  const submit = async () => {
    if (!found) { msg.textContent = '請先輸入並確認加入代碼。'; return; }
    const n = Number(seat.value);
    if (!Number.isInteger(n) || n < 1 || n > 99) { msg.textContent = '座號請輸入 1～99。'; return; }
    if (!name.value.trim()) { msg.textContent = '請輸入姓名（老師用來確認身分，其他同學看不到）。'; return; }
    try { await c.join({ classId: found.classId, code: found.code, seatNo: n, realName: name.value.trim(), nickname: '' }); markAfterAuth(); reload(); }
    catch (e: any) { msg.textContent = friendlyError(e?.code ?? 'unknown'); }
  };
  return h('div', { class: 'paper stack', 'data-testid': 'join-form' },
    h('h2', null, '加入班級'),
    h('label', { class: 'field-label' }, '班級加入代碼（向老師索取）'), h('div', { class: 'row' }, code, h('button', { class: 'btn', 'data-testid': 'join-lookup', on: { click: look } }, '確認代碼')), info,
    h('label', { class: 'field-label' }, '座號'), seat,
    h('label', { class: 'field-label' }, '姓名（老師確認身分用，其他同學看不到）'), name,
    h('button', { class: 'btn primary big', 'data-testid': 'join-submit', on: { click: submit } }, '送出加入申請'), msg);
}

function syncPanel(app: App) {
  const c = app.cloud!;
  const box = h('div', { class: 'paper', 'data-testid': 'sync-panel' });
  const draw = () => box.replaceChildren(h('h2', null, '雲端存檔'),
    h('p', null, '狀態：', h('b', { 'data-testid': 'sync-status', 'data-status': c.status }, SYNC_LABEL[c.status]), c.lastError ? h('small', { class: 'muted' }, `（${c.lastError}）`) : null),
    h('p', { class: 'small muted' }, `雲端版本 ${c.baseRev}｜待上傳作答紀錄 ${c.pendingAttempts()} 筆｜這台裝置 ${c.deviceId}`),
    h('button', { class: 'btn', 'data-testid': 'sync-now', disabled: c.status === 'conflict', on: { click: async () => { const ok = await app.syncNow('manual'); toast(ok ? '已同步' : SYNC_LABEL[c.status]); draw(); } } }, '立即同步'));
  draw(); c.onChange(() => draw());
  return box;
}

function conflictPanel(app: App) {
  const c = app.cloud!;
  if (c.status !== 'conflict') return null;
  const r = c.conflictRemote; const local = app.save;
  const desc = (s: any) => { if (!s) return '（沒有資料）'; const d = migrate(s).data; const stats: any[] = Object.values(d.questionStats ?? {}); const last = stats.reduce((m: string, x: any) => (x.lastAnsweredAt > m ? x.lastAnsweredAt : m), ''); return `${L.terms.levelShort} ${levelInfo(d.ledger.xp, app.rewards.level).level}｜${L.terms.currency} ${d.ledger.coins}｜完整修復 ${Object.values(d.nodes).filter((n) => n.status === 'cleared').length}｜作答 ${stats.reduce((n: number, x: any) => n + (x.attempts ?? 0), 0)} 題｜最後作答 ${last ? new Date(last).toLocaleString('zh-TW', { hour12: false }) : '—'}`; };
  const pick = async (choice: 'remote' | 'local') => {
    const ok = await confirmDialog(choice === 'remote' ? '使用雲端存檔？這台裝置上的進度會另存成備份（老師可協助查詢），不會直接刪除。' : '使用這台裝置的存檔？雲端目前的存檔會另存成備份。', '確定', '取消');
    if (!ok) return;
    await c.resolveConflict(choice);
    reload('#/account');
  };
  return h('div', { class: 'paper banner warn', 'data-testid': 'conflict-panel' },
    h('h2', null, '存檔衝突待處理'),
    h('p', null, '你在另一台裝置也玩過，雲端存檔和這台裝置的存檔不一樣。為了避免獎勵重複或進度遺失，系統不會自動合併，請選擇要保留哪一份（另一份會存成備份）。作答學習紀錄兩邊都會保留。'),
    h('p', null, h('b', null, '雲端：'), desc(r?.data), r ? `（版本 ${r.rev}，裝置 ${r.deviceId}）` : ''),
    h('p', null, h('b', null, '這台裝置：'), desc(local)),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', 'data-testid': 'use-cloud', on: { click: () => pick('remote') } }, '使用雲端存檔'),
      h('button', { class: 'btn', 'data-testid': 'use-local', on: { click: () => pick('local') } }, '使用這台裝置的存檔')));
}

/** 第一次登入：若這台裝置有「只含正式題池」的訪客存檔，可選擇匯入（一次、不合併） */
function guestImportPanel(app: App) {
  if (app.save.profile || app.cloud?.cfg.allowGuestImport !== true) return null;
  let guest: ReturnType<typeof loadSave> | null = null;
  try { guest = localStorage.getItem('econoria.save') ? loadSave(localStorage) : null; } catch { guest = null; }
  if (!guest?.data.profile) return null;
  const chk = guestImportable(guest.data);
  return h('div', { class: 'paper', 'data-testid': 'guest-import' },
    h('h2', null, '這台裝置有訪客存檔'),
    chk.ok ? h('p', null, `暱稱「${guest.data.profile.nickname}」。可以匯入成你的雲端存檔（只能匯入一次，原檔會保留為備份）。`) : h('p', { class: 'muted' }, chk.reason + '將建立新的雲端存檔，原本的訪客存檔保留在這台裝置。'),
    chk.ok ? h('button', { class: 'btn', 'data-testid': 'guest-import-btn', on: { click: async () => {
      if (!(await confirmDialog('匯入訪客存檔到雲端？匯入後兩份不會再合併。'))) return;
      const g = guest!.data;
      try { localStorage.setItem('econoria.save.guest-backup-' + Date.now(), JSON.stringify(g)); localStorage.removeItem('econoria.save'); } catch { /* ignore */ }
      Object.assign(app.save, { ...g, attempts: [] });
      app.persist(); await app.syncNow('import'); reload('#/world');
    } } }, '匯入訪客存檔') : null);
}

async function doSignOut(app: App) {
  const c = app.cloud!;
  const unsynced = c.hasUnsynced();
  const msg = unsynced ? '還有進度尚未同步到雲端（可能目前離線）。現在登出會先保留在這台裝置，下次用同一帳號登入時再上傳。確定登出？' : '登出並清除這台裝置上的帳號暫存？（共用電腦請務必登出）';
  if (!(await confirmDialog(msg, '登出', '取消'))) return;
  await c.signOut(!unsynced);
  reload('#/');
}

// ---------- 問題回報 ----------
export function systemContext(app: App): ReportContext {
  return { kind: 'system', appVersion: (window as any).__econoriaVersion ?? '', hearts: undefined, coins: app.save.ledger.coins, inventory: { ...app.save.inventory }, recentItemLog: app.save.itemLog.slice(-10), route: location.hash };
}
export function openReport(app: App, ctx: ReportContext, defaultCat: ReportCategory = ctx.kind === 'question' ? 'answer-wrong' : 'save-system') {
  const c = app.cloud;
  if (!c || app.cloudStage !== 'ready') { toast('問題回報需要登入正式學習模式。'); return; }
  if (app.pendingApproval) { toast('老師確認你的加入申請後，才能送出問題回報。'); return; }
  const cats = Object.entries(REPORT_CATEGORIES).filter(([k]) => ctx.kind === 'question' ? true : ['display', 'hearts', 'coins-items', 'save-system'].includes(k));
  const sel = h('select', { class: 'field', 'data-testid': 'report-category' }, cats.map(([k, v]) => h('option', { value: k, selected: k === defaultCat }, v)));
  const text = h('textarea', { class: 'field', rows: 4, maxLength: 1000, 'data-testid': 'report-message', placeholder: '請寫下你發現的問題；如果是答案或解析，可以寫你的解題過程。' });
  const err = h('p', { class: 'error', role: 'alert' });
  const reportKey = newReportKey();
  const dlg = h('dialog', { class: 'dialog report-dialog', 'aria-label': '回報問題' },
    h('h2', null, ctx.kind === 'question' ? '回報題目問題' : '冒險問題回報'),
    h('label', { class: 'field-label' }, '問題類型'), sel,
    h('label', { class: 'field-label' }, '說明'), text,
    h('p', { class: 'small muted' }, ctx.kind === 'question' ? `會自動附上：題目 ${ctx.questionId}（版本 ${ctx.revision}）、你的作答與判定、遊戲版本。` : '會自動附上：遊戲版本、喵幣與道具數量、最近的道具紀錄。'),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', on: { click: () => dlg.close() } }, '取消'),
      h('button', { class: 'btn primary', 'data-testid': 'report-submit', on: { click: async (e: Event) => {
        const b = e.currentTarget as HTMLButtonElement;
        if (!text.value.trim()) { err.textContent = '請寫下問題說明。'; return; }
        b.disabled = true;
        try {
          const id = await c.backend.createReport({ uid: c.user!.uid, classId: c.membership!.classId, category: sel.value as ReportCategory, message: text.value.trim(), context: ctx, appVersion: ctx.appVersion, nickname: app.save.profile?.nickname ?? '' }, reportKey);
          dlg.close(); toast(`已送出回報（編號 ${reportCode(id)}），狀態：待審核。可在「我的回報」查看。`);
        } catch (e2: any) { err.textContent = friendlyError(e2?.code ?? 'unknown'); b.disabled = false; }
      } } }, '送出回報')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
}

export function renderMyReports(app: App, root: HTMLElement) {
  const c = app.cloud;
  const page = h('section', { class: 'page' }, h('h1', null, '我的回報'));
  root.append(page);
  if (!c || app.cloudStage !== 'ready') { page.append(h('p', { class: 'paper note' }, '問題回報需要登入正式學習模式。')); return; }
  const list = h('div', { 'data-testid': 'report-list' }, h('p', { class: 'muted' }, '讀取中…'));
  page.append(h('div', { class: 'row' }, h('button', { class: 'btn', on: { click: () => openReport(app, systemContext(app)) } }, '冒險問題回報')), list);
  c.backend.listMyReports(c.user!.uid).then((rs: ReportDoc[]) => {
    if (!rs.length) { list.replaceChildren(h('p', { class: 'paper note' }, '還沒有回報紀錄。')); return; }
    list.replaceChildren(...rs.map((r) => {
      const resp = h('div', { class: 'small' });
      return h('details', { class: 'paper', 'data-testid': 'report-item' },
        h('summary', null, h('b', null, reportCode(r.id)), ` ${REPORT_CATEGORIES[r.category]}｜`, h('span', { class: 'badge', 'data-testid': 'report-status' }, REPORT_STATUS[r.status]), ` ${r.createdAt ? new Date(r.createdAt).toLocaleString('zh-TW', { hour12: false }) : ''}`),
        h('p', null, r.message), r.context?.questionId ? h('p', { class: 'small muted' }, `題目 ${r.context.questionId}（版本 ${r.context.revision}）`) : null, resp,
      );
    }));
    list.querySelectorAll('details').forEach((d, i) => d.addEventListener('toggle', async () => {
      if (!(d as HTMLDetailsElement).open || d.getAttribute('data-loaded')) return;
      d.setAttribute('data-loaded', '1');
      const box = d.lastElementChild as HTMLElement;
      try { const res = await c.backend.listResponses(rs[i].id); box.replaceChildren(...(res.length ? res.map((x) => h('p', { class: 'teacher-reply', 'data-testid': 'teacher-reply' }, h('b', null, '老師回覆：'), x.message)) : [h('p', { class: 'muted' }, '老師尚未回覆。')])); }
      catch (e: any) { box.textContent = friendlyError(e?.code ?? 'unknown'); }
    }));
  }).catch((e: any) => list.replaceChildren(h('p', { class: 'error' }, friendlyError(e?.code ?? 'unknown'))));
}

export { characterName, freshSave };
