import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { grade, parseNumericInput, displayOptions, fixedOrder } from '../../src/engine/grading.ts';
import { QuestionBank } from '../../src/data/bank.ts';
import { validateQuestion } from '../../src/data/validate.ts';
import { GameEngine, levelInfo, outcomeOf } from '../../src/engine/game.ts';
import { freshSave, loadSave, migrate, writeSave, SAVE_KEY, SAVE_VERSION } from '../../src/store/save.ts';
import type { BattleConfig, Question, QuestionFile, RewardConfig, SeasonData } from '../../src/types.ts';

const root = new URL('../../public/data/', import.meta.url);
const season: SeasonData = JSON.parse(readFileSync(new URL('seasons/season-01.json', root), 'utf8'));
const rewards: RewardConfig = JSON.parse(readFileSync(new URL('config/rewards.json', root), 'utf8'));
const battle: BattleConfig = JSON.parse(readFileSync(new URL('config/battle.json', root), 'utf8'));
const ch04: QuestionFile = JSON.parse(readFileSync(new URL('questions/ch04.json', root), 'utf8'));

function setup() {
  const bank = new QuestionBank(season, { allowDemo: true, reviewMode: false });
  bank.add('ch04.json', ch04, 'public');
  const save = freshSave();
  let writes = 0;
  const engine = new GameEngine({ save, season, bank, rewards, battle, persist: () => { writes++; } });
  return { bank, save, engine, writes: () => writes };
}
const q = (id: string) => ch04.questions.find((x) => x.id === id) as Question;
const correctAnswer = (x: Question) => x.answer.kind === 'option'
  ? { kind: 'option' as const, optionId: x.answer.optionId }
  : { kind: 'numeric' as const, raw: String(x.answer.value), value: x.answer.value };
const wrongAnswer = (x: Question) => x.answer.kind === 'option'
  ? { kind: 'option' as const, optionId: x.options!.find((o) => o.id !== (x.answer as any).optionId)!.id }
  : { kind: 'numeric' as const, raw: '-999', value: -999 };

test('全部示範題通過 schema 驗證', () => {
  for (const x of ch04.questions) assert.deepEqual(validateQuestion(x), [], x.id);
  assert.ok(ch04.questions.length >= 6 && ch04.questions.length <= 18);
});

test('數值輸入：空白、非數字被拒；全形與千分位可接受', () => {
  assert.equal(parseNumericInput('').ok, false);
  assert.equal(parseNumericInput('   ').ok, false);
  assert.equal(parseNumericInput('abc').ok, false);
  assert.equal(parseNumericInput('1e3').ok, false);
  assert.equal(parseNumericInput('12..5').ok, false);
  assert.equal(parseNumericInput('Infinity').ok, false);
  assert.deepEqual(parseNumericInput('９０'), { ok: true, value: 90, normalized: '90' });
  assert.equal((parseNumericInput('1,250') as any).value, 1250);
  assert.equal((parseNumericInput('-3.5') as any).value, -3.5);
  assert.equal((parseNumericInput('.5') as any).value, 0.5);
});

test('數值容許誤差', () => {
  const base = q('CH04-D005');
  const t = { ...base, answer: { kind: 'numeric' as const, value: 18.75, tolerance: 0.01 } };
  assert.equal(grade(t, { kind: 'numeric', raw: '18.76', value: 18.76 }), true);
  assert.equal(grade(t, { kind: 'numeric', raw: '18.77', value: 18.77 }), false);
  assert.equal(grade(base, { kind: 'numeric', raw: '90', value: 90 }), true);
  assert.equal(grade(base, { kind: 'numeric', raw: '90.1', value: 90.1 }), false);
});

test('選項亂序不影響判分；是非題不打亂', () => {
  const x = q('CH04-D001');
  const orders = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const shown = displayOptions(x, 'seed-' + i);
    orders.add(shown.map((o) => o.id).join(''));
    const correct = shown.find((o) => o.id === 'a')!;
    assert.equal(grade(x, { kind: 'option', optionId: correct.id }), true);
    assert.equal(grade(x, { kind: 'option', optionId: shown.find((o) => o.id !== 'a')!.id }), false);
  }
  assert.ok(orders.size > 1, '應出現不同排列');
  assert.deepEqual(displayOptions(q('CH04-D003'), 'x').map((o) => o.id), ['t', 'f']);
  assert.equal(grade(x, { kind: 'option', optionId: 'zzz' }), false);
});

