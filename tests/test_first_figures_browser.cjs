// A country whose first figures are often corrected later ("early" in the collector's record) is shown with one plain line, and is not in the
// European share, the line of hours or the lists of highest and lowest. Without the mark, or with another source, nothing changes.
// Made-up figures, relative to the real clock; the rest is the public build at ENERGY_TEST_URL.
const assert = require('node:assert/strict'), { chromium } = require('playwright'), G = require('../generation-now.js');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, HOUR = 3600e3, whole = Math.floor(Date.now() / HOUR) * HOUR, at = h => new Date(whole - h * HOUR).toISOString().slice(0, 19) + 'Z';
const LINE = 'First figures. They are often corrected later.', flat = x => x.replace(/\s+/g, ' ');
(async () => {
  const get = async n => (await fetch(new URL('data/' + n, base))).json(), real = await get('europe-grid-v1.json'), en = await get('energy.json'), F = real.hourlyFields;
  const row = (name, mix, more) => { const load = 10000; return { name, groupsReported: Object.keys(mix), fetchedAt: at(1), ...more, latest: { timeUtc: at(1), loadMw: load, netImportMw: 0, renewableShareOfLoadPct: null, mixMw: mix, missingSeries: [] },
    hourly: Array.from({ length: 24 }, (_, i) => [at(24 - i)].concat(F.map(f => f === 'loadMw' ? load : mix[f.slice(0, -2)] ?? null))) }; };
  const half = { windOnshore: 20000, gas: 20000 }, countries = Object.fromEntries(['DE', 'FR', 'ES', 'IT', 'PL', 'SE', 'AT', 'PT'].map((k, i) => [k, row(k, i === 7 ? { windOnshore: 4000, gas: 36000 } : half)]));
  countries.CH = row('Switzerland', { hydro: 99000, gas: 1000 });                                  // far too high; 45 % without it, 58 % with it
  const doc = early => ({ ...real, flows: {}, countries, backup: { provider: 'ENTSO-E Transparency Platform', countries: {} }, corrections: { CH: { hours: 50, over: early ? 25 : 2, early }, DE: { hours: 50, over: 0, early: false }, FR: { hours: 3, over: 3, early: null } } });
  const energy = { ...en, grid: undefined }, first = d => Object.entries(G.newest(d, energy, null, Date.now())).filter(([, c]) => c.first).map(([k]) => k);
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const width of [1200, 390]) for (const early of [true, false]) {
      const p = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), errors = [], label = `${width}, ${early ? 'marked' : 'not marked'}`; p.on('pageerror', e => errors.push(String(e)));
      for (const [n, json] of [['europe-grid-v1', doc(early)], ['energy', energy], ['gb-fuel-mix-v1', { rows: [] }]]) await p.route(`**/data/${n}.json*`, r => r.fulfill({ json }));
      await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await p.locator('#ov2 .ov2-svg').waitFor({ timeout: 60000 }); await p.locator('#ov2 [data-layer=ren]').click();
      const text = async q => flat(await p.locator('#ov2 ' + q).first().innerText()), share = early ? 45 : 58, not = early ? 'match' : 'doesNotMatch', n = early ? 8 : 9;
      const tip = k => p.evaluate(k => { document.querySelector(`#ov2 .ov2-shape[data-sel=${k}]`).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300 })); return document.querySelector('#ov2 .ov2-tip').innerText.replace(/\s+/g, ' '); }, k);
      // the share, the lists and the line of hours
      const side = await text('.ov2-side'); assert.match(side, new RegExp(`LATEST · .*?${share} ?%`, 'i'), label + ': ' + side);
      const lists = side.slice(side.search(/highest/i), side.search(/Not in the total|Older data|Hover or tap/)); assert.ok(lists.length > 20, side); assert.equal(/Switzerland/.test(lists), !early, `${label}: ${lists}`);
      assert[not](side, new RegExp(`Not in the total or the lists: Switzerland[.] ${LINE}`), label);
      assert.match(await text('.ov2-why'), new RegExp(`${share} % of the power generated`), label);
      const chart = p.locator('#ov2 .ov2-chart[aria-label^="Renewable share over the last"]'); assert.match(await chart.getAttribute('aria-label'), new RegExp(`last 24 hours, from ${share} to ${share} percent`), label);
      assert[not](await text('#ov2-line-note'), /Left out, because their first figures are often corrected later: Switzerland[.]/, label);
      assert.match(flat(await p.locator('#ov2').innerText()), new RegExp(`${n} countries`), label);
      // the country stays on the map with its own value, unchanged, and says what it is
      const ch = await tip('CH'); assert.match(ch, /Renewables 99 %/, label); assert.equal(ch.includes(LINE), early, `${label}: ${ch}`); assert.ok(!(await tip('DE')).includes(LINE), label); assert.ok(!(await tip('FR')).includes(LINE), label + ': too few hours is not a mark');
      await p.locator('#ov2 .ov2-shape[data-sel=CH]').dispatchEvent('click', { bubbles: true }); const own = await text('.ov2-side'); assert.match(own, /Renewable share 99 %/, label); assert.equal(own.includes(LINE), early, label);
      if (shots) { await p.evaluate(() => document.querySelector('#ov2 .ov2-side').scrollIntoView({ block: 'center' })); await p.screenshot({ path: `${shots}/first-${width}-${early}.png` }); }
      // an earlier hour
      await p.locator('#ov2-hour').evaluate(e => { e.value = 9; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
      const hour = await tip('CH'); assert.match(hour, /Renewables 99 %/, label); assert.equal(hour.includes(LINE), early, label);
      // every country by hour
      await p.locator('#ov2w').scrollIntoViewIfNeeded(); const heat = p.locator('#ov2w .ov2-heat[aria-label^="Renewable"]'); await heat.waitFor({ timeout: 30000 });
      const aria = await heat.getAttribute('aria-label'); assert.equal(/highest average Switzerland/.test(aria), !early, `${label}: ${aria}`); assert.ok((await heat.locator('text').allTextContents()).includes('Switzerland'), label);
      // one country's page
      await p.evaluate(() => { localStorage.setItem('energy-grid-country', 'CH'); }); await p.goto(base + '?old=1&country=1#grid', { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => /Makes|Made/.test(document.getElementById('gaAnswer').innerText), null, { timeout: 60000 }); assert.equal(flat(await p.locator('#gaAnswer').innerText()).includes(LINE), early, label);
      // the power map: in no total, still in the table
      await p.goto(base + 'power-map.html?old=1&region=europe', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelectorAll('#pmKpis > div').length >= 3, null, { timeout: 60000 });
      const kpis = flat(await p.locator('#pmKpis').innerText()), lede = await p.locator('#pmLede').innerText(), top = await p.locator('#pmTop tr').allTextContents();
      assert.match(kpis, new RegExp(`${share} %`), `${label}: ${kpis}`); assert.match(kpis, early ? /320 GW/ : /420 GW/, label); assert[not](lede, new RegExp(`Not in the totals: Switzerland[.] ${LINE}`), label);
      const inTable = top.find(x => x.includes('Switzerland')); if (inTable) assert.equal(/first figures/.test(inTable), early, label);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ': sideways scroll');
      assert.deepEqual(errors, [], label); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.close();
    }
    // the mark belongs to Energy-Charts' figures only
    assert.deepEqual(first(doc(true)), ['CH']); assert.deepEqual(first(doc(false)), []);
    const other = doc(true); other.backup.countries.CH = row('Switzerland', half, { source: 'ENTSO-E' }); assert.deepEqual(first(other), []); assert.equal(other.corrections.CH.early, true, 'the mark itself stays');
    // seen on the page: while the country comes from ENTSO-E nothing says "first figures", and it is in the lists
    const p = await browser.newPage({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
    for (const [n, json] of [['europe-grid-v1', other], ['energy', energy], ['gb-fuel-mix-v1', { rows: [] }]]) await p.route(`**/data/${n}.json*`, r => r.fulfill({ json }));
    await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await p.locator('#ov2 .ov2-svg').waitFor({ timeout: 60000 }); await p.locator('#ov2 [data-layer=ren]').click();
    const all = flat(await p.locator('#ov2').innerText()); assert.ok(!/first figures/i.test(all), 'from ENTSO-E'); assert.match(all, /Switzerland 50 %/i);
    console.log('PASS first figures are marked and in no comparison');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
