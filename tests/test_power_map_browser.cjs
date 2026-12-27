// Region power maps: the menu links open power-map.html per region (not the Overview), each region shows only its
// own figures, Europe shows live figures, regions without live data say so and list what is missing.
// Usage: ENERGY_TEST_URL=http://127.0.0.1:PORT/ node tests/test_power_map_browser.cjs
const assert = require('assert');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8765/';
const REGIONS = { world: 'World', europe: 'Europe', 'north-america': 'North America', 'south-america': 'South America', asia: 'Asia', china: 'China' };
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // 1) the left menu links to the region maps
  const home = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await home.goto(base + '?old=1', { waitUntil: 'domcontentloaded' });
  const hrefs = await home.evaluate(() => [...document.querySelectorAll('#enNav a[href^="power-map.html"]')].map(a => [a.textContent.trim(), a.getAttribute('href')]));
  assert.deepStrictEqual(hrefs.map(h => h[1]), Object.keys(REGIONS).map(k => 'power-map.html?region=' + k), 'menu links: ' + JSON.stringify(hrefs));
  assert.strictEqual(await home.locator('#enNav [data-overview-nav]').count(), 0, 'no region link still opens the Overview');
  await home.locator('#enNav a[href="power-map.html?old=1&region=south-america"]').click();
  await home.waitForURL('**/power-map.html?old=1&region=south-america');
  await home.close();
  // 2) every region page
  for (const [key, name] of Object.entries(REGIONS)) for (const width of [1440, 390]) {
    const p = await browser.newPage({ viewport: { width, height: width < 760 ? 844 : 900 } });
    const errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.goto(base + 'power-map.html?old=1&region=' + key, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => document.querySelectorAll('#pmKpis > div').length >= 3, null, { timeout: 60000 });
    const s = await p.evaluate(() => ({
      title: document.getElementById('pmTitle').textContent, badge: document.getElementById('pmBadge').textContent,
      kpis: [...document.querySelectorAll('#pmKpis dt')].map(d => d.textContent), cap: document.querySelectorAll('#pmCap .pm-cap-row').length,
      rows: document.querySelectorAll('#pmTop tbody tr').length, missing: document.querySelectorAll('#pmMissing li').length,
      current: document.querySelector('.pm-regions [aria-current="page"]')?.dataset.region,
      overview: !!document.getElementById('ov2'), overflow: document.documentElement.scrollWidth > innerWidth + 1
    }));
    assert.strictEqual(s.title, name + ' power map'); assert.strictEqual(s.current, key);
    assert.ok(!s.overview, 'no Overview content on a power map');
    assert.ok(s.cap >= 3 && s.rows >= 1 && s.missing >= 1, JSON.stringify(s));
    if (key === 'europe') { assert.match(s.badge, /^(Live|Latest figures|No recent generation figures) · Europe/); assert.ok(s.kpis.includes(s.badge.startsWith('Live') ? 'Generation now' : 'Generation, latest') && s.kpis.includes('Average day-ahead price'), s.kpis.join()); }
    else { assert.match(s.badge, /yearly/i); assert.ok(!s.kpis.includes('Generation now')); assert.ok(s.kpis.includes('Wind + solar share')); }
    if (key === 'china') assert.strictEqual(s.rows, 1, 'China shows China only');
    assert.ok(!s.overflow, 'no sideways scroll ' + key + ' ' + width); assert.deepStrictEqual(errors, []);
    console.log('PASS power map', key, width);
    await p.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