test('普通戰鬥：3 題不重複、全對→完整修復並發節點獎勵一次', () => {
  const { engine, save } = setup();
  const enc = engine.startNormal('CH04-04')!;
  assert.equal(enc.questionIds.length, 3);
  assert.equal(new Set(enc.questionIds).size, 3);
  for (const id of enc.questionIds) engine.submit(enc.id, id, correctAnswer(q(id)));
  const done = engine.finish(enc.id);
  assert.equal(done.outcome, 'full');
  assert.equal(save.nodes['CH04-04'].status, 'cleared');
  assert.equal(save.ledger.xp, 30);
  assert.equal(save.ledger.coins, 3 * 2 + 10);
  // 再打一次不重複發首次獎勵
  const enc2 = engine.startNormal('CH04-04')!;
  for (const id of enc2.questionIds) engine.submit(enc2.id, id, correctAnswer(q(id)));
  engine.finish(enc2.id);
  assert.equal(save.ledger.xp, 30);
  assert.equal(save.ledger.coins, 16);
});

test('雙擊/重送同一題：不重複記錄、不重複發獎', () => {
  const { engine, save } = setup();
  const enc = engine.startNormal('CH04-01')!;
  const id = enc.questionIds[0];
  const r1 = engine.submit(enc.id, id, correctAnswer(q(id)));
  const r2 = engine.submit(enc.id, id, correctAnswer(q(id)));
  const r3 = engine.submit(enc.id, id, wrongAnswer(q(id)));
  assert.equal(r1.duplicate, false);
  assert.equal(r2.duplicate, true);
  assert.equal(r3.duplicate, true);
  assert.equal(r3.correct, true, '鎖定後改答案無效');
  assert.equal(save.attempts.length, 1);
  assert.equal(save.ledger.xp, 10);
});

test('答錯：加入修復、不扣既有資產；0/3=待修復、部分=部分修復', () => {
  const { engine, save } = setup();
  const enc = engine.startNormal('CH04-06')!;
  engine.submit(enc.id, enc.questionIds[0], correctAnswer(q(enc.questionIds[0])));
  const before = { ...save.ledger };
  engine.submit(enc.id, enc.questionIds[1], wrongAnswer(q(enc.questionIds[1])));
  engine.submit(enc.id, enc.questionIds[2], wrongAnswer(q(enc.questionIds[2])));
  assert.equal(save.ledger.xp, before.xp);
  assert.equal(save.ledger.coins, before.coins);
  assert.equal(engine.finish(enc.id).outcome, 'partial');
  assert.equal(engine.pendingRepairs(), 2);
  assert.equal(save.nodes['CH04-06'].status, 'practiced');
  assert.equal(outcomeOf(0, 3), 'pending');
});

test('未完成就 finish 會被拒；放棄保留已提交題', () => {
  const { engine, save } = setup();
  const enc = engine.startNormal('CH04-02')!;
  engine.submit(enc.id, enc.questionIds[0], wrongAnswer(q(enc.questionIds[0])));
  assert.throws(() => engine.finish(enc.id));
  engine.abandon(enc.id);
  assert.equal(save.attempts.length, 1);
  assert.equal(save.encounters[enc.id].status, 'abandoned');
  assert.equal(save.activeEncounterId, null);
  assert.throws(() => engine.submit(enc.id, enc.questionIds[1], correctAnswer(q(enc.questionIds[1]))));
});

