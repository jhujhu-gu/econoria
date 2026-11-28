# 艾可諾亞：經濟喵險物語｜ECONORIA — A Feline Economics Adventure

技術型高中商管群經濟學練習 RPG（手機優先網頁）。目前為 **MVP-03：正式世界觀命名＋愛心制戰鬥＋CH04 候選題庫整合**（第一季「齒輪工坊」可玩）。顯示名稱集中於 `public/data/lexicon.json`。

- 前端：Vite + TypeScript（無框架、hash 路由），GitHub Pages base `/econoria/`
- 存檔：訪客 localStorage（版本化、可遷移）。**不連 Firebase**；Firestore 維持 deny-all。
- 題目：`public/data/` JSON。測試題只在教師測試模式（`?teacher=1`）出現；主題庫題需教師逐題核准後才會進入學生端。

## 需求

Node.js **22.18 以上**（單元測試與轉換工具直接執行 `.ts`）、Python 3 + Pillow（只有重建素材時需要）。

## 指令

```bash
npm install                 # 安裝 vite / typescript / esbuild / playwright
npm run dev                 # 開發伺服器 http://localhost:5173/econoria/
npm run dev:review          # 開發 + 教師審閱模式，開 http://localhost:5173/econoria/?review=1
npm run build               # 公開（學生）版：型別檢查 → vite build → 移除示範題與私題 → 嚴格公開檢查
npm run build:teacher       # 教師測試版（保留 CH04 示範題，只在 ?teacher=1 載入；不可公開部署）
npm run build:esbuild       # 備用建置（無 Vite 時；公開版）；build:esbuild:teacher 為教師版
npm run preview             # 預覽 dist（或 npm run serve:dist，路徑同 Pages）
npm test                    # 單元測試（node:test）
npm run test:e2e            # E2E（先 build；需 Chrome，CHROME_PATH 可指定）
npm run validate:data       # 驗證題庫、賽季、素材引用
```

## 教師本機試玩（Windows，免安裝）

教師測試版（`05_程式與版本備份/ECONORIA_MVP-04_教師測試版.zip`，解壓後）：

- 雙擊 `START-teacher-test.bat` → 瀏覽器開啟 `http://localhost:8765/econoria/?teacher=1`（含 CH04 測試題）
- 雙擊 `START-review-mode.bat` → `?review=1`（第一季 199 題私人候選題，含最終試煉，只在本機）
- 關閉黑色視窗即停止。進度存在該瀏覽器，與學生端分開。

由原始碼產生測試版：`npm run build:esbuild:teacher` 後，把 `dist/` 複製為 `site/`，`private/review/questions/*.json` 複製為 `review/`，再加上 `tools/teacher-test/` 的啟動檔。

## 素材

來源 `04_正式遊戲素材/` 不修改；以下指令只產生網頁副本（WebP、去除 `.png.png`）、對照表與 SHA-256 校驗：

```bash
python3 scripts/build-assets.py "<私人專案>/04_正式遊戲素材" public/assets
```

對照表：`docs/ASSET_MAP.md`、`public/assets/asset-map.json`（180 張：PNG 150、SVG 30；`items/future/` 預留素材不輸出）。

## 題庫整合（主題庫一套，兩端共用）

出題工作台與 `題庫_經濟學上.json` 維持為唯一主題庫；遊戲欄位另存 overlay。

```bash
node scripts/bank/convert-bank.mjs \
  --bank "<私人專案>/07_題庫與出題系統/題庫_經濟學上.json" \
  --overlay "<私人專案>/07_題庫與出題系統/遊戲專用題庫/econoria-overlay.json" \
  --report-out "<私人專案>/07_題庫與出題系統/遊戲專用題庫/報告"
```

ChatGPT 審題包轉換：`scripts/bank/adapt-chatgpt-package.mjs`；補充資料與教師核准合併：`scripts/bank/merge-overlay-patch.mjs`（預設預覽，`--apply` 寫入並備份；`--game-questions` 處理遊戲新增題）；待核准清單：`scripts/bank/build-approval-list.mjs`。協作包：`scripts/bank/build-collab-pack.mjs`。打包好的獨立版工具放在私人專案 `07_題庫與出題系統/題庫轉換工具/`（只需 Node.js 18+）。

輸出：`public/data/questions/chXX.official.json`（僅核准公開題，可部署）、`private/review/questions/`（教師審閱，不部署）、轉換報告與 overlay 範本。規則見 `docs/DATA_CONTRACT.md`。

## 部署到 GitHub Pages（尚未執行，需教師授權）

見 `docs/DEPLOYMENT.md`。重點：教師逐題核准前不發布；`deploy.yml` 只能手動執行並輸入 `PUBLISH-STUDENT`；先用 `verify.yml` 做真正的 Vite 建置驗證。

不得提交：課本 PDF、教師版考卷、學生名冊、主題庫原檔、overlay、審閱檔、服務帳戶 JSON、私鑰。

## 目錄

```
src/            程式（engine 判分/戰鬥/修復/獎勵、store 存檔、data 題庫載入、ui 畫面）
public/data/    世界、賽季、獎勵設定、題目 JSON
public/assets/  核准素材網頁副本
scripts/        素材管線、題庫轉換、建置、公開檢查、資料驗證
tests/          unit（node:test）、e2e（Playwright）
docs/           資料契約、素材對照
```

© 2026 啾啾菇
