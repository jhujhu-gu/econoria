# 變更紀錄

## 0.5.1-s3（2026-11-28）T10 真實雲端驗收中發現的修正
- 教師中心班級成員：暱稱欄改從學生雲端進度帶入（加入申請時暱稱為空）。
- 教師中心班級成員：「重複」標籤只標在待審核／已加入的列，已退回列不再標示。
- 教師中心題目分析：教師測試版一併讀取合成驗收題，SYN- 題目可顯示題幹（公開版無此檔，自動略過）。
- 學習總覽 CSV：狀態改中文；排除已退回申請；最終試煉通過、第一季通關改「是／否」。
- 學生冒險日誌「作答次數」：雲端精簡存檔不含作答明細，改以題目統計加總，重新開啟後不再顯示 0。
- 存檔衝突畫面：以「作答題數＋最後作答時間」取代不會更新的存檔時間，方便學生判斷哪份較新。

## 0.5.1-s2（2026-11-28）MVP-05.0.1 T1 Windows 驗證完成
- 教師家用電腦（Windows 11、Node 24.19、Java 21、Chrome 158）實際執行：Vite 建置、32 項安全規則、12 項 Emulator 整合、Windows E2E 全部通過。
- 修正（Emulator 發現）：學生讀取尚不存在的自己成員文件被規則拒絕 → 無法加入班級；新增規則測試補充13。
- 修正（Emulator 發現）：有待上傳作答時不再顯示「已同步」。
- 修正：Firestore ignoreUndefinedProperties；check-public 在 Windows 的路徑比對；單元測試暫存路徑；E2E 版面量測等待；缺私人題庫的 E2E 標示略過。
- 新增 package-lock.json（Windows 實際安裝產生：vite 6.4.6、firebase 10.14.1、firebase-tools 13.35.1、@firebase/rules-unit-testing 3.0.4）。
- 驗證工具：環境檢查 00-檢查電腦環境.bat、只允許 demo-econoria 的安全檢查、firebase --non-interactive。

## 0.5.1-s1（2026-11-28）MVP-05.0.1 Firebase 真實雲端整合驗證版（未部署；Vite／Emulator／真實登入待老師 Windows 執行）
- Windows 一鍵驗證工具 tools/windows-validation：安裝套件、型別、資料、單元、Vite 教師版與公開版建置、E2E（Windows Chrome）、31 項規則測試、12 項 Emulator 整合測試，紀錄寫到 validation-logs（Claude 可直接讀取）。
- 安全規則加強（沒有放寬）：核准必須同一交易佔用座號；座號只能對應已核准且座號相符的成員；加入代碼 createdBy＝本人；作答 ID 必須＝<uid>_<attemptId>、欄位大小限制；回報 ID 必須＝<uid>_<代碼>（去重）。
- 規則測試 19→31 項（補充：未核准、偽造 UID、教師角色、自行核准、跨班、移出、回覆勘誤補償、ID 去重、實際查詢相容、座號一致、私人題庫、教師停用）。
- 新增 Emulator 整合測試 12 項：使用網站實際的 FirebaseBackend／CloudSession（SDK 載入器可替換）。
- 登入：GitHub Pages 一律彈出視窗（redirect 只在網域相同時使用）；SDK 載入失敗、額度用完的中文訊息。
- 離線：寫入 15 秒逾時→離線暫存；額度用完視為離線暫存，不遺失。
- 回報去重：回報 ID 固定（R＋日期時間＋3 碼）。
- 省寫入：戰鬥中不逐題上傳存檔（戰鬥結束／120 秒／切到背景／關閉分頁才上傳）；學習摘要沒變不寫；約減少 4 成寫入。
- 決策：allowGuestImport=false（正式學生版暫停訪客匯入）；allowPlayWhilePending=false；移出班級說明。
- 教師管理中心正式存取：公開建置保留 teacher.html（固定網址 /econoria/teacher.html），不含題庫；公開檢查與 E2E 把關。Vite 輸出命名固定。
- 合成驗收題 72 道（SYN-，教師測試版 ?synthetic=1）；公開版刪除並檢查。
- 文件：TEACHER_ACTION_CHECKLIST、FIREBASE_VALIDATION_REPORT、RULES_TEST_REPORT、TEACHER_CENTER_ACCESS_SPEC、CLOUD_ACCEPTANCE_RECORD；更新 FIREBASE_SETUP_CHECKLIST、FIREBASE_USAGE_ESTIMATE、FIREBASE_INTEGRATION。
- 測試（本環境）：單元 71／71、遊戲 E2E 34／34、模擬雲端 E2E 16／16、公開隔離 7／7；Vite、規則、Emulator、真實登入與讀寫：未執行。