test('修復：需兩道不同變式；原題重答不算', () => {
  const { engine, save } = setup();
  const enc = engine.startNormal('CH04-03')!;
  const target = enc.questionIds[0];
  engine.submit(enc.id, target, wrongAnswer(q(target)));
  for (const id of enc.questionIds.slice(1)) engine.submit(enc.id, id, correctAnswer(q(id)));
  engine.finish(enc.id);
  // 原題在普通戰鬥重答正確，不計入修復
  const again = engine.startNormal('CH04-03')!;
  for (const id of again.questionIds) engine.submit(again.id, id, correctAnswer(q(id)));
  engine.finish(again.id);
  assert.equal(save.repairs[target].status, 'pending');
  assert.equal(save.repairs[target].variantSuccesses.length, 0);
  // 修復戰 1
  const r1 = engine.startRepair()!;
  assert.equal(r1.questionIds.length, 1);
  assert.notEqual(r1.questionIds[0], target);
  assert.equal(r1.repairTargets![r1.questionIds[0]], target);
  engine.submit(r1.id, r1.questionIds[0], correctAnswer(q(r1.questionIds[0])));
  engine.finish(r1.id);
  assert.equal(save.repairs[target].status, 'pending');
  // 修復戰 2：必須是另一道變式
  const r2 = engine.startRepair()!;
  assert.notEqual(r2.questionIds[0], r1.questionIds[0]);
  assert.notEqual(r2.questionIds[0], target);
  const xpBefore = save.ledger.xp;
  const res = engine.submit(r2.id, r2.questionIds[0], correctAnswer(q(r2.questionIds[0])));
  assert.deepEqual(res.repaired, [target]);
  assert.equal(save.repairs[target].status, 'repaired');
  assert.equal(save.ledger.xp - xpBefore, 5);
  engine.finish(r2.id);
  // 變式用盡（每節點 3 題）→ 無可用修復戰
  assert.equal(engine.startRepair(), null);
});

test('鎖定/準備中節點：無題池不能開戰', () => {
  const { engine } = setup();
  assert.equal(engine.startNormal('CH05-01'), null);
  assert.equal(engine.startNormal('CH03-04'), null);
  assert.equal(engine.startNormal('CH07-01-03'), null, '超範圍節點不存在');
  assert.equal(engine.startGuardian('CH06'), null);
});

test('題池不足：明示 shortage，不跨節點補題、不重複', () => {
  const bank = new QuestionBank(season, { allowDemo: true, reviewMode: false });
  bank.add('x', { schemaVersion: 1, questions: [ch04.questions.find((x) => x.section === 'CH04-01')!] }, 'public');
  const engine = new GameEngine({ save: freshSave(), season, bank, rewards, battle });
  const enc = engine.startNormal('CH04-01')!;
  assert.equal(enc.questionIds.length, 1);
  assert.equal(enc.shortage, 2);
  engine.submit(enc.id, enc.questionIds[0], correctAnswer(q(enc.questionIds[0])));
  assert.equal(engine.finish(enc.id).outcome, 'full');
  assert.equal(engine.save.nodes['CH04-01'].status, 'practiced', '題量不足不算完整修復節點');
});

test('正式題與 demo 分離：有 published 時只用正式池', () => {
  const bank = new QuestionBank(season, { allowDemo: true, reviewMode: false });
  bank.add('demo', ch04, 'public');
  const pub = { ...q('CH04-D001'), id: 'OFF-1', mode: undefined, status: 'published' as const };
  bank.add('pub', { schemaVersion: 1, questions: [pub] }, 'public');
  assert.equal(bank.nodePool('CH04-01').kind, 'official');
  assert.deepEqual(bank.nodePool('CH04-01').questions.map((x) => x.id), ['OFF-1']);
  const off = new QuestionBank(season, { allowDemo: false, reviewMode: false });
  off.add('demo', ch04, 'public');
  assert.equal(off.nodePool('CH04-01').kind, null, '關閉 demo 後不出示範題');
  const rev = new QuestionBank(season, { allowDemo: true, reviewMode: false });
  rev.add('review', { schemaVersion: 1, questions: [{ ...pub, id: 'R1', status: 'draft' }] }, 'review');
  assert.equal(rev.byId.has('R1'), false, '非審閱模式不載入審閱題');
});

test('超範圍 section 不入池', () => {
  const bank = new QuestionBank(season, { allowDemo: true, reviewMode: false });
  bank.add('x', { schemaVersion: 1, questions: [{ ...q('CH04-D001'), id: 'X1', section: 'CH07-01-03' }, { ...q('CH04-D001'), id: 'X2', section: null }] }, 'public');
  assert.equal(bank.byId.size, 0);
  assert.equal(bank.issues.length, 2);
});

test('等級曲線', () => {
  assert.deepEqual(levelInfo(0, rewards.level), { level: 1, into: 0, need: 100 });
  assert.deepEqual(levelInfo(100, rewards.level), { level: 2, into: 0, need: 120 });
  assert.equal(levelInfo(219, rewards.level).level, 2);
  assert.equal(levelInfo(220, rewards.level).level, 3);
});

