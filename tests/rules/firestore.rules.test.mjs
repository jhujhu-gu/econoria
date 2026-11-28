/**
 * Firestore 安全規則測試（需要真正的 Firestore Emulator）。MVP-05 的 19 項＋MVP-05.0.1 補充 12 項。
 *   npm install            （會安裝 firebase、firebase-tools、@firebase/rules-unit-testing）
 *   npm run test:rules     （= firebase emulators:exec --only firestore --project demo-econoria "node --test tests/rules"）
 * 專案 ID 使用 demo-econoria：Emulator 專用，不會連到正式 Firebase。
 */
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, orderBy, limit, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

let env;
const T = 'teacherA', T2 = 'teacherB', S = 'studentA', S2 = 'studentB', ADMIN = 'adminX';
const CLASS = 'class-1', CLASS2 = 'class-2', CODE = 'ABCD2345', CODE2 = 'WXYZ6789';
const db = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-econoria',
    firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  // 以「規則停用」的管理身分建立初始資料（模擬教師在主控台建立 teacherRoles）
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'teacherRoles', T), { role: 'teacher', active: true, email: 'teacher-a@example.test' });
    await setDoc(doc(f, 'teacherRoles', T2), { role: 'teacher', active: true, email: 'teacher-b@example.test' });
    await setDoc(doc(f, 'teacherRoles', ADMIN), { role: 'admin', active: true, email: 'admin@example.test' });
    await setDoc(doc(f, 'classes', CLASS), { name: '商二甲', schoolYear: 115, semester: 1, teacherUids: [T], archived: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(), createdBy: T });
    await setDoc(doc(f, 'classes', CLASS2), { name: '商二乙', schoolYear: 115, semester: 1, teacherUids: [T2], archived: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(), createdBy: T2 });
    await setDoc(doc(f, 'joinCodes', CODE), { classId: CLASS, className: '商二甲', schoolYear: 115, semester: 1, active: true, createdBy: T, createdAt: Timestamp.now(), expiresAt: null });
    await setDoc(doc(f, 'joinCodes', CODE2), { classId: CLASS2, className: '商二乙', schoolYear: 115, semester: 1, active: false, createdBy: T2, createdAt: Timestamp.now(), expiresAt: null });
  });
});

const joinReq = (uid, over = {}) => ({ uid, classId: CLASS, code: CODE, seatNo: 7, realName: '王小明', nickname: '小喵', status: 'pending', requestedAt: serverTimestamp(), ...over });
/** 教師核准（與 FirebaseBackend.reviewMembership 相同：同一筆交易更新成員狀態並佔用座號） */
function approve(teacher, uid, seatNo, classId = CLASS) {
  const f = db(teacher); const b = writeBatch(f);
  b.update(doc(f, 'memberships', `${classId}_${uid}`), { status: 'active', seatNo, reviewedBy: teacher, reviewedAt: serverTimestamp() });
  b.set(doc(f, 'classes', classId, 'seats', String(seatNo)), { uid, membershipId: `${classId}_${uid}`, at: serverTimestamp() });
  return b.commit();
}
async function makeActive(uid, classId = CLASS) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'memberships', `${classId}_${uid}`), { uid, classId, code: CODE, seatNo: 7, realName: '王小明', nickname: '小喵', status: 'active', requestedAt: Timestamp.now(), reviewedBy: T, reviewedAt: Timestamp.now() });
  });
}
const aidOf = (uid, attemptId = 'enc-1:c4_077') => `${uid}_${attemptId}`;
const attempt = (uid, over = {}) => ({ uid, classId: CLASS, seasonId: 'S01', chapter: 'CH04', nodeId: 'CH04-04', conceptTags: ['MP'], questionId: 'c4_077', revision: 1, contentHash: 'abc123', answer: { kind: 'option', optionId: 'b' }, displayOrder: ['c', 'b', 'a', 'd'], correct: true, firstAttempt: true, context: 'normal', encounterId: 'enc-1', attemptId: 'enc-1:c4_077', timeMs: 12000, heartsBefore: 3, heartsAfter: 3, appVersion: '0.5.0', clientTime: '2026-11-28T00:00:00Z', serverTime: serverTimestamp(), poolKind: 'official', trust: 'client', ...over });

