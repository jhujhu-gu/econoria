import { defineConfig } from 'vite';
import { createReadStream, existsSync } from 'node:fs';
import { join, normalize } from 'node:path';

/**
 * GitHub Pages：https://jhujhu-gu.github.io/econoria/ → base '/econoria/'。
 * `npm run dev:review`：僅在本機開發伺服器把 private/review/questions 提供為 /data/review/，
 * 讓教師以 ?review=1 審閱轉換後的未公開題；此資料夾永遠不會進入 build 產物。
 */
export default defineConfig(({ mode }) => ({
  base: '/econoria/',
  build: { outDir: 'dist', assetsDir: 'app', sourcemap: false, rollupOptions: {
    input: { main: 'index.html', teacher: 'teacher.html' },
    // 固定命名規則：make-public-dist／check-public 依檔名辨識教師管理中心（app/teacher-<hash>.js）
    output: { entryFileNames: 'app/[name]-[hash].js', chunkFileNames: 'app/chunk-[hash].js', assetFileNames: 'app/[name]-[hash][extname]' },
  } },
  plugins: mode === 'review' ? [{
    name: 'econoria-review-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /\/data\/review\/([\w.-]+\.json)$/.exec(req.url?.split('?')[0] ?? '');
        if (!m) return next();
        const file = normalize(join(process.cwd(), 'private/review/questions', m[1]));
        if (!existsSync(file)) { res.statusCode = 404; return res.end(); }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        createReadStream(file).pipe(res);
      });
    },
  }] : [],
}));
