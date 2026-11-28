// MVP-05 單元測試：教師分析、CSV、加入代碼、雲端存檔精簡／匯入檢查、模擬後端的權限語意。
// ⚠ 模擬後端只仿照規則，真正的 Firestore 規則測試在 tests/rules/（需 Emulator）。
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };

const { pct, classOverview, itemStats, weakTags, toCSV, newJoinCode } = await import('../../src/teacher/analytics.ts');
const { compactSave, guestImportable } = await import('../../src/cloud/session.ts');
const { MockBackend } = await import('../../src/cloud/mock.ts');
const { friendlyError, isInAppBrowser } = await import('../../src/cloud/types.ts');

const att = (o: any) => ({ id: 'u1_x', uid: 'u1', classId: 'c', seasonId: 'S01', chapter: 'CH04', nodeId: 'CH04-01', conceptTags: ['需求'], questionId: 'Q1', revision: 1, contentHash: 'h1',
  answer: { kind: 'option', optionId: 'b' }, displayOrder: ['a', 'b', 'c', 'd'], correct: true, firstAttempt: true, context: 'normal', encounterId: 'e', attemptId: 'x', timeMs: 1000,
  heartsBefore: 3, heartsAfter: 3, appVersion: 't', clientTime: '', poolKind: 'official', trust: 'client', ...o });

test('沒有資料時顯示「尚無學習紀錄」，不顯示 0%', () => {
  assert.equal(pct(0, 0), '尚無學習紀錄');
  assert.equal(pct(0, 4), '0%');
  assert.equal(pct(2, 3), '66.7%');
});

test('班級總覽只計入已核准的學生', () => {
  const ms: any[] = [{ uid: 'u1', status: 'active' }, { uid: 'u2', status: 'pending' }, { uid: 'u3', status: 'active' }];
  const o = classOverview(ms, [], ['CH04']);
  assert.equal(o.members, 2);
});

test('題目分析：同一題的不同版本／內容指紋分開統計，並記錄選項分布', () => {
  const s = itemStats([att({}), att({ uid: 'u2', answer: { kind: 'option', optionId: 'c' }, correct: false }), att({ revision: 2, contentHash: 'h2' })],
    [{ context: { questionId: 'Q1', revision: 1 }, status: 'pending' } as any]);
  assert.equal(s.length, 2);
  assert.deepEqual(s[0].choices, { b: 1, c: 1 });
  assert.equal(s[0].students, 2);
  assert.equal(s[0].reports, 1); assert.equal(s[0].pendingReports, 1);
  assert.equal(s[1].reports, 0);
});

test('錯誤觀念：樣本不足 3 次不列入', () => {
  assert.equal(weakTags([att({ correct: false }), att({ correct: false })]).length, 0);
  assert.equal(weakTags([att({ correct: false }), att({ correct: false }), att({})]).length, 1);
});

test('CSV：UTF-8 BOM、CRLF、逗號與引號跳脫', () => {
  const c = toCSV([['姓名', '備註'], ['王小明', '他說"好",嗎']]);
  assert.ok(c.startsWith('﻿'));
  assert.ok(c.includes('\r\n'));
  assert.ok(c.includes('"他說""好"",嗎"'));
});

test('加入代碼：8 碼、無易混淆字元', () => {
  for (let i = 0; i < 200; i++) { const c = newJoinCode(); assert.match(c, /^[A-HJKMNP-Z2-9]{8}$/); }
});

test('雲端存檔精簡：不含作答陣列、保留進行中戰鬥、最多 30 場', () => {
  const enc: any = {}; for (let i = 0; i < 40; i++) enc['e' + i] = { id: 'e' + i, startedAt: `2026-11-01T00:${String(i).padStart(2, '0')}:00Z`, poolKind: 'official' };
  const s: any = { attempts: [{}], encounters: enc, activeEncounterId: 'e0', itemLog: Array.from({ length: 80 }, (_, i) => i) };
  const c = compactSave(s);
  assert.equal(c.attempts.length, 0);
  assert.ok(c.encounters.e0, '保留進行中');
  assert.equal(Object.keys(c.encounters).length, 31);
  assert.equal(c.itemLog.length, 50);
});

test('訪客存檔匯入：含教師測試或審閱進度就拒絕', () => {
  const base: any = { profile: { nickname: 'x' }, ledger: { events: {} }, attempts: [], encounters: {}, shards: {} };
  assert.equal(guestImportable(base).ok, true);
  assert.equal(guestImportable({ ...base, ledger: { events: { 'trial:CH04-01:demo': 1 } } }).ok, false);
  assert.equal(guestImportable({ ...base, shards: { 'CH04:review': 1 } }).ok, false);
  assert.equal(guestImportable({ ...base, encounters: { e: { poolKind: 'demo' } } }).ok, false);
  assert.equal(guestImportable({ ...base, profile: null }).ok, false);
});

test('模擬後端：rev 樂觀鎖偵測衝突、不覆蓋', async () => {
  mem.clear(); localStorage.setItem('econoria.mock-cloud.nextUser', 'mock-student-1');
  const b = new MockBackend(); await b.signIn();
  const doc: any = { uid: 'mock-student-1', data: { coins: 1 }, schemaVersion: 5, appVersion: 't', deviceId: 'd1' };
  assert.deepEqual(await b.writeSave('mock-student-1', doc, 0), { ok: true, rev: 1 });
  const r: any = await b.writeSave('mock-student-1', { ...doc, data: { coins: 99 } }, 0);
  assert.equal(r.conflict, true);
  assert.equal((await b.getSave('mock-student-1'))!.data.coins, 1);
  await assert.rejects(b.getSave('mock-student-2'), /permission-denied/);
});

test('模擬後端：未加入班級不能寫作答事件；作答事件 ID 必須是本人', async () => {
  mem.clear(); localStorage.setItem('econoria.mock-cloud.nextUser', 'mock-student-1');
  const b = new MockBackend(); await b.signIn();
  const r = await b.writeAttempts([att({ id: 'mock-student-1_a1', uid: 'mock-student-1', classId: 'nope' }) as any]);
  assert.equal(r.written.length, 0);
  const r2 = await b.writeAttempts([att({ id: 'mock-student-2_a1', uid: 'mock-student-1', classId: 'nope' }) as any]);
  assert.equal(r2.written.length, 0);
});

test('錯誤訊息為中文；偵測 App 內建瀏覽器', () => {
  assert.match(friendlyError('permission-denied'), /[一-鿿]/);
  assert.match(friendlyError('auth/popup-blocked'), /[一-鿿]/);
  assert.equal(isInAppBrowser('Mozilla/5.0 (iPhone) Line/13.0'), true);
  assert.equal(isInAppBrowser('Mozilla/5.0 (Windows NT 10.0) Chrome/130'), false);
});