// ===== 教師角色 =====
test('未登入一律拒絕', async () => {
  await assertFails(getDoc(doc(anon(), 'joinCodes', CODE)));
  await assertFails(setDoc(doc(anon(), 'users', 'x'), { nickname: 'x' }));
});
test('學生不能自行建立或提升教師角色', async () => {
  await assertFails(setDoc(doc(db(S), 'teacherRoles', S), { role: 'admin', active: true }));
  await assertFails(updateDoc(doc(db(T), 'teacherRoles', T), { role: 'admin' }));
  await assertSucceeds(getDoc(doc(db(T), 'teacherRoles', T)));
  await assertFails(getDoc(doc(db(S), 'teacherRoles', T)));
});
test('users 文件不能夾帶角色欄位', async () => {
  await assertSucceeds(setDoc(doc(db(S), 'users', S), { nickname: '小喵', characterId: 'calico', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db(S), 'users', S), { nickname: '小喵', role: 'teacher' }));
  await assertFails(setDoc(doc(db(S), 'users', S2), { nickname: '冒充' }));
  await assertFails(getDoc(doc(db(S2), 'users', S)));
});

// ===== 班級與加入代碼 =====
test('學生不能讀班級文件或列出加入代碼；只能用代碼查詢', async () => {
  await assertFails(getDoc(doc(db(S), 'classes', CLASS)));
  await assertFails(getDocs(collection(db(S), 'joinCodes')));
  await assertSucceeds(getDoc(doc(db(S), 'joinCodes', CODE)));
});
test('只有教師能建立班級，且授課教師只能是自己', async () => {
  await assertFails(setDoc(doc(db(S), 'classes', 'c9'), { name: 'x', schoolYear: 115, semester: 1, teacherUids: [S], archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: S }));
  await assertFails(setDoc(doc(db(T), 'classes', 'c9'), { name: 'x', schoolYear: 115, semester: 1, teacherUids: [T, T2], archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: T }));
  await assertSucceeds(setDoc(doc(db(T), 'classes', 'c9'), { name: '商三甲', schoolYear: 115, semester: 1, teacherUids: [T], archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: T }));
});
test('教師不能讀寫其他教師的班級；一般教師不能改授課教師名單', async () => {
  await assertFails(getDoc(doc(db(T), 'classes', CLASS2)));
  await assertFails(updateDoc(doc(db(T), 'classes', CLASS2), { name: '偷改' }));
  await assertSucceeds(updateDoc(doc(db(T), 'classes', CLASS), { name: '商二甲（更名）', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db(T), 'classes', CLASS), { teacherUids: [T, S] }));
  await assertSucceeds(getDocs(query(collection(db(T), 'classes'), where('teacherUids', 'array-contains', T))));
});
test('加入代碼只能由該班教師建立；其他教師不能建立他班代碼', async () => {
  await assertSucceeds(setDoc(doc(db(T), 'joinCodes', 'NEWCODE88'), { classId: CLASS, className: '商二甲', schoolYear: 115, semester: 1, active: true, createdBy: T, createdAt: serverTimestamp(), expiresAt: null }));
  await assertFails(setDoc(doc(db(T2), 'joinCodes', 'HACKCODE1'), { classId: CLASS, className: 'x', schoolYear: 115, semester: 1, active: true, createdBy: T2, createdAt: serverTimestamp(), expiresAt: null }));
  await assertFails(setDoc(doc(db(S), 'joinCodes', 'STUCODE11'), { classId: CLASS, className: 'x', schoolYear: 115, semester: 1, active: true, createdBy: S, createdAt: serverTimestamp(), expiresAt: null }));
});