## 0.5.0-s1（2026-11-28）MVP-05 Firebase 雲端整合與教師管理版（未部署、規則未經 Emulator 驗證）
- 雲端架構：CloudBackend 介面；FirebaseBackend（Web SDK 10.14.1 由 gstatic 動態載入，只用 4 個公開初始化參數）與 MockBackend（教師測試版 ?cloud=mock）。預設 cloud.json enabled=false，未啟用時行為與 MVP-04.2 相同。
- 學生登入流程：Google 登入（彈出視窗→整頁轉址備援；偵測 LINE／FB／IG 內建瀏覽器）→ 資料使用說明 → 班級加入代碼 → 座號姓名 → 教師核准（審核前不能玩）→ 選角色 → 雲端存檔。中文錯誤訊息；登出清除該帳號快取。
- 教師權限：只依 UID＋teacherRoles 文件（用戶端不可寫）。無權限時顯示 UID 與開通步驟。
- 雲端存檔：依帳號分開的本機快取；rev 樂觀鎖（交易＋規則）；衝突時由學生選擇，另一份存成備份，不合併資產；離線佇列；離線／衝突時商店暫停，線上購買需雲端確認、失敗整筆回滾；同步狀態晶片（已同步／同步中／等待同步／離線暫存／同步失敗／存檔衝突待處理）。
- 作答事件 attempts：決定性 ID（重送不重複）、實際選項 ID＋畫面順序、題目版本與內容指紋、耗時、愛心變化；只記正式題；標示 trust=client（練習紀錄，非伺服器判分）。引擎 submit() 新增 displayOrder／timeMs 與 onAttempt 回呼。
- 學習摘要 learningProgress：教師總覽只讀每人 1 筆。
- 教師管理中心 teacher.html：班級（建立、封存）、加入代碼（產生、重新產生、停用）、審核（核准、拒絕、更正座號姓名、移出；座號重複防護）、學習總覽、個別學生、知識點分析（無資料顯示「尚無學習紀錄」）、題目分析（版本分開、選項分布、回報數）、冒險回報中心、CSV 匯出（UTF-8 BOM）、稽核紀錄。
- 冒險問題回報：8 類別、自動附上下文與單題快照、6 種處理狀態、教師回覆、勘誤建議、補償標記（不自動補償）。
- Firestore 安全規則（預設拒絕）、7 個複合索引、19 項規則測試與 GitHub Actions 工作流程（**未執行**）。
- 公開版：不含 teacher.html；?cloud=mock／emulator 無效（新增 public-cloud E2E）；公開檢查加入 client_secret／refresh_token、教師中心檔案。
- 測試：單元 63／63、既有 E2E 34／34、雲端流程 E2E（模擬）13／13、公開版雲端隔離 4／4。
- 文件：FIREBASE_INTEGRATION、FIRESTORE_DATA_MODEL、CLOUD_SAVE_MIGRATION、STUDENT_REPORT_SYSTEM、FIREBASE_SETUP_CHECKLIST、FIREBASE_USAGE_ESTIMATE、TEACHER_CENTER_GUIDE、STUDENT_DATA_NOTICE、RULES_TEST_REPORT_MVP-05。

## 0.4.2-s1（2026-11-28）MVP-04.2 教師試玩修正版（Batch 01）
- BUG-01：是非題選項前方改用已驗收的正式正誤圖示（ui/icons：icon-complete 綠勾＝正確、icon-close 紅叉＝錯誤），取代文字符號「○／✕」；保留「正確／錯誤」文字。
- BUG-02：CH04-D010（教師測試題）解析改為 MP＝ΔTP÷ΔL、MP₃＝(TP₃－TP₂)÷(L₃－L₂)＝(30－20)÷(3－2)＝10，提示同步修正；CH06-REV-c6_069 解析補上 MR＝ΔTR÷ΔQ＝(30－30)÷(6－5)＝0（patch.MVP-04.2-marginal，版本 2）。新增邊際量計算解析掃描工具（scan-marginal-calc.mjs）：全季 218 題修正後 0 處。
- BUG-03：導師的提點開頭改為「先看看解析。」；同情境移除「剛才」（引導備用訊息、救援台詞、「這題的關鍵觀念」）。
- BUG-04：移除作答後附加在字母／圖示下方的勾叉（CSS ::after）；正確答案綠色、選錯紅色、其他原樣；作答前後高度與位置不變；新增螢幕報讀文字（正確答案／你的答案，錯誤）。
- 審核中心重新產生：只有內容改變的 CH06-REV-c6_069 會退回待審核，其餘進度保留。

