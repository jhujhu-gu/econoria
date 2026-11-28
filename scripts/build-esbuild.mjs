#!/usr/bin/env node
/** 備用建置（無法安裝 Vite 時使用）：esbuild 打包 src/main.ts，複製 public/ 到 dist/。產物與 vite build 等效，路徑全為相對，可放在 /econoria/ 下。 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let esbuild;
for (const p of ['esbuild', '/opt/npm-tools/node_modules/esbuild']) { try { esbuild = require(p); break; } catch { /* next */ } }
if (!esbuild) { console.error('找不到 esbuild，請先 npm install'); process.exit(1); }
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/app', { recursive: true });
cpSync('public', 'dist', { recursive: true });
// 兩個入口：遊戲（index.html）與教師管理中心（teacher.html）
await esbuild.build({ entryPoints: { main: 'src/main.ts', teacher: 'src/teacher/main.ts' }, bundle: true, minify: true, format: 'esm', target: 'es2020', outdir: 'dist/app', loader: { '.css': 'css' }, legalComments: 'none' });
for (const [page, entry, src] of [['index.html', 'main', '/src/main.ts'], ['teacher.html', 'teacher', '/src/teacher/main.ts']]) {
  const html = readFileSync(page, 'utf8')
    .replace(`<script type="module" src="${src}"></script>`, `<script type="module" src="./app/${entry}.js"></script>`)
    .replace('</head>', `  <link rel="stylesheet" href="./app/${entry}.css" />\n</head>`);
  writeFileSync('dist/' + page, html);
}
console.log('dist/ 建置完成');