function memStorage() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
test('存檔：寫入/讀回、v0 遷移、損毀備份、較新版本唯讀', () => {
  const st = memStorage();
  const s = freshSave(); s.profile = { nickname: '小喵', characterId: 'calico' };
  writeSave(st, s);
  assert.equal(loadSave(st).data.profile!.nickname, '小喵');
  const st0 = memStorage(); st0.setItem('econoria-guest', JSON.stringify({ nickname: '舊喵', cat: 'orange-tabby', xp: 50 }));
  const r0 = loadSave(st0);
  assert.equal(r0.data.version, SAVE_VERSION);
  assert.equal(r0.data.profile!.characterId, 'orange-tabby');
  assert.equal(r0.data.ledger.xp, 0);
  assert.match(r0.notice!, /舊版/);
  const stc = memStorage(); stc.setItem(SAVE_KEY, '{oops');
  const rc = loadSave(stc);
  assert.match(rc.notice!, /損毀/);
  assert.ok([...stc.m.keys()].some((k) => k.includes('corrupt')));
  const stn = memStorage(); stn.setItem(SAVE_KEY, JSON.stringify({ version: 99 }));
  assert.equal(loadSave(stn).readOnly, true);
  assert.equal(migrate(freshSave()).migratedFrom, null);
  // v1 → v2：補上背包，保留原有進度
  const v1 = { ...freshSave(), version: 1, ledger: { events: { 'first-correct:S01:X': { at: 'x', xp: 10, coins: 2 } }, xp: 10, coins: 2 } } as any;
  delete v1.inventory; delete v1.itemLog;
  const m1 = migrate(v1);
  assert.equal(m1.migratedFrom, 1);
  assert.equal(m1.data.version, SAVE_VERSION);
  assert.deepEqual(m1.data.inventory, {});
  assert.equal(m1.data.ledger.xp, 10);
  assert.match(loadSave(null).notice!, /無法使用本機儲存/);
});

test('修復配對：同節點 3 題全錯時，3 題都能分到不同變式（避免貪婪漏配）', () => {
  const { engine } = setup();
  const enc = engine.startNormal('CH04-06')!;
  for (const id of enc.questionIds) engine.submit(enc.id, id, wrongAnswer(q(id)));
  engine.finish(enc.id);
  const plan = engine.planRepair().targets;
  assert.equal(plan.length, 3);
  assert.ok(plan.every((t) => t.variant && t.variant.id !== t.target));
  assert.equal(new Set(plan.map((t) => t.variant!.id)).size, 3);
});

const A = battle.modes.adventure;

test('愛心：每場回滿、答錯扣 1、貓乾乾補 1、滿血不可用、每場上限 2', () => {
  const { engine, save, bank } = setup();
  assert.equal(engine.count('cat-kibble'), battle.kibble.starterCount);
  new GameEngine({ save, season, bank, rewards, battle }); // 重新載入不重複發起始補給
  assert.equal(engine.count('cat-kibble'), 3);
  const enc = engine.startNormal('CH04-04')!;
  assert.deepEqual(engine.heartsOf(enc), { hearts: 3, max: 3 });
  assert.equal(engine.kibbleStatus(enc.id).reason, '愛心已滿');
  assert.equal(engine.useKibble(enc.id).ok, false);
  assert.equal(engine.count('cat-kibble'), 3, '滿血不得消耗');
  const r = engine.submit(enc.id, enc.questionIds[0], wrongAnswer(q(enc.questionIds[0])));
  assert.equal(r.damage, 1); assert.equal(r.hearts, 2);
  const u = engine.useKibble(enc.id);
  assert.ok(u.ok); assert.equal((u as any).hearts, 3);
  engine.submit(enc.id, enc.questionIds[1], wrongAnswer(q(enc.questionIds[1])));
  assert.ok(engine.useKibble(enc.id).ok);
  engine.submit(enc.id, enc.questionIds[2], wrongAnswer(q(enc.questionIds[2])));
  const third = engine.useKibble(enc.id);
  assert.equal(third.ok, false);
  assert.match((third as any).reason, /上限/);
  assert.equal(engine.count('cat-kibble'), 1);
  assert.equal(engine.finish(enc.id).outcome, 'pending', '愛心不影響判定');
  const enc2 = engine.startNormal('CH04-05')!;
  assert.equal(engine.heartsOf(enc2).hearts, 3, '下一場回滿');
});

