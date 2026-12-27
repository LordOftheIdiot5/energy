// Renewables, demand and CO2 on the live overview while Energy-Charts is hours behind: countries in the backup section are
// shown from ENTSO-E with that credit, the others keep Energy-Charts with their age, and without a backup nothing changes.
// The figures are made here, relative to the real clock; the rest of the page uses the public build at ENERGY_TEST_URL.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.GRID_SHOTS;
const HOUR = 3600e3, whole = Math.floor(Date.now() / HOUR) * HOUR, at = back => new Date(whole - back * HOUR).toISOString().slice(0, 19) + 'Z';
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    const grid = await (await fetch(new URL('data/europe-grid-v1.json', base))).json(), F = grid.hourlyFields;
    const row = (back, load, mix, more) => ({groupsReported: Object.keys(mix), fetchedAt: at(back - 1), ...more,
      latest: {timeUtc: at(back), loadMw: load, netImportMw: more ? null : 700, renewableShareOfLoadPct: null, mixMw: mix, missingSeries: []},
      hourly: Array.from({length: 24}, (_, i) => [at(back + 23 - i)].concat(F.map(f => f === 'loadMw' ? load : mix[f.slice(0, -2)] ?? null)))});
    const old = {windOnshore: 2000, gas: 8000}, fresh = {windOnshore: 9000, gas: 1000};   // 20 % and 90 % renewable
    const codes = ['DE', 'SE', 'FR', 'ES', 'IT', 'PL', 'CH', 'AT'], countries = {}, backup = {};
    codes.forEach(k => { countries[k] = {name: k, ecCode: k.toLowerCase(), ...row(12, 10000, old)}; });
    ['DE', 'SE'].forEach(k => { backup[k] = row(1, 12000, fresh, {source: 'ENTSO-E', since: at(5), ...(k === 'DE' ? {area: 'Germany and Luxembourg together'} : {})}); });
    // flows: Germany from ENTSO-E in the backup case; France is 12 hours old in both and is not shown next to newer borders
    const link = (back, o, mw, more) => ({intervalMinutes: 60, neighbours: [{id: o, code: o}], latest: {timeUtc: at(back), netImportMw: mw, byNeighbourMw: {[o]: mw}},
      hourly: Array.from({length: 24}, (_, i) => [at(back + 23 - i), mw]), ...more});
    grid.flows = {DE: link(12, 'CZ', 1111), FR: link(12, 'ES', 2222)}; const flows = {DE: link(1, 'CZ', 3333, {source: 'ENTSO-E', missing: []})};
    const cases = {backup: {...grid, countries, backup: {provider: 'ENTSO-E Transparency Platform', countries: backup, flows}}, none: {...grid, countries, backup: undefined}};
    for (const width of [1200, 390]) for (const [name, doc] of Object.entries(cases)) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [], label = width + ' ' + name;
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({json: doc}));
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      // found, shown and read inside the page in one go: it redraws when a late data file comes, and a country found before that is no longer on the page
      const tip = k => p.evaluate(k => { document.querySelector(`#ov2 .ov2-shape[data-sel=${k}]`).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300})); return document.querySelector('#ov2 .ov2-tip').innerText; }, k);
      const on = name === 'backup', legend = () => p.locator('#ov2 .ov2-legend').innerText(), said = '2 countries are from ENTSO-E now, because Energy-Charts is hours behind.';
      for (const [layer, main, second] of [['ren', '20 %', '90 %'], ['demand', '10.0 GW', '12.0 GW'], ['co2', '394 g', '59 g']]) {
        await p.locator(`#ov2 [data-layer=${layer}]`).click();
        const de = await tip('DE'), se = await tip('SE'), ch = await tip('CH');
        assert.ok(de.includes(on ? second : main) && !de.includes(on ? main : second), `${label} ${layer}: ${de}`);
        assert.ok(ch.includes(main) && ch.includes('Energy-Charts') && /\b1[23] h ago/.test(ch), `${label} ${layer}: ${ch}`);
        if (on) {
          assert.ok(de.includes('ENTSO-E, Germany and Luxembourg together') && !de.includes('Energy-Charts') && !de.includes('h ago'), `${label} ${layer}: ${de}`);
          assert.ok(se.includes('ENTSO-E') && !se.includes('Net import'), `${label} ${layer}: ${se}`);
        } else assert.ok(de.includes('Energy-Charts') && /\b1[23] h ago/.test(de), `${label} ${layer}: ${de}`);
        assert.equal((await legend()).includes(said), on, `${label} ${layer}`);
      }
      await p.locator('#ov2 [data-layer=price]').click();
      assert.ok(!(await legend()).includes('hours behind'), label + ': prices have their own sources');
      const all = await p.locator('#ov2').evaluate(n => n.textContent);
      assert.equal(all.includes('Generation and demand from ENTSO-E Transparency Platform now, because Energy-Charts is hours behind: Germany, Sweden'), on, label);
      assert.equal(all.includes('Flows from ENTSO-E Transparency Platform now, because Energy-Charts is hours behind'), on, label);
      const F2 = await p.evaluate(async () => Object.values(NordlGeneration.links(await (await fetch('data/europe-grid-v1.json')).json())).map(f => [f.from, f.to, f.mw, f.src].join(' ')).sort());
      assert.deepEqual(F2, on ? ['CZ DE 3333 ENTSO-E'] : ['CZ DE 1111 Energy-Charts', 'ES FR 2222 Energy-Charts'], label);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ': sideways scroll');
      assert.deepEqual(errors, [], label);
      if (shots) { await p.locator('#ov2 [data-layer=ren]').click(); await p.locator('#ov2 .ov2-mapcard').screenshot({path: `${shots}/grid-${width}-${name}.png`}); }
      await p.close();
    }
    console.log('PASS overview backup: ENTSO-E per country, credit, age, no net import from another source');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
