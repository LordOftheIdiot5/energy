// The Generation & flows page (#grid) in a browser: the answer first, the proof folded, old and new addresses, files that fail.
const { chromium } = require('playwright'), assert = require('node:assert/strict');
const base = process.env.ENERGY_TEST_URL || "http://127.0.0.1:8766/";
const NOW = Date.parse('2026-12-24T22:50:00Z'), iso = h => new Date(NOW - h * 3600e3).toISOString(), hour = h => new Date(Math.floor(NOW / 3600e3) * 3600e3 - h * 3600e3).toISOString().replace('.000', '');
const F = ['loadMw', 'netImportMw', 'renewableShareOfLoadPct', 'nuclearMw', 'hydroMw', 'windOnshoreMw', 'windOffshoreMw', 'solarMw', 'gasMw', 'coalMw', 'oilMw', 'biomassMw', 'otherMw'];
const land = (h, load, mix, tz) => ({ source: 'ENTSO-E', fetchedAt: iso(0), intervalMinutes: 60, timezone: tz, groupsReported: Object.keys(mix), latest: { timeUtc: hour(h), loadMw: load, netImportMw: null, renewableShareOfLoadPct: null, mixMw: mix, missingSeries: [] },
  hourly: Array.from({ length: 24 }, (_, i) => [hour(h + 23 - i), load - i * 10, null, null, ...F.slice(3).map(f => mix[f.slice(0, -2)] ?? null)]) });
const EUR = { NO1: 60, NO2: 70, NO3: 30, NO4: 20, NO5: 60, SE1: 25, SE2: 25, SE3: 50, SE4: 75 }, starts = Array.from({ length: 24 }, (_, i) => hour(23 - i));
const PRICES = d => d.zones.map(z => ({ ...z, today: { ...z.today, hourStartsUtc: starts, eur: starts.map(() => EUR[z.zone] / 1000), local: starts.map(() => 1), hours: starts.map((_, i) => i) } }));
const ENERGY = d => ({ ...d, generated: iso(0), zones: PRICES(d), grid: { checkedAt: iso(0), source: 'Statnett driftsdata', sourceUrl: 'https://driftsdata.statnett.no/', generation: 12556, renewableShare: 90, mix: { hydro: 11000, wind: 1500, consumption: 16170 }, since: { NO: iso(.3), SE: iso(.3) },
  byCountry: { NO: { hydro: 11000, wind: 1500, thermal: 56, consumption: 16170 }, SE: { hydro: 10455, wind: 1085, nuclear: 5963, other: 1362, consumption: 19142 } },
  flows: [{ from: 'SE3', to: 'NO1', mw: 1384 }, { from: 'SE2', to: 'NO3', mw: 336 }, { from: 'DE', to: 'NO2', mw: 1078 }, { from: 'EN', to: 'NO2', mw: 1014 }, { from: 'NO2', to: 'NO1', mw: 900 }, { from: 'SE4', to: 'DK2', mw: 2580 },
    ...['FI', 'DK1', 'NL'].map(c => ({ from: c, to: 'NO2', mw: 0 })), ...['FI', 'DE', 'PL', 'LT'].map(c => ({ from: c, to: 'SE4', mw: 0 }))] } });   // reported 0: the readings are whole
const GRID = d => ({ ...d, hourlyFields: F, countries: { GR: land(20, 6000, { gas: 3000, windOnshore: 1500 }, 'Europe/Athens') }, flows: { AT: { name: 'Austria', intervalMinutes: 15, timezone: 'Europe/Vienna', neighbours: [{ id: 'germany', code: 'DE' }], latest: { timeUtc: hour(27), netImportMw: 500, byNeighbourMw: { germany: 500 } }, hourly: [] } },
  backup: { provider: 'ENTSO-E', countries: { NO: land(2, 16000, { hydro: 11000, windOnshore: 1200, gas: 200 }, 'Europe/Oslo'), SE: land(2, 14128, { nuclear: 5957, hydro: 9500, windOnshore: 2400, other: 1300 }, 'Europe/Stockholm'), FR: land(2, 47400, { nuclear: 49000, windOnshore: 14000 }, 'Europe/Paris'), AT: land(2, 7976, { hydro: 4881, windOnshore: 2600 }, 'Europe/Vienna'), ES: land(2, 19700, { nuclear: 10000, gas: 9400 }, 'Europe/Madrid') } } });

