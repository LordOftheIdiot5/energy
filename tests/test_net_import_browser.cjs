// Net import comes from the same reading as the country's mix and demand, never from another source's older flow file:
// Energinet's own minute for Denmark, Statnett's own links for the Nordic countries, the mix's own row for Energy-Charts.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.NET_SHOTS;
const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
(async () => {
  const get = async f => (await fetch(new URL('data/' + f, base))).json(), energy = await get('energy.json'), eu = await get('europe-grid-v1.json');
  // An old flow file that says 9 GW export for every country
  const old = {neighbours: [], hourly: [], latest: {timeUtc: ago(14), netImportMw: -9000, byNeighbourMw: {}}};
  const pl = {name: 'Poland', ecCode: 'pl', groupsReported: ['gas'], fetchedAt: ago(0), hourly: [], latest: {timeUtc: ago(1), loadMw: 20000, netImportMw: 2500, mixMw: {gas: 17500}, missingSeries: []}};
  const doc = {...eu, backup: undefined, countries: {PL: pl}, flows: Object.fromEntries(['DK', 'SE', 'FI', 'NO', 'EE', 'PL'].map(k => [k, old]))};
  const grid = {source: 'Statnett driftsdata', sourceUrl: 'https://driftsdata.statnett.no/', checkedAt: ago(0.1), mix: {}, generation: 1,
    byCountry: {DK: {wind: 4128, solar: 480, thermal: 1239, consumption: 5299}, SE: {hydro: 12000, nuclear: 6000, consumption: 18300},
      FI: {nuclear: 4000, consumption: 5000}, NO: {hydro: 13000, consumption: 17000}, EE: {thermal: 500, consumption: 900}},
    since: {DK: ago(0.1), SE: ago(0.5), FI: ago(0.5), NO: ago(6), EE: ago(0.5)},
    flows: [{from: 'SE1', to: 'FI', mw: 1600}, {from: 'SE2', to: 'SE3', mw: 6000}, {from: 'SE3', to: 'NO1', mw: 1300}, {from: 'NO4', to: 'SE2', mw: 100}, {from: 'FI', to: 'EE', mw: 700}],
    flowsUnconfirmed: [{areas: ['EE', 'LV'], mw: 300, comparedWith: 'test'}],
    denmark: {source: 'Energinet, Energi Data Service (PowerSystemRightNow)', sourceUrl: 'https://www.energidataservice.dk/tso-electricity/PowerSystemRightNow', measuredAt: ago(0.1)}};
  // SE: -1600 - 1300 + 100, although demand minus production would say +300. NO: mix unchanged for 6 h. EE: a link's direction is unknown.
  const want = {DK: '-0.5 GW', SE: '-2.8 GW', FI: '0.9 GW', NO: null, EE: null, PL: '2.5 GW'};
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [];
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/energy.json*', r => r.fulfill({json: {...energy, grid}}));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({json: doc}));
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      const plain = s => s.replace(/[\u2212\u2013]/g, '-').replace(/\s+/g, ' ');
      // hover and read in one step: the page draws itself again while data arrives, and that closes the box
      const tip = async s => plain(await p.locator('#ov2').evaluate((n, s) => { n.querySelector(s).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300})); return n.querySelector('.ov2-tip').innerText; }, s));
      for (const [k, v] of Object.entries(want)) {
        const t = await tip(`.ov2-shape[data-sel=${k}]`);
        if (v) assert.ok(t.includes('Net import ' + v), `${width} ${k}: ${t}`); else assert.ok(!t.includes('Net import'), `${width} ${k}: ${t}`);
      }
      await p.locator('#ov2 .ov2-shape[data-sel=DK]').dispatchEvent('click', {bubbles: true});
      const side = plain(await p.locator('#ov2 .ov2-side').innerText());
      assert.ok(side.includes('Net import -0.5 GW') && side.includes('Demand = production + net import.'), `${width}: ${side}`);
      const card = p.locator('#ov2 .ov2-card', {has: p.locator('h2', {hasText: 'Net exporters and importers'})});
      const bars = await card.locator('svg g').evaluateAll(g => g.map(x => [...x.querySelectorAll('text')].map(t => t.textContent).join(' ')));
      assert.deepEqual(bars, ['SE 2.8', 'DK 0.5', 'FI 0.9', 'PL 2.5'], String(width));
      assert.match(await tip('svg[aria-label^="Net cross-border"] g:nth-of-type(2)'), /Net export.*Energinet/, String(width));
      if (shots) await card.screenshot({path: `${shots}/net-${width}.png`});
      assert.deepEqual(errors, [], String(width)); await p.close();
    }
    console.log('PASS net import from the same reading as the mix');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
