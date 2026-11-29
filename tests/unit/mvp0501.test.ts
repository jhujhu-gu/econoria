// MVP-05.0.1 單元測試：回報去重、同步省寫入、雲端模式選擇、設定檔、Firebase 後端可替換載入器。
// ⚠ 這些是單元測試，不是 Firebase 驗證；Emulator 測試在 tests/rules、tests/emulator。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };

const { newReportKey, reportCode, friendlyError } = await import('../../src/cloud/types.ts');
const { MockBackend } = await import('../../src/cloud/mock.ts');
const { CloudSession } = await import('../../src/cloud/session.ts');
const { chooseCloudMode } = await import('../../src/cloud/index.ts');
const { FirebaseBackend } = await import('../../src/cloud/firebase.ts');
const { freshSave } = await import('../../src/store/save.ts');

test('回報代碼格式；文件 ID → 顯示代碼', () => {
  const k = newReportKey(new Date(2026, 10, 28, 19, 5, 7), () => 0);
  assert.equal(k, 'R20261128190507-AAA');
  assert.equal(reportCode('uidXYZ_' + k), k);
  assert.equal(reportCode('R00001'), 'R00001');
});

test('模擬後端：同一回報代碼重送只會有一筆', async () => {
  mem.clear(); localStorage.setItem('econoria.mock-cloud', JSON.stringify({ memberships: { 'c1_mock-student-1': { id: 'c1_mock-student-1', uid: 'mock-student-1', classId: 'c1', status: 'active' } } }));
  localStorage.setItem('econoria.mock-cloud.nextUser', 'mock-student-1');
  const b = new MockBackend(); await b.signIn();
  const r: any = { uid: 'mock-student-1', classId: 'c1', category: 'display', message: 'x', context: { kind: 'system', appVersion: 't' }, appVersion: 't', nickname: '' };
  const id1 = await b.createReport(r, 'R1'); const id2 = await b.createReport(r, 'R1');
  assert.equal(id1, id2);
  assert.equal(id1, 'mock-student-1_R1');
  assert.equal(Object.keys(JSON.parse(localStorage.getItem('econoria.mock-cloud')!).reports).length, 1);
});

const cfg: any = { enabled: true, provider: 'firebase', sdkVersion: 'x', firebase: {}, emulator: null, allowGuest: false, allowPlayWhilePending: false, allowGuestImport: false, syncDebounceMs: 8000, battleSyncDebounceMs: 120000 };

test('省寫入：戰鬥進行中的存檔不會每題上傳（延後到戰鬥結束或 120 秒）；戰鬥外 8 秒', async () => {
  const delays: number[] = [];
  const realST = globalThis.setTimeout;
  (globalThis as any).setTimeout = (fn: any, ms: number) => { delays.push(ms); return realST(() => {}, 0); };
  try {
    const s = new CloudSession({ currentUser: () => ({ uid: 'u1' }) } as any, cfg, 't', 'S01');
    s.user = { uid: 'u1', email: null, displayName: null };
    const save = freshSave();
    save.activeEncounterId = 'enc-1'; s.persistLocal(save);
    save.activeEncounterId = null; s.persistLocal(save);
  } finally { (globalThis as any).setTimeout = realST; }
  assert.deepEqual(delays, [120000, 8000]);
});

test('省寫入：學習摘要沒有變就不重寫', async () => {
  let writes = 0;
  const s = new CloudSession({ writeProgress: async () => { writes++; } } as any, cfg, 't', 'S01');
  s.user = { uid: 'u1', email: null, displayName: null };
  s.membership = { id: 'c_u1', uid: 'u1', classId: 'c', code: '', seatNo: 1, realName: '', nickname: '', status: 'active' };
  const sum: any = { attempts: 3, correct: 2 };
  await s.pushProgress(sum, 'n'); await s.pushProgress({ ...sum }, 'n'); await s.pushProgress({ ...sum, correct: 3 }, 'n');
  assert.equal(writes, 2);
});

