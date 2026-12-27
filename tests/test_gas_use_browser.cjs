// The Gas use layer on the overview: daily figures with their date, grey countries with a reason, no hour-by-hour playback.
// Run against the allowlisted public build with ENERGY_TEST_URL. The ENTSOG file is replaced by a made-up one (gas_use_fixture.cjs).
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const flows = require('./gas_use_fixture.cjs'), G = require('../gas-use.js');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.GAS_SHOTS;
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), errors = [], asked = [];
      p.on('pageerror', e => errors.push(String(e))); p.on('request', r => asked.push(r.url()));
      // Great Britain's newest day lacks its distribution: the day before must show, not a low figure
      const doc = flows(Date.now(), ({ countries, days, set }) => { countries.UK.incomplete = { [days.at(-1)]: ['distribution', 'lng'] }; set('UK', days.at(-1), { distribution: 9, lng: 9 }); });
      const [prev, last] = doc.days.slice(-2).map(G.nice);
      await p.route('**/data/entsog-gas-flows-v1.json*', r => r.fulfill({ json: doc }));
      // the committed yearly and monthly files, dated so that this test does not age
      const now = new Date(), ago = n => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 15)), ym = d => d.toISOString().slice(0, 7), said1 = ago(1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const yearly = structuredClone(require('../data/gas-use-yearly-v1.json')), monthly = structuredClone(require('../data/gas-use-monthly-v1.json')), last1 = now.getUTCFullYear() - 1;
      Object.values(yearly.countries).forEach(c => { c.year = last1; }); Object.values(monthly.countries).forEach(c => { c.month = ym(ago(1)); }); monthly.countries.TR.month = ym(ago(4)); monthly.countries.DE.gwhPerDay = 2930;
      await p.route('**/data/gas-use-yearly-v1.json*', r => r.fulfill({ json: yearly })); await p.route('**/data/gas-use-monthly-v1.json*', r => r.fulfill({ json: monthly }));
      await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' });
      await p.locator('#ov2 .ov2-svg').waitFor({ timeout: 60000 });
      await p.locator('#ov2 [data-layer=gas]:not([disabled])').waitFor({ timeout: 30000 });
      if (await p.locator('#ov2-hour').count()) await p.locator('#ov2-hour').evaluate(s => { s.value = 0; s.dispatchEvent(new Event('input', { bubbles: true })); });
      await p.locator('#ov2 [data-layer=gas]').click();
      const cols = await p.locator('#ov2 .ov2-svg .ov2-col').evaluateAll(a => a.map(x => x.getAttribute('aria-label')).sort());
      assert.deepEqual(cols.filter(c => !c.includes('average')), ['France: 1,500 GWh', 'Great Britain: 2,500 GWh', 'Latvia: 40 GWh']);
      assert.ok(cols.includes(`Germany: 2,930 GWh, average per day in ${said1}, Eurostat`), cols.join('; ')); assert.ok(cols.some(c => c.startsWith('Switzerland: ')));
      const side = p.locator('#ov2 .ov2-side'), text = await side.innerText();
      assert.ok(text.includes(`EUROPE · GAS DAYS ${prev} TO ${last} · GAS USE`.toUpperCase()), text);
      assert.match(text, /4,040 GWh\s+total of 3 countries, not all of Europe/); assert.match(text, /Highest\s+Great Britain\s+2,500 GWh/i);
      assert.match(text, /Not known: [^.]*Norway[^.]*Türkiye/); assert.doesNotMatch(text.split('Not known:')[1], /Germany/); assert.match(text, /Monthly average instead, not in the total or the lists: Germany 2,930/); assert.match(text, /Uses no gas, or very little: Albania, Cyprus, Iceland, Kosovo, Montenegro, Sweden \(yearly/);
      const lists = text.split('Monthly average')[0]; assert.doesNotMatch(lists, /Sweden|Iceland|Norway|Germany/);
      const legend = await p.locator('#ov2 .ov2-legend').innerText();
      assert.match(legend, /GWh per day/); assert.match(legend, /uses no gas, or very little/); assert.match(legend, /not known/);
      assert.match(legend, /paler: monthly figure/);
      // four looks: colour scale, the same scale paler, one calm solid colour, hatching
      const fill = k => p.locator(`#ov2 path.ov2-shape[data-sel=${k}]`).getAttribute('fill');
      const [gbF, seF, isF, noF, deF] = [await fill('GB'), await fill('SE'), await fill('IS'), await fill('NO'), await fill('DE')];
      assert.equal(seF, isF); assert.match(seF, /^#/); assert.notEqual(gbF, seF); assert.match(noF, /ov2hatch/); assert.equal(deF, gbF);
      const pale = k => p.locator(`#ov2 path.ov2-shape[data-sel=${k}]`).getAttribute('fill-opacity').then(Number); assert.ok(await pale('DE') < await pale('GB')); assert.match(legend, /newest complete day for each country/); assert.doesNotMatch(legend, /per hour|GWh\/h/);
      // no playback on a daily figure, and the hour that was open is closed
      assert.equal(await p.locator('#ov2-hour').count(), 0); assert.match(await p.locator('#ov2 .ov2-mapcard').innerText(), /shown per day/);
      if (shots) { await p.locator('#ov2 .ov2-mapcard').scrollIntoViewIfNeeded(); await p.locator('#ov2 .ov2-mapcard').screenshot({ path: `${shots}/gas-map-${width}.png` }); }
      // a country with a figure: its day and how it compares; one without: the reason
      const press = async k => { await p.locator(`#ov2 .ov2-svg [data-sel="${k}"]`).first().dispatchEvent('click'); return side.innerText(); };
      const gb = await press('GB'); assert.match(gb, /Gas use\s+2,500 GWh a day/); assert.ok(gb.includes('gas day ' + prev), gb); assert.match(gb, /9\d % of the official one/);
      const de = await press('DE'); assert.match(de, /2,930 GWh a day \(month\)/); assert.ok(de.includes(`Monthly figure: 2,930 GWh a day, average per day in ${said1}, Eurostat`), de); assert.match(de, /Operators report only 2\d% of Germany/);
      if (shots) await p.locator('#ov2 .ov2-side').screenshot({ path: `${shots}/gas-germany-${width}.png` });
      await press('DE');
      const is = await press('IS'); assert.match(is, /Uses no gas\. None used, imported or produced in \d{4}\. Yearly figure from Eurostat/);
      const se = await press('SE'); assert.match(se, /Uses very little gas\. 9\.0 TWh in the whole of \d{4}/); assert.doesNotMatch(se, /GWh a day/);
      if (shots) await p.locator('#ov2 .ov2-side').screenshot({ path: `${shots}/gas-sweden-${width}.png` });
      const no = await press('NO'); assert.match(no, /Gas use not known\. .*Norway.*51 TWh/s); assert.match(no, /do not fit the official yearly figure/); await press('NO');
      if (width > 900) {
        // found, scrolled to, shown and read in one step: between two steps the page may redraw or see the real mouse, and closes the box
        const tip = await p.evaluate(() => { const col = document.querySelector('#ov2 .ov2-svg .ov2-col[data-sel=FR]'); col.scrollIntoView({ block: 'center', behavior: 'instant' }); const b = col.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
          document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: x, clientY: y}));
          const t = document.querySelector('#ov2 .ov2-tip:not([hidden])'); return t ? t.innerText : ''; });
        assert.ok(tip.includes('gas day ' + last), tip); await p.mouse.move(2, 2);
      }
      // the supply panel: the newest day that every country has completed
      const gas = await p.locator('#ov2-gas').innerText(); assert.ok(gas.includes(`Gas day ${prev}, the newest with all 4 reporting countries complete`), gas); assert.doesNotMatch(gas, /GWh\/h|per hour/);
      assert.match(gas, /France 800|Great Britain 1,000/);
      if (shots) await p.locator('#ov2-gas').screenshot({ path: `${shots}/gas-supply-${width}.png` });
      // another layer: playback is back, and an hour shows no gas use
      await p.locator('#ov2 [data-layer=demand]').click();
      if (await p.locator('#ov2-hour').count()) { assert.match(await p.locator('#ov2 .ov2-at').innerText(), /^(Now|Latest(, [0-9]{1,2} [A-Z][a-z]{2}, [0-9]{2}:[0-9]{2} UTC)?)$/); }   // with the day when the newest hour is from yesterday
      // a month of gas
      await p.locator('#ov2w').scrollIntoViewIfNeeded(); const month = p.locator('#ov2w section.ov2-card').filter({ hasText: 'A month of gas' }); await month.locator('svg').waitFor({ timeout: 60000 });
      const said = await month.innerText(); assert.match(said, /Used in 16 countries/); assert.match(said, /leaves out [^.]*Germany/); assert.ok(said.includes('Great Britain') === false);
      if (shots) await month.screenshot({ path: `${shots}/gas-month-${width}.png` });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll at ' + width);
      assert.ok(!asked.some(u => u.includes('gas-flows-hourly')), 'the hourly file is not read'); assert.deepEqual(errors, []);
      await p.close();
      // no ENTSOG file: the layer is off, and the page still works
      const q = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), bad = []; q.on('pageerror', e => bad.push(String(e)));
      await q.route('**/data/entsog-gas-flows-v1.json*', r => r.fulfill({ status: 404, body: '' }));
      await q.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await q.locator('#ov2-gas').filter({ hasText: 'These figures could not be loaded' }).waitFor({ timeout: 60000 });
      assert.ok(await q.locator('#ov2 [data-layer=gas]').isDisabled()); assert.deepEqual(bad, []); await q.close();
      console.log('PASS gas use layer', width);
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
