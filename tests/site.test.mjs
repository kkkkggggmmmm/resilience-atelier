// Browser checks for the public sample.   cd tests && npm install && npm test
// They open public/ in Chromium behind the same headers as production and check the promises
// the README makes: fixed wording, no JavaScript, works by keyboard, readable on small screens.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const pub = path.join(root, 'public');
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'style.css'), 'utf8');

// The wording comes from the design master. A change here must be a decision, not an accident.
const FIXED_WORDING = {
  'title': '確認する時間がほしい｜レジリエンス・アトリエ',
  'h1': '確認する時間がほしい',
  '.lead': '同僚のひと言は同じ。机を囲んでいる時と、電話で話す時で、何が変わるでしょう。',
  'legend': '場面を切り替える',
  'label[for="face"]': '対面',
  'label[for="phone"]': '電話',
  'figcaption .in-person': '机を囲んで同僚が鉛筆で指した欄が見えます。',
  'figcaption .on-phone': '電話越しに相手が指した欄は見えません。',
  '.words h2': '同僚のひと言',
  'blockquote': '「この日付、確認できますか。」',
  '.reply:nth-of-type(1) h3': '確認の時間を頼むなら',
  '.reply:nth-of-type(1) p': '「確認して、午後にお返事します。」',
  '.reply:nth-of-type(2) h3': '欄を確かめるなら',
  '.reply .in-person': '対面「どの日付か、もう一度教えてください。」',
  '.reply .on-phone': '電話「どの欄か、読み上げてもらえますか。」',
  'summary': 'この場面で分かっていること',
  '.seen': '起きたこと書類の日付について尋ねられました。',
  '.felt': '本人の受け取り本人は「責められた気がした」と振り返ります。',
  '.open': 'まだ分からないこと同僚の意図と、時間を頼んだあとの相手の返事は未確認です。',
  '.foot h2': 'この見本について',
  '.foot p': '日本語を使う成人に向けた、架空の一場面です。レジリエンス・アトリエでの場面の見せ方を紹介しています。入力や登録は不要です。',
};
const WIDTHS = [280, 320, 360, 390, 414, 600, 768, 769, 1024, 1280, 1440];
const PHRASED = ['h1', '.lead', 'blockquote', '.reply p', 'figcaption span', '.layers dd', '.foot p', 'summary'];

