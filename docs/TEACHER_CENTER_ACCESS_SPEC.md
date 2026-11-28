# TEACHER_CENTER_ACCESS_SPEC — 教師管理中心正式存取規格（MVP-05.0.1）

日期：2026-11-28｜狀態：已實作於建置流程，**尚未發布**（發布需教師另行決定）

## 1. 結論（最精簡方案）

教師管理中心與學生遊戲放在**同一個 GitHub Pages 網站**，固定網址：

| 用途 | 網址（未來） |
|---|---|
| 學生遊戲 | `https://jhujhu-gu.github.io/econoria/` |
| **教師管理中心** | **`https://jhujhu-gu.github.io/econoria/teacher.html`** |

不另建網站、不另建儲存庫、不需要伺服器。公開建置（`npm run build`）現在會保留 `teacher.html` 與 `app/teacher-*.js`。

## 2. 為什麼學生知道網址也沒用

| 層級 | 做法 | 是否是安全機制 |
|---|---|---|
| 1. Google 登入 | 未登入看不到任何資料 | 是（身分） |
| 2. 角色 | 只認 Firestore `teacherRoles/{UID}`（`active: true`、role 為 teacher 或 admin）；此集合**用戶端永遠不能寫** | 是 |
| 3. 安全規則 | 每一筆讀寫都由 firestore.rules 在伺服器端檢查：教師只能存取 `teacherUids` 包含自己的班級；學生只能碰自己的資料 | **是（真正的防線）** |
| 4. 畫面 | 沒有角色的人只看到「尚未開通教師權限」與自己的 UID | 否（只是方便） |
| 5. noindex | `<meta name="robots" content="noindex,nofollow">` | **否**（只是不被搜尋到） |

不使用：`?teacher=1`、隱藏網址、localStorage、Email 字串、學校網域。學生即使改瀏覽器程式碼，送出的請求仍會被規則拒絕（見 RULES_TEST_REPORT 補充 3、5、12）。

## 3. 教師管理中心「不含」的東西

- 不含任何私人候選題、審閱題、教師測試題、核准資料。它只讀取公開版本來就有的已發布題目檔（目前 0 題），用來顯示題目名稱。
- 公開檢查 `check-public.mjs` 會檢查教師中心程式不夾帶題庫內容；`public-cloud.mjs` E2E 驗證公開版 teacher.html 不接受模擬雲端參數。
- 私人題庫審核工具（`07_題庫與出題系統\遊戲專用題庫\MVP-04.x_審核中心`）是**另一個本機工具**，不在網站上，也不會部署。

## 4. 兩種建置的差異

| 項目 | 公開版（學生＋教師中心） | 教師測試版（本機） |
|---|---|---|
| 指令 | `npm run build` | `npm run build:teacher` |
| teacher.html | 有（只能真實 Firebase） | 有（另可用 `?cloud=mock` 模擬雲端） |
| 教師測試題、合成驗收題 | 無 | 有（`?teacher=1`、`?synthetic=1`） |
| 私人審閱題 | 無 | 無（只在本機伺服器提供） |
| cloud.json | 正式參數＋enabled（發布時由教師決定） | 驗收用 |

## 5. 教師日常操作
1. 開啟 `https://jhujhu-gu.github.io/econoria/teacher.html`（建議加入書籤）。
2. 「使用 Google 帳號登入」→ 選 zygu@clvsc.tyc.edu.tw。
3. 若被瀏覽器擋彈出視窗：網址列右側允許彈出式視窗後再按一次。

## 6. 新增其他教師
該教師先登入一次 teacher.html 取得 UID → 管理者在 Firestore 新增 `teacherRoles/{該 UID}`：`role: "teacher"`、`active: true`。該教師建立自己的班級；目前一班只有建立者一位授課教師（admin 才能修改 teacherUids）。
