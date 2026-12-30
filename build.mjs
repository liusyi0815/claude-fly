// 打包成單一 HTML：npm run build；開發：npm run dev
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, watch } from 'node:fs';
import { createServer } from 'node:http';

const OUT = 'claude-fly.html', PAGE = 'docs/index.html'; // docs/ 是 GitHub Pages 的網頁
async function make() {
  const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'eof' });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const html = readFileSync('src/index.html', 'utf8').replace('/*BUNDLE*/', () => js);
  mkdirSync('docs', { recursive: true }); for (const f of [OUT, PAGE]) writeFileSync(f, html);
  console.log(`${OUT} ${(js.length / 1024) | 0} KB`);
}
await make();
if (process.argv.includes('--serve')) {
  const port = Number(process.env.PORT) || 5179;
  let t; watch('src', () => { clearTimeout(t); t = setTimeout(() => make().catch((e) => console.error(e.message)), 80); });
  createServer((q, s) => { s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); s.end(readFileSync(OUT)); })
    .listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
}
