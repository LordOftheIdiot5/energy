// index.html with the new front page switched on: the top menu, plain links to the places that left the menu, old addresses of "Generation and flows",
// the other parts as before, and ?old=1 with everything as it was.
// Run: python -m http.server 8765, then ENERGY_TEST_URL=http://127.0.0.1:8765/ node tests/test_front_switch_browser.cjs
'use strict';
const assert = require('node:assert/strict'), { chromium } = require('playwright'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8765/';
const TEN = ['map.html', '#energyMap', 'power-map.html?region=europe', 'power-map.html?region=north-america', 'power-map.html?region=south-america', 'power-map.html?region=asia', 'power-map.html?region=china', '#pump', '#chartLab', '#sources', '#datasets'];
(async () => {
  const browser = await chromium.launch(); let n = 0; const ok = s => { n++; console.log('ok -', s); };
  try {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const p = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(e.message));
      const seen = s => p.locator(s).first().isVisible(), at = async a => { await p.goto('about:blank'); await p.goto(new URL(a, base).href, { waitUntil: 'domcontentloaded' }); };
      await at('index.html'); await p.locator('#ov2 .nl-m-canvas').waitFor({ timeout: 45000 });
      assert.deepEqual([await seen('.nl-top'), await seen('#enNav'), await seen('.en-top')], [true, false, false]);
      for (const h of TEN) assert.ok(await seen(`.fp-places a[href="${h}"]`), h);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
      const box = await p.locator('#ov2 .nl-map').boundingBox(); assert.ok(box.x === 0 && box.width === width, 'the map has the full width'); ok(`front page ${width}`);

      await p.evaluate(() => { location.hash = '#grid'; }); await p.waitForURL('**/power-flows.html');
      for (const [from, to] of [['index.html#grid', 'power-flows.html'], ['index.html?country=NO#grid', 'power-flows.html?country=NO'], ['index.html#gridFinland', 'power-flows.html#gridFinland'], ['#gridNordic', 'power-flows.html#gridNordic']]) {
        await at(from); await p.waitForURL('**/' + to); await p.locator(to.includes('#') ? to.slice(to.indexOf('#')) : '#pfTitle').waitFor(); }
      ok(`old addresses of Generation and flows ${width}`);

      await at('index.html#prices'); await p.locator('#priceNow').waitFor({ timeout: 45000 });
      assert.deepEqual([await seen('.nl-top'), await seen('.en-top'), await seen('.fp-places'), await seen('#ov2')], [false, true, false, false]); ok(`the other parts are as before ${width}`);

      await at('index.html?old=1'); await p.locator('#ov2 .ov2-kpis').waitFor({ timeout: 45000 });
      assert.deepEqual([await seen('.nl-top'), await seen('.en-top'), await seen('.fp-places'), await p.locator('#ov2 .nl-map').count()], [false, true, false, 0]);
      await at('index.html?old=1#grid'); await p.locator('#grid').waitFor({ timeout: 45000 }); assert.match(p.url(), /index\.html\?old=1#grid$/); ok(`everything as it was with ?old=1 ${width}`);
      assert.deepEqual(errors, []); await p.close();
    }
    console.log(`PASS ${n} checks of the switched front page`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
