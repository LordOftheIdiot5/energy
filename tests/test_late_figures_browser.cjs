// energy.json comes late or never. No country stops the page (27 Dec 2026: Sweden stopped Generation and flows, because its use is worked out from that file),
// what depends on it is said to be unknown, and when the file comes the page is drawn again with the real figures.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { chromium } = require('playwright'), RULE = require('../generation-now.js'), GRID = require('../grid-answer.js');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', data = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', f + '.json'), 'utf8'));
const eg = data('europe-grid-v1'), en = data('energy'), gb = data('gb-fuel-mix-v1'), codes = [...new Set([...Object.keys(eg.countries), 'GB', 'DK'])];
for (const k of codes) for (const e of [null, {}, { grid: null }, { grid: {} }]) {
  assert.deepEqual(RULE.use(e && e.grid, k), { mw: null, kind: 'unknown' }, k); GRID.picture(e, eg, gb, k, Date.now()); GRID.picture(e, null, null, k, Date.now());
}
const now = new Date(), fresh = { ...en, grid: { ...en.grid, checkedAt: now.toISOString(), since: {}, flowsUnconfirmed: [], byCountry: { ...en.grid.byCountry, SE: { hydro: 9000, nuclear: 6000, wind: 3000, thermal: 500, consumption: 99999 } }, flows: [{ from: 'SE3', to: 'NO1', mw: 1500 }, { from: 'SE4', to: 'DK2', mw: 1000 }] } };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); let n = 0;
  const open = async (address, how, zone) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', timezoneId: zone || 'Europe/London' }), p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
    let came = 0; await p.route('**/data/energy.json*', async r => { if (how === 'gone') return r.fulfill({ status: 404, body: 'gone' }); await new Promise(y => setTimeout(y, 3000)); came = Date.now(); await r.fulfill({ json: fresh }).catch(() => {}); });
    // Sweden's other source is taken away on the flows page, so that its use can only come from energy.json
    if (address.startsWith('power-flows')) await p.route('**/data/europe-grid-v1.json*', r => { const d = JSON.parse(JSON.stringify(eg)); for (const x of [d, d.backup || {}]) for (const y of ['countries', 'flows']) if (x[y]) delete x[y].SE; return r.fulfill({ json: d }); });
    await p.goto(new URL(address, base).href, { waitUntil: 'domcontentloaded' }); return { ctx, p, errors, came: () => came };
  };
  try {
    for (const [address, zone] of [['power-flows.html?country=SE', ''], ['power-flows.html', 'Europe/Stockholm'], ['calculators.html', 'Europe/Stockholm'], ['power-prices.html', 'Europe/Stockholm'], ['energy-map.html?region=europe&country=SWE', 'Europe/Stockholm'], ['index.html', 'Europe/Stockholm']]) for (const how of ['late', 'gone']) {
      const { ctx, p, errors, came } = await open(address, how, zone), at = `${address} ${zone} ${how}`, flows = address.startsWith('power-flows'), text = () => p.locator('main').innerText();
      if (flows) { await p.waitForFunction(() => document.getElementById('pfCountry') && document.getElementById('pfCountry').value === 'SE', null, { timeout: 30000 }); }
      if (how === 'late') {
        for (let i = 0; i < 60 && !came(); i++) await p.waitForTimeout(250); assert.ok(came(), at);
        if (flows) await p.waitForFunction(() => /Statnett/.test(document.querySelector('main').innerText) && /16[.]0/.test(document.querySelector('main').innerText), null, { timeout: 20000 }).catch(async () => assert.fail(at + ': the real figure of Sweden is not drawn: ' + (await text()).slice(0, 700)));   // made 18.5 GW, sent out 2.5
        else await p.waitForTimeout(2500);
      } else await p.waitForTimeout(6000);
      if (flows) assert.doesNotMatch(await text(), /Loading the newest figures/, at);
      assert.deepEqual(errors, [], at); n++; console.log('ok', at); await ctx.close();
    }
    console.log(`PASS ${n} checks with late or missing figures`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
