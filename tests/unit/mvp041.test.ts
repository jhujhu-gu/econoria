import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { QuestionBank } from '../../src/data/bank.ts';
import { GameEngine } from '../../src/engine/game.ts';
import { freshSave, migrate } from '../../src/store/save.ts';
import { contentHash } from '../../src/data/contentHash.ts';
import type { BattleConfig, Question, QuestionFile, RewardConfig, SeasonData, ShopConfig } from '../../src/types.ts';

const root = new URL('../../public/data/', import.meta.url);
const J = (p: string) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const season: SeasonData = J('seasons/season-01.json');
const rewards: RewardConfig = J('config/rewards.json');
const battle: BattleConfig = J('config/battle.json');
const shop: ShopConfig = J('config/shop.json');
const lex = J('lexicon.json');
const base = (J('questions/ch04.json') as QuestionFile).questions.find((q) => q.answer.kind === 'option')!;

function synth(perNode: number, tags: (i: number) => string[] = (i) => ['t' + (i % 2)]): QuestionFile {
  const qs: Question[] = [];
  for (const n of season.nodes) for (let i = 0; i < perNode; i++) qs.push({ ...base, id: `T-${n.id}-${i}`, chapter: n.chapter, section: n.id, status: 'published', mode: 'official', conceptTags: tags(i) });
  return { schemaVersion: 1, questions: qs };
}
function setup(file: QuestionFile, save = freshSave(), r = rewards) {
  const bank = new QuestionBank(season, { allowDemo: false, reviewMode: false });
  bank.add('t.json', file, 'public');
  return { bank, save, engine: new GameEngine({ save, season, bank, rewards: r, battle, shop }) };
}
const right = (q: Question) => ({ kind: 'option' as const, optionId: (q.answer as any).optionId });
const wrong = (q: Question) => ({ kind: 'option' as const, optionId: q.options!.find((o) => o.id !== (q.answer as any).optionId)!.id });
function clearGuardian(e: GameEngine, b: QuestionBank, ch: string) {
  const g = e.startGuardian(ch)!; for (const id of g.questionIds) e.submit(g.id, id, right(b.byId.get(id)!)); return e.finish(g.id);
}
function passFinal(e: GameEngine, b: QuestionBank) {
  const f = e.startFinal()!; for (const id of f.questionIds) e.submit(f.id, id, right(b.byId.get(id)!)); return e.finish(f.id);
}

test('記憶碎片：五區名稱；首次解除守護者取得、重複挑戰不重複', () => {
  assert.deepEqual(lex.shards, { CH03: '價值之碎片', CH04: '生產之碎片', CH05: '成本之碎片', CH06: '市場之碎片', CH07: '均衡之碎片' });
  const { engine, bank, save } = setup(synth(3));
  const a = clearGuardian(engine, bank, 'CH03');
  assert.equal(a.newShard, 'CH03'); assert.ok(engine.hasShard('CH03'));
  const b = clearGuardian(engine, bank, 'CH03');
  assert.equal(b.newShard, undefined, '重複挑戰不再取得');
  assert.equal(Object.keys(save.shards).length, 1);
  // 知識試煉完整修復不再算記憶碎片
  const n = engine.startNormal('CH04-01')!; for (const id of n.questionIds) engine.submit(n.id, id, right(bank.byId.get(id)!)); engine.finish(n.id);
  assert.equal(engine.trialsCompleted(), 1); assert.equal(engine.shardChapters().length, 1);
});

test('第一季通關成就：通過最終試煉＋集齊五枚碎片；任一順序；只取得一次', () => {
  const { engine, bank, save } = setup(synth(3));
  const f1 = passFinal(engine, bank);
  assert.equal(f1.seasonClear, undefined, '碎片未齊不得取得');
  for (const r of season.regions.slice(0, 4)) clearGuardian(engine, bank, r.chapter);
  assert.equal(engine.seasonCleared(), false);
  const last = clearGuardian(engine, bank, 'CH07');
  assert.equal(last.seasonClear, true, '最後一枚碎片時達成');
  assert.equal(engine.seasonCleared(), true); assert.equal(engine.epilogueUnlocked(), true);
  const f2 = passFinal(engine, bank);
  assert.equal(f2.seasonClear, undefined, '不重複取得');
  assert.equal(Object.keys(save.ledger.events).filter((k) => k.startsWith('season-clear:')).length, 1);
  assert.equal(save.ledger.events[`final-clear:${season.id}:official`].xp, 60);
  assert.equal(save.ledger.events[`final-clear:${season.id}:official`].coins, 30);
});

