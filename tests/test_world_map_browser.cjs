// World infrastructure map (map.html): globe, layer panel, our published layers, search, base maps, phone layout.
// Run against the allowlisted public build with ENERGY_TEST_URL. The grid and plant tiles live in R2; when the build
// has no data/world-map/tiles-v1.json the page must say so and keep every other layer working.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  try {
    for (const width of [1440, 390]) {
      const p = await browser.newPage({viewport: {width, height: 860}, reducedMotion: 'reduce'});
      const errors = [];
      p.on('pageerror', e => errors.push(String(e)));
      // The tile bucket answers browsers on energy.nordl.dev only, so the test fetches the same published tiles itself.
      await p.route('https://tiles.nordl.dev/**', async r => {
        const res = await r.fetch();
        await r.fulfill({response: res, headers: {...res.headers(), 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Length,Content-Range,ETag,Accept-Ranges'}});
      });
      await p.goto(base + 'map.html');
      await p.waitForFunction(() => window.__wm && window.__wm.isStyleLoaded() && window.__wm.getLayer('price'), null, {timeout: 60000});
      assert.equal((await p.evaluate(() => window.__wm.getProjection())).type, 'globe');
      const manifest = await p.request.get(base + 'data/world-map/tiles-v1.json');
      if (!manifest.ok()) {
        assert.ok((await p.locator('#wmStatus').innerText()).includes('being published'));
        assert.ok(await p.locator('[data-layer=grid]').isDisabled());
      } else {   // published tiles: power lines and plants are really drawn
        await p.waitForFunction(() => ['grid', 'plants'].every(l => window.__wm.queryRenderedFeatures({layers: [l]}).length > 0), null, {timeout: 60000});
      }
      assert.deepEqual(await p.locator('.wm-group h2').allInnerTexts(),
        ['ELECTRICITY GRID', 'POWER PLANTS', 'OIL AND GAS', 'WATER', 'COUNTRY DETAIL', 'DIGITAL AND INDUSTRY', 'LIVE MARKET (EUROPE)']);
      if (width < 760) {
        assert.ok(await p.locator('#wmPanel').evaluate(e => getComputedStyle(e).opacity === '0'), 'panel starts closed on a phone');
        await p.locator('.wm-panel-toggle').click();
        await p.waitForFunction(() => getComputedStyle(document.querySelector('#wmPanel')).opacity === '1');
      }
      await p.locator('[data-layer=dams]').check();
      await p.waitForFunction(() => window.__wm.getLayer('dams'), null, {timeout: 30000});
      const dams = Number((await p.locator('[data-layer=dams] ~ span .wm-n').innerText()).replace(/,/g, ''));
      assert.ok(dams > 30000, 'dams ' + dams);
      await p.locator('#wmFind').fill('Jenpeg');
      await p.locator('#wmHits li[data-i]').first().waitFor();
      await p.locator('#wmHits li[data-i]').first().click();
      await p.waitForFunction(() => window.__wm.getZoom() > 7, null, {timeout: 20000});
      await p.locator('[data-base=satellite]').click();
      await p.waitForFunction(() => window.__wm.isStyleLoaded() && window.__wm.getLayer('sat') && window.__wm.getLayer('dams') && window.__wm.getLayer('price'), null, {timeout: 30000});
      await p.locator('[data-proj=mercator]').click();
      assert.equal((await p.evaluate(() => window.__wm.getProjection())).type, 'mercator');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await p.screenshot({path: 'world-map-' + width + '.png'});
      assert.deepEqual(errors, []);
      await p.unrouteAll({behavior: 'ignoreErrors'});   // tiles still loading are dropped
      await p.close();
    }
    console.log('World map: globe, 7 layer groups, dams layer, search fly-to, satellite + flat switch, phone panel; no page errors');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