const files = {}, file = name => (files[name] = files[name] || (async () => { for (let n = 0; ; n++) try { return await (await fetch(base + 'data/' + name)).json(); } catch (e) { if (n > 4) throw e; await new Promise(d => setTimeout(d, 1000)); } })());
async function run(width) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const open = async (hash, { zone = 'Europe/Oslo', broken = false, noPortal = false } = {}) => {
      const c = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: zone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 300)));
      await p.clock.install({ time: NOW }); const change = (name, how) => p.route(`**/data/${name}*`, async r => r.fulfill({ json: how(await file(name)) }));
      await change('energy.json', ENERGY); if (broken) await p.route('**/data/europe-grid-v1.json*', r => r.abort()); else await change('europe-grid-v1.json', GRID);
      if (noPortal) await p.route('**/portal.js*', r => r.abort());
      await p.goto(base + 'index.html?old=1' + hash, { waitUntil: 'domcontentloaded' }); return { c, p, errors };
    };
    const { p, errors } = await open('#grid'), text = s => p.locator(s).innerText(), pick = async k => { await p.locator('#gaCountry').selectOption(k); await p.waitForTimeout(100); };
    await p.locator('#gaAnswer .ga-say').first().waitFor({ timeout: 30000 }); await p.waitForFunction(() => document.querySelector('#gaWhy dl'), null, { timeout: 30000 }).catch(() => {});
    // measured: the guess from the time zone, the sum of the borders, the neighbours in words
    let t = await text('#gaAnswer'); assert.match(t, /Power now: Norway/); assert.match(t, /Now: 23:32 local time/); assert.match(t, /Makes 12\.6 GW, mostly from water \(88 %\)/); assert.match(t, /Takes in 3\.8 GW, most from Sweden \(1\.7 GW\)/);
    assert.match(t, /Great Britain\s+in 1\.0 GW/); assert.doesNotMatch(t, /Estimated\n|Not known/); assert.match(await text('#gaGuess'), /We guessed Norway from your time zone/);
    t = await text('#gaWhy'); assert.match(t, /Wind 1\.2 GW, close to its average/); assert.match(t, /Norway 20\.0 to 70\.0 EUR\/MWh\. Sweden 25\.0 to 75\.0/); assert.match(t, /do not prove/);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/grid-${width}.png`, fullPage: true });
    // what Sweden makes and uses is the figure the Overview shows (ENTSO-E, two hours old); the borders are newer, and say when they are from
    await pick('SE'); t = await text('#gaAnswer'); assert.match(t, /Sends out 4\.3 GW, most to Denmark[^\n]*Borders: 23:50/); assert.match(t, /Now: 21:00–22:00 local time/); assert.match(t, /14\.1 GW/); assert.doesNotMatch(t, /19\.1 GW|do not add up/);
    // estimated: a direction and a rough size, no neighbour; the old border figures are only in the proof, with their date
    await pick('FR'); t = await text('#gaAnswer'); assert.match(t, /Probably sends out power, about 15\.6 GW\. We do not know to whom/); assert.match(t, /Estimated/); assert.match(t, /Used minus made\. Give or take 2\.4 GW/);
    await pick('AT'); t = await text('#gaAnswer'); assert.match(t, /Used 495 MW more than it made\. The figures are too rough here/); assert.match(t, /Not known now\. The newest border figures are from 23 Dec/); assert.doesNotMatch(t, /Germany/);
    await p.locator('#gridMix > summary').click(); await p.locator('#gaProof table').nth(1).waitFor(); assert.match(await text('#gaProof'), /23 Dec.*Old figures, not the situation now[\s\S]*Germany\s+in\s+500/); await p.locator('#gridMix > summary').click();
    await pick('ES'); assert.match(await text('#gaAnswer'), /About in balance/);
    await pick('GR'); t = await text('#gaAnswer'); assert.match(t, /We have no figures from the last 7 hours\. The newest we have is from 24 Dec/); assert.doesNotMatch(t, /Power now/);
    await pick('GB'); assert.doesNotMatch(await text('#gaAnswer'), /Takes in [\d.]|Sends out [\d.]/);
    // the choice is remembered
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => /Britain/.test(document.querySelector('#gaTitle').textContent), null, { timeout: 30000 }); assert.equal(await p.locator('#gaGuess').innerText(), '');
    // sizes, height, no raw computer times, nothing wider than the screen: with the proof folded, and with every fold open
    await pick('NO'); const look = () => p.evaluate(() => { const at = document.querySelector('#grid'), all = [...at.querySelectorAll('*')].filter(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()));
      const size = e => { const s = e.ownerSVGElement, k = s && s.viewBox.baseVal.width ? s.getBoundingClientRect().width / s.viewBox.baseVal.width : 1; return parseFloat(getComputedStyle(e).fontSize) * k; };
      return { small: all.filter(e => size(e) < 11).map(e => `${e.tagName}.${e.getAttribute('class') || ''} ${size(e).toFixed(1)} ${e.textContent.trim().slice(0, 30)}`), raw: (at.innerText.match(/\d{4}-\d\d-\d\dT[\d:.Z+]+/g) || []), wide: document.documentElement.scrollWidth - innerWidth, screens: document.documentElement.scrollHeight / innerHeight }; });
    let l = await look(); assert.deepEqual([l.small, l.raw], [[], []]); assert.ok(l.wide <= 1, 'wider than the screen by ' + l.wide); console.log(`${width}: ${l.screens.toFixed(1)} screens with the proof folded`); assert.ok(l.screens < (phone ? 5.5 : 3.5), 'too long: ' + l.screens);
    for (const id of ['gridMix', 'gridDay', 'gridNordic', 'gridFinland', 'gridHistory', 'gridSources']) await p.locator(`#${id} > summary`).click();
    await p.locator('#fingridObservations select').first().waitFor({ timeout: 30000 }); await p.locator('#sharedEntsoe select').waitFor({ timeout: 30000 }); await p.locator('#flows .flow').first().waitFor(); assert.match(await text('#mix'), /about \d\d,\d00 MW used \(Sweden estimated\)/); assert.doesNotMatch(await text('#mix'), /consumed/); await p.waitForTimeout(500);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/grid-open-${width}.png`, fullPage: true });
    l = await look(); assert.deepEqual([l.small, l.raw], [[], []]); assert.ok(l.wide <= 1, 'wider than the screen with the folds open by ' + l.wide); assert.deepEqual(errors, []); await p.context().close();
    // an address of a part opens its fold and shows it
    const f = await open('#gridFinland'); await f.p.locator('#fingridObservations select').first().waitFor({ timeout: 30000 }); assert.equal(await f.p.locator('#gridFinland').evaluate(e => e.open), true); assert.match(await f.p.locator('#enDetailTitle').innerText(), /Generation and flows/i);
    await f.p.waitForFunction(() => { const r = document.querySelector('#gridFinland').getBoundingClientRect(); return r.top > -5 && r.top < innerHeight / 2; }, null, { timeout: 15000 }); assert.deepEqual(f.errors, []); await f.c.close();
    // Europe's file does not come: Norway still has its answer, France says so and offers a new try
    const b = await open('#grid', { broken: true }); await b.p.waitForFunction(() => /Takes in/.test(document.querySelector('#gaAnswer').textContent), null, { timeout: 30000 }); await b.p.locator('#gaCountry').selectOption('FR'); await b.p.clock.runFor(120000);
    await b.p.locator('[data-ga-again]').waitFor({ timeout: 30000 }); assert.match(await b.p.locator('#gaAnswer').innerText(), /could not be loaded/); await b.c.close();
    // portal.js never comes: the page itself still knows that this address belongs here
    const n = await open('#gridFinland', { noPortal: true }); await n.p.waitForFunction(() => /Takes in/.test(document.querySelector('#gaAnswer').textContent), null, { timeout: 30000 });
    assert.deepEqual(await n.p.evaluate(() => [document.querySelector('#enDetailTitle').textContent, [...document.querySelectorAll('main > section.panel')].filter(e => e.checkVisibility()).map(e => e.id)]), ['Generation & flows', ['grid']]); await n.c.close();
    { // the figures arrive before this page's scripts, as on a slow line: the use of the Nordic countries is still filled in
      const p = await browser.newPage({ viewport: { width, height: 844 } }); await p.route('**/portal.js*', async r => { await new Promise(x => setTimeout(x, 1500)); await r.continue(); });
      const now = await file('energy.json'); await p.route('**/data/energy.json*', r => r.fulfill({ json: now }));
      await p.goto(base + 'index.html?old=1#grid', { waitUntil: 'commit' }); await p.waitForFunction(() => document.getElementById('nordicUse'), null, { timeout: 45000 }); assert.equal(await p.locator('#nordicUse').textContent(), '', 'the figures came first');
      await p.waitForFunction(() => /MW used/.test(document.getElementById('nordicUse').textContent), null, { timeout: 8000 }).catch(() => assert.fail('the use is filled in when the scripts come')); await p.close(); }
    console.log('PASS generation and flows', width);
  } finally { await browser.close(); }
}
(async () => { for (const w of (process.env.WIDTH ? [+process.env.WIDTH] : [1200, 390])) await run(w); })().catch(e => { console.error(e.message, e.stack); process.exit(1); });
