/** 學習進度摘要（一人一份，給教師總覽用）。從存檔計算，不重讀全部作答明細。 */
import type { SaveData } from '../store/save.ts';
import type { QuestionBank } from '../data/bank.ts';
import type { GameEngine } from '../engine/game.ts';
import type { SeasonData, RewardConfig } from '../types.ts';
import { levelInfo } from '../engine/game.ts';
import type { ProgressSummary } from './types.ts';

export function buildSummary(save: SaveData, engine: GameEngine, bank: QuestionBank, season: SeasonData, rewards: RewardConfig): ProgressSummary {
  const perNode: ProgressSummary['perNode'] = {};
  let attempts = 0, correct = 0, firstAttempted = 0, firstCorrect = 0;
  // 最後學習時間＝最近一次作答的時間（雲端模式不經過 writeSave，save.updatedAt 不會更新，不能拿來當學習時間）
  let lastAnswered = '';
  for (const [qid, st] of Object.entries(save.questionStats)) {
    const q = bank.byId.get(qid);
    const node = q ? bank.nodeOf(q) : null;
    attempts += st.attempts; correct += st.attempts - st.wrong;
    if (st.lastAnsweredAt && st.lastAnsweredAt > lastAnswered) lastAnswered = st.lastAnsweredAt;
    firstAttempted++;
    // 第一次作答是否正確：有答對紀錄，且沒有更早的答錯
    if (st.firstCorrectAt && (!st.firstWrongAt || st.firstCorrectAt <= st.firstWrongAt)) firstCorrect++;
    if (node) { const n = (perNode[node] ??= { attempts: 0, correct: 0, distinct: 0 }); n.attempts += st.attempts; n.correct += st.attempts - st.wrong; n.distinct++; }
  }
  const repairs = Object.values(save.repairs);
  const finals = Object.values(save.encounters).filter((e) => e.kind === 'final' && e.status === 'finished');
  const regions = season.regions.map((r) => r.chapter);
  return {
    level: levelInfo(save.ledger.xp, rewards.level).level, xp: save.ledger.xp, coins: save.ledger.coins,
    attempts, correct, distinctQuestions: Object.keys(save.questionStats).length, firstAttempted, firstCorrect,
    trialsCompleted: season.nodes.filter((n) => save.nodes[n.id]?.status === 'cleared').map((n) => n.id),
    shards: regions.filter((c) => !!save.shards?.[`${c}:official`]),
    guardians: regions.filter((c) => Object.keys(save.ledger.events).some((k) => k === `guardian-clear:${season.id}:${c}:official`)),
    repairsPending: repairs.filter((r) => r.status === 'pending').length, repairsDone: repairs.filter((r) => r.status === 'repaired').length,
    finalAttempts: finals.length, finalPassed: engine.finalCleared('official'), seasonClear: engine.seasonCleared('official'),
    perNode, lastActiveAt: lastAnswered || save.updatedAt,
  };
}