// ===== 加入申請 =====
test('學生可用有效代碼申請；停用代碼、錯誤班級、替別人申請、自行設為 active 都被拒絕', async () => {
  await assertSucceeds(setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S)));
  await assertFails(setDoc(doc(db(S2), 'memberships', `${CLASS2}_${S2}`), joinReq(S2, { classId: CLASS2, code: CODE2 })));
  await assertFails(setDoc(doc(db(S2), 'memberships', `${CLASS2}_${S2}`), joinReq(S2, { classId: CLASS2, code: CODE })));
  await assertFails(setDoc(doc(db(S2), 'memberships', `${CLASS}_${S}`), joinReq(S)));
  await assertFails(setDoc(doc(db(S2), 'memberships', `${CLASS}_${S2}`), joinReq(S2, { status: 'active' })));
  await assertFails(setDoc(doc(db(S2), 'memberships', `${CLASS}_${S2}`), joinReq(S2, { seatNo: 0 })));
});
test('學生不能核准自己、不能讀他人申請、不能列出班級名單', async () => {
  await setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S));
  await assertFails(updateDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), { status: 'active' }));
  await assertFails(getDoc(doc(db(S2), 'memberships', `${CLASS}_${S}`)));
  await assertFails(getDocs(query(collection(db(S2), 'memberships'), where('classId', '==', CLASS))));
  await assertSucceeds(getDoc(doc(db(S), 'memberships', `${CLASS}_${S}`)));
});
test('該班教師可核准；他班教師不能；座號文件防止重複', async () => {
  await setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S));
  await assertFails(updateDoc(doc(db(T2), 'memberships', `${CLASS}_${S}`), { status: 'active', reviewedBy: T2, reviewedAt: serverTimestamp() }));
  await assertSucceeds(approve(T, S, 7));
  await assertFails(setDoc(doc(db(T), 'classes', CLASS, 'seats', '7'), { uid: S2, membershipId: `${CLASS}_${S2}`, at: serverTimestamp() }));
  await assertFails(setDoc(doc(db(S2), 'classes', CLASS, 'seats', '8'), { uid: S2, membershipId: 'x', at: serverTimestamp() }));
  await assertSucceeds(getDocs(query(collection(db(T), 'memberships'), where('classId', '==', CLASS))));
  await assertFails(getDocs(query(collection(db(T2), 'memberships'), where('classId', '==', CLASS))));
});

// ===== 雲端存檔 =====
test('存檔只屬於本人；rev 必須連續遞增（舊版本不能覆蓋新版本）', async () => {
  const save = (rev) => ({ uid: S, rev, schemaVersion: 5, appVersion: '0.5.0', deviceId: 'd1', data: { x: rev }, updatedAt: serverTimestamp() });
  await assertFails(setDoc(doc(db(S), 'playerSaves', S), save(2)));
  await assertSucceeds(setDoc(doc(db(S), 'playerSaves', S), save(1)));
  await assertSucceeds(setDoc(doc(db(S), 'playerSaves', S), save(2)));
  await assertFails(setDoc(doc(db(S), 'playerSaves', S), save(2)), '同一版本號重寫＝衝突');
  await assertFails(setDoc(doc(db(S), 'playerSaves', S), save(5)));
  await assertFails(getDoc(doc(db(S2), 'playerSaves', S)));
  await assertFails(setDoc(doc(db(S2), 'playerSaves', S), { ...save(3), uid: S }));
  await assertFails(getDoc(doc(db(T), 'playerSaves', S)), '教師也不能直接讀學生存檔（用學習摘要）');
  await assertFails(deleteDoc(doc(db(S), 'playerSaves', S)));
});
test('存檔備份：只能新增與讀取自己的', async () => {
  await assertSucceeds(setDoc(doc(db(S), 'playerSaves', S, 'backups', 'b1'), { reason: 'conflict', rev: 3, data: {}, at: serverTimestamp(), deviceId: 'd1' }));
  await assertFails(updateDoc(doc(db(S), 'playerSaves', S, 'backups', 'b1'), { reason: 'x' }));
  await assertFails(getDoc(doc(db(S2), 'playerSaves', S, 'backups', 'b1')));
});

