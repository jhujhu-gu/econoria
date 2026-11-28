#!/usr/bin/env node
/** 以 GitHub Pages 相同的子路徑 /econoria/ 提供 dist/（本機預覽與 E2E 測試用）。
 *  node scripts/serve-dist.mjs dist [--port 4173] [--review private/review/questions] */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const root = resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 4173;
const ri = process.argv.indexOf('--review');
const reviewDir = ri > 0 ? resolve(process.argv[ri + 1]) : null;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url === '/' ) { res.writeHead(302, { Location: '/econoria/' }); return res.end(); }
  if (!url.startsWith('/econoria/')) { res.writeHead(404); return res.end('not found'); }
  let rel = url.slice('/econoria/'.length) || 'index.html';
  let base = root;
  if (reviewDir && rel.startsWith('data/review/')) { base = reviewDir; rel = rel.slice('data/review/'.length); }
  const file = normalize(join(base, rel));
  if (!file.startsWith(base) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
  createReadStream(file).pipe(res);
}).listen(port, () => console.log(`http://localhost:${port}/econoria/` + (reviewDir ? '  （審閱模式：加 ?review=1）' : '')));