test('愛心歸零：導師救援恢復 2 顆、記錄次數、不扣資產；最後一題觸發仍可結算', () => {
  const { engine, save } = setup();
  const pre = engine.startNormal('CH04-01')!;
  for (const id of pre.questionIds) engine.submit(pre.id, id, correctAnswer(q(id)));
  engine.finish(pre.id);
  const before = { xp: save.ledger.xp, coins: save.ledger.coins, kib: engine.count('cat-kibble') };
  const enc = engine.startNormal('CH04-04')!;
  const r1 = engine.submit(enc.id, enc.questionIds[0], wrongAnswer(q(enc.questionIds[0])));
  const r2 = engine.submit(enc.id, enc.questionIds[1], wrongAnswer(q(enc.questionIds[1])));
  const r3 = engine.submit(enc.id, enc.questionIds[2], wrongAnswer(q(enc.questionIds[2])));
  assert.equal(r1.hearts, 2); assert.equal(r2.hearts, 1);
  assert.equal(r3.rescued, true, '最後一題歸零觸發救援');
  assert.equal(r3.hearts, A.rescue.restoreHearts);
  assert.equal(save.encounters[enc.id].rescues, 1);
  assert.equal(save.encounters[enc.id].status, 'active', '救援後仍需玩家看完解析再結算');
  const done = engine.finish(enc.id);
  assert.equal(done.outcome, 'pending');
  assert.equal(done.rescues, 1);
  assert.deepEqual({ xp: save.ledger.xp, coins: save.ledger.coins, kib: engine.count('cat-kibble') }, before, '救援不扣資產');
});

test('學習引導：連錯 2 題觸發、不回血、答對重置；與救援同回合時只出救援', () => {
  const { engine, save } = setup();
  const enc = engine.startGuardian('CH04')!; // 5 題
  const ids = enc.questionIds;
  const r1 = engine.submit(enc.id, ids[0], wrongAnswer(q(ids[0])));
  const r2 = engine.submit(enc.id, ids[1], wrongAnswer(q(ids[1])));
  assert.equal(r1.guidance, false);
  assert.equal(r2.guidance, true, '連錯 2 題引導');
  assert.equal(r2.hearts, 1, '引導不回血');
  const r3 = engine.submit(enc.id, ids[2], wrongAnswer(q(ids[2])));
  assert.equal(r3.rescued, true);
  assert.equal(r3.guidance, false, '同回合救援優先');
  const r4 = engine.submit(enc.id, ids[3], correctAnswer(q(ids[3])));
  assert.equal(r4.guidance, false);
  const r5 = engine.submit(enc.id, ids[4], wrongAnswer(q(ids[4])));
  assert.equal(r5.guidance, false, '答對後連錯重新計算');
  assert.equal(save.encounters[enc.id].guidanceShown, 1);
});

test('連錯 4 題（無救援時）第 2、4 題各引導一次', () => {
  const b2 = structuredClone(battle);
  b2.modes.adventure.maxHearts = 9; // 避免歸零
  const bank = new QuestionBank(season, { allowDemo: true, reviewMode: false });
  bank.add('ch04.json', ch04, 'public');
  const engine = new GameEngine({ save: freshSave(), season, bank, rewards, battle: b2 });
  const enc = engine.startGuardian('CH04')!;
  const g = enc.questionIds.slice(0, 4).map((id) => engine.submit(enc.id, id, wrongAnswer(q(id))).guidance);
  assert.deepEqual(g, [false, true, false, true]);
});

test('記憶修復：不扣愛心、不能用貓乾乾、免費', () => {
  const { engine, save } = setup();
  const enc = engine.startNormal('CH04-06')!;
  for (const id of enc.questionIds) engine.submit(enc.id, id, wrongAnswer(q(id)));
  engine.finish(enc.id);
  const coins = save.ledger.coins, kib = engine.count('cat-kibble');
  const rep = engine.startRepair()!;
  const r = engine.submit(rep.id, rep.questionIds[0], wrongAnswer(q(rep.questionIds[0])));
  assert.equal(r.damage, 0); assert.equal(r.hearts, 3);
  assert.match(engine.kibbleStatus(rep.id).reason, /記憶修復/);
  assert.equal(save.ledger.coins, coins); assert.equal(engine.count('cat-kibble'), kib);
});

