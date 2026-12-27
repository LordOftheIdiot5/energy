// Norway comes from Statnett while its reading is newer than the ENTSO-E backup's hour, and goes back to the backup when
// Statnett stands still, is older or is missing. Sweden and Finland stay on the backup, and so do Norway's earlier hours.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
const ago = h => new Date(Date.now() - h * 3600e3).toISOString(), hour = h => new Date(Math.floor(Date.now() / 3600e3 - h) * 3600e3).toISOString().slice(0, 19) + 'Z';
(async () => {
  const get = async f => (await fetch(new URL('data/' + f, base))).json(), energy = await get('energy.json'), eu = await get('europe-grid-v1.json'), F = eu.hourlyFields;
  const row = (back, more) => { const mix = {hydro: 5000, gas: 5000}; return {name: 'x', ecCode: 'x', groupsReported: Object.keys(mix), fetchedAt: ago(0), ...more,   // 50 % renewable
    latest: {timeUtc: hour(back), loadMw: 11000, netImportMw: null, renewableShareOfLoadPct: null, mixMw: mix, missingSeries: []},
    hourly: Array.from({length: 24}, (_, i) => [hour(back + 23 - i)].concat(F.map(f => f === 'loadMw' ? 11000 : mix[f.slice(0, -2)] ?? null)))}; };
  const file = (back, codes = ['NO', 'SE', 'FI']) => ({...eu, flows: {}, countries: Object.fromEntries(['NO', 'SE', 'FI', 'DE'].map(k => [k, row(14)])),
    backup: {provider: 'ENTSO-E Transparency Platform', countries: Object.fromEntries(codes.map(k => [k, row(back, {source: 'ENTSO-E', since: ago(5)})]))}});
  const mix = {hydro: 9000, wind: 900, thermal: 100, consumption: 12000};   // 99 % renewable
  const grid = no => ({source: 'Statnett driftsdata', sourceUrl: 'https://driftsdata.statnett.no/', checkedAt: ago(.1), mix: {}, generation: 1,
    byCountry: {NO: mix, SE: mix, FI: mix}, since: {NO: ago(no), SE: ago(.2), FI: ago(.2)}, flows: [{from: 'SE3', to: 'NO1', mw: 1500}, {from: 'NO2', to: 'DE', mw: 400}]});
  const gone = grid(.2); delete gone.byCountry.NO; delete gone.since.NO;
  const cases = {   // name: [energy grid, Europe grid, Norway from Statnett?]
    fresher: [grid(.2), file(5), true], 'stands still': [grid(3), file(6), false], older: [grid(1.8), file(1), false], missing: [gone, file(5), false], 'no grid': [undefined, file(5), false],
    'only Norway on the backup': [grid(.2), file(5, ['NO']), true]};
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    for (const width of [1200, 390]) for (const [name, [g, doc, statnett]] of Object.entries(cases)) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [], label = width + ' ' + name;
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/energy.json*', r => r.fulfill({json: {...energy, grid: g}}));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({json: doc}));
      await p.route('**/data/gb-fuel-mix-v1.json*', r => r.fulfill({json: {rows: []}}));   // the hour axis must not hang on Britain's hours
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      await p.locator('#ov2 [data-layer=ren]').click();
      // hover and read in one step: the page draws itself again while data arrives, and that closes the box
      const tip = async k => (await p.locator('#ov2').evaluate((n, s) => { n.querySelector(s).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300})); return n.querySelector('.ov2-tip').innerText; }, `.ov2-shape[data-sel=${k}]`)).replace(/\s+/g, ' ');
      const no = await tip('NO');
      if (statnett) assert.ok(/at least 99 %/.test(no) && no.includes('Demand 12.0 GW') && no.includes('Net import 1.1 GW') && no.includes('Statnett') && !/ENTSO-E|h ago/.test(no), `${label}: ${no}`);
      else assert.ok(no.includes('Renewables 50 %') && no.includes('Demand 11.0 GW') && no.includes('ENTSO-E') && !/Statnett|Net import/.test(no), `${label}: ${no}`);
      const only = name.startsWith('only');
      if (!only) for (const k of ['SE', 'FI']) { const t = await tip(k); assert.ok(t.includes('Renewables 50 %') && t.includes('ENTSO-E') && !t.includes('Statnett'), `${label} ${k}: ${t}`); }
      const legend = async () => (await p.locator('#ov2 .ov2-legend').innerText()).replace(/\s+/g, ' '), all = await p.locator('#ov2').evaluate(n => n.textContent);
      assert.equal(all.includes('Earlier hours from ENTSO-E Transparency Platform: Norway'), statnett, label);
      assert.equal((await legend()).match(/(\d) countr\S+ (is|are) from ENTSO-E now/)?.[1], only ? undefined : statnett ? '2' : '3', `${label}: ${await legend()}`);
      // an earlier hour: Norway's figures and the credit are ENTSO-E's
      await p.locator('#ov2-hour').evaluate(n => { n.value = 20; n.dispatchEvent(new Event('input', {bubbles: true})); n.dispatchEvent(new Event('change', {bubbles: true})); });
      const past = await tip('NO'); assert.ok(past.includes('Renewables 50 %') && past.includes('Demand 11.0 GW') && !past.includes('Statnett'), `${label} earlier: ${past}`);
      assert.match(await legend(), only ? /in this hour by source: .*ENTSO-E 1\b/ : /in this hour by source: .*ENTSO-E 3\b/, label + ' earlier');
      assert.deepEqual(errors, [], label); await p.close();
    }
    console.log('PASS Norway from the fresher source');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
