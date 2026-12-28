// The Weather and demand page in a real browser: the answer first on one phone screen, what belongs to it, the folded proof with
// nothing gone, and the old addresses. Run: ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_weather_answer_browser.cjs
const assert = require('assert'), fs = require('fs'), path = require('path'), {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8765/', real = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/energy.json'), 'utf8')), H = 36e5, start = Math.floor(Date.now() / H) * H;
// the snapshot as if it was made this hour, with one place that turns colder
const snap = {...real, generated: new Date().toISOString(), weather: Object.fromEntries(Object.entries(real.weather).map(([z, w]) => [z, {...w, stale: false, forecastStart: new Date(start).toISOString(), ...(z === 'NO1' ? {tempNow: -4.2, tempMin: -9.5, tempMax: -2, hours: 48, windNow: 1.5, windMean: 2.2} : {})}]))};

(async () => {
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox']});
  try {
    const sum = await (await fetch(base + 'data/weather-demand-v1.json')).json(); assert.ok(JSON.stringify(sum).length < 150000, 'small enough for a phone');
    sum.recent.NO1 = Array.from({length: 48}, (_, i) => [new Date(start - (48 - i) * H).toISOString().slice(0, 13) + 'Z', i % 2 ? 1 : 5]);
    async function open(width, hash = '#weather', route = {}) {
      const ctx = await browser.newContext({viewport: {width, height: width < 700 ? 844 : 900}, reducedMotion: 'reduce', hasTouch: width < 700}), p = await ctx.newPage(), errors = [];
      p.on('pageerror', e => errors.push(String(e)));
      for (const [url, how] of Object.entries({'**/data/energy.json*': r => r.fulfill({json: snap}), '**/data/weather-demand-v1.json*': r => r.fulfill({json: sum}), ...route})) await p.route(url, how);
      await p.goto(base + '?old=1' + hash, {waitUntil: 'domcontentloaded'}); return {p, ctx, errors, text: s => p.locator(s).innerText()};
    }
    for (const width of [1200, 390]) {
      const {p, ctx, errors, text} = await open(width); await p.locator('#waAnswer .pa-level').waitFor({timeout: 45000});
      // 1. the answer, on the first screen, without a word about the season
      const t = await text('#waAnswer'); assert.match(t, /Weather now: Oslo, NO1/); assert.match(t, /\u22124\.2 \u00b0C/); assert.match(t, /Next two days: \u22129\.5 to \u22122\.0 \u00b0C/); assert.match(t, /Colder than the last two days\. They went from 1\.0 to 5\.0/); assert.match(t, /A forecast from MET Norway, not a measurement/); assert.match(t, /no normal temperature/); assert.equal(await p.locator('#weather > .feed-provenance').isVisible(), false, 'nothing kept: no line about it');
      const box = await p.locator('#waAnswer .pa-level').boundingBox(); assert.ok(box.y >= 0 && box.y + box.height < (width < 700 ? 844 : 900), `${width}: ends at ${Math.round(box.y + box.height)}`);
      // 2. what belongs to it: the plain finding with its limit beside it, and no word that judges the forecast
      await p.waitForFunction(() => /How much did the forecast change/.test(document.querySelector('#waWhy').innerText), null, {timeout: 45000}); const why = await text('#waWhy');
      assert.match(why, /used (\d+ % (more|less)|about as much) power in \w+ (than|as) a year before, not corrected for temperature/); assert.match(why, /is not a measurement/);
      assert.doesNotMatch(await p.locator('#weather').innerText(), /\b(right|wrong|accurate|accuracy|unusual)\b/i);
      // 3. another place, remembered; Sweden has no use by group and says so
      await p.locator('#waArea').selectOption('SE1'); assert.match(await text('#waTitle'), /Lule\u00e5, SE1/); assert.match(await text('#waWhy'), /Who uses the power in Norway\s+We have no such figures for Sweden\. These are Norway\u2019s: Homes and cottages used/); await p.reload({waitUntil: 'domcontentloaded'}); await p.locator('#waAnswer .pa-big').waitFor({timeout: 45000}); assert.equal(await p.locator('#waArea').inputValue(), 'SE1'); await p.locator('#waArea').selectOption('NO2');
      // 4. the proof: every old part is still there, folded
      const tall = await p.evaluate(() => document.documentElement.scrollHeight / innerHeight); assert.ok(tall < (width < 700 ? 5 : 3), `${width}: ${tall.toFixed(1)} screens`); assert.equal(await p.locator('#weatherRows').isVisible(), false);
      for (const [fold, parts] of [['waUse', ['svg', 'table']], ['waAreas', ['#weatherRows .wx']], ['waChange', ['table']], ['waFinland', ['svg', 'table']], ['waRadar', ['#radarStatus']], ['demandFold', ['#demandResult', '#demandZone']]]) {
        await p.locator(`#${fold} > summary`).click(); for (const s of parts) await p.locator(`#${fold} ${s}`).first().waitFor({timeout: 45000});
      }
      assert.equal(await p.locator('#weatherRows .wx').count(), Object.keys(real.weather).length); assert.equal(await p.locator('#waChange table').first().locator('tbody tr').count(), 9); assert.match(await text('#waUse'), /NO2: newest month/); assert.ok(await p.locator('#waFinland tbody tr').count() > 20);
      assert.doesNotMatch(await p.locator('#waChange').innerText(), /\b(right|wrong|accurate|accuracy)\b/i); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); assert.deepEqual(errors, []); await ctx.close();
    }
    { // the old addresses: #demand opens the calculator on the same page, the atlas keeps its weather layer, the snow table is on the hydro page
      const {p, ctx, errors} = await open(390, '?old=1#demand', Object.fromEntries([['energy', {json: snap}], ['weather-demand-v1', {json: sum}], ['europe-grid-v1']].map(([f, how]) => [`**/data/${f}.json*`, async r => { await new Promise(ok => setTimeout(ok, 2000)); await (how ? r.fulfill(how) : r.continue()); }]))); await p.locator('#demandZone').waitFor({timeout: 45000});
      await p.waitForFunction(() => /How much did the forecast change/.test(document.querySelector('#waWhy').innerText), null, {timeout: 45000}); await p.waitForTimeout(500);   // the parts above arrive late and must not push it away
      const y = await p.evaluate(() => document.querySelector('#demand').getBoundingClientRect().top); assert.ok(y > -60 && y < 500, 'the calculator stands at ' + y); assert.equal(await p.locator('#weather').isVisible(), true);
      await p.evaluate(() => { location.hash = 'weather'; }); await p.locator('#weather [data-wa-atlas]').click(); await p.locator('#energyMap').waitFor(); await p.waitForFunction(() => document.querySelector('#energyMap [data-layer="weather"]').getAttribute('aria-pressed') === 'true');
      await p.evaluate(() => { location.hash = 'hydro'; }); await p.locator('#snowFold > summary').click(); await p.waitForFunction(() => document.querySelectorAll('#snowSamples tr').length === 5, null, {timeout: 45000}); assert.deepEqual(errors, []); await ctx.close();
    }
    { // what does not arrive is said, the rest stays; old figures say their age; without the last hours there is no verdict
      const old = {...snap, weather: {...snap.weather, NO1: {...snap.weather.NO1, forecastStart: new Date(start - 7 * H).toISOString()}, SE1: {...snap.weather.SE1, stale: true, forecastStart: new Date(start - 30 * H).toISOString()}}};
      const {p, ctx, text} = await open(390, '#weather', {'**/data/weather-demand-v1.json*': r => r.fulfill({status: 404}), '**/data/energy.json*': r => r.fulfill({json: old})}); await p.waitForFunction(() => /could not be loaded/.test(document.querySelector('#waWhy').innerText), null, {timeout: 45000});
      assert.match(await text('#waAnswer'), /7 h old/); assert.match(await text('#weather > .feed-provenance'), /^No new forecast for Lule\u00e5 \(the last one we have is 3[01] hours old\)\.$/); assert.equal(await p.locator('#waAnswer .pa-level').count(), 0); await ctx.close();
    }
    console.log('PASS weather page');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