test('題池種類分開：審閱題池取得的碎片與成就不算正式題池', () => {
  const s = freshSave();
  s.shards = Object.fromEntries(season.regions.map((r) => [`${r.chapter}:review`, { chapter: r.chapter, poolKind: 'review' as const, at: 'x' }]));
  s.ledger.events[`final-clear:${season.id}:review`] = { at: 'x', xp: 0, coins: 0 };
  const { engine } = setup(synth(3), s);
  assert.equal(engine.shardChapters().length, 0, '正式題池下沒有碎片');
  assert.equal(engine.epilogueUnlocked(), false);
  assert.equal(engine.epilogueUnlocked('review'), true);
});

test('存檔 v4 → v5：守護者解除紀錄轉為對應碎片，保留題池種類與其他資產', () => {
  const v4: any = { ...freshSave(), version: 4, profile: { nickname: '舊喵', characterId: 'calico' }, ledger: { xp: 88, coins: 12, events: {
    'guardian-clear:S01:CH04:demo': { at: '2026-11-01T00:00:00Z', xp: 0, coins: 0 },
    'guardian-clear:S01:CH05:review': { at: '2026-11-02T00:00:00Z', xp: 0, coins: 0 },
    'node-clear:S01:CH04-01:demo': { at: 'x', xp: 20, coins: 10 } } }, inventory: { 'cat-kibble': 7 } };
  delete v4.shards;
  const m = migrate(v4);
  assert.equal(m.data.version, 5); assert.equal(m.migratedFrom, 4);
  assert.deepEqual(Object.keys(m.data.shards).sort(), ['CH04:demo', 'CH05:review']);
  assert.equal(m.data.shards['CH04:demo'].at, '2026-11-01T00:00:00Z');
  assert.equal(m.data.ledger.coins, 12); assert.equal(m.data.ledger.xp, 88); assert.equal(m.data.inventory['cat-kibble'], 7);
  assert.equal(m.data.profile!.nickname, '舊喵');
  assert.ok(m.data.ledger.events['guardian-clear:S01:CH04:demo'], '原紀錄保留');
});

test('嚴格配對：沒有共用觀念標籤的變式不得用於修復，顯示待補題', () => {
  assert.equal(rewards.repair.variantMatch, 'shared-tag');
  // 每節點 3 題、觀念各不相同 → 任何一題都沒有同觀念變式
  const { engine, bank } = setup(synth(3, (i) => ['唯一觀念' + i]));
  const enc = engine.startNormal('CH03-03')!;
  const qid = enc.questionIds[0];
  engine.submit(enc.id, qid, wrong(bank.byId.get(qid)!));
  const t = engine.planRepair().targets.find((x) => x.target === qid)!;
  assert.equal(t.variant, null, '無同觀念變式');
  assert.equal(engine.startRepair(), null);
  // 有同觀念變式時可修復，且需要兩道不同變式
  const ok = setup(synth(4, () => ['共同觀念']));
  const e2 = ok.engine.startNormal('CH03-03')!; const q2 = e2.questionIds[0];
  ok.engine.submit(e2.id, q2, wrong(ok.bank.byId.get(q2)!));
  for (let k = 0; k < 2; k++) { const r = ok.engine.startRepair()!; for (const id of r.questionIds) ok.engine.submit(r.id, id, right(ok.bank.byId.get(id)!)); ok.engine.finish(r.id); }
  assert.equal(ok.save.repairs[q2].status, 'repaired');
});

test('商店：購買後會超過 99 個時整筆拒絕，不扣款、不部分發貨；剛好 99 可成交', () => {
  const { engine, save } = setup(synth(1));
  save.ledger.coins = 100; save.inventory['cat-kibble'] = 95;
  const r = engine.buy('kibble-pack-5', 'cap-1');
  assert.equal(r.ok, false); assert.equal(save.ledger.coins, 100); assert.equal(engine.count('cat-kibble'), 95);
  save.inventory['cat-kibble'] = 94;
  assert.ok(engine.buy('kibble-pack-5', 'cap-2').ok); assert.equal(engine.count('cat-kibble'), 99); assert.equal(save.ledger.coins, 80);
  assert.equal(engine.buy('kibble-1', 'cap-3').ok, false); assert.equal(save.ledger.coins, 80);
});

test('題目指紋：內容改一字指紋就不同；與欄位順序無關', () => {
  const a = contentHash(base); const b = contentHash({ ...base, explanation: base.explanation + '。' });
  assert.notEqual(a, b); assert.equal(a, contentHash({ ...base }));
  assert.match(a, /^[0-9a-f]{16}$/);
});

