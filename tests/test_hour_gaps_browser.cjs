// An hour without one of a country's main groups has no renewable share, only its demand. The European lines hold the same
// countries in every hour and say which are not in them; with under half of the generation there is no line and no average.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.GAP_SHOTS;
const hour = h => new Date(Math.floor(Date.now() / 3600e3 - h) * 3600e3).toISOString().slice(0, 19) + 'Z';
(async () => {
  const get = async f => (await fetch(new URL('data/' + f, base))).json(), energy = await get('energy.json'), eu = await get('europe-grid-v1.json'), gb = await get('gb-fuel-mix-v1.json'), F = eu.hourlyFields;
  // gaps: hours (0 = oldest of 24) in which `lost` is empty
  const country = (name, load, mix, lost, gaps) => ({name, ecCode: name, groupsReported: Object.keys(mix), fetchedAt: hour(0),
    latest: {timeUtc: hour(1), loadMw: load, netImportMw: 0, renewableShareOfLoadPct: null, mixMw: mix, missingSeries: []},
    hourly: Array.from({length: 24}, (_, i) => [hour(24 - i)].concat(F.map(f => f === 'loadMw' ? load : gaps && gaps(i) && lost.includes(f.slice(0, -2)) ? null : mix[f.slice(0, -2)] ?? null)))});
  const half = {windOnshore: 20000, gas: 20000}, no = {hydro: 17000, windOnshore: 2500, gas: 500}, it = {hydro: 6000, gas: 10000, other: 1000, solar: 200};
  const file = (deGap, noGap) => ({...eu, corrections: undefined, backup: undefined, flows: {}, countries: {DE: country('Germany', 45000, half, ['windOnshore'], deGap), FR: country('France', 45000, half),
    NO: country('Norway', 18000, no, ['hydro'], noGap), IT: country('Italy', 27000, it, ['solar'], i => i % 2)}});   // Italy lacks a small group only
  const at6 = i => i >= 6 && i < 14, often = i => i % 5 === 4,   // no 6 whole hours in a row
    cases = {'Norway has a hole': file(null, at6), 'too little left': file(often, often), whole: file()};
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    for (const width of [1200, 390]) for (const [name, doc] of Object.entries(cases)) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [], label = width + ' ' + name;
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/energy.json*', r => r.fulfill({json: {...energy, grid: undefined}}));
      await p.route('**/data/gb-fuel-mix-v1.json*', r => r.fulfill({json: {...gb, rows: []}}));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({json: doc}));
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      await p.locator('#ov2 [data-layer=ren]').click();
      const flat = s => s.replace(/\s+/g, ' '), text = async s => flat(await p.locator('#ov2 ' + s).first().innerText());
      const why = await text('.ov2-why'), kpis = await text('.ov2-kpis'), lineNote = () => text('#ov2-line-note');
      // now: 40 + 19.5 + 6.2 GW of 117.2 GW = 56 %; without Norway 46.2 of 97.2 GW = 48 %, and 47 % on average as Italy's solar is empty in every other hour
      if (name === 'whole') {
        assert.match(why, /supply 56 % of the power generated right now, close to the 24-hour average of 56 %/, label);
        assert.equal(await lineNote(), 'The same 4 countries in every hour.', label); assert.doesNotMatch(kpis, /line = \d/, label);
      } else if (name === 'too little left') {
        assert.match(why, /supply 56 % of the power generated right now\. From/, label);
        assert.doesNotMatch(why, /average/, label); assert.match(await lineNote(), /^Only 2 of 4 countries .* 49 % of the generation shown now\. That is too little/, label);
        assert.equal(await p.locator('#ov2 .ov2-chart[aria-label^="Renewable share over the last"]').count(), 0, label);
      } else {
        assert.match(why, /right now; in the 3 countries with figures for every hour it is 48 %, close to their 24-hour average of 47 %/, label);
        assert.match(await lineNote(), /^The same 3 of 4 countries in every hour, with 83 % of the generation shown now\. Not in it.*: Norway\.$/, label);
        assert.match(kpis, /share of generation now; line = 3 countries/, label);
      }
      // playback of an hour in the hole
      await p.locator('#ov2-hour').evaluate(n => { n.value = 9; n.dispatchEvent(new Event('input', {bubbles: true})); n.dispatchEvent(new Event('change', {bubbles: true})); });
      const tip = async k => flat(await p.evaluate(k => { document.querySelector(`#ov2 .ov2-shape[data-sel=${k}]`).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300})); return document.querySelector('#ov2 .ov2-tip').innerText; }, k));
      const n = await tip('NO');
      if (name === 'whole') assert.match(n, /Renewables 98 %.*Demand 18\.0 GW/, label);
      else { assert.match(n, /Demand 18\.0 GW/, label); assert.doesNotMatch(n, /Renewables|CO₂/, label); }
      assert.match(await tip('IT'), /Renewables 35 %/, label + ': a small missing group does not empty the hour');
      const side = await text('.ov2-side');
      if (name === 'Norway has a hole') assert.match(side, /47 % renewable share of generation, 3 of 4 countries/, label);
      if (name === 'too little left') assert.doesNotMatch(side, /renewable share of generation/, label);
      await p.locator('#ov2 .ov2-shape[data-sel=NO]').dispatchEvent('click', {bubbles: true});
      assert.equal(/A main source is missing in this hour/.test(await text('.ov2-side')), name !== 'whole', label);
      // the heat map of countries and hours follows the same rule
      await p.locator('#ov2w').scrollIntoViewIfNeeded(); const heat = p.locator('#ov2w .ov2-heat[aria-label^="Renewable"]').first(); await heat.waitFor({timeout: 30000});
      const row = await heat.locator('text').allTextContents(); assert.equal(row[row.indexOf('Norway') + 1], '98 %', label + ': average of the whole hours only');
      if (shots) await p.screenshot({path: `${shots}/gap-${width}-${name.split(' ')[0]}.png`, fullPage: false});
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ': sideways scroll');
      assert.deepEqual(errors, [], label); await p.close();
    }
    console.log('PASS hours with a hole');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
