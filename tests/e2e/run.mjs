#!/usr/bin/env node
/**
 * E2E 測試（Playwright + Chrome）。先 build，再：node tests/e2e/run.mjs
 * 以 /econoria/ 子路徑啟動 dist，逐項驗證 MVP 驗收清單，截圖存於 test-results/。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw;
for (const p of ['playwright', '/home/claude/.npm-global/lib/node_modules/playwright']) { try { pw = require(p); break; } catch { /* next */ } }
if (!pw) { console.error('找不到 playwright'); process.exit(1); }
const PORT = 4179;
const ROOT = `http://localhost:${PORT}/econoria/`;
const BASE = ROOT + '?teacher=1';  // 測試題只在教師測試模式載入
mkdirSync('test-results', { recursive: true });
const server = spawn(process.execPath, ['scripts/serve-dist.mjs', 'dist', '--port', String(PORT), '--review', 'private/review/questions'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const exe = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const browser = await pw.chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });

const results = [];
// 需要私人審閱題庫或審核中心（private/，只在教師本機開發資料夾，驗證工作區刻意不含）的測試：缺資料時標示「略過」而不是失敗
const HAS_PRIVATE = existsSync('private/review/questions') && existsSync('private/review-center/index.html');
const NEEDS_PRIVATE = [/審閱模式 ?\?review=1/, /MVP-04 審閱模式：五區/, /MVP-04 劇情：區域開場/, /MVP-04 最終試煉：提前挑戰/, /審核中心/];
async function t(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  if (!HAS_PRIVATE && NEEDS_PRIVATE.some((re) => re.test(name))) { results.push({ name, ok: true, skipped: true, error: '略過：此資料夾不含私人審閱題庫（private/）' }); console.log('－ 略過（需要私人審閱題庫）', name); return; }
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log('✓', name); }
  catch (e) { results.push({ name, ok: false, error: String(e?.message ?? e).split('\n')[0] }); console.log('✗', name, '\n   ', String(e?.message ?? e).split('\n').slice(0, 3).join('\n    ')); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const consoleErrors = [];
async function newPage(vp = { width: 390, height: 844 }, opts = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: vp.width < 600, ...opts });
  // 這組遊戲流程測試以「尚無教師核准題」為前提（用 CH04 示範題）；正式題庫已有核准題後，以空的正式題檔維持相同測試條件
  if (!process.env.REAL_BANK) await ctx.route('**/data/questions/ch0*.official.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 1, questions: [] }) }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  return page;
}
const noOverflow = async (page, where) => {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(sw <= iw, `${where} 橫向溢出：scrollWidth ${sw} > ${iw}`);
};
/** 序章劇情（可跳過）→ 玩法說明 → 地圖 */
async function passTutorial(page) {
  await page.getByTestId('story-skip').click();
  for (let i = 0; i < 10 && !/#\/world/.test(page.url()); i++) await page.getByTestId('tutorial-next').click();
  await page.waitForURL(/#\/world/);
}
async function onboard(page, cat = 'calico', nick = '測試喵') {
  await page.goto(BASE);
  await page.getByTestId('start').click();
  await page.getByTestId('char-' + cat).click();
  await page.getByTestId('nickname').fill(nick);
  await page.getByTestId('confirm-char').click();
  await passTutorial(page);
}
/** 選擇題：點一次選取，間隔 0.35 秒再點一次＝送出（2026-12-01 教師決定） */
async function tapConfirm(page, sel) { await page.locator(sel).click(); await page.waitForTimeout(350); await page.locator(sel).click(); }
/** 讀取目前題目並作答（right=true 答對） */
async function answer(page, right = true) {
  const info = await page.evaluate(() => {
    const app = window.__econoria; const enc = app.save.encounters[app.save.activeEncounterId];
    const qid = enc.questionIds.find((id) => !enc.answers[id]); const q = app.bank.byId.get(qid);
    return { qid, ans: q.answer, opts: (q.options ?? []).map((o) => o.id) };
  });
  if (info.ans.kind === 'option') {
    const id = right ? info.ans.optionId : info.opts.find((o) => o !== info.ans.optionId);
    await tapConfirm(page, `[data-option="${id}"]`);
  } else {
    await page.getByTestId('numeric').fill(String(right ? info.ans.value : info.ans.value + 1000));
    await page.getByTestId('submit').click();
  }
  await page.getByTestId('feedback').waitFor();
  return info;
}
async function play(page, node, pattern) {
  await page.goto(BASE + '#/explore/' + node);
  await page.getByTestId('skip-explore').click().catch(() => {});
  await page.waitForURL(/#\/battle\//);
  for (const right of pattern) { await answer(page, right); await page.getByTestId('next').click(); }
  await page.waitForURL(/#\/result\//);
}

try {
  // 1. 四種寬度：完整導覽不溢出 + 截圖
  for (const vp of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 430, height: 932 }, { width: 1280, height: 800 }]) {
    await t(`版面 ${vp.width}px：標題→選角→教學→地圖→區域→戰鬥→結果 無橫向溢出`, async () => {
      const page = await newPage(vp);
      await page.goto(BASE);
      await page.locator('.title-logo').waitFor();
      await noOverflow(page, '標題'); await page.screenshot({ path: `test-results/${vp.width}-01-title.png` });
      await page.getByTestId('start').click();
      await noOverflow(page, '選角'); await page.screenshot({ path: `test-results/${vp.width}-02-select.png`, fullPage: true });
      await page.getByTestId('char-orange-tabby').click();
      await page.getByTestId('nickname').fill('橘子');
      await page.getByTestId('confirm-char').click();
      await noOverflow(page, '教學'); await page.screenshot({ path: `test-results/${vp.width}-03-tutorial.png` });
      await passTutorial(page);
      await page.waitForURL(/#\/world/); await page.waitForTimeout(300);
      await noOverflow(page, '世界地圖'); await page.screenshot({ path: `test-results/${vp.width}-04-world.png`, fullPage: true });
      await page.getByTestId('island-microria').click();
      await noOverflow(page, '島嶼'); await page.screenshot({ path: `test-results/${vp.width}-05-island.png`, fullPage: true });
      await page.getByTestId('region-CH04').click();
      await page.waitForTimeout(300);
      await noOverflow(page, '區域'); await page.screenshot({ path: `test-results/${vp.width}-06-region.png`, fullPage: true });
      await page.getByTestId('node-CH04-02').click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `test-results/${vp.width}-07-explore.png` });
      await noOverflow(page, '探索劇情');
      await page.getByTestId('skip-explore').click();
      await page.waitForURL(/#\/battle\//, { timeout: 6000 });
      await page.waitForTimeout(300);
      await noOverflow(page, '戰鬥'); await page.screenshot({ path: `test-results/${vp.width}-08-battle.png`, fullPage: true });
      await answer(page, false);
      await noOverflow(page, '解析'); await page.screenshot({ path: `test-results/${vp.width}-09-feedback.png`, fullPage: true });
      await page.getByTestId('next').click();
      await answer(page, true); await page.getByTestId('next').click();
      await answer(page, true); await page.getByTestId('next').click();
      await page.waitForURL(/#\/result\//);
      await noOverflow(page, '結果'); await page.screenshot({ path: `test-results/${vp.width}-10-result.png`, fullPage: true });
      assert((await page.getByTestId('outcome').textContent()) === '記憶部分修復', '2/3 應為部分修復');
      await page.context().close();
    });
  }

  // 2. 正確路徑：3/3 完整修復、獎勵、節點狀態；再次挑戰不重複發首次獎勵
  await t('正確路徑：3/3 完整修復，首次獎勵 XP30＋金幣16，重玩不重複發獎', async () => {
    const page = await newPage();
    await onboard(page);
    await play(page, 'CH04-04', [true, true, true]);
    assert((await page.getByTestId('score').textContent()) === '3 / 3', '分數');
    assert((await page.getByTestId('outcome').textContent()) === '記憶完整修復！', '完整修復');
    const rewards = await page.getByTestId('rewards').textContent();
    assert(rewards.includes('首次完整修復') && rewards.includes('首次答對'), '獎勵列表');
    let L = await page.evaluate(() => window.__econoria.save.ledger);
    assert(L.xp === 30 && L.coins === 16, `ledger ${JSON.stringify(L)}`);
    await page.getByTestId('retry').click();
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    for (let i = 0; i < 3; i++) { await answer(page, true); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
    L = await page.evaluate(() => window.__econoria.save.ledger);
    assert(L.xp === 30 && L.coins === 16, '重玩不應重複發獎 ' + JSON.stringify(L));
    await page.getByTestId('back-map').click();
    assert(await page.getByTestId('node-CH04-04').textContent().then((x) => x.includes('記憶已修復')), '節點狀態');
    await page.context().close();
  });

  // 3. 錯誤路徑 + 修復：0/3 待修復 → 修復戰兩輪 → 已修復
  await t('錯誤路徑：0/3 待修復、不扣資產；兩道不同變式修復成功', async () => {
    const page = await newPage();
    await onboard(page);
    await play(page, 'CH04-01', [true, true, true]);
    const before = await page.evaluate(() => ({ ...window.__econoria.save.ledger }));
    await play(page, 'CH04-06', [false, false, false]);
    assert((await page.getByTestId('outcome').textContent()) === '記憶等待修復', '0/3 待修復');
    const after = await page.evaluate(() => ({ ...window.__econoria.save.ledger }));
    assert(after.xp === before.xp && after.coins === before.coins, '答錯不扣資產');
    await page.getByTestId('go-repair').click();
    await page.screenshot({ path: 'test-results/390-11-repair-list.png', fullPage: true });
    const startText = await page.getByTestId('start-repair').textContent();
    assert(/3 題/.test(startText), '應有 3 題可修復：' + startText);
    // 修復戰 1（答對一題，其餘也答對）
    await page.getByTestId('start-repair').click();
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    const first = [];
    for (let i = 0; i < 3; i++) { first.push((await answer(page, true)).qid); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
    let reps = await page.evaluate(() => Object.values(window.__econoria.save.repairs));
    assert(reps.every((r) => r.status === 'pending' && r.variantSuccesses.length === 1), '第一輪後皆 1/2');
    assert(reps.every((r) => !r.variantSuccesses.includes(r.questionId)), '變式不可為原題');
    await page.goto(BASE + '#/repair');
    await page.getByTestId('start-repair').click();
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    for (let i = 0; i < 3; i++) { await answer(page, true); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
    reps = await page.evaluate(() => Object.values(window.__econoria.save.repairs));
    assert(reps.every((r) => r.status === 'repaired' && new Set(r.variantSuccesses).size === 2), '兩道不同變式後已修復');
    await page.goto(BASE + '#/repair');
    await page.getByTestId('no-repair').waitFor();
    await page.screenshot({ path: 'test-results/390-12-repair-done.png', fullPage: true });
    await page.context().close();
  });

  // 4. 數值輸入驗證、雙擊防重複
  await t('2026-12-01 作答操作：選擇題點兩次送出（快速連點不算）、結果在選項正下方、上方固定區不縮放、題目可放大', async () => {
    const page = await newPage({ width: 390, height: 640 });
    await onboard(page);
    await page.goto(BASE + '#/explore/CH04-01');
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    // 找到一題選擇題
    for (let i = 0; i < 3 && !(await page.locator('.option').count()); i++) { await answer(page, true); await page.getByTestId('next').click(); }
    assert(await page.locator('.option').count(), '應有選擇題');
    assert(!(await page.getByTestId('submit').count()), '選擇題不顯示確認按鈕');
    assert(await page.getByTestId('tap-tip').isVisible(), '顯示操作說明');
    const n0 = await page.evaluate(() => window.__econoria.save.attempts.length);
    const first = page.locator('.option').first();
    await first.click(); await first.click(); // 0.3 秒內連點：只算選取
    await page.waitForTimeout(100);
    assert(!(await page.getByTestId('feedback').count()), '快速連點不送出');
    assert((await first.getAttribute('aria-checked')) === 'true', '已選取');
    assert(await first.locator('.opt-confirm').isVisible(), '顯示「再點一次確認」');
    await page.locator('.option').nth(1).click(); // 換選項
    assert((await first.getAttribute('aria-checked')) === 'false', '可換答案');
    await page.waitForTimeout(350);
    await page.locator('.option').nth(1).click();
    await page.getByTestId('feedback').waitFor();
    assert((await page.evaluate(() => window.__econoria.save.attempts.length)) - n0 === 1, '只記一次作答');
    const order = await page.evaluate(() => { const fb = document.querySelector('[data-testid=feedback]'); return fb.previousElementSibling?.classList.contains('options') && !document.querySelector('.qcard details.hint'); });
    assert(order, '結果緊接在選項下方，提示區收起');
    // 捲動：上方列＋戰鬥畫面＋愛心整塊固定、大小不變
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    const full = await page.locator('.battle-head .stage').evaluate((e) => e.offsetHeight);
    await page.evaluate(() => window.scrollTo(0, 200)); await page.waitForTimeout(300);
    const hd = await page.getByTestId('battle-head').evaluate((e) => ({ top: Math.round(e.getBoundingClientRect().top), h: e.querySelector('.stage').offsetHeight, exit: !!e.querySelector('[data-testid=exit]') }));
    assert(hd.top === 0 && hd.h === full && hd.exit, '捲動後固定區在頂端、大小不變、含離開鈕：' + JSON.stringify(hd) + ' full=' + full);
    assert(await page.getByTestId('kibble').isVisible() && await page.getByTestId('exit').isVisible(), '捲動時仍看得到貓乾乾與離開');
    // 題目放大：滿版、細條有縮小鈕與愛心；換題維持放大；縮小回到一般畫面
    await page.getByTestId('q-zoom').click();
    const z = await page.getByTestId('qwrap').evaluate((e) => { const r = e.getBoundingClientRect(); return { fixed: getComputedStyle(e).position, w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight }; });
    assert(z.fixed === 'fixed' && z.w === z.vw && z.h === z.vh, '題目區放大為滿版：' + JSON.stringify(z));
    assert(await page.getByTestId('q-shrink').isVisible() && await page.locator('.zoom-hearts .hearts').count(), '細條有縮小鈕與愛心');
    await page.getByTestId('next').click(); await page.waitForTimeout(600);
    assert(await page.getByTestId('qwrap').evaluate((e) => e.classList.contains('is-zoomed')), '換題後維持放大');
    await page.getByTestId('q-shrink').click();
    assert(!(await page.getByTestId('qwrap').evaluate((e) => e.classList.contains('is-zoomed'))), '縮小回到一般畫面');
    assert((await page.evaluate(() => window.scrollY)) === 0, '縮小後回到最上方');
    await page.context().close();
  });

  await t('數值題：空白/非法值被擋、不鎖定；正確值可提交；雙擊只記一次', async () => {
    const page = await newPage();
    await onboard(page);
    // 找出有數值題的節點（CH04-02 三題含兩題數值）
    await page.goto(BASE + '#/explore/CH04-02');
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    let found = false;
    for (let i = 0; i < 3; i++) {
      const isNum = await page.getByTestId('numeric').count();
      if (isNum && !found) {
        found = true;
        await page.getByTestId('submit').click();
        assert(/請先輸入數字/.test(await page.locator('.error').textContent()), '空白應提示');
        await page.getByTestId('numeric').fill('abc');
        await page.getByTestId('submit').click();
        assert(/只能輸入數字/.test(await page.locator('.error').textContent()), '非法值應提示');
        assert(await page.getByTestId('numeric').isEnabled(), '未鎖定');
        const n0 = await page.evaluate(() => window.__econoria.save.attempts.length);
        const v = await page.evaluate(() => { const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId]; return a.bank.byId.get(e.questionIds.find((id) => !e.answers[id])).answer.value; });
        await page.getByTestId('numeric').fill(String(v).replace(/\d/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0))); // 全形數字
        await page.getByTestId('submit').dblclick({ force: true });
        await page.getByTestId('feedback').waitFor();
        const n1 = await page.evaluate(() => window.__econoria.save.attempts.length);
        assert(n1 - n0 === 1, '雙擊只記一次，實際 ' + (n1 - n0));
        assert((await page.getByTestId('feedback').textContent()).includes('答對'), '全形數字判為正確');
        await page.getByTestId('next').click();
      } else { await answer(page, true); await page.getByTestId('next').click(); }
    }
    assert(found, '應遇到數值題');
    await page.context().close();
  });

  // 5. 重新整理與退出：已提交保留、未提交不算、可繼續
  await t('戰鬥中重新整理與退出：已提交題保留，可從區域頁繼續', async () => {
    const page = await newPage();
    await onboard(page);
    await page.goto(BASE + '#/explore/CH04-03');
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    const q1 = await answer(page, true);
    // 第二題選了但不提交
    await page.getByTestId('next').click();
    await page.locator('.option, [data-testid=numeric]').first().click();
    await page.reload();
    await page.locator('.qcard').waitFor();
    assert((await page.locator('.qhead').textContent()).includes('第 2 / 3 題'), '重新整理後從第 2 題繼續');
    const st = await page.evaluate(() => ({ n: window.__econoria.save.attempts.length, id: window.__econoria.save.attempts[0].questionId }));
    assert(st.n === 1 && st.id === q1.qid, '只保留已提交的 1 題');
    await page.getByTestId('exit').click();
    await page.getByTestId('confirm-ok').click();
    await page.waitForURL(/#\/region\/CH04/);
    // 教師決定：離開＝放棄，區域頁不再出現「繼續戰鬥」
    await page.waitForTimeout(300);
    assert(!(await page.getByTestId('resume').count()), '離開後視為放棄');
    assert(await page.evaluate(() => window.__econoria.save.activeEncounterId === null), '沒有進行中的戰鬥');
    await page.screenshot({ path: 'test-results/390-13-resume.png', fullPage: true });
    // 關閉分頁後重開仍在
    const ctx = page.context();
    const p2 = await ctx.newPage(); await p2.goto(BASE + '#/journal'); await p2.locator('.attempts li').first().waitFor();
    assert((await p2.locator('.attempts li').count()) === 1, '日誌 1 筆');
    await ctx.close();
  });

  // 6. 鎖定與內容準備中
  await t('鎖定章節/準備中節點不可答題；超範圍子節不存在；Macroria 不可進入', async () => {
    const page = await newPage();
    await onboard(page);
    await page.goto(BASE + '#/explore/CH05-01');
    assert(await page.getByText('內容準備中').first().isVisible(), 'CH05 準備中');
    assert((await page.evaluate(() => Object.keys(window.__econoria.save.encounters).length)) === 0, '不得開戰');
    await page.goto(BASE + '#/region/CH01');
    assert(await page.getByText('尚未開放').isVisible(), 'CH01 未開放');
    await page.goto(BASE + '#/explore/CH07-01-03');
    assert(await page.getByText('找不到這個節點').isVisible(), '超範圍');
    await page.goto(BASE + '#/world');
    assert((await page.getByTestId('island-macroria').evaluate((e) => e.tagName)) === 'SPAN', 'Macroria 不是連結');
    await page.goto(BASE + '#/island/microria');
    const states = await page.locator('ul.list .list-item').allTextContents();
    assert((await page.getByTestId('final-entry').textContent()).includes('內容準備中'), '教師測試題只有 CH04：最終試煉顯示內容準備中');
    assert(states.some((s) => s.includes('CH04') && s.includes('可探索')), 'CH04 可探索');
    assert(states.filter((s) => s.includes('內容準備中')).length === 4, 'CH03/05/06/07 準備中');
    assert(states.filter((s) => s.includes('未開放')).length === 5, 'CH01/02/08/09/10 未開放');
    await page.goto(BASE + '#/region/CH05');
    await page.screenshot({ path: 'test-results/390-14-region-preparing.png', fullPage: true });
    await page.context().close();
  });

  // 7. 圖形放大、鍵盤、示範題標記
  await t('SVG 圖形可放大與關閉；鍵盤 1–4 選項；畫面標示測試題', async () => {
    const page = await newPage();
    await onboard(page);
    // 找有圖形題的節點：CH04-05 有兩題圖形題
    for (let attempt = 0; attempt < 4; attempt++) {
      await page.goto(BASE + '#/explore/CH04-05');
      await page.getByTestId('skip-explore').click().catch(() => {});
      await page.waitForURL(/#\/battle\//);
      for (let i = 0; i < 3; i++) {
        if (await page.getByTestId('zoom').count()) {
          assert(await page.locator('.badge.demo').first().isVisible(), '測試題標記');
          const alt = await page.locator('.graph-img').getAttribute('alt');
          assert(alt && alt.length > 10, 'SVG 有 alt');
          await page.getByTestId('zoom').click();
          await page.locator('dialog.zoom').waitFor();
          await page.getByRole('button', { name: '放大', exact: true }).click();
          await page.screenshot({ path: 'test-results/390-15-zoom.png' });
          await page.keyboard.press('Escape');
          await page.locator('dialog.zoom').waitFor({ state: 'detached' });
          await page.keyboard.press('1');
          assert((await page.locator('[aria-checked=true]').count()) === 1, '鍵盤選擇');
          await page.screenshot({ path: 'test-results/390-16-graph-question.png', fullPage: true });
          return;
        }
        await answer(page, true); await page.getByTestId('next').click();
      }
      await page.waitForURL(/#\/result\//);
    }
    throw new Error('未遇到圖形題');
  });

  // 8. 選項亂序：同題不同戰鬥的顯示順序可不同，但判分正確
  await t('選項亂序不影響判分（DOM 實測）', async () => {
    const page = await newPage();
    await onboard(page);
    const orders = new Set();
    for (let k = 0; k < 4; k++) {
      await page.goto(BASE + '#/explore/CH04-01');
      await page.getByTestId('skip-explore').click().catch(() => {});
      await page.waitForURL(/#\/battle\//);
      for (let i = 0; i < 3; i++) {
        const ids = await page.locator('[data-option]').evaluateAll((els) => els.map((e) => e.dataset.option).join(''));
        if (ids.length === 4) orders.add(ids);
        const info = await answer(page, true);
        assert((await page.getByTestId('feedback').textContent()).includes('答對'), '應判為正確 ' + info.qid);
        await page.getByTestId('next').click();
      }
    }
    assert(orders.size >= 2, '應出現不同排列：' + [...orders].join(','));
    await page.context().close();
  });

  // 9. 減少動態效果、素材缺失提示
  await t('prefers-reduced-motion 生效；素材缺失顯示占位而不中斷', async () => {
    const page = await newPage({ width: 390, height: 844 }, { reducedMotion: 'reduce' });
    await page.route('**/enemies/ch04/gear-spirit/idle.webp', (r) => r.fulfill({ status: 404, body: '' }));
    await onboard(page);
    assert(await page.evaluate(() => document.documentElement.classList.contains('reduce-motion')), 'reduce-motion class');
    await page.goto(BASE + '#/explore/CH04-04');
    await page.getByTestId('skip-explore').click();
    await page.waitForURL(/#\/battle\//, { timeout: 4000 });
    await page.locator('.missing-asset').first().waitFor();
    await page.screenshot({ path: 'test-results/390-17-missing-asset.png' });
    await answer(page, true);
    await page.context().close();
  });

  // 10. 存檔版本、遷移、重置
  await t('存檔：舊版遷移、較新版本不覆寫、重置清除', async () => {
    const page = await newPage();
    await page.goto(BASE);
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('econoria-guest', JSON.stringify({ nickname: '舊檔喵', cat: 'gray-tabby' })); });
    await page.reload();
    await page.getByText('已將舊版存檔').waitFor();
    assert((await page.getByTestId('start').textContent()).includes('舊檔喵'), '遷移後保留暱稱');
    await page.evaluate(() => localStorage.setItem('econoria.save', JSON.stringify({ version: 99, secret: 1 })));
    await page.reload();
    await page.getByText('比本程式新').waitFor();
    assert((await page.evaluate(() => JSON.parse(localStorage.getItem('econoria.save')).version)) === 99, '不得覆寫新版存檔');
    await page.evaluate(() => localStorage.clear());
    await onboard(page);
    await play(page, 'CH04-01', [true, false, true]);
    await page.goto(BASE + '#/settings');
    await page.getByTestId('reset').click();
    await page.getByTestId('confirm-ok').click();
    await page.waitForLoadState('load'); await page.waitForTimeout(500);
    assert((await page.getByTestId('start').textContent()).includes('訪客開始'), '重置後回到新存檔');
    assert(await page.evaluate(() => !localStorage.getItem('econoria.save') || JSON.parse(localStorage.getItem('econoria.save')).attempts.length === 0), '存檔清空');
    await page.context().close();
  });

  // 11. 守護者：共用引擎、boss 背景、5 題
  await t('區域守護者：boss 背景與 5 題（測試題池）', async () => {
    const page = await newPage({ width: 1280, height: 800 });
    await onboard(page);
    await page.goto(BASE + '#/region/CH04');
    await page.getByTestId('guardian').click();
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    await page.locator('.fog-seg').nth(4).waitFor();
    assert((await page.locator('.stage-bg').getAttribute('src')).includes('ch04/boss'), 'boss 背景');
    assert((await page.locator('.fog-seg').count()) === 5, '5 格迷霧');
    await page.screenshot({ path: 'test-results/1280-18-guardian.png' });
    for (let i = 0; i < 5; i++) { await answer(page, true); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
    await page.screenshot({ path: 'test-results/1280-19-guardian-result.png', fullPage: true });
    assert(await page.locator('img[alt*="迷霧已解除"]').count(), '顯示 defeated（解除迷霧）');
    await page.context().close();
  });

  // 12. 教師審閱模式：載入轉換後的主題庫 CH04（不部署），html-subset 正常顯示
  await t('審閱模式 ?review=1：主題庫 CH04 轉換題可戰鬥、標示審閱題；一般模式看不到', async () => {
    const page = await newPage();
    await page.goto(ROOT + '?review=1#/');
    await onboard(page).catch(() => {});
    await page.goto(ROOT + '?review=1#/region/CH04');
    await page.getByText('教師審閱模式').first().waitFor();
    assert(await page.locator('.badge.review').count() >= 1, '審閱題標記');
    await page.screenshot({ path: 'private/screenshots/390-20-review-region.png', fullPage: true });
    await page.goto(ROOT + '?review=1#/explore/CH04-04');
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    const qid = await page.evaluate(() => { const a = window.__econoria; return a.save.encounters[a.save.activeEncounterId].questionIds[0]; });
    assert(/^c4_|^CH04-(QA|NEW|REV|G)/.test(qid), '使用主題庫原 ID 或遊戲新增題 ID：' + qid);
    await page.screenshot({ path: 'private/screenshots/390-21-review-battle.png', fullPage: true });
    for (let i = 0; i < 3; i++) { await answer(page, true); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
    const p2 = await newPage();
    await p2.goto(ROOT + '#/');
    await p2.waitForFunction(() => window.__econoria);
    const hasReview = await p2.evaluate(() => [...window.__econoria.bank.byId.keys()].some((k) => k.startsWith('c4_')));
    assert(!hasReview, '一般模式不得載入審閱題');
    const r = await p2.request.get(ROOT + 'data/questions/ch04.official.json');
    assert((await r.json()).questions.every((q) => q.status === 'published' && q.reviewedBy && q.reviewedAt && q.publishCategory), '學生端正式題檔只含教師核准題（含核准紀錄）');
    await page.context().close(); await p2.context().close();
  });
  // 13. 學生端（無 ?teacher=1）不顯示測試題
  await t('學生端模式：不載入測試題，CH04 顯示內容準備中', async () => {
    const page = await newPage();
    await page.goto(ROOT);
    await page.getByTestId('start').click();
    await page.getByTestId('char-calico').click();
    await page.getByTestId('nickname').fill('學生');
    await page.getByTestId('confirm-char').click();
    await passTutorial(page);
    await page.goto(ROOT + '#/region/CH04');
    await page.getByText('內容準備中').first().waitFor();
    assert((await page.locator('a[data-testid^="node-"]').count()) === 0, '不可有可點節點');
    assert(!(await page.evaluate(() => [...window.__econoria.bank.byId.keys()].length)), '不得載入任何題目');
    await page.context().close();
  });

  // 14. 愛心與貓乾乾、背包、圖示
  await t('愛心：答錯扣 1、貓乾乾補 1、滿血不可用、每場上限 2；背包數量；圖示載入', async () => {
    const page = await newPage();
    await onboard(page);
    await page.goto(BASE + '#/inventory');
    await page.getByTestId('inv-cat-kibble').waitFor();
    assert((await page.getByTestId('inv-cat-kibble').textContent()).includes('3 個'), '起始 3 個');
    await page.screenshot({ path: 'test-results/390-22-inventory.png', fullPage: true });
    await page.goto(BASE + '#/explore/CH04-04');
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    const hearts = async () => Number(await page.getByTestId('hearts').getAttribute('data-hearts'));
    assert(await hearts() === 3, '開場 3 顆');
    assert(await page.locator('[data-testid=battle-head] .heart.full').count() === 3 && await page.locator('[data-testid=battle-head] .heart.empty').count() === 0, '3 顆實心');
    assert(await page.getByTestId('kibble').isDisabled(), '愛心已滿時不可用');
    assert(/愛心已滿/.test(await page.locator('.kib-reason').textContent()), '顯示原因');
    await answer(page, false);
    assert(await hearts() === 2 && await page.locator('[data-testid=battle-head] .heart.empty').count() === 1, '扣 1 顆，空心 1');
    assert((await page.getByTestId('hearts').getAttribute('aria-label')) === '愛心 2 / 3', '無障礙文字');
    await page.screenshot({ path: 'test-results/390-23-hearts-damage.png', fullPage: true });
    await page.getByTestId('kibble').click();
    assert(await hearts() === 3, '補回 3 顆');
    await page.getByTestId('next').click();
    await answer(page, false); await page.getByTestId('kibble').click();
    await page.getByTestId('next').click();
    await answer(page, false);
    assert(await page.getByTestId('kibble').isDisabled(), '每場上限 2');
    assert(/上限/.test(await page.locator('.kib-reason').textContent()), '顯示上限原因');
    await page.screenshot({ path: 'test-results/390-24-kibble-limit.png', fullPage: true });
    await page.getByTestId('next').click();
    await page.waitForURL(/#\/result\//);
    assert(await page.evaluate(() => window.__econoria.engine.count('cat-kibble')) === 1, '剩 1 個');
    const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src));
    assert(!broken.length && !(await page.locator('.missing-asset').count()), '圖示皆載入：' + broken.join(','));
    await page.context().close();
  });

  // 15. 連錯引導、最後一題救援：先看完救援與解析，再結算
  await t('連錯 2 題引導；最後一題歸零：救援卡＋解析都顯示、引導不重複，按「前往結算」才結算；結果記錄救援次數', async () => {
    const page = await newPage();
    await onboard(page);
    await page.goto(BASE + '#/explore/CH04-02');
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    await answer(page, false); await page.getByTestId('next').click();
    await answer(page, false);
    assert(await page.getByTestId('guidance').count() === 1, '第 2 題連錯：引導');
    assert(!(await page.getByTestId('rescue').count()), '尚未救援');
    assert(Number(await page.getByTestId('hearts').getAttribute('data-hearts')) === 1, '引導不回血');
    await page.screenshot({ path: 'test-results/390-25-guidance.png', fullPage: true });
    await page.getByTestId('next').click();
    await answer(page, false);
    assert(await page.getByTestId('rescue').count() === 1, '最後一題救援');
    assert(!(await page.getByTestId('guidance').count()), '同回合救援優先，不重複出現引導');
    assert(!(await page.locator('.explain').isVisible()), '解析預設收合');
    await page.getByTestId('explain-toggle').locator('summary').click();
    assert(await page.locator('.explain').isVisible(), '點「看解析」後顯示解析');
    assert(Number(await page.getByTestId('hearts').getAttribute('data-hearts')) === 2, '恢復 2 顆');
    assert(/battle/.test(page.url()), '尚未自動結算');
    await page.screenshot({ path: 'test-results/390-26-rescue-last.png', fullPage: true });
    assert((await page.getByTestId('next').textContent()).includes('前往結算'), '按鈕');
    await page.getByTestId('next').click();
    await page.waitForURL(/#\/result\//);
    assert((await page.getByTestId('rescues').textContent()).includes('1 次'), '結果顯示救援次數');
    assert((await page.getByTestId('outcome').textContent()) === '記憶等待修復', '判定不變');
    await page.context().close();
  });

  // 16. 引導不洩漏未作答題目答案
  await t('學習引導只引用剛作答完的題目，不含尚未作答題目的答案', async () => {
    const page = await newPage();
    await onboard(page);
    await page.goto(BASE + '#/explore/CH04-GUARDIAN');
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    await answer(page, false); await page.getByTestId('next').click();
    await answer(page, false);
    const g = await page.getByTestId('guidance').textContent();
    const leak = await page.evaluate((text) => {
      const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId];
      return e.questionIds.filter((id) => !e.answers[id]).some((id) => {
        const q = a.bank.byId.get(id);
        const ans = q.answer.kind === 'option' ? q.options.find((o) => o.id === q.answer.optionId).text : String(q.answer.value);
        return ans.length > 3 && text.includes(ans);
      });
    }, g);
    assert(!leak, '引導文字不得含未作答題目的答案');
    await page.context().close();
  });

  // 17. 正式命名顯示（320px）
  await t('正式世界觀命名：選角、教學、地圖、區域、日誌、背包、導航；教師模式才顯示教材範圍', async () => {
    const page = await newPage({ width: 320, height: 640 });
    await page.goto(BASE);
    await page.getByTestId('start').click();
    await page.getByTestId('char-orange-tabby').click();
    const detail = await page.locator('.char-detail').textContent();
    assert(detail.includes('逐風之心') && detail.includes('聆聽微風捎來的訊息') && !detail.includes('逐光探險家'), '角色介紹（只放特質簡介與台詞，不重複卡片資訊）');
    const moka = await page.getByTestId('char-orange-tabby').textContent();
    assert(moka.includes('莫卡') && moka.includes('Moka') && moka.includes('逐光探險家') && moka.includes('逐風之心'), '角色卡（名字、職稱、特質）');
    const cards = await page.locator('.char-card').allTextContents();
    for (const n of ['莫卡', '琥珀', '諾克斯', '米露', '洛恩']) assert(cards.some((c) => c.includes(n)), n);
    await noOverflow(page, '選角 320');
    await page.screenshot({ path: 'test-results/320-27-select-names.png', fullPage: true });
    await page.getByTestId('nickname').fill('自訂暱稱');
    await page.getByTestId('confirm-char').click();
    const prologue = [];
    await page.getByTestId('prologue').waitFor();
    for (let i = 0; i < 20 && await page.getByTestId('prologue').count(); i++) { prologue.push(await page.getByTestId('prologue').textContent()); await page.getByTestId('story-next').click(); }
    assert(prologue.some((x) => x.includes('自訂暱稱')), '序章帶入暱稱 {playerName}');
    assert(prologue.some((x) => x.includes('布布')) && !prologue.some((x) => x.includes('{')), '序章：布布、無殘留占位符');
    const tut = [];
    for (let i = 0; i < 10 && !/#\/world/.test(page.url()); i++) { tut.push(await page.locator('.bubble').textContent()); await page.getByTestId('tutorial-next').click(); }
    assert(tut.some((x) => x.includes('啾啾菇') && x.includes('Jhujhu Gu')), '導師');
    await page.waitForURL(/#\/world/);
    await page.goto(ROOT + '#/world');
    await page.locator('h1').waitFor();
    const body = await page.locator('main').textContent();
    assert(body.includes('艾可諾亞大陸') && body.includes('米克羅亞島') && body.includes('馬克羅亞島'), '地理名稱');
    assert(!/上冊島|下冊島/.test(await page.locator('body').textContent()), '不得出現上冊島／下冊島');
    assert(!body.includes('教材'), '學生端不顯示教材範圍');
    const nav = await page.locator('.bottomnav').textContent();
    for (const n of ['地圖', '日誌', '背包', '修復', '設定']) assert(nav.includes(n), n);
    await page.goto(BASE + '#/island/microria');
    await page.locator('h1').waitFor();
    const isl = await page.locator('main').textContent();
    for (const n of ['星願市集', '齒輪工坊', '紫晶礦山', '迷霧商都遺跡', '銀衡公會']) assert(isl.includes(n), n);
    assert(isl.includes('未開放區域'), '未定案區域不顯示提案名');
    await page.goto(BASE + '#/region/CH04');
    assert((await page.locator('h1').textContent()).includes('齒輪工坊'), '區域標題');
    assert((await page.locator('main').textContent()).includes('Gearwind Workshop'), '英文名');
    await noOverflow(page, '區域 320');
    await page.screenshot({ path: 'test-results/320-28-region-names.png', fullPage: true });
    await page.goto(BASE + '#/journal');
    assert((await page.getByTestId('journal-char').textContent()).includes('莫卡 Moka｜逐光探險家'), '日誌角色');
    assert((await page.locator('.topbar').textContent()).includes('自訂暱稱'), '保留自訂暱稱');
    assert((await page.locator('h1').textContent()).includes('冒險日誌'), '冒險日誌');
    await page.goto(BASE + '#/inventory');
    const inv = await page.locator('main').textContent();
    assert(inv.includes('冒險背包') && inv.includes('喵幣') && inv.includes('榮譽徽章') && !inv.includes('金幣'), '背包用語');
    await page.goto(BASE + '#/world');
    assert((await page.locator('main').textContent()).includes('教師資訊'), '教師模式顯示教材資訊');
    await page.context().close();
  });

  // 18. MVP-02 舊存檔遷移（瀏覽器實測）
  await t('MVP-02 存檔遷移：喵幣、經驗、背包、暱稱、進度保留', async () => {
    const page = await newPage();
    await page.goto(ROOT);
    await page.evaluate(() => {
      const now = new Date().toISOString();
      localStorage.clear();
      localStorage.setItem('econoria.save', JSON.stringify({ version: 2, createdAt: now, updatedAt: now, profile: { nickname: 'MVP2喵', characterId: 'gray-tabby' }, tutorialDone: true,
        settings: { reducedMotion: null, animations: true }, attempts: [], questionStats: {}, repairs: {},
        nodes: { 'CH04-01': { status: 'cleared', bestScore: 3, bestTotal: 3, finished: 1 } },
        ledger: { events: { 'starter-kit:S01': { at: now, xp: 0, coins: 0, items: { 'cat-kibble': 3 } } }, xp: 150, coins: 42 }, inventory: { 'cat-kibble': 2 }, itemLog: [],
        encounters: { old: { id: 'old', kind: 'normal', nodeId: 'CH04-04', chapter: 'CH04', poolKind: 'demo', questionIds: ['CH04-D010', 'CH04-D011', 'CH04-D012'], answers: {}, shortage: 0, startedAt: now, status: 'active', hp: 50, maxHp: 100, kibbleUsed: 0, revives: 0 } },
        activeEncounterId: 'old', seq: 3 }));
    });
    await page.goto(BASE + '#/journal');
    await page.getByText('已將舊版存檔').waitFor();
    const txt = await page.locator('main').textContent();
    assert(txt.includes('MVP2喵') && txt.includes('洛恩') && txt.includes('喵幣 42'), '保留暱稱與喵幣');
    const v = await page.evaluate(() => JSON.parse(localStorage.getItem('econoria.save')));
    assert(v.version === 5 && v.ledger.xp === 150 && v.inventory['cat-kibble'] === 2 && v.nodes['CH04-01'].status === 'cleared', '存檔內容');
    await page.goto(BASE + '#/battle/old');
    await page.getByTestId('hearts').waitFor();
    assert(Number(await page.getByTestId('hearts').getAttribute('data-hearts')) === 2, '進行中戰鬥 HP 50/100 → 愛心 2/3');
    await page.context().close();
  });

  // ===== MVP-04 =====
  const REVIEW = ROOT + '?review=1';
  async function onboardAt(page, url, nick = '季測喵') {
    await page.goto(url);
    await page.evaluate(() => localStorage.clear());
    await page.goto(url);
    await page.getByTestId('start').click();
    await page.getByTestId('char-black-white').click();
    await page.getByTestId('nickname').fill(nick);
    await page.getByTestId('confirm-char').click();
    await passTutorial(page);
  }
  async function playAt(page, base, target, pattern) {
    await page.goto(base + '#/explore/' + target);
    await page.getByTestId('skip-explore').click();
    await page.waitForURL(/#\/battle\//);
    for (const right of pattern) { await answer(page, right); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
  }

  await t('MVP-04 劇情：區域開場只在第一次播放、可跳過、可重看；探索劇情與重複台詞', async () => {
    const page = await newPage();
    await onboardAt(page, REVIEW);
    await page.goto(REVIEW + '#/region/CH05');
    await page.getByTestId('region-intro').waitFor();
    const t1 = await page.getByTestId('region-intro').textContent();
    assert(t1.length > 5, '區域開場台詞');
    await page.screenshot({ path: 'test-results/390-40-region-intro.png', fullPage: true });
    await page.getByTestId('story-skip').click();
    assert(!(await page.getByTestId('region-intro').count()), '跳過後消失');
    await page.reload(); await page.locator('h1').waitFor();
    assert(!(await page.getByTestId('region-intro').count()), '第二次進入不再自動播放');
    assert(await page.locator('.story-replay').count(), '可重看');
    await page.goto(REVIEW + '#/explore/CH05-01');
    await page.getByTestId('explore-story').waitFor();
    const ex = await page.getByTestId('explore-story').textContent();
    await page.screenshot({ path: 'test-results/390-41-explore-story.png', fullPage: true });
    for (let i = 0; i < 6 && /#\/explore/.test(page.url()); i++) await page.getByTestId('story-next').click();
    await page.waitForURL(/#\/battle\//);
    for (let i = 0; i < 3; i++) { await answer(page, true); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
    await page.getByTestId('result-story').waitFor();
    assert((await page.getByTestId('result-story').textContent()).includes('完整修復'), '完整修復台詞');
    await page.goto(REVIEW + '#/explore/CH05-01');
    await page.getByTestId('explore-story').waitFor();
    const ex2 = await page.getByTestId('explore-story').textContent();
    assert(ex2 !== ex && ex2.includes('歡迎回來'), '重複進入顯示短台詞');
    await page.context().close();
  });

  await t('MVP-04 審閱模式：五區 18 個知識試煉全部可進入；五位守護者；全季通關＋最終試煉通過＋尾聲', async () => {
    const page = await newPage({ width: 1280, height: 800 });
    await onboardAt(page, REVIEW, '全季喵');
    const chapters = ['CH03', 'CH04', 'CH05', 'CH06', 'CH07'];
    let nodeCount = 0;
    for (const c of chapters) {
      await page.goto(REVIEW + '#/region/' + c);
      await page.locator('h1').waitFor();
      nodeCount += await page.locator('a[data-testid^="node-"]').count();
      assert(await page.getByTestId('guardian').count(), '守護者入口 ' + c);
    }
    assert(nodeCount === 18, '18 個可進入節點，實得 ' + nodeCount);
    const nodes = await page.evaluate(() => window.__econoria.season.nodes.map((n) => n.id));
    for (const n of nodes) await playAt(page, REVIEW, n, [true, true, true]);
    const cleared = await page.evaluate(() => Object.values(window.__econoria.save.nodes).filter((n) => n.status === 'cleared').length);
    assert(cleared === 18, '18 節點完整修復，實得 ' + cleared);
    for (const c of chapters) {
      await playAt(page, REVIEW, c + '-GUARDIAN', [true, true, true, true, true]);
      await page.getByTestId('result-story').waitFor();
      assert((await page.getByTestId('shard-new').textContent()).includes({ CH03: '價值之碎片', CH04: '生產之碎片', CH05: '成本之碎片', CH06: '市場之碎片', CH07: '均衡之碎片' }[c]), '取得區域碎片 ' + c);
      if (c === 'CH03') await page.screenshot({ path: 'test-results/1280-42-guardian-success.png', fullPage: true });
    }
    await page.goto(REVIEW + '#/final');
    await page.getByTestId('final-start').waitFor();
    assert(!(await page.getByTestId('final-early').count()), '五區都解除後不顯示提前挑戰提示');
    await page.screenshot({ path: 'test-results/1280-43-final-page.png', fullPage: true });
    await page.getByTestId('final-start').click();
    await page.waitForURL(/#\/explore\/final/);
    await page.getByTestId('explore-story').waitFor();
    assert((await page.getByTestId('explore-story').textContent()).includes('迷霧'), '最終試煉開場劇情');
    await page.getByTestId('skip-explore').click();
    await page.waitForURL(/#\/battle\//);
    await page.screenshot({ path: 'test-results/1280-44-final-battle.png' });
    const src = await page.locator('.actor.enemy img').getAttribute('src');
    assert(src.includes('enemies/novis/'), '使用諾維斯素材：' + src);
    const per = await page.evaluate(() => { const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId]; const m = {}; for (const id of e.questionIds) m[e.regionOf[id]] = (m[e.regionOf[id]] ?? 0) + 1; return { n: e.questionIds.length, m }; });
    assert(per.n === 10 && Object.values(per.m).every((x) => x === 2), '10 題、每區 2 題');
    for (let i = 0; i < 10; i++) { await answer(page, i >= 2); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
    await page.getByTestId('final-outcome').waitFor();
    assert((await page.getByTestId('final-outcome').textContent()).includes('通過'), '8/10 通過');
    await page.getByTestId('season-clear').first().waitFor();
    assert((await page.locator('.result-hero img').nth(1).getAttribute('src')).includes('novis/restored'), '通過顯示 restored');
    await page.getByTestId('epilogue').waitFor();
    await page.screenshot({ path: 'test-results/1280-45-final-pass-epilogue.png', fullPage: true });
    for (let i = 0; i < 6 && await page.getByTestId('epilogue').count(); i++) await page.getByTestId('story-next').click();
    await page.getByTestId('epilogue-list').waitFor();
    assert(await page.evaluate(() => !!window.__econoria.save.storySeen.epilogue), '尾聲已記錄');
    await noOverflow(page, '最終結果 1280');
    // 重複挑戰守護者不再取得碎片；背包顯示 5/5、通關成就；知識試煉完整修復 18/18
    await playAt(page, REVIEW, 'CH03-GUARDIAN', [true, true, true, true, true]);
    await page.getByTestId('shard-owned').waitFor();
    assert(!(await page.getByTestId('season-clear').count()), '通關成就不重複');
    await page.goto(REVIEW + '#/inventory');
    assert((await page.getByTestId('inv-memory-shard').textContent()).includes('5 / 5'), '碎片 5/5');
    assert((await page.getByTestId('inv-achievement-badge').textContent()).includes('1'), '通關成就');
    assert((await page.getByTestId('trials-complete').textContent()).includes('18 / 18'), '知識試煉完整修復 18/18');
    await page.screenshot({ path: 'test-results/1280-46-inventory-shards.png', fullPage: true });
    await page.context().close();
  });

  await t('MVP-04 最終試煉：提前挑戰（確認）、未通過列出弱區、不顯示 restored、無尾聲', async () => {
    const page = await newPage();
    await onboardAt(page, REVIEW, '提前喵');
    await page.goto(REVIEW + '#/island/microria');
    await page.getByTestId('final-entry').click();
    await page.getByTestId('final-early').waitFor();
    await page.getByTestId('final-start').click();
    await page.getByTestId('confirm-ok').click();
    await page.waitForURL(/#\/explore\/final/);
    await page.getByTestId('skip-explore').click();
    await page.waitForURL(/#\/battle\//);
    for (let i = 0; i < 10; i++) {
      await answer(page, i % 3 !== 0);
      if (i === 2) await page.screenshot({ path: 'test-results/390-46-final-battle-mobile.png', fullPage: true });
      await page.getByTestId('next').click();
    }
    await page.waitForURL(/#\/result\//);
    assert((await page.getByTestId('final-outcome').textContent()).includes('迷霧'), '未通過訊息');
    await page.getByTestId('weak-regions').waitFor();
    assert(!(await page.locator('img[src*="novis/restored"]').count()) && !(await page.locator('img[src*="novis/defeated"]').count()), '未通過不顯示 restored/defeated');
    assert(!(await page.getByTestId('epilogue').count()), '無尾聲');
    await noOverflow(page, '最終結果 390');
    await page.screenshot({ path: 'test-results/390-47-final-fail.png', fullPage: true });
    await page.context().close();
  });

  await t('MVP-04 商店：從背包進入、購買 1 個與補給包、餘額不足停用、連點只成交一次、重新整理後保留', async () => {
    const page = await newPage({ width: 320, height: 640 });
    await onboard(page, 'calico', '購物喵');
    await page.evaluate(() => { const a = window.__econoria; a.save.ledger.coins = 27; a.persist(); });
    await page.goto(BASE + '#/inventory');
    await page.getByTestId('open-shop').click();
    await page.waitForURL(/#\/shop/);
    await noOverflow(page, '商店 320');
    await page.screenshot({ path: 'test-results/320-48-shop.png', fullPage: true });
    const k0 = await page.evaluate(() => window.__econoria.engine.count('cat-kibble'));
    await page.getByTestId('buy-kibble-pack-5').click();
    await page.getByTestId('confirm-ok').dblclick().catch(() => {});
    await page.getByTestId('shop-balance').filter({ hasText: '7' }).waitFor();
    let st = await page.evaluate(() => ({ c: window.__econoria.save.ledger.coins, k: window.__econoria.engine.count('cat-kibble'), n: window.__econoria.engine.purchases().length }));
    assert(st.c === 7 && st.k === k0 + 5 && st.n === 1, '補給包：' + JSON.stringify(st));
    await page.getByTestId('buy-kibble-1').click();
    await page.getByTestId('confirm-ok').click();
    await page.getByTestId('shop-balance').filter({ hasText: '2' }).waitFor();
    assert(await page.getByTestId('buy-kibble-1').isDisabled(), '餘額 2 → 單顆停用');
    assert(await page.getByTestId('buy-kibble-pack-5').isDisabled(), '補給包停用');
    assert((await page.locator('#why-kibble-1').textContent()).includes('還差'), '顯示原因');
    await page.reload(); await page.getByTestId('purchase-log').waitFor();
    st = await page.evaluate(() => ({ c: window.__econoria.save.ledger.coins, k: window.__econoria.engine.count('cat-kibble'), n: window.__econoria.engine.purchases().length }));
    assert(st.c === 2 && st.k === k0 + 6 && st.n === 2, '重新整理後保留：' + JSON.stringify(st));
    await page.screenshot({ path: 'test-results/320-49-shop-after.png', fullPage: true });
    await page.goto(BASE + '#/inventory');
    assert((await page.locator('main').textContent()).includes('購買'), '背包紀錄顯示購買');
    await page.context().close();
  });

  await t('MVP-04 審閱模式：圖形題與數值題可作答；表格題手機不溢出', async () => {
    const page = await newPage({ width: 320, height: 640 });
    await onboardAt(page, REVIEW, '圖形喵');
    const target = await page.evaluate(() => {
      const a = window.__econoria; const qs = [...a.bank.byId.values()];
      const g = qs.find((q) => q.media?.length && q.answer.kind === 'numeric') ?? qs.find((q) => q.media?.length);
      return a.bank.nodeOf(g);
    });
    // 找到含圖形題的節點後強制本場題目含該題
    await page.goto(REVIEW + '#/explore/' + target);
    await page.getByTestId('skip-explore').click();
    await page.waitForURL(/#\/battle\//);
    await page.evaluate(() => {
      const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId];
      const qs = [...a.bank.byId.values()].filter((q) => a.bank.nodeOf(q) === e.nodeId);
      const g = qs.find((q) => q.media?.length && q.answer.kind === 'numeric') ?? qs.find((q) => q.media?.length);
      const tb = qs.find((q) => q.table || /<table/.test(q.stem));
      e.questionIds = [g.id, ...(tb && tb.id !== g.id ? [tb.id] : []), ...e.questionIds.filter((id) => id !== g.id && id !== tb?.id)].slice(0, 3);
      a.persist(); window.dispatchEvent(new Event('econoria:render'));
    });
    await page.locator('.graph-img').first().waitFor();
    await noOverflow(page, '圖形題 320');
    await page.screenshot({ path: 'test-results/320-50-graph-question.png', fullPage: true });
    for (let i = 0; i < 3; i++) { await answer(page, true); await noOverflow(page, '作答 ' + i); await page.getByTestId('next').click(); }
    await page.waitForURL(/#\/result\//);
    assert((await page.getByTestId('score').textContent()).startsWith('3'), '三題答對');
    await page.context().close();
  });

  await t('MVP-04 劇情事件：連錯兩題顯示導師的提點（只帶入剛作答題的提示），愛心歸零顯示導師的守護', async () => {
    const page = await newPage();
    await onboardAt(page, REVIEW, '引導喵');
    await playAt(page, REVIEW, 'CH04-GUARDIAN', []).catch(() => {});
    await page.goto(REVIEW + '#/explore/CH04-GUARDIAN');
    await page.getByTestId('skip-explore').click().catch(() => {});
    await page.waitForURL(/#\/battle\//);
    await answer(page, false); await page.getByTestId('next').click();
    const info = await answer(page, false);
    await page.getByTestId('guidance').waitFor();
    const g = await page.getByTestId('guidance').textContent();
    const hint = await page.evaluate((id) => window.__econoria.bank.byId.get(id).hint ?? '', info.qid);
    assert(g.includes('導師的提點') && (hint ? g.includes(hint.slice(0, 8)) : g.includes('條件')), '引導帶入本題提示');
    await page.getByTestId('next').click();
    await answer(page, false);
    await page.getByTestId('rescue').waitFor();
    assert((await page.getByTestId('rescue').textContent()).includes('導師的守護'), '救援');
    await page.screenshot({ path: 'test-results/390-51-rescue-story.png', fullPage: true });
    await page.context().close();
  });


  // ===== MVP-04.1 私人教師題庫審核中心（file:// 直接開啟） =====
  await t('MVP-04.1 審核中心：顯示題目與 SVG、解析對照、狀態、修改後核准失效、保護題需逐題確認、自動保存續看、匯出 CSV／patch', async () => {
    const { existsSync } = await import('node:fs');
    const { pathToFileURL } = await import('node:url');
    const file = 'private/review-center/index.html';
    assert(existsSync(file), '請先 build-review-center');
    const url = pathToFileURL(process.cwd() + '/' + file).href;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => consoleErrors.push('[審核中心] ' + e));
    page.on('dialog', (d) => d.accept());
    await page.goto(url);
    await page.locator('#list button').first().waitFor();
    const n = await page.evaluate(() => window.__review.D.items.length);
    assert(n >= 200, '題數 ' + n);
    assert(await page.evaluate(() => Object.values(window.__review.state.decisions).every((d) => d.status !== 'approved')), '不得預設核准');
    // 圖形題：實際顯示 SVG（naturalWidth > 0）
    await page.locator('#f-graph').check();
    await page.locator('#list button').first().click();
    await page.locator('.figs img').first().waitFor();
    await page.waitForFunction(() => { const i = document.querySelector('.figs img'); return i && i.complete && i.naturalWidth > 0; });
    assert((await page.locator('.cmp h3').first().textContent()).includes('原始解析'), '原始解析欄');
    await page.screenshot({ path: 'test-results/1280-60-review-center-graph.png', fullPage: true });
    await page.locator('#f-graph').uncheck();
    // 搜尋 c6_069 變式
    await page.locator('#f-q').fill('CH06-REV-c6_069');
    await page.locator('#list button').first().click();
    assert((await page.locator('.stem').textContent()).includes('最多可銷售多少單位'), 'c6_069 變式題幹');
    await page.locator('#f-q').fill('');
    // 核准：需審核人與類別
    const approve = page.locator('[data-status="approved"]');
    assert(await approve.isDisabled(), '未填審核人與類別不可核准');
    await page.locator('#reviewer').fill('測試教師');
    await page.locator('.approve-box select').selectOption('practice');
    await page.locator('[data-status="approved"]').click();
    const id1 = await page.evaluate(() => window.__review.state.lastId);
    assert(await page.evaluate((id) => window.__review.state.decisions[id].status === 'approved', id1), '已核准');
    // 修改解析 → 核准失效
    await page.locator('textarea[aria-label="explanation"]').fill('教師修改後的解析。');
    assert(await page.evaluate((id) => window.__review.state.decisions[id].status === 'pending', id1), '修改後退回待審核');
    assert(await page.locator('[data-status="approved"]').isDisabled(), '修改過的題目不能直接核准');
    // 保護題：需逐題勾選
    const prot = await page.evaluate(() => window.__review.D.items.find((i) => i.protection.usedInExam || i.protection.inUpcomingSelection)?.id);
    if (prot) {
      await page.locator('#f-q').fill(prot); await page.locator('#list button').first().click();
      await page.locator('.approve-box select').selectOption('practice');
      assert(await page.locator('[data-status="approved"]').isDisabled(), '保護題未勾選不可核准');
      await page.locator('.approve-box input[type=checkbox]').first().check();
      if (await page.locator('.approve-box input[type=checkbox]').count() > 1) await page.locator('.approve-box input[type=checkbox]').nth(1).check();
      await page.locator('[data-status="approved"]').click();
      await page.locator('#f-q').fill('');
    }
    // 乾淨核准一題（未修改、非保護題）
    const id2 = await page.evaluate((a) => window.__review.D.items.find((i) => i.id !== a && !i.protection.usedInExam && !i.protection.inUpcomingSelection && i.isGameOnly)?.id, id1);
    await page.locator('#f-q').fill(id2); await page.locator('#list button').first().click();
    await page.locator('.approve-box select').selectOption('school-exam-finished');
    await page.locator('[data-status="approved"]').click();
    await page.locator('#f-q').fill('');
    // 另一題：待修改、暫緩、題幹修正提案（主題庫題 → 衍生變式）
    const bankId = await page.evaluate((a) => window.__review.D.items.find((i) => i.id !== a && !i.isGameOnly && i.game.options && !i.protection.usedInExam && !i.protection.inUpcomingSelection)?.id, id1);
    await page.locator('#f-q').fill(bankId); await page.locator('#list button').first().click();
    await page.locator('details summary', { hasText: '題幹／選項修正提案' }).click();
    await page.locator('textarea[aria-label="stem"]').fill('教師改寫的題幹？');
    await page.locator('[data-status="revise"]').click();
    await page.locator('#f-q').fill('');
    // 自動保存：重新整理後回到上次題目、狀態保留
    await page.waitForTimeout(400);
    await page.reload(); await page.locator('#list button').first().waitFor();
    assert((await page.locator('#detail h1').textContent()) === bankId, '回到上次題目');
    assert(await page.evaluate((id) => window.__review.state.decisions[id].status === 'revise', bankId), '狀態保留');
    // 匯出預覽與驗證
    const x = await page.evaluate(() => { const r = window.__review.buildExport(); return { errors: r.errors, approved: r.approved, patch: r.patch, csv: r.csv }; });
    assert(!x.errors.length, '驗證錯誤：' + x.errors.join('；'));
    assert(x.csv.includes('contentHash') && x.csv.split('\r\n').length >= 3, 'CSV 含核准列');
    assert(x.patch.items[id1]?.explanationOverride || x.patch.items[id1]?.explanation || x.patch.gameQuestions?.edit?.[id1]?.explanation, 'patch 含解析修改');
    assert(x.patch.gameQuestions?.add?.some((a) => a.derivedFrom === bankId), '題幹修改產生衍生變式提案');
    await page.locator('#btn-export').click();
    await page.locator('#dlg[open]').waitFor();
    await page.screenshot({ path: 'test-results/1280-61-review-center-export.png' });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#dlg button', { hasText: '下載修正 patch' }).click()]);
    const pth = await dl.path(); const patch = JSON.parse((await import('node:fs')).readFileSync(pth, 'utf8'));
    assert(patch.author === 'teacher' && patch.patchVersion === 1, 'patch 格式');
    (await import('node:fs')).writeFileSync('test-results/review-center-export.patch.json', JSON.stringify(patch, null, 1));
    (await import('node:fs')).writeFileSync('test-results/review-center-export.csv', x.csv);
    // 進度匯出
    await page.locator('#dlg button', { hasText: '關閉' }).click();
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-export-progress').click()]);
    const prog = JSON.parse((await import('node:fs')).readFileSync(await dl2.path(), 'utf8'));
    assert(prog.kind === 'review-progress' && prog.decisions[bankId].status === 'revise', '進度檔');
    // 清除瀏覽器資料後匯入
    await page.evaluate(() => localStorage.clear()); await page.reload(); await page.locator('#list button').first().waitFor();
    await page.locator('#import-progress').setInputFiles(await dl2.path());
    await page.waitForFunction((id) => window.__review.state.decisions[id]?.status === 'revise', bankId);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/390-62-review-center-mobile.png', fullPage: false });
    await ctx.close();
  });

  // ===== MVP-04.2 教師試玩 Batch 01 =====
  for (const w of [320, 390, 430, 1280]) {
    await t(`MVP-04.2 BUG-01／04（${w}px）：是非題正式圖示、作答後無多餘勾叉、高度與位置不變、保留結算文字與報讀`, async () => {
      const page = await newPage({ width: w, height: w < 600 ? 844 : 900 });
      await onboard(page, 'calico', '選項喵');
      for (const [qid, node] of [['CH04-D003', 'CH04-01'], ['CH04-D001', 'CH04-01']]) {
        await page.goto(BASE + '#/explore/' + node);
        await page.getByTestId('skip-explore').click();
        await page.waitForURL(/#\/battle\//);
        await page.evaluate((id) => { const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId]; e.questionIds = [id, ...e.questionIds.filter((x) => x !== id)].slice(0, 3); a.persist(); window.dispatchEvent(new Event('econoria:render')); }, qid);
        await page.locator('.option').first().waitFor();
        const isTF = qid === 'CH04-D003';
        if (isTF) {
          const icons = await page.$$eval('.opt-key.tf img', (els) => els.map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })));
          assert(icons.length === 2 && icons[0].src.includes('icon-complete') && icons[1].src.includes('icon-close'), '正式正誤圖示：' + JSON.stringify(icons));
          await page.waitForFunction(() => [...document.querySelectorAll('.opt-key.tf img')].every((i) => i.complete && i.naturalWidth > 0));
          const texts = await page.locator('.opt-text').allTextContents();
          assert(texts.includes('正確') && texts.includes('錯誤'), '保留正確／錯誤文字');
        }
        const geo = () => page.$$eval('.option', (els) => els.map((b) => { const r = b.getBoundingClientRect(), k = b.querySelector('.opt-key').getBoundingClientRect(), t = b.querySelector('.opt-text').getBoundingClientRect(); return [Math.round(r.height), Math.round(k.top - r.top), Math.round(t.top - r.top), Math.round((k.top + k.height / 2) - (r.top + r.height / 2))]; }));
        // 等選項完成版面配置（較慢的電腦上，進場動畫期間高度可能暫時為 0）
        await page.waitForFunction(() => { const els = [...document.querySelectorAll('.option')]; return els.length > 0 && els.every((b) => b.getBoundingClientRect().height > 20); });
        await page.waitForTimeout(150);
        const pre = await geo();
        for (const g of pre) assert(Math.abs(g[3]) <= 2, '字母／圖示垂直置中');
        const info = await page.evaluate(() => { const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId]; const q = a.bank.byId.get(e.questionIds[0]); return { ans: q.answer.optionId, opts: q.options.map((o) => o.id) }; });
        const wrongId = info.opts.find((o) => o !== info.ans);
        await tapConfirm(page, `[data-option="${wrongId}"]`);
        await page.getByTestId('feedback').waitFor();
        const post = await geo();
        assert(JSON.stringify(pre) === JSON.stringify(post), `作答前後版面改變：${JSON.stringify(pre)} → ${JSON.stringify(post)}`);
        const marks = await page.$$eval('.opt-key', (els) => els.map((k) => getComputedStyle(k, '::after').content).filter((c) => c && c !== 'none' && c !== 'normal'));
        assert(!marks.length, '不得有附加勾叉：' + marks.join(''));
        const keyText = await page.$$eval('.opt-key', (els) => els.map((k) => k.textContent.trim()));
        assert(keyText.every((x) => !/[✓✗✔✘]/.test(x)), '字母／圖示內無勾叉');
        // 色彩規則：正確綠、選錯紅、其他原樣
        const cls = await page.$$eval('.option', (els) => els.map((b) => [b.dataset.option, b.className]));
        for (const [id, c] of cls) {
          if (id === info.ans) assert(c.includes('is-correct'), '正確答案綠色');
          else if (id === wrongId) assert(c.includes('is-wrong'), '選錯紅色');
          else assert(!c.includes('is-correct') && !c.includes('is-wrong'), '未選錯誤選項維持原樣');
        }
        const sr = await page.$$eval('.opt-result', (els) => els.map((e) => e.textContent));
        assert(sr.some((x) => x.includes('正確答案')) && sr.some((x) => x.includes('你的答案，錯誤')), '螢幕報讀文字（不只靠顏色）');
        const fb = await page.getByTestId('feedback').textContent();
        assert(fb.includes('答錯') && fb.includes('你的答案') && fb.includes('正確答案'), '保留結算文字');
        await noOverflow(page, `選項 ${w}`);
        await page.locator('.qcard').screenshot({ path: `test-results/${w}-70-${isTF ? 'tf' : 'sc'}-after-answer.png` });
        await page.evaluate(() => { const a = window.__econoria; a.engine.abandon(a.save.activeEncounterId); });
      }
      await page.context().close();
    });
  }

  await t('MVP-04.2 BUG-03：連錯兩題時導師的提點以「先看看解析。」開頭', async () => {
    const page = await newPage();
    await onboard(page, 'calico', '提點喵');
    await page.goto(BASE + '#/explore/CH04-GUARDIAN');
    await page.getByTestId('skip-explore').click();
    await page.waitForURL(/#\/battle\//);
    await answer(page, false); await page.getByTestId('next').click();
    const info = await answer(page, false);
    await page.getByTestId('guidance').waitFor();
    const g = await page.getByTestId('guidance').textContent();
    const hint = await page.evaluate((id) => window.__econoria.bank.byId.get(id).hint ?? '', info.qid);
    assert(!g.includes('剛才'), '不再出現「剛才」');
    assert(hint ? g.includes('先看看解析。') : true, '開頭為「先看看解析。」：' + g);
    await page.screenshot({ path: 'test-results/390-71-guidance-text.png', fullPage: true });
    await page.context().close();
  });

  await t('MVP-04.2 審核中心：題目更新後保留既有進度，只有內容改變的題目退回待審核', async () => {
    const { pathToFileURL } = await import('node:url');
    const url = pathToFileURL(process.cwd() + '/private/review-center/index.html').href;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(url); await page.locator('#list button').first().waitFor();
    const ids = await page.evaluate(() => { const D = window.__review.D; const v = D.items.find((i) => i.id === 'CH06-REV-c6_069'); const other = D.items.find((i) => i.id !== v.id && !i.protection.usedInExam && !i.protection.inUpcomingSelection); return { v: v.id, vh: v.contentHash, o: other.id, oh: other.contentHash, rev: v.revision, expl: v.game.explanation }; });
    assert(ids.rev >= 2 && ids.expl.includes('ΔTR÷ΔQ'), '審核中心顯示更新後的解析與版本');
    // 模擬 MVP-04.1 時期的審核進度：c6_069 以舊指紋核准、另一題以目前指紋核准
    await page.evaluate((x) => { const k = Object.keys(localStorage).find((k) => k.startsWith('econoria-review-center')) || 'econoria-review-center:v1:S01';
      const st = { reviewer: '教師', lastId: x.o, decisions: { [x.v]: { status: 'approved', notes: '舊核准', edits: {}, baseHash: 'old0000000000000', publishCategory: 'practice', approvedAt: '2026-11-28', updatedAt: '2026-11-28T00:00:00Z' }, [x.o]: { status: 'approved', notes: '', edits: {}, baseHash: x.oh, publishCategory: 'practice', approvedAt: '2026-11-28', updatedAt: '2026-11-28T00:00:00Z' } } };
      // 直接改寫工具的狀態物件（重新整理時工具會自動保存同一物件）
      const S = window.__review.state; S.reviewer = st.reviewer; S.lastId = st.lastId; S.decisions = st.decisions; localStorage.setItem(k, JSON.stringify(S)); }, ids);
    await page.reload(); await page.locator('#list button').first().waitFor();
    const st = await page.evaluate((x) => ({ v: window.__review.state.decisions[x.v], o: window.__review.state.decisions[x.o] }), ids);
    assert(st.o.status === 'approved', '內容未變的題目保留核准');
    assert(st.v.status === 'pending' && st.v.stale && st.v.notes === '舊核准', '內容已變的題目退回待審核，備註保留');
    await ctx.close();
  });

} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok);
writeFileSync('test-results/e2e-results.json', JSON.stringify({ at: new Date().toISOString(), results, consoleErrors }, null, 1));
const skipped = results.filter((r) => r.skipped).length;
console.log(`\nE2E：${results.length - failed.length - skipped}/${results.length - skipped} 通過` + (skipped ? `（另 ${skipped} 項需私人題庫，略過）` : '') + (consoleErrors.length ? `；頁面錯誤 ${consoleErrors.length}：${consoleErrors.slice(0, 3).join(' | ')}` : '；無頁面錯誤'));
process.exit(failed.length ? 1 : 0);
