#!/usr/bin/env node
/**
 * BUG-01／BUG-04 修正前後對照：對兩個建置（舊版、新版）在 320／390／430／1280 px 擷取
 * 是非題與單選題「作答前／作答後」畫面，並量測選項高度與字母／圖示位置是否改變。
 *   node tests/e2e/capture-option-bugs.mjs <舊版 dist> <新版 dist> <輸出資料夾>
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw; for (const p of ['playwright', '/home/claude/.npm-global/lib/node_modules/playwright']) { try { pw = require(p); break; } catch {} }
const [OLD, NEW, OUT] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const report = [];
for (const [label, dir, port] of [['before', OLD, 4191], ['after', NEW, 4192]]) {
  const srv = spawn(process.execPath, ['scripts/serve-dist.mjs', dir, '--port', String(port)], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
  const BASE = `http://localhost:${port}/econoria/?teacher=1`;
  for (const w of [320, 390, 430, 1280]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 844 : 900 } });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.evaluate(() => { localStorage.clear(); const now = new Date().toISOString(); localStorage.setItem('econoria.save', JSON.stringify({ version: 3, createdAt: now, updatedAt: now, profile: { nickname: '對照', characterId: 'calico' }, tutorialDone: true, settings: { reducedMotion: true, animations: false }, attempts: [], questionStats: {}, repairs: {}, nodes: {}, ledger: { events: {}, xp: 0, coins: 0 }, inventory: {}, itemLog: [], encounters: {}, activeEncounterId: null, seq: 0 })); });
    for (const [kind, qid, node] of [['tf', 'CH04-D003', 'CH04-01'], ['sc', 'CH04-D001', 'CH04-01']]) {
      await page.goto(BASE + '#/explore/' + node);
      await page.getByTestId('skip-explore').click();
      await page.waitForURL(/#\/battle\//);
      await page.evaluate((id) => { const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId]; e.questionIds = [id, ...e.questionIds.filter((x) => x !== id)].slice(0, 3); a.persist(); window.dispatchEvent(new Event('econoria:render')); }, qid);
      await page.locator('.option').first().waitFor();
      await page.waitForTimeout(250);
      const measure = () => page.$$eval('.option', (els) => els.map((b) => { const r = b.getBoundingClientRect(); const k = b.querySelector('.opt-key').getBoundingClientRect(); const t = b.querySelector('.opt-text').getBoundingClientRect(); return { h: Math.round(r.height), keyTop: Math.round(k.top - r.top), keyH: Math.round(k.height), textTop: Math.round(t.top - r.top), key: b.querySelector('.opt-key').textContent.trim(), img: !!b.querySelector('.opt-key img') }; }));
      const pre = await measure();
      const card = page.locator('.qcard');
      await card.screenshot({ path: `${OUT}/${label}-${kind}-${w}-1-before-answer.png` });
      // 選錯：同時看到紅色（你的答案）與綠色（正確答案）
      const info = await page.evaluate(() => { const a = window.__econoria; const e = a.save.encounters[a.save.activeEncounterId]; const q = a.bank.byId.get(e.questionIds[0]); return { ans: q.answer.optionId, opts: q.options.map((o) => o.id) }; });
      const wrongSel = `[data-option="${info.opts.find((o) => o !== info.ans)}"]`;
      await page.locator(wrongSel).click(); await page.waitForTimeout(350); await page.locator(wrongSel).click();
      await page.getByTestId('feedback').waitFor();
      const post = await measure();
      await page.locator('.options').screenshot({ path: `${OUT}/${label}-${kind}-${w}-2-after-answer.png` });
      const marks = await page.$$eval('.opt-key', (els) => els.map((k) => getComputedStyle(k, '::after').content).filter((c) => c && c !== 'none' && c !== 'normal'));
      report.push({ build: label, width: w, type: kind === 'tf' ? '是非題' : '單選題', before: pre, after: post, heightChanged: pre.some((p, i) => p.h !== post[i].h || p.keyTop !== post[i].keyTop || p.textTop !== post[i].textTop), extraMarks: marks });
      await page.evaluate(() => { const a = window.__econoria; a.engine.abandon(a.save.activeEncounterId); });
    }
    await ctx.close();
  }
  srv.kill();
}
await browser.close();
writeFileSync(`${OUT}/option-bugs-measure.json`, JSON.stringify(report, null, 1));
const lines = ['| 版本 | 寬度 | 題型 | 選項前方 | 作答後附加勾叉 | 作答前後高度／位置改變 |', '|---|---|---|---|---|---|'];
for (const r of report) lines.push(`| ${r.build === 'before' ? 'MVP-04.1（修正前）' : 'MVP-04.2（修正後）'} | ${r.width} | ${r.type} | ${r.before[0].img ? '正式圖示' : '文字「' + r.before.map((b) => b.key).join('／') + '」'} | ${r.extraMarks.length ? '有（' + [...new Set(r.extraMarks)].join('') + '）' : '無'} | ${r.heightChanged ? '有' : '無'} |`);
writeFileSync(`${OUT}/option-bugs-measure.md`, '# BUG-01／BUG-04 修正前後量測\n\n' + lines.join('\n') + '\n');
console.log(lines.join('\n'));
