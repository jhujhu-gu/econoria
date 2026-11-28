import type { Question, QuestionFile, SeasonData } from '../types.ts';
import { nodeForSection, validateQuestion } from './validate.ts';

export type PoolKind = 'official' | 'demo' | 'review';

export interface BankIssue { questionId: string; file: string; reason: string }

export interface NodePool { nodeId: string; kind: PoolKind | null; questions: Question[] }

/**
 * 題庫：依節點分池。正式題（published）、教師審閱題（review）、示範題（demo）三者分離，
 * 同一場戰鬥只會取自同一種池，不混用。優先序：official → review（僅審閱模式）→ demo。
 */
export class QuestionBank {
  readonly byId = new Map<string, Question>();
  readonly pools = new Map<string, Record<PoolKind, Question[]>>();
  readonly issues: BankIssue[] = [];
  readonly missingFiles: string[] = [];

  private season: SeasonData;
  private opts: { allowDemo: boolean; reviewMode: boolean };
  constructor(season: SeasonData, opts: { allowDemo: boolean; reviewMode: boolean }) {
    this.season = season; this.opts = opts;
    for (const n of season.nodes) this.pools.set(n.id, { official: [], demo: [], review: [] });
  }

  add(file: string, data: QuestionFile | null, source: 'public' | 'review') {
    if (!data || data.schemaVersion !== 1 || !Array.isArray(data.questions)) {
      this.missingFiles.push(file);
      return;
    }
    for (const q of data.questions) {
      const errs = validateQuestion(q);
      if (errs.length) { this.issues.push({ questionId: q?.id ?? '?', file, reason: errs.join('；') }); continue; }
      if (this.byId.has(q.id)) { this.issues.push({ questionId: q.id, file, reason: '題目 ID 重複，略過' }); continue; }
      const nodeId = nodeForSection(this.season, q.section);
      if (!nodeId) { this.issues.push({ questionId: q.id, file, reason: `section ${q.section ?? 'null'} 不在本季範圍，不入池` }); continue; }
      let kind: PoolKind | null = null;
      if (source === 'review') kind = this.opts.reviewMode && q.status !== 'retired' ? 'review' : null;
      else if (q.mode === 'demo') kind = this.opts.allowDemo && q.status !== 'retired' ? 'demo' : null;
      else if (q.status === 'published') kind = 'official';
      if (!kind) { this.issues.push({ questionId: q.id, file, reason: `狀態 ${q.status}${q.mode ? '/' + q.mode : ''} 不開放` }); continue; }
      this.byId.set(q.id, q);
      this.pools.get(nodeId)![kind].push(q);
    }
  }

  nodePool(nodeId: string): NodePool {
    const p = this.pools.get(nodeId);
    if (!p) return { nodeId, kind: null, questions: [] };
    for (const k of ['official', 'review', 'demo'] as PoolKind[]) {
      if (p[k].length) return { nodeId, kind: k, questions: p[k] };
    }
    return { nodeId, kind: null, questions: [] };
  }

  /** 區域守護者：整區同一種池（取該區第一個可用池種類） */
  chapterPool(chapter: string): { kind: PoolKind | null; questions: Question[] } {
    const nodes = this.season.nodes.filter((n) => n.chapter === chapter);
    for (const k of ['official', 'review', 'demo'] as PoolKind[]) {
      const qs = nodes.flatMap((n) => this.pools.get(n.id)?.[k] ?? []);
      if (qs.length) return { kind: k, questions: qs };
    }
    return { kind: null, questions: [] };
  }

  /** 指定池種類的整區題目（最終試煉用：全區同一種池） */
  chapterPoolOfKind(chapter: string, kind: PoolKind): Question[] {
    return this.season.nodes.filter((n) => n.chapter === chapter).flatMap((n) => this.pools.get(n.id)?.[kind] ?? []);
  }

  nodeOf(q: Question): string | null { return nodeForSection(this.season, q.section); }
}