// ===== 作答事件 =====
test('作答事件：必須是本人、正式成員、正式題池；不能偽造他人；不能修改刪除', async () => {
  await assertFails(setDoc(doc(db(S), 'attempts', `${S}_enc-1:c4_077`), attempt(S)), '尚未成為正式成員');
  await makeActive(S);
  await assertSucceeds(setDoc(doc(db(S), 'attempts', `${S}_enc-1:c4_077`), attempt(S)));
  await assertFails(setDoc(doc(db(S), 'attempts', `${S2}_enc-9:c4_077`), attempt(S2)), '偽造他人');
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S, 'e2')), attempt(S, { attemptId: 'e2', poolKind: 'review' })), '私人審閱題池不得上傳');
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S, 'e3')), attempt(S, { attemptId: 'e3', trust: 'server' })), '不能宣稱伺服器判分');
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S, 'e4')), { ...attempt(S, { attemptId: 'e4' }), extra: 1 }), '多餘欄位');
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S, 'e5')), attempt(S, { attemptId: 'e5', classId: CLASS2 })), '非成員班級');
  await assertSucceeds(setDoc(doc(db(S), 'attempts', aidOf(S, 'e6')), attempt(S, { attemptId: 'e6' })), '對照組：同樣資料、正確 ID 可以寫入');
  await assertFails(updateDoc(doc(db(S), 'attempts', `${S}_enc-1:c4_077`), { correct: false }));
  await assertFails(setDoc(doc(db(S), 'attempts', `${S}_enc-1:c4_077`), attempt(S, { correct: false })), '已存在的事件不能覆寫');
  await assertFails(deleteDoc(doc(db(S), 'attempts', `${S}_enc-1:c4_077`)));
});
test('作答事件讀取：本人與該班教師可以；其他學生與他班教師不行', async () => {
  await makeActive(S);
  await setDoc(doc(db(S), 'attempts', `${S}_enc-1:c4_077`), attempt(S));
  await assertSucceeds(getDocs(query(collection(db(S), 'attempts'), where('uid', '==', S))));
  await assertFails(getDocs(query(collection(db(S2), 'attempts'), where('uid', '==', S))));
  await assertFails(getDoc(doc(db(S2), 'attempts', `${S}_enc-1:c4_077`)));
  await assertSucceeds(getDocs(query(collection(db(T), 'attempts'), where('classId', '==', CLASS))));
  await assertFails(getDocs(query(collection(db(T2), 'attempts'), where('classId', '==', CLASS))));
  await assertFails(getDocs(collection(db(T), 'attempts')), '不加班級條件的全表掃描被拒');
});

// ===== 學習摘要 =====
test('學習摘要：本人寫、該班教師讀', async () => {
  await makeActive(S);
  const p = { uid: S, classId: CLASS, nickname: '小喵', seasonId: 'S01', summary: { attempts: 3 }, updatedAt: serverTimestamp(), appVersion: '0.5.0' };
  await assertSucceeds(setDoc(doc(db(S), 'learningProgress', S), p));
  await assertFails(setDoc(doc(db(S2), 'learningProgress', S), p));
  await assertSucceeds(getDocs(query(collection(db(T), 'learningProgress'), where('classId', '==', CLASS))));
  await assertFails(getDocs(query(collection(db(T2), 'learningProgress'), where('classId', '==', CLASS))));
});

// ===== 回報 =====
test('回報：學生只能建立自己的、狀態必須為待審核、不能改審核結果、不能讀他人回報', async () => {
  await makeActive(S);
  const r = { uid: S, classId: CLASS, category: 'answer-wrong', message: '我覺得答案應該是 B', context: { questionId: 'c4_077' }, status: 'pending', createdAt: serverTimestamp(), appVersion: '0.5.0', nickname: '小喵' };
  const R1 = `${S}_R20261128-AAA`;
  await assertSucceeds(setDoc(doc(db(S), 'reports', R1), r));
  await assertFails(setDoc(doc(db(S), 'reports', `${S}_R2`), { ...r, status: 'confirmed' }));
  await assertFails(setDoc(doc(db(S), 'reports', `${S}_R3`), { ...r, uid: S2 }));
  await assertFails(updateDoc(doc(db(S), 'reports', R1), { status: 'closed' }));
  await assertFails(getDoc(doc(db(S2), 'reports', R1)));
  await assertSucceeds(updateDoc(doc(db(T), 'reports', R1), { status: 'reviewing', handledBy: T, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db(T2), 'reports', R1), { status: 'closed', handledBy: T2, updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db(T), 'reports', R1, 'responses', 'x1'), { message: '謝謝你，答案沒有錯，請看解析第二行。', by: T, at: serverTimestamp() }));
  await assertFails(setDoc(doc(db(S), 'reports', R1, 'responses', 'x2'), { message: '自己回覆', by: S, at: serverTimestamp() }));
  await assertSucceeds(getDocs(collection(db(S), 'reports', R1, 'responses')));
  await assertFails(getDocs(collection(db(S2), 'reports', R1, 'responses')));
});

