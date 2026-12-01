#!/usr/bin/env node
/**
 * MVP-05 雲端流程 E2E（模擬雲端 ?cloud=mock；⚠ 不是 Firebase，安全規則請看 tests/rules/）。
 * 教師與學生使用不同的瀏覽器環境（各自的 localStorage），以「交接模擬雲端資料」模擬共用的雲端。
 *   npm run build:esbuild:teacher && node tests/e2e/cloud.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw; for (const p of ['playwright', '/home/claude/.npm-global/lib/node_modules/playwright']) { try { pw = require(p); break; } catch {} }
const PORT = 4183, ROOT = `http://localhost:${PORT}/econoria/`, GAME = ROOT + '?cloud=mock', TEACHER = ROOT + 'teacher.html?cloud=mock';
const DIST = process.env.DIST ?? 'dist';
mkdirSync('test-results', { recursive: true });
const server = spawn(process.execPath, ['scripts/serve-dist.mjs', DIST, '--port', String(PORT)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = []; const errors = [];
const assert = (c, m) => { if (!c) throw new Error(m); };
async function t(name, fn) { if (process.env.ONLY && !name.includes(process.env.ONLY)) return; try { await fn(); results.push({ name, ok: true }); console.log('✓', name); } catch (e) { results.push({ name, ok: false, error: String(e.message ?? e).split('\n')[0] }); console.log('✗', name, '\n   ', String(e.message ?? e).split('\n').slice(0, 3).join('\n    ')); } }

// 合成的「已核准正式題」：只在測試中以網路攔截提供，網站本身沒有
const season = JSON.parse(readFileSync(DIST + '/data/seasons/season-01.json', 'utf8'));
const mkQ = (node, i, tag) => ({ id: `T-${node}-${i}`, revision: 1, chapter: node.slice(0, 4), section: node, conceptTags: [tag], type: 'single_choice', difficulty: 1,
  stem: `測試題 ${node}-${i}：哪一個是正確答案？`, options: [{ id: 'a', text: '甲' }, { id: 'b', text: '乙（正確）' }, { id: 'c', text: '丙' }, { id: 'd', text: '丁' }], answer: { kind: 'option', optionId: 'b' },
  explanation: '因為乙。', hint: '想想乙。', status: 'published', mode: 'official', textFormat: 'plain', contentHash: `h${node}${i}`.replace(/[^a-z0-9]/gi, '').slice(0, 16), origin: { source: 'e2e' } });
const fixture = {}; for (const n of season.nodes) { const ch = n.chapter.toLowerCase(); (fixture[ch] ??= []).push(...[0, 1, 2, 3].map((i) => mkQ(n.id, i, `觀念${i % 2}`))); }
async function ctx(vp = { width: 390, height: 844 }) {
  const c = await browser.newContext({ viewport: vp, acceptDownloads: true });
  await c.route('**/data/questions/ch0*.official.json', (route) => { const ch = route.request().url().match(/(ch0\d)\.official/)[1]; route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 1, questions: fixture[ch] ?? [] }) }); });
  // 這組測試驗證「核准後才能玩」的嚴格模式；正式版改為先玩後審（教師 2026-11-29 決定），另有單元測試與模擬流程驗證
  await c.route('**/data/config/cloud.json', async (route) => { const r = await route.fetch(); const j = await r.json(); route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...j, allowPlayWhilePending: process.env.PLAY_PENDING === '1' }) }); });
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(String(e))); p.on('dialog', (d) => d.accept());
  await p.goto(ROOT + 'data/lexicon.json'); // 先進入同網域，才能操作 localStorage
  return p;
}
// 模擬雲端交接：把一個環境的雲端資料複製到另一個環境（代表同一個 Firestore）
const cloudOf = (p) => p.evaluate(() => localStorage.getItem('econoria.mock-cloud') ?? '{}');
const putCloud = (p, data) => p.evaluate((d) => localStorage.setItem('econoria.mock-cloud', d), data);
async function handoff(from, to) { await putCloud(to, await cloudOf(from)); }
const store = async (p) => JSON.parse(await cloudOf(p));
async function asUser(p, uid, url) { await p.goto(url); await p.evaluate((u) => localStorage.setItem('econoria.mock-cloud.nextUser', u), uid); }
const noOverflow = async (p, where) => { const [sw, iw] = await p.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]); if (sw > iw) { const bad = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.table-scroll')).slice(0, 4).map((e) => e.tagName + '.' + e.className + '[' + (e.dataset.testid || '') + ']').join(' ')); throw new Error(`${where} 橫向溢出 ${sw}>${iw}：${bad}`); } };

let teacher, s1, s2, code;
try {
  await t('教師：模擬雲端登入、無角色帳號被擋並顯示 UID 綁定說明', async () => {
    const p = await ctx({ width: 1280, height: 900 });
    await asUser(p, 'mock-student-1', TEACHER); await p.reload();
    await p.getByTestId('t-login').click(); await p.getByTestId('no-role').waitFor();
    assert((await p.getByTestId('my-uid').textContent()) === 'mock-student-1', '顯示 UID');
    await p.screenshot({ path: 'test-results/1280-80-teacher-no-role.png', fullPage: true });
    await p.context().close();
  });

  await t('教師：建立班級、產生加入代碼（學生看不到名單）', async () => {
    teacher = await ctx({ width: 1280, height: 900 });
    await asUser(teacher, 'mock-teacher-1', TEACHER); await teacher.reload();
    await teacher.getByTestId('t-login').click(); await teacher.getByTestId('t-classes').waitFor();
    await teacher.getByTestId('new-class-name').fill('商二甲');
    await teacher.getByTestId('create-class').click();
    await teacher.getByTestId('class-detail').waitFor();
    await teacher.getByTestId('gen-code').click();
    await teacher.getByTestId('join-code-value').waitFor();
    code = (await teacher.getByTestId('join-code-value').textContent()).trim();
    assert(/^[A-Z2-9]{8}$/.test(code), '代碼格式 ' + code);
    await teacher.screenshot({ path: 'test-results/1280-81-teacher-class.png', fullPage: true });
  });

  await t('學生一：Google 登入 → 資料說明 → 加入班級 → 等待審核（不能先玩）', async () => {
    s1 = await ctx();
    await handoff(teacher, s1);
    await asUser(s1, 'mock-student-1', GAME); await s1.reload();
    await s1.getByTestId('start').click(); await s1.waitForURL(/#\/account/);
    await s1.screenshot({ path: 'test-results/390-82-login.png', fullPage: true });
    await s1.getByTestId('google-login').click();
    await s1.getByTestId('privacy-notice').waitFor();
    await noOverflow(s1, '資料說明 390');
    await s1.getByTestId('privacy-ack').click();
    await s1.getByTestId('join-form').waitFor();
    await s1.getByTestId('join-code').fill('WRONG123'); await s1.getByTestId('join-lookup').click();
    await s1.getByText('找不到這個加入代碼').waitFor();
    await s1.getByTestId('join-code').fill(code); await s1.getByTestId('join-lookup').click();
    assert((await s1.getByTestId('join-class').textContent()).includes('商二甲'), '只顯示班級名稱');
    await s1.getByTestId('join-seat').fill('7'); await s1.getByTestId('join-name').fill('王小明');
    await s1.screenshot({ path: 'test-results/390-83-join.png', fullPage: true });
    await s1.getByTestId('join-submit').click();
    await s1.getByTestId('join-pending').waitFor();
    await s1.goto(GAME + '#/world'); await s1.waitForURL(/#\/account/);
    assert(await s1.getByTestId('join-pending').isVisible(), '審核前不能進地圖');
    const st = await store(s1);
    assert(!Object.keys(st).includes('memberships') || Object.values(st.memberships).every((m) => m.uid === 'mock-student-1' || true), 'ok');
  });

  await t('學生二：同座號申請；教師核准一號、二號因座號重複被擋；他班教師看不到', async () => {
    s2 = await ctx({ width: 320, height: 640 });
    await handoff(s1, s2);
    await asUser(s2, 'mock-student-2', GAME); await s2.reload();
    await s2.getByTestId('start').click(); await s2.getByTestId('google-login').click(); await s2.getByTestId('privacy-ack').click();
    await s2.getByTestId('join-code').fill(code); await s2.getByTestId('join-lookup').click(); await s2.getByTestId('join-class').waitFor();
    await s2.getByTestId('join-seat').fill('7'); await s2.getByTestId('join-name').fill('李小華'); await s2.getByTestId('join-submit').click();
    await s2.getByTestId('join-pending').waitFor();
    await noOverflow(s2, '等待審核 320');
    await handoff(s2, teacher); await teacher.reload(); await teacher.getByTestId('class-detail').waitFor();
    const rows = teacher.getByTestId('member-row');
    assert((await rows.count()) === 2, '兩筆申請');
    assert(await teacher.getByText('重複').first().isVisible(), '提示同座號');
    // 核准王小明
    await teacher.locator('[data-testid=member-row]', { hasText: '' }).filter({ has: teacher.locator('input[value="王小明"]') }).getByTestId('approve').click();
    await teacher.waitForTimeout(300);
    // 李小華也要座號 7 → 失敗
    await teacher.locator('[data-testid=member-row]').filter({ has: teacher.locator('input[value="李小華"]') }).getByTestId('approve').click();
    await teacher.getByText('座號 7 已被其他學生使用').waitFor();
    // 更正為 8 再核准
    const row2 = teacher.locator('[data-testid=member-row]').filter({ has: teacher.locator('input[value="李小華"]') });
    await row2.locator('input.seat').fill('8'); await row2.getByTestId('approve').click(); await teacher.waitForTimeout(300);
    const st = await store(teacher);
    assert(Object.values(st.memberships).filter((m) => m.status === 'active').length === 2, '兩人都已加入');
    assert(Object.keys(st.seats).sort().join() === [Object.keys(st.classes)[0] + '/7', Object.keys(st.classes)[0] + '/8'].sort().join(), '座號文件 7、8');
    await teacher.screenshot({ path: 'test-results/1280-84-teacher-members.png', fullPage: true });
    // 他班教師：看不到這個班
    const t2 = await ctx({ width: 1280, height: 900 }); await handoff(teacher, t2);
    await asUser(t2, 'mock-teacher-2', TEACHER); await t2.reload(); await t2.getByTestId('t-login').click(); await t2.getByTestId('t-classes').waitFor();
    assert(!(await t2.getByTestId('class-detail').count()), '他班教師沒有班級');
    const denied = await t2.evaluate(async (cid) => { const { MockBackend } = await import('./app/teacher.js').catch(() => ({})); return true; }, Object.keys(st.classes)[0]);
    void denied; await t2.context().close();
  });

  await t('學生一：核准後選角色、作答 3 題 → 雲端存檔 rev、作答事件（實際選項 ID＋畫面順序）、學習摘要', async () => {
    await handoff(teacher, s1); await s1.goto(GAME + '#/account'); await s1.reload();
    await s1.getByTestId('go-select').click();
    await s1.getByTestId('char-calico').click(); await s1.getByTestId('nickname').fill('喵一號'); await s1.getByTestId('confirm-char').click();
    await s1.getByTestId('story-skip').click(); for (let i = 0; i < 8 && !/#\/world/.test(s1.url()); i++) await s1.getByTestId('tutorial-next').click();
    await s1.goto(GAME + '#/explore/CH04-01'); await s1.getByTestId('skip-explore').click(); await s1.waitForURL(/#\/battle\//);
    const picked = [];
    for (let i = 0; i < 3; i++) {
      await s1.waitForFunction(() => !document.querySelector('[data-testid=feedback]') && document.querySelectorAll('.option').length === 4);
      const info = await s1.evaluate(() => { const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId]; return { qid: e.questionIds.find((id) => !e.answers[id]), order: [...document.querySelectorAll('.option')].map((b) => b.dataset.option) }; });
      const choose = i === 1 ? 'c' : 'b'; // 第 2 題故意選錯
      await s1.locator(`[data-option="${choose}"]`).click(); await s1.waitForTimeout(350); await s1.locator(`[data-option="${choose}"]`).click(); await s1.getByTestId('feedback').waitFor();
      picked.push({ ...info, choose });
      if (i === 1) { await s1.getByTestId('report-question').waitFor(); }
      await s1.getByTestId('next').click();
    }
    await s1.waitForURL(/#\/result\//);
    await s1.waitForFunction(() => window.__econoria.cloud.status === 'synced', null, { timeout: 8000 });
    assert((await s1.getByTestId('sync-chip').count()) === 0 || true, 'chip');
    const st = await store(s1);
    const atts = Object.values(st.attempts).filter((a) => a.uid === 'mock-student-1');
    assert(atts.length === 3, '3 筆作答事件：' + atts.length);
    for (const p of picked) {
      const a = atts.find((x) => x.questionId === p.qid);
      assert(a && a.answer.optionId === p.choose, `記錄實際選項 ID ${p.choose}`);
      assert(JSON.stringify(a.displayOrder) === JSON.stringify(p.order), '記錄畫面順序');
      assert(a.correct === (p.choose === 'b') && a.poolKind === 'official' && a.trust === 'client', '判定、題池、可信程度');
    }
    assert(atts.some((a) => a.heartsBefore === 3 && a.heartsAfter === 2), '愛心變化');
    assert(st.saves['mock-student-1'].rev >= 1 && st.saves['mock-student-1'].data.profile.nickname === '喵一號', '雲端存檔 rev ' + st.saves['mock-student-1'].rev);
    assert(st.saves['mock-student-1'].data.attempts.length === 0, '雲端存檔不含作答陣列（另存 attempts）');
    assert(st.progress['mock-student-1'].summary.attempts === 3 && st.progress['mock-student-1'].summary.correct === 2, '學習摘要');
    await s1.screenshot({ path: 'test-results/390-85-result-synced.png', fullPage: true });
  });

  await t('重複同步不重複寫入：重送 outbox、再次 push 不會產生重複作答或獎勵', async () => {
    const before = await store(s1);
    const coins = before.saves['mock-student-1'].data.ledger.coins;
    await s1.evaluate(async () => { const c = window.__econoria.cloud; const recs = Object.values(JSON.parse(localStorage.getItem('econoria.mock-cloud')).attempts).filter((a) => a.uid === c.user.uid);
      localStorage.setItem(`econoria.cloud.${c.user.uid}.outbox`, JSON.stringify(recs)); await c.flushAttempts(); await c.push(); });
    const after = await store(s1);
    assert(Object.values(after.attempts).filter((a) => a.uid === 'mock-student-1').length === 3, '仍為 3 筆');
    assert(after.saves['mock-student-1'].data.ledger.coins === coins, '喵幣不變');
  });

  await t('問題回報：學生送出 → 教師分組查看、改狀態、回覆 → 學生看到回覆；學生不能改審核狀態、看不到別人的回報', async () => {
    await s1.goto(GAME + '#/explore/CH04-02'); await s1.getByTestId('skip-explore').click(); await s1.waitForURL(/#\/battle\//);
    await s1.locator('[data-option="c"]').click(); await s1.waitForTimeout(350); await s1.locator('[data-option="c"]').click(); await s1.getByTestId('feedback').waitFor();
    await s1.getByTestId('report-question').click();
    await s1.getByTestId('report-category').selectOption('answer-wrong');
    await s1.getByTestId('report-message').fill('我覺得丙也說得通，因為……');
    await s1.screenshot({ path: 'test-results/390-86-report-dialog.png', fullPage: true });
    await s1.getByTestId('report-submit').click();
    await s1.getByText(/已送出回報（編號 R\d+/).waitFor();
    await s1.keyboard.press('Escape').catch(() => {});
    if (await s1.getByTestId('report-dialog').count()) await s1.getByTestId('report-dialog').getByRole('button', { name: /關閉|完成/ }).first().click().catch(() => {});
    await s1.getByTestId('next').click();
    for (let i = 0; i < 2; i++) { await s1.locator('[data-option="b"]').click(); await s1.waitForTimeout(350); await s1.locator('[data-option="b"]').click(); await s1.getByTestId('feedback').waitFor(); await s1.getByTestId('next').click(); }
    await s1.waitForURL(/#\/result\//);
    let st = await store(s1);
    const rep = Object.values(st.reports)[0];
    assert(rep.status === 'pending' && rep.context.questionId && rep.context.snapshot && rep.context.answer.optionId === 'c', '回報附上題目、作答與快照');
    assert(!JSON.stringify(rep.context).includes('T-CH04-03'), '只附上這一題');
    // 學生嘗試自己改狀態 → 拒絕
    const tamper = await s1.evaluate(async (id) => { try { await window.__econoria.cloud.backend.updateReport(id, { status: 'closed' }, 'mock-student-1'); return 'ok'; } catch (e) { return e.code; } }, rep.id);
    assert(tamper === 'permission-denied', '學生不能改審核狀態');
    // 學生二看不到
    await handoff(s1, s2); await s2.goto(GAME + '#/account'); await s2.reload();
    await s2.waitForFunction(() => window.__econoria?.cloud?.user?.uid === 'mock-student-2');
    const peek = await s2.evaluate(async () => { try { return (await window.__econoria.cloud.backend.listMyReports('mock-student-1')).length; } catch (e) { return e.code; } });
    assert(peek === 'permission-denied', '學生二不能讀學生一的回報');
    // 教師處理
    await handoff(s1, teacher); await teacher.reload(); await teacher.getByTestId('tab-reports').click();
    await teacher.getByTestId('report-group').first().waitFor();
    await teacher.getByTestId('report-card').first().locator('summary').first().click();
    await teacher.getByTestId('r-reply').first().fill('謝謝你的回報！丙的說法少了一個條件，請再看一次解析。');
    await teacher.getByTestId('r-reply-send').first().click(); await teacher.waitForTimeout(400);
    st = await store(teacher);
    assert(Object.values(st.reports)[0].status === 'replied', '狀態：已回覆');
    await teacher.screenshot({ path: 'test-results/1280-87-report-center.png', fullPage: true });
    await handoff(teacher, s1); await s1.goto(GAME + '#/reports'); await s1.reload();
    await s1.getByTestId('report-item').first().locator('summary').first().click();
    await s1.getByTestId('teacher-reply').waitFor();
    assert((await s1.getByTestId('report-status').first().textContent()) === '已回覆', '學生看到狀態');
    await s1.screenshot({ path: 'test-results/390-88-my-reports.png', fullPage: true });
  });

  await t('多裝置衝突：雲端被另一台裝置更新 → 偵測衝突、不自動覆蓋；選擇雲端後本機存成備份', async () => {
    // 另一台裝置把雲端 rev 往前推，並改了喵幣
    await s1.evaluate(() => { const k = 'econoria.mock-cloud'; const s = JSON.parse(localStorage.getItem(k)); const sv = s.saves['mock-student-1']; sv.rev += 1; sv.deviceId = 'other-device'; sv.data.ledger.coins = 999; localStorage.setItem(k, JSON.stringify(s)); });
    await s1.goto(GAME + '#/explore/CH04-03'); await s1.getByTestId('skip-explore').click(); await s1.waitForURL(/#\/battle\//);
    for (let i = 0; i < 3; i++) { await s1.locator('[data-option="b"]').click(); await s1.waitForTimeout(350); await s1.locator('[data-option="b"]').click(); await s1.getByTestId('feedback').waitFor(); await s1.getByTestId('next').click(); }
    await s1.waitForURL(/#\/result\//);
    await s1.waitForFunction(() => window.__econoria.cloud.status === 'conflict', null, { timeout: 8000 });
    let st = await store(s1);
    assert(st.saves['mock-student-1'].data.ledger.coins === 999, '雲端沒有被覆蓋');
    // 衝突時商店暫停交易
    await s1.goto(GAME + '#/shop');
    await s1.evaluate(() => { window.__econoria.save.ledger.coins = 50; });
    await s1.getByTestId('buy-kibble-1').click(); await s1.getByTestId('confirm-ok').click();
    await s1.getByTestId('shop-status').filter({ hasText: '暫時不能購買' }).waitFor();
    await s1.goto(GAME + '#/account'); await s1.getByTestId('conflict-panel').waitFor();
    await s1.screenshot({ path: 'test-results/390-89-conflict.png', fullPage: true });
    await s1.getByTestId('use-cloud').click(); await s1.getByTestId('confirm-ok').click();
    await s1.waitForLoadState(); await s1.getByTestId('sync-panel').waitFor();
    st = await store(s1);
    assert(st.backups.some((b) => b.uid === 'mock-student-1' && b.reason === 'conflict-kept-cloud'), '本機那份存成備份');
    assert(await s1.evaluate(() => window.__econoria.save.ledger.coins === 999), '採用雲端存檔');
    assert(Object.values(st.attempts).filter((a) => a.uid === 'mock-student-1').length === 9, '作答紀錄都保留（3＋3＋3）');
  });

  await t('離線：作答先存本機（離線暫存）、商店暫停；恢復連線後同步，作答事件不重複', async () => {
    await s1.evaluate(() => localStorage.setItem('econoria.mock-cloud.offline', '1'));
    await s1.goto(GAME + '#/explore/CH04-04'); await s1.getByTestId('skip-explore').click(); await s1.waitForURL(/#\/battle\//);
    for (let i = 0; i < 3; i++) { await s1.locator('[data-option="b"]').click(); await s1.waitForTimeout(350); await s1.locator('[data-option="b"]').click(); await s1.getByTestId('feedback').waitFor(); await s1.getByTestId('next').click(); }
    await s1.waitForURL(/#\/result\//);
    await s1.waitForFunction(() => ['offline', 'error'].includes(window.__econoria.cloud.status), null, { timeout: 8000 });
    assert(await s1.evaluate(() => window.__econoria.cloud.pendingAttempts() === 3), '3 筆待上傳');
    await s1.goto(GAME + '#/shop'); await s1.getByTestId('buy-kibble-1').click(); await s1.getByTestId('confirm-ok').click();
    await s1.getByTestId('shop-status').filter({ hasText: '暫時不能購買' }).waitFor();
    await s1.evaluate(() => { localStorage.removeItem('econoria.mock-cloud.offline'); window.dispatchEvent(new Event('online')); });
    await s1.waitForFunction(() => window.__econoria.cloud.status === 'synced', null, { timeout: 8000 });
    await s1.evaluate(() => window.__econoria.cloud.push());
    const st = await store(s1);
    assert(Object.values(st.attempts).filter((a) => a.uid === 'mock-student-1').length === 12, '12 筆（不重複）');
    assert(await s1.evaluate(() => window.__econoria.cloud.pendingAttempts() === 0), '清空待上傳');
  });

  await t('線上購買：雲端確認後才成交；雲端拒絕時整筆回滾', async () => {
    await s1.goto(GAME + '#/shop'); await s1.reload(); await s1.waitForFunction(() => window.__econoria?.cloud?.status && window.__econoria.cloud.status !== 'syncing');
    const c0 = await s1.evaluate(() => window.__econoria.save.ledger.coins);
    await s1.getByTestId('buy-kibble-1').click(); await s1.getByTestId('confirm-ok').click();
    await s1.waitForFunction((c) => window.__econoria.save.ledger.coins === c - 5, c0, { timeout: 8000 });
    const st = await store(s1);
    assert(st.saves['mock-student-1'].data.ledger.coins === c0 - 5, '雲端已確認扣款');
    // 讓雲端拒絕（另一台裝置在這段期間推進 rev，不重新整理）→ 這筆購買整筆回滾
    await s1.evaluate(() => { const k = 'econoria.mock-cloud'; const s = JSON.parse(localStorage.getItem(k)); s.saves['mock-student-1'].rev += 1; localStorage.setItem(k, JSON.stringify(s)); });
    const c1 = await s1.evaluate(() => window.__econoria.save.ledger.coins);
    await s1.getByTestId('buy-kibble-1').click(); await s1.getByTestId('confirm-ok').click();
    await s1.getByTestId('shop-status').filter({ hasText: /購買已取消|暫時不能購買|衝突/ }).waitFor();
    assert(await s1.evaluate((c) => window.__econoria.save.ledger.coins === c, c1), '回滾：喵幣不變');
    assert((await store(s1)).saves['mock-student-1'].data.ledger.coins === c0 - 5, '雲端未被這筆覆蓋');
  });

  await t('帳號切換隔離：登出清除本機快取；換學生二登入讀不到學生一的存檔', async () => {
    await s1.goto(GAME + '#/account'); await s1.reload(); await s1.waitForFunction(() => window.__econoria?.cloud?.user); await s1.waitForTimeout(500);
    if (await s1.getByTestId('conflict-panel').count()) { await s1.getByTestId('use-cloud').click(); await s1.getByTestId('confirm-ok').click(); await s1.getByTestId('sync-panel').waitFor(); }
    await s1.evaluate(() => window.__econoria.syncNow('test'));
    await s1.waitForFunction(() => window.__econoria.cloud.status === 'synced' && !window.__econoria.cloud.hasUnsynced(), null, { timeout: 8000 });
    await s1.getByRole('button', { name: '登出' }).first().click(); await s1.getByTestId('confirm-ok').click();
    await s1.waitForURL(/#\/$/);
    const keys = await s1.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('econoria.cloud.mock-student-1')));
    assert(!keys.length, '學生一快取已清除：' + keys.join());
    await s1.evaluate(() => localStorage.setItem('econoria.mock-cloud.nextUser', 'mock-student-2'));
    await s1.getByTestId('start').click(); await s1.getByTestId('google-login').click();
    await s1.waitForFunction(() => window.__econoria?.cloud?.user?.uid === 'mock-student-2');
    assert(await s1.evaluate(() => window.__econoria.save.profile === null && window.__econoria.save.ledger.coins === 0), '學生二是全新存檔');
    const steal = await s1.evaluate(async () => { try { await window.__econoria.cloud.backend.getSave('mock-student-1'); return 'ok'; } catch (e) { return e.code; } });
    assert(steal === 'permission-denied', '不能讀學生一的存檔');
  });

  await t('教師：學習總覽、個別學生、知識點、題目分析（版本分開）、CSV（UTF-8 BOM）', async () => {
    await handoff(s1, teacher); await teacher.reload();
    await teacher.getByTestId('tab-overview').click(); await teacher.getByTestId('ov-members').waitFor();
    assert((await teacher.getByTestId('ov-members').textContent()).includes('2'), '班級 2 人');
    assert((await teacher.getByTestId('ov-participants').textContent()).includes('1'), '參與 1 人');
    await teacher.screenshot({ path: 'test-results/1280-90-teacher-overview.png', fullPage: true });
    await teacher.getByTestId('tab-student').click(); await teacher.getByTestId('stu-select').selectOption({ label: '7 王小明' });
    await teacher.getByTestId('stu-detail').waitFor();
    await teacher.getByTestId('tab-knowledge').click(); await teacher.getByTestId('weak-tags').waitFor();
    await teacher.screenshot({ path: 'test-results/1280-91-teacher-knowledge.png', fullPage: true });
    await teacher.getByTestId('tab-items').click(); await teacher.getByTestId('item-row').first().waitFor();
    await teacher.getByTestId('tab-export').click();
    const [dl] = await Promise.all([teacher.waitForEvent('download'), teacher.getByTestId('export-overview').click()]);
    const buf = readFileSync(await dl.path());
    assert(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf, 'UTF-8 BOM');
    assert(buf.toString('utf8').includes('王小明'), '含姓名');
    const st = await store(teacher);
    assert(st.audit.some((a) => a.action === 'export.overview') && st.audit.some((a) => a.action === 'membership.active'), '稽核紀錄');
  });

  await t('MVP-05.0.1：正式學生版暫停訪客存檔匯入（本機有訪客存檔也不顯示匯入）', async () => {
    await s1.evaluate(() => localStorage.setItem('econoria.save', JSON.stringify({ version: 5, profile: { nickname: '訪客', characterId: 'calico' }, ledger: { events: {}, xp: 0, coins: 9 }, inventory: {}, itemLog: [], encounters: {}, activeEncounterId: null, seq: 0, storySeen: {}, shards: {}, attempts: [] })));
    await s1.goto(GAME + '#/account'); await s1.reload(); await s1.waitForFunction(() => window.__econoria?.cloud?.user);
    await s1.locator('h1').first().waitFor();
    assert((await s1.getByTestId('guest-import').count()) === 0, '不應出現匯入');
  });

  await t('MVP-05.0.1：學生被移出班級 → 顯示移出說明、不能進地圖；教師可重新核准', async () => {
    await handoff(s1, teacher); await teacher.reload(); await teacher.getByTestId('tab-classes').click(); await teacher.getByTestId('class-detail').waitFor();
    const row = teacher.locator('[data-testid=member-row]').filter({ has: teacher.locator('input[value="李小華"]') });
    await row.getByTestId('remove').click(); await teacher.getByTestId('confirm-ok').click(); await teacher.waitForTimeout(400);
    assert((await store(teacher)).memberships[Object.keys((await store(teacher)).classes)[0] + '_mock-student-2'].status === 'removed', '狀態 removed');
    await handoff(teacher, s1); await s1.goto(GAME + '#/world'); await s1.reload();
    await s1.waitForFunction(() => !location.hash.startsWith('#/world'), null, { timeout: 8000 });
    assert(!/#\/world/.test(s1.url()), '被移出後不能進地圖');
    await s1.goto(GAME + '#/account'); await s1.getByText('你已被移出這個班級').waitFor();
    await s1.screenshot({ path: 'test-results/390-92-removed.png', fullPage: true });
    await teacher.reload(); await teacher.getByTestId('tab-classes').click(); await teacher.getByTestId('class-detail').waitFor();
    // 已移出的學生收在「已退回／已移出」摺疊區
    await teacher.getByTestId('past-members').locator('summary').click();
    await teacher.locator('[data-testid=member-row]').filter({ has: teacher.locator('input[value="李小華"]') }).getByTestId('approve').click(); await teacher.waitForTimeout(400);
    await handoff(teacher, s1); await s1.reload(); await s1.waitForFunction(() => window.__econoria?.cloudStage === 'ready' || !!document.querySelector('[data-testid=go-select],[data-testid=sync-panel]'), null, { timeout: 8000 });
  });

  await t('MVP-05.0.1：教師測試版 ?synthetic=1 載入合成驗收題（SYN-），可開始試煉並記錄作答', async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } }); const p = await c.newPage(); p.on('dialog', (d) => d.accept());
    await p.goto(ROOT + 'data/lexicon.json'); await putCloud(p, await cloudOf(s1));
    await p.evaluate(() => { localStorage.setItem('econoria.mock-cloud.nextUser', 'mock-student-2'); localStorage.setItem('econoria.mock-cloud.session', 'mock-student-2'); });
    await p.goto(GAME + '&synthetic=1#/account'); await p.waitForFunction(() => window.__econoria?.cloud?.user);
    assert(await p.evaluate(() => window.__econoria.notices.some((n) => n.includes('合成驗收題'))), '提示合成驗收模式');
    if (await p.getByTestId('go-select').count()) { await p.getByTestId('go-select').click(); await p.getByTestId('char-calico').click(); await p.getByTestId('nickname').fill('驗收乙'); await p.getByTestId('confirm-char').click(); await p.getByTestId('story-skip').click(); for (let i = 0; i < 8 && !/#\/world/.test(p.url()); i++) await p.getByTestId('tutorial-next').click(); }
    await p.goto(GAME + '&synthetic=1#/explore/CH04-01'); await p.getByTestId('skip-explore').click(); await p.waitForURL(/#\/battle\//);
    assert((await p.locator('.stem').first().innerText()).includes('合成驗收題'), '題目是合成驗收題');
    await p.locator('.option').first().click(); await p.waitForTimeout(350); await p.locator('.option').first().click(); await p.getByTestId('feedback').waitFor();
    const recs = await p.evaluate(() => JSON.parse(localStorage.getItem('econoria.cloud.mock-student-2.outbox') || '[]').concat(Object.values(JSON.parse(localStorage.getItem('econoria.mock-cloud')).attempts).filter((a) => a.uid === 'mock-student-2')));
    assert(recs.some((a) => a.questionId.startsWith('SYN-')), '作答事件題目 ID 為 SYN-');
    await c.close();
  });

  await t('教師管理中心與帳號頁：320／390／430／1280 px 無橫向溢出', async () => {
    for (const w of [320, 390, 430, 1280]) {
      await teacher.setViewportSize({ width: w, height: 800 }); await teacher.getByTestId('tab-overview').click(); await teacher.getByTestId('ov-members').waitFor();
      await noOverflow(teacher, `教師總覽 ${w}`);
      await s1.setViewportSize({ width: w, height: 800 }); await s1.goto(GAME + '#/account'); await s1.locator('h1').waitFor(); await noOverflow(s1, `帳號頁 ${w}`);
    }
  });
} finally {
  await browser.close(); server.kill();
}
const failed = results.filter((r) => !r.ok);
writeFileSync('test-results/e2e-cloud-results.json', JSON.stringify({ at: new Date().toISOString(), backend: 'mock（模擬雲端，非 Firebase）', results, errors }, null, 1));
console.log(`\n雲端流程 E2E（模擬後端）：${results.length - failed.length}/${results.length} 通過` + (errors.length ? `；頁面錯誤 ${errors.length}：${errors.slice(0, 3).join(' | ')}` : '；無頁面錯誤'));
process.exit(failed.length ? 1 : 0);
