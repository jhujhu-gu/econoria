# TEACHER_ACTION_CHECKLIST — 需要老師親自操作的事項（MVP-05.0.1）

日期：2026-11-28｜只列出 Claude 做不到、必須由老師登入、授權或變更設定的事。
請**依順序**進行；每一項都寫了：為什麼、去哪裡、點哪裡、填什麼、怎麼確認、費用、正式環境影響、失敗怎麼回復。

| 代號 | 事項 | 要花的時間 | 影響正式環境？ | 費用 |
|---|---|---|---|---|
| T1 | ✅ **已完成（2026-11-28）**：Windows 驗證全部通過 | — | 否 | 無 |
| T2 | ✅ 已完成（2026-11-28）：專案 econoria、Spark 方案 | — | 否 | 無 |
| T3 | ✅ 已完成：Google 登入已啟用（唯一登入方式） | — | 否 | 無 |
| T4 | ✅ 已完成：localhost、econoria.firebaseapp.com、econoria.web.app、jhujhu-gu.github.io 均已授權 | — | 否 | 無 |
| T5 | ✅ 已完成：4 個公開參數已提供（06_測試與修改紀錄\MVP-05.0.1\FIREBASE_WEB_PUBLIC_CONFIG.md） | — | 否 | 無 |
| T6 | ✅ 已完成：Firestore (default) 已建立、無任何集合、規則為全部禁止（allow read, write: if false）；老師選擇（甲）在正式專案建立【測試】班級驗收 | — | 否 | 無 |
| T7 | 部署索引：雙擊 tools\firebase-deploy\T7-部署索引.bat | 10 分鐘 | 是（只新增索引） | 無 |
| T8 | 部署安全規則：雙擊 tools\firebase-deploy\T8-部署安全規則.bat（需輸入「部署」確認） | 5 分鐘 | **是** | 無 |
| T9 | 建立教師角色 teacherRoles/{UID} | 10 分鐘 | 是（開通教師權限） | 無 |
| T10 | 真實雲端驗收（合成資料、測試帳號） | 40～60 分鐘 | 是（寫入測試資料） | 無 |

> 全部都在 Spark 免費方案內。**任何一步都不需要綁信用卡或升級 Blaze**；若畫面要求升級，請停下來不要按。

---

## T1　在 Windows 執行驗證工具　✅ 已完成（2026-11-28 21:04，三輪後全部通過）

**為什麼**：Claude 的工作環境沒有網路，無法安裝 Vite、Firebase SDK、firebase-tools，也無法啟動 Firebase Emulator。這些驗證要在老師電腦上跑，結果才算真的。只在本機執行，**不會部署、不會連線正式 Firebase**（使用 Emulator 專用的假專案 `demo-econoria`）。

**先安裝兩個免費軟體（已安裝可略過）**
1. Node.js：開啟 https://nodejs.org/ → 下載「LTS」版（22.x，需 22.18 以上）→ 一路「Next」安裝。
2. Java：開啟 https://adoptium.net/ → 下載「Temurin 21 (LTS)」Windows x64 `.msi` → 安裝時勾選「Set JAVA_HOME」。