// ===== 補償、稽核、題庫 =====
test('補償集合（預留）用戶端完全不能讀寫', async () => {
  await assertFails(setDoc(doc(db(T), 'compensations', 'c1'), { uid: S, coins: 10 }));
  await assertFails(getDoc(doc(db(S), 'compensations', 'c1')));
});
test('稽核紀錄只能由教師新增本人紀錄，不能修改刪除', async () => {
  await assertSucceeds(setDoc(doc(db(T), 'auditLogs', 'a1'), { actorUid: T, action: 'approve', classId: CLASS, target: 'x', detail: {}, at: serverTimestamp() }));
  await assertFails(setDoc(doc(db(T), 'auditLogs', 'a2'), { actorUid: T2, action: 'approve', classId: CLASS, target: 'x', detail: {}, at: serverTimestamp() }));
  await assertFails(setDoc(doc(db(S), 'auditLogs', 'a3'), { actorUid: S, action: 'x', classId: CLASS, target: 'x', detail: {}, at: serverTimestamp() }));
  await assertFails(updateDoc(doc(db(T), 'auditLogs', 'a1'), { action: 'y' }));
  await assertFails(deleteDoc(doc(db(T), 'auditLogs', 'a1')));
});
test('任何題庫集合都不能讀寫（題庫不上傳 Firestore）', async () => {
  await assertFails(setDoc(doc(db(T), 'questions', 'c4_077'), { stem: 'x' }));
  await assertFails(getDoc(doc(db(S), 'questions', 'c4_077')));
  await assertFails(setDoc(doc(db(ADMIN), 'questionBank', 'x'), { a: 1 }));
});

// ================= MVP-05.0.1 補充驗證 =================
const report = (uid, over = {}) => ({ uid, classId: CLASS, category: 'answer-wrong', message: '答案可能有誤', context: { questionId: 'c4_077' }, status: 'pending', createdAt: serverTimestamp(), appVersion: '0.5.0', nickname: '小喵', ...over });
const progress = (uid, over = {}) => ({ uid, classId: CLASS, nickname: '小喵', seasonId: 'S01', summary: { attempts: 1 }, updatedAt: serverTimestamp(), appVersion: '0.5.0', ...over });