test('雲端模式：教師測試／審閱永遠不連雲端；公開版（allowDemoQuestions=false）不接受 mock／emulator', () => {
  const on: any = { ...cfg, firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' } };
  const pub: any = { allowDemoQuestions: false }, tea: any = { allowDemoQuestions: 'teacher-only' };
  const P = (q: string) => new URLSearchParams(q);
  assert.equal(chooseCloudMode(on, P(''), pub, true, false).mode, 'off');
  assert.equal(chooseCloudMode(on, P(''), pub, false, true).mode, 'off');
  assert.equal(chooseCloudMode(on, P('cloud=mock'), pub, false, false).mode, 'firebase');
  assert.equal(chooseCloudMode({ ...on, enabled: false }, P('cloud=mock'), pub, false, false).mode, 'off');
  assert.equal(chooseCloudMode(cfg, P('cloud=emulator'), pub, false, false).mode, 'off');
  assert.equal(chooseCloudMode(cfg, P('cloud=mock'), tea, false, false).mode, 'mock');
  assert.equal(chooseCloudMode({ ...on, firebase: { ...on.firebase, appId: '' } }, P(''), pub, false, false).mode, 'off', '參數不完整不啟用');
});

test('cloud.json：正式學生版（教師 2026-11-29 決定發布）連正式專案、先玩後審、暫停訪客匯入、不含秘密欄位', () => {
  const c = JSON.parse(readFileSync('public/data/config/cloud.json', 'utf8'));
  assert.equal(c.enabled, true);
  assert.equal(c.firebase.projectId, 'econoria');
  assert.equal(c.emulator, null);
  assert.equal(c.allowPlayWhilePending, true);
  assert.equal(c.allowGuestImport, false);
  assert.ok(!/private_key|client_secret|refresh_token|service_account/i.test(JSON.stringify(c)));
  for (const k of ['apiKey', 'authDomain', 'projectId', 'appId']) assert.ok(k in c.firebase, k);
});

test('Firebase 後端：SDK 載入失敗 → 明確錯誤代碼與中文訊息（不會卡住）', async () => {
  const b = new FirebaseBackend(cfg, { loader: async () => { throw new Error('blocked'); } });
  await assert.rejects(b.init(), (e: any) => e.code === 'sdk-load-failed');
  assert.match(friendlyError('sdk-load-failed'), /gstatic/);
  assert.match(friendlyError('resource-exhausted'), /額度/);
});

test('Firebase 後端：測試用登入只在 Emulator 設定下可用（正式環境拒絕）', async () => {
  const b = new FirebaseBackend(cfg, { loader: async () => [{}, {}, {}] as any });
  await assert.rejects(b.signInForEmulatorTest('x', 'x@example.test'), (e: any) => e.code === 'permission-denied');
});

test('等待核准期間可先玩：作答紀錄留在本機，不送出也不丟棄；核准後才上傳', async () => {
  mem.clear();
  let sent = 0;
  const backend: any = { currentUser: () => ({ uid: 'u9' }), writeAttempts: async (o: any[]) => { sent += o.length; return { written: o.map((x) => x.id), failed: [] }; } };
  const s = new CloudSession(backend, { ...cfg, allowPlayWhilePending: true }, 't', 'S01');
  (s as any).user = { uid: 'u9' };
  (s as any).membership = { classId: 'c1', status: 'pending' };
  const ev: any = { poolKind: 'official', attemptId: 'a1', seasonId: 'S01', chapter: 'CH04', nodeId: 'CH04-01', conceptTags: [], questionId: 'q', revision: 1, contentHash: 'h', answer: 'a', displayOrder: ['a'], correct: true, firstAttempt: true, context: 'normal', encounterId: 'e', timeMs: 1, heartsBefore: 3, heartsAfter: 3, clientTime: 'x' };
  s.recordAttempt(ev);
  assert.equal(await s.flushAttempts(), false);
  assert.equal(sent, 0);
  assert.equal((s as any).outbox().length, 1);
  (s as any).membership.status = 'active';
  await s.flushAttempts();
  assert.equal(sent, 1);
  assert.equal((s as any).outbox().length, 0);
});

test('先玩後審：遊戲開著時老師才核准，下一次同步會重新確認身分並上傳暫存作答', async () => {
  mem.clear();
  let sent = 0; let status = 'pending';
  const backend: any = { currentUser: () => ({ uid: 'u8' }), getMembership: async () => ({ classId: 'c1', uid: 'u8', status }), writeAttempts: async (o: any[]) => { sent += o.length; return { written: o.map((x) => x.id), failed: [] }; } };
  const s = new CloudSession(backend, { ...cfg, allowPlayWhilePending: true }, 't', 'S01');
  (s as any).user = { uid: 'u8' };
  (s as any).membership = { classId: 'c1', status: 'pending' };
  s.recordAttempt({ poolKind: 'official', attemptId: 'b1', seasonId: 'S01', chapter: 'CH04', nodeId: 'CH04-01', conceptTags: [], questionId: 'q', revision: 1, contentHash: 'h', answer: 'a', displayOrder: ['a'], correct: true, firstAttempt: true, context: 'normal', encounterId: 'e', timeMs: 1, heartsBefore: 3, heartsAfter: 3, clientTime: 'x' } as any);
  await s.refreshPendingMembership(true); await s.flushAttempts();
  assert.equal(sent, 0, '尚未核准不送出');
  status = 'active';
  await s.refreshPendingMembership(true); await s.flushAttempts();
  assert.equal(sent, 1, '核准後送出');
});
