#!/usr/bin/env node
/** 公開部署前檢查：dist/ 不得含私人資料、審閱題、未核准主題庫題、sourceRef、憑證。失敗時 exit 1。 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
const dir = process.argv[2] ?? 'dist';
const PUBLIC = process.argv.includes('--profile') && process.argv[process.argv.indexOf('--profile') + 1] === 'public';
const problems = [];
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(dir);
// Windows 路徑使用反斜線：比對資料夾名稱前先統一為 /（否則題庫檔檢查會被整段略過）
const inQuestions = (f) => f.replace(/\\/g, '/').includes('data/questions/');
for (const f of files) {
  const ext = extname(f).toLowerCase();
  if (['.pdf', '.docx', '.xlsx', '.pem', '.key', '.p12'].includes(ext)) problems.push('不允許的檔案類型：' + f);
  if (/review|private|overlay|service-account|adminsdk|chatgpt|approval|firebase/i.test(f)) problems.push('疑似私人檔案：' + f);
  if (['.json', '.js', '.html', '.css', '.md', '.txt'].includes(ext)) {
    const t = readFileSync(f, 'utf8');
    if (/"private_key"|BEGIN (RSA )?PRIVATE KEY|"client_secret"|"refresh_token"/.test(t)) problems.push('疑似私鑰：' + f);
    if (/ECONORIA_REVIEW_DATA|review-progress|"approvedHash"/.test(t)) problems.push('疑似審核中心資料或核准資料：' + f);
    if (/"sourceRef"\s*:\s*"[^"]/.test(t)) problems.push('公開題含 sourceRef：' + f);
    if (ext === '.json' && inQuestions(f)) {
      const d = JSON.parse(t);
      for (const q of d.questions ?? []) {
        const okDemo = q.mode === 'demo' && q.status === 'draft';
        if (!okDemo && q.status !== 'published') problems.push(`未發布題目出現在公開題庫：${q.id}（${f}）`);
        if (q.origin && q.mode !== 'demo' && q.status !== 'published') problems.push('主題庫未核准題：' + q.id);
      }
    }
  }
}
// 公開（學生）版：更嚴格——不得有示範題、教師模式題庫設定、source map；season 引用的題庫檔都必須存在且全為已發布題
if (PUBLIC) {
  for (const f of files) {
    if (f.endsWith('.map')) problems.push('公開版不得含 source map：' + f);
    if (/synthetic/i.test(f)) problems.push('公開版不得含合成驗收題：' + f);
    if (inQuestions(f)) for (const q of JSON.parse(readFileSync(f, 'utf8')).questions ?? []) {
      if (q.mode === 'demo') problems.push('公開版含示範題：' + q.id);
      if (!q.reviewedBy || !q.reviewedAt || !q.publishCategory) { if (q.origin) problems.push('公開題缺少教師核准欄位（reviewedBy／reviewedAt／publishCategory）：' + q.id); }
    }
  }
  const season = JSON.parse(readFileSync(join(dir, 'data/seasons/season-01.json'), 'utf8'));
  if (season.allowDemoQuestions !== false) problems.push('公開版 season.allowDemoQuestions 必須為 false');
  if (season.reviewQuestionFiles) problems.push('公開版 season 不得含 reviewQuestionFiles');
  // MVP-05.0.1：公開版包含教師管理中心，但它不得夾帶任何題庫內容；?cloud=mock／emulator 依 allowDemoQuestions=false 停用
  const th = files.find((f) => /[\\/]teacher\.html$/.test(f));
  if (th) {
    const html = readFileSync(th, 'utf8');
    if (!/name="robots"[^>]*noindex/.test(html)) problems.push('teacher.html 缺少 noindex（只是避免被搜尋，不是權限）');
    for (const f of files.filter((x) => /[\\/]app[\\/]teacher(-[\w-]+)?\.js$/.test(x))) {
      const js = readFileSync(f, 'utf8');
      if (/"stem"\s*:|"explanation"\s*:|ch0\d\.review|game-only-questions|econoria-overlay/.test(js)) problems.push('教師管理中心程式疑似夾帶題庫內容：' + f);
    }
  }

  for (const qf of season.questionFiles ?? []) if (!files.includes(join(dir, qf))) problems.push('season 引用不存在的題庫檔：' + qf);
}
const qfiles = files.filter((f) => inQuestions(f));
console.log(`[${PUBLIC ? '公開版' : '教師測試版'}] 檢查 ${files.length} 個檔案（題庫檔 ${qfiles.length}）：` + (problems.length ? `發現 ${problems.length} 個問題` : '通過'));
for (const p of problems) console.log(' - ' + p);
process.exit(problems.length ? 1 : 0);
