// "The last weeks" on Prices and Gas storage: folded and unloaded at first, right figures, follows the chosen zone, words when something is missing.
const { chromium } = require('playwright'), a = require('node:assert/strict'), L = require('../last-weeks.js'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/';
(async () => {
  const b = await chromium.launch();
  try {
    for (const width of [1200, 390]) {
      const p = await b.newPage({ viewport: { width, height: 844 } }), errors = [], asked = []; p.on('pageerror', e => errors.push(String(e))); p.on('request', r => { if (r.url().includes('last-weeks-v1')) asked.push(1); });
      const text = async s => (await p.locator(s).innerText()).replace(/\s+/g, ' '), wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
      await p.goto(base + '?old=1#prices'); await p.locator('#paZone option').first().waitFor({ state: 'attached' }); await p.locator('#paWeeks').waitFor(); a.equal(asked.length, 0, 'nothing loads before a fold is opened');
      const D = await (await p.request.get(base + 'data/last-weeks-v1.json')).json(), known = Object.keys(D.prices.zones), z = known.includes('NO2') ? 'NO2' : known[0];
      await p.locator('#paZone').selectOption(z); await p.locator('#paWeeks > summary').click(); await p.locator('#paWeeks svg').waitFor();
      const P = L.part(D.prices.days, D.prices.zones[z]); a.equal(await p.locator('#paWeeks rect').count(), P.vals.filter(v => v !== null).length); a.equal(await p.locator('#paWeeks tbody tr').count(), P.days.length);
      const t = await text('#paWeeks'); for (const x of [L.priceText(P).replace(/<\/?b>/g, ''), 'too short to say what is usual', L.gapText(P)]) a.ok(t.includes(x), `"${x}" in ${t.slice(0, 700)}`); a.ok(await wide(), 'price');
      // a day from another source is named, and every link to terms is whole
      const both = known.find(k => L.origin(D.prices.days, D.prices.from[k])?.others.length); if (both) { await p.locator('#paZone').selectOption(both); await p.waitForFunction(() => /came from another source/.test(document.querySelector('#paWeeks').textContent)); }
      const late = known.find(k => L.part(D.prices.days, D.prices.zones[k]).days[0] > D.prices.since); if (late) { await p.locator('#paZone').selectOption(late); await p.waitForFunction(() => /We have kept this zone since/.test(document.querySelector('#paWeeks').textContent)); }
      for (const h of await p.locator('#paWeeks p a').evaluateAll(x => x.map(e => e.getAttribute('href')))) a.match(h, /^https:\/\/[^\s()]+$/);
      const other = await p.locator('#paZone option').evaluateAll((o, k) => o.map(x => x.value).find(v => !k.includes(v)), known);
      await p.locator('#paZone').selectOption(other); await p.waitForFunction(() => /not kept the prices/.test(document.querySelector('#paWeeks').textContent)); a.equal(await p.locator('#paWeeks svg').count(), 0);
      await p.goto(base + '?old=1#gas'); await p.locator('#gasWeeks > summary').click(); await p.locator('#gasWeeks svg').waitFor();
      const E = D.gas.places.find(x => x.code === 'EU'), Q = L.part(D.gas.days, E.pct), g = await text('#gasWeeks'), want = L.gasText(E, Q, L.part(D.gas.days, E.twh)).replace(/<\/?b>/g, ''); a.ok(g.includes(want), want + ' in ' + g.slice(0, 500));
      a.equal(await p.locator('#gasWeeks table').first().locator('tbody tr').count(), D.gas.places.length); a.ok(await wide(), 'gas'); a.equal(asked.length, 1, 'one file for both'); a.deepEqual(errors, []); await p.close();
    }
    const p = await b.newPage(); await p.route('**/data/last-weeks-v1.json', r => r.fulfill({ status: 404, body: '' })); await p.goto(base + '?old=1#gas'); await p.locator('#gasWeeks > summary').click(); await p.locator('#gasWeeks [data-load-again]').waitFor();
    await p.unroute('**/data/last-weeks-v1.json'); await p.locator('#gasWeeks [data-load-again]').click(); await p.locator('#gasWeeks svg').waitFor();
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
