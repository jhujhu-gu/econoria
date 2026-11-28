# FIREBASE_SETUP_CHECKLIST — Firebase 設定清單（MVP-05.0.1 更新）

日期：2026-11-28｜沿用既有專案 **econoria**（Spark、Firestore asia-east1）與 GitHub 儲存庫 **jhujhu-gu/econoria**。**不新建專案、不改方案。**
每一步的詳細點選路徑、確認方式、回復方法：見 **TEACHER_ACTION_CHECKLIST.md**（本檔是總覽）。

## 0. 順序與關卡

```
T1 Windows 驗證（Vite＋31 項規則＋12 項 Emulator 整合）──全部通過──┐
T2 核對專案／方案　T3 Google 登入　T4 授權網域　T5 公開參數　T6 查看現有規則 │
                                                                    ▼
                              T7 部署索引 → 【老師確認】→ T8 部署規則 → T9 teacherRoles → T10 真實驗收
                                                                    ▼
                                         【老師另行決定】cloud.json enabled＝true → 發布 GitHub Pages
```

## 1. 需要的 Web SDK 公開參數（一次給齊，見 T5）

| 欄位 | 必要 | 說明 |
|---|---|---|
| apiKey | ✅ | 網頁用的公開識別碼，不是密碼 |
| authDomain | ✅ | 通常 `econoria.firebaseapp.com` |
| projectId | ✅ | 通常 `econoria` |
| appId | ✅ | `1:…:web:…` |
| messagingSenderId、storageBucket、measurementId | ❌ | 本專案不用 |

服務帳戶金鑰（JSON 私鑰）、Firebase CLI 權杖：**完全不需要，也不要放進任何檔案或對話**。程式不讀取 `firebase-config.txt`。

## 2. 登入方式的技術決定
- 網站在 GitHub Pages（`jhujhu-gu.github.io`），與 Firebase 登入網域（`econoria.firebaseapp.com`）不同。Firebase 官方說明：瀏覽器封鎖第三方儲存（Safari 16.1+、Firefox 109+、Chrome M115+）後，非 Firebase Hosting 的網站必須改用其他方式，**彈出視窗（signInWithPopup）是其中之一**。
- 因此：GitHub Pages 上**一律使用彈出視窗**；「整頁登入（redirect）」只在網域相同時（本機 Emulator）才使用。被擋時請學生允許彈出式視窗。
- LINE／FB／IG 內建瀏覽器：Google 不允許登入，畫面提示改用 Chrome／Safari。
- Firebase SDK 由 www.gstatic.com 載入；被學校網路或擋廣告外掛封鎖時，畫面顯示中文說明，不會卡住。

## 3. 本機驗證指令（T1 的批次檔會自動執行）
```
npm install            （第一次；之後有 package-lock.json 就用 npm ci）
npm run typecheck
npm run validate:data
npm test               （71 項單元測試）
npm run build:teacher  （Vite 教師測試版）
npm run build          （Vite 公開版＋公開檢查）
npm run test:rules     （31 項安全規則，Firestore Emulator，專案 demo-econoria）
npm run test:emulator  （12 項整合測試，Auth＋Firestore Emulator）
```
`demo-econoria` 是 Emulator 專用的假專案 ID，不會連到正式 Firebase。

## 4. 部署（只部署 Firestore 規則與索引；GitHub Pages 另行決定）
```
npx firebase login
npx firebase deploy --only firestore:indexes --project econoria    （T7）
npx firebase deploy --only firestore:rules --project econoria      （T8，須先通過 31 項並經老師確認）
```
回復：Firestore →「規則」→ 規則記錄 → 還原舊版。

## 5. 教師角色（T9）
`teacherRoles/{UID}`：`role`（string）＝`admin` 或 `teacher`、`active`（boolean）＝`true`、`email`（string，備註）。只能在主控台建立；停用＝`active: false`。

## 6. 正式啟用前（老師另行決定，本次不做）
- [ ] T10 驗收全部通過
- [ ] `public/data/config/cloud.json`：`enabled: true`、填入 §1 參數、`allowPlayWhilePending: false`、`allowGuestImport: false`
- [ ] `npm run build` 通過公開檢查 → 發布 GitHub Pages
- [ ] 學生題庫逐題核准後才發布（目前 0 題）

## 7. 費用
Spark 超過每日額度不扣款，當天後續寫入失敗（學生端「離線暫存」，隔天自動上傳）。用量估算見 FIREBASE_USAGE_ESTIMATE.md。**不要**綁卡升級 Blaze，除非老師另行決定並設定預算警示。

## 8. 讓雲端測試資料與正式資料分開
- 驗收班級命名「【測試】…」，只用測試帳號；合成驗收題 ID 都以 `SYN-` 開頭（教師測試版 `?synthetic=1` 才有）。
- 教師測試（`?teacher=1`）與審閱（`?review=1`）模式完全不連雲端。

## 9. 學期結束的資料清除
（教師管理中心刻意**不提供**一鍵刪除。）
1. 教師管理中心 → 資料匯出：下載班級總覽 CSV、作答紀錄 CSV，存放在學校帳號雲端硬碟。
2. 班級管理 →「封存班級」。
3. 需要刪除時，在 Firestore 主控台依序刪除：該班 `attempts`（依 classId 篩選）、`learningProgress`、`reports`（含 responses）、`memberships`、`classes/{id}`（含 seats）、`joinCodes`；學生 `playerSaves`、`users` 視需要。
4. Authentication → 使用者：刪除畢業學生或測試帳號。
5. 另記一筆刪除紀錄（日期、範圍、執行者）。
