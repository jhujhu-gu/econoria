/**
 * ECONORIA 教師管理中心（teacher.html）。
 * 權限：必須 Google 登入，且 Firestore 的 teacherRoles/<UID> 由主控台建立（active＝true）。
 * 畫面上的按鈕限制只是方便；真正的權限由 firebase/firestore.rules 強制（學生或他班教師即使改程式也讀不到）。
 */
import { mockAccountPicker } from '../cloud/mock.ts';
import '../styles.css';
import './teacher.css';
import { h, confirmDialog, toast } from '../ui/dom.ts';
import { setLexicon, L, regionName, trialName, type Lexicon } from '../lexicon.ts';
import type { QuestionFile, SeasonData, Question } from '../types.ts';
import type { AttemptRecord, ClassDoc, CloudConfig, Membership, ProgressDoc, ReportDoc, ReportStatus } from '../cloud/types.ts';
import { REPORT_CATEGORIES, REPORT_STATUS, friendlyError, reportCode } from '../cloud/types.ts';
import { chooseCloudMode, setupCloud } from '../cloud/index.ts';
import type { CloudSession } from '../cloud/session.ts';
import { classOverview, lastActiveOf, groupAttempts, itemStats, newJoinCode, pct, toCSV, weakTags } from './analytics.ts';

const getJSON = async <T>(p: string): Promise<T | null> => { try { const r = await fetch('./' + p, { cache: 'no-cache' }); return r.ok ? ((await r.json()) as T) : null; } catch { return null; } };
const fmt = (t?: string | null) => (t ? new Date(t).toLocaleString('zh-TW', { hour12: false }) : '—');
const download = (name: string, text: string) => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: name }); document.body.append(a); a.click(); a.remove(); };

interface State { cloud: CloudSession; uid: string; season: SeasonData; questions: Map<string, Question>; classes: ClassDoc[]; classId: string | null; tab: string;
  members: Membership[] | null; progress: ProgressDoc[] | null; attempts: AttemptRecord[]; attemptsNext: string | null; attemptsLoaded: boolean; reports: ReportDoc[] | null }

