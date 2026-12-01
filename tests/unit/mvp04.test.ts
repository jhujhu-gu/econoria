import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QuestionBank } from '../../src/data/bank.ts';
import { GameEngine } from '../../src/engine/game.ts';
import { freshSave, migrate } from '../../src/store/save.ts';
import type { BattleConfig, Question, QuestionFile, RewardConfig, SeasonData, ShopConfig, StoryData } from '../../src/types.ts';

const root = new URL('../../public/data/', import.meta.url);
const J = (p: string) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const season: SeasonData = J('seasons/season-01.json');
const rewards: RewardConfig = J('config/rewards.json');
const battle: BattleConfig = J('config/battle.json');
const shop: ShopConfig = J('config/shop.json');
const story: StoryData = J('story/s01.json');
const ch04: QuestionFile = J('questions/ch04.json');
const base = ch04.questions.find((q) => q.answer.kind === 'option')!;

/** 合成題（只用於測試）：每個節點 n 題，status/mode 依參數 */
function synth(perNode: number, status: Question['status'] = 'published', skip: string[] = []): QuestionFile {
  const qs: Question[] = [];
  for (const n of season.nodes) {
    if (skip.includes(n.chapter)) continue;
    for (let i = 0; i < perNode; i++) qs.push({ ...base, id: `T-${n.id}-${i}`, chapter: n.chapter, section: n.id, status, mode: 'official', conceptTags: ['t' + (i % 2)] });
  }
  return { schemaVersion: 1, questions: qs };
}
function setup(file: QuestionFile, persist: () => boolean | void = () => true, opts = { allowDemo: false, reviewMode: false }) {
  const bank = new QuestionBank(season, opts);
  bank.add('t.json', file, 'public');
  const save = freshSave();
  const engine = new GameEngine({ save, season, bank, rewards, battle, shop, persist });
  return { bank, save, engine };
}
const right = (q: Question) => ({ kind: 'option' as const, optionId: (q.answer as any).optionId });
const wrong = (q: Question) => ({ kind: 'option' as const, optionId: q.options!.find((o) => o.id !== (q.answer as any).optionId)!.id });

test('最終試煉：10 題、每區 2 題、同一池種類', () => {
  const { engine } = setup(synth(2));
  const st = engine.finalStatus();
  assert.equal(st.available, true); assert.equal(st.kind, 'official');
  const enc = engine.startFinal()!;
  assert.equal(enc.kind, 'final'); assert.equal(enc.questionIds.length, season.finalBoss.questions);
  const per: Record<string, number> = {};
  for (const id of enc.questionIds) per[enc.regionOf![id]] = (per[enc.regionOf![id]] ?? 0) + 1;
  for (const r of season.regions) assert.equal(per[r.chapter], season.finalBoss.perRegion);
  assert.equal(new Set(enc.questionIds).size, enc.questionIds.length);
});

test('最終試煉：任一區不足 2 題時不開放（內容準備中），不以其他池補題', () => {
  const { engine } = setup(synth(2, 'published', ['CH07']));
  const st = engine.finalStatus();
  assert.equal(st.available, false); assert.match(st.reason, /內容準備中/);
  assert.equal(engine.startFinal(), null);
  // 未發布（draft）題不入正式池
  const d = setup(synth(3, 'draft'));
  assert.equal(d.engine.finalStatus().available, false);
});

test('最終試煉：8 題通過、首次獎勵只發一次；7 題未通過並列出弱區', () => {
  const { engine, bank } = setup(synth(3));
  const run = (wrongN: number) => {
    const enc = engine.startFinal()!;
    enc.questionIds.forEach((id, i) => engine.submit(enc.id, id, i < wrongN ? wrong(bank.byId.get(id)!) : right(bank.byId.get(id)!)));
    return engine.finish(enc.id);
  };
  const fail = run(3);
  assert.equal(fail.finalResult!.pass, false); assert.equal(fail.finalResult!.score, 7);
  assert.ok(fail.finalResult!.weak.length >= 1);
  assert.equal(engine.finalCleared(), false);
  assert.equal(fail.rescues, 1, '愛心 3 顆、連錯 3 題 → 導師救援 1 次（一般冒險規則）');
  const coins0 = engine.save.ledger.coins;
  const pass = run(2);
  assert.equal(pass.finalResult!.pass, true);
  assert.equal(engine.save.ledger.coins - coins0 >= season.finalBoss.reward.coins, true);
  const coins1 = engine.save.ledger.coins;
  run(0);
  assert.equal(engine.save.ledger.events[`final-clear:${season.id}:official`] !== undefined, true);
  assert.equal(engine.save.ledger.coins - coins1 < season.finalBoss.reward.coins, true, '重複通過不再發首次通過獎勵');
});