let server, browser, url;
before(async () => {
  server = await start(0);
  url = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', ...options });
  const page = await context.newPage();
  const problems = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', e => problems.push(String(e)));
  page.on('response', r => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  page.on('requestfailed', r => problems.push(`failed ${r.url()}`));
  await page.goto(url, { waitUntil: 'networkidle' });
  return { page, context, problems };
}
const choose = async (page, id) => { await page.locator('#' + id).check(); await page.waitForTimeout(450); };

function luminance(rgb) {
  const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const hex = h => (h.length === 4 ? [1, 2, 3].map(i => parseInt(h[i] + h[i], 16)) : [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));

test('the page is plain HTML and CSS: no script, no inline style, nothing from other sites', () => {
  assert.doesNotMatch(html, /<script/i, 'no <script>');
  assert.doesNotMatch(html, /\sstyle\s*=/i, 'no style="" attributes (the Content-Security-Policy would block them)');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'no on...="" event attributes');
  assert.doesNotMatch(html + css, /(?:https?:)?\/\/(?!www\.w3\.org)/i, 'no absolute or protocol-relative URLs');
  assert.doesNotMatch(css, /@import/i, 'no @import');
});

test('every file the page asks for is in public/', () => {
  const refs = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\.\/[^"#]+)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/srcset="([^"]+)"/g)) for (const part of m[1].split(',')) refs.add(part.trim().split(/\s+/)[0]);
  for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) refs.add(m[1]);
  assert.ok(refs.size >= 18, 'found the references');
  for (const ref of refs) assert.ok(fs.existsSync(path.join(pub, ref)), `${ref} exists`);
});

test('security headers arrive and the page breaks none of them', async () => {
  const { page, context, problems } = await open();
  const res = await page.request.get(url);
  const csp = res.headers()['content-security-policy'];
  for (const part of ["default-src 'none'", "style-src 'self'", "img-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'"]) {
    assert.ok(csp.includes(part), `CSP has ${part}`);
  }
  assert.equal(res.headers()['x-content-type-options'], 'nosniff');
  assert.equal(res.headers()['referrer-policy'], 'no-referrer');
  assert.equal(res.headers()['x-frame-options'], 'DENY');
  assert.equal(res.headers()['cross-origin-opener-policy'], 'same-origin');
  assert.match(res.headers()['permissions-policy'], /camera=\(\), geolocation=\(\)/);
  await choose(page, 'phone');
  await page.locator('summary').click();
  assert.deepEqual(problems, [], 'no console errors, blocked or missing files');
  await context.close();
});

test('the fixed wording is unchanged', async () => {
  const { page, context } = await open();
  for (const [selector, expected] of Object.entries(FIXED_WORDING)) {
    const actual = selector === 'title' ? await page.title()
      : (await page.locator(selector).first().evaluate(el => el.textContent)).replace(/\s+/g, '');
    assert.equal(actual, expected, selector);
  }
  // each option is named once for screen readers, with the same word that is shown
  for (const id of ['face', 'phone']) {
    assert.equal(await page.locator('#' + id).getAttribute('aria-label'), FIXED_WORDING[`label[for="${id}"]`], `${id} name`);
  }
  const alts = await page.locator('.stage img').evaluateAll(els => els.map(e => e.alt));
  assert.equal(alts[0], '同僚が鉛筆で、机の上の書類の一か所を指している。');
  assert.equal(alts[1], '同じ机の同じ書類。そばに通話中の電話があるだけで、欄を指す手はない。');
  assert.equal(await page.locator('meta[name=description]').getAttribute('content'),
    'レジリエンス・アトリエの場面見本。同僚の同じひと言が、対面と電話でどう聞こえるかを見比べられます。');
  await context.close();
});

test('the switch works by keyboard and shows exactly one setting to sight and to screen readers', async () => {
  const { page, context } = await open({ viewport: { width: 1024, height: 768 } });
  const shown = () => page.evaluate(() => Object.fromEntries(['in-person', 'on-phone'].map(c =>
    [c, [...document.querySelectorAll('.' + c)].map(el => getComputedStyle(el).visibility)])));
  assert.deepEqual(await shown(), { 'in-person': ['visible', 'visible', 'visible'], 'on-phone': ['hidden', 'hidden', 'hidden'] });
  await page.keyboard.press('Tab');   // skip link
  await page.keyboard.press('Tab');   // about link
  await page.keyboard.press('Tab');   // the switch
  assert.equal(await page.evaluate(() => document.activeElement.id), 'face');
  const ring = await page.evaluate(() => getComputedStyle(document.querySelector('label[for="face"]')).outlineStyle);
  assert.equal(ring, 'solid', 'the focused option shows a focus ring');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(450);
  assert.equal(await page.evaluate(() => document.querySelector('input:checked').id), 'phone');
  assert.deepEqual(await shown(), { 'in-person': ['hidden', 'hidden', 'hidden'], 'on-phone': ['visible', 'visible', 'visible'] });
  const tree = await page.locator('#scene').ariaSnapshot();
  assert.match(tree, /radio "対面"\n\s+- radio "電話" \[checked\]/, 'two named options, the second one chosen');
  assert.doesNotMatch(tree, /text: 対面 電話/, 'the visible labels are not read out a second time');
  assert.match(tree, /読み上げて/, 'the phone line is exposed');
  assert.doesNotMatch(tree, /もう一度/, 'the in-person line is not');
  assert.doesNotMatch(tree, /一か所を指している/, 'nor the in-person picture');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'SUMMARY');
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('.layers dl').isVisible(), 'the notes open with Enter');
  await context.close();
});

test('on a phone the switch stays in view while the words scroll past, and still works there', async () => {
  const { page, context } = await open({ viewport: { width: 390, height: 700 } });
  const top = selector => page.locator(selector).evaluate(el => Math.round(el.getBoundingClientRect().top));
  assert.ok(await top('.spread') > await top('#face') + 44, 'at rest the switch sits above the card');
  await page.locator('.reply').last().evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(150);
  assert.ok(await page.evaluate(() => scrollY) > 300, 'the page has scrolled');
  const y = await top('#face');
  assert.ok(y >= 0 && y <= 16, `the switch is pinned near the top of the screen (${y}px)`);
  assert.equal(await top('.switch-thumb'), await top('label[for="face"]'), 'its parts stay aligned');
  await choose(page, 'phone');
  assert.ok(await page.locator('.reply .on-phone').isVisible(), 'and switching from there shows the other line');
  await context.close();
});

