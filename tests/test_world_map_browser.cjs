// World infrastructure map (map.html): globe, layer panel, our published layers, search, base maps, phone layout.
// Run against the allowlisted public build with ENERGY_TEST_URL. The grid and plant tiles live in R2; when the build
// has no data/world-map/tiles-v1.json the page must say so and keep every other layer working.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  // On a phone no control may cover another: header, style bar, scale, zoom buttons, attribution and the open sheet.
  const overlaps = p => p.evaluate(() => {
    const seen = [['header', '.wm-top'], ['style bar', '.wm-base'], ['scale', '.maplibregl-ctrl-scale'], ['zoom', '.maplibregl-ctrl-group'],
      ['attribution', '.maplibregl-ctrl-attrib'], ['panel', '#wmPanel'], ['details', '#wmInfo']].map(([n, q]) => {
      const e = document.querySelector(q); if (!e || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return null;
      const r = e.getBoundingClientRect(); return {n, l: r.left, t: r.top, r: r.right, b: r.bottom};
    }).filter(Boolean), bad = [];
    seen.forEach((a, i) => { if (a.l < -1 || a.t < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1) bad.push(a.n + ' off screen');
      seen.slice(i + 1).forEach(b => { if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1) bad.push(a.n + ' x ' + b.n); }); });
    return {names: seen.map(s => s.n), bad};
  });
  const clear = async (p, when, need) => {
    const o = await overlaps(p); assert.deepEqual(o.bad, [], when); for (const n of need) assert.ok(o.names.includes(n), n + ' visible, ' + when);
  };
  try {
    // the left menu opens this map; the classic atlas keeps its own link and address
    const home = await browser.newPage({viewport: {width: 1440, height: 900}});
    await home.goto(base, {waitUntil: 'domcontentloaded'});
    assert.equal(await home.locator('#enNav a', {hasText: 'Global infrastructure atlas'}).getAttribute('href'), 'map.html');
    // so does every other link that promises the atlas or the map; only links that say "classic", or the 2021 plant card, keep the old one
    for (const page of ['', 'grid-supply.html', 'oil.html', 'solar-wind.html', 'us-grid.html']) {
      const html = await (await home.request.get(base + page)).text();
      const old = [...html.matchAll(/<a [^>]*href="\/?#energyMap"[^>]*>(.*?)<\/a>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
      assert.ok(old.length, page + ' keeps a link to the classic atlas');
      assert.deepEqual(old.filter(t => !/classic atlas/i.test(t)), [], page);
    }
    assert.equal(await home.locator('.en-map-jump').getAttribute('href'), 'map.html');
    await home.locator('#enNav a[href="#energyMap"]').click();
    await home.locator('#energyMap #atlasMap').waitFor();
    await home.close();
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
      if (width < 760) {
        const tog = p.locator('.wm-panel-toggle'), all = ['header', 'style bar', 'scale', 'zoom', 'attribution'];
        assert.ok(!(await p.locator('#wmPanel').isVisible()), 'panel starts closed on a phone');
        assert.equal(await tog.getAttribute('aria-expanded'), 'false');
        assert.ok((await p.locator('.maplibregl-ctrl-attrib-inner').innerText()).includes('OpenStreetMap'), 'credits readable on load');
        await clear(p, 'panel closed', all);
        await p.screenshot({path: 'world-map-phone-closed.png'});
        for (const [w, h] of [[390, 667], [320, 568], [406, 948], [390, 860]]) {   // open and closed on other phones too
          await p.setViewportSize({width: w, height: h}); await p.waitForTimeout(300); await clear(p, `closed ${w}x${h}`, all);
          await tog.click(); await p.waitForTimeout(500); await clear(p, `open ${w}x${h}`, [...all.filter(n => n !== 'zoom' || h > 760), 'panel']);   // short phones pinch to zoom
          await tog.click(); await p.waitForTimeout(500);
        }
        await tog.click(); await p.waitForTimeout(500);
        assert.ok(await p.locator('#wmPanel').isVisible()); assert.equal(await tog.getAttribute('aria-expanded'), 'true');
        await p.screenshot({path: 'world-map-phone-open.png'});
      }
      assert.deepEqual(await p.locator('.wm-group h2').allInnerTexts(),
        ['ELECTRICITY GRID', 'POWER PLANTS', 'OIL AND GAS', 'WATER', 'COUNTRY DETAIL', 'DIGITAL AND INDUSTRY', 'LIVE MARKET (EUROPE)']);
      await p.locator('[data-layer=dams]').check();
      await p.waitForFunction(() => window.__wm.getLayer('dams'), null, {timeout: 30000});
      const dams = Number((await p.locator('[data-layer=dams] ~ span .wm-n').innerText()).replace(/,/g, ''));
      assert.ok(dams > 30000, 'dams ' + dams);
      if (width < 760) {   // more layers mean longer credits; they must still fit, on the smallest phone too
        for (const l of ['pipes', 'mfg', 'dc']) { await p.locator(`[data-layer=${l}]`).check(); await p.waitForFunction(id => window.__wm.getLayer(id), l, {timeout: 30000}); }
        await p.waitForFunction(() => document.querySelector('.maplibregl-ctrl-attrib-inner').textContent.includes('GeoNames'), null, {timeout: 30000});
        for (const [w, h] of [[320, 568], [390, 860]]) { await p.setViewportSize({width: w, height: h}); await p.waitForTimeout(400); await clear(p, `many layers ${w}x${h}`, ['attribution', 'panel']); }
      }
      await p.locator('#wmFind').fill('Jenpeg');
      await p.locator('#wmHits li[data-i]').first().waitFor();
      await p.locator('#wmHits li[data-i]').first().click();
      await p.waitForFunction(() => window.__wm.getZoom() > 7, null, {timeout: 20000});
      if (width < 760) {   // tapping a feature swaps the panel for its details, still clear of everything else
        const spots = () => window.__wm.queryRenderedFeatures({layers: ['plants', 'dams'].filter(l => window.__wm.getLayer(l))}).length;
        await p.waitForFunction(spots, null, {timeout: 30000});
        const at = await p.evaluate(() => { const m = window.__wm, r = m.getContainer().getBoundingClientRect(), c = [r.width / 2, r.height / 2];
          return m.queryRenderedFeatures({layers: ['plants', 'dams'].filter(l => m.getLayer(l))}).map(f => m.project(f.geometry.coordinates)).map(q => [q.x + r.left, q.y + r.top, Math.hypot(q.x - c[0], q.y - c[1])]).sort((a, b) => a[2] - b[2])[0]; });
        await p.mouse.click(at[0], at[1]); await p.locator('#wmInfo').waitFor(); await p.waitForTimeout(500);
        await clear(p, 'details open', ['details', 'style bar', 'zoom', 'attribution']);
        assert.ok(!(await p.locator('#wmPanel').isVisible()), 'details replace the panel');
        await p.screenshot({path: 'world-map-phone-details.png'});
        await p.locator('#wmInfo .wm-x').click();
      }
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
