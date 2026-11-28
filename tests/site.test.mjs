// Browser checks for the public sample.   cd tests && npm install && npm test
// They open public/ in Chromium behind the headers from vercel.json and check the promises the
// README makes: fixed wording, no JavaScript, works by keyboard and by touch, readable on small
// screens and on paper.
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
const notFound = fs.readFileSync(path.join(pub, '404.html'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'style.css'), 'utf8');

// ---------------------------------------------------------------------------------------------
// The wording comes from the design master. A change here must be a decision, not an accident.
// PAGE_TEXT is everything a reader can see, in page order (both settings are in the page).
const PAGE_TEXT = [
  '場面へ移動',
  'レジリエンス・アトリエ',
  'この見本について',
  '職場の場面見本',
  '確認する時間がほしい',
  '同僚のひと言は同じ。机を囲んでいる時と、電話で話す時で、何が変わるでしょう。',
  '場面を切り替える',
  '対面', '電話',
  '机を囲んで同僚が鉛筆で指した欄が見えます。',
  '電話越しに相手が指した欄は見えません。',
  '同僚のひと言',
  '「この日付、確認できますか。」',
  '確認の時間を頼むなら',
  '「確認して、午後にお返事します。」',
  '欄を確かめるなら',
  '対面では「どの日付か、もう一度教えてください。」',
  '電話では「どの欄か、読み上げてもらえますか。」',
  'この場面で分かっていること',
  '起きたこと', '書類の日付について尋ねられました。',
  '本人の受け取り', '本人は「責められた気がした」と振り返ります。',
  'まだ分からないこと', '同僚の意図と、時間を頼んだあとの相手の返事は未確認です。',
  'この見本について',
  '日本語を使う成人に向けた、架空の一場面です。レジリエンス・アトリエでの場面の見せ方を紹介しています。入力や登録は不要です。',
];
// Words that are heard but not seen: picture descriptions and names for screen readers.
const SPOKEN = {
  alt: ['同僚が鉛筆で、机の上の書類の一か所を指している。', '対面のときと同じ机と書類。そばに通話中の電話があり、書類を指す同僚の手はない。'],
  'aria-label': ['対面', '電話', '架空のやりとり'],
};
const HEAD = {
  title: '確認する時間がほしい｜レジリエンス・アトリエ',
  description: 'レジリエンス・アトリエの場面見本。同僚の同じひと言が、対面と電話でどう聞こえるかを見比べられます。',
};
const WIDTHS = [280, 300, 320, 360, 390, 414, 600, 768, 769, 1024, 1280, 1440];
const PHRASED = 'h1, h3, .lead, blockquote, .reply p, figcaption span, .layers dt, .layers dd, .foot p, summary';
const PICTURES = ['face', 'phone'].flatMap(name => [640, 960, 1280, 1920].flatMap(w => ['avif', 'webp'].map(ext => ({ file: `./img/desk-${name}-${w}.${ext}`, w }))));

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

// Most checks do not care about the fade, so they ask for reduced motion and need not wait for it.
async function open(options = {}, address = url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', reducedMotion: 'reduce', ...options });
  const page = await context.newPage();
  const problems = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', e => problems.push(String(e)));
  page.on('response', r => { if (r.status() >= 400 && r.url() !== address) problems.push(`${r.status()} ${r.url()}`); });
  page.on('requestfailed', r => problems.push(`failed ${r.url()}`));
  await page.goto(address, { waitUntil: 'networkidle' });
  return { page, context, problems };
}
const choose = (page, id) => page.locator('#' + id).check();
const chosen = page => page.evaluate(() => document.querySelector('input:checked').id);
const shown = page => page.evaluate(() => Object.fromEntries(['in-person', 'on-phone'].map(c =>
  [c, [...document.querySelectorAll('.' + c)].map(el => getComputedStyle(el).visibility)])));
const box = (page, selector) => page.locator(selector).evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });

function luminance(rgb) {
  const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const hex = h => (h.length === 4 ? [1, 2, 3].map(i => parseInt(h[i] + h[i], 16)) : [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));

// ---------------------------------------------------------------------------------------------
test('the pages are plain HTML and CSS: no script, no inline style, nothing from other sites', () => {
  for (const [name, source] of [['index.html', html], ['404.html', notFound]]) {
    assert.doesNotMatch(source, /<script/i, `${name}: no <script>`);
    assert.doesNotMatch(source, /\sstyle\s*=/i, `${name}: no style="" attributes (the Content-Security-Policy would block them)`);
    assert.doesNotMatch(source, /\son[a-z]+\s*=/i, `${name}: no on...="" event attributes`);
    // the page's own address may be written out in full where the README says so (canonical, og:url, og:image)
    const rest = source.replace(/<link rel="canonical"[^>]*>|<meta property="og:(?:url|image)"[^>]*>/g, '');
    assert.doesNotMatch(rest, /(?:https?:)?\/\//i, `${name}: nothing else points at another site`);
  }
  assert.doesNotMatch(css, /(?:https?:)?\/\/|@import/i, 'the stylesheet loads nothing');
});

test('every file the pages ask for is in public/, and every picture is what its name says', async () => {
  const refs = new Set();
  for (const source of [html, notFound]) {
    for (const m of source.matchAll(/(?:src|href)="\.?(\/[^"#]+)"/g)) refs.add(m[1]);
    for (const m of source.matchAll(/srcset="([^"]+)"/g)) for (const part of m[1].split(',')) refs.add(part.trim().split(/\s+/)[0].replace(/^\./, ''));
  }
  for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) refs.add('/' + m[1].replace(/^\.?\//, ''));
  assert.ok(refs.size >= 20, `found the references (${refs.size})`);
  for (const ref of refs) assert.ok(fs.existsSync(path.join(pub, ref)), `${ref} exists`);
  for (const { file } of PICTURES) assert.ok(html.includes(file + ' '), `${file} is offered in a srcset`);

  const { page, context } = await open();
  const sizes = await page.evaluate(files => Promise.all(files.map(({ file }) => new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve([img.naturalWidth, img.naturalHeight]);
    img.onerror = () => resolve([0, 0]);
    img.src = file;
  }))), PICTURES);
  PICTURES.forEach(({ file, w }, i) => assert.deepEqual(sizes[i], [w, w * 4 / 5], `${file} decodes at ${w} x ${w * 4 / 5}`));
  await context.close();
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

test('the fixed wording is unchanged: everything seen, everything spoken, title and description', async () => {
  const { page, context } = await open();
  const seen = (await page.evaluate(() => document.body.textContent)).replace(/\s+/g, '');
  const expected = PAGE_TEXT.join('');
  if (seen !== expected) {                      // point at the first place that differs
    let i = 0;
    while (seen[i] === expected[i]) i++;
    assert.fail(`the page text differs from the fixed wording near "…${expected.slice(Math.max(0, i - 12), i + 12)}…" (page has "…${seen.slice(Math.max(0, i - 12), i + 12)}…")`);
  }
  for (const [attribute, values] of Object.entries(SPOKEN)) {
    assert.deepEqual(await page.locator(`[${attribute}]`).evaluateAll((els, a) => els.map(e => e.getAttribute(a)), attribute), values, attribute);
  }
  assert.equal(await page.title(), HEAD.title);
  assert.equal(await page.locator('meta[name=description]').getAttribute('content'), HEAD.description);
  assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), HEAD.title);
  assert.equal(await page.locator('meta[property="og:description"]').getAttribute('content'), HEAD.description);
  await context.close();
});

test('the switch works by keyboard and shows exactly one setting to sight and to screen readers', async () => {
  const { page, context } = await open({ viewport: { width: 1024, height: 768 } });
  assert.deepEqual(await shown(page), { 'in-person': ['visible', 'visible', 'visible'], 'on-phone': ['hidden', 'hidden', 'hidden'] });
  await page.keyboard.press('Tab');   // skip link
  await page.keyboard.press('Tab');   // about link
  await page.keyboard.press('Tab');   // the switch
  assert.equal(await page.evaluate(() => document.activeElement.id), 'face');
  const ring = await page.evaluate(() => getComputedStyle(document.querySelector('label[for="face"]')).outlineStyle);
  assert.equal(ring, 'solid', 'the focused option shows a focus ring');
  await page.keyboard.press('ArrowRight');
  assert.equal(await chosen(page), 'phone');
  assert.deepEqual(await shown(page), { 'in-person': ['hidden', 'hidden', 'hidden'], 'on-phone': ['visible', 'visible', 'visible'] });
  const tree = await page.locator('#scene').ariaSnapshot();
  assert.match(tree, /radio "対面"\n\s+- radio "電話" \[checked\]/, 'two named options, the second one chosen');
  assert.doesNotMatch(tree, /text: 対面 電話/, 'the visible labels are not read out a second time');
  assert.match(tree, /読み上げて/, 'the phone line is exposed');
  assert.doesNotMatch(tree, /もう一度/, 'the in-person line is not');
  assert.doesNotMatch(tree, /一か所を指している/, 'nor the in-person picture');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await chosen(page), 'face');
  assert.deepEqual(await shown(page), { 'in-person': ['visible', 'visible', 'visible'], 'on-phone': ['hidden', 'hidden', 'hidden'] }, 'and back again');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'SUMMARY');
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('.layers dl').isVisible(), 'the notes open with Enter');
  await context.close();
});

