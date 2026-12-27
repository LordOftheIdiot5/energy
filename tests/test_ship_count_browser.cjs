// The oil page and the Overview do not present a low ship count in Hormuz as "no traffic".
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.PRICE_SHOTS;
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    const real = await (await fetch(new URL('data/oil-flow-v1.json', base))).json(), D = 864e5, end = Date.UTC(2026, 11, 20), days = f => Array.from({length: 385}, (_, i) => { const t = new Date(end - (384 - i) * D).toISOString().slice(0, 10); return [t, f(t), 1e6, 100]; });
    const make = low => { const d = structuredClone(real); d.portwatch.latest = '2026-12-20'; d.portwatch.chokepoints.find(c => c.name === 'Strait of Hormuz').days = days(t => (low && t > '2026-03' ? 1 : 40));
      const k = d.jodi.countries.find(c => c.area === 'KW'); k.series.crude_exports_kbd = ['2025-12', '2026-01', '2026-02', '2026-09', '2026-10'].map(m => [m, 1200, '3']); return d; };
    const page = async (width, d) => { const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = []; p.on('pageerror', e => errors.push(String(e))); await p.route('**/data/oil-flow-v1.json*', r => r.fulfill({json: d})); return {p, errors}; };
    for (const width of [1200, 390]) {
      const {p, errors} = await page(width, make(true)); await p.goto(base + 'oil.html#chokepoints', {waitUntil: 'domcontentloaded'}); await p.locator('#pw-note').waitFor({timeout: 30000});
      assert.match(await p.locator('#pw-note').innerText(), /does not mean no traffic.*Kuwait.*1\.20 million.*disagree/s);
      const card = await p.locator('#pw-kpis > *').first().innerText(); assert.match(card, /^1\n.*Strait of Hormuz\n.*tankers counted a day; 40 a year before/); assert.match(card, /not the same as no traffic/);
      assert.match(await p.locator('#pw-month-head th').nth(2).innerText(), /Kuwait, reported crude exports/); assert.ok(await p.locator('#pw-month-rows tr').count() <= 13); assert.match(await p.locator('#drv-rows').innerText(), /Tankers counted in Hormuz[\s\S]*Unsure now/);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); assert.ok(parseFloat(await p.locator('#pw-note').evaluate(e => getComputedStyle(e).fontSize)) >= 13);
      if (shots) await p.locator('#chokepoints').screenshot({path: `${shots}/oil-${width}.png`}); assert.deepEqual(errors, []); await p.close();
    }
    { const {p, errors} = await page(1200, make(true)); await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'}); await p.locator('#ov2w').scrollIntoViewIfNeeded(); await p.locator('#ov2w-choke .ov2-smgrid').waitFor({timeout: 60000});
      assert.match(await p.locator('#ov2w-choke').innerText(), /Tankers counted[\s\S]*does not mean no traffic/); assert.deepEqual(errors, []); await p.close(); }
    { const {p, errors} = await page(1200, make(false)); await p.goto(base + 'oil.html', {waitUntil: 'domcontentloaded'}); await p.locator('#pw-kpis > *').first().waitFor({timeout: 30000}); assert.equal(await p.locator('#pw-note').isVisible(), false, 'traffic as before: no note'); assert.deepEqual(errors, []); await p.close(); }
    console.log('ship count on the pages ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
