# ECONORIA AI 協作交接規格（ChatGPT ↔ Claude）

2026-11-28 起生效。這份文件說明 ChatGPT 與 Claude 之間固定的交接方式，目的是減少教師在兩個 AI 之間手動找檔、上傳、下載的工作。

## 1. 角色

| 角色 | 負責 |
|---|---|
| 教師 | 決策、逐題核准、部署授權 |
| ChatGPT | 題目內容、解析、觀念標籤、美術素材、開發規格 |
| Claude | 程式、題庫整合工具、測試、打包、本機專案管理 |

## 2. 位置

| 位置 | 用途 |
|---|---|
| `D:\ECONORIA 艾可諾亞` | **正式開發位置**（教師電腦）。原有資料夾結構不變：01 規格、04 素材、05 版本備份、06 測試紀錄、07 題庫 |
| Google Drive「ECONORIA_AI協作」 | 共同交接區（私人，只分享給教師的學校帳號），https://drive.google.com/drive/folders/1C895P4s0eUCA54WgU4uMp9ZXSeR3IO_Z |
| └ `01_Claude給ChatGPT` | Claude 的成果交付區：ChatGPT 私人協作包、開發報告。https://drive.google.com/drive/folders/1iGMo7F7lBt3_tm8oDTlzksZipC_e92dH |
| └ `02_ChatGPT給Claude` | ChatGPT 的成果交付區：題庫修正 patch、美術素材、開發規格。https://drive.google.com/drive/folders/14RawEkTNjP4MW2rg-DJgsqCQtb7BbAmI |

不同步整個專案；不另外建立新的雲端交接資料夾。

## 3. Claude → ChatGPT

1. 完成重要題庫更新或程式版本後，在專案執行：
   `node scripts/bank/export-chatgpt-review-pack.mjs --bank <主題庫> --overlay <overlay> --game-questions <game-only> --specs <01_開發規格> --reports <報告資料夾> --version <版本> --out <輸出>`
2. 產出 `ECONORIA_<版本>_ChatGPT_review_private_<YYYYMMDD>.zip`，內含 README_FOR_CHATGPT.md（本次需要協助的工作）與 MANIFEST.json（版本、時間、SHA-256）。
3. 存到 `D:\ECONORIA 艾可諾亞\07_題庫與出題系統\遊戲專用題庫\ChatGPT_協作交接\`，同時上傳到 Drive `01_Claude給ChatGPT`，並附上該版開發報告。

## 4. ChatGPT → Claude

1. ChatGPT 依協作包內 `09_資料契約/MERGE_PATCH_CONTRACT.md` 交回 patch JSON（author=chatgpt），以及說明文件（交接說明：版本、日期、內容摘要、需要教師決定的事項）。
2. 上傳到 Drive `02_ChatGPT給Claude`。美術素材附 manifest（檔名、尺寸、透明背景、SHA-256）。
3. Claude 從 `02_ChatGPT給Claude` 讀取 → 先複製到本機 07（或 01／04）的對應資料夾 → 以 merge-overlay-patch 產生**合併預覽** → 教師確認後才寫入（寫入前自動備份）→ 重新轉換、測試。

## 5. 共同規則

1. 所有交接檔案標註**版本與日期**（例：`_MVP-04.1_20261128`），保留歷史版本，不覆蓋、不刪除。
2. 不得上傳：Firebase 設定（firebase-config.txt）、帳號密碼、API 金鑰與任何憑證、與當次工作無關的受保護評量資料（曾用於段考、目前出題選單的非候選題）、node_modules、程式完整備份。
3. 主題庫 `題庫_經濟學上.json` 與 `出題工作台.html` 永遠唯讀；題目修改一律經 overlay、遊戲專用題或衍生變式。
4. AI 的建議不等於教師核准。核准只由教師在「私人教師題庫審核中心」逐題進行，並綁定題目內容指紋。
5. 交接區是私人資料夾；不設定「知道連結的人都能查看」。
6. 無法存取或寫入時，回報實際錯誤，不改用其他雲端位置。