test('a click or tap anywhere on a visible option chooses that option, at rest and when pinned', async () => {
  const { page, context } = await open({ viewport: { width: 390, height: 700 } });
  for (const pinned of [false, true]) {
    if (pinned) await page.locator('.reply').last().evaluate(el => el.scrollIntoView({ block: 'center' }));
    for (const [id, other] of [['phone', 'face'], ['face', 'phone'], ['phone', 'face']]) {
      const label = await box(page, `label[for="${id}"]`);
      for (const fx of [0.08, 0.5, 0.92]) {
        await choose(page, other);
        await page.mouse.click(label.x + label.w * fx, label.y + label.h / 2);
        assert.equal(await chosen(page), id, `clicking the ${id} label at ${fx * 100}% of its width${pinned ? ' (pinned)' : ''}`);
      }
    }
  }
  await context.close();
});

test('on a phone the switch stays in view while the words scroll past; on a very low screen it does not', async () => {
  const { page, context } = await open({ viewport: { width: 390, height: 700 } });
  const top = async selector => Math.round((await box(page, selector)).y);
  assert.ok(await top('.spread') > await top('#face') + 44, 'at rest the switch sits above the card');
  const inset = await top('label[for="face"]') - await top('#face');
  await page.locator('.reply').last().evaluate(el => el.scrollIntoView({ block: 'center' }));
  assert.ok(await page.evaluate(() => scrollY) > 300, 'the page has scrolled');
  const y = await top('#face');
  assert.ok(y >= 0 && y <= 16, `the switch is pinned near the top of the screen (${y}px)`);
  assert.equal(await top('label[for="face"]') - y, inset, 'the label keeps its place inside the switch');
  assert.equal(await top('.switch-thumb') - y, inset, 'and so does the marker of the chosen option');
  await choose(page, 'phone');
  assert.ok(await page.locator('.reply .on-phone').isVisible(), 'switching from there shows the other line');
  await context.close();

  const low = await open({ viewport: { width: 320, height: 256 } });
  await low.page.locator('.reply').last().evaluate(el => el.scrollIntoView({ block: 'center' }));
  assert.ok((await box(low.page, '#face')).y < -40, 'on a 256px-high screen the switch scrolls away instead of covering the words');
  await low.context.close();
});

test('the pictures dissolve: the first one never fades, the phone picture fades over it', async () => {
  const { page, context } = await open({ reducedMotion: 'no-preference' });
  const state = () => page.evaluate(() => ['.stage .in-person', '.stage .on-phone'].map(s => { const c = getComputedStyle(document.querySelector(s)); return c.visibility + ' ' + Number(c.opacity).toFixed(2); }));
  assert.deepEqual(await state(), ['visible 1.00', 'hidden 0.00']);
  await choose(page, 'phone');
  const [base] = await state();
  assert.equal(base, 'visible 1.00', 'during the fade the first picture is still there, fully opaque');
  await page.waitForTimeout(500);
  assert.deepEqual(await state(), ['hidden 1.00', 'visible 1.00'], 'afterwards only the phone picture is shown');
  await choose(page, 'face');
  assert.equal((await state())[0], 'visible 1.00', 'switching back shows the first picture at once, under the fading one');
  await page.waitForTimeout(500);
  assert.deepEqual(await state(), ['visible 1.00', 'hidden 0.00']);
  await context.close();
});

test('switching never moves the page: both settings take the same room', async () => {
  for (const width of [320, 390, 768, 1280]) {
    const { page, context } = await open({ viewport: { width, height: 900 } });
    const before = (await box(page, '.spread')).h;
    await choose(page, 'phone');
    assert.equal((await box(page, '.spread')).h, before, `card height stays the same at ${width}px`);
    await context.close();
  }
});

