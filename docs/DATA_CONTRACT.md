# ECONORIA 資料契約（MVP-01）

依 `QUESTION_BANK_SCHEMA.md` v0.1，擴充欄位皆為選填、向下相容。程式不寫死題目，所有題目由 `public/data/` 載入。

## 1. 檔案

| 路徑 | 內容 | 維護者 |
|---|---|---|
| `public/data/world.json` | 島嶼、19 章區域名稱、地圖圖片、熱區（百分比，`provisional:true` 為暫定） | Claude／教師調整座標 |
| `public/data/seasons/season-01.json` | S01：18 節點、子節白名單、區域背景／魔物／守護者、題庫檔清單、題量配置 | 教師定案、Claude 維護 |
| `public/data/config/rewards.json` | 獎勵與等級（`status: provisional` 暫定值）；節點首次完整修復另給貓乾乾 1 個 | 教師定案 |
| `public/data/config/battle.json` | 愛心制戰鬥（v2）：模式規則 `modes.adventure`／`modes.challenge`（預留）、答錯扣愛心、導師救援、貓乾乾回復與上限、學習引導（全部可調） | 教師定案 |
| `public/data/lexicon.json` | **所有顯示名稱**（世界、島嶼、區域、角色、NPC、系統用語、道具、事件文案、魔物、知識試煉、獎勵標籤）；`confirmed:false` 為未定案提案 | 依 WORLD_LORE_AND_NAMING |
| `public/data/config/items.json` | 道具定義（單位、種類、圖示；名稱在 lexicon）；`items/future/` 不實作 | Claude |
| `07_題庫與出題系統/遊戲專用題庫/game-only-questions.json`（私人） | 遊戲專用新增題（不寫回主題庫），核准規則同主題庫題 | ChatGPT 草擬、教師核准 |
| `public/data/questions/ch04.json` | Claude 撰寫的 18 題原創示範題，`status:draft`、`mode:demo` | 僅開發測試 |
| `public/data/questions/chXX.official.json` | 主題庫轉換工具輸出的**已核准公開**題（目前 0 題） | 自動產生，勿手改 |
| `private/review/questions/chXX.review.json` | 主題庫可轉換題（教師審閱用，**不部署**） | 自動產生 |
| `07_題庫與出題系統/遊戲專用題庫/econoria-overlay.json`（正本，私人專案） | 遊戲專用欄位（公開核准、圖形、提示…）；程式專案內 `private/bank/` 為工作副本 | 教師／ChatGPT（經合併工具） |

## 2. 題目欄位（每章 `{ "schemaVersion": 1, "questions": [] }`）

原規格欄位：`id, revision, chapter, section, conceptTags, type, difficulty, stem, options, answer, explanation, hint, media, table, sourceRef, status`。

| 擴充欄位 | 說明 |
|---|---|
| `mode` | `demo`＝開發測試題；省略或 `official`＝正式題。demo 與正式題永不混在同一場戰鬥。 |
| `textFormat` | `plain`（預設）或 `html-subset`：stem／options／explanation 含白名單標記 `sub sup p br table tbody thead tr td th span.blank div.tblwrap`；其他標記一律當純文字。前端以白名單重建 DOM，不使用 innerHTML。 |
| `origin` | 主題庫來源：`{bank, id, ch, sec, type, d, lv, pts, edited?, conv?, long?}`（不含 `src`）。 |
| `answer.unit` | 數值題單位（顯示在輸入框旁）。 |
| `explanationSource` | `overlay`＝原題無解析由 overlay 補充；`overlay-override`＝教師核准後以 overlay 解析取代原題解析（只在遊戲端）。 |

規則：

- 選項題依 `optionId` 判分，顯示順序以 attemptId 為種子打亂（是非題不打亂）。
- `numeric`：`|輸入 − value| ≤ tolerance`。輸入接受全形數字、千分位逗號；拒絕空白、非數字、科學記號。
- `graph` 題必須有 `media:[{kind:'svg',src,alt}]`；`table` 題用 `table:{columns,rows}` 或 html-subset 表格。
- `section` 必須落在 `season-01.json` 的節點或子節白名單，否則不入池（`CH07-01-03` 以後、`CH03-01/02` 不會進入）。
- 進入遊戲的條件：正式題 `status=published`；demo 題 `mode=demo` 且賽季 `allowDemoQuestions` 為 `true`，或為 `"teacher-only"` 並以 `?teacher=1` 開啟（教師內部測試）；審閱題只在 `?review=1` 且伺服器提供審閱檔時載入。`?teacher=1` 只控制載入哪些題目，不是權限機制。
- 選項題若解析或選項引用選項代號（如「(B)」）或含「以上皆是」等，固定原順序不打亂。
- 節點題池優先序：official → review → demo，同一場不混用。題量不足時明示 `題池 n/3`，不跨節點補題、不重複抽題；不足的戰鬥不計入完整修復。