test('補充1 未經核准（待審核）的學生不能建立任何正式學習紀錄', async () => {
  await setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S));
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S)), attempt(S)), '作答');
  await assertFails(setDoc(doc(db(S), 'learningProgress', S), progress(S)), '學習摘要');
  await assertFails(setDoc(doc(db(S), 'reports', `${S}_RX`), report(S)), '回報');
});
test('補充2 學生無法偽造其他學生的 UID（作答 ID、回報 ID、摘要、存檔、使用者資料）', async () => {
  await makeActive(S); await makeActive(S2);
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S2)), attempt(S)), '文件 ID 用他人 UID');
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S)), attempt(S2)), '欄位用他人 UID');
  await assertFails(setDoc(doc(db(S), 'reports', `${S2}_RX`), report(S)), '回報 ID 用他人 UID');
  await assertFails(setDoc(doc(db(S), 'learningProgress', S2), progress(S2)));
  await assertFails(setDoc(doc(db(S), 'playerSaves', S2), { uid: S2, rev: 1, schemaVersion: 5, appVersion: 'x', deviceId: 'd', data: {}, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db(S), 'users', S2), { nickname: 'x' }));
});
test('補充3 學生無法建立或修改自己的教師角色（任何形式）', async () => {
  await assertFails(setDoc(doc(db(S), 'teacherRoles', S), { role: 'teacher', active: true }));
  await assertFails(getDocs(collection(db(S), 'teacherRoles')), '不能列出教師名單');
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), 'teacherRoles', S2), { role: 'teacher', active: false }));
  await assertFails(updateDoc(doc(db(S2), 'teacherRoles', S2), { active: true }), '被停用者不能自行啟用');
  await assertFails(setDoc(doc(db(S2), 'classes', 'c-x'), { name: 'x', schoolYear: 115, semester: 1, teacherUids: [S2], archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: S2 }), 'active=false 不算教師');
});
test('補充4 學生無法自行成為已核准成員（建立、修改、被退回後、核准後改座號）', async () => {
  await assertFails(setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S, { status: 'active' })));
  await setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S));
  await assertFails(updateDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), { status: 'active' }));
  await assertFails(updateDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), { reviewedBy: S, reviewedAt: serverTimestamp() }));
  await approve(T, S, 7);
  await assertFails(updateDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), { seatNo: 9, requestedAt: serverTimestamp(), status: 'pending' }), '核准後學生不能再改');
  await assertFails(setDoc(doc(db(S), 'classes', CLASS, 'seats', '9'), { uid: S, membershipId: `${CLASS}_${S}`, at: serverTimestamp() }), '學生不能佔座號');
});
test('補充5 教師無法查看或操作未授權班級的任何資料', async () => {
  await makeActive(S);
  await setDoc(doc(db(S), 'attempts', aidOf(S)), attempt(S));
  await setDoc(doc(db(S), 'learningProgress', S), progress(S));
  await setDoc(doc(db(S), 'reports', `${S}_R1`), report(S));
  await assertFails(getDocs(query(collection(db(T2), 'attempts'), where('classId', '==', CLASS))));
  await assertFails(getDocs(query(collection(db(T2), 'attempts'), where('uid', '==', S))));
  await assertFails(getDoc(doc(db(T2), 'learningProgress', S)));
  await assertFails(getDocs(query(collection(db(T2), 'learningProgress'), where('classId', '==', CLASS))));
  await assertFails(getDocs(query(collection(db(T2), 'reports'), where('classId', '==', CLASS))));
  await assertFails(getDoc(doc(db(T2), 'memberships', `${CLASS}_${S}`)));
  await assertFails(getDocs(collection(db(T2), 'classes', CLASS, 'seats')));
  await assertFails(updateDoc(doc(db(T2), 'reports', `${S}_R1`), { status: 'closed', handledBy: T2, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db(T2), 'reports', `${S}_R1`, 'responses', 'z'), { message: 'x', by: T2, at: serverTimestamp() }));
  await assertFails(updateDoc(doc(db(T2), 'classes', CLASS), { archived: true, updatedAt: serverTimestamp() }));
});
test('補充6 學生遭移出班級後，不能再以該班身分寫入任何紀錄', async () => {
  await setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S));
  await approve(T, S, 7);
  await assertSucceeds(setDoc(doc(db(S), 'attempts', aidOf(S, 'a1')), attempt(S, { attemptId: 'a1' })));
  const f = db(T); const b = writeBatch(f);
  b.update(doc(f, 'memberships', `${CLASS}_${S}`), { status: 'removed', reviewedBy: T, reviewedAt: serverTimestamp() });
  b.delete(doc(f, 'classes', CLASS, 'seats', '7'));
  await assertSucceeds(b.commit());
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S, 'a2')), attempt(S, { attemptId: 'a2' })));
  await assertFails(setDoc(doc(db(S), 'learningProgress', S), progress(S)));
  await assertFails(setDoc(doc(db(S), 'reports', `${S}_R9`), report(S)));
  await assertFails(updateDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), { status: 'pending', requestedAt: serverTimestamp() }), '被移出者不能自行恢復');
});
test('補充7 學生無法修改教師回覆、勘誤建議、補償標記與處理狀態', async () => {
  await makeActive(S);
  const R = `${S}_R1`;
  await setDoc(doc(db(S), 'reports', R), report(S));
  await assertSucceeds(updateDoc(doc(db(T), 'reports', R), { status: 'confirmed', erratumProposal: '選項 C 改寫', needsCompensation: true, teacherNote: 'ok', handledBy: T, updatedAt: serverTimestamp() }));
  await setDoc(doc(db(T), 'reports', R, 'responses', 'x1'), { message: '謝謝回報', by: T, at: serverTimestamp() });
  for (const patch of [{ needsCompensation: false }, { erratumProposal: '' }, { teacherNote: '改掉' }, { status: 'pending' }, { message: '改寫內容' }, { handledBy: S }])
    await assertFails(updateDoc(doc(db(S), 'reports', R), patch), JSON.stringify(patch));
  await assertFails(updateDoc(doc(db(S), 'reports', R, 'responses', 'x1'), { message: '竄改回覆' }));
  await assertFails(deleteDoc(doc(db(S), 'reports', R, 'responses', 'x1')));
  await assertFails(updateDoc(doc(db(T), 'reports', R, 'responses', 'x1'), { message: '教師也不能改已送出的回覆（另寫一則）' }));
});
test('補充8 作答事件與回報事件 ID 去重（重送不會產生第二筆、不能覆寫）', async () => {
  await makeActive(S);
  await assertSucceeds(setDoc(doc(db(S), 'attempts', aidOf(S)), attempt(S)));
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S)), attempt(S)), '同一 ID 重送＝覆寫，拒絕');
  await assertFails(setDoc(doc(db(S), 'attempts', aidOf(S, 'other')), attempt(S)), '文件 ID 與 attemptId 不一致');
  await assertSucceeds(setDoc(doc(db(S), 'reports', `${S}_R1`), report(S)));
  await assertFails(setDoc(doc(db(S), 'reports', `${S}_R1`), report(S, { message: '第二次' })), '同一回報代碼重送，拒絕');
  let n = -1; await env.withSecurityRulesDisabled(async (ctx) => { n = (await getDocs(collection(ctx.firestore(), 'reports'))).size; });
  if (n !== 1) throw new Error('回報筆數應為 1，實際 ' + n);
});
test('補充9 程式實際使用的查詢條件都與規則相容（學生與教師各一）', async () => {
  await setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S));
  await approve(T, S, 7);
  await setDoc(doc(db(S), 'attempts', aidOf(S)), attempt(S));
  await setDoc(doc(db(S), 'learningProgress', S), progress(S));
  await setDoc(doc(db(S), 'reports', `${S}_R1`), report(S));
  await setDoc(doc(db(T), 'reports', `${S}_R1`, 'responses', 'x1'), { message: '回覆', by: T, at: serverTimestamp() });
  await setDoc(doc(db(T), 'auditLogs', 'a1'), { actorUid: T, action: 'x', classId: CLASS, target: 't', detail: {}, at: serverTimestamp() });
  // 與 src/cloud/firebase.ts 相同的查詢
  const fs = db(S), ft = db(T);
  await assertSucceeds(getDocs(query(collection(fs, 'reports'), where('uid', '==', S), orderBy('createdAt', 'desc'), limit(50))));
  await assertSucceeds(getDocs(query(collection(fs, 'reports', `${S}_R1`, 'responses'), orderBy('at', 'asc'), limit(20))));
  await assertSucceeds(getDoc(doc(fs, 'joinCodes', CODE)));
  await assertSucceeds(getDoc(doc(fs, 'playerSaves', S)).catch(() => { throw new Error('讀不存在的自己存檔也應允許'); }));
  await assertSucceeds(getDocs(query(collection(ft, 'classes'), where('teacherUids', 'array-contains', T))));
  await assertSucceeds(getDocs(query(collection(ft, 'memberships'), where('classId', '==', CLASS), limit(200))));
  await assertSucceeds(getDocs(query(collection(ft, 'learningProgress'), where('classId', '==', CLASS), limit(200))));
  await assertSucceeds(getDocs(query(collection(ft, 'attempts'), where('classId', '==', CLASS), orderBy('serverTime', 'desc'), limit(500))));
  await assertSucceeds(getDocs(query(collection(ft, 'attempts'), where('classId', '==', CLASS), where('uid', '==', S), orderBy('serverTime', 'desc'), limit(500))));
  await assertSucceeds(getDocs(query(collection(ft, 'reports'), where('classId', '==', CLASS), orderBy('createdAt', 'desc'), limit(200))));
  await assertSucceeds(getDocs(query(collection(ft, 'reports', `${S}_R1`, 'responses'), orderBy('at', 'asc'), limit(20))));
  await assertSucceeds(getDoc(doc(ft, 'teacherRoles', T)));
  await assertSucceeds(getDocs(query(collection(ft, 'auditLogs'), where('actorUid', '==', T))));
  // 學生用教師的查詢 → 拒絕
  await assertFails(getDocs(query(collection(fs, 'memberships'), where('classId', '==', CLASS), limit(200))));
  await assertFails(getDocs(query(collection(fs, 'learningProgress'), where('classId', '==', CLASS), limit(200))));
  await assertFails(getDocs(query(collection(fs, 'attempts'), where('classId', '==', CLASS), orderBy('serverTime', 'desc'), limit(500))));
});
test('補充10 座號佔用與核准一致：沒有佔座號不能核准、同座號不能核准第二人、不能單獨佔座號', async () => {
  await setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S));
  await setDoc(doc(db(S2), 'memberships', `${CLASS}_${S2}`), joinReq(S2, { realName: '李小華' }));
  await assertFails(updateDoc(doc(db(T), 'memberships', `${CLASS}_${S}`), { status: 'active', reviewedBy: T, reviewedAt: serverTimestamp() }), '只改狀態、沒佔座號');
  await assertFails(setDoc(doc(db(T), 'classes', CLASS, 'seats', '7'), { uid: S, membershipId: `${CLASS}_${S}`, at: serverTimestamp() }), '成員尚未核准就佔座號');
  await assertSucceeds(approve(T, S, 7));
  await assertFails(approve(T, S2, 7), '同座號第二人');
  await assertSucceeds(approve(T, S2, 8));
  // 更正已核准學生的座號：同一筆交易釋放舊座號、佔用新座號
  const f = db(T); const b = writeBatch(f);
  b.update(doc(f, 'memberships', `${CLASS}_${S}`), { seatNo: 8, reviewedBy: T, reviewedAt: serverTimestamp() });
  b.delete(doc(f, 'classes', CLASS, 'seats', '7'));
  b.set(doc(f, 'classes', CLASS, 'seats', '8'), { uid: S, membershipId: `${CLASS}_${S}`, at: serverTimestamp() });
  await assertFails(b.commit(), '改到別人已佔的座號');
  await assertFails(setDoc(doc(db(T), 'classes', CLASS, 'seats', '20'), { uid: S, membershipId: `${CLASS}_${S}`, at: serverTimestamp() }), '座號與成員資料不符');
});
test('補充11 學生無法存取私人題庫、審核資料或任何未列出的集合', async () => {
  await makeActive(S);
  for (const c of ['questions', 'reviewQuestions', 'review', 'approvals', 'overlay', 'gameOnlyQuestions', 'privateBank', 'chatgptPack', 'config'])
    { await assertFails(getDoc(doc(db(S), c, 'x')), c); await assertFails(getDocs(collection(db(S), c)), c + ' list'); await assertFails(setDoc(doc(db(S), c, 'x'), { a: 1 }), c + ' write'); }
  await assertFails(getDocs(collection(db(T), 'approvals')), '教師也不能（題庫不在 Firestore）');
});
test('補充12 教師權限停用後，立即失去所有教師操作與讀取權', async () => {
  await setDoc(doc(db(S), 'memberships', `${CLASS}_${S}`), joinReq(S));
  await env.withSecurityRulesDisabled(async (ctx) => updateDoc(doc(ctx.firestore(), 'teacherRoles', T), { active: false }));
  await assertFails(getDoc(doc(db(T), 'classes', CLASS)));
  await assertFails(getDocs(query(collection(db(T), 'memberships'), where('classId', '==', CLASS))));
  await assertFails(approve(T, S, 7));
  await assertFails(setDoc(doc(db(T), 'joinCodes', 'NEWCODE99'), { classId: CLASS, className: 'x', schoolYear: 115, semester: 1, active: true, createdBy: T, createdAt: serverTimestamp(), expiresAt: null }));
  await assertFails(setDoc(doc(db(T), 'auditLogs', 'a9'), { actorUid: T, action: 'x', classId: CLASS, target: 't', detail: {}, at: serverTimestamp() }));
  await assertSucceeds(getDoc(doc(db(T), 'teacherRoles', T)), '仍可讀自己的角色文件（畫面才能顯示「已停用」）');
});

// ===== MVP-05.0.1 Windows 實測後補強（2026-11-28：發現讀取「尚不存在的自己成員文件」被拒，學生無法加入班級） =====
test('補充13 學生可讀取尚不存在的自己成員文件（加入前檢查）；不能讀他人的（存在或不存在）', async () => {
  await assertSucceeds(getDoc(doc(db(S), 'memberships', `${CLASS}_${S}`)), '尚未申請時讀自己的');
  await assertFails(getDoc(doc(db(S), 'memberships', `${CLASS}_${S2}`)), '讀他人不存在的');
  await setDoc(doc(db(S2), 'memberships', `${CLASS}_${S2}`), joinReq(S2));
  await assertFails(getDoc(doc(db(S), 'memberships', `${CLASS}_${S2}`)), '讀他人已存在的');
  await assertSucceeds(getDoc(doc(db(T), 'memberships', `${CLASS}_${S2}`)), '該班教師可讀');
  await assertFails(getDoc(doc(db(T2), 'memberships', `${CLASS}_${S2}`)), '他班教師不可讀');
  await assertFails(getDoc(doc(db(T2), 'memberships', `${CLASS}_nobody`)), '教師讀不存在的他人文件');
});
