# FIRESTORE_DATA_MODEL — 資料模型、關聯、索引、權限

版本：0.5.0（MVP-05）｜日期：2026-11-28｜規則檔：`firebase/firestore.rules`｜索引：`firebase/firestore.indexes.json`

原則：**預設全部拒絕**；每個集合只開放最小必要權限；題庫**不上傳** Firestore。

## 關聯圖

```
teacherRoles/{uid} ──(UID)── 教師
classes/{classId} ─┬─ seats/{seatNo}            （防止同班座號重複）
                   └─ teacherUids[] ── 教師 UID
joinCodes/{code} ──► classId
memberships/{classId}_{uid} ──► classes、users
users/{uid}                     （學生個人基本設定）
playerSaves/{uid} ── backups/{id}
attempts/{uid}_{attemptId} ──► classId、questionId@revision#contentHash
learningProgress/{uid} ──► classId
reports/{reportId} ── responses/{id}
auditLogs/{id}
compensations/{id}               （預留，用戶端全拒）
```

## 集合與欄位

| 集合 | 主要欄位 | 誰能讀 | 誰能寫 |
|---|---|---|---|
| `teacherRoles/{uid}` | role（teacher／admin）、active、email（備註） | 本人 get | **無**（只能在主控台建立） |
| `users/{uid}` | nickname、characterId、activeClassId、privacyAckAt、createdAt、lastLoginAt、appVersion | 本人 | 本人（固定欄位，不能夾帶 role） |
| `classes/{classId}` | name、schoolYear、semester、teacherUids[]、archived、joinCode、createdBy、createdAt、updatedAt | 該班教師 | 教師建立（teacherUids 必須只有自己）；一般教師只能改 name／schoolYear／semester／archived／joinCode／updatedAt |
| `classes/{id}/seats/{seatNo}` | uid、membershipId | 該班教師 | 該班教師新增／刪除，不能改 |
| `joinCodes/{code}` | classId、className、schoolYear、semester、active、createdBy | 已登入者**用代碼 get**（不能 list） | 該班教師；代碼格式 `^[A-Z0-9]{8,16}$` |
| `memberships/{classId}_{uid}` | uid、classId、code、seatNo、realName、nickname、status（pending／active／rejected／removed）、requestedAt、reviewedBy、reviewedAt、teacherNote | 本人、該班教師 | 學生：用有效代碼建立 pending；pending／rejected 時可修改申請內容。教師：status、seatNo、realName、審核欄位 |
| `playerSaves/{uid}` | uid、rev、schemaVersion、appVersion、deviceId、data（精簡存檔）、updatedAt | 本人 | 本人；建立時 rev=1，更新時 rev 必須＝舊值＋1，updatedAt＝伺服器時間 |
| `playerSaves/{uid}/backups/{id}` | reason、rev、data、at | 本人 | 本人只能新增（衝突時保留另一份） |
| `attempts/{uid}_{attemptId}` | 見下表 | 本人、該班教師 | 本人**只能新增**；必須是該班正式成員；poolKind='official'；trust='client'；欄位固定 |
| `learningProgress/{uid}` | uid、classId、nickname、seasonId、summary、appVersion、updatedAt | 本人、該班教師 | 本人（正式成員） |
| `reports/{id}` | uid、classId、category（8 類）、message、context、status、nickname、appVersion、createdAt、teacherNote、needsCompensation、erratumProposal、handledBy、updatedAt | 本人、該班教師 | 學生建立（status 必須 pending）；只有該班教師能改審核欄位 |
| `reports/{id}/responses/{id}` | message、by、at | 本人、該班教師 | 該班教師新增 |
| `auditLogs/{id}` | actorUid、action、classId、target、detail、at | 本人（教師）、admin | 教師新增本人紀錄；不能改刪 |
| `compensations/{id}` | （預留） | 無 | 無 |

### attempts 欄位（作答事件）

| 欄位 | 說明 |
|---|---|
| id | `${uid}_${attemptId}`，決定性 ID → 重送不會重複 |
| questionId、revision、contentHash | 題目 ID＋版本＋內容指紋（修正後的題目統計分開） |
| answer | `{kind:'option', optionId}`（**實際選項 ID**，不是畫面位置）或數值題 `{kind:'numeric', raw}` |
| displayOrder | 學生畫面上的選項順序（選項 ID 陣列） |
| correct、firstAttempt | 是否答對、是否第一次作答此題 |
| context | normal／guardian／repair／final |
| timeMs | 題目出現到送出的毫秒數 |
| heartsBefore、heartsAfter | 作答前後愛心 |
| chapter、nodeId、conceptTags | 知識點分析用 |
| encounterId、attemptId、seasonId、classId | 關聯 |
| appVersion、clientTime、serverTime | serverTime 由伺服器填 |
| poolKind='official'、trust='client' | 只記正式題；標示為用戶端判定的練習紀錄 |

## 索引（firestore.indexes.json）

| 集合 | 欄位 | 用途 |
|---|---|---|
| attempts | classId ↑、serverTime ↓ | 教師讀全班作答（分頁 500 筆） |
| attempts | uid ↑、serverTime ↓ | 學生自己的紀錄 |
| attempts | classId ↑、uid ↑、serverTime ↓ | 教師看個別學生 |
| memberships | classId ↑、status ↑ | 班級名單 |
| reports | classId ↑、createdAt ↓ | 回報中心 |
| reports | uid ↑、createdAt ↓ | 我的回報 |
| auditLogs | actorUid ↑、at ↓ | 教師操作紀錄 |

## 規則中需要 Emulator 確認的細節

- `classes` 的 list 查詢使用 `teacherUids array-contains me`：規則要求查詢條件能證明只取自己的班級，需實測。
- 規則中的 `get()` 每次會計 1 次讀取（同一請求內同一文件只算一次），已計入用量估算。
