/** 教師後台統計（純函式，可單元測試）。沒有資料時回傳 null，畫面顯示「尚無學習紀錄」，不以 0% 代替。 */
import type { AttemptRecord, Membership, ProgressDoc, ReportDoc } from '../cloud/types.ts';

export const pct = (n: number, d: number): string => (d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : '尚無學習紀錄');
export const rate = (n: number, d: number): number | null => (d > 0 ? n / d : null);

/** 最後學習時間：學習摘要記錄的最近作答時間，與摘要上傳時間（伺服器時間）取較晚者。
 *  2026-12-01 以前的版本把「存檔建立時間」當成最後學習時間；摘要只在學習後上傳，所以上傳時間可以補正舊資料。 */
export const lastActiveOf = (p: ProgressDoc | undefined | null): string | null => {
  if (!p) return null;
  const xs = [p.summary?.lastActiveAt, p.updatedAt].filter((x): x is string => typeof x === 'string' && !!x);
  return xs.length ? xs.reduce((a, b) => (new Date(a).getTime() >= new Date(b).getTime() ? a : b)) : null;
};

export interface ClassOverview {
  members: number; participants: number; attempts: number; correct: number; firstAttempted: number; firstCorrect: number;
  trialsCompletedAvg: number | null; guardiansDone: Record<string, number>; repairsPending: number; repairsDone: number;
  finalParticipants: number; finalPassed: number; lastActiveAt: string | null;
}
export function classOverview(members: Membership[], progress: ProgressDoc[], regions: string[]): ClassOverview {
  const active = new Set(members.filter((m) => m.status === 'active').map((m) => m.uid));
  const ps = progress.filter((p) => active.has(p.uid));
  const part = ps.filter((p) => p.summary.attempts > 0);
  const sum = (f: (p: ProgressDoc) => number) => ps.reduce((a, p) => a + f(p), 0);
  return {
    members: active.size, participants: part.length,
    attempts: sum((p) => p.summary.attempts), correct: sum((p) => p.summary.correct),
    firstAttempted: sum((p) => p.summary.firstAttempted), firstCorrect: sum((p) => p.summary.firstCorrect),
    trialsCompletedAvg: part.length ? part.reduce((a, p) => a + p.summary.trialsCompleted.length, 0) / part.length : null,
    guardiansDone: Object.fromEntries(regions.map((c) => [c, ps.filter((p) => p.summary.guardians.includes(c)).length])),
    repairsPending: sum((p) => p.summary.repairsPending), repairsDone: sum((p) => p.summary.repairsDone),
    finalParticipants: ps.filter((p) => p.summary.finalAttempts > 0).length, finalPassed: ps.filter((p) => p.summary.finalPassed).length,
    lastActiveAt: ps.map(lastActiveOf).filter((x): x is string => !!x).sort((a, b) => new Date(a).getTime() - new Date(b).getTime()).pop() ?? null,
  };
}

export interface GroupStat { key: string; students: number; attempts: number; correct: number; firstAttempts: number; firstCorrect: number }
/** 依知識試煉／觀念標籤／章節分組；只統計真的有作答的組（沒作答的不會變成 0% 或 100% 錯誤） */
export function groupAttempts(items: AttemptRecord[], by: 'chapter' | 'nodeId' | 'tag'): GroupStat[] {
  const m = new Map<string, { students: Set<string>; attempts: number; correct: number; firstAttempts: number; firstCorrect: number }>();
  for (const a of items) {
    const keys = by === 'tag' ? (a.conceptTags.length ? a.conceptTags : ['（無標籤）']) : [a[by]];
    for (const k of keys) {
      const g = m.get(k) ?? { students: new Set<string>(), attempts: 0, correct: 0, firstAttempts: 0, firstCorrect: 0 };
      g.students.add(a.uid); g.attempts++; if (a.correct) g.correct++;
      if (a.firstAttempt) { g.firstAttempts++; if (a.correct) g.firstCorrect++; }
      m.set(k, g);
    }
  }
  return [...m.entries()].map(([key, g]) => ({ key, students: g.students.size, attempts: g.attempts, correct: g.correct, firstAttempts: g.firstAttempts, firstCorrect: g.firstCorrect }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export interface ItemStat { questionId: string; revision: number; contentHash: string; students: number; attempts: number; correct: number; choices: Record<string, number>; reports: number; pendingReports: number }
/** 題目分析：以「題目 ID＋版本＋內容指紋」分組，修正前後的版本不會合併 */
export function itemStats(items: AttemptRecord[], reports: ReportDoc[]): ItemStat[] {
  const m = new Map<string, ItemStat & { s: Set<string> }>();
  for (const a of items) {
    const k = `${a.questionId}@${a.revision}#${a.contentHash}`;
    const g = m.get(k) ?? { questionId: a.questionId, revision: a.revision, contentHash: a.contentHash, students: 0, attempts: 0, correct: 0, choices: {}, reports: 0, pendingReports: 0, s: new Set<string>() };
    g.s.add(a.uid); g.attempts++; if (a.correct) g.correct++;
    const choice = a.answer.kind === 'option' ? a.answer.optionId : `數值 ${a.answer.raw}`;
    g.choices[choice] = (g.choices[choice] ?? 0) + 1;
    m.set(k, g);
  }
  for (const r of reports) {
    const q = r.context?.questionId; if (!q) continue;
    for (const g of m.values()) if (g.questionId === q && g.revision === r.context.revision) { g.reports++; if (['pending', 'reviewing'].includes(r.status)) g.pendingReports++; }
  }
  return [...m.values()].map(({ s, ...g }) => ({ ...g, students: s.size })).sort((a, b) => a.questionId.localeCompare(b.questionId) || a.revision - b.revision);
}

/** 錯誤觀念：答錯次數最多、正確率最低的觀念標籤（至少 3 次作答才列入，避免樣本太少） */
export function weakTags(items: AttemptRecord[], min = 3): GroupStat[] {
  return groupAttempts(items, 'tag').filter((g) => g.attempts >= min && g.correct < g.attempts)
    .sort((a, b) => a.correct / a.attempts - b.correct / b.attempts || b.attempts - a.attempts).slice(0, 10);
}

/** CSV：UTF-8 BOM＋CRLF，Excel（繁體中文）開啟不亂碼 */
export function toCSV(rows: (string | number | boolean | null | undefined)[][]): string {
  const esc = (v: unknown) => { const t = v == null ? '' : String(v); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}

/** 加入代碼：去除易混淆字元（0/O、1/I/L），8 碼約 40 位元 */
export function newJoinCode(rand: () => number = Math.random): string {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 8; i++) s += A[Math.floor(rand() * A.length)];
  return s;
}
