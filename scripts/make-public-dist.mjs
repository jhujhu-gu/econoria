#!/usr/bin/env node
/**
 * 公開（學生）版建置設定：在 vite build／build-esbuild 之後執行，就地清理 dist/。
 *  - 移除示範題（mode=demo）與任何含未發布題目的題庫檔
 *  - season：allowDemoQuestions=false、移除 reviewQuestionFiles、questionFiles 只保留留下來的檔案
 *  - 移除 source map、教師測試／審閱用檔案（教師管理中心 teacher.html 保留，見 docs/TEACHER_CENTER_ACCESS_SPEC.md）
 * 因此公開網址即使加上 ?teacher=1 或 ?review=1 也取不到任何私題或測試題。
 *   node scripts/make-public-dist.mjs dist
 */
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2] ?? 'dist';
const removed = [];
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
// 教師管理中心（teacher.html＋app/teacher.*）保留：它不含任何題庫或私人資料，權限完全由 Google 登入＋teacherRoles＋安全規則控制。
const TEACHER_CENTER = /^[\\/](teacher\.html|app[\\/]teacher(-[\w-]+)?\.(js|css))$/;
for (const f of walk(dir)) {
  const rel = f.slice(dir.length);
  if (TEACHER_CENTER.test(rel)) continue;
  if (/\.map$/.test(f) || /(review|private|teacher|approval|overlay|synthetic)/i.test(rel)) { rmSync(f, { force: true }); removed.push(f); }
}
const qdir = join(dir, 'data/questions');
const kept = [];
if (existsSync(qdir)) for (const f of readdirSync(qdir)) {
  const p = join(qdir, f);
  const d = JSON.parse(readFileSync(p, 'utf8'));
  const qs = d.questions ?? [];
  const publicOnly = qs.filter((q) => q.mode !== 'demo' && q.status === 'published');
  if (!publicOnly.length || publicOnly.length !== qs.length) {
    if (publicOnly.length) { writeFileSync(p, JSON.stringify({ ...d, questions: publicOnly })); kept.push(`data/questions/${f}`); }
    else { rmSync(p); removed.push(p); }
  } else kept.push(`data/questions/${f}`);
}
const sp = join(dir, 'data/seasons/season-01.json');
const season = JSON.parse(readFileSync(sp, 'utf8'));
season.allowDemoQuestions = false;
delete season.reviewQuestionFiles;
season.questionFiles = (season.questionFiles ?? []).filter((f) => kept.includes(f));
writeFileSync(sp, JSON.stringify(season, null, 1));
writeFileSync(join(dir, 'BUILD_PROFILE.json'), JSON.stringify({ profile: 'public', builtAt: new Date().toISOString(), questionFiles: season.questionFiles }, null, 1));
console.log(`公開版清理完成：保留題庫檔 ${kept.length}（${kept.join('、') || '無'}），移除 ${removed.length} 個檔案。`);
