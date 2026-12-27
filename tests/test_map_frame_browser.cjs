// The shared map area on a page of its own: tests/map-frame-example.html, which has nothing from the front page. ENERGY_TEST_URL is the root of the repository or the build.
// Run: python -m http.server 8766, then ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_map_frame_browser.cjs
'use strict';
const assert = require('node:assert/strict'), { chromium } = require('playwright'), path = require('node:path'), PAGE = require('node:fs').readFileSync(path.join(__dirname, 'map-frame-example.html'), 'utf8');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS; let n = 0; const ok = t => { n++; console.log('ok -', t); };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const [width, height] of [[1280, 800], [360, 740]]) {
      const p = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/map-frame-test', r => r.fulfill({ contentType: 'text/html', body: PAGE }));
      for (const f of ['living-map.js', 'map-frame.js', 'map-frame.css', 'data/living-map-v1.json', 'data/living-map-layers-v1.json']) await p.route('**/' + f, r => r.fulfill({ path: path.join(__dirname, '..', f) }));
      await p.goto(new URL('map-frame-test', base).href); await p.locator('#list li').first().waitFor({ timeout: 20000 });
      const report = () => p.evaluate(() => { const { at, ...r } = frame.map.report(); return r; }), text = q => p.locator(q).innerText();
      assert.match(await text('.nl-m-h1'), /Where water makes power/); assert.equal(await p.locator('.nl-m-figs .nl-m-num').count(), 4); assert.match(await text('.nl-m-key'), /Hydro/); assert.doesNotMatch(await text('.nl-m-key'), /Nuclear/, 'only the fuel this page shows');
      assert.ok(await p.locator('.nl-m-play').isHidden(), 'no playback without a clock'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (shots) await p.screenshot({ path: `${shots}/frame-${width}.png` });
      await p.locator('[data-map=countries]').click(); await p.waitForTimeout(150); const m = await report(); assert.ok(m.colours > 3 && m.texts > 5); assert.match(await text('.nl-m-key'), /Grey: no figure/);
      await p.locator('.nl-m-ly summary').click(); await p.locator('.nl-m-ly input[value=arrows]').check(); await p.waitForTimeout(100); assert.equal((await report()).marks, 2); assert.match(await text('.nl-m-key'), /not measured/); if (shots) await p.screenshot({ path: `${shots}/frame-b-${width}.png` }); await p.keyboard.press('Escape');
      await p.locator('#list li').first().click(); const k = await p.locator('#list li').first().getAttribute('data-k'); assert.equal(await p.locator('.nl-m-card select').inputValue(), k, 'the content chooses on the map');
      await p.waitForFunction(() => !/Loading/.test(document.querySelector('.nl-m-cardin').textContent), null, { timeout: 15000 }); for (const t of [/water power/, /capacity in the 2021 list/, /Data centres/, /Out of service now/]) assert.match(await text('.nl-m-cardin'), t);
      await p.locator('.nl-m-card select').selectOption('SE'); assert.equal(await p.locator('#list li[data-k=SE]').evaluate(e => e.style.fontWeight), '700', 'the map chooses in the content');
      assert.deepEqual(errors, []); await p.close(); ok(`a page of its own at ${width} px`);
    }
    {
      const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
      await p.route('**/map-frame-test', r => r.fulfill({ contentType: 'text/html', body: PAGE })); for (const f of ['living-map.js', 'map-frame.js', 'map-frame.css']) await p.route('**/' + f, r => r.fulfill({ path: path.join(__dirname, '..', f) })); await p.route('**/data/living-map-*', r => r.abort());
      await p.goto(new URL('map-frame-test', base).href); await p.waitForFunction(() => /could not be loaded/.test(document.querySelector('.nl-m-lost').textContent), null, { timeout: 15000 }); await p.close(); ok('lost files are said');
    }
    console.log(`PASS ${n} checks of the shared map area`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
