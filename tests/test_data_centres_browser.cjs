// Data centres page and map layer, the shared left menu, and what the Overview may download. Uses the public build (ENERGY_TEST_URL).
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = async width => { const p = await browser.newPage({ viewport: { width, height: 900 } }); p.errs = []; p.urls = []; p.on('pageerror', e => p.errs.push(String(e))); p.on('request', r => p.urls.push(r.url())); return p; };
  const centres = async width => {
    const p = await page(width);
    await p.goto(base + 'grid-supply.html?old=1#data-centres', { waitUntil: 'domcontentloaded' });
    await p.locator('#dcLive .dc-dots').waitFor({ state: 'attached', timeout: 30000 });
    const sites = Number((await p.locator('#dcLive .exp-kpis strong').first().innerText()).replace(/,/g, ''));
    assert.ok(sites > 3000, 'sites ' + sites);
    assert.equal(((await p.locator('.dc-dots').getAttribute('d')).match(/M/g) || []).length, sites, 'one dot per site');
    await p.locator('#dcCountry').selectOption('NO');
    assert.ok(await p.locator('#dcTable tbody tr').count() > 3);
    assert.ok((await p.locator('#dcTable tbody td:nth-child(3)').allInnerTexts()).every(t => t === 'Norway'));
    await p.locator('#dcCountry').selectOption(''); await p.locator('#dcFind').fill('equinix');
    assert.match(await p.locator('#dcTable tbody tr').first().innerText(), /equinix/i);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 3), 'no sideways scroll ' + width);
    assert.deepEqual(p.errs, []); await p.close();
    console.log('PASS data centres page ' + width);
  };
  const layer = async () => {
    const p = await page(1280);
    await p.goto(base + 'map.html?show=dc', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.__wm && window.__wm.getLayer && window.__wm.getLayer('dc'), null, { timeout: 60000 });
    assert.equal(await p.locator('[data-layer=dc]').isChecked(), true);
    assert.equal(await p.locator('[data-layer=plants]').isChecked(), false);
    assert.ok(Number((await p.locator('[data-on=dc] .wm-n').innerText()).replace(/,/g, '')) > 3000);
    assert.deepEqual(p.errs, []); await p.close();
    console.log('PASS data centres map layer');
  };
  const menus = async () => {
    const p = await page(1280); let first = null;
    for (const f of ['index.html', 'us-grid.html', 'oil.html', 'solar-wind.html', 'grid-supply.html']) {
      await p.goto(base + f, { waitUntil: 'domcontentloaded' });
      const names = await p.locator('#enNav a.en-link').evaluateAll(a => a.map(x => [...x.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()));
      first = first || names;
      assert.deepEqual(names, first, 'same menu on ' + f);
      assert.equal(new Set(names).size, names.length, 'no entry twice on ' + f);
      const hrefs = await p.locator('#enNav a.en-link').evaluateAll(a => a.map(x => x.href));
      assert.equal(new Set(hrefs).size, hrefs.length, 'no page listed twice on ' + f);
    }
    await p.close(); console.log('PASS same menu on every page');
  };
  const quiet = async () => {   // the old overview and atlas are a fallback: they must not download anything when the live Overview works
    const p = await page(1280);
    await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await p.locator('#ov2 .ov2-svg').waitFor({ timeout: 60000 }); await p.waitForTimeout(3000);
    const bad = p.urls.filter(u => /global-plants-wri|maplibre|openfreemap|atlas-world-land|atlas-tiles|norway-zones|intl-fuel-v1|economics-v1\.json/.test(u));
    assert.deepEqual(bad, [], 'hidden downloads on the Overview');
    await p.evaluate(() => { location.hash = '#pump'; });
    await p.waitForFunction(() => /\d/.test(document.getElementById('intlFuel')?.innerText || ''), null, { timeout: 20000 });
    assert.ok(p.urls.some(u => /intl-fuel-v1/.test(u)), 'pump prices load when their page opens');
    await p.evaluate(() => { location.hash = '#energyMap'; });
    await p.locator('#atlasMap canvas').first().waitFor({ timeout: 45000 });
    assert.deepEqual(p.errs, []); await p.close();
    console.log('PASS Overview downloads only what it shows');
  };
  try { await Promise.all([centres(1440), centres(390), layer(), menus(), quiet()]); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