test('switching never moves the page: both settings take the same room', async () => {
  for (const width of [320, 390, 768, 1280]) {
    const { page, context } = await open({ viewport: { width, height: 900 } });
    const box = () => page.locator('.spread').evaluate(el => el.getBoundingClientRect().height);
    const before = await box();
    await choose(page, 'phone');
    assert.equal(await box(), before, `card height stays the same at ${width}px`);
    await context.close();
  }
});

test('layout holds from 280px to 1440px: no sideways scrolling, 44px touch targets, pictures in shape', async () => {
  for (const width of WIDTHS) {
    const { page, context } = await open({ viewport: { width, height: 900 } });
    const m = await page.evaluate(() => {
      const box = s => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
      return {
        scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
        targets: { face: box('#face'), phone: box('#phone'), summary: box('summary'), about: box('.mast a') },
        images: [...document.querySelectorAll('.stage img')].map(i => [i.naturalWidth, i.naturalHeight, i.getBoundingClientRect().width, i.getBoundingClientRect().height]),
      };
    });
    assert.ok(m.scroll <= m.client, `no horizontal overflow at ${width}px`);
    for (const [name, [w, h]] of Object.entries(m.targets)) assert.ok(w >= 44 && h >= 44, `${name} is at least 44x44 at ${width}px (${w}x${h})`);
    for (const [nw, nh, w, h] of m.images) {
      assert.ok(nw > 0, 'picture loaded');
      assert.ok(Math.abs(nw / nh - 1.25) < 0.01 && Math.abs(w / h - 1.25) < 0.01, 'picture is 5:4 and not stretched');
    }
    await context.close();
  }
});

test('text enlarged to 200 % still fits the screen', async () => {
  for (const width of [320, 390, 768, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'ja-JP' });
    const page = await context.newPage();
    // the page forbids injected styles, so enlarge the text by amending the stylesheet on its way in
    await page.route('**/style.css', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()) + '\nhtml { font-size: 200%; }' });
    });
    await page.goto(url, { waitUntil: 'networkidle' });
    for (const state of ['face', 'phone']) {
      await choose(page, state);
      const m = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth, root: getComputedStyle(document.documentElement).fontSize }));
      assert.equal(m.root, '32px', 'the text really is enlarged');
      assert.ok(m.scroll <= m.client, `no horizontal overflow at ${width}px with 200 % text (${state})`);
    }
    await context.close();
  }
});

test('lines break only between phrases, never inside a word', async () => {
  for (const width of WIDTHS) {
    const { page, context } = await open({ viewport: { width, height: 900 } });
    for (const state of ['face', 'phone']) {
      await choose(page, state);
      await page.locator('details').evaluate(d => { d.open = true; });
      const bad = await page.evaluate(selectors => {
        const out = [];
        for (const el of document.querySelectorAll(selectors.join(','))) {
          if (getComputedStyle(el).visibility === 'hidden') continue;
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let last = null, first = true;
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement.closest('.chip, strong')) { last = null; first = true; continue; }
            for (let i = 0; i < node.data.length; i++) {
              const range = document.createRange();
              range.setStart(node, i); range.setEnd(node, i + 1);
              const rect = range.getClientRects()[0];
              if (!rect) continue;
              const top = Math.round(rect.top);
              // a new line is fine at the start of a text node (that is where a <wbr> sits)
              if (last !== null && Math.abs(top - last) > 4 && i !== 0) out.push(`${el.textContent.trim().slice(0, 14)}… breaks before "${node.data.slice(i, i + 3)}"`);
              last = top; first = false;
            }
          }
        }
        return out;
      }, PHRASED);
      assert.deepEqual(bad, [], `at ${width}px (${state})`);
    }
    await context.close();
  }
});

