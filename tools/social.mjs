// Draw the link-preview card (1200 x 630) that chat apps and social sites show for the page.
//   node tools/social.mjs       (needs Playwright with Chromium and a Japanese serif font;
//                                see tools/README.md)
// The words are taken from public/index.html so the card cannot drift from the page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
// Playwright is looked up from tests/, where `npm install` puts it
const require = createRequire(new URL('../tests/', import.meta.url));
const { chromium } = require('playwright');

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const pick = re => html.match(re)[1].replace(/<wbr>/g, '').replace(/<[^>]+>/g, '').trim();
const title = pick(/<h1>(.*?)<\/h1>/s);
const kind = pick(/<p class="kind">(.*?)<\/p>/s);
const brand = pick(/<div class="brand">.*?<\/svg>(.*?)<\/div>/s);
const mark = html.match(/<svg class="mark".*?<\/svg>/s)[0];
const picture = pathToFileURL(path.join(root, 'public', 'img', 'desk-face-1920.webp')).href;

const page_html = `<!doctype html><html lang="ja"><meta charset="utf-8"><style>
  html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #fffdf7; }
  body { display: grid; grid-template-columns: 500px 700px; font-family: "Hiragino Sans", "Noto Sans CJK JP", sans-serif; color: #212f2c; }
  .text { padding: 64px 0 60px 68px; display: flex; flex-direction: column; }
  .brand { display: flex; align-items: center; gap: 14px; color: #1d5244; font-weight: 700; font-size: 27px; letter-spacing: .02em; }
  .mark { width: 40px; height: 40px; }
  .mark rect { stroke: #1d5244; stroke-width: 2; stroke-linejoin: round; }
  .mark-back { fill: none; } .mark-front { fill: #fffdf7; }
  .kind { margin-top: auto; display: flex; align-items: center; gap: 14px; color: #1d5244; font-weight: 700; font-size: 25px; letter-spacing: .04em; }
  .kind::before { content: ""; width: 44px; border-top: 3px solid #ab6d41; }
  h1 { margin: 18px 0 0; font: 600 68px/1.32 "Hiragino Mincho ProN", "Noto Serif CJK JP", serif; letter-spacing: .04em; font-feature-settings: "palt"; }
  .art { position: relative; }
  .art::after { content: ""; position: absolute; inset: 0 auto 0 0; width: 70px; background: linear-gradient(to right, #fffdf7, rgb(255 253 247 / 0)); }
  img { display: block; width: 700px; height: 630px; object-fit: cover; object-position: 50% 42%; }
</style>
<div class="text"><div class="brand">${mark}${brand}</div><p class="kind">${kind}</p><h1>${title.replace('時間が', '<br>時間が')}</h1></div>
<div class="art"><img src="${picture}" alt=""></div>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
const tmp = path.join(root, 'build', 'social.html');
fs.mkdirSync(path.dirname(tmp), { recursive: true });
fs.writeFileSync(tmp, page_html);
await page.goto(pathToFileURL(tmp).href, { waitUntil: 'networkidle' });
await page.screenshot({ path: path.join(root, 'public', 'og.jpg'), type: 'jpeg', quality: 88 });
await browser.close();
console.log('wrote public/og.jpg', fs.statSync(path.join(root, 'public', 'og.jpg')).size, 'bytes');
