// A tiny local web server for public/ that sends the same headers as vercel.json, so a
// Content-Security-Policy mistake shows up on your own machine and not first in production.
//   node tests/serve.mjs [port]      then open http://127.0.0.1:8000/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.avif': 'image/avif', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
};

export function start(port = 0) {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const pub = path.join(root, config.outputDirectory);
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (p.endsWith('/')) p += 'index.html';
    for (const rule of config.headers ?? []) {
      if (new RegExp('^' + rule.source + '$').test(p)) for (const h of rule.headers) res.setHeader(h.key, h.value);
    }
    let file = path.join(pub, p);
    if (!file.startsWith(pub + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.statusCode = 404;                       // like Vercel: missing addresses get public/404.html
      file = path.join(pub, '404.html');
    }
    res.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await start(Number(process.argv[2] ?? 8000));
  console.log(`http://127.0.0.1:${server.address().port}/`);
}