test('最終試煉：允許提前挑戰；尾聲需通過且五區守護者都解除', () => {
  const { engine, bank } = setup(synth(3));
  assert.equal(engine.finalStatus().guardiansCleared, 0);
  const enc = engine.startFinal()!;
  assert.ok(enc, '未解除任何守護者也能開始');
  for (const id of enc.questionIds) engine.submit(enc.id, id, right(bank.byId.get(id)!));
  engine.finish(enc.id);
  assert.equal(engine.finalCleared(), true);
  assert.equal(engine.epilogueUnlocked(), false);
  for (const r of season.regions) {
    const g = engine.startGuardian(r.chapter)!;
    for (const id of g.questionIds) engine.submit(g.id, id, right(bank.byId.get(id)!));
    engine.finish(g.id);
  }
  assert.equal(engine.epilogueUnlocked(), true);
});

test('商店：5 喵幣買 1 個、20 喵幣買 5 個；直接進背包', () => {
  const { engine, save } = setup(synth(1));
  save.ledger.coins = 30;
  const k0 = engine.count('cat-kibble');
  const a = engine.buy('kibble-1', 'tx-a');
  assert.ok(a.ok); assert.equal(save.ledger.coins, 25); assert.equal(engine.count('cat-kibble'), k0 + 1);
  const b = engine.buy('kibble-pack-5', 'tx-b');
  assert.ok(b.ok); assert.equal(save.ledger.coins, 5); assert.equal(engine.count('cat-kibble'), k0 + 6);
  assert.equal(engine.purchases().length, 2);
});

test('商店：餘額不足拒絕；同一 txId 連點只成交一次', () => {
  const { engine, save } = setup(synth(1));
  save.ledger.coins = 19;
  const r = engine.buy('kibble-pack-5', 'tx-1');
  assert.equal(r.ok, false); assert.equal(save.ledger.coins, 19);
  const x = engine.buy('kibble-1', 'tx-2'); const y = engine.buy('kibble-1', 'tx-2');
  assert.ok(x.ok && !x.duplicate); assert.ok(y.ok && y.duplicate);
  assert.equal(save.ledger.coins, 14);
});

test('商店：存檔寫入失敗時整筆回滾（喵幣與背包都不變）', () => {
  let fail = false;
  const { engine, save } = setup(synth(1), () => !fail);
  save.ledger.coins = 50;
  const k0 = engine.count('cat-kibble'); const log0 = save.itemLog.length;
  fail = true;
  const r = engine.buy('kibble-1', 'tx-z');
  assert.equal(r.ok, false);
  assert.equal(save.ledger.coins, 50); assert.equal(engine.count('cat-kibble'), k0);
  assert.equal(save.itemLog.length, log0); assert.equal(save.ledger.events['purchase:tx-z'], undefined);
});

test('商店：價格可由設定檔調整', () => {
  const custom: ShopConfig = { ...shop, offers: [{ ...shop.offers[0], price: 7 }] };
  const bank = new QuestionBank(season, { allowDemo: false, reviewMode: false });
  const save = freshSave(); save.ledger.coins = 10;
  const e = new GameEngine({ save, season, bank, rewards, battle, shop: custom });
  assert.ok(e.buy('kibble-1', 't').ok); assert.equal(save.ledger.coins, 3);
});

