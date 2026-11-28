/**
 * Firebase Emulator 整合測試（Authentication Emulator ＋ Firestore Emulator）。
 * 使用「網站實際的」FirebaseBackend 與 CloudSession 程式碼，只把 SDK 來源從 CDN 換成 npm 的 firebase 套件。
 *   npm run test:emulator
 *   （= firebase emulators:exec --only auth,firestore --project demo-econoria "node --test --test-concurrency=1 tests/emulator/"）
 * 全部使用合成帳號與合成題目資料；專案 ID demo-econoria 只存在 Emulator，不會連到正式 Firebase。
 * 這不是「真實 Google 登入」：Auth Emulator 接受假的 Google 身分。真實登入需由教師在瀏覽器實測（見 TEACHER_ACTION_CHECKLIST）。
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDocs, collection } from 'firebase/firestore';

// ---- 模擬瀏覽器的 localStorage（可切換「裝置」） ----
const makeStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, _m: m }; };
const deviceA = makeStore(), deviceB = makeStore(), deviceT = makeStore();
const on = (dev) => { globalThis.localStorage = dev; };
on(deviceA);

const { FirebaseBackend } = await import('../../src/cloud/firebase.ts');
const { CloudSession } = await import('../../src/cloud/session.ts');
const { freshSave } = await import('../../src/store/save.ts');
const { newReportKey } = await import('../../src/cloud/types.ts');

const PROJECT = 'demo-econoria';
const cfg = {
  enabled: true, provider: 'firebase', sdkVersion: 'npm',
  firebase: { apiKey: 'demo-key', authDomain: 'localhost', projectId: PROJECT, appId: 'demo-app' },
  emulator: { authUrl: 'http://127.0.0.1:9099', firestoreHost: '127.0.0.1', firestorePort: 8080 },
  allowGuest: false, allowPlayWhilePending: false, allowGuestImport: false, syncDebounceMs: 60000, battleSyncDebounceMs: 60000,
};
const loader = () => Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
let n = 0;
async function backendAs(sub, email) { const b = new FirebaseBackend(cfg, { loader, appName: `app-${sub}-${++n}` }); await b.init(); await b.signInForEmulatorTest(sub, email); return b; }
const backends = [];
let env;

const T = {}, A = {}, B = {};     // 教師、學生甲、學生乙
let classId, code;

before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' }).catch(() => {});
});
after(async () => { for (const b of backends) await b.dispose(); await env?.cleanup(); });
const seed = (fn) => env.withSecurityRulesDisabled(async (ctx) => { await fn(ctx.firestore()); });

test('A1 教師登入：沒有 teacherRoles 文件 → 沒有教師權限', async () => {
  on(deviceT);
  T.b = await backendAs('synthetic-teacher', 'teacher.synthetic@example.test'); backends.push(T.b);
  T.uid = T.b.currentUser().uid;
  assert.equal(await T.b.getTeacherRole(T.uid), null);
  await assert.rejects(T.b.createClass(T.uid, { name: '測試班', schoolYear: 115, semester: 1 }), (e) => String(e.code).includes('permission-denied'));
});

test('A2 管理者在主控台建立 teacherRoles/{UID} 後 → 教師可建立班級與加入代碼', async () => {
  await seed((f) => setDoc(doc(f, 'teacherRoles', T.uid), { role: 'admin', active: true, email: 'teacher.synthetic@example.test' }));
  const role = await T.b.getTeacherRole(T.uid);
  assert.equal(role.active, true);
  classId = await T.b.createClass(T.uid, { name: '合成測試班', schoolYear: 115, semester: 1 });
  code = 'SYNTH2345';
  await T.b.setJoinCode(code, { classId, className: '合成測試班', schoolYear: 115, semester: 1, active: true, createdBy: T.uid });
  await T.b.updateClass(classId, { joinCode: code });
  const mine = await T.b.listMyClasses(T.uid);
  assert.equal(mine.length, 1);
  await T.b.audit(T.uid, { action: 'class.create', classId, target: classId, detail: {} });
});

test('B1 學生甲：登入 → 資料說明 → 加入代碼 → 待審核；待審核不能寫學習紀錄', async () => {
  on(deviceA);
  A.b = await backendAs('synthetic-student-a', 'student.a@example.test'); backends.push(A.b);
  A.s = new CloudSession(A.b, cfg, '0.5.0.1-test', 'S01');
  assert.equal(await A.s.bootstrap(), 'need-privacy');
  await A.s.ackPrivacy();
  assert.equal(await A.s.bootstrap(), 'need-join');
  const info = await A.b.lookupJoinCode(code.toLowerCase());
  assert.equal(info.className, '合成測試班');
  await A.s.join({ classId, code, seatNo: 7, realName: '測試甲', nickname: '喵甲' });
  assert.equal(await A.s.bootstrap(), 'pending');
  const uid = A.b.currentUser().uid;
  const r = await A.b.writeAttempts([{ id: `${uid}_x`, uid, classId, seasonId: 'S01', chapter: 'CH04', nodeId: 'CH04-01', conceptTags: [], questionId: 'T1', revision: 1, contentHash: 'h', answer: { kind: 'option', optionId: 'b' }, displayOrder: ['a', 'b', 'c', 'd'], correct: true, firstAttempt: true, context: 'normal', encounterId: 'e', attemptId: 'x', timeMs: 1, heartsBefore: 3, heartsAfter: 3, appVersion: 't', clientTime: '', poolKind: 'official', trust: 'client' }]);
  assert.equal(r.written.length, 0);
  assert.equal(r.failed[0].error, 'permission-denied');
  await assert.rejects(A.b.createReport({ uid, classId, category: 'display', message: 'x', context: { kind: 'system', appVersion: 't' }, appVersion: 't', nickname: '' }, newReportKey()));
});

test('B2 學生乙申請同座號；教師核准甲成功、乙因座號重複失敗，改座號後成功', async () => {
  on(deviceB);
  B.b = await backendAs('synthetic-student-b', 'student.b@example.test'); backends.push(B.b);
  B.s = new CloudSession(B.b, cfg, '0.5.0.1-test', 'S01');
  await B.s.bootstrap(); await B.s.ackPrivacy();
  await B.s.join({ classId, code, seatNo: 7, realName: '測試乙', nickname: '喵乙' });
  on(deviceT);
  const ms = await T.b.listMemberships(classId);
  assert.equal(ms.length, 2);
  const ma = ms.find((m) => m.realName === '測試甲'), mb = ms.find((m) => m.realName === '測試乙');
  assert.deepEqual(await T.b.reviewMembership(ma, { status: 'active' }, T.uid), { ok: true });
  assert.deepEqual(await T.b.reviewMembership(mb, { status: 'active' }, T.uid), { ok: false, error: 'seat-taken' });
  assert.deepEqual(await T.b.reviewMembership(mb, { status: 'active', seatNo: 8 }, T.uid), { ok: true });
});

test('B3 核准後建立雲端存檔；關閉後重新登入讀回；另一台裝置讀到相同存檔', async () => {
  on(deviceA);
  assert.equal(await A.s.bootstrap(), 'ready');
  A.s.rememberMembership();
  const r0 = await A.s.loadSave();
  assert.equal(r0.save, null);
  const save = freshSave(); save.profile = { nickname: '喵甲', characterId: 'calico', createdAt: new Date().toISOString() }; save.ledger.coins = 30;
  A.s.persistLocal(save);
  assert.equal(await A.s.push(), true);
  assert.equal(A.s.status, 'synced');
  assert.equal(A.s.baseRev, 1);
  // 「關閉網站後再次登入」：同一裝置新建 session（快取還在）
  const again = new CloudSession(A.b, cfg, '0.5.0.1-test', 'S01');
  assert.equal(await again.bootstrap(), 'ready');
  const r1 = await again.loadSave();
  assert.equal(r1.save.ledger.coins, 30);
  // 另一台裝置（空的 localStorage），同一個 Google 帳號
  const devC = makeStore(); on(devC);
  const A2 = await backendAs('synthetic-student-a', 'student.a@example.test'); backends.push(A2);
  assert.equal(A2.currentUser().uid, A.b.currentUser().uid, '同一個 Google 身分 → 同一個 UID');
  const sC = new CloudSession(A2, cfg, '0.5.0.1-test', 'S01');
  assert.equal(await sC.bootstrap(), 'ready');
  const rc = await sC.loadSave();
  assert.equal(rc.save.ledger.coins, 30);
  assert.equal(rc.save.profile.nickname, '喵甲');
  A.other = { b: A2, s: sC, dev: devC };
});

test('C1 兩台裝置同時操作 → 存檔版本衝突：不覆蓋、選擇後另一份存成備份', async () => {
  on(deviceA);
  const sa = (await A.s.loadSave()).save; sa.ledger.coins = 40; A.s.persistLocal(sa);
  assert.equal(await A.s.push(), true);                // rev 2
  on(A.other.dev);
  const sc = (await A.other.s.loadSave()).save;        // 這時候已經讀到 rev 2
  on(deviceA); const sa2 = (await A.s.loadSave()).save; sa2.ledger.coins = 55; A.s.persistLocal(sa2); await A.s.push();   // rev 3
  on(A.other.dev); sc.ledger.coins = 99; A.other.s.persistLocal(sc);
  assert.equal(await A.other.s.push(), false);
  assert.equal(A.other.s.status, 'conflict');
  const remote = A.other.s.conflictRemote;
  assert.equal(remote.data.ledger.coins, 55, '雲端沒有被覆蓋');
  const kept = await A.other.s.resolveConflict('remote');
  assert.equal(kept.ledger.coins, 55);
  const uid = A.b.currentUser().uid;
  let backups = []; await seed(async (f) => { backups = (await getDocs(collection(f, 'playerSaves', uid, 'backups'))).docs.map((d) => d.data()); });
  assert.equal(backups.length, 1);
  assert.equal(backups[0].reason, 'conflict-kept-cloud');
  assert.equal(backups[0].data.ledger.coins, 99, '另一台裝置的那份保留在備份');
});

const ev = (i, correct = true) => ({ attemptId: `enc-1:Q${i}`, seasonId: 'S01', chapter: 'CH04', nodeId: 'CH04-01', conceptTags: ['合成觀念'], questionId: `SYN-Q${i}`, revision: 1, contentHash: `hash${i}`, answer: { kind: 'option', optionId: correct ? 'b' : 'c' }, displayOrder: ['c', 'a', 'b', 'd'], correct, firstAttempt: true, context: 'normal', encounterId: 'enc-1', timeMs: 4000 + i, heartsBefore: 3, heartsAfter: correct ? 3 : 2, clientTime: new Date().toISOString(), poolKind: 'official' });

test('B4 提交作答事件與學習摘要；重複提交不會重複；教師看得到（含實際選項 ID 與畫面順序）', async () => {
  on(deviceA);
  A.s.recordAttempt(ev(1)); A.s.recordAttempt(ev(2, false)); A.s.recordAttempt(ev(3));
  A.s.recordAttempt(ev(3));                                  // 同一事件記兩次
  assert.equal(A.s.pendingAttempts(), 3);
  await A.s.flushAttempts();
  assert.equal(A.s.pendingAttempts(), 0);
  // 模擬「上傳成功但回應遺失」→ 同一批重送
  const uid = A.b.currentUser().uid;
  const again = [1, 2, 3].map((i) => ({ ...ev(i, i !== 2), id: `${uid}_enc-1:Q${i}`, uid, classId, appVersion: 't', trust: 'client' }));
  const r = await A.b.writeAttempts(again);
  assert.equal(r.written.length, 3, '已存在視為已同步');
  await A.s.pushProgress({ attempts: 3, correct: 2 }, '喵甲');
  on(deviceT);
  const list = await T.b.listAttempts(classId, { limit: 500 });
  assert.equal(list.items.length, 3, '沒有重複');
  const wrong = list.items.find((a) => a.questionId === 'SYN-Q2');
  assert.equal(wrong.answer.optionId, 'c');
  assert.deepEqual(wrong.displayOrder, ['c', 'a', 'b', 'd']);
  assert.equal(wrong.trust, 'client');
  assert.ok(wrong.serverTime, '伺服器時間');
  const one = await T.b.listAttempts(classId, { uid, limit: 2 });
  assert.equal(one.items.length, 2); assert.ok(one.next, '分頁游標');
  const more = await T.b.listAttempts(classId, { uid, limit: 2, after: one.next });
  assert.equal(more.items.length, 1);
  const prog = await T.b.listProgress(classId);
  assert.equal(prog.length, 1); assert.equal(prog[0].summary.correct, 2);
});

test('B5 問題回報：重送不重複 → 教師分組審核、回覆 → 學生看到回覆；學生不能改審核結果', async () => {
  on(deviceA);
  const uid = A.b.currentUser().uid;
  const key = newReportKey();
  const r = { uid, classId, category: 'answer-wrong', message: '合成回報：答案可能是 C', context: { kind: 'question', questionId: 'SYN-Q2', revision: 1, appVersion: 't' }, appVersion: 't', nickname: '喵甲' };
  const id1 = await A.b.createReport(r, key);
  const id2 = await A.b.createReport(r, key);
  assert.equal(id1, id2);
  on(deviceT);
  const reps = await T.b.listClassReports(classId);
  assert.equal(reps.length, 1);
  await T.b.updateReport(id1, { status: 'confirmed', teacherNote: '確認', needsCompensation: false, erratumProposal: '選項 C 改寫' }, T.uid);
  await T.b.respondReport(id1, '謝謝你！已確認會修正。', T.uid);
  on(deviceA);
  const mine = await A.b.listMyReports(uid);
  assert.equal(mine[0].status, 'confirmed');
  const resp = await A.b.listResponses(id1);
  assert.equal(resp[0].message, '謝謝你！已確認會修正。');
  await assert.rejects(A.b.updateReport(id1, { status: 'closed' }, uid));
  // 學生乙看不到
  on(deviceB);
  await assert.rejects(B.b.listMyReports(uid));
});

test('C2 網路中斷：存檔改為離線暫存、作答留在本機；恢復後上傳且不重複', async () => {
  on(deviceA);
  await A.b.setNetworkForTest(false);
  A.s.recordAttempt(ev(4));
  const s = (await Promise.resolve(JSON.parse(localStorage.getItem(`econoria.cloud.${A.b.currentUser().uid}.save`)).data)); s.ledger.coins = 61; A.s.persistLocal(s);
  await A.s.push();
  // 註：SDK 的 disableNetwork 只停用一般寫入串流，交易（存檔）可能仍會送出，所以不檢查存檔結果；
  //     真正斷網時存檔交易會失敗並顯示離線暫存（由瀏覽器實測 T10-C1 確認）。這裡驗證的是：作答紀錄留在本機、狀態不是「已同步」。
  assert.ok(['offline', 'error', 'pending-local'].includes(A.s.status), '狀態不可為已同步：' + A.s.status);
  assert.equal(A.s.pendingAttempts(), 1, '作答留在本機');
  assert.equal(A.s.hasUnsynced(), true);
  await A.b.setNetworkForTest(true);
  assert.equal(await A.s.push(), true);
  assert.equal(A.s.status, 'synced');
  assert.equal(A.s.pendingAttempts(), 0);
  on(deviceT);
  assert.equal((await T.b.listAttempts(classId, { limit: 500 })).items.length, 4);
});

test('C3 帳號切換：登出清除本機快取；學生乙讀不到學生甲的存檔', async () => {
  on(deviceA);
  const uidA = A.b.currentUser().uid;
  await A.s.signOut(true);
  assert.equal([...deviceA._m.keys()].filter((k) => k.startsWith(`econoria.cloud.${uidA}`)).length, 0);
  on(deviceB);
  await assert.rejects(B.b.getSave(uidA), (e) => String(e.code).includes('permission-denied'));
});

test('C4 學生遭移出班級：之後的作答被拒並從待上傳清單移除；重新整理後顯示已移出', async () => {
  on(deviceT);
  const ma = (await T.b.listMemberships(classId)).find((m) => m.realName === '測試乙');
  assert.deepEqual(await T.b.reviewMembership(ma, { status: 'removed' }, T.uid), { ok: true });
  on(deviceB);
  await B.s.bootstrap();      // 已不是 active
  B.s.membership = { ...B.s.membership, status: 'active' };  // 模擬：移出前就開著的分頁
  B.s.recordAttempt(ev(9));
  await B.s.flushAttempts();
  assert.equal(B.s.pendingAttempts(), 0, '權限被拒的事件不再重送');
  on(deviceT);
  assert.equal((await T.b.listAttempts(classId, { limit: 500 })).items.filter((a) => a.questionId === 'SYN-Q9').length, 0);
  on(deviceB);
  const fresh = new CloudSession(B.b, cfg, 't', 'S01');
  assert.equal(await fresh.bootstrap(), 'removed');
});

test('C5 教師權限停用：立即無法讀取班級資料', async () => {
  await seed((f) => updateDoc(doc(f, 'teacherRoles', T.uid), { active: false }));
  on(deviceT);
  const role = await T.b.getTeacherRole(T.uid);
  assert.equal(role.active, false);
  await assert.rejects(T.b.listMemberships(classId));
  await assert.rejects(T.b.listAttempts(classId, { limit: 10 }));
});