test('挑戰試煉規則已預留（未開放）：不救援、歸零結束', () => {
  const C = battle.modes.challenge;
  assert.equal(C.enabled, false);
  assert.equal(C.rescue.enabled, false);
  assert.equal(C.endOnZero, true);
  assert.equal(C.carryOverBetweenBattles, true);
  const b2 = structuredClone(battle); b2.defaultMode = 'challenge';
  const bank = new QuestionBank(season, { allowDemo: true, reviewMode: false });
  bank.add('ch04.json', ch04, 'public');
  const engine = new GameEngine({ save: freshSave(), season, bank, rewards, battle: b2 });
  const enc = engine.startNormal('CH04-04')!;
  const rs = enc.questionIds.map((id) => engine.submit(enc.id, id, wrongAnswer(q(id))));
  assert.equal(rs[2].rescued, false);
  assert.equal(rs[2].ended, true);
});

test('存檔 v2 → v3：HP 轉愛心，保留喵幣、經驗、背包與進度', () => {
  const v2: any = { ...freshSave(), version: 2, ledger: { events: { 'starter-kit:S01': { at: 'x', xp: 0, coins: 0 } }, xp: 120, coins: 34 }, inventory: { 'cat-kibble': 2 },
    nodes: { 'CH04-01': { status: 'cleared', bestScore: 3, bestTotal: 3, finished: 1 } }, profile: { nickname: '舊喵', characterId: 'calico' },
    encounters: { e1: { id: 'e1', kind: 'normal', status: 'active', hp: 50, maxHp: 100, revives: 1, answers: {}, questionIds: [] }, e2: { id: 'e2', kind: 'normal', status: 'finished', hp: 100, maxHp: 100, answers: {}, questionIds: [] } } };
  const m = migrate(v2);
  assert.equal(m.migratedFrom, 2);
  assert.equal(m.data.version, SAVE_VERSION);
  assert.equal(m.data.ledger.xp, 120); assert.equal(m.data.ledger.coins, 34);
  assert.equal(m.data.inventory['cat-kibble'], 2);
  assert.equal(m.data.nodes['CH04-01'].status, 'cleared');
  assert.equal(m.data.profile!.nickname, '舊喵');
  const e1: any = m.data.encounters.e1;
  assert.equal(e1.hearts, 2); assert.equal(e1.maxHearts, 3); assert.equal(e1.rescues, 1);
  assert.ok(!('hp' in e1)); assert.equal((m.data.encounters.e2 as any).hearts, 3);
  // 遷移後引擎不重發起始補給
  const bank = new QuestionBank(season, { allowDemo: true, reviewMode: false }); bank.add('x', ch04, 'public');
  const eng = new GameEngine({ save: m.data, season, bank, rewards, battle });
  assert.equal(eng.count('cat-kibble'), 2);
});

test('節點首次完整修復：金幣 10 ＋ 貓乾乾 1（只一次）', () => {
  const { engine } = setup();
  const start = engine.count('cat-kibble');
  for (let k = 0; k < 2; k++) {
    const enc = engine.startNormal('CH04-01')!;
    for (const id of enc.questionIds) engine.submit(enc.id, id, correctAnswer(q(id)));
    engine.finish(enc.id);
  }
  assert.equal(engine.count('cat-kibble'), start + 1);
});

test('選項順序相依（引用代號、以上皆是）時不打亂', () => {
  const base = q('CH04-D001');
  assert.equal(fixedOrder(base), false);
  const a = { ...base, explanation: '故選 (B)。' };
  const b = { ...base, options: [...base.options!.slice(0, 3), { id: 'd', text: '以上皆是' }] };
  for (const x of [a, b]) for (let i = 0; i < 10; i++) assert.deepEqual(displayOptions(x, 's' + i).map((o) => o.id), ['a', 'b', 'c', 'd']);
  assert.ok(!ch04.questions.some((x) => x.type !== 'true_false' && fixedOrder(x)), '示範題不應依賴順序');
});
