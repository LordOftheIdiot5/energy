// Denmark on the live overview comes from Energinet, with "at least" because its thermal power is not split by fuel.
// A Nordic country whose production stands still shows the age of its figures; Statnett's old Danish figures are not used.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.DENMARK_SHOTS;
const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
(async () => {
  const energy = await (await fetch(new URL('data/energy.json', base))).json(), eu = await (await fetch(new URL('data/europe-grid-v1.json', base))).json();
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    ['DK', 'SE'].forEach(k => { delete eu.countries[k]; if (eu.backup && eu.backup.countries) delete eu.backup.countries[k]; });
    const grid = {source: 'Statnett driftsdata', sourceUrl: 'https://driftsdata.statnett.no/', checkedAt: ago(0.1), flows: [], mix: {}, generation: 1,
      byCountry: {SE: {hydro: 6000, wind: 2000, nuclear: 2000, consumption: 11000}, DK: {wind: 4400, solar: 400, thermal: 1200, consumption: 5200}},
      since: {SE: ago(6), DK: ago(0.2)}, denmark: {source: 'Energinet, Energi Data Service (PowerSystemRightNow)', sourceUrl: 'https://www.energidataservice.dk/tso-electricity/PowerSystemRightNow', measuredAt: ago(0.2)}};
    const frozen = {...grid, byCountry: {...grid.byCountry, DK: {hydro: 2, wind: 194, thermal: 1541, other: 661, consumption: 4605}}};
    delete frozen.denmark; delete frozen.since;
    for (const width of [1200, 390]) for (const [name, g] of [['energinet', grid], ['frozen', frozen]]) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [], label = width + ' ' + name;
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/energy.json*', r => r.fulfill({json: {...energy, grid: g}}));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({json: eu}));
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      await p.locator('#ov2 [data-layer=ren]').click();
      // found, shown and read in one step: between two steps the page may redraw or see the real mouse, and closes the box
      const tip = k => p.evaluate(k => { document.querySelector(`#ov2 .ov2-shape[data-sel=${k}]`).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300})); return document.querySelector('#ov2 .ov2-tip').innerText; }, k);
      const dk = await tip('DK'), se = await tip('SE');
      if (name === 'frozen') assert.ok(!/8 %|Statnett/.test(dk), `${label}: ${dk}`);
      else {
        assert.ok(dk.includes('at least 80 %') && dk.includes('Energinet') && !dk.includes('h ago'), `${label}: ${dk}`);
        assert.ok(se.includes('80 %') && !se.includes('at least') && se.includes('Statnett') && se.includes('6 h ago'), `${label}: ${se}`);
        await p.locator('#ov2 .ov2-shape[data-sel=DK]').dispatchEvent('click', {bubbles: true});
        const side = await p.locator('#ov2 .ov2-side').innerText();
        assert.ok(/at least 80 %/.test(side) && /Source: Energinet\. Thermal power is not split by fuel/.test(side), `${label}: ${side}`);
        if (shots) await p.screenshot({path: `${shots}/dk-${width}.png`});
      }
      assert.deepEqual(errors, [], label); await p.close();
    }
    console.log('PASS Denmark from Energinet');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