## 3. 主題庫 → ECONORIA 轉換（`scripts/bank/convert-bank.mjs`）

主題庫 `題庫_經濟學上.json`（format `出題系統題庫`）唯讀。欄位對應：

| 主題庫 | ECONORIA |
|---|---|
| `id` | `id`（原樣保留，如 `c4_017`） |
| `ch` `c4` / `sec` `4-2` | `chapter` `CH04` / `section` `CH04-02`（`7-1`、`5-2、5-3` 需 overlay 指定） |
| `type` 選擇 | `single_choice`，`opts[i]`→`{id:'a'..}`，`ans` A–D → optionId |
| `type` 是非 | `true_false`，O→`t`、X→`f` |
| `type` 填充／計算／表格計算（單一數值） | `numeric`／`table`，`ans` 轉數值，`tolerance` 預設 0 |
| `type` 繪圖、配合、多格填充、文字填充 | V1 不轉換（報告列出） |
| `stem` `opts` `ex` | 原文保留（白名單淨化），`textFormat: html-subset` |
| `d` | `difficulty` |
| `src` | `sourceRef`（只在私人審閱檔；公開輸出移除） |
| `lv` `pts` `edited` `conv` `long` | `origin.*` |
| `chg` `used` | 不輸出（`used` 用於公開篩選） |

### overlay（遊戲專用欄位，以原題 id 為鍵）

```json
{
  "schemaVersion": 1,
  "items": {
    "c4_017": {
      "publish": "student",            // hold（預設）| student
      "gameStatus": "published",       // draft | reviewed | published
      "reviewedBy": "教師姓名縮寫",      // 公開必填
      "reviewedAt": "2026-12-01",
      "section": "CH04-02",            // 覆寫自動對應（7-1 必填）
      "conceptTags": ["生產者剩餘", "供給函數"],
      "hint": "先求 Q=0 時的價格",
      "media": [{ "kind": "svg", "src": "assets/economics/ch04/surplus-quiz.svg", "alt": "…" }],
      "mediaConfirmed": true,          // 只有 true 才會套用圖形
      "answer": { "kind": "numeric", "value": 18.75, "tolerance": 0.01 },
      "explanation": "原題無解析時才使用",
      "revision": 1,
      "publishCategory": "practice",   // practice 一般練習題 | public-past-exam 公開歷屆試題 | school-exam-finished 已考完的校內試題
      "recommendation": "approve",     // ChatGPT 審題建議：approve | revise | reject | needs-figure | needs-split
      "reviewNotes": "",
      "allowExamUsed": false,          // 曾用於段考的題目，需 true 才可公開
      "confirmNotUpcomingExam": false, // 列於 meta.current.sel 的題目，需 true 才可公開
      "notes": ""
    }
  }
}
```

**公開到學生端的條件（全部成立）**：可轉換、在 S01 範圍、圖形已確認（若需要）、有解析、`publish=student`、`gameStatus=published`、`publishCategory` 為三類之一、有 `reviewedBy` 與 `reviewedAt`、未用於段考或已逐題 `allowExamUsed`、不在目前出題選單或已逐題 `confirmNotUpcomingExam`。overlay 不支援 `defaults` 批次設定（會被忽略）。

### 補充檔（patch）與合併

