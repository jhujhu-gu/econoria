# FIREBASE_VALIDATION_REPORT — Firebase 真實雲端整合驗證報告（MVP-05.0.1）

日期：2026-11-28｜版本 0.5.1-s2（MVP-05.0.1，T1 Windows 驗證後）

> **T1 結論（2026-11-28 21:04，教師家用電腦 Windows 11、Node 24.19.0、Java Temurin 21.0.13、Chrome 158）**
> Vite 正式建置、32 項 Firestore 安全規則測試、12 項 Firebase Emulator 整合測試、Windows 上的遊戲與雲端流程 E2E **全部實際執行並通過**。
> 過程中由 Emulator 抓到 2 個真實程式錯誤並已修正（見 §0）。
> 尚未執行：真實 Google 登入、真實 Firestore 讀寫、iOS／Android 實機（T2～T10，需教師授權）。

## 0. T1 Windows 實測紀錄（三輪）

| 項目 | 第 1 輪 20:35 | 第 2 輪 20:55 | 第 3 輪 21:04（最終） |
|---|---|---|---|
| npm 安裝（產生 package-lock.json） | ✅ | ✅ | ✅ |
| TypeScript 型別檢查 | ✅ | ✅ | ✅ |
| 資料驗證 | ✅ | ✅ | ✅ |
| 單元測試 | ❌ 1 項（測試用 /tmp，Windows 沒有） | ✅ 71/71 | ✅ 71/71 |
| **Vite 教師測試版建置** | ✅ | ✅ | ✅ |
| **Vite 公開版建置＋公開檢查** | ✅ | ✅ | ✅ |
| 遊戲 E2E（Windows Chrome 158） | 28/34（6 項需私人題庫） | 27/28＋6 略過（版面量測太早） | ✅ **28/28**＋6 略過 |
| 模擬雲端 E2E | ✅ 16/16 | ✅ 16/16 | ✅ 16/16 |
| 公開版隔離 E2E | ✅ 7/7 | ✅ 7/7 | ✅ 7/7 |
| **Firestore 安全規則（Emulator）** | ✅ 31/31 | ✅ 32/32 | ✅ **32/32** |
| **Emulator 整合測試（Auth＋Firestore）** | ❌ 4/12（**真實錯誤 1**） | ❌ 11/12（**真實錯誤 2**） | ✅ **12/12** |

「6 項略過」：需要私人審閱題庫與審核中心（private/），驗證工作區刻意不含私人資料；這 6 項在含私人資料的開發環境 34/34 通過。

### Emulator 抓到並已修正的真實錯誤
1. **學生無法加入班級**：加入前程式會讀取「自己的成員文件」確認是否已申請；文件尚不存在時，規則 `resource.data.uid` 取值錯誤而拒絕。→ 規則改為依文件 ID 結尾的 UID 判斷本人（存在或不存在皆可讀自己的；他人的仍拒絕），新增規則測試「補充13」。另預先修正：Firestore 改用 `ignoreUndefinedProperties`，避免存檔中的選填欄位造成整筆寫入被拒。
2. **斷網時顯示「已同步」**：存檔上傳成功但作答紀錄仍在待上傳清單時，狀態錯誤顯示「已同步」。→ 只要有待上傳作答，就顯示「等待同步／離線暫存」。

### 驗證後另外發現並修正（Windows 路徑）
- 公開檢查 `check-public.mjs` 在 Windows 以「/」比對資料夾，反斜線路徑使「題庫檔逐題檢查」被略過（Linux 正常）。→ 已統一路徑。目前公開版 0 題，不影響本次結果；下一次 T1 重跑時會在 Windows 上確認。

### 測試環境限制（據實說明）
- Firestore SDK 的 `disableNetwork` 不會阻擋交易，因此 Emulator 無法模擬「存檔交易在斷網時失敗」；作答紀錄的離線暫存已驗證，存檔部分列入 T10-C1 瀏覽器實測。
- Auth Emulator 使用假的 Google 身分，不等於真實 Google 登入。

## 1. 驗證結果總表（T1 之前的版本，保留供對照）

| 類別 | 結果 | 說明 |
|---|---|---|
| 真正的 Vite 建置 | ❌ **未執行** | `npm view vite` 被拒（無網路），node_modules 沒有 Vite。改由 T1 在 Windows 執行 `npm run build`／`build:teacher`。為讓 Vite 產物能正確辨識教師中心檔案，本次固定了 Vite 輸出命名（`app/[name]-[hash].js`）。 |
| esbuild 備用建置（非正式） | ✅ | 僅供本機測試用；**不是**正式建置結果 |
| TypeScript 型別檢查 | ✅ | `tsc --noEmit` |
| 資料驗證 validate-data | ✅ | |
| 公開檢查 check-public（公開版／教師版） | ✅ 207 檔／213 檔 | 公開版 0 題、無合成驗收題、教師中心不含題庫 |
| 單元測試 | ✅ **71／71** | 原 63＋新增 8（回報去重、省寫入、雲端模式、設定檔、SDK 載入失敗、測試登入僅限 Emulator） |
| 遊戲 E2E | ✅ **34／34** | 未退化 |
| 模擬雲端 E2E（**非 Firebase**） | ✅ **16／16** | 原 13＋新增 3（暫停訪客匯入、移出班級、合成驗收題） |
| 公開版隔離 E2E | ✅ **7／7** | 原 4 項調整（公開版現在含 teacher.html）＋新增 3 |
| Firestore 安全規則測試（31 項） | ❌ **未執行** | 無 firebase-tools／Emulator；測試檔語法檢查通過 |
| Firebase Emulator 整合測試（12 項） | ❌ **未執行** | 同上 |
| 真實 Google 登入 | ❌ **未執行** | 需要 T3～T5、T9（老師登入與設定） |
| 真實 Firestore 讀寫 | ❌ **未執行** | 需要 T7～T10，且規則須先通過 Emulator 測試 |
| Windows 實測 | ❌ **未執行** | 驗證工具已備妥（T1） |
| iOS／Android 實機 | ❌ **未執行** | 列入 T10 驗收表 B10、C7 |

