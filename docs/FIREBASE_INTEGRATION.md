# FIREBASE_INTEGRATION — 雲端整合說明（MVP-05，MVP-05.0.1 更新）

版本：0.5.0（MVP-05）｜日期：2026-11-28｜方案假設：Firebase Spark（免費）＋純前端（GitHub Pages）

> ⚠ **誠實聲明**：這次的開發環境沒有網路可以安裝 npm 套件，因此**沒有**實際載入 Firebase SDK、**沒有**執行 Firebase Emulator、**沒有**用 Vite 建置。
> 真實的 Google 登入、Firestore 讀寫、安全規則都**尚未驗證**。介面流程是用「模擬雲端」（MockBackend）測過的，那**不等於** Firebase 整合成功。
> 驗證步驟見 `FIREBASE_SETUP_CHECKLIST.md` 與 `RULES_TEST_REPORT_MVP-05.md`。

## 1. 架構

```
src/cloud/
  types.ts      資料型別、CloudBackend 介面、中文錯誤訊息、App 內建瀏覽器偵測
  firebase.ts   FirebaseBackend：從 www.gstatic.com 動態載入 Web SDK 10.14.1（不打包進程式）
  mock.ts       MockBackend：模擬雲端（存在本機 localStorage），只在教師測試版 ?cloud=mock 使用
  session.ts    CloudSession：登入階段、雲端存檔、衝突、離線佇列、作答事件、登出清除
  progress.ts   學習摘要（給教師總覽，避免教師端讀大量作答紀錄）
  index.ts      chooseCloudMode／setupCloud
src/teacher/    教師管理中心（teacher.html，獨立入口，noindex）
firebase/       firestore.rules、firestore.indexes.json
tests/rules/    安全規則測試（需 Emulator）
```

- 遊戲引擎、題庫、玩法**沒有改動**；雲端只接在「存檔」與「作答完成」兩個出口。
- 唯一的引擎改動：`submit()` 多傳 `displayOrder`（畫面選項順序）與 `timeMs`，完成後呼叫 `onAttempt` 回呼。

## 2. 雲端模式如何決定

| 條件 | 模式 |
|---|---|
| `?teacher=1`（教師測試）或 `?review=1`（審閱） | **off**：測試題與審閱進度永遠不上雲端 |
| 教師測試版＋`?cloud=mock` | mock（模擬雲端，畫面會標示） |
| 教師測試版＋`?cloud=emulator` | Firebase Emulator（本機 9099／8080，專案 demo-econoria） |
| `data/config/cloud.json` enabled=true 且 apiKey／projectId／appId 都有填 | firebase |
| 其他 | off（維持 MVP-04.2 的本機存檔遊戲） |

公開（學生）版建置會把 `season.allowDemoQuestions` 清成 false，所以 `?cloud=mock`／`?cloud=emulator` 在學生版**完全無效**（已用 `tests/e2e/public-cloud.mjs` 驗證）。MVP-05.0.1 起公開版**包含** `teacher.html`（固定網址的教師管理中心，見 TEACHER_CENTER_ACCESS_SPEC.md），它不含任何題庫內容，權限完全由 Google 登入＋teacherRoles＋安全規則控制。

## 3. 初始化參數（只用公開的 Web 參數）

`public/data/config/cloud.json`：

```json
{ "enabled": false, "provider": "firebase", "sdkVersion": "10.14.1",
  "firebase": { "apiKey": "", "authDomain": "", "projectId": "", "appId": "" },
  "emulator": null, "allowGuest": false, "allowPlayWhilePending": false, "syncDebounceMs": 8000 }
```

- 只需要 4 個 **Web SDK 公開初始化參數**（Firebase 主控台 → 專案設定 → 你的應用程式 → 網頁應用程式）。這些參數本來就會出現在網頁原始碼中，不是秘密；安全性來自安全規則。
- **沒有**讀取 `firebase-config.txt`；程式中、報告中、交接包中**沒有**任何服務帳戶私鑰、管理者權杖。
- `check-public.mjs` 會擋下含 `private_key`、`client_secret`、`refresh_token` 的檔案。

