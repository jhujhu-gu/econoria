# ECONORIA｜MVP_IMPLEMENTATION_REPORT（MVP-05.0.1 Firebase 真實雲端整合驗證版）

2026-11-28｜版本 0.5.1-s2（T1 驗證後）｜以 MVP-05（0.5.0-s1）為基礎。沒有新增遊戲功能、沒有部署、沒有變更 Firebase 專案或方案、沒有發布學生題庫（仍 0 題）。主題庫 SHA-256 仍為 0354d4b2…；沒有新增或改寫任何教學題目（新增的 72 道「SYN-」是非教學內容的合成驗收題，只在教師測試版加參數才載入）。

> ### ✅ T1 更新（2026-11-28 21:04）
> 老師在家用 Windows 電腦執行驗證工具三輪後**全部通過**：Vite 建置、32 項安全規則（Firestore Emulator）、12 項 Emulator 整合測試、Windows Chrome E2E。
> Emulator 抓到 2 個真實錯誤（學生無法加入班級、斷網時誤顯示已同步），皆已修正並重測通過。詳見 docs/FIREBASE_VALIDATION_REPORT.md §0。
> 仍未執行：真實 Google 登入、真實 Firestore 讀寫、iOS／Android 實機（T2～T10）。

> ### 先前結論（T1 之前，保留）
> Claude 的環境**網路被關閉**、GitHub 權杖無效：**無法**安裝 Vite／firebase-tools／Firebase SDK、**無法**啟動 Emulator、**無法**連線真實 Firebase。
> 因此 **Vite 建置、31 項規則測試、12 項 Emulator 整合測試、真實 Google 登入、真實 Firestore 讀寫、Windows 與手機實測全部未執行**。
> 本次改為：準備好老師 Windows 一鍵驗證工具（不需任何帳號、不碰正式環境）、補強規則與測試、修正程式，並把需要老師的事集中在 **TEACHER_ACTION_CHECKLIST.md**。

## 1. 測試結果（分開列出）

| 類別 | 結果 |
|---|---|
| 真正的 Vite 建置 | ❌ 未執行（無網路）→ T1 |
| 單元測試 | ✅ 71／71（新增 8） |
| 遊戲 E2E | ✅ 34／34 |
| 模擬雲端 E2E（**不是 Firebase**） | ✅ 16／16（新增 3） |
| 公開版隔離 E2E | ✅ 7／7 |
| 型別檢查、資料驗證、公開檢查 | ✅ |
| Firebase Emulator 整合測試（12 項） | ❌ 未執行 → T1 |
| Firestore 安全規則測試（31 項） | ❌ 未執行 → T1 |
| 真實 Google 登入 | ❌ 未執行 → T3～T5、T9、T10 |
| 真實 Firestore 讀寫 | ❌ 未執行 → T7～T10 |
| Windows 實測 | ❌ 未執行 → T1（工具已備妥） |
| iOS／Android 實機 | ❌ 未執行 → T10 B10、C7 |

詳見 `docs/FIREBASE_VALIDATION_REPORT.md`、`docs/RULES_TEST_REPORT.md`。

## 2. 完成項目

1. **Windows 一鍵驗證**（`tools/windows-validation/執行全部驗證.bat`）：Node／Java 檢查 → 安裝套件 → 型別 → 資料 → 單元 → Vite 教師版 → E2E（使用電腦上的 Chrome）→ Vite 公開版＋公開檢查 → 規則測試 → Emulator 整合測試；結果寫入 `validation-logs\<時間>\SUMMARY.txt`，Claude 可從 D 槽直接讀取。
2. **安全規則補強**（只收緊）：座號與核准一致、作答與回報 ID 去重、加入代碼 createdBy、欄位大小限制。
3. **規則測試 31 項**：規格要求的 11 項補充驗證全數寫成測試（另加教師停用）。
4. **Emulator 整合測試 12 項**：跑網站實際的 FirebaseBackend＋CloudSession，涵蓋驗收情境 A、B、C 的程式部分（登入以 Auth Emulator 的假 Google 身分，**不等於**真實 Google 登入）。
5. **真實連線準備**：SDK 載入失敗處理、GitHub Pages 改用彈出視窗登入（依 Firebase 官方第三方儲存說明）、離線寫入逾時、額度用完不遺失。
6. **教師管理中心正式存取**：`https://jhujhu-gu.github.io/econoria/teacher.html`（公開建置保留，不含題庫；權限＝Google 登入＋teacherRoles＋規則）。見 `docs/TEACHER_CENTER_ACCESS_SPEC.md`。
7. **初始教師授權流程**：UID 取得方式、`teacherRoles/{UID}` 欄位（role string admin、active boolean true、email string）、驗證步驟（T9）。
8. **真實雲端驗收流程**：`docs/CLOUD_ACCEPTANCE_RECORD.md`（A 教師 12 項、B 學生 10 項、C 異常 8 項）＋合成驗收題。
9. **免費額度優化**：戰鬥中不逐題上傳存檔、摘要不變不寫 → 寫入約減 4 成；40／100／300 人估算表與替代方案（`docs/FIREBASE_USAGE_ESTIMATE.md`）。300 人密集日仍約 123%，已列警示與不增加費用的做法。
10. **開發決策落實**：審核前不能玩（維持）、正式學生版暫停訪客匯入、教師測試與審閱不上雲端（維持）、回報與回覆功能保留、不做補償／重判／知識偵探。

## 3. 修改的檔案
`src/cloud/{firebase,types,session,mock,index}.ts`、`src/app.ts`、`src/ui/screens/account.ts`、`src/teacher/main.ts`、`firebase/firestore.rules`、`scripts/{make-public-dist,check-public}.mjs`、`vite.config.ts`、`package.json`、`public/data/config/cloud.json`；
新增 `public/data/questions/synthetic.official.json`、`tests/unit/mvp0501.test.ts`、`tests/emulator/cloud-integration.test.mjs`、`tools/windows-validation/*`、文件 5 份；更新 `tests/rules/*`、`tests/e2e/{cloud,public-cloud}.mjs`。

## 4. 需要老師的事
全部集中在 **`docs/TEACHER_ACTION_CHECKLIST.md`**（T1～T10）。最先做 **T1**（Windows 驗證，約 30～40 分鐘，不影響正式環境、無費用）；**T5** 請一次提供 4 個公開參數（apiKey、authDomain、projectId、appId）。

## 5. 據實說明的限制
- 判分、喵幣、道具在學生裝置計算；規則擋得住「冒充他人」「未核准」「改寫已送出紀錄」，擋不住「本人偽造自己的成績或刷寫」。紀錄定位為練習紀錄。
- 沒有速率限制（Spark＋純前端做不到）。
- 公開版主程式仍內含模擬雲端程式碼，但因 `allowDemoQuestions=false` 永遠不會啟用（E2E 驗證）。
