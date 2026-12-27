// Energy-Charts 12 hours behind and a fresh backup from ENTSO-E: the Overview and the power map must show the same countries with the same figures, each with
// its source, and flows are "not known", never zero. The world map shows only flows, which the backup does not hold.
// The figures are made here, relative to the real clock; the rest is the public build at ENERGY_TEST_URL.
const assert = require('node:assert/strict'), { chromium } = require('playwright'), G = require('../generation-now.js');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, HOUR = 3600e3, now = Date.now(), at = h => new Date(now - h * HOUR).toISOString().slice(0, 19) + 'Z';
(async () => {
  const get = async n => (await fetch(new URL('data/' + n, base))).json(), real = await get('europe-grid-v1.json'), en = await get('energy.json');
  const row = (h, mix, more) => ({ groupsReported: Object.keys(mix), fetchedAt: at(h), ...more, latest: { timeUtc: at(h), loadMw: 10000, netImportMw: more ? null : 700, renewableShareOfLoadPct: null, mixMw: mix, missingSeries: [] }, hourly: [] });
  const old = { windOnshore: 2000, gas: 8000 }, fresh = { windOnshore: 9000, gas: 1000, hydro: -500 };      // 20 % and 90 % renewable; pumping is not generation
  const main = Object.fromEntries(Object.keys(real.countries).map(k => [k, row(12, old)])), codes = ['DE', 'FR', 'ES', 'IT', 'PL', 'SE', 'NO', 'AT'], backup = Object.fromEntries(codes.map(k => [k, row(k === 'AT' ? 5 : 1, fresh, { source: 'ENTSO-E' })]));
  const flows = Object.fromEntries(Object.entries(real.flows).map(([k, f]) => [k, { ...f, latest: f.latest && { ...f.latest, timeUtc: at(12) } }]));
  const grid = { ...en.grid, checkedAt: at(.1), since: { DK: at(.2), NO: at(3) }, denmark: en.grid.denmark || {}, byCountry: { DK: { wind: 3000, solar: 0, thermal: 1000, consumption: 5000 }, NO: { hydro: 5000, thermal: 5000, consumption: 9000 } } };
  const eg = { ...real, countries: main, flows, backup: { provider: 'ENTSO-E Transparency Platform', countries: backup } }, gb = { rows: [{ startUtc: at(.7), fuels: { WIND: 6000, CCGT: 4000, INTFR: 900 } }] }, energy = { ...en, grid };

  // the rule itself
  const C = G.newest(eg, energy, gb, now), said = k => [C[k].provider, C[k].time, Math.round(C[k].ren)];
  assert.deepEqual([said('DE'), said('CH'), said('DK'), said('GB')], [['ENTSO-E', at(1), 90], ['Energy-Charts', at(12), 20], ['Energinet', at(.2), 75], ['Elexon', at(.7), 60]]);
  assert.equal(C.DE.genMw, 10000); assert.equal(C.DE.netImportMw, null, 'not known, not zero'); assert.equal(C.DK.atLeast, true); assert.equal(said('NO')[0], 'ENTSO-E', 'Statnett has stood still for three hours');
  const moved = G.newest({ ...eg, backup: { countries: { NO: row(3, fresh, { source: 'ENTSO-E' }) } } }, { ...energy, grid: { ...grid, since: { NO: at(.2) } } }, null, now); assert.deepEqual([moved.NO.provider, Math.round(moved.NO.ren)], ['Statnett', 50]);
  assert.deepEqual(G.newest(null, null, null, now), {}); assert.equal(G.newest({ countries: { DE: row(80, old) } }, null, null, now).DE, undefined, 'over 72 hours');

  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      for (const [n, json] of [['europe-grid-v1', eg], ['energy', energy], ['gb-fuel-mix-v1', gb]]) await p.route(`**/data/${n}.json*`, r => r.fulfill({ json }));
      await p.goto(base + 'power-map.html?old=1&region=europe', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelectorAll('#pmKpis > div').length >= 3, null, { timeout: 60000 });
      const t = id => p.evaluate(id => document.getElementById(id).textContent, id), lede = await t('pmLede'), top = await p.locator('#pmTop tr').allTextContents(), line = n => top.find(x => x.includes(n)) || '';
      assert.match(lede, /^10 of [0-9]+ countries have generation figures from the last 7 hours\. 1 over 2 hours old/, lede);
      assert.match(line('Germany'), /90 %/); assert.ok(!/ago/.test(line('Germany'))); assert.match(line('United Kingdom') || line('Britain'), /60 %/); assert.match(line('Switzerland') || 'no data', /no data/);
      const kpis = await t('pmKpis'); assert.match(kpis, /Largest flowNot known/); assert.ok(!/flow0/.test(kpis)); const src = await t('pmSources');
      assert.match(src, /generation from ENTSO-E: [^·]*Austria[^·]*Germany/); assert.match(src, /generation from Energinet: Denmark/); assert.match(src, /generation from Elexon: /); assert.ok(!/generation from Energy-Charts/.test(src), 'nothing 12 hours old');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no scrolling sideways'); if (shots) await p.screenshot({ path: `${shots}/newest-power-${width}.png` });
      if (width === 1200) { await p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 60000 }); await p.locator('#pmTop button', { hasText: 'Germany' }).click(); const pop = await p.locator('.pm-pop').innerText(); assert.match(pop, /Renewable share now 90 % of 10\.0 GW/); assert.match(pop, /Source: ENTSO-E/); }
      // the Overview says the same
      await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await p.locator('#ov2 .ov2-svg').waitFor({ timeout: 60000 }); await p.locator('#ov2 [data-layer=ren]').click();
      const tip = k => p.evaluate(k => { document.querySelector(`#ov2 .ov2-shape[data-sel=${k}]`).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300 })); return document.querySelector('#ov2 .ov2-tip').innerText; }, k);
      for (const k of ['DE', 'SE', 'AT', 'DK', 'GB']) { const x = await tip(k); assert.ok(x.includes(Math.round(C[k].ren) + ' %') && x.includes(C[k].provider), `${k} on the Overview: ${x}`); }
      assert.deepEqual(errors, []); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.close();
    }
    console.log('Newest generation: Energy-Charts behind, the Overview and the power map show the same figures from the backup, each with its source; flows not known');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
