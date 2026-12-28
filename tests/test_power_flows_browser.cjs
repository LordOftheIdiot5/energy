/* power-flows.html in a browser: the answer for each kind of country, the map and the content together, the hours, old addresses, lost files, phones.
 * The clock stands at the time the figures were collected, so the test does not depend on how old the file is. */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8848/', shots = process.env.SHOTS, read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const FL = require('../power-flows.js'), eg = read('data/europe-grid-v1.json'), time = Date.parse(eg.backup && eg.backup.checkedAt || eg.collectedAt), live = FL.borders(eg, time), ok = t => console.log('ok - ' + t); let n = 0;
(async () => {
  const browser = await chromium.launch(), errors = [];
  const open = async (q, o = {}, before) => { const c = await browser.newContext({ viewport: { width: o.width || 1280, height: o.height || 800 }, reducedMotion: 'reduce', colorScheme: o.dark ? 'dark' : 'light', timezoneId: o.zone || 'Europe/Oslo', acceptDownloads: true }), p = await c.newPage(); p.on('pageerror', e => errors.push(q + ': ' + e)); await p.clock.setFixedTime(new Date(time)); if (before) await before(p); await p.goto(new URL('power-flows.html' + q, base).href);
    await p.waitForFunction(() => !/Loading/.test(document.querySelector('#pfSay').textContent + document.querySelector('#pfHoursSay').textContent + document.querySelector('.nl-m-lead').textContent), null, { timeout: 30000 }); return p; };
  const text = (p, q) => p.locator(q).innerText(), done = async p => p.context().close();
  try {
    for (const width of [1280, 360]) {   // the price this hour, by the Prices page's own rules; the line that shares them is added here until prices-answer.js has it
      const src = fs.readFileSync(require('node:path').join(__dirname, '../prices-answer.js'), 'utf8'), at = '{ module.exports = api; return; }', js = src.includes('g.NordlPriceRules') ? src : src.replace(at, at + ' g.NordlPriceRules = api;');
      const p = await open('?country=NO', { width }, q => q.route('**/prices-answer.js*', r => r.fulfill({ contentType: 'text/javascript', body: js }))), t = await text(p, '#pfPrice');
      assert.match(t, /Power price this hour, [0-9:–]+/); assert.match(t, /Norway \(chosen\)\s+−?[0-9.]+/); assert.match(t, /Sweden\s+−?[0-9.]+/); assert.match(t, /do not prove/); assert.doesNotMatch(t, /NaN|undefined|null/);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.env.SHOTS) await p.locator('#pfWhy').screenshot({ path: `${process.env.SHOTS}/price-${width}.png` }); await done(p);
      if (width === 360) { const q = await open('?country=NO'); if (js !== src) assert.match(await text(q, '#pfWhy'), /See the prices/); await done(q); n++; ok('prices here and at the neighbours, or a link to them'); } }
    for (const [width, height, dark] of [[1280, 800, false], [1280, 800, true], [390, 844, false], [360, 740, true]]) {
      const p = await open('?country=NO', { width, height, dark }); await p.evaluate(() => document.querySelectorAll('main details').forEach(d => { d.open = true; })); await p.waitForFunction(() => document.querySelector('#pfFinland svg') && document.querySelector('#pfOld svg') && document.querySelector('#pfNordic li'));
      const seen = await p.evaluate(() => { const bad = [], shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; document.querySelectorAll('main *, .np-path *').forEach(e => { if (!shown(e)) return; if ([...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14) bad.push('small text: ' + e.textContent.slice(0, 40)); });
        document.querySelectorAll('main button, main select, main input, main summary').forEach(e => { if (shown(e) && e.getBoundingClientRect().height < 43.5) bad.push('small target: ' + e.outerHTML.slice(0, 80)); }); if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll: ' + document.documentElement.scrollWidth); return bad; });
      assert.deepEqual(seen, []); if (shots) await p.screenshot({ path: `${shots}/flows-${width}${dark ? '-dark' : ''}.png`, fullPage: true }); await done(p); n++; ok(`${width} px${dark ? ', dark' : ''}: fits and can be read`);
    }
    {
      const p = await open('?country=NO'); assert.match(await text(p, '#pfTitle'), /^Norway/); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'NO', 'the address chooses on the map too');
      await p.locator('.nl-m-card select').selectOption('SE'); assert.match(await text(p, '#pfTitle'), /^Sweden/, 'the map changes the content'); assert.match(p.url(), /country=SE/);
      await p.locator('#pfCountry').selectOption('PT'); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'PT', 'and the other way round'); assert.match(await text(p, '#pfHoursTitle'), /^Portugal/);
      if (live.length) {
        const f = live[0], name = await p.evaluate(k => NordlGrid.C[k][0], f.from); assert.ok((await text(p, '.nl-m-h1')).toLowerCase().includes(name.toLowerCase())); assert.ok((await text(p, '#pfTop li:first-child')).startsWith(name));
        const chart = p.locator('#pfChart svg'); await chart.focus(); await p.keyboard.press('Home'); const first = await text(p, '#pfChart .np-read'); await p.keyboard.press('ArrowRight'); assert.notEqual(await text(p, '#pfChart .np-read'), first, 'the chart can be read with the keyboard');
        assert.equal(await p.locator('#pfBorders button[aria-pressed=true]').count(), 1); const slide = p.locator('.nl-m-play input'); assert.ok(+(await slide.getAttribute('max')) > 5); await slide.focus(); await p.keyboard.press('Home'); assert.match(await text(p, '.nl-m-play output'), /UTC/);
      }
      n++; ok('the map and the content follow each other; the hours can be read');
      await p.locator('#gridMix summary').click(); await p.locator('#pfFind').fill('zzz'); assert.match(await text(p, '#pfAll'), live.length ? /No border with that name/ : /No border/); await p.locator('#pfFind').fill('');
      const [file] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=all]').click()]); assert.equal(file.suggestedFilename(), 'nordl-power-flows.csv'); assert.equal(fs.readFileSync(await file.path(), 'utf8').trim().split('\r\n').length, live.length + 1); await done(p); n++; ok('every border, search and download');
    }
    {   // production missing, borders known: the flows are shown and the gap is said. Made from the real file by taking the production away
      const gone = JSON.parse(JSON.stringify(eg)), all = require('../generation-now.js').flows(eg), k = Object.keys(all).find(c => ['CH', 'NL', 'BG', 'GR', 'RS'].includes(c) && time - Date.parse(all[c].latest.timeUtc) < FL.LIMIT);
      if (k) { [gone.countries, gone.backup && gone.backup.countries].forEach(c => { if (c) delete c[k]; }); const p = await open('?country=' + k, {}, q => q.route('**/europe-grid-v1.json*', r => r.fulfill({ json: gone })));
        assert.match(await text(p, '#pfSay'), /production figure is missing/i); assert.match(await text(p, '#pfFigs'), /Production is missing/); assert.ok(await p.locator('#pfLists li').count() > 1, 'its borders are shown'); assert.ok(await p.locator('#pfChart svg').count()); assert.doesNotMatch(await text(p, '#pfFigs'), /\b0 MW/); assert.doesNotMatch(await text(p, '#pfSay'), /none/);
        const big = (await text(p, '#pfLists .np-rank li:first-child b')).replace(/^(in|out) /, ''); const card = await text(p, '.nl-m-card'); assert.ok([big, big.replace('.0', '')].some(x => card.split(x).slice(0, -1).some(l => !/[0-9.,]$/.test(l))), 'the card on the map has the same figure as the list below'); /* the card writes 1 GW, the list 1.0 GW */ if (shots) await p.screenshot({ path: shots + '/flows-missing.png', fullPage: true }); await done(p); }
      n++; ok('production missing' + (k ? ': ' + k : ', not tried: no such country in the file'));
    }
    {
      const p = await open('#gridFinland'); await p.waitForSelector('#pfFinland svg'); assert.ok(await p.locator('#gridFinland').evaluate(e => e.open)); await p.locator('#pfFinlandPick button').nth(1).click(); assert.equal(await p.locator('#pfFinlandPick button[aria-pressed=true]').count(), 1);
      await p.evaluate(() => { location.hash = '#gridHistory'; }); await p.waitForSelector('#pfOld svg'); assert.equal(await p.locator('#pfOldPick option').count(), read('data/entsoe-open.json').series.filter(s => s.status === 'ok' && s.points.length).length, 'every row of the old block'); await p.locator('#pfOldPick').selectOption({ index: 1 }); await done(p); n++; ok('old names of parts open them; Finland and the ENTSO-E rows');
    }
    {
      const p = await open('?country=XX', { zone: 'America/New_York' }, q => q.route(/data\/(europe-grid|energy|gb-fuel)/, r => r.fulfill({ status: 404, body: '' }))); assert.match(await text(p, '#pfGuess'), /only an example/); assert.match(await text(p, '.nl-m-lost'), /could not be loaded/); assert.doesNotMatch(await text(p, 'main'), /NaN|undefined|null/); await done(p); n++; ok('lost files are said');
    }
    { let no = true; const p = await open('?country=NO', {}, q => q.route('**/data/europe-grid-v1.json*', r => (no ? r.fulfill({ status: 404, body: '' }) : r.continue()))); await p.locator('.nl-m-lost [data-load-again]').waitFor(); no = false; await p.locator('.nl-m-lost [data-load-again]').click(); await p.locator('#pfTop li').first().waitFor({ timeout: 30000 }); await done(p); n++; ok('Try again brings a refused file'); }
    for (const [what, fail] of [['late', r => new Promise(q => setTimeout(q, 2500)).then(() => r.continue())], ['lost the first time', (r, i) => (i ? r.continue() : r.abort())]]) for (const file of ['living-map.js', 'map-frame.js']) {   // the page waits for the map; until then a dark map area with a heading stands there
      let i = 0, early = ''; const p = await open('?country=NO', {}, async q => { await q.route('**/' + file + '*', r => fail(r, i++)); q.on('domcontentloaded', async () => { early = await q.evaluate(() => { const b = document.querySelector('#top .nl-m-stage').getBoundingClientRect(); return b.height > 400 ? document.querySelector('#top h1').textContent + ' ' + document.querySelector('#top .nl-m-lead').textContent : 'low'; }).catch(() => ''); }); });
      await p.waitForFunction(() => document.querySelectorAll('#top .nl-m-canvas').length === 1 && !/Loading/.test(document.querySelector('.nl-m-h1').textContent)); assert.match(early, /Loading the map/, file); assert.equal(await p.locator('#npLost').count(), 0); await done(p); n++; ok(`${file} ${what}`); }
    { const p = await (await browser.newContext()).newPage(); await p.clock.install(); await p.route('**/map-frame.js*', r => r.abort()); await p.goto(base + 'power-flows.html'); for (let i = 0; i < 40 && !(await p.locator('#npLost').count()); i++) { await p.clock.runFor(1000); await new Promise(r => setTimeout(r, 50)); } assert.match(await p.locator('#npLost').innerText(), /could not be loaded/); await p.context().close(); n++; ok('a script that never comes is said'); }
    assert.deepEqual(errors, []); console.log(`PASS ${n} checks of the flow page`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
