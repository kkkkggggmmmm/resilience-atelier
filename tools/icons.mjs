// Draw the browser-tab and home-screen icons from public/icon.svg.
//   node tools/icons.mjs        (needs Playwright with Chromium: run `npm install` in tests/ first)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
// Playwright is looked up from tests/, where `npm install` puts it
const require = createRequire(new URL('../tests/', import.meta.url));
const { chromium } = require('playwright');

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const svg = fs.readFileSync(path.join(root, 'public', 'icon.svg'), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();

async function png(size, { bleed = false } = {}) {
  // home-screen icons are masked by the phone, so they get a full-bleed background
  const art = bleed ? svg.replace('rx="7"', 'rx="0"') : svg;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;background:transparent">${art.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
  return page.screenshot({ omitBackground: true });
}

fs.writeFileSync(path.join(root, 'public', 'apple-touch-icon.png'), await png(180, { bleed: true }));

// favicon.ico holding 16, 32 and 48 pixel PNGs
const images = [await png(16), await png(32), await png(48)];
const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = 6 + 16 * images.length;
const entries = images.map((img, i) => {
  const size = [16, 32, 48][i];
  const e = Buffer.alloc(16);
  e.writeUInt8(size, 0); e.writeUInt8(size, 1);
  e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
  e.writeUInt32LE(img.length, 8); e.writeUInt32LE(offset, 12);
  offset += img.length;
  return e;
});
fs.writeFileSync(path.join(root, 'public', 'favicon.ico'), Buffer.concat([header, ...entries, ...images]));
await browser.close();
console.log('icons written');