test('layout holds from 280px to 1440px: no sideways scrolling, 44px touch targets, pictures in shape', async () => {
  for (const width of WIDTHS) {
    const { page, context } = await open({ viewport: { width, height: 900 } });
    const m = await page.evaluate(() => {
      const size = s => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
      return {
        scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
        targets: { face: size('#face'), phone: size('#phone'), summary: size('summary'), about: size('.mast a') },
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
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'ja-JP', reducedMotion: 'reduce' });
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

test('lines break only between phrases, never inside one', async () => {
  for (const width of WIDTHS) {
    const { page, context } = await open({ viewport: { width, height: 900 } });
    for (const state of ['face', 'phone']) {
      await choose(page, state);
      await page.locator('details').evaluate(d => { d.open = true; });
      const bad = await page.evaluate(selector => {
        const out = [];
        for (const el of document.querySelectorAll(selector)) {
          if (getComputedStyle(el).visibility === 'hidden') continue;
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let last = null;
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement.closest('.chip, strong')) { last = null; continue; }
            for (let i = 0; i < node.data.length; i++) {
              const range = document.createRange();
              range.setStart(node, i); range.setEnd(node, i + 1);
              const rect = range.getClientRects()[0];
              if (!rect) continue;
              const top = Math.round(rect.top);
              // a new line is fine at the start of a text node: that is where a <wbr> sits
              if (last !== null && Math.abs(top - last) > 4 && i !== 0) out.push(`${el.textContent.trim().slice(0, 14)}… breaks before "${node.data.slice(i, i + 3)}"`);
              last = top;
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

test('accessibility scan (axe) finds nothing and leaves nothing open, in light and dark', async () => {
  const scan = async (page, label) => {
    await page.evaluate(axeSource);
    const result = await page.evaluate(() => axe.run(document));
    assert.deepEqual(result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`), [], `violations, ${label}`);
    assert.deepEqual(result.incomplete.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`), [], `could not be decided, ${label}`);
  };
  for (const colorScheme of ['light', 'dark']) {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      const { page, context } = await open({ colorScheme, viewport });
      for (const state of ['face', 'phone']) {
        await choose(page, state);
        await page.locator('details').evaluate(d => { d.open = true; });
        await scan(page, `${colorScheme} ${viewport.width}px ${state}`);
      }
      await context.close();
    }
    const missing = await open({ colorScheme }, url + 'no-such-page');
    await scan(missing.page, `${colorScheme} 404 page`);
    await missing.context.close();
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
    assert.ok(contrast(t.green, t.page) >= 4.5 && contrast(t.green, t.tint) >= 4.5, `${name}: label of the other option, also while hovered`);
    assert.ok(contrast(t.muted, t.paper) >= 4.5 && contrast(t.muted, t.page) >= 4.5, `${name}: quiet text`);
  }
});

test('print: one sheet of A4 with both settings side by side and the notes open', async () => {
  const { page, context } = await open({ viewport: { width: 1024, height: 768 } });
  const pages = pdf => (pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
  // Chrome measures print media queries against the paper minus the margin chosen in its print
  // dialog (1 cm by default), so check with that margin as well as with none.
  const edge = { top: '1cm', right: '1cm', bottom: '1cm', left: '1cm' };
  assert.equal(pages(await page.pdf({ format: 'A4', margin: edge })), 1, 'one page with the default 1 cm margin');
  assert.equal(pages(await page.pdf({ format: 'A4' })), 1, 'one page without a margin');
  await page.emulateMedia({ media: 'print' });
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
  const pending = [];
  page.on('response', r => pending.push(r.body().then(b => [new URL(r.url()).pathname, b.length], () => [new URL(r.url()).pathname, 0])));
  await page.goto(url, { waitUntil: 'networkidle' });
  const sizes = Object.fromEntries(await Promise.all(pending));
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  assert.ok(Object.keys(sizes).length >= 4, 'page, stylesheet and both pictures were counted');
  assert.ok(total < 160_000, `total ${total} bytes: ${JSON.stringify(sizes)}`);
  assert.ok(sizes['/'] < 12_000 && sizes['/style.css'] < 14_000, `HTML and CSS stay small: ${sizes['/']} and ${sizes['/style.css']} bytes`);
  await context.close();
});

test('an address that does not exist gets a plain page that leads back', async () => {
  const { page, context, problems } = await open({}, url + 'no-such-page');
  const res = await page.request.get(url + 'no-such-page');
  assert.equal(res.status(), 404);
  assert.match(notFound, /<meta name="robots" content="noindex">/, 'search engines are asked not to list it');
  assert.equal(await page.locator('h1').evaluate(el => el.textContent), 'ページが見つかりません');
  // Chromium logs the 404 of the page itself; anything else would be a blocked or missing file
  assert.deepEqual(problems.filter(p => !/status of 404/.test(p)), [], 'its stylesheet and icons load from the root, within the security policy');
  const link = await box(page, '.back a');
  assert.ok(link.h >= 44, 'the way back is easy to tap');
  await page.locator('.back a').click();
  assert.equal(await page.locator('h1').evaluate(el => el.textContent.replace(/\s+/g, '')), '確認する時間がほしい');
  await context.close();
});