測試紀錄：`test-results/e2e-results.json`、`e2e-cloud-results.json`、`e2e-public-cloud-results.json`；截圖 `test-results/*-8x-*.png`、`*-9x-*.png`。

## 2. 為什麼不用 CI 代替
GitHub 儲存庫 `jhujhu-gu/econoria` 是**公開的**。專案含私人題庫轉換資料、教師測試題、審核工具；依規格不能推上公開儲存庫。若要用 GitHub Actions，必須（a）另建私人儲存庫，或（b）整理出只含規則、測試與合成資料的精簡專案——兩者都需老師同意，且本環境的 GitHub 權杖目前無效。因此採用**老師 Windows 本機一鍵驗證**（不需要任何帳號授權、不碰正式環境）。`.github/workflows/rules-test.yml` 保留供日後私人儲存庫使用（只跑測試，不部署）。

## 3. 本次程式修正（為真實雲端做的準備）

| 項目 | 修正 |
|---|---|
| SDK 載入 | FirebaseBackend 可替換 SDK 載入器（網站：gstatic CDN；Emulator 測試：npm firebase）→ 整合測試跑的是**網站同一份程式碼**。載入失敗顯示中文說明（`sdk-load-failed`）。 |
| 登入 | GitHub Pages 網域≠authDomain → 一律彈出視窗；整頁登入只在網域相同時使用（依 Firebase 官方「封鎖第三方儲存的瀏覽器」說明）。 |
| 離線 | Firestore 離線時寫入會無限等待 → 加 15 秒逾時，顯示「離線暫存」；之後重送，固定 ID 確保不重複。額度用完也視為離線暫存，不遺失。 |
| 回報去重 | 回報 ID 改為 `<uid>_<回報代碼>`，重送／連按只會有一筆；規則同步限制。 |
| 座號一致 | 規則要求核准與佔座號在同一筆交易（程式原本就這樣做；規則現在強制）。 |
| 省寫入 | 戰鬥中不逐題上傳存檔；摘要沒變不寫。寫入約減少 4 成（見 FIREBASE_USAGE_ESTIMATE）。 |
| 教師中心 | 公開版保留 teacher.html（固定網址）；角色需 `active === true` 且 role 為 teacher／admin；載入失敗有中文訊息。 |
| 決策落實 | `allowPlayWhilePending=false`（維持）；`allowGuestImport=false`（正式學生版暫停訪客匯入）；移出班級顯示正確說明。 |
| 驗收題 | 教師測試版 `?synthetic=1` 載入 72 道「合成驗收題」（SYN-，非教學內容），供真實雲端驗收；公開版建置會刪除並由公開檢查把關。 |

## 4. Firebase 設定檢查（依程式與官方文件；尚未在主控台核對）

| 項目 | 檢查結果 | 需要老師 |
|---|---|---|
| cloud.json | 只有公開參數欄位；`enabled: false`；無任何秘密欄位（單元測試把關） | T5 提供 4 個值 |
| Google 登入提供者 | 程式使用 GoogleAuthProvider＋`prompt=select_account` | T3 確認已啟用 |
| 授權網域 | 需要 `jhujhu-gu.github.io`（不含路徑）、`localhost`（驗收） | T4 |
| GitHub Pages `/econoria/` 路徑 | Vite `base: '/econoria/'`；授權網域只看網域不看路徑；teacher.html 在 `/econoria/teacher.html` | — |
| popup／redirect | 見 §3；iOS Safari 的彈出視窗需由點擊直接觸發（程式在點擊後第一個 await 就呼叫 signInWithPopup） | T10 實機確認 |
| Safari／Chrome 跨網域限制 | redirect 不可靠 → 不用；popup 不受第三方儲存封鎖影響 | T10 實機確認 |
| SDK 載入失敗 | 中文錯誤＋不卡住（單元測試） | — |
| 離線與重新連線 | 程式自建本機快取與佇列（不依賴 Firestore 離線快取）；online 事件、pagehide、visibilitychange 觸發同步；Emulator 整合測試 C2 涵蓋 | T1、T10 C1～C2 |

## 5. 下一步
1. 老師執行 T1 → Claude 讀 `validation-logs` 修正直到全部通過。
2. T2～T6 → Claude 產生「雲端驗收版」。
3. 老師確認後 T7～T9 → T10 驗收。
4. 依驗收結果，老師另行決定正式啟用與發布。