test('accessibility scan (axe) finds nothing, in light and dark, both settings, notes open', async () => {
  for (const colorScheme of ['light', 'dark']) {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      const { page, context } = await open({ colorScheme, viewport });
      for (const state of ['face', 'phone']) {
        await choose(page, state);
        await page.locator('details').evaluate(d => { d.open = true; });
        await page.evaluate(axeSource);
        const result = await page.evaluate(() => axe.run(document));
        assert.deepEqual(result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`), [],
          `${colorScheme} ${viewport.width}px ${state}`);
      }
      await context.close();
    }
  }
});

test('the switch outline, its selected option and the focus ring stand out (3:1) in light and dark', () => {
  const block = (media) => {
    const text = media ? css.slice(css.indexOf('@media (prefers-color-scheme: dark)')) : css;
    const tokens = {};
    for (const m of text.slice(0, text.indexOf('}\n')).matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6}|#[0-9a-f]{3})\b/g)) tokens[m[1]] = hex(m[2]);
    return tokens;
  };
  for (const [name, t] of [['light', block(false)], ['dark', { ...block(false), ...block(true) }]]) {
    assert.ok(contrast(t.control, t.page) >= 3, `${name}: switch outline on the card`);
    assert.ok(contrast(t.control, t.paper) >= 3, `${name}: switch outline on the page`);
    assert.ok(contrast(t.green, t.page) >= 3, `${name}: selected option`);
    assert.ok(contrast(t.focus, t.paper) >= 3 && contrast(t.focus, t.page) >= 3, `${name}: focus ring`);
    assert.ok(contrast(t['on-green'], t.green) >= 4.5, `${name}: label on the selected option`);
    assert.ok(contrast(t.muted, t.paper) >= 4.5 && contrast(t.muted, t.page) >= 4.5, `${name}: quiet text`);
  }
});

test('print: one sheet of A4 with both settings side by side and the notes open', async () => {
  const { page, context } = await open({ viewport: { width: 1024, height: 768 } });
  const pdf = await page.pdf({ format: 'A4' });
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length, 1, 'one page');
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(100);
  const m = await page.evaluate(() => ({
    views: [...document.querySelectorAll('.in-person, .on-phone')].map(el => getComputedStyle(el).visibility + getComputedStyle(el).opacity),
    pictures: [...document.querySelectorAll('.stage picture')].map(el => Math.round(el.getBoundingClientRect().left)),
    notes: document.querySelector('.layers dl').getBoundingClientRect().height,
    controls: [...document.querySelectorAll('.switch-label, legend, .mast a')].map(el => getComputedStyle(el).display),
  }));
  assert.ok(m.views.every(v => v === 'visible1'), 'both settings are printed');
  assert.ok(m.pictures[1] > m.pictures[0] + 100, 'the two pictures sit side by side');
  assert.ok(m.notes > 60, 'the notes are printed although they were closed on screen');
  assert.ok(m.controls.every(d => d === 'none'), 'the switch and the page link are left out');
  await context.close();
});

test('people who ask for less motion get an instant switch', async () => {
  const { page, context } = await open({ reducedMotion: 'reduce' });
  const durations = await page.evaluate(() => [...document.querySelectorAll('.on-phone, .in-person, .switch-thumb')]
    .map(el => getComputedStyle(el).transitionDuration));
  assert.ok(durations.every(d => d.split(',').every(part => parseFloat(part) === 0)), durations.join(' | '));
  await context.close();
});

test('the two pictures are the same desk: everything away from the hand and the phone matches', async () => {
  const { page, context } = await open({ viewport: { width: 700, height: 700 } });
  const difference = await page.evaluate(async () => {
    const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const [a, b] = await Promise.all(['./img/desk-face-640.webp', './img/desk-phone-640.webp'].map(load));
    const px = img => { const c = document.createElement('canvas'); c.width = 640; c.height = 512; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g; };
    const [ga, gb] = [px(a), px(b)];
    const mean = (x, y, w, h) => { const p = ga.getImageData(x, y, w, h).data, q = gb.getImageData(x, y, w, h).data; let s = 0; for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]); return s / p.length; };
    return {
      same: { yourHand: mean(30, 300, 180, 180), dateFieldBelow: mean(230, 285, 150, 40), emptyDesk: mean(430, 390, 180, 100) },
      changed: { colleague: mean(110, 20, 200, 190), phone: mean(470, 150, 120, 180) },
    };
  });
  for (const [part, d] of Object.entries(difference.same)) assert.ok(d < 2.5, `${part} is the same in both pictures (${d.toFixed(2)})`);
  for (const [part, d] of Object.entries(difference.changed)) assert.ok(d > 6, `${part} really differs (${d.toFixed(2)})`);
  await context.close();
});

test('the page stays light: under 160 kB on a phone with a sharp screen', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ja-JP' });
  const page = await context.newPage();
  const sizes = {};
  page.on('response', async r => { sizes[new URL(r.url()).pathname] = (await r.body().catch(() => Buffer.alloc(0))).length; });
  await page.goto(url, { waitUntil: 'networkidle' });
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  assert.ok(total < 160_000, `total ${total} bytes: ${JSON.stringify(sizes)}`);
  assert.ok(sizes['/'] < 12_000 && sizes['/style.css'] < 14_000, 'HTML and CSS stay small');
  await context.close();
});