## 4. 登入

- Google 登入：一律使用彈出視窗（popup）。整頁轉址（redirect）只在網站網域＝authDomain 時才使用（GitHub Pages 不符合，見 FIREBASE_SETUP_CHECKLIST §2）；被擋時提示允許彈出式視窗。
- SDK 載入失敗（gstatic 被擋）：錯誤代碼 `sdk-load-failed`，顯示中文說明。
- 寫入加 15 秒逾時：離線時顯示「離線暫存」而不是卡住；額度用完（resource-exhausted）也視為離線暫存。
- LINE、Facebook、Instagram 等 App 內建瀏覽器：Google 會拒絕登入，登入頁會先顯示警告，提示從右上角選單「用瀏覽器開啟」（Chrome 或 Safari）。
- 登入保存：`browserLocalPersistence`（同一台裝置下次自動登入）。
- 錯誤訊息全部轉成中文（`friendlyError`）。

## 5. 學生首次登入流程

```
Google 登入 → 資料使用說明（同意） → 輸入班級加入代碼 → 查到班級名稱 → 填座號與姓名 → 送出申請
→ 等待教師核准（不能先玩；allowPlayWhilePending=false） → 核准 → 選角色與暱稱 → 開始遊戲（雲端存檔）
```

再次登入：直接讀雲端存檔。被拒絕：可修改後重新申請。被移出班級：顯示說明，需重新申請。

## 6. 教師權限

- 判斷依據**只有**：登入的 UID ＋ Firestore `teacherRoles/{uid}` 文件（`active: true`，role 為 teacher 或 admin）。
- 這份文件**用戶端完全不能寫**（規則 `allow write: if false`），只能由教師在 Firebase 主控台手動建立。
- 不使用電子郵件字串、學校網域、前端欄位、網址參數或 localStorage 判斷教師身分。
- 沒有角色的帳號開啟 teacher.html 會看到「尚未開通教師權限」與自己的 UID，以及綁定步驟（見 TEACHER_ACTION_CHECKLIST T9）。

## 7. Spark＋純前端做不到、因此**沒有**宣稱的事

| 項目 | 現況 |
|---|---|
| 伺服器端判分 | **沒有**。答對與否由瀏覽器判定，記錄標記 `trust: 'client'`，教師端標示「練習紀錄，非正式成績」 |
| 速率限制／防刷 | **沒有**（需要 Cloud Functions 或 App Check＋付費方案）。規則只擋「偽造他人、非成員、改寫已寫入事件」 |
| 防作弊 | **沒有**。懂技術的學生可以用開發者工具寫入自己的假作答（但不能寫別人的） |
| 喵幣／道具伺服器驗證 | **沒有**。存檔由學生端產生；規則只保證 rev 連續、本人才能寫 |
| 自動補償 | **停用**（compensations 集合用戶端全拒）。回報中心只能勾選「需要補償」作為記錄 |

這些已列入「教師決策事項」。若要正式計分，需要升級 Blaze 方案並加 Cloud Functions 判分（不在本次範圍）。

## 8. 測試狀態一覽（MVP-05 當時；最新狀態見 FIREBASE_VALIDATION_REPORT.md）

| 測試 | 狀態 |
|---|---|
| 單元測試（含 MVP-05 11 項） | ✅ 63/63（Node 22） |
| 既有 E2E（MVP-03～04.2） | ✅ 34/34（未退化） |
| 雲端流程 E2E（模擬雲端） | ✅ 13/13 — **mock，非 Firebase** |
| 公開版雲端隔離 E2E | ✅ 4/4 |
| TypeScript 型別檢查 | ✅ |
| Firestore 安全規則測試（19 項） | ❌ **未執行**（無 Emulator） |
| 真實 Google 登入（popup／redirect／iOS Safari） | ❌ 未執行 |
| Vite 建置 | ❌ 未執行（改用 esbuild 備援建置） |