test('存檔 v3 → v4：新增劇情紀錄，保留資產；劇情標記不重複', () => {
  const v3 = { ...freshSave(), version: 3, tutorialDone: true, ledger: { events: {}, xp: 5, coins: 9 } } as any;
  delete v3.storySeen;
  const m = migrate(v3);
  assert.equal(m.data.version, 5); assert.equal(m.data.ledger.coins, 9);
  assert.ok(m.data.storySeen.intro, '已完成教學者視為已看過序章');
  const bank = new QuestionBank(season, { allowDemo: false, reviewMode: false });
  const e = new GameEngine({ save: m.data, season, bank, rewards, battle });
  assert.equal(e.markStory('region:CH03'), true); assert.equal(e.markStory('region:CH03'), false);
});

test('劇情資料：五區、18 節點、守護者與名稱集中管理一致', () => {
  const lex = J('lexicon.json');
  assert.equal(story.regions.length, 5);
  const nodes = story.regions.flatMap((r) => r.nodes.map((n) => n.nodeId));
  assert.deepEqual(nodes.sort(), season.nodes.map((n) => n.id).sort());
  for (const r of story.regions) {
    const sr = season.regions.find((x) => x.chapter === r.chapterId)!;
    assert.ok(sr.guardian.enemy.endsWith(r.guardian.enemyId));
    for (const n of r.nodes) assert.equal(n.name, lex.trials[n.nodeId].zh, `節點名稱不一致 ${n.nodeId}`);
    assert.equal(r.name, lex.regions[r.chapterId].zh);
  }
  const ph = JSON.stringify(story).match(/\{[a-zA-Z]+\}/g) ?? [];
  assert.deepEqual([...new Set(ph)].sort(), ['{hint}', '{playerName}']);
});

test('修復變式：variantMatch=shared-tag 時只用共用觀念標籤的變式', () => {
  const file = synth(3);
  const { engine, bank, save } = setup(file);
  const r2: RewardConfig = { ...rewards, repair: { ...rewards.repair, variantMatch: 'shared-tag' } };
  const e2 = new GameEngine({ save, season, bank, rewards: r2, battle });
  const enc = engine.startNormal('CH03-03')!;
  const qid = enc.questionIds[0];
  engine.submit(enc.id, qid, wrong(bank.byId.get(qid)!));
  const tag = bank.byId.get(qid)!.conceptTags[0];
  const plan = e2.planRepair().targets.find((t) => t.target === qid)!;
  if (plan.variant) assert.ok(plan.variant.conceptTags.includes(tag));
});

// 2026-12-01：教師中心「最後學習時間」要跟著作答更新（雲端模式不經過 writeSave，不能用 save.updatedAt）
test('學習摘要：最後學習時間＝最近一次作答時間', async () => {
  const { buildSummary } = await import('../../src/cloud/progress.ts');
  const { bank, save, engine } = setup(synth(4));
  save.updatedAt = '2026-01-01T00:00:00.000Z';
  const e = engine.startNormal(season.nodes[0].id)!;
  const qid = e.questionIds[0];
  engine.submit(e.id, qid, right(bank.byId.get(qid)!));
  const s = buildSummary(save, engine, bank, season, rewards);
  assert.equal(s.lastActiveAt, save.questionStats[qid].lastAnsweredAt);
  assert.ok(s.lastActiveAt! > '2026-01-01T00:00:00.000Z');
});

test('教師中心：最後學習時間取摘要時間與上傳時間的較晚者（補正舊版資料）', async () => {
  const { lastActiveOf, classOverview } = await import('../../src/teacher/analytics.ts');
  const p: any = { uid: 'u1', classId: 'c', nickname: 'n', seasonId: 's', appVersion: '', summary: { attempts: 1, correct: 1, firstAttempted: 1, firstCorrect: 1, trialsCompleted: [], guardians: [], repairsPending: 0, repairsDone: 0, finalAttempts: 0, finalPassed: false, lastActiveAt: '2026-11-29T05:17:18.000Z' }, updatedAt: '2026-12-01T02:40:00.000Z' };
  assert.equal(lastActiveOf(p), '2026-12-01T02:40:00.000Z');
  assert.equal(lastActiveOf({ ...p, updatedAt: null }), '2026-11-29T05:17:18.000Z');
  const o = classOverview([{ uid: 'u1', status: 'active' } as any], [p], []);
  assert.equal(o.lastActiveAt, '2026-12-01T02:40:00.000Z');
});
