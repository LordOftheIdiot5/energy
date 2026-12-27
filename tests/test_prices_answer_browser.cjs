// The Prices page answers first: price now, cheap or dear, the cheapest and dearest hours, then what belongs to it, then the proof.
// Prices are made here, relative to the time at the start, which the page is given too; the rest of the page uses the public build at ENERGY_TEST_URL.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.PRICE_SHOTS;
const HOUR = 3600e3, OSLO = 'Europe/Oslo';
const dayIn = t => new Intl.DateTimeFormat('sv-SE', {timeZone: OSLO}).format(t);
(async () => {
  const NOW = Date.now();      // one time for the test and for the page: the hour can turn while this runs
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    const real = await (await fetch(new URL('data/energy.json', base))).json();
    // the whole local day around now and the next one, whatever the time of day
    let start = Math.floor(NOW / HOUR) * HOUR; const today = dayIn(start); while (dayIn(start - HOUR) === today) start -= HOUR;
    let end = start; while (dayIn(end) === today) end += HOUR;
    const hours = (from, n) => Array.from({length: n}, (_, i) => from + i * HOUR), T = hours(start, (end - start) / HOUR), M = hours(end, 24);
    const eur = (list, f) => ({date: dayIn(list[0]), complete: true, currency: 'NOK', hours: list.map((_, i) => i), hourLabels: list.map((_, i) => String(i).padStart(2, '0') + ':00'), hourStartsUtc: list.map(t => new Date(t).toISOString()),
      eur: list.map(f), local: list.map((t, i) => f(t, i) * 10), max: Math.max(...list.map(f)) * 10, min: 0, mean: 1, sourceUrl: 'https://example.com/prices', retrievedAt: new Date(NOW - 7 * HOUR).toISOString()});
    const cents = (list, f) => ({date: dayIn(list[0]), complete: true, marketType: 'day_ahead', intervalSeconds: 3600, startsUtc: list.map(t => new Date(t).toISOString()), cents: list.map(f), priceSource: 'Test feed', retrievedAt: new Date(NOW).toISOString()});
    const zone = (z, f, tomorrow) => ({zone: z, country: z.slice(0, 2), label: 'Zone ' + z, currency: 'NOK', stale: false, today: eur(T, f), tomorrow: tomorrow ? eur(M, f) : null});
    const doc = (over = {}) => ({...real, generated: new Date(NOW - 60e3).toISOString(), zones: [zone('NO1', (t, i) => (i + 1) / 100, true), zone('NO5', (t, i) => (i + 1) / 100, true), zone('SE3', () => .001, true)],
      europe: [{...cents(T, (t, i) => i - 3), zone: 'FR', name: 'France', country: 'FR', unit: 'eurocent/kWh', stale: false}], ...over});
    async function open(width, d, opt = {}) {
      const ctx = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce', timezoneId: opt.tz || OSLO, hasTouch: width < 700}), p = await ctx.newPage(), errors = [];
      await p.clock.setFixedTime(NOW);
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/energy.json*', r => { const x = typeof d === 'function' ? d() : d; return x ? r.fulfill({json: x}) : r.abort(); });
      await p.goto(base + '?old=1' + (opt.hash || '#prices'), {waitUntil: 'domcontentloaded'});
      return {p, ctx, errors, text: s => p.locator(s).innerText()};
    }
    const i = Math.floor((NOW - start) / HOUR), left = T.length - i;
    // every way in lands on the answer, also when the page grows later, and lets go when the visitor scrolls
    for (const width of [1200, 390]) {
      const {p, ctx, errors} = await open(width, doc()), top = () => p.evaluate(() => Math.round(document.querySelector('#priceNow').getBoundingClientRect().top));
      const landed = async how => { await p.locator('#priceNow .pa-big').waitFor({timeout: 30000}); await p.waitForTimeout(2500); const t = await top(); assert.ok(t >= 0 && t < 450, `${width} ${how}: the answer stands at ${t}`); };
      const down = async () => { await p.mouse.move(width / 2, 500); await p.mouse.wheel(0, 1500); await p.waitForFunction(() => scrollY > 900); };
      await landed('address');
      await p.evaluate(() => { const x = document.createElement('div'); x.id = 'late'; x.style.height = '900px'; document.querySelector('#priceNow').after(x); }); await landed('address, page grown'); await p.evaluate(() => document.querySelector('#late').remove());
      await down(); await p.waitForTimeout(500); assert.ok(await p.evaluate(() => scrollY) > 900, 'a visitor who scrolled is left alone');
      await p.reload({waitUntil: 'domcontentloaded'}); await landed('reload'); await down();
      const menu = async () => { if (width < 700) await p.locator('#enMenu').click(); await p.locator('#enNav a[href="#prices"]').click(); };
      await menu(); await landed('menu on the page itself');
      await p.evaluate(() => { location.hash = 'overview'; }); await p.waitForTimeout(500); await menu(); await landed('menu from the overview'); await down();
      await p.evaluate(() => { location.hash = 'gas'; }); await p.waitForTimeout(500); await p.goBack(); await landed('back');
      const quick = p.locator('.v901-quick-links a[href="#prices"]'); if (await quick.isVisible()) { await down(); await quick.evaluate(a => a.click()); await landed('phone button'); }
      await p.goto(base + 'us-grid.html', {waitUntil: 'domcontentloaded'}); await p.goto(base + 'index.html#prices', {waitUntil: 'domcontentloaded'}); await landed('from another page'); await down();
      await p.goto(base + 'us-grid.html', {waitUntil: 'domcontentloaded'}); await p.goBack({waitUntil: 'domcontentloaded'}); await landed('back from another page');
      assert.deepEqual(errors, []); await ctx.close();
    }
    for (const width of [1200, 390]) {
      const {p, ctx, errors, text} = await open(width, doc()); await p.locator('#priceNow .pa-big').waitFor({timeout: 30000});
      // 1. the answer, in the first screen
      assert.match(await text('#paTitle'), /NO1/); assert.equal(await p.locator('#paZone').inputValue(), 'NO1'); assert.match(await text('#paGuess'), /We guessed NO1.*cannot tell the zones in Norway apart.*Change it here/);
      const now = await text('#paAnswer'); assert.ok(now.includes(`${(i + 1) * 10 < 100 ? ((i + 1) * 10).toFixed(1) : (i + 1) * 10} EUR/MWh`), now); assert.match(now, /euro cents per kWh/); assert.match(now, /NOK per kWh/); assert.match(await text('.pa-kwh'), /without tax, grid fee and support/);
      assert.match(await text('.pa-level'), i < 8 ? /^Cheap/ : i >= 16 ? /^Dear/ : /^(In the middle|Close to today)/); assert.match(now, /Fetched 7 h ago/);
      assert.ok(left < 2 || await p.locator('.pa-card em').count() === 1, 'the hour that is now is marked once'); if (left > 1) { assert.match(now, /Cheapest left today/); assert.match(now, /Dearest left today/); } assert.match(now, /Cheapest tomorrow/);
      assert.ok((await p.locator('.pa-level').boundingBox()).y < 900, 'the verdict is on the first screen');
      assert.equal(await p.locator('#energyMap').isVisible(), false); assert.equal(await p.locator('#enNav a[href="#prices"], #enNav a[href="#day"]').count(), 1, 'one menu item');
      // 2. what belongs to it, without a claim of cause
      const why = await text('#paWhy'); assert.match(why, /Same price: NO5/); assert.match(why, /Cheaper: SE3 \(1\.0\)/); assert.match(why, /do not prove/); assert.doesNotMatch(why, /because|caused/i);
      // 3. the proof: nothing is gone
      const order = await p.evaluate(() => ['#priceNow', '#day', '#priceZones'].map(s => document.querySelector(s).getBoundingClientRect().top)); assert.ok(order[0] < order[1] && order[1] < order[2]);
      await p.locator('#priceZonesFold > summary').click(); assert.equal(await p.locator('#zones .zone').count(), 4); assert.ok(await p.locator('#zones .zone').first().isVisible());
      await p.locator('#priceModelFold > summary').click(); assert.ok(await p.locator('#priceModelResearch').isVisible()); assert.ok(await p.locator('#gbMarketIndex').isVisible());
      await p.locator('#paTableFold > summary').click(); await p.locator('#paTable tbody tr').first().waitFor(); assert.equal(await p.locator('#paTable tbody tr').count(), T.length + 24);
      // the hour chart is one Tab stop, with arrow keys, a mark and a line that says the price
      const bars = p.locator('#curves .pro-hour-bar'); assert.equal(await bars.count(), T.length + 24); assert.equal(await p.locator('#curves [tabindex="0"]').count(), 1);
      const at = () => p.evaluate(() => [...document.querySelectorAll('#curves .pro-hour-bar')].indexOf(document.activeElement));
      await p.locator('#curves [tabindex="0"]').focus(); assert.equal(await at(), i, 'starts at this hour');
      await p.keyboard.press('ArrowRight'); assert.equal(await at(), i + 1); assert.match(await text('#curveReadout'), /NOK\/kWh/); await p.keyboard.press('End'); assert.equal(await at(), T.length + 23); await p.keyboard.press('Home'); assert.equal(await at(), 0);
      assert.ok(parseFloat(await p.evaluate(() => getComputedStyle(document.activeElement).strokeWidth)) >= 2, 'focus is seen'); await p.keyboard.press('Tab'); assert.equal(await at(), -1, 'one Tab leaves the chart');
      // readable, and inside the screen, in both themes
      for (const theme of ['dark', 'light']) {
        await p.evaluate(t => { document.body.dataset.theme = t; }, theme);
        const r = await p.evaluate(() => { const small = [], w = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
          while (w.nextNode()) { const n = w.currentNode, e = n.parentElement; if (!n.data.trim() || /^(script|style|title|option|optgroup)$/i.test(e.tagName) || !e.getClientRects().length || !e.checkVisibility()) continue;
            let f = parseFloat(getComputedStyle(e).fontSize); const s = e.closest('svg'); if (s && s.viewBox.baseVal.width) f *= s.getBoundingClientRect().width / s.viewBox.baseVal.width; if (f < 11) small.push(f.toFixed(1) + ' ' + n.data.trim().slice(0, 30)); }
          return {small, wide: document.documentElement.scrollWidth - innerWidth}; });
        assert.deepEqual(r.small, [], width + ' ' + theme + ': texts under 11 px'); assert.ok(r.wide <= 0, width + ' ' + theme + ': sideways scroll ' + r.wide);
        if (shots) { await p.evaluate(() => { document.querySelectorAll('.pa-fold').forEach(f => { f.open = false; }); scrollTo(0, 0); }); await p.screenshot({path: `${shots}/prices-${width}-${theme}.png`, fullPage: true}); await p.evaluate(() => { document.querySelectorAll('.pa-fold').forEach(f => { f.open = true; }); }); }
      }
      // another zone: negative prices as they are, its own chart, and remembered
      await p.locator('#paZone').selectOption('FR'); assert.match(await text('#paTitle'), /France/); const v = i - 3;
      assert.ok((await text('.pa-kwh')).includes((v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(2)), 'France now'); assert.doesNotMatch(await text('#paAnswer'), /NOK/); assert.match(await text('#paAnswer'), /Tomorrow\u2019s prices/);
      assert.equal(await bars.count(), T.length); assert.match(await text('#curves'), /euro cents\/kWh/);
      await p.reload({waitUntil: 'domcontentloaded'}); await p.locator('#priceNow .pa-big').waitFor(); assert.equal(await p.locator('#paZone').inputValue(), 'FR'); assert.equal(await text('#paGuess'), '');
      // a zone without prices is said, not shown as zero
      await p.locator('#paZone').selectOption('PL'); assert.match(await text('#paAnswer'), /no price for this hour/i); assert.equal(await p.locator('.pa-big').count(), 0); assert.match(await text('#curves'), /No hourly prices/);
      await p.locator('#paZone').selectOption('GB'); assert.match(await text('#paAnswer'), /no day-ahead price for Great Britain/);
      assert.deepEqual(errors, []); await ctx.close();
    }
    { // Ukraine and Moldova in their own money: credit beside the figure, no euro figure, and the file says the same
      const own = (name, unit, source, licence) => ({name, unit, currency: unit.slice(0, 3), timezone: 'Europe/Kyiv', source, sourceUrl: 'https://example.com/', licence, days: [{date: 'x', startUtc: new Date(start).toISOString(), prices: T.map((_, i) => 5000 + i), retrievedAt: new Date(NOW).toISOString()}]});
      const {p, ctx, errors, text} = await open(360, doc({localPrices: {UA: own('Ukraine', 'UAH/MWh', 'Operator A', 'We found no licence.'), MD: own('Moldova', 'MDL/MWh', 'Operator B', 'We found no licence.')}}));
      await p.locator('#localPrices button').waitFor();
      const say = await text('#localPrices'); assert.match(say, /Ukraine: 5,0\d\d UAH\/MWh now.*Source: Operator A\. We found no licence\..*Moldova: 5,0\d\d MDL\/MWh now.*Source: Operator B/s); assert.doesNotMatch(say, /EUR|€/);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.ok(!/Ukraine|Moldova/.test(await p.locator('#zones').textContent()));
      const [file] = await Promise.all([p.waitForEvent('download'), p.locator('#localPrices button').click()]), csv = require('node:fs').readFileSync(await file.path(), 'utf8');
      assert.match(csv, /"Ukraine",.*"UAH\/MWh","Operator A".*"We found no licence\."/); assert.deepEqual(errors, []); await ctx.close();
    }
    { // old file: its age is said; the old address of the hour chart still leads to it
      const {p, ctx, errors, text} = await open(1200, doc({generated: new Date(NOW - 5 * HOUR).toISOString()}), {hash: '#day', tz: 'Europe/Stockholm'});
      await p.locator('#priceNow .pa-big').waitFor(); assert.equal(await p.locator('#paZone').inputValue(), 'SE3'); assert.match(await text('#paAnswer'), /data file is from 5 h ago/); assert.match(await text('.pa-level'), /^About the same all day/);
      await p.evaluate(() => { location.hash = 'overview'; }); await p.waitForTimeout(200); await p.evaluate(() => { location.hash = 'day'; });
      await p.waitForFunction(() => { const t = document.querySelector('#day').getBoundingClientRect().top; return t > -40 && t < 400; }); assert.equal(await p.locator('#enNav a[aria-current]').getAttribute('href'), '#prices');
      assert.deepEqual(errors, []); await ctx.close();
    }
    { // the file does not arrive: that is said, and the button brings it
      let up = false; const {p, ctx, errors, text} = await open(390, () => (up ? doc() : null)); await p.locator('[data-pa-again]').waitFor({timeout: 30000});
      assert.match(await text('#paAnswer'), /could not be loaded/); up = true; await p.locator('[data-pa-again]').click(); await p.locator('#priceNow .pa-big').waitFor();
      assert.deepEqual(errors, []); await ctx.close();
    }
    console.log('prices answer page ok');
      // The price file is lost once: the page says so, asks again by itself within seconds, and the prices come. A file that is not there is not asked for over and over.
    for (const width of [1200, 390]) for (const gone of [false, true]) {
      const c = await browser.newContext({viewport: {width, height: 844}, timezoneId: 'Europe/Oslo'}), q = await c.newPage(); let n = 0;
      await q.route(u => u.pathname.endsWith('/data/energy.json') && u.searchParams.has('cb'), r => (gone ? (n++, r.fulfill({status: 404, body: ''})) : ++n === 1 ? r.abort() : r.continue()));
      await q.goto(base + 'index.html#prices'); await q.waitForFunction(() => document.querySelector('#staleBar').textContent.includes('unavailable'), null, {timeout: 20000});
      if (gone) { await q.waitForTimeout(6000); assert.equal(n, 1, 'a missing file is asked for once'); assert.ok(await q.locator('#staleBar button').isVisible(), 'the visitor can ask again'); }
      else { await q.locator('#priceNow .pa-big').waitFor({timeout: 20000}); assert.equal(n, 2); assert.equal((await q.locator('#staleBar').innerText()).includes('unavailable') && await q.locator('#staleBar').isVisible(), false, 'the warning goes away'); }
      await c.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
