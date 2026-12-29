// No number on the map without its unit and what it is; price areas with their own price; numbers on the flows; what is known of countries with
// figures missing; and room for everything on screens from a phone to 2560 px.
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const data = f => JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../data', f + '.json'), 'utf8'));
// flows older than 7 hours are not drawn (front-page.js, links), whether from Energy-Charts or from the ENTSO-E backup: a branch some hours after its last data has none
const newest = Math.max(...(eg => [...Object.values(eg.flows), ...Object.values((eg.backup && eg.backup.flows) || {})])(data('europe-grid-v1')).map(f => (f.latest ? Date.parse(f.latest.timeUtc) : 0))), young = () => Date.now() - newest <= 7 * 36e5;
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/';
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); let n = 0; const ok = t => { n++; console.log('ok', t); };
  // every text the map draws is kept, so that the test can read the map
  const spy = () => { window.TEXTS = new Set(); const old = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { window.TEXTS.add(t); return old.call(this, t, ...a); }; };
  try {
    for (const [w, h] of [[1440, 900], [1920, 1000], [2560, 1300], [390, 844]]) {
      const p = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(e.message + (e.stack || '').split('\n').slice(1, 3).join(' '))); await p.addInitScript(spy);
      await p.goto(base + 'index.html', { waitUntil: 'domcontentloaded' }); await p.locator('.nl-m-views [data-map=prices]').waitFor({ timeout: 60000 }); await p.locator('.nl-m-figs .nl-m-num').first().waitFor({ timeout: 60000 });
      const text = q => p.locator(q).innerText(), views = await p.locator('.nl-m-views [data-map]').evaluateAll(a => a.map(b => b.dataset.map)); assert.equal(views.length, 12);
      for (const v of views) {
        await p.locator(`.nl-m-views [data-map=${v}]`).click(); await p.waitForTimeout(300); const at = `${v} ${w}`, colours = await p.locator('.nl-m-ramp').count(), flows = await p.evaluate(() => document.querySelector('.nl-m-ly input[value=flows]').checked);
        if (colours) { assert.ok((await text('.nl-m-means')).length > 20, at + ': the figure is explained'); assert.match(await text('.nl-m-nums'), /In the countries: |Colours: |On the lines: /, at); }
        if (v === 'flows' && !young()) assert.equal(await p.evaluate(() => [...document.querySelectorAll('*')].find(e => e.nordlFrame).nordlFrame.map.report().lines), 0, at + ': old flows are not drawn');
        if (flows && v !== 'world' && await p.locator('.nl-m-nums').count()) assert.match(await text('.nl-m-nums'), v === 'flows' && young() ? /in GW or MW/ : /largest flows only|In the countries/, at);
        const odd = await p.evaluate(() => [...TEXTS].filter(t => t.length > 18 || !/[0-9]/.test(t))); assert.deepEqual(odd, [], at + ': every text on the map is a figure');
        const box = await p.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(), s = r('.nl-m-stage'), t = r('.nl-m-h1'), k = r('.nl-m-key'), b = r('.nl-m-views:not([data-row=places])'); return { top: t.top - s.top, key: b.top - k.bottom, mid: (b.left + b.right) / 2 / innerWidth, over: document.documentElement.scrollWidth - innerWidth }; });
        assert.ok(box.over <= 0, at + ': no sideways scroll'); assert.ok(box.top >= 0, at + ': the headline is inside the map area ' + JSON.stringify(box));
        if (w > 1300) { assert.ok(box.key >= -1, at + ': the text ends above the buttons ' + JSON.stringify(box)); assert.ok(Math.abs(box.mid - .55) < .01, at + ': the buttons are under the map ' + JSON.stringify(box)); }
      }
      ok(`each of the 12 views says what its numbers are ${w}`);
      await p.locator('.nl-m-views [data-map=prices]').click(); assert.match(await text('.nl-m-means'), /Market price this hour, euro per MWh\. €100 per MWh is 10 cents per kWh\. Without tax and grid fees\./);
      const list = p.locator('.nl-m-card select'), card = () => text('.nl-m-card');
      if (await p.evaluate(() => /per MWh, /.test(document.querySelector('.nl-m-figs').innerText))) {   // there are prices for this hour
        assert.match(await text('.nl-m-ramp'), /per MWh/); await p.evaluate(() => TEXTS.clear()); await list.selectOption('NO'); await p.waitForTimeout(500);
        const zones = await p.locator('.nl-m-card dl').first().locator('dd').allInnerTexts();
        await p.waitForFunction(z => { const t = [...TEXTS]; return z.filter(x => t.includes(x)).length >= 2 || t.some(x => x.startsWith('average €')); }, zones, {timeout: 15000}).catch(() => {});   // a slow machine may not have drawn the map again yet
        const seen = await p.evaluate(() => [...TEXTS]);
        if (/Price in each zone/.test(await card())) { assert.equal(zones.length, 5, 'the five areas of Norway'); assert.match(await card(), /per MWh is .+ cents per kWh/); assert.ok(zones.filter(z => seen.includes(z)).length >= 2 || seen.some(t => t.startsWith('average €')), 'areas or average: ' + seen.join(' | ')); }
      }
      ok(`price areas ${w}`);
      await p.locator('.nl-m-views [data-map=flows]').click();
      for (const k of ['GB', 'UA', 'TR']) { await list.selectOption(k); assert.match(await card(), /Missing now: .*Our sources have no figures? for that/, k); }
      await p.evaluate(() => TEXTS.clear()); await list.selectOption('GB'); await p.waitForTimeout(500); const rows = await p.locator('.nl-m-card dl dd').allInnerTexts();
      if (rows.length) await p.waitForFunction(r => r.some(x => TEXTS.has(x.replace(String.fromCharCode(160), ' '))), rows, { timeout: 15000 }).catch(() => {}); const all = await p.evaluate(() => [...TEXTS]);
      if (rows.length) assert.ok(rows.some(r => all.includes(r.replace(String.fromCharCode(160), ' '))), `the numbers of Great Britain stand on the map: ${rows} / ${all}`);
      ok(`Great Britain, Ukraine and Turkey ${w}`); assert.deepEqual(errors, []); await p.close();
    }
    // Great Britain's index of short-term trades: pounds first, then euros with the rate's date, and never in the lists or averages
    const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10), index = { zone: 'GB', name: 'Great Britain', marketType: 'market_index', note: 'Index of short-term trades, not a day-ahead price', unit: 'GBP/MWh', source: 'Elexon', sourceUrl: 'https://bmrs.elexon.co.uk/',
      halfHours: [60, 40].map((gbpMwh, i) => ({ startUtc: new Date(Date.now() - (60 - 30 * i) * 6e4).toISOString(), gbpMwh })), ecb: { gbpPerEur: .8, date: day } };
    for (const [page, view] of [['index.html', 'prices'], ['power-prices.html', 'now'], ['energy-map.html?region=europe', 'prices']]) {
      const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(e.message + (e.stack || '').split('\n').slice(1, 3).join(' '))); await p.addInitScript(spy); let on = false;
      await p.route('**/data/energy.json*', async r => { const d = data('energy'); d.marketIndex = on ? index : null; await r.fulfill({ json: d }); }); const seen = [];
      for (on of [false, true]) {
        await p.goto('about:blank'); await p.goto(base + page, { waitUntil: 'domcontentloaded' }); await p.locator(`.nl-m-views [data-map=${view}]`).waitFor({ timeout: 60000 }); await p.locator(`.nl-m-views [data-map=${view}]`).click(); await p.waitForFunction(() => /MWh/.test(document.querySelector('.nl-m-say').innerText), null, { timeout: 60000 }); await p.waitForTimeout(1500);
        seen.push(await p.locator('.nl-m-lead').innerText() + await p.locator('.nl-m-figs').innerText()); await p.evaluate(() => TEXTS.clear()); await p.locator('.nl-m-card select').selectOption('GB'); await p.waitForTimeout(600); if (on) await p.waitForFunction(() => TEXTS.has('£40 (€50) index'), null, { timeout: 15000 }).catch(() => {});
        const card = await p.locator('.nl-m-card').innerText(), drawn = await p.evaluate(() => [...TEXTS]);
        if (on) { assert.ok(card.indexOf('£40') >= 0 && card.indexOf('£40') < card.indexOf('€50'), page + ': pounds first'); assert.match(card, /converted with the ECB rate of/); assert.match(card, /Index of short-term trades, not a day-ahead price/); assert.ok(drawn.includes('£40 (€50) index'), page + ': ' + drawn.join(' | ')); }
        else assert.doesNotMatch(card, /£/, page);
      }
      const LEFT = ' Great Britain is not compared here: its figure is an index of short-term trades.', bare = seen.map(x => x.replace(LEFT, '')), told = seen.filter(x => x.includes(LEFT)).length; assert.equal(told, page.startsWith('index.html') ? 1 : 0, page + ': the front page says that the index is not compared, only when it is shown'); assert.equal(bare[0], bare[1], page + ': the lists and averages are the same with and without the index'); assert.deepEqual(errors, [], page); await p.close();
    } ok('Great Britain’s index');
    // borders of countries we have no other figures for are drawn, and their cards say what is known and what is missing
    { const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(e.message + (e.stack || '').split('\n').slice(1, 3).join(' '))); const at = new Date(Date.now() - 90 * 6e4).toISOString(), far = [['HU', 'UA'], ['BG', 'TR'], ['RO', 'MD'], ['ME', 'XK'], ['IT', 'MT']];
      await p.route('**/data/europe-grid-v1.json*', async r => { const d = data('europe-grid-v1'); for (const [k, o] of far) { const f = (d.backup && d.backup.flows && d.backup.flows[k]) || d.flows[k]; let n = f.neighbours.find(q => q.code === o); if (!n) f.neighbours.push(n = { id: 'far_' + o, code: o, source: 'ENTSO-E' }); f.latest = { ...f.latest, timeUtc: at, byNeighbourMw: { ...f.latest.byNeighbourMw, [n.id]: 321 } }; } await r.fulfill({ json: d }); });
      await p.route('**/data/energy.json*', async r => { const d = data('energy'); d.europe = d.europe.filter(z => !far.some(q => q[1] === z.country)); await r.fulfill({ json: d }); });   // a day without their prices: Kosovo has one on most days
      await p.goto(base + 'index.html', { waitUntil: 'domcontentloaded' }); await p.locator('.nl-m-views [data-map=flows]').waitFor({ timeout: 60000 }); await p.locator('.nl-m-views [data-map=flows]').click(); await p.waitForTimeout(1500);
      for (const [k, o] of far) { await p.locator('.nl-m-card select').selectOption(o); const card = await p.locator('.nl-m-card').innerText(); assert.match(card, /We know the power across its border/, o + ': ' + card.slice(-500)); assert.match(card, /321/, `${o}: the border with ${k}`); assert.match(card, /Missing now: the market price/, o); }
      assert.deepEqual(errors, []); await p.close(); ok('Ukraine, Turkey, Moldova, Kosovo and Malta'); }
    const romania = [];
    // at the start the whole of Europe stands between the top menu and the buttons, beside the text, also on low and very wide screens
    for (const [page, view] of [['index.html', 'prices'], ['index.html', 'flows'], ['power-prices.html', 'now'], ['energy-map.html?region=europe', 'prices']]) for (const [w, h] of page === 'index.html' ? [[1440, 900], [1920, 950], [2000, 900], [2560, 1300], [1300, 800]] : [[1440, 900], [2000, 900]]) {
      const p = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce' }); await p.addInitScript(spy); await p.goto(base + page, { waitUntil: 'domcontentloaded' }); const b = p.locator(`.nl-m-views [data-map=${view}]`); await b.waitFor({ timeout: 60000 }); await b.click(); await p.waitForFunction(() => /MW/.test(document.querySelector('.nl-m-say').innerText), null, { timeout: 60000 }); await p.waitForFunction(() => document.querySelector('.nl-m-stage').closest('.nl-map').nordlFrame.map.report().shapes > 20, null, { timeout: 60000 }); await p.waitForTimeout(800);
      const at = await p.evaluate(() => { const M = document.querySelector('.nl-m-stage').closest('.nl-map').nordlFrame.map, c = document.querySelector('.nl-m-canvas').getBoundingClientRect(), rows = [...document.querySelectorAll('.nl-m-views')].map(e => e.getBoundingClientRect()).filter(r => r.height); return { foot: Math.min(c.height, ...rows.map(r => r.top - c.top)), left: document.querySelector('.nl-m-say').getBoundingClientRect().right, wide: c.width, spots: Object.fromEntries([['Spain', 'ES'], ['Portugal', 'PT'], ['Greece', 'GR'], ['Sicily', [14.2, 37.5]], ['North Norway', [17.2, 68]], ['Finland', 'FI']].map(([n, q]) => [n, M.spot(q)])) }; });
      for (const [name, [x, y]] of Object.entries(at.spots)) assert.ok(x > at.left && x < at.wide - 20 && y > 12 && y + 26 < at.foot, `${page} ${view} ${w}x${h}: ${name} at ${Math.round(x)},${Math.round(y)}, text to ${Math.round(at.left)}, buttons from ${Math.round(at.foot)}`); 
      if (view !== 'flows') { const no = await (async () => { await p.locator('.nl-m-card select').selectOption('RO'); return p.locator('.nl-m-card').innerText(); })(); const v = /(?:€|this hour: )([−0-9.,]+)/.exec(no); if (v) romania.push(Math.round(+v[1].replace('−', '-').replace(',', ''))); }
      await p.close();
    } assert.ok(Math.max(...romania) - Math.min(...romania) <= 1 || new Date().getUTCMinutes() < 8, 'the price this hour is the same on every page: ' + romania); ok('all of Europe is in the picture at the start');
    for (const w of [1300, 1440, 1700, 2560]) {   // the globe stands beside the text, never under it
      const p = await browser.newPage({ viewport: { width: w, height: w > 2000 ? 1300 : 900 }, reducedMotion: 'reduce' }); await p.goto(base + 'energy-map.html?region=world', { waitUntil: 'domcontentloaded' }); await p.locator('.nl-m-figs .nl-m-num').first().waitFor({ timeout: 60000 }); await p.waitForTimeout(800);
      const [left, right] = await p.evaluate(() => { const c = NordlEnergyMap.frame.map.report().globe; return [c[0] - c[2], document.querySelector('.nl-m-say').getBoundingClientRect().right]; }); assert.ok(left > right, `${w}: globe from ${left}, text to ${right}`); await p.close();
    } ok('the globe does not lie under the text');
    console.log(`PASS ${n} checks of what the map says`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
