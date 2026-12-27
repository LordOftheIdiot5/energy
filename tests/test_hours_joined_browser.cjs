// The European lines join Energy-Charts' and ENTSO-E's hours: one source per country and hour, named where the hour is shown.
// A country where the two do not agree keeps one source, and the newest figures are the same as without the join.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', HOUR = 3600e3, whole = Math.floor(Date.now() / HOUR) * HOUR, at = back => new Date(whole - back * HOUR).toISOString().slice(0, 19) + 'Z';
(async () => {
  const get = async f => (await fetch(new URL('data/' + f, base))).json(), energy = await get('energy.json'), eu = await get('europe-grid-v1.json'), gb = await get('gb-fuel-mix-v1.json'), F = eu.hourlyFields;
  // hours from `first` to `last` hours ago
  const row = (first, last, mix, more) => { const load = mix.windOnshore + mix.gas; return {groupsReported: Object.keys(mix), fetchedAt: at(last - 1), ...more,
    latest: {timeUtc: at(last), loadMw: load, netImportMw: null, renewableShareOfLoadPct: null, mixMw: mix, missingSeries: []},
    hourly: Array.from({length: first - last + 1}, (_, i) => [at(first - i)].concat(F.map(f => f === 'loadMw' ? load : mix[f.slice(0, -2)] ?? null)))}; };
  const a = {windOnshore: 20000, gas: 20000}, b = {windOnshore: 20800, gas: 20000}, s = {windOnshore: 1000, gas: 1000};   // 50 % and 51 %
  const countries = Object.fromEntries(['DE', 'FR', 'ES'].map(k => [k, row(35, 12, a, {name: k})]).concat([['SI', row(35, 12, s, {name: 'Slovenia'})], ['CH', row(35, 12, s, {name: 'Switzerland'})]]));
  const back = Object.fromEntries(['DE', 'FR', 'ES'].map(k => [k, row(14, 1, b, {source: 'ENTSO-E', ...(k === 'DE' ? {area: 'Germany and Luxembourg together'} : {})})]).concat([['SI', row(14, 1, s, {source: 'ENTSO-E'})]]));
  const doc = {...eu, corrections: undefined, flows: {}, countries, backup: {provider: 'ENTSO-E Transparency Platform', countries: back}};
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [], label = String(width);
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/energy.json*', r => r.fulfill({json: {...energy, grid: undefined}}));
      await p.route('**/data/gb-fuel-mix-v1.json*', r => r.fulfill({json: {...gb, rows: []}}));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({json: doc}));
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      await p.locator('#ov2 [data-layer=ren]').click();
      const flat = x => x.replace(/\s+/g, ' '), text = async q => flat(await p.locator('#ov2 ' + q).first().innerText());
      const chart = p.locator('#ov2 .ov2-chart[aria-label^="Renewable share over the last"]');
      assert.match(await chart.getAttribute('aria-label'), /over the last 24 hours, from 50 to 51 percent/, label);
      assert.match(await text('#ov2-line-note'), /^The same 3 of 5 countries in every hour.*: Slovenia, Switzerland\. Hours are joined from ENTSO-E and Energy-Charts: one source per country and hour/, label);
      assert.match(await text('.ov2-why'), /supply 51 % of the power generated right now; in the 3 countries .* 51 %, close to their 24-hour average of 51 %/, label);
      // each hour's box in the chart names its sources
      const box = i => p.evaluate(i => { const r = document.querySelectorAll('#ov2 .ov2-chart[aria-label^="Renewable share over the last"] rect'); r[i].dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300})); return document.querySelector('#ov2 .ov2-tip').innerText.replace(/\s+/g, ' '); }, i);
      assert.match(await box(0), /Renewable share 50\.0 %.*From Energy-Charts 3/, label); assert.match(await box(23), /Renewable share 51\.0 %.*From ENTSO-E 3/, label);
      // playback: hour 9 is the last before ENTSO-E's first (14 hours ago), hour 10 is its first; both have it from there on
      const play = i => p.locator('#ov2-hour').evaluate((n, i) => { n.value = i; n.dispatchEvent(new Event('input', {bubbles: true})); n.dispatchEvent(new Event('change', {bubbles: true})); }, i);
      const tip = async k => flat(await p.evaluate(k => { document.querySelector(`#ov2 .ov2-shape[data-sel=${k}]`).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300})); return document.querySelector('#ov2 .ov2-tip').innerText; }, k));
      await play(9); assert.match(await tip('DE'), /Renewables 50 %.*UTC · Energy-Charts/, label); assert.doesNotMatch(await tip('SI'), /Renewables/, label + ': Slovenia is not joined');
      assert.match(await text('.ov2-legend'), /Countries in this hour by source: Energy-Charts 4\./, label);
      await play(10); assert.match(await tip('DE'), /Renewables 51 %.*UTC · ENTSO-E, Germany and Luxembourg together/, label);
      await p.locator('#ov2 .ov2-shape[data-sel=DE]').dispatchEvent('click', {bubbles: true});
      assert.match(await text('.ov2-side'), /Source: ENTSO-E, Germany and Luxembourg together/, label); await play(9); assert.match(await text('.ov2-side'), /Source: Energy-Charts/, label);
      assert.match(await p.locator('#ov2').evaluate(n => n.textContent), /Earlier hours ENTSO-E does not have are from Energy-Charts where the two agree/, label);
      await p.locator('#ov2w').scrollIntoViewIfNeeded(); const heat = p.locator('#ov2w .ov2-heat[aria-label^="Renewable"]'); await heat.waitFor({timeout: 30000});
      const row1 = await heat.locator('text').allTextContents(); assert.equal(row1[row1.indexOf('Germany') + 1], '51 %', label); assert.equal(row1[row1.indexOf('Switzerland') + 1], '50 %', label);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ': sideways scroll');
      assert.deepEqual(errors, [], label); await p.close();
    }
    console.log('PASS hours joined from two sources');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
