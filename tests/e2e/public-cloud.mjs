#!/usr/bin/env node
/** 公開（學生）版：?cloud=mock／?cloud=emulator 不得啟用；教師管理中心只靠 Google 登入＋teacherRoles＋安全規則。  DIST=dist-public node tests/e2e/public-cloud.mjs */
import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url); let pw; for (const p of ['playwright', '/home/claude/.npm-global/lib/node_modules/playwright']) { try { pw = require(p); break; } catch {} }
const DIST = process.env.DIST ?? 'dist-public', PORT = 4185, ROOT = `http://localhost:${PORT}/econoria/`;
const sv = spawn(process.execPath, ['scripts/serve-dist.mjs', DIST, '--port', String(PORT)], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 600));
const b = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = [];
try {
  for (const q of ['?cloud=mock', '?cloud=emulator', '?cloud=mock&teacher=1']) {
    const p = await (await b.newContext()).newPage(); await p.goto(ROOT + q); await p.waitForFunction(() => window.__econoria);
    const mode = await p.evaluate(() => window.__econoria.cloudMode);
    const used = await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('econoria.mock-cloud')));
    results.push({ name: `公開版 ${q} → 雲端模式 off`, ok: mode === 'off' && !used, detail: mode });
  }
  // MVP-05.0.1：公開版提供教師管理中心（固定網址），但模擬雲端參數無效、雲端未啟用時只顯示說明
  for (const q of ['', '?cloud=mock', '?cloud=emulator']) {
    const p = await (await b.newContext()).newPage(); const r = await p.goto(ROOT + 'teacher.html' + q);
    await p.getByTestId('cloud-off').waitFor({ timeout: 8000 }).catch(() => {});
    const off = await p.getByTestId('cloud-off').count(), login = await p.getByTestId('t-login').count();
    const robots = await p.locator('meta[name=robots]').getAttribute('content');
    const used = await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('econoria.mock-cloud')));
    results.push({ name: `公開版 teacher.html${q} → 不啟用模擬雲端（顯示雲端未啟用）`, ok: r.status() === 200 && off === 1 && login === 0 && !used && /noindex/.test(robots ?? ''), detail: { status: r.status(), off, login, robots } });
  }
  // 公開版教師管理中心程式不含題庫內容
  const fs = await import('node:fs'); const files = fs.readdirSync(DIST + '/app').filter((f) => /^teacher/.test(f));
  const leak = files.some((f) => /"stem"\s*:|ch0\d\.review|game-only-questions/.test(fs.readFileSync(DIST + '/app/' + f, 'utf8')));
  results.push({ name: '公開版教師管理中心不含題庫內容', ok: files.length > 0 && !leak, detail: files });
} finally { await b.close(); sv.kill(); }
for (const r of results) console.log(r.ok ? '✓' : '✗', r.name, r.ok ? '' : r.detail);
writeFileSync('test-results/e2e-public-cloud-results.json', JSON.stringify(results, null, 1));
console.log(`公開版雲端隔離：${results.filter((r) => r.ok).length}/${results.length} 通過`); process.exit(results.every((r) => r.ok) ? 0 : 1);
