/**
 * 記憶修復變式實跑檢查：對每一道候選題模擬「答錯 → 兩輪修復」，用遊戲引擎實際挑出變化題。
 * 同時跑兩種配對：node（同知識試煉、優先共用標籤）與 shared-tag（嚴格：必須共用觀念標籤）。
 * 輸出：Markdown 報告＋JSON 明細（缺口題的完整題目、目前配到的變式、同節點同觀念候選，供 ChatGPT 判斷）。
 *   node scripts/bank/repair-variant-check.ts <review 資料夾> <輸出.md> [輸出.json]
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { QuestionBank } from '../../src/data/bank.ts';
import { GameEngine } from '../../src/engine/game.ts';
import { freshSave } from '../../src/store/save.ts';
import type { BattleConfig, Question, QuestionFile, RewardConfig, SeasonData } from '../../src/types.ts';

const [dir, out, outJson] = process.argv.slice(2);
const season: SeasonData = JSON.parse(readFileSync('public/data/seasons/season-01.json', 'utf8'));
const rewards: RewardConfig = JSON.parse(readFileSync('public/data/config/rewards.json', 'utf8'));
const battle: BattleConfig = JSON.parse(readFileSync('public/data/config/battle.json', 'utf8'));
const lex = JSON.parse(readFileSync('public/data/lexicon.json', 'utf8'));
const bank = new QuestionBank(season, { allowDemo: false, reviewMode: true });
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) bank.add(f, JSON.parse(readFileSync(join(dir, f), 'utf8')) as QuestionFile, 'review');
const plain = (s = '') => s.replace(/<\/t[dh]>/g, ' | ').replace(/<\/tr>/g, ' / ').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
// 原先（MVP-04，node 模式）列出的 16 題缺口
const ORIGINAL_16 = ['c3_24', 'c4_006', 'c4_071', 'CH04-QA-G006', 'c5_039', 'c5_111', 'c6_001', 'c6_014', 'c6_021', 'c6_023', 'c6_031', 'c6_049', 'c6_051', 'c6_064', 'CH06-NEW-001', 'CH06-NEW-003'];

function picksFor(q: Question, nodeId: string, mode: 'node' | 'shared-tag') {
  const r: RewardConfig = { ...rewards, repair: { ...rewards.repair, variantMatch: mode } };
  const save = freshSave();
  const engine = new GameEngine({ save, season, bank, rewards: r, battle });
  save.repairs[q.id] = { questionId: q.id, nodeId, conceptTags: q.conceptTags, firstWrongAt: 'x', lastWrongAt: 'x', status: 'pending', variantSuccesses: [] };
  const picks: Question[] = [];
  for (let round = 0; round < 2; round++) {
    const v = engine.planRepair().targets.find((t) => t.target === q.id)?.variant;
    if (!v) break;
    picks.push(v); save.repairs[q.id].variantSuccesses.push(v.id);
  }
  return picks;
}
const full = (q: Question) => ({
  id: q.id, section: q.section, type: q.type, conceptTags: q.conceptTags, stem: plain(q.stem),
  options: (q.options ?? []).map((o) => `(${o.id.toUpperCase()}) ${plain(o.text)}`),
  answer: q.answer.kind === 'option' ? q.answer.optionId.toUpperCase() : `${q.answer.value}${q.answer.unit ?? ''}（誤差 ${q.answer.tolerance}）`,
  explanation: plain(q.explanation), hint: q.hint ?? '', media: (q.media ?? []).map((m) => m.src),
  source: q.origin?.source === 'game-only' ? `遊戲專用題${q.origin.derivedFrom ? `（衍生自 ${q.origin.derivedFrom}）` : ''}` : '主題庫',
});

const stat = { total: 0, node: { two: 0, bothShare: 0, oneShares: 0, noneShares: 0, insufficient: 0 }, strict: { two: 0, insufficient: 0 } };
const gaps: any[] = [];
for (const node of season.nodes) {
  const pool = bank.nodePool(node.id).questions;
  for (const q of pool) {
    stat.total++;
    const np = picksFor(q, node.id, 'node');
    const sp = picksFor(q, node.id, 'shared-tag');
    const share = np.map((v) => v.conceptTags.filter((t) => q.conceptTags.includes(t)));
    const sharedCount = share.filter((s) => s.length).length;
    if (np.length < 2) stat.node.insufficient++; else { stat.node.two++; if (sharedCount === 2) stat.node.bothShare++; else if (sharedCount === 1) stat.node.oneShares++; else stat.node.noneShares++; }
    if (sp.length < 2) stat.strict.insufficient++; else stat.strict.two++;
    if (sp.length < 2 || ORIGINAL_16.includes(q.id)) {
      const sameTag = pool.filter((x) => x.id !== q.id && x.conceptTags.some((t) => q.conceptTags.includes(t)));
      gaps.push({
        id: q.id, node: node.id, trial: lex.trials?.[node.id]?.zh ?? '', inOriginal16: ORIGINAL_16.includes(q.id),
        strictVariantsAvailable: sp.length, needMore: Math.max(0, 2 - sp.length),
        question: full(q),
        currentNodeModePicks: np.map((v, i) => ({ sharedTags: share[i], ...full(v) })),
        strictPicks: sp.map(full),
        sameNodeSameTagCandidates: sameTag.map(full),
        otherSameNodeCandidates: pool.filter((x) => x.id !== q.id && !sameTag.includes(x)).map((x) => ({ id: x.id, conceptTags: x.conceptTags, stem: plain(x.stem).slice(0, 60) })),
      });
    }
  }
}
const rows = gaps.map((g) => `| ${g.id}${g.inOriginal16 ? ' ★' : ''} | ${g.node} ${g.trial} | ${g.question.conceptTags.join('、')} | ${g.strictVariantsAvailable} / 2 | ${g.currentNodeModePicks.map((v: any) => `${v.id}（${v.sharedTags.length ? '共用：' + v.sharedTags.join('、') : '無共用'}）`).join('<br>')} | ${g.question.stem.slice(0, 34)}… |`);
const md = [
  `# 記憶修復嚴格配對檢查（第一季 ${stat.total} 候選）`, '',
  `產生時間：${new Date().toISOString()}。目前設定 repair.variantMatch＝**${rewards.repair.variantMatch ?? 'node'}**（教師決策：正式學生版採嚴格配對）。`, '',
  '## 結果', '',
  `- **嚴格配對（shared-tag）**：可配到 2 道同觀念、不同的變化題 ${stat.strict.two} 題；**不足 ${stat.strict.insufficient} 題**（遊戲中顯示「變化題不足，待補題」，不會判定為完整修復）`,
  `- 對照（舊 node 模式）：可配 2 道 ${stat.node.two} 題；兩道都共用標籤 ${stat.node.bothShare}、只有 1 道 ${stat.node.oneShares}、都不共用 ${stat.node.noneShares}`,
  '- 學生版只會用「已核准」題目當變化題，核准越少、缺口越多；上表以全部候選計算，是最樂觀的情況。', '',
  '## 缺口明細（★＝MVP-04 列出的 16 題）', '',
  '需要 ChatGPT 協助：判斷變化題是否具有相同教學核心 → 修正觀念標籤（patch 的 conceptTags）或新增同觀念變式（patch.gameQuestions.add）。完整題幹、選項、答案、解析在同名 JSON。', '',
  '| 原題 | 知識試煉 | 原題觀念 | 嚴格可用 | 舊模式配到的變式 | 題幹 |', '|---|---|---|---|---|---|', ...rows, ''];
writeFileSync(out, md.join('\n'));
if (outJson) writeFileSync(outJson, JSON.stringify({ generatedAt: new Date().toISOString(), variantMatch: rewards.repair.variantMatch, stat, gaps }, null, 1));
console.log(JSON.stringify({ total: stat.total, strict: stat.strict, node: stat.node, gaps: gaps.length }));
