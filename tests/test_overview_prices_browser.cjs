// The Price layer of the live overview: every zone with a price now, the change of day, and zones without today's price.
// Prices are made here, relative to the real clock; the rest of the page uses the public build at ENERGY_TEST_URL.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.PRICE_SHOTS;
const HOUR = 3600e3, now = Date.now();
// Each day here runs 24 hours around now, so the test does not depend on the time of day or on a clock change.
const day = (offset, eur) => { const start = Math.floor(now / HOUR) * HOUR - 6 * HOUR + offset * 24 * HOUR;
  return {date: new Date(start + 6 * HOUR).toISOString().slice(0, 10), complete: true, marketType: 'day_ahead', intervalSeconds: 3600,
    startsUtc: Array.from({length: 24}, (_, i) => new Date(start + i * HOUR).toISOString()), cents: Array(24).fill(eur / 10), min: eur / 10, max: eur / 10, mean: eur / 10}; };
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    const geo = await (await fetch(new URL('data/geo-views-v1.json', base))).json(), zones = Object.keys(geo.europe.zones);
    const row = (z, d) => ({zone: z, name: 'Zone ' + z, country: z === 'DE-LU' ? 'DE' : z.slice(0, 2), unit: 'eurocent/kWh', stale: false, ...d});
    assert.ok(zones.length >= 44 && ['PT', 'EE', 'CZ', 'IE-SEM', 'IT-Sicily', 'RS'].every(z => zones.includes(z)));
    const price = i => i === 3 ? -35 : 40 + i;
    const cases = {
      today: zones.map((z, i) => row(z, day(0, price(i)))),
      midnight: zones.map((z, i) => row(z, {...day(-1, 900), nextDay: day(0, price(i))})),
      outage: zones.map((z, i) => row(z, z === 'PT' || z === 'FI' ? day(0, price(i)) : {...day(-1, 900), stale: true})),
      single: zones.filter(z => z !== 'ES').map(z => row(z, day(0, 60))),
    };
    for (const width of [1200, 390]) for (const [name, europe] of Object.entries(cases)) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [], label = width + ' ' + name;
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/energy.json*', async r => { const res = await r.fetch(), j = await res.json(); await r.fulfill({response: res, json: {...j, zones: [], europe}}); });
      await p.route('**/data/archive/day-ahead/**', r => r.fulfill({status: 404, body: ''}));
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      await p.locator('#ov2 [data-layer=price]').click();
      const labels = await p.locator('#ov2 .ov2-svg .ov2-col').evaluateAll(a => a.map(x => x.getAttribute('aria-label')));
      const note = p.locator('#ov2 .ov2-pricegap'), said = await note.count() ? await note.innerText() : '';
      assert.ok(!labels.some(t => t.includes('900')), label + ': yesterday is never shown as now');
      assert.ok(!(await p.locator('#ov2 .ov2-svg').evaluate(s => s.outerHTML)).includes('NaN'), label + ': broken shape');
      if (name === 'today' || name === 'midnight') { assert.equal(labels.length, zones.length, label); assert.equal(said, '', label);
        assert.ok(labels.some(t => t.includes('35') && /[-\u2212]/.test(t.split(': ').pop())), label + ': negative price'); }
      if (name === 'outage') { assert.equal(labels.length, 2, label);
        assert.equal(said, `Today\u2019s price has not arrived for ${zones.length - 2} of ${zones.length} price zones. They stay grey until it does.`, label); }
      if (name === 'single') { assert.equal(labels.length, zones.length - 1, label);
        assert.equal(said, 'Today\u2019s price has not arrived for Spain. It stays grey until it does.', label);
        // found, shown and read in one step: between two steps the page may redraw or see the real mouse, and closes the box
        const tip = await p.evaluate(() => { document.querySelector('#ov2 .ov2-shape[data-sel=ES]').dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300})); return document.querySelector('#ov2 .ov2-tip').innerText; });
        assert.match(tip, /price has not arrived/, label); }
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ': sideways scroll');
      assert.deepEqual(errors, [], label);
      if (shots) await p.locator('#ov2 .ov2-map').screenshot({path: `${shots}/${width}-${name}.png`});
      await p.close();
    }
    console.log('PASS overview prices: all zones, change of day, missing zones, negative prices');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
