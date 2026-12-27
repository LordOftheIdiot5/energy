// The Hydro page in a real browser: the answer first on one phone screen, what belongs to it, the folded proof with nothing gone, and
// every old address. Run: ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_hydro_answer_browser.cjs
const assert = require('assert'), fs = require('fs'), path = require('path'), {chromium} = require('playwright');
const H = require('../hydro-answer.js'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8765/', file = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', f), 'utf8'));
const hist = file('hydro-v1.json'), norm = file('hydro-normal-v1.json'), f1 = v => v.toFixed(1);

(async () => {
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox']});
  try {
    async function open(width, hash = '#hydro', opt = {}) {
      const ctx = await browser.newContext({viewport: {width, height: width < 700 ? 844 : 900}, reducedMotion: 'reduce', hasTouch: width < 700}), p = await ctx.newPage(), errors = [];
      p.on('pageerror', e => errors.push(String(e))); for (const [url, how] of Object.entries(opt.route || {})) await p.route(url, how);
      await p.goto(base + '?old=1' + hash, {waitUntil: 'domcontentloaded'}); return {p, ctx, errors, text: s => p.locator(s).innerText()};
    }
    for (const width of [1200, 390]) {
      const {p, ctx, errors, text} = await open(width); await p.locator('#hydroNow .pa-big').waitFor({timeout: 45000}); await p.locator('#hydroNow .ha-gauge').waitFor({timeout: 45000});
      // 1. the answer: the country first, its verdict by rule, and any area that is at the end of its own list
      const N = H.area('NO', hist, norm), t = await text('#haAnswer'); assert.match(t, /Water in the reservoirs: Norway/); assert.ok(t.includes(f1(N.fill)) && t.includes(`normal ${f1(N.normal)} %`), t); assert.ok(t.includes(H.placeText(N.place, N.week)[1]), t);
      const ends = ['NO1', 'NO2', 'NO3', 'NO4', 'NO5'].filter(z => /est$/.test(H.area(z, hist, norm).place.kind)); await p.waitForFunction(n => document.querySelectorAll('#haAnswer .pa-level').length === n, 1 + ends.length, {timeout: 45000});
      for (const z of ends) assert.match(await text('#haAnswer'), new RegExp(z + ': (lowest|highest) of 3'));
      assert.doesNotMatch(t, /price/i, 'no price effect is stated');
      const box = await p.locator('#haAnswer .pa-level').last().boundingBox(); assert.ok(box.y >= 0 && box.y + box.height < (width < 700 ? 844 : 900), `${width}: the verdict ends at ${Math.round(box.y + box.height)}, outside the first screen`);
      assert.equal(await p.locator('#enNav a[href="#hydro"], #enNav a[href="#hydroLab"]').count(), 1, 'one menu item');
      // 2. what belongs to it, without a claim of cause
      await p.waitForFunction(() => /Water lying as snow/.test(document.querySelector('#haWhy').innerText), null, {timeout: 45000}); const why = await text('#haWhy');
      assert.match(why, /Finse \d+ mm/); assert.match(why, /Five points in Norway, not whole areas/); assert.match(why, /do not prove/); assert.doesNotMatch(why, /because|caused|unusual/i);
      // 3. another area
      await p.locator('#haArea').selectOption('NO4'); const A = H.area('NO4', hist, norm); assert.match(await text('#haTitle'), /NO4, Troms\u00f8/); assert.ok((await text('#haAnswer')).includes(H.placeText(A.place, A.week)[1])); assert.equal(await p.locator('#haAnswer .pa-level').count(), 1);
      await p.reload({waitUntil: 'domcontentloaded'}); await p.locator('#hydroNow .pa-big').waitFor({timeout: 45000}); assert.equal(await p.locator('#haArea').inputValue(), 'NO4', 'the choice is remembered');
      // 4. the proof: every area with its place, and every old part still there, folded
      await p.waitForFunction(() => [...document.querySelectorAll('[data-ha-place]')].filter(e => e.textContent).length === 5, null, {timeout: 45000});
      const order = await p.evaluate(() => ['#hydroNow', '#hydro', '#hydroLab', '#history'].map(s => document.querySelector(s).getBoundingClientRect().top)); assert.ok(order.every((y, i) => !i || y > order[i - 1]), String(order));
      assert.equal(await p.locator('#labKpis').isVisible(), false); assert.equal(await p.locator('#historyChart').isVisible(), false);
      const tall = await p.evaluate(() => document.documentElement.scrollHeight / innerHeight); assert.ok(tall < (width < 700 ? 7 : 4), `${width}: ${tall.toFixed(1)} screens`);
      for (const [fold, parts] of [['labFold', ['#labKpis article', '#labChart svg', '#labWeather', '#modelResearchRows select', '#catchResult', '#zoneOutlookRows', '#geoValidation', '#labScenarios']], ['stationFold', ['#hydapiObservations']], ['historyFold', ['#historyChart svg', '#historySummary']], ['haSnowFold', ['#haSnow svg', '#haSnow table']]]) {
        await p.locator(`#${fold} > summary`).click(); for (const s of parts) await p.locator(s).first().waitFor({timeout: 45000});
      }
      assert.ok(await p.locator('#haSnow tbody tr').count() >= 30); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
      assert.deepEqual(errors, []); await ctx.close();
    }
    { // every old address: #hydroLab is the same page and lands on the answer, #history opens its chart, gas keeps its own page, the atlas its layer
      const {p, ctx, errors} = await open(390, '#hydroLab'); const top = s => p.evaluate(x => document.querySelector(x).getBoundingClientRect().top, s);
      await p.locator('#hydroNow .pa-big').waitFor({timeout: 45000}); await p.waitForTimeout(1500); assert.ok(await top('#hydroNow') < 450); assert.equal(await p.locator('#enDetailTitle').innerText(), 'Hydro reservoirs');
      await p.evaluate(() => { location.hash = 'history'; }); await p.waitForURL('**/history.html'); await p.locator('#hiChart svg').waitFor({timeout: 45000}); await p.goBack(); await p.locator('#hydroNow .pa-big').waitFor({timeout: 45000});
      await p.evaluate(() => { location.hash = 'hydro'; }); await p.locator('#hydroNow').waitFor(); await p.locator('#hydroNow a[href="#gas"]').click(); await p.locator('#gas').waitFor();
      await p.evaluate(() => { location.hash = 'hydro'; }); await p.locator('#hydroNow').waitFor(); await p.locator('#hydroNow a[href="#energyMap"]').click(); await p.locator('#energyMap').waitFor(); assert.equal(await p.locator('#energyMap [data-layer="hydro"]').first().getAttribute('aria-pressed'), 'true');
      assert.deepEqual(errors, []); await ctx.close();
    }
    { // a file that does not arrive is said in words, never shown as a number
      const {p, ctx, text} = await open(390, '#hydro', {route: {'**/data/hydro-normal-v1.json*': r => r.fulfill({status: 404})}}); await p.locator('#haAnswer [data-load-again]').waitFor({timeout: 45000});
      assert.match(await text('#haAnswer'), /could not be loaded/); assert.equal(await p.locator('#haAnswer .pa-big').count(), 0);
      await p.locator('#haArea').selectOption('NO2'); await p.locator('#haAnswer .pa-big').waitFor({timeout: 45000}); assert.match(await text('#haAnswer'), /normal is not loaded/); assert.equal(await p.locator('.ha-gauge').count(), 0); await ctx.close();
    }
    { // a month of the snow series that is missing is said, and its neighbour is not called the start of the series
      const {p, ctx, text} = await open(390, '#hydro', {route: {'**/archive/snow-water/2026-11.json*': r => r.fulfill({status: 404})}}); await p.waitForFunction(() => /Water lying as snow/.test(document.querySelector('#haWhy').innerText), null, {timeout: 45000});
      assert.match(await text('#haWhy'), /A month of the series could not be loaded/); assert.doesNotMatch(await text('#haWhy'), /series begins/); await ctx.close();
    }
    { // a figure in the middle of the years is normal, and old figures say so
      const y = {...norm, norway: norm.norway.filter(r => r.year < 2026 || r.week <= 40).map(r => (r.year === 2026 && r.week === 40 ? {...r, fill_pct: norm.rows.find(n => n.zone === 'NO' && n.week === 40).median_pct} : r))};
      const {p, ctx, text} = await open(390, '#hydro', {route: {'**/data/hydro-normal-v1.json*': r => r.fulfill({json: y})}}); await p.locator('#haAnswer .pa-big').waitFor({timeout: 45000});
      assert.match(await text('#haAnswer'), /Normal for the time of year/); assert.match(await text('#haAnswer'), /days old/); await ctx.close();
    }
    console.log('PASS hydro page');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
