import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const J = (p: string) => JSON.parse(readFileSync(new URL('../../public/data/' + p, import.meta.url), 'utf8'));

test('BUG-03：導師的提點開頭為「先看看解析。」，同情境不再出現「剛才」', () => {
  const st = J('story/s01.json');
  assert.equal(st.events.guidance[0].text, '先看看解析。{hint}');
  assert.ok(!st.events.rescue[0].text.includes('剛才'));
  const battle = J('config/battle.json');
  for (const m of battle.guidance.messages) assert.ok(!m.includes('剛才'), m);
  assert.ok(!readFileSync('src/ui/screens/battle.ts', 'utf8').includes('剛才這題'));
});

test('BUG-02：CH04-D010 解析完整呈現 MP＝ΔTP÷ΔL 與分母', () => {
  const q = J('questions/ch04.json').questions.find((x: any) => x.id === 'CH04-D010');
  assert.ok(q.explanation.includes('MP＝ΔTP÷ΔL'));
  assert.ok(q.explanation.includes('(30－20)÷(3－2)＝10'));
  assert.equal(q.answer.value, 10, '答案不變');
  assert.ok(!/總產量$|所增加的總產量/.test(q.hint));
});

test('BUG-02：全季邊際量計算解析掃描 0 處（候選題、遊戲專用題、教師測試題）', () => {
  const dirs = ['public/data/questions/ch04.json', ...(existsSync('private/review/questions') ? ['private/review/questions'] : [])];
  const r = spawnSync(process.execPath, ['scripts/bank/scan-marginal-calc.mjs', ...dirs], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /者 0 處/);
  // 掃描器能抓到舊寫法
  // 用系統暫存資料夾（Windows 沒有 /tmp）
  const tmp = join(tmpdir(), `_econoria_marginal_${process.pid}.json`);
  writeFileSync(tmp, JSON.stringify({ questions: [{ id: 'X', section: 'CH04-04', explanation: 'MP₃ = TP₃ − TP₂ = 30 − 20 = 10。' }, { id: 'Y', section: 'CH05-02', explanation: 'MC＝130－100＝30。' }] }));
  const r2 = spawnSync(process.execPath, ['scripts/bank/scan-marginal-calc.mjs', tmp], { encoding: 'utf8' });
  rmSync(tmp, { force: true });
  assert.match(r2.stdout, /者 2 處/);
});

test('BUG-01／04：是非題使用正式圖示、作答後不附加勾叉', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  assert.ok(!/opt-key::after\s*\{\s*content/.test(css), '不得以 ::after 附加勾叉');
  const ts = readFileSync('src/ui/screens/battle.ts', 'utf8');
  assert.ok(ts.includes('icon-${o.id === \'t\' ? \'complete\' : \'close\'}'), '正誤圖示來自 icon-complete／icon-close');
  assert.ok(!ts.includes("'○' : '✕'"), '不再使用文字符號');
  for (const f of ['icon-complete.webp', 'icon-close.webp']) assert.ok(readdirSync('public/assets/ui/icons').includes(f), f);
});