ChatGPT 的審題整合包先以 `scripts/bank/adapt-chatgpt-package.mjs` 轉成標準補充檔（overlay-patch＋game-only-questions）。ChatGPT 或教師交回 `{ patchVersion: 1, author: "chatgpt" | "teacher", items: { "<原題ID>": { ... } } }`（`docs/schemas/overlay-patch.schema.json`），以 `scripts/bank/merge-overlay-patch.mjs` 合併：預設只預覽；`--apply` 才寫入並備份；有拒絕項目時不寫入。新增欄位 `explanationOverride`（原題已有解析時的遊戲端改寫）與 `recommendation: defer`（暫緩，不進入審閱與公開題池）。遊戲新增題的教師核准也用同一工具（`--game-questions`）。`author=chatgpt` 時教師專用欄位（publish、gameStatus、publishCategory、reviewedBy、reviewedAt、allowExamUsed、confirmNotUpcomingExam、mediaConfirmed、revision）一律剔除。教師核准也可用 CSV（`--teacher-csv`）。

## 4. 存檔（localStorage `econoria.save`，目前版本 5，見第 5 節）

`{version, createdAt, updatedAt, profile{nickname,characterId}, tutorialDone, settings{reducedMotion,animations}, attempts[], questionStats{}, repairs{}, nodes{}, ledger{events{}, xp, coins}, inventory{itemId: 數量}, itemLog[], encounters{…, mode, hearts, maxHearts, kibbleUsed, rescues, wrongStreak, guidanceShown}, activeEncounterId, seq}`

- v1 → v2：新增 `inventory`、`itemLog`；起始貓乾乾以事件 `starter-kit:S01` 發放一次。
- v2 → v3：HP（滿 100）換算為愛心（滿 3，進行中的戰鬥按比例、至少 1 顆）；`revives` 改名 `rescues`；其餘資產與進度不變。遷移後立即寫回。
- 愛心只影響戰鬥演出與事件，不影響判分、獎勵、記憶修復或節點完整修復判定。答錯扣 1 顆；歸零時導師救援恢復 2 顆（記錄 `rescues`）；連錯 2 題（之後每 2 題）出現學習引導，不回血，同回合救援優先。記憶修復不扣愛心、免費。

- `attempts[]`：`attemptId（=encounterId:questionId）, questionId, revision, seasonId, nodeId, encounterId, context, submittedAnswer, correct, answeredAt, mode`。
- 獎勵以事件 ID 去重：`starter-kit:S01`、`first-correct:S01:{qid}`、`first-repair:S01:{qid}`、`node-clear:S01:{nodeId}:{pool}`、`guardian-clear:S01:{chapter}:{pool}`。
- 遷移：`MIGRATIONS[v]` 逐版升級；v0（`econoria-guest`）已示範。損毀存檔另存 `.corrupt-*` 備份；版本比程式新時唯讀不覆寫。
- 本機存檔可被修改，**只是練習紀錄，不是正式成績**。

## 5. MVP-04／04.1 增補

### 存檔版本 5
- v4：`storySeen`（劇情觀看紀錄，key→時間）。商店購買記在 `ledger.events["purchase:<交易編號>"]`（負喵幣＋道具）。
- v5：`shards: { "<章>:<題池種類>": { chapter, poolKind, at, migrated? } }` 區域記憶碎片。v4→v5 由 `ledger.events["guardian-clear:<季>:<章>:<題池>"]` 轉入，題池種類（demo／review／official）分開，不混用。
- 第一季通關成就：`ledger.events["season-clear:<季>:<題池>"]`（同一題池種類下：最終試煉通過＋五枚碎片）。最終試煉首次通過：`final-clear:<季>:<題池>`。

### 題目內容指紋 contentHash
`src/data/contentHash.ts`：題型、小節、題幹、選項、答案、解析、提示、圖形、表格的 cyrb53 指紋（16 位十六進位）。convert-bank 寫入每題 `contentHash`。
核准欄位 `approvedHash` 必須等於目前 `contentHash` 才會公開；merge-overlay-patch（`--review`）匯入核准時也會核對。

### patch.gameQuestions
- `add: [{ derivedFrom, recommendation, notes, question }]`：新增遊戲專用題或主題庫題的衍生變式（一律 publish=hold、draft；衍生變式繼承原題的段考／出題選單保護）。
- `edit: { <遊戲專用題 ID>: { stem, options, answer, explanation, hint, conceptTags, media, section, difficulty, type, table, textFormat } }`：修改後重新驗證、版本＋1、核准失效。

### 教師核准 CSV 欄位
`id, publish, gameStatus, publishCategory, reviewedBy, reviewedAt, contentHash, allowExamUsed, confirmNotUpcomingExam`，其後「參考_」欄位不匯入。只有 contentHash 的列視為未變更。