test('題庫工具：核准綁定版本、內容修改後核准失效、遊戲變式新增與保護繼承', () => {
  const dir = mkdtempSync(join(tmpdir(), 'econ-'));
  const bank = { format: '出題系統題庫', meta: { current: { sel: [] } }, items: [
    { id: 'c3_901', ch: 'c3', sec: '3-3', type: '選擇', d: 1, stem: '測試題一', opts: ['甲', '乙', '丙', '丁'], ans: 'A', ex: '因為甲。', used: [] },
    { id: 'c3_902', ch: 'c3', sec: '3-3', type: '選擇', d: 1, stem: '曾考過的題', opts: ['甲', '乙', '丙', '丁'], ans: 'B', ex: '因為乙。', used: ['113-1 段考'] } ] };
  const P = (f: string) => join(dir, f);
  writeFileSync(P('bank.json'), JSON.stringify(bank));
  writeFileSync(P('overlay.json'), JSON.stringify({ schemaVersion: 1, items: { c3_901: { section: 'CH03-03', conceptTags: ['測試'], hint: '提示', recommendation: 'approve' } } }));
  writeFileSync(P('gq.json'), JSON.stringify({ schemaVersion: 1, items: [] }));
  const run = (script: string, args: string[]) => spawnSync(process.execPath, [`scripts/bank/${script}`, ...args], { encoding: 'utf8' });
  const convert = () => run('convert-bank.mjs', ['--bank', P('bank.json'), '--overlay', P('overlay.json'), '--game-questions', P('gq.json'), '--public-out', P('pub'), '--review-out', P('rev'), '--report-out', P('rep'), '--chapters', 'CH03']);
  const merge = (extra: string[]) => run('merge-overlay-patch.mjs', ['--bank', P('bank.json'), '--overlay', P('overlay.json'), '--game-questions', P('gq.json'), '--review', P('rev'), ...extra]);
  assert.equal(convert().status, 0);
  const rev = () => JSON.parse(readFileSync(P('rev/ch03.review.json'), 'utf8')).questions as Question[];
  const pub = () => JSON.parse(readFileSync(P('pub/ch03.official.json'), 'utf8')).questions as Question[];
  const h1 = rev().find((q) => q.id === 'c3_901')!.contentHash!;
  // 1. 錯誤指紋被拒
  writeFileSync(P('a.csv'), `id,publish,gameStatus,publishCategory,reviewedBy,reviewedAt,contentHash\r\nc3_901,student,published,practice,T,2026-12-01,0000000000000000\r\n`);
  assert.equal(merge(['--teacher-csv', P('a.csv'), '--apply']).status, 1);
  // 2. 正確指紋 → 公開
  writeFileSync(P('a.csv'), `id,publish,gameStatus,publishCategory,reviewedBy,reviewedAt,contentHash\r\nc3_901,student,published,practice,T,2026-12-01,${h1}\r\n`);
  assert.equal(merge(['--teacher-csv', P('a.csv'), '--apply']).status, 0);
  convert(); assert.deepEqual(pub().map((q) => q.id), ['c3_901']);
  // 3. 修改提示 → 核准失效、不公開
  writeFileSync(P('p.json'), JSON.stringify({ patchVersion: 1, author: 'chatgpt', items: { c3_901: { hint: '新提示' } } }));
  assert.equal(merge(['--patch', P('p.json'), '--apply']).status, 0);
  convert(); assert.deepEqual(pub(), []);
  assert.equal(JSON.parse(readFileSync(P('overlay.json'), 'utf8')).items.c3_901.publish, 'hold');
  // 4. 衍生變式：新增題一律待審核；原題曾考過 → 變式繼承保護，即使核准也不公開
  writeFileSync(P('p2.json'), JSON.stringify({ patchVersion: 1, author: 'teacher', items: {}, gameQuestions: { add: [{ derivedFrom: 'c3_902', question: { id: 'CH03-REV-c3_902', chapter: 'CH03', section: 'CH03-03', conceptTags: ['測試'], type: 'single_choice', difficulty: 1, stem: '改寫後的題', options: [{ id: 'a', text: '甲' }, { id: 'b', text: '乙' }], answer: { kind: 'option', optionId: 'b' }, explanation: '因為乙。' } }] } }));
  assert.equal(merge(['--patch', P('p2.json'), '--apply']).status, 0);
  convert();
  const v = rev().find((q) => q.id === 'CH03-REV-c3_902')!;
  assert.ok(v, '變式進入審閱題池');
  writeFileSync(P('b.csv'), `id,publish,gameStatus,publishCategory,reviewedBy,reviewedAt,contentHash\r\nCH03-REV-c3_902,student,published,practice,T,2026-12-01,${v.contentHash}\r\n`);
  assert.equal(merge(['--teacher-csv', P('b.csv'), '--apply']).status, 0);
  convert(); assert.deepEqual(pub().map((q) => q.id), [], '原題曾用於段考：變式未明確解除不得公開');
});