**執行**
1. 解壓縮 `D:\ECONORIA 艾可諾亞\05_程式與版本備份\econoria-mvp-05.0.1-source.zip` 到 `D:\ECONORIA 艾可諾亞\05_程式與版本備份\MVP-05.0.1_驗證工作區\`（在 zip 檔上按右鍵 →「解壓縮全部」→ 目的地選上面這個資料夾）。
2. 進入 `MVP-05.0.1_驗證工作區\econoria-mvp-05.0.1-source\tools\windows-validation\`。
3. 雙擊 **`執行全部驗證.bat`**。第一次會下載套件（約 300 MB）與 Firestore 模擬器（約 100 MB）。
   - Windows 防火牆若詢問「Java／Node.js 是否允許存取網路」：選「私人網路」允許即可（模擬器只在本機 127.0.0.1）。
   - 沒有 Google Chrome 或想快一點：改用 `執行驗證_略過瀏覽器測試.bat`。
4. 等黑色視窗出現「驗證結果」與「紀錄資料夾」後，回到 Claude 對話說「**驗證跑完了**」。Claude 會直接讀取 `validation-logs\` 資料夾（不需要複製貼上）。

**怎麼確認成功**：`validation-logs\<時間>\SUMMARY.txt` 每一列都是「通過」。

**費用／正式環境**：無／不影響。

**失敗時**：不用處理，直接告訴 Claude，Claude 會讀紀錄修正後請您再跑一次。若想重來：刪除工作區裡的 `node_modules` 資料夾再雙擊一次。

---

## T2　核對 Firebase 專案與方案（只看，不改）

**為什麼**：確認 Claude 要對接的是既有的 `econoria` 專案、仍是 Spark。
1. 開啟 https://console.firebase.google.com/ ，以 **zygu@clvsc.tyc.edu.tw** 登入。
2. 點專案 **econoria**。
3. 左下角顯示方案名稱：應為 **Spark**（「無費用」）。
4. 左上齒輪 → **專案設定** → 「一般」分頁：記下「專案 ID」（預期為 `econoria`，若有尾碼請一併告訴 Claude）。

**確認成功**：方案＝Spark、專案 ID 已記下。**費用／正式環境**：無／不影響。

---

## T3　確認 Google 登入已啟用

1. 左側選單 **建構（Build）→ Authentication** → 上方「**登入方式（Sign-in method）**」分頁。
2. 清單中「Google」應為「**已啟用**」。若沒有：點「新增登入方式」→ Google → 開啟「啟用」→ 「專案支援電子郵件」選 zygu@clvsc.tyc.edu.tw →「儲存」。

**確認成功**：Google 顯示「已啟用」。
**費用**：無（Spark 的 Google 登入不計費）。
**正式環境**：會允許 Google 帳號登入此專案；但在 T8 規則部署前，網站 cloud.json 仍是 `enabled: false`，學生版不會出現登入。
**回復**：同一頁把 Google 改為「停用」。

---

## T4　授權網域

**為什麼**：Google 登入只允許清單中的網域。
1. Authentication → 「**設定（Settings）**」分頁 → 「**授權網域（Authorized domains）**」。
2. 確認有 `econoria.firebaseapp.com`（預設就有）與 `localhost`（T10 本機驗收用；較新的專案可能沒有預設加入，沒有就按「新增網域」輸入 `localhost`）。
3. 按「新增網域」→ 輸入 **`jhujhu-gu.github.io`**（不要加 https:// 也不要加 /econoria/）→「新增」。

**確認成功**：清單出現 jhujhu-gu.github.io。**費用**：無。
**正式環境**：允許該網址登入。**回復**：點該列的刪除圖示。

> 為什麼不用「整頁登入（redirect）」：GitHub Pages 的網域與 Firebase 登入網域不同，Safari 16.1 以上、Firefox 109 以上、Chrome M115 以上封鎖第三方儲存後，整頁登入會「回到網站卻沒有登入」。因此程式在 GitHub Pages 一律使用**彈出視窗登入**；被擋時提示學生允許彈出式視窗。

---

## T5　提供 Web SDK 公開參數（一次給齊）

**為什麼**：網站要知道連到哪個 Firebase 專案。這 4 個值**本來就會公開出現在網頁原始碼裡，不是密碼**。
⚠ 這不是「服務帳戶金鑰」（Service account 的 JSON 私鑰）——那個**絕對不要**給任何人，本專案也完全用不到。Claude 不會讀取 `firebase-config.txt`。

1. 齒輪 → **專案設定** → 「一般」分頁 → 捲到最下方「**你的應用程式**」→ 選 **ECONORIA Web**（網頁圖示 </>）。
2. 「SDK 設定和配置」選「**設定（Config）**」，會看到一段 `const firebaseConfig = { ... }`。
3. 只需要這 4 行，請直接貼在 Claude 對話中：

| 欄位 | 範例格式（不是真的值） |
|---|---|
| apiKey | `AIzaSy…`（39 字元） |
| authDomain | `econoria.firebaseapp.com` |
| projectId | `econoria` |
| appId | `1:123456789012:web:abc123…` |

（messagingSenderId、storageBucket、measurementId 不需要。）

**Claude 收到後會做**：只在「雲端驗收版」（本機 localhost 使用的教師版）填入參數並啟用雲端；**公開學生版的 cloud.json 仍維持 `enabled: false`**，不會發布。
**確認成功**：Claude 回覆已填入。**費用／正式環境**：無／不影響。
**建議（選做，可之後再做）**：Google Cloud 主控台 → API 和服務 → 憑證 → 這個 API 金鑰 →「應用程式限制：網站」加入 `https://jhujhu-gu.github.io/*`、`http://localhost:*`，降低金鑰被他站濫用（不影響安全規則）。

---

## T6　查看目前的 Firestore 規則與資料（只看），決定測試資料隔離

1. 左側 **建構 → Firestore Database** → 確認資料庫位置為 **asia-east1**。
2. 「**資料**」分頁：目前是否有任何集合？（有的話請告訴 Claude 集合名稱，不要截圖學生資料。）
3. 「**規則**」分頁：看第一段規則是哪一種：
   - `allow read, write: if false;` → 鎖定狀態（安全）。
   - `allow read, write: if request.time < timestamp.date(...)` → **測試模式**：到期前任何人都能讀寫，**有風險**，請告訴 Claude。
4. 請在下列二選一，回覆 Claude：
   - **(甲) 推薦**：用同一個正式專案，但只建立名稱為「【測試】合成驗收班」的班級、使用 2～3 個測試用 Google 帳號；驗收後依 FIREBASE_SETUP_CHECKLIST §9 刪除。
   - **(乙)** 另建一個免費 Spark 專案（例如 econoria-test）專門驗收，完全不碰正式資料。（本次規格要求不新建專案，因此需老師明確同意才做。）

**費用／正式環境**：無／不影響（只看）。

---

## T7　部署索引（T1 全部通過後）