async function boot() {
  const root = document.getElementById('app')!;
  const params = new URLSearchParams(location.search);
  const [season, lex, cfg] = await Promise.all([getJSON<SeasonData>('data/seasons/season-01.json'), getJSON<Lexicon>('data/lexicon.json'), getJSON<CloudConfig>('data/config/cloud.json')]);
  if (!season || !lex) { root.textContent = '資料載入失敗。'; return; }
  const SEASON: SeasonData = season;
  setLexicon(lex);
  const pick = chooseCloudMode(cfg, params, season, false, false);
  if (pick.mode === 'off') {
    root.replaceChildren(h('main', { class: 'page' }, h('h1', null, '教師管理中心'), h('p', { class: 'paper note', 'data-testid': 'cloud-off' }, `雲端尚未啟用（${pick.reason}）。請依 FIREBASE_SETUP_CHECKLIST.md 設定 Firebase 後再使用。`)));
    return;
  }
  let setup: Awaited<ReturnType<typeof setupCloud>>;
  try { setup = await setupCloud(cfg, pick.mode, 'teacher-center', season.id); }
  catch (e: any) { root.replaceChildren(h('main', { class: 'page' }, h('h1', null, '教師管理中心'), h('p', { class: 'paper error', role: 'alert', 'data-testid': 'cloud-error' }, friendlyError(e?.code ?? 'unknown')))); return; }
  const cloud = setup.session!;
  const user = cloud.backend.currentUser();
  const banner = pick.mode === 'mock' ? h('p', { class: 'banner warn' }, '模擬雲端模式：資料只存在這個瀏覽器，用於測試流程，不是 Firebase。') : null;
  if (!user) {
    const msg = h('p', { class: 'error' });
    root.replaceChildren(h('main', { class: 'page' }, banner, h('h1', null, '教師管理中心'), h('p', { class: 'muted' }, '請用教師的 Google 帳號登入。'),
      cloud.backend.kind === 'mock' ? mockAccountPicker('mock-teacher-1') : '',
      h('button', { class: 'btn primary big', 'data-testid': 't-login', on: { click: async () => { const r = await cloud.backend.signIn('popup'); if (r.ok) location.reload(); else if (!r.redirecting) msg.textContent = friendlyError(r.code); } } }, '使用 Google 帳號登入'), msg));
    return;
  }
  const role = await cloud.backend.getTeacherRole(user.uid).catch(() => null);
  if (!role || role.active !== true || !['teacher', 'admin'].includes(role.role)) {
    root.replaceChildren(h('main', { class: 'page' }, banner, h('h1', null, '教師管理中心'),
      h('div', { class: 'paper', 'data-testid': 'no-role' },
        h('h2', null, '這個帳號沒有教師權限'),
        h('p', null, `目前登入：${user.email ?? ''}`),
        h('p', null, '你的 Firebase UID：', h('code', { 'data-testid': 'my-uid' }, user.uid)),
        h('p', { class: 'small' }, '教師權限不能從網頁自行開啟。請由專案管理者在 Firebase 主控台 → Firestore → teacherRoles 集合，新增文件 ID＝上面的 UID，欄位 role＝"teacher"、active＝true（步驟見 FIREBASE_SETUP_CHECKLIST.md）。')),
      h('button', { class: 'btn', on: { click: async () => { await cloud.backend.signOut(); location.reload(); } } }, '登出')));
    return;
  }
  // 只載入公開（已核准）題目文字，用於題目分析的顯示；私人題庫不在網站上
  const questions = new Map<string, Question>();
  // 合成驗收題只存在於教師測試版（公開版已移除，檔案不存在時自動略過），讓題目分析能顯示 SYN- 題幹
  for (const f of [...season.questionFiles, 'data/questions/synthetic.official.json']) { const d = await getJSON<QuestionFile>(f); for (const q of d?.questions ?? []) if (q.mode !== 'demo') questions.set(q.id, q); }
  const S: State = { cloud, uid: user.uid, season: SEASON, questions, classes: [], classId: null, tab: params.get('tab') ?? 'classes', members: null, progress: null, attempts: [], attemptsNext: null, attemptsLoaded: false, reports: null };
  const shell = h('div', { class: 'teacher-shell' });
  root.replaceChildren(shell);
  const audit = (action: string, target: string, detail: Record<string, unknown> = {}) => cloud.backend.audit(S.uid, { action, classId: S.classId, target, detail }).catch(() => undefined);

  // 班級排序（教師回饋 2026-11-29）：正式班在前 → 名稱以「【測試】」開頭的測試班 → 封存班；同類依學年、學期新到舊，再依班名。
  // 選單預設停在「上次選的班級」（記在這台裝置）；沒有紀錄時停在第一個正式班。
  const isTest = (c: { name: string }) => c.name.trim().startsWith('【測試】');
  const LAST_KEY = () => `econoria.teacher.lastClass.${S.uid}`;
  const rememberClass = (id: string | null) => { try { if (id) localStorage.setItem(LAST_KEY(), id); } catch { /* ignore */ } };
  async function loadClasses() {
    S.classes = (await cloud.backend.listMyClasses(S.uid)).sort((a, b) => Number(a.archived) - Number(b.archived) || Number(isTest(a)) - Number(isTest(b)) || b.schoolYear - a.schoolYear || b.semester - a.semester || a.name.localeCompare(b.name, 'zh-Hant'));
    if (!S.classId || !S.classes.some((c) => c.id === S.classId)) {
      let last: string | null = null; try { last = localStorage.getItem(LAST_KEY()); } catch { /* ignore */ }
      S.classId = (last && S.classes.some((c) => c.id === last) ? last : null) ?? S.classes.find((c) => !c.archived && !isTest(c))?.id ?? S.classes.find((c) => !c.archived)?.id ?? S.classes[0]?.id ?? null;
    }
  }
  function resetClassData() { S.members = null; S.progress = null; S.attempts = []; S.attemptsNext = null; S.attemptsLoaded = false; S.reports = null; }
  const ensureMembers = async () => (S.members ??= await cloud.backend.listMemberships(S.classId!));
  const ensureProgress = async () => (S.progress ??= await cloud.backend.listProgress(S.classId!));
  const ensureReports = async () => (S.reports ??= await cloud.backend.listClassReports(S.classId!));
  async function loadMoreAttempts() { const r = await cloud.backend.listAttempts(S.classId!, { limit: 500, after: S.attemptsNext }); S.attempts.push(...r.items); S.attemptsNext = r.next; S.attemptsLoaded = true; }
  const memberOf = (uid: string) => S.members?.find((m) => m.uid === uid);
  const nameOf = (uid: string) => { const m = memberOf(uid); return m ? `${m.seatNo} ${m.realName}` : uid.slice(0, 6); };
  const attemptsBox = () => h('p', { class: 'small muted' }, `已載入 ${S.attempts.length} 筆作答紀錄（每次 500 筆，依時間由新到舊）`,
    S.attemptsNext ? h('button', { class: 'btn small', 'data-testid': 't-more', on: { click: async () => { await loadMoreAttempts(); draw(); } } }, '載入更多') : null);

  const TABS: [string, string][] = [['classes', '班級管理'], ['overview', '學習總覽'], ['student', '個別學生'], ['knowledge', '知識點分析'], ['items', '題目分析'], ['reports', '冒險回報中心'], ['export', '資料匯出']];
  async function draw() {
    const cls = S.classes.find((c) => c.id === S.classId) ?? null;
    const body = h('main', { class: 'page teacher-page', 'data-testid': 't-' + S.tab });
    shell.replaceChildren(
      h('header', { class: 'topbar' }, h('b', null, '艾可諾亞 教師管理中心'),
        h('span', { class: 'chips' },
          h('select', { class: 'field', 'aria-label': '班級', 'data-testid': 't-class', on: { change: (e: Event) => { S.classId = (e.target as HTMLSelectElement).value; rememberClass(S.classId); resetClassData(); draw(); } } },
            S.classes.length ? S.classes.map((c) => h('option', { value: c.id, selected: c.id === S.classId }, `${c.schoolYear}-${c.semester} ${c.name}${c.archived ? '（封存）' : ''}`)) : h('option', null, '尚未建立班級')),
          h('span', { class: 'muted small' }, user!.email ?? ''),
          h('button', { class: 'btn small ghost', on: { click: async () => { await cloud.backend.signOut(); location.reload(); } } }, '登出'))),
      banner ?? '',
      h('nav', { class: 'teacher-tabs', role: 'tablist' }, TABS.map(([k, label]) => h('button', { class: 'tab' + (S.tab === k ? ' active' : ''), role: 'tab', 'aria-selected': String(S.tab === k), 'data-testid': 'tab-' + k, on: { click: () => { S.tab = k; draw(); } } }, label))),
      body);
    try {
      if (S.tab !== 'classes' && !cls) { body.append(h('p', { class: 'paper note' }, '請先在「班級管理」建立班級。')); return; }
      if (S.tab === 'classes') await tabClasses(body, cls);
      else if (S.tab === 'overview') await tabOverview(body);
      else if (S.tab === 'student') await tabStudent(body);
      else if (S.tab === 'knowledge') await tabKnowledge(body);
      else if (S.tab === 'items') await tabItems(body);
      else if (S.tab === 'reports') await tabReports(body);
      else if (S.tab === 'export') await tabExport(body, cls!);
    } catch (e: any) { body.append(h('p', { class: 'error', role: 'alert' }, friendlyError(e?.code ?? 'unknown'))); }
  }

  // ---------- 班級管理 ----------
  async function tabClasses(body: HTMLElement, cls: ClassDoc | null) {
    const name = h('input', { class: 'field', maxLength: 40, placeholder: '例如：商二甲', 'data-testid': 'new-class-name' });
    const yr = h('input', { class: 'field', type: 'number', value: 115, 'data-testid': 'new-class-year' });
    const sem = h('select', { class: 'field', 'data-testid': 'new-class-sem' }, h('option', { value: 1 }, '第 1 學期'), h('option', { value: 2 }, '第 2 學期'));
    body.append(h('div', { class: 'paper' }, h('h2', null, '建立班級'), h('div', { class: 'row wrap' }, name, yr, sem,
      h('button', { class: 'btn primary', 'data-testid': 'create-class', on: { click: async () => {
        if (!name.value.trim()) { toast('請輸入班級名稱'); return; }
        const id = await cloud.backend.createClass(S.uid, { name: name.value.trim(), schoolYear: Number(yr.value), semester: Number(sem.value) });
        await audit('class.create', id, { name: name.value.trim() }); S.classId = id; rememberClass(id); resetClassData(); await loadClasses(); draw();
      } } }, '建立'))));
    if (!cls) return;
    const nm = h('input', { class: 'field', value: cls.name, maxLength: 40 });
    body.append(h('div', { class: 'paper', 'data-testid': 'class-detail' },
      h('h2', null, `${cls.schoolYear} 學年度第 ${cls.semester} 學期｜${cls.name}`, cls.archived ? h('span', { class: 'badge' }, '已封存') : null),
      h('div', { class: 'row wrap' }, nm, h('button', { class: 'btn', on: { click: async () => { await cloud.backend.updateClass(cls.id, { name: nm.value.trim() }); await audit('class.rename', cls.id, { name: nm.value.trim() }); await loadClasses(); draw(); } } }, '更名'),
        h('button', { class: 'btn ghost', 'data-testid': 'archive-class', on: { click: async () => {
          if (!(await confirmDialog(cls.archived ? '取消封存這個班級？' : '封存班級？封存後加入代碼會停用，學生紀錄保留，可再取消封存。'))) return;
          if (!cls.archived && cls.joinCode) await cloud.backend.updateJoinCode(cls.joinCode, { active: false });
          await cloud.backend.updateClass(cls.id, { archived: !cls.archived, ...(cls.archived ? {} : { joinCode: null }) }); await audit(cls.archived ? 'class.unarchive' : 'class.archive', cls.id); await loadClasses(); draw();
        } } }, cls.archived ? '取消封存' : '封存班級')),
      h('h3', null, '班級加入代碼'),
      h('p', null, cls.joinCode ? h('code', { class: 'join-code', 'data-testid': 'join-code-value' }, cls.joinCode) : h('span', { class: 'muted' }, '目前沒有啟用中的代碼'),
        ' ', h('button', { class: 'btn', 'data-testid': 'gen-code', disabled: cls.archived, on: { click: async () => {
          if (cls.joinCode) await cloud.backend.updateJoinCode(cls.joinCode, { active: false });
          const code = newJoinCode();
          await cloud.backend.setJoinCode(code, { classId: cls.id, className: cls.name, schoolYear: cls.schoolYear, semester: cls.semester, active: true, createdBy: S.uid });
          await cloud.backend.updateClass(cls.id, { joinCode: code }); await audit('joincode.create', cls.id, { replaced: cls.joinCode ?? null }); await loadClasses(); draw();
        } } }, cls.joinCode ? '產生新代碼（舊代碼停用）' : '產生代碼'),
        cls.joinCode ? h('button', { class: 'btn ghost', 'data-testid': 'disable-code', on: { click: async () => { await cloud.backend.updateJoinCode(cls.joinCode!, { active: false }); await cloud.backend.updateClass(cls.id, { joinCode: null }); await audit('joincode.disable', cls.id); await loadClasses(); draw(); } } }, '停用代碼') : null),
      h('p', { class: 'small muted' }, '代碼只能讓學生「申請」加入，不會看到班級名單；每位學生都要由你核准。')));
    const [ms, ps] = await Promise.all([ensureMembers(), ensureProgress().catch(() => [] as Awaited<ReturnType<typeof ensureProgress>>)]);
    const nickOf = new Map(ps.map((p) => [p.uid, p.nickname]));
    const seatCount = new Map<number, number>(); for (const m of ms) if (['pending', 'active'].includes(m.status)) seatCount.set(m.seatNo, (seatCount.get(m.seatNo) ?? 0) + 1);
    const order = { pending: 0, active: 1, rejected: 2, removed: 3 } as const;
    const sorted = [...ms].sort((a, b) => order[a.status] - order[b.status] || a.seatNo - b.seatNo);
    const rowFor = (m: Membership) => {
      const seat = h('input', { class: 'field seat', type: 'number', min: 1, max: 99, value: m.seatNo, 'aria-label': '座號' });
      const real = h('input', { class: 'field', value: m.realName, maxLength: 20, 'aria-label': '姓名' });
      const act = async (status: Membership['status'], label: string) => {
        let note: string | undefined;
        if (status === 'rejected' || status === 'removed') { if (!(await confirmDialog(`${label}「${m.seatNo} ${m.realName}」？學生的遊戲紀錄不會被刪除。`))) return; note = status === 'rejected' ? '座號或姓名需要更正' : undefined; }
        const r = await cloud.backend.reviewMembership(m, { status, seatNo: Number(seat.value), realName: real.value.trim(), teacherNote: note }, S.uid);
        if (!r.ok) { toast(r.error === 'seat-taken' ? `座號 ${seat.value} 已被其他學生使用，請先確認。` : friendlyError(r.error)); return; }
        await audit('membership.' + status, m.id, { seatNo: Number(seat.value) }); S.members = null; draw();
      };
      return h('tr', { 'data-testid': 'member-row', 'data-status': m.status },
        h('td', null, seat, ['pending', 'active'].includes(m.status) && (seatCount.get(m.seatNo) ?? 0) > 1 ? h('span', { class: 'badge warn', title: '同座號有多筆申請' }, '重複') : null), h('td', null, real), h('td', null, m.nickname || nickOf.get(m.uid) || '—'),
        h('td', null, { pending: '待審核', active: '已加入', rejected: '已退回', removed: '已移除' }[m.status]), h('td', null, fmt(m.requestedAt)),
        h('td', { class: 'row wrap' },
          m.status !== 'active' ? h('button', { class: 'btn small primary', 'data-testid': 'approve', on: { click: () => act('active', '核准') } }, '核准') : h('button', { class: 'btn small', on: { click: () => act('active', '更正') } }, '儲存更正'),
          m.status === 'pending' ? h('button', { class: 'btn small ghost', 'data-testid': 'reject', on: { click: () => act('rejected', '退回') } }, '退回') : null,
          m.status === 'active' ? h('button', { class: 'btn small ghost', 'data-testid': 'remove', on: { click: () => act('removed', '移出班級') } }, '移出') : null));
    };
    // 教師回饋（2026-11-29）：已退回／已移出的紀錄收進下方摺疊區，班級名單只看目前成員與待審核
    const current = sorted.filter((m) => m.status === 'pending' || m.status === 'active');
    const past = sorted.filter((m) => m.status === 'rejected' || m.status === 'removed');
    const table = (list: Membership[]) => h('div', { class: 'table-scroll' }, h('table', { class: 'qtable members' }, h('thead', null, h('tr', null, ['座號', '姓名', '暱稱', '狀態', '申請時間', '操作'].map((t) => h('th', null, t)))), h('tbody', null, list.map(rowFor))));
    body.append(h('div', { class: 'paper' }, h('h2', null, `班級成員（${ms.filter((m) => m.status === 'active').length} 人；待審核 ${ms.filter((m) => m.status === 'pending').length}）`),
      current.length ? table(current) : h('p', { class: 'muted' }, '尚無學生申請。'),
      past.length ? h('details', { class: 'past-members', 'data-testid': 'past-members' }, h('summary', null, `已退回／已移出（${past.length}）— 需要時可重新核准`), table(past)) : null,
      h('p', { class: 'small muted' }, '更正座號姓名、移出班級都不會刪除學生的遊戲進度與作答紀錄。')));
  }

  // ---------- 學習總覽 ----------
  async function tabOverview(body: HTMLElement) {
    const [ms, ps] = await Promise.all([ensureMembers(), ensureProgress()]);
    const regions = SEASON.regions.map((r) => r.chapter);
    const o = classOverview(ms, ps, regions);
    const stat = (label: string, v: string, id?: string) => h('div', { class: 'stat paper', 'data-testid': id }, h('b', null, v), h('span', null, label));
    body.append(h('div', { class: 'stats teacher-stats' },
      stat('班級學生', String(o.members), 'ov-members'), stat('實際參與', String(o.participants), 'ov-participants'),
      stat('作答次數', o.attempts ? String(o.attempts) : '尚無學習紀錄', 'ov-attempts'), stat('全部練習正確率', pct(o.correct, o.attempts), 'ov-rate'),
      stat('首次作答正確率', pct(o.firstCorrect, o.firstAttempted), 'ov-first'), stat('平均完成知識試煉', o.trialsCompletedAvg == null ? '尚無學習紀錄' : `${o.trialsCompletedAvg.toFixed(1)} / ${SEASON.nodes.length}`),
      stat('記憶修復：完成／待修復', `${o.repairsDone}／${o.repairsPending}`), stat('最終試煉：參與／通過', `${o.finalParticipants}／${o.finalPassed}`), stat('最後學習時間', fmt(o.lastActiveAt))),
      h('div', { class: 'paper' }, h('h2', null, '區域守護者完成人數'), h('p', null, regions.map((c) => `${regionName(c)} ${o.guardiansDone[c]}`).join('　'))));
    const active = ms.filter((m) => m.status === 'active').sort((a, b) => a.seatNo - b.seatNo);
    body.append(h('div', { class: 'paper' }, h('h2', null, '學生列表'), h('div', { class: 'table-scroll' }, h('table', { class: 'qtable' },
      h('thead', null, h('tr', null, ['座號', '姓名', '暱稱', '等級', '作答', '正確率', '首次正確率', '完整修復', '碎片', '待修復', '最終試煉', '最後學習'].map((t) => h('th', null, t)))),
      h('tbody', null, active.map((m) => {
        const p = ps.find((x) => x.uid === m.uid)?.summary;
        return h('tr', { 'data-testid': 'ov-row' }, h('td', null, m.seatNo), h('td', null, m.realName), h('td', null, ps.find((x) => x.uid === m.uid)?.nickname ?? '—'),
          ...(p ? [h('td', null, p.level), h('td', null, p.attempts), h('td', null, pct(p.correct, p.attempts)), h('td', null, pct(p.firstCorrect, p.firstAttempted)), h('td', null, `${p.trialsCompleted.length}/${SEASON.nodes.length}`), h('td', null, `${p.shards.length}/5`), h('td', null, p.repairsPending), h('td', null, p.finalPassed ? '通過' : p.finalAttempts ? '未通過' : '—'), h('td', null, fmt(lastActiveOf(ps.find((x) => x.uid === m.uid))))]
            : [h('td', { colspan: 9, class: 'muted' }, '尚無學習紀錄')]));
      }))))));
  }

  // ---------- 個別學生 ----------
  async function tabStudent(body: HTMLElement) {
    const [ms, ps] = await Promise.all([ensureMembers(), ensureProgress()]);
    const active = ms.filter((m) => m.status === 'active').sort((a, b) => a.seatNo - b.seatNo);
    const q = h('input', { class: 'field', placeholder: '搜尋座號、姓名或暱稱', 'data-testid': 'stu-search' });
    const sel = h('select', { class: 'field', 'data-testid': 'stu-select' });
    const fill = () => { const t = q.value.trim(); sel.replaceChildren(h('option', { value: '' }, '選擇學生'), ...active.filter((m) => !t || `${m.seatNo} ${m.realName} ${ps.find((p) => p.uid === m.uid)?.nickname ?? ''}`.includes(t)).map((m) => h('option', { value: m.uid }, `${m.seatNo} ${m.realName}`))); };
    q.addEventListener('input', fill); fill();
    const out = h('div');
    sel.addEventListener('change', async () => {
      const uid = sel.value; if (!uid) { out.replaceChildren(); return; }
      out.replaceChildren(h('p', { class: 'muted' }, '讀取中…'));
      const p = ps.find((x) => x.uid === uid);
      const r = await cloud.backend.listAttempts(S.classId!, { uid, limit: 100 });
      const items = r.items;
      const s = p?.summary;
      out.replaceChildren(h('div', { class: 'paper', 'data-testid': 'stu-detail' },
        h('h2', null, nameOf(uid), p ? `（${p.nickname}）` : ''),
        s ? h('p', null, `${L.terms.levelShort} ${s.level}｜作答 ${s.attempts}（不同題目 ${s.distinctQuestions}）｜正確率 ${pct(s.correct, s.attempts)}｜首次正確率 ${pct(s.firstCorrect, s.firstAttempted)}｜記憶修復 完成 ${s.repairsDone}、待修復 ${s.repairsPending}｜最終試煉 ${s.finalPassed ? '通過' : s.finalAttempts ? `未通過（${s.finalAttempts} 次）` : '未挑戰'}`) : h('p', { class: 'muted' }, '尚無學習紀錄'),
        s ? h('div', { class: 'table-scroll' }, h('table', { class: 'qtable' }, h('thead', null, h('tr', null, ['區域', '知識試煉', '作答', '正確率', '完整修復'].map((t) => h('th', null, t)))),
          h('tbody', null, SEASON.nodes.map((n) => { const x = s.perNode[n.id]; return h('tr', null, h('td', null, regionName(n.chapter)), h('td', null, trialName(n.id)), h('td', null, x ? x.attempts : '—'), h('td', null, x ? pct(x.correct, x.attempts) : '尚無學習紀錄'), h('td', null, s.trialsCompleted.includes(n.id) ? '✓' : '')); })))) : null,
        h('h3', null, '錯誤較多的觀念'), weakList(items),
        h('h3', null, `最近作答（${items.length} 筆${r.next ? '，僅顯示最近 100 筆' : ''}）`),
        items.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'qtable' }, h('thead', null, h('tr', null, ['時間', '題目', '類型', '作答', '結果', '耗時'].map((t) => h('th', null, t)))),
          h('tbody', null, items.map((a) => h('tr', null, h('td', null, fmt(a.serverTime ?? a.clientTime)), h('td', null, `${a.questionId} v${a.revision}`), h('td', null, { normal: '一般', guardian: '守護者', repair: '記憶修復', final: '最終試煉' }[a.context]),
            h('td', null, a.answer.kind === 'option' ? `選項 ${a.answer.optionId}` : a.answer.raw), h('td', null, a.correct ? '✓ 正確' : '✗ 錯誤'), h('td', null, `${Math.round(a.timeMs / 1000)} 秒`)))))) : h('p', { class: 'muted' }, '尚無學習紀錄')));
    });
    body.append(h('div', { class: 'paper row wrap' }, q, sel), out);
  }
  function weakList(items: AttemptRecord[]) {
    const w = weakTags(items, 2);
    return w.length ? h('ul', null, w.map((g) => h('li', null, `${g.key}：答對 ${g.correct}／${g.attempts}（${pct(g.correct, g.attempts)}）`))) : h('p', { class: 'muted' }, '尚無學習紀錄');
  }

  // ---------- 知識點分析 ----------
  async function tabKnowledge(body: HTMLElement) {
    if (!S.attemptsLoaded) await loadMoreAttempts();
    const items = S.attempts;
    body.append(attemptsBox());
    if (!items.length) { body.append(h('p', { class: 'paper note', 'data-testid': 'no-data' }, '尚無學習紀錄')); return; }
    const table = (title: string, rows: ReturnType<typeof groupAttempts>, label: (k: string) => string) => h('div', { class: 'paper' }, h('h2', null, title),
      h('div', { class: 'table-scroll' }, h('table', { class: 'qtable' }, h('thead', null, h('tr', null, ['項目', '作答人數', '作答次數', '正確率', '首次作答正確率'].map((t) => h('th', null, t)))),
        h('tbody', null, rows.map((g) => h('tr', null, h('td', null, label(g.key)), h('td', null, g.students), h('td', null, g.attempts), h('td', null, pct(g.correct, g.attempts)), h('td', null, pct(g.firstCorrect, g.firstAttempts))))))));
    body.append(table('依章節（區域）', groupAttempts(items, 'chapter'), (k) => `${k} ${regionName(k)}`),
      table('依知識試煉', groupAttempts(items, 'nodeId'), (k) => `${k} ${trialName(k)}`),
      table('依知識標籤', groupAttempts(items, 'tag'), (k) => k),
      h('div', { class: 'paper', 'data-testid': 'weak-tags' }, h('h2', null, '待補強的知識點（至少 3 次作答）'), weakList(items)),
      h('p', { class: 'small muted' }, '沒有出現在表中的知識試煉＝還沒有學生作答，不代表錯誤率 100%。正確率由學生裝置判分，屬練習性紀錄。'));
  }

  // ---------- 題目分析 ----------
  async function tabItems(body: HTMLElement) {
    if (!S.attemptsLoaded) await loadMoreAttempts();
    const reports = await ensureReports();
    body.append(attemptsBox());
    const stats = itemStats(S.attempts, reports);
    if (!stats.length) { body.append(h('p', { class: 'paper note', 'data-testid': 'no-data' }, '尚無學習紀錄')); return; }
    body.append(h('div', { class: 'paper' }, h('div', { class: 'table-scroll' }, h('table', { class: 'qtable' },
      h('thead', null, h('tr', null, ['題目 ID', '版本', '題幹', '作答人數', '次數', '答對率', '各選項', '回報', '待確認'].map((t) => h('th', null, t)))),
      h('tbody', null, stats.map((g) => {
        const q = S.questions.get(g.questionId);
        const sameVersion = q && q.contentHash === g.contentHash;
        const optLabel = (id: string) => { const i = q?.options?.findIndex((o) => o.id === id) ?? -1; return sameVersion && i >= 0 ? `${id}（${(q!.options![i].text).replace(/<[^>]+>/g, '').slice(0, 10)}）` : id; };
        return h('tr', { 'data-testid': 'item-row' }, h('td', null, g.questionId), h('td', null, `v${g.revision}`), h('td', null, q ? (sameVersion ? q.stem.replace(/<[^>]+>/g, '').slice(0, 30) : '（版本與目前題目不同）') : '（題目未公開或已下架）'),
          h('td', null, g.students), h('td', null, g.attempts), h('td', null, pct(g.correct, g.attempts)),
          h('td', null, Object.entries(g.choices).map(([k, n]) => `${optLabel(k)}：${n}（${pct(n, g.attempts)}）`).join('；')), h('td', null, g.reports), h('td', null, g.pendingReports ? h('span', { class: 'badge warn' }, String(g.pendingReports)) : '0'));
      })))), h('p', { class: 'small muted' }, '同一題目的不同版本分開統計，不會合併修正前後的資料。選項以實際選項 ID 統計（不受畫面亂序影響）。')));
  }

  // ---------- 冒險回報中心 ----------
  async function tabReports(body: HTMLElement) {
    const rs = await ensureReports(); await ensureMembers();
    const fStatus = h('select', { class: 'field', 'data-testid': 'rf-status' }, h('option', { value: '' }, '全部狀態'), ...Object.entries(REPORT_STATUS).map(([k, v]) => h('option', { value: k }, v)));
    const fCat = h('select', { class: 'field' }, h('option', { value: '' }, '全部類型'), ...Object.entries(REPORT_CATEGORIES).map(([k, v]) => h('option', { value: k }, v)));
    const fQ = h('input', { class: 'field', placeholder: '題目 ID' });
    const fDate = h('input', { class: 'field', type: 'date', 'aria-label': '此日期之後' });
    const list = h('div');
    const render = () => {
      const f = rs.filter((r) => (!fStatus.value || r.status === fStatus.value) && (!fCat.value || r.category === fCat.value) && (!fQ.value || (r.context?.questionId ?? '').includes(fQ.value.trim())) && (!fDate.value || String(r.createdAt) >= fDate.value));
      const groups = new Map<string, ReportDoc[]>();
      for (const r of f) { const k = r.context?.questionId ? `${r.context.questionId} v${r.context.revision}` : '系統問題'; groups.set(k, [...(groups.get(k) ?? []), r]); }
      list.replaceChildren(...(f.length ? [...groups.entries()].map(([k, arr]) => h('div', { class: 'paper', 'data-testid': 'report-group' }, h('h3', null, `${k}（${arr.length} 筆）`), ...arr.map(reportCard))) : [h('p', { class: 'paper note' }, '沒有符合條件的回報。')]));
    };
    for (const el of [fStatus, fCat, fQ, fDate]) el.addEventListener('input', render);
    body.append(h('div', { class: 'paper row wrap' }, fStatus, fCat, fQ, fDate), list);
    render();
  }
  function reportCard(r: ReportDoc) {
    const st = h('select', { class: 'field', 'data-testid': 'r-status' }, Object.entries(REPORT_STATUS).map(([k, v]) => h('option', { value: k, selected: r.status === k }, v)));
    const note = h('textarea', { class: 'field', rows: 2, placeholder: '處理說明（學生看不到）', 'data-testid': 'r-note' }, r.teacherNote ?? '');
    const comp = h('input', { type: 'checkbox', checked: !!r.needsCompensation });
    const err = h('textarea', { class: 'field', rows: 2, placeholder: '題庫勘誤提案（之後交 Claude／ChatGPT 製作 patch，不會直接改題庫）' }, r.erratumProposal ?? '');
    const reply = h('textarea', { class: 'field', rows: 2, placeholder: '回覆學生（學生在「我的回報」看得到）', 'data-testid': 'r-reply' });
    const ctx = r.context;
    return h('details', { class: 'report-card', 'data-testid': 'report-card' },
      h('summary', null, h('b', null, reportCode(r.id)), ` ${REPORT_CATEGORIES[r.category]}｜${nameOf(r.uid)}｜${fmt(r.createdAt)}｜`, h('span', { class: 'badge' }, REPORT_STATUS[r.status])),
      h('p', null, r.message),
      ctx?.kind === 'question' ? h('p', { class: 'small' }, `題目 ${ctx.questionId}（版本 ${ctx.revision}，指紋 ${ctx.contentHash}）｜學生作答：${ctx.answer?.kind === 'option' ? '選項 ' + ctx.answer.optionId : ctx.answer?.kind === 'numeric' ? ctx.answer.raw : '—'}｜判定：${ctx.correct ? '正確' : '錯誤'}｜作答事件 ${ctx.attemptId}`) : h('p', { class: 'small' }, `系統問題｜喵幣 ${ctx?.coins ?? '—'}｜道具 ${JSON.stringify(ctx?.inventory ?? {})}`),
      ctx?.snapshot ? h('details', { class: 'small' }, h('summary', null, '作答當時的題目快照'), h('p', null, ctx.snapshot.stem.replace(/<[^>]+>/g, ' ')), h('ul', null, (ctx.snapshot.options ?? []).map((o) => h('li', null, `${o.id}：${o.text.replace(/<[^>]+>/g, '')}`))), h('p', null, '解析：' + ctx.snapshot.explanation.replace(/<[^>]+>/g, ' '))) : null,
      h('div', { class: 'stack' }, h('label', null, '狀態 ', st), note, h('label', null, comp, ' 需要後續補償（本版本不會自動發放）'), err,
        h('button', { class: 'btn primary small', 'data-testid': 'r-save', on: { click: async () => {
          await cloud.backend.updateReport(r.id, { status: st.value as ReportStatus, teacherNote: note.value, needsCompensation: comp.checked, erratumProposal: err.value }, S.uid);
          await audit('report.update', r.id, { status: st.value }); toast('已更新'); S.reports = null; draw();
        } } }, '儲存處理狀態'),
        reply, h('button', { class: 'btn small', 'data-testid': 'r-reply-send', on: { click: async () => {
          if (!reply.value.trim()) return;
          await cloud.backend.respondReport(r.id, reply.value.trim(), S.uid);
          if (['pending', 'reviewing'].includes(r.status)) await cloud.backend.updateReport(r.id, { status: 'replied', teacherNote: note.value }, S.uid);
          await audit('report.reply', r.id); toast('已回覆學生'); S.reports = null; draw();
        } } }, '送出回覆')));
  }

  // ---------- 匯出 ----------
  async function tabExport(body: HTMLElement, cls: ClassDoc) {
    body.append(h('div', { class: 'paper' }, h('h2', null, '匯出 CSV（Excel 可直接開啟）'),
      h('p', { class: 'small banner warn' }, '匯出檔含學生姓名與學習紀錄，屬私人教學資料：請勿上傳公開網站、GitHub 或 AI 協作包。'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn primary', 'data-testid': 'export-overview', on: { click: async () => {
          const [ms, ps] = await Promise.all([ensureMembers(), ensureProgress()]);
          const rows: (string | number | boolean | null)[][] = [['座號', '姓名', '暱稱', '狀態', '等級', '作答次數', '正確次數', '正確率', '不同題目數', '首次作答題數', '首次答對', '知識試煉完整修復', '記憶碎片', '待修復', '已修復', '最終試煉次數', '最終試煉通過', '第一季通關', '最後學習時間']];
          for (const m of [...ms].filter((x) => x.status !== 'rejected').sort((a, b) => a.seatNo - b.seatNo)) {
            const s = ps.find((p) => p.uid === m.uid)?.summary;
            rows.push([m.seatNo, m.realName, ps.find((p) => p.uid === m.uid)?.nickname ?? '', { pending: '待審核', active: '已加入', rejected: '已退回', removed: '已移除' }[m.status], s?.level ?? '', s?.attempts ?? '', s?.correct ?? '', s ? pct(s.correct, s.attempts) : '尚無學習紀錄', s?.distinctQuestions ?? '', s?.firstAttempted ?? '', s?.firstCorrect ?? '', s ? s.trialsCompleted.length : '', s ? s.shards.join(' ') : '', s?.repairsPending ?? '', s?.repairsDone ?? '', s?.finalAttempts ?? '', s?.finalPassed === undefined ? '' : s.finalPassed ? '是' : '否', s?.seasonClear === undefined ? '' : s.seasonClear ? '是' : '否', lastActiveOf(ps.find((p) => p.uid === m.uid)) ?? '']);
          }
          download(`ECONORIA_${cls.schoolYear}-${cls.semester}_${cls.name}_學習總覽_${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows));
          await audit('export.overview', cls.id, { rows: rows.length - 1 });
        } } }, '學習總覽 CSV'),
        h('button', { class: 'btn', 'data-testid': 'export-attempts', on: { click: async () => {
          await ensureMembers(); if (!S.attemptsLoaded) await loadMoreAttempts();
          while (S.attemptsNext) await loadMoreAttempts();
          const rows: (string | number | boolean | null)[][] = [['時間（伺服器）', '座號', '姓名', '章節', '知識試煉', '題目 ID', '版本', '內容指紋', '情境', '作答（選項 ID／數值）', '畫面選項順序', '結果', '首次作答', '耗時（秒）', '愛心變化', '作答事件 ID', '遊戲版本', '可信程度']];
          for (const a of S.attempts) rows.push([a.serverTime ?? '', memberOf(a.uid)?.seatNo ?? '', memberOf(a.uid)?.realName ?? '', a.chapter, a.nodeId, a.questionId, a.revision, a.contentHash, a.context, a.answer.kind === 'option' ? a.answer.optionId : a.answer.raw, a.displayOrder.join(' '), a.correct ? '正確' : '錯誤', a.firstAttempt ? '是' : '否', Math.round(a.timeMs / 100) / 10, `${a.heartsBefore}→${a.heartsAfter}`, a.attemptId, a.appVersion, '練習性（用戶端判分）']);
          download(`ECONORIA_${cls.schoolYear}-${cls.semester}_${cls.name}_作答明細_${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows));
          await audit('export.attempts', cls.id, { rows: rows.length - 1 });
        } } }, '作答明細 CSV'))),
      h('div', { class: 'paper' }, h('h2', null, '資料保存與清除'), h('p', { class: 'small' }, '學期結束後請在「班級管理」封存班級（停用代碼、保留紀錄）。若學校規定需刪除學生資料，請依 FIREBASE_SETUP_CHECKLIST.md 的「資料清除程序」由管理者在主控台處理；網頁端不提供一鍵刪除，以免誤刪。')));
  }

  await loadClasses();
  await draw();
}

boot().catch((e) => { document.getElementById('app')!.textContent = '載入失敗：' + (e?.message ?? e); });