## 0.4.1-s1（2026-11-28）MVP-04.1 上線驗收修正版
- 私人教師題庫審核中心（tools/review-center → build-review-center.mjs 產生；雙擊即可用）：全部候選題、選項與正確答案、實際顯示 SVG、原始解析與遊戲解析對照、章節／試煉／ID／來源／觀念、篩選與搜尋、四種審核狀態、修改解析／提示／教師備註、題幹選項修正提案（主題庫題建立衍生變式）、自動保存與續看、進度匯出匯入、各章統計、匯出核准 CSV 與修正 patch（含預覽與驗證）。不預設核准；保護題需逐題確認；內容修改即退回待審核。
- 核准與題目版本綁定：每題 contentHash；核准需附指紋且等於目前內容，否則拒絕；converter 公開時再次核對；任何實質內容修改都讓核准失效、版本＋1。
- merge-overlay-patch 新增 gameQuestions.add（衍生變式／新題，一律待審核）與 gameQuestions.edit（遊戲專用題內容）；衍生變式繼承原題評量保護。
- c6_069 遊戲專用變式 CH06-REV-c6_069（「當總收益達到最大值時，最多可銷售多少單位？」答案 6）；CH04-QA-G004 移除「射線」；CH06-QA-G002 改為「MR 為 TR 線上各點的切線斜率」；新增全季斜率用語掃描工具（scan-slope-terms.mjs），目前 0 處。
- 記憶修復正式採用 shared-tag 嚴格配對；repair-variant-check 同時輸出缺口完整題目資料（JSON）。
- 區域記憶碎片（價值、生產、成本、市場、均衡之碎片）：首次解除守護者取得，每區一枚；測試、審閱、正式題池分開記錄。知識試煉完整修復不再稱為記憶碎片。第一季通關成就＝通過諾維斯且集齊五枚碎片（事件 ID 去重）。
- 存檔 v5（v4→v5：守護者解除紀錄轉為碎片收藏，保留題池種類與全部資產）。
- 商店持有上限 99：超過時整筆拒絕（補測試）。
- 新增 ChatGPT 私人協作包匯出工具（export-chatgpt-review-pack.mjs），含 README_FOR_CHATGPT 與 MANIFEST；AI 協作交接規格（docs/AI_COLLABORATION_WORKFLOW.md）。
- 公開檢查加強：審核中心資料、核准資料、ChatGPT 協作檔不得進入學生版。

## 0.4.0-s1（2026-11-28）第一季上線整合版（MVP-04）
- 題庫：CH03、CH05、CH06、CH07 候選合併（CH04 46 題不重複加入），16 道圖形題以 new-graph-questions.corrected.json 取代 QA 包版本；既有題用字修正以 ID 局部更新。第一季候選 199 題（CH03 34／CH04 52／CH05 49／CH06 43／CH07 21），18 個節點都至少 6 題；公開 0 題。c6_069、水與鑽石節點、CH03-QA-G002 維持暫緩。
- convert-bank 預設只轉「已選入候選」的題目（--all-convertible 可關閉）；非 approve 建議一律排除。
- 全季教師核准清單與 CSV（199 題，前 6 欄可匯入，「參考_」欄只供對照；CSV 解析改為 RFC 4180）。
- 記憶修復變式實跑檢查（199 題全部可配到 2 道不同變式；16 題需教師判斷）；新增 rewards.repair.variantMatch（node 預設／shared-tag 嚴格）。
- 命名 V1.1：18 個知識試煉、15 種魔物與守護者全部定案；最終魔王諾維斯 Novis｜失憶迷霧之主；導師的提點／導師的守護。
- 劇情：序章（接教學）、五區開場（第一次進入播放、可跳過、可重看）、18 個節點探索台詞與重複短台詞、守護者開場／成功／重試、完整／部分／待修復結算台詞、寶箱、導師的提點（只帶入剛作答題的提示，無提示用後備台詞）、導師的守護。占位符只允許 {playerName}、{hint}，一律以文字節點輸出。
- 最終試煉（諾維斯）：10 題、每區 2 題、8 題通過（皆可調）；一般冒險愛心／救援／引導規則；可提前挑戰；同一種題池且每區足量才開放；通過才顯示 defeated／restored；未通過列出弱區；首次通過獎勵事件去重；尾聲需通過＋五區守護者解除。
- 冒險補給商店：從背包進入；貓乾乾 ×1＝5 喵幣、補給包 ×5＝20 喵幣（shop.json 可調）；確認視窗列出價格、持有數與餘額變化；餘額不足停用並說明；交易編號防連點、存檔寫入失敗整筆回滾；購買紀錄。
- 存檔 v4（v3→v4：新增劇情觀看紀錄；已完成教學者視為看過序章）。
- 建置分成公開版（npm run build：移除示範題、未發布題、source map，season 清除教師設定，嚴格檢查）與教師版（npm run build:teacher）。deploy.yml 改為只能手動執行並需輸入 PUBLISH-STUDENT；新增 verify.yml（只建置不部署）。
- 示範題 D001、D011、D012、D013、D015–D017 文字修正（D012 改為「原點至 TP 線上各點連線／切線」說法，移除「射線」）。

