// US plants that EIA lists as closed are not drawn from the 2021 archive: not on the power map, not in the Overview atlas. Both say how many are left out, and that other countries may hold closed plants.
// ENERGY_TEST_URL: the built site
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', GONE = 'Homer City Generating Station', shots = process.env.SHOTS;
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const [width, height] of [[1200, 800], [390, 844]]) {
      const c = await b.newContext({ viewport: { width, height }, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e).slice(0, 200)));
      for (const [region, least] of [['north-america', 100], ['world', 30]]) {
        await p.goto(base + 'power-map.html?region=' + region, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__pm && window.__pm.getSource && window.__pm.getSource('plants'), null, { timeout: 60000 });
        const names = await p.evaluate(async () => (await window.__pm.getSource('plants').getData()).features.map(f => f.properties.name)); assert.ok(names.length > 1000); assert.ok(!names.includes(GONE), 'a closed plant is drawn: ' + region);
        const said = await p.locator('#pmMissing').textContent(), n = /([0-9]+) US plants \([0-9.]+ GW\) that EIA lists as closed, 2026-09/.exec(said); assert.ok(n && +n[1] >= least, said); assert.match(said, /other countries cannot be told apart: the list is from 2021/); assert.match(await p.locator('#pmLayers').textContent(), /from a 2021 list; may hold closed plants/);
        if (shots) await p.screenshot({ path: `${shots}/closed-${region}-${width}.png` });
      }
      await p.goto(base + 'power-map.html?region=asia', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelector('#pmMissing').children.length); assert.doesNotMatch(await p.locator('#pmMissing').textContent(), /EIA lists as closed/, 'nothing to say about US plants there');
      await p.goto(base + 'index.html', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlData && document.querySelector('#globalWri')); await p.evaluate(() => { const w = document.querySelector('#globalWri'); if (!w.checked) { w.checked = true; w.dispatchEvent(new Event('change')); } });
      await p.waitForFunction(() => /matching/.test(document.querySelector('#globalStatus').textContent), null, { timeout: 60000 });
      const find = async q => { await p.evaluate(q => { const i = document.querySelector('#globalFind'); i.value = q; i.dispatchEvent(new Event('input')); }, q); await p.waitForTimeout(400); return p.locator('#globalResults option').allTextContents(); };
      assert.ok(!(await find('Homer City')).some(t => t.includes(GONE)), 'a closed plant is in the atlas'); assert.match(await p.locator('#globalLeftOut').textContent(), /Left out: 559 US plants \(52 GW\) that EIA lists as closed, 2026-09\. The list is from 2021 and may hold plants in other countries/);
      assert.ok((await find('Grand Coulee')).length > 1, 'a plant that runs stays'); await p.evaluate(() => { const s = document.querySelector('#globalResults'); s.selectedIndex = 1; s.dispatchEvent(new Event('change')); }); assert.match(await p.locator('#globalInspector').textContent(), /From a list made in 2021\. EIA does not list this plant as closed/);
      assert.deepEqual(errors, []); await c.close();
    }
    // the list cannot be read: everything is drawn, and that is said
    const c = await b.newContext({ viewport: { width: 1200, height: 800 } }), p = await c.newPage(); await p.route('**/closed-us-plants-v1.json', r => r.fulfill({ status: 503 })); await p.goto(base + 'power-map.html?region=north-america', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelector('#pmMissing').children.length, null, { timeout: 60000 }); assert.match(await p.locator('#pmMissing').textContent(), /could not be checked just now and may be shown/);
    console.log('Closed US plants: left off the power map and the atlas, counted and said; other countries are said to be from 2021');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
