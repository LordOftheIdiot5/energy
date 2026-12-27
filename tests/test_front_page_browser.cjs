// The new front page in a browser: tests/front-page.html (the same scripts and data as the site) at ENERGY_TEST_URL, the root of the repository.
// Every width in light and dark: nothing wider than the screen, no text under 14 px, buttons at least 44 px, no script errors.
// Then what the map does: layers, country, playback, hours without flows, old flows, the world.
// Run: python -m http.server 8766, then ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_front_page_browser.cjs
'use strict';
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const path = require('node:path'), PAGE = require('node:fs').readFileSync(path.join(__dirname, 'front-page.html'), 'utf8');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, flat = x => x.replace(/\s+/g, ' ').trim();
const SIZES = [[1440, 900], [768, 1024], [390, 844], [360, 740]];
let n = 0; const ok = name => { n++; console.log('ok -', name); };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const open = async (width, height, scheme, more) => {
    const p = await browser.newPage({ viewport: { width, height }, colorScheme: scheme, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
    await p.route('**/front-page-test', r => r.fulfill({ contentType: 'text/html', body: PAGE }));
    // not in the public build before index.html uses them, so they come from the repository
    for (const f of ['front-text.js', 'front-page.js', 'front-page.css']) await p.route('**/' + f, r => r.fulfill({ path: path.join(__dirname, '..', f) }));
    if (more) await more(p); await p.goto(new URL('front-page-test', base).href, { waitUntil: 'domcontentloaded' }); const lost = []; p.on('requestfailed', r => lost.push(r.url() + ' ' + r.failure().errorText));
    await p.locator('.fp-cards h2').first().waitFor({ timeout: 30000 }).catch(async e => { throw new Error(`The page did not draw at ${width} ${scheme}. It says: ${flat(await p.locator('#ov2').innerText()).slice(0, 200)}. Errors: ${errors}. Lost: ${lost}. ${e.message.split('\n')[0]}`); }); return { p, errors };
  };
  try {
    for (const [w, h] of SIZES) for (const scheme of ['light', 'dark']) {
      const { p, errors } = await open(w, h, scheme), label = `${w} ${scheme}`; await p.waitForTimeout(600);
      const r = await p.evaluate(() => {
        const shown = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, name = e => e.className.baseVal ?? e.className;
        const small = [], low = [], walk = document.createTreeWalker(document.querySelector('#ov2'), NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (!walk.currentNode.data.trim() || !shown(e) || e.closest('svg,.ov2-sr,style')) continue; if (parseFloat(getComputedStyle(e).fontSize) < 14) small.push(name(e) + ':' + walk.currentNode.data.trim().slice(0, 30)); }
        document.querySelectorAll('#ov2 :is(button,select,summary,input)').forEach(e => { if (shown(e) && e.getBoundingClientRect().height < 43.5) low.push(e.textContent.trim().slice(0, 30) || e.id); });
        return { wide: document.documentElement.scrollWidth - innerWidth, small: [...new Set(small)].slice(0, 12), low: [...new Set(low)].slice(0, 12), shapes: document.querySelectorAll('.fp-c').length, h1: document.querySelectorAll('h1').length, title: document.querySelector('.fp-h1').textContent };
      });
      if (shots) await p.screenshot({ path: `${shots}/front-${w}-${scheme}.png`, fullPage: true });
      assert.deepEqual(errors, [], label); assert.ok(r.wide <= 0, `${label}: ${r.wide} px too wide`); assert.deepEqual(r.small, [], `${label}: text under 14 px`); assert.deepEqual(r.low, [], `${label}: buttons under 44 px`);
      assert.equal(r.h1, 1); assert.ok(r.title.length > 10); assert.ok(r.shapes > 40); await p.close(); ok(`${label}: fits, readable, "${r.title}"`);
    }
    {
      const { p, errors } = await open(1440, 900, 'dark'), text = async q => flat(await p.locator(q).first().innerText());
      await p.locator('.fp-gasuse .fp-bars').first().waitFor({ timeout: 20000 });
      await p.locator('.fp-cuts').scrollIntoViewIfNeeded(); await p.waitForFunction(() => !/Loading/.test(document.querySelector('.fp-cuts').textContent), null, { timeout: 20000 });   // the live file, or that it is not known
      for (const q of ['.fp-gasuse', '.fp-cuts', '.fp-cards']) assert.ok((await text(q)).length > 60, q);
      const all = await text('.fp-cards'); for (const t of [/frequency/i, /running/i, /import/i, /reservoir|water/i]) assert.match(all, t, 'the detail keeps ' + t);
      const seen = new Set(), look = () => p.evaluate(() => [...document.querySelectorAll('.fp-c')].map(e => e.style.fill).join());
      for (const l of ['price', 'flows', 'demand', 'co2', 'ren']) { await p.locator(`[data-layer=${l}]`).click(); assert.equal(await p.locator(`[data-layer=${l}]`).getAttribute('aria-pressed'), 'true', l); assert.equal(await p.locator('.fp-layers [aria-pressed=true]').count(), 1); seen.add(await look()); }
      assert.equal(seen.size, 5, 'each layer colours the map in its own way');
      ok('layers and the parts that must not be lost');
      await p.locator('#fp-land').selectOption('NO'); assert.match(await text('.fp-cardin'), /renewable|No figure/); assert.equal(await p.locator('.fp-c.on').getAttribute('data-k'), 'NO');
      await p.locator('[data-layer=price]').click(); assert.equal(await p.locator('#fp-land').inputValue(), 'NO', 'another layer keeps the country'); assert.match(await text('.fp-cardin'), /€/);
      await p.locator('.fp-c[data-k=FI]').click(); assert.equal(await p.locator('#fp-land').inputValue(), 'FI', 'a click on the map'); await p.locator('[data-layer=ren]').click(); await p.locator('#fp-land').selectOption(''); ok('a country from the list');
      // each hour: lines only where that hour has flow figures; else it is said
      const hours = +(await p.locator('#ov2-hour').getAttribute('max')); assert.ok(hours > 6); let none = 0;
      for (const i of [0, Math.floor(hours / 2), hours - 1]) {
        await p.locator('#ov2-hour').evaluate((e, i) => { e.value = i; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, i);
        const lines = await p.locator('.fp-fl g').count(), said = await text('.fp-key'); if (!lines) { none++; assert.match(said, /No flow figures for this hour/); } else assert.doesNotMatch(said, /No flow figures/);
        assert.match(await text('.fp-play output'), /UTC$/); }
      ok(`playback hours (${none} of 3 without flows)`);
      const before = await text('.fp-play output'); await p.locator('#fp-go').click(); await p.waitForTimeout(2600); assert.notEqual(await text('.fp-play output'), before); await p.locator('#fp-go').click(); ok('play and pause');
      await p.locator('.fp-area [data-view=world]').click(); await p.locator('.fp-hero[data-area=world] .fp-c').first().waitFor(); await p.waitForFunction(() => !/Loading/.test(document.querySelector('.fp-lead').textContent), null, { timeout: 15000 });
      assert.ok(await p.locator('.fp-play').isHidden()); assert.equal(await p.locator('.fp-layers button').count(), 5); if (shots) await p.screenshot({ path: `${shots}/front-world.png` });
      assert.deepEqual(errors, []); await p.close(); ok('the world');
    }
    {
      // The flows in the file may be days old, and then no line may be drawn. Here the same file is moved in time, so that its newest flows are from the last hour.
      const doc = await (await fetch(new URL('data/europe-grid-v1.json', base))).json(), at = Math.max(...Object.values(doc.flows).map(f => f.latest ? Date.parse(f.latest.timeUtc) : 0)), by = Math.floor((Date.now() - at) / 3600e3) * 3600e3; delete doc.backup; const newest = new Date(at).toISOString().slice(0, 19) + 'Z';
      Object.values(doc.flows).forEach(f => { if (f.latest) f.latest.timeUtc = newest; });
      const moved = JSON.stringify(doc).replace(/"(20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?)Z?"/g, (m, t) => { const d = new Date(Date.parse(t + 'Z') + by); return isNaN(d) ? m : `"${d.toISOString().slice(0, 19)}Z"`; });
      const { p, errors } = await open(1440, 900, 'dark', p => p.route('**/data/europe-grid-v1.json*', r => r.fulfill({ contentType: 'application/json', body: moved }))), card = async () => flat(await p.locator('.fp-cardin').innerText());
      await p.locator('[data-layer=flows]').click(); await p.locator('.fp-fl g').first().waitFor({ state: 'attached' }); const all = await p.locator('.fp-fl g').count(); assert.ok(all > 20, `${all} lines`); assert.ok(await p.locator('.fp-gw').count() > 5);
      assert.match(await card(), /Largest flows now .* measured links carry [0-9.]+ GW/); if (shots) await p.screenshot({ path: `${shots}/front-flows.png` });
      await p.locator('#fp-land').selectOption('DE'); const own = await p.locator('.fp-fl g:not(.dim)').count(); assert.ok(own > 2 && own < all, 'only the lines of the chosen country stay bright'); assert.match(await card(), /Power (coming in from|going out to)/);
      if (shots) await p.screenshot({ path: `${shots}/front-flows-de.png` }); assert.deepEqual(errors, []); await p.close(); ok(`flows: ${all} lines, ${own} of Germany`);
    }
    console.log(`PASS ${n} checks of the new front page`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