## 0.3.0-mvp（2026-11-28）
- 正式世界觀命名（WORLD_LORE_AND_NAMING V1.0）：新增 public/data/lexicon.json 集中管理所有顯示名稱；移除「上冊島／下冊島」；五位喵險家正式名稱、職稱、介紹與台詞；導師啾啾菇 Jhujhu Gu、夥伴布布 bubu；第一季五區正式名稱；喵幣、愛心、記憶修復、冒險日誌、冒險背包、知識試煉、迷霧魔物、區域守護者、榮譽徽章、冒險寶箱等用語；事件文案。未定案區域改顯示「未開放區域」；教材範圍只在教師模式與節點說明顯示。
- 愛心制戰鬥（battle.json v2）：3 顆愛心、每場回滿、答錯扣 1、貓乾乾補 1（每場上限 2、滿血不可用）、歸零導師救援恢復 2 並記錄次數、最後一題救援後仍先看解析再結算；挑戰試煉規則預留（未開放入口）。
- 啾啾菇學習引導：連錯 2 題（之後每 2 題）出現，引用剛作答題目的觀念與提示，不回血、不洩漏未作答答案；同回合救援優先。
- 介面：HP 條改為三顆 SVG 愛心（實心／灰色虛線空心＋文字）；救援與引導事件卡；選角介紹；教學加入布布。
- 存檔 v3（v2→v3 遷移，遷移後立即寫回）。
- CH04 46 題私人候選整合：adapt-chatgpt-package、explanationOverride、recommendation=defer、遊戲專用新增題題源、合併前預覽與備份、與 ChatGPT 預覽逐欄位一致、變式檢查、待教師核准清單與 CSV。
- 修正：純文字題中的「<」被轉成 &lt; 顯示的問題（例如「MP < 0」）。
- 選項順序保護擴大到「故 D 錯」「B：」等寫法。

## 0.2.0-mvp（2026-11-28）
- 正式素材：items 5 款、ui/icons 16 款，manifest SHA-256 核對通過；items/future/kibble-pack 不輸出、不實作。
- UI 圖示取代暫時文字符號：底部導航（地圖、日誌、背包、修復、設定）、返回、關閉、提示、答題、鎖定／解鎖、完成、Boss、對話、戰鬥。
- 新增 HP 與貓乾乾：答錯扣 HP（只影響演出）、歸零由啾啾菇回復；貓乾乾回復 HP、每場上限、起始補給、節點首次完整修復 +1；參數在 battle.json。
- 新增背包頁；結果頁顯示寶箱、記憶碎片、成就徽章；上方列顯示金幣與貓乾乾。
- 存檔 v2（v1→v2 遷移）。
- 教師決策落實：測試題只在教師測試模式（?teacher=1）；學生端不顯示。公開核准需逐題 publishCategory／reviewedBy／reviewedAt；overlay 不支援批次 defaults。錯題修復免費。
- 選項順序相依（引用代號、以上皆是）時不打亂；修正示範題 D008 解析。
- 新增 merge-overlay-patch（ChatGPT／教師補充資料合併）、build-collab-pack、JSON Schemas、Windows 教師測試啟動檔、獨立版題庫工具。

## 0.1.0-mvp（2026-11-28）
- 新建 Vite + TypeScript 專案（無既有程式可延續；05_程式與版本備份 為空）。
- 素材管線：159 張正式素材 → 網頁副本（PNG→WebP、去除 .png.png、SHA-256 與 manifest 核對，109.2 MB → 11.8 MB）。
- CH04 生產工坊垂直切片：標題→訪客→選角/暱稱→啾啾菇教學→世界/島嶼/區域地圖→自動探索→3 題回合制戰鬥→逐題解析→結果與獎勵→錯題修復→日誌→設定。
- 區域守護者（共用引擎、boss 背景、5 題、defeated＝解除迷霧）。最終魔王未開放。
- 版本化本機存檔（v0→v1 遷移、損毀備份、新版唯讀、重置、匯出）。
- 18 題 CH04 原創示範題（draft/demo）。
- 主題庫轉換工具 + overlay + 公開篩選 + 轉換報告；教師審閱模式（?review=1，不部署）。
- 公開安全檢查、資料驗證、16 項單元測試、15 項 E2E 測試。
