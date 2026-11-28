# ECONORIA 建置與部署說明（MVP-04）

> **在教師完成逐題核准以前，不發布到公開網站。** 公開版只能包含教師核准題（status=published，且有 publishCategory、reviewedBy、reviewedAt）。部署目標、帳號與權限由教師確認。

## 1. 兩種建置

| 指令 | 用途 | 內容 |
|---|---|---|
| `npm run build` | **公開（學生）版** | tsc → vite build → `make-public-dist.mjs`（移除示範題、未發布題、source map、教師檔案；season 改成 allowDemoQuestions=false、移除 reviewQuestionFiles）→ `check-public.mjs --profile public`（嚴格檢查） |
| `npm run build:teacher` | 教師測試版 | 保留 CH04 示範題（只在 `?teacher=1` 載入）。**不可部署到公開網站** |
| `npm run build:esbuild` / `build:esbuild:teacher` | 無法安裝 Vite 時的備用建置 | 產物等效；**不等於 Vite 驗證** |

公開版的效果：就算在網址加 `?teacher=1` 或 `?review=1`，也取不到任何測試題或私題，因為那些檔案根本不在 dist 裡。

審閱題（`private/review/questions`）永遠不進 dist；只有本機 `serve-dist.mjs --review` 或 `npm run dev:review` 會提供。

## 2. 真正的 Vite 驗證（本次環境無法執行，請在有網路的電腦或 GitHub Actions 執行）

```bash
npm install            # 第一次（會產生 package-lock.json，請一起提交）
# 之後：npm ci
npm test               # 單元測試（node --test，Node 22.18 以上）
npm run validate:data
npm run build          # 公開版：tsc + vite build + 清理 + 嚴格檢查
npx playwright install chromium
npm run build:teacher && npm run test:e2e   # E2E 以教師版執行
```

GitHub Actions：
- `verify.yml`：手動或 PR 時執行 npm ci／npm install → test → validate → `npm run build`，**不部署**。建議先跑這個，確認 Vite 建置成功。
- `deploy.yml`：**只能手動執行**，須輸入 `PUBLISH-STUDENT` 才會建置並部署到 GitHub Pages。已取消「push 到 main 自動部署」。

## 3. 發布前檢查清單（全部打勾才發布）

- [ ] 教師已在「第一季_教師核准表.csv」逐題核准，並由 Claude 匯入（merge-overlay-patch `--teacher-csv … --apply`）、重新轉換（convert-bank）
- [ ] `npm run build` 成功，`check-public --profile public` 通過
- [ ] dist 內沒有：主題庫、overlay、遊戲專用私人題、候選題、教師清單、示範題、私人截圖、source map
- [ ] 公開 repo 不含 `private/`、`firebase-config.txt` 或任何金鑰（.gitignore 已排除 private/）
- [ ] 部署目標、帳號、權限已由教師確認
- [ ] 手動執行 deploy.yml（輸入 PUBLISH-STUDENT）

## 4. 教師本機測試（Windows 免安裝）

解壓「ECONORIA_MVP-04_教師測試版.zip」→ 雙擊 `START-teacher-test.bat`（CH04 測試題）或 `START-review-mode.bat`（第一季 199 道候選題審閱，含最終試煉）。詳見壓縮檔內 README.txt。