**為什麼**：教師中心的作答紀錄、回報列表需要複合索引，否則會出現「缺少索引」錯誤。索引不改變任何人的權限。
在 T1 的工作區資料夾，按住 Shift＋右鍵 →「在這裡開啟 PowerShell 視窗」，依序輸入：
```
npx firebase login
npx firebase deploy --only firestore:indexes --project econoria
```
（第一行會開瀏覽器，請用 zygu@clvsc.tyc.edu.tw 登入並允許 Firebase CLI。）
**確認成功**：Firestore → 「**索引**」分頁出現 7 個複合索引，狀態從「建構中」變「已啟用」。
**費用**：無（索引儲存很小）。**正式環境**：只新增索引。
**回復**：索引分頁中逐一刪除。
⚠ 指令若詢問「是否刪除不在檔案中的索引」，請回答 **N**。

---

## T8　部署安全規則（T1 的 31 項規則測試全部通過、老師確認後）

**為什麼**：規則是唯一真正的權限防線（學生知道網址也讀不到別人的資料）。
```
npx firebase deploy --only firestore:rules --project econoria
```
**確認成功**：Firestore →「規則」分頁顯示 `ECONORIA Firestore 安全規則（MVP-05.0.1…`，「規則遊樂場」選「get」、路徑 `playerSaves/someone`、不勾驗證 → 執行 → 顯示「**已拒絕**」。
**費用**：無。**正式環境**：**是**——取代目前的規則。若 T6 看到的是「測試模式」，部署後會變安全；若已有其他系統依賴這個資料庫，會被擋（請先在 T6 告訴 Claude）。
**回復**：規則分頁左側「**規則記錄（歷史）**」→ 選部署前的版本 →「還原」。

---

## T9　建立教師角色（初始教師授權）

**為什麼**：教師權限只認 Firestore 中 `teacherRoles/{UID}` 這份文件；網頁、Email、學校網域都不能自行開通。Claude 不會、也不能虛構 UID。

1. 先取得 UID（擇一）：
   - 用 T10 的教師驗收網址開啟 `teacher.html` → 按「使用 Google 帳號登入」（zygu@clvsc.tyc.edu.tw）→ 畫面顯示「尚未開通教師權限」與 **UID** → 複製。
   - 或 Authentication →「使用者」分頁 → 找 zygu@clvsc.tyc.edu.tw →「使用者 UID」欄 → 複製。
2. Firestore →「資料」→「**+ 新增集合**」→ 集合 ID 輸入 **`teacherRoles`** →「下一步」。
3. 「文件 ID」貼上 **UID**（不要用「自動產生 ID」）。新增欄位：

| 欄位名稱 | 類型 | 值 |
|---|---|---|
| `role` | string | `admin` |
| `active` | boolean | `true` |
| `email` | string | `zygu@clvsc.tyc.edu.tw`（只是備註，程式不用它判斷） |

4. 按「儲存」。
5. 回到 teacher.html 重新整理 → 進入教師管理中心。
6. 用**另一個**（學生測試）Google 帳號開啟 teacher.html → 應看到「尚未開通教師權限」。

**確認成功**：第 5、6 步都如預期。**費用**：無。**正式環境**：開通此帳號的教師權限。
**回復／停用**：把 `active` 改成 `false`（立即失效，不必刪文件）。
⚠ 不要把其他老師或學校網域「全部」加入；每位教師各自一份文件，role 用 `teacher`。

---

## T10　真實雲端驗收（合成資料、測試帳號）

**前置**：T1～T9 完成；需要 2 個學生測試帳號（可用老師的個人 Gmail 等，**不要用真實學生帳號**）。
1. 解壓縮 Claude 在 T5 之後提供的「ECONORIA_MVP-05.0.1_雲端驗收版.zip」，雙擊 `START-cloud-acceptance.bat`（會在 http://localhost:8765 開啟學生頁與教師管理中心；localhost 已在 T4 加入授權網域）。
2. 依 `docs/CLOUD_ACCEPTANCE_RECORD.md` 的 A（教師端）、B（學生端）、C（異常）逐項操作並勾選，照片／截圖請避開個資。
3. 學生端網址帶有 `?synthetic=1`：只會出現「合成驗收題（SYN-…）」，不是教學題，也不會出現私人題庫或教師測試題。
4. 完成後把勾好的紀錄放回 `06_測試與修改紀錄\MVP-05.0.1\`，告訴 Claude。

**費用**：無（一次驗收約 300 次讀寫，遠低於每日 5 萬讀／2 萬寫）。
**正式環境**：會在正式資料庫寫入「【測試】合成驗收班」的資料。**回復**：依 FIREBASE_SETUP_CHECKLIST §9 刪除該班資料與測試帳號。

---

## 以後才需要老師決定的事（本次不做）
- 何時把 cloud.json 改成 `enabled: true` 並正式發布 GitHub Pages。
- 學生題庫逐題核准後發布。
- 每日 300 人以上使用時，是否採用「每場戰鬥合併成一筆作答紀錄」以節省寫入（見 FIREBASE_USAGE_ESTIMATE）。
