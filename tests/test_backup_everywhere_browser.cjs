// Energy-Charts goes silent: every page that reads europe-grid-v1.json has to go on with the ENTSO-E backup in the same file, and say so.
// A script that starts to read the file and is not named here fails the test, so a new page cannot forget the backup.
// PRINT=1 shows what each page says. ONLY=weather tests one page.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', root = path.join(__dirname, '..'), only = process.env.ONLY, HOUR = 36e5;
// page: [scripts that read the file, what must be on the page]. The figure itself is looked for where "ENTSO-E" also stands in the page's fixed text
const says = make => (p, F) => p.waitForFunction(s => { document.querySelectorAll('main details').forEach(d => { d.open = true; }); return document.querySelector('main').innerText.replace(/\s+/g, ' ').includes(s); }, make(F));
const PAGES = {
  'demand-scenarios.html': [['demand-scenarios.js'], p => p.waitForFunction(() => document.querySelector('#dsCalc svg') && /ENTSO-E/.test(document.querySelector('#dsRealSrc').textContent))],
  'countries.html?country=FR': [['countries.js'], says(F => `${F.gw('FR', 1)} GW used`)], 'hydro.html': [['hydro.js'], says(() => 'The country used ')], 'power-flows.html': [['power-flows.js']], 'power-prices.html': [['power-prices.js']],
  'weather.html': [['weather.js'], says(F => `Germany 20 % ${F.gw('DE', .2)} GW`)], 'wind-solar.html': [['wind-solar.js'], says(F => `Germany ${F.gw('DE', .2)} GW`)], 'research-assistant.html': [['research-assistant.js']], 'index.html': [['front-page.js', 'map-places.js']],
  'map.html?layers=flows#map=4/50/8': [['world-map.js'], p => p.waitForFunction(() => { const y = window.__wm && window.__wm.getStyle(), s = y && y.sources.flows, f = s ? s.data.features.map(x => x.properties) : [], own = f.filter(x => x.src !== 'Statnett');
    return own.length >= 3 && own.every(x => x.src === 'ENTSO-E' && x.old <= 3) && /ENTSO-E/.test(document.querySelector('.maplibregl-ctrl-attrib').textContent); })]
};
// the old front page has its own backup tests (test_grid_backup_browser, test_newest_generation_browser, test_hours_joined_browser); data.html only lists the file
const ELSEWHERE = ['overview-v2.js', 'overview-insights.js', 'overview-world.js', 'power-map.js', 'grid-answer.js', 'hydro-answer.js', 'prices-answer.js', 'weather-answer.js', 'generation-now.js', 'data-page.js'];
const GONE = /We have no reported use now|We have no complete[^.]*figures from the last day/;
const iso = t => new Date(t).toISOString().slice(0, 19) + 'Z', top = Math.floor(Date.now() / HOUR) * HOUR - 2 * HOUR, hours = Array.from({ length: 36 }, (_, i) => top - (35 - i) * HOUR);

function silent(eg) {
  const F = eg.hourlyFields, old = iso(top - 60 * HOUR), use = { NO: 18000, SE: 17000, DE: 55000, FR: 60000, ES: 29000, PL: 20000, AT: 8000, IT: 33000 };
  const mix = mw => ({ nuclear: mw * .2, hydro: mw * .4, windOnshore: mw * .2, solar: mw * .1, gas: mw * .1 }), fields = F[0] === 'timeUtc' ? F.slice(1) : F;
  const row = (t, mw) => [iso(t), ...fields.map(f => (f === 'loadMw' ? mw : f.endsWith('Mw') && mix(mw)[f.slice(0, -2)] != null ? mix(mw)[f.slice(0, -2)] : null))];
  const wave = (mw, t) => Math.round(mw * (1 + .1 * Math.sin(new Date(t).getUTCHours() / 4)));
  const countries = Object.fromEntries(Object.entries(use).map(([k, mw]) => [k, { source: 'ENTSO-E', fetchedAt: iso(Date.now()), intervalMinutes: 60, groupsReported: Object.keys(mix(1)), since: old,
    latest: { timeUtc: iso(top), loadMw: wave(mw, top), netImportMw: null, renewableShareOfLoadPct: null, mixMw: mix(wave(mw, top)), missingSeries: [] }, hourly: hours.map(t => row(t, wave(mw, t))) }]));
  const link = (k, N) => [k, { source: 'ENTSO-E', fetchedAt: iso(Date.now()), intervalMinutes: 60, missing: [], since: old, neighbours: Object.keys(N).map(code => ({ id: code, code, source: 'ENTSO-E' })),
    latest: { timeUtc: iso(top), netImportMw: Object.values(N).reduce((a, b) => a + b, 0), byNeighbourMw: N }, hourly: hours.map(t => [iso(t), ...Object.values(N)]) }];
  const quiet = o => Object.fromEntries(Object.entries(o).map(([k, c]) => [k, { ...c, latest: c.latest && { ...c.latest, timeUtc: iso(top - 96 * HOUR) }, hourly: [] }]));
  return { ...eg, countries: quiet(eg.countries), flows: quiet(eg.flows), backup: { provider: 'ENTSO-E Transparency Platform', attribution: 'Source: ENTSO-E Transparency Platform', ...(eg.backup || {}), status: 'ok', checkedAt: iso(Date.now()), countries,
    flows: Object.fromEntries([link('FR', { DE: 900, ES: -1800, IT: -2200 }), link('DE', { FR: -900, PL: 1100, AT: -700 })]) } };
}

(async () => {
  const known = [...new Set([...Object.values(PAGES).flatMap(x => x[0]), ...ELSEWHERE])], readers = fs.readdirSync(root).filter(f => f.endsWith('.js') && fs.readFileSync(path.join(root, f), 'utf8').includes('europe-grid-v1'));
  assert.deepEqual(readers.filter(f => !known.includes(f)), [], 'a script reads europe-grid-v1.json and is not tested without Energy-Charts: add its page to PAGES');
  const doc = silent(await (await fetch(new URL('data/europe-grid-v1.json', base))).json()), F = { gw: (k, part) => (doc.backup.countries[k].latest.loadMw * part / 1000).toFixed(1) }, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), bad = [];
  const one = async ([page, [, check]]) => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(40000);
    try {
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({ json: doc })); await p.goto(base + page, { waitUntil: 'domcontentloaded' });
      if (check) await check(p, F); else await p.waitForFunction(() => /ENTSO-E/.test(document.querySelector('main').innerText));
      await p.waitForTimeout(500); const text = await p.locator('body').innerText(); assert.doesNotMatch(text, GONE); assert.deepEqual(errors, []); console.log('ok - ' + page);
      if (process.env.PRINT) console.log(text.split('\n').filter(l => /ENTSO-E/.test(l)).slice(0, 3).map(l => '     ' + l.slice(0, 200)).join('\n'));
    } catch (e) { bad.push(page + ': ' + String(e.message).slice(0, 200)); if (process.env.PRINT) console.log('NOT ' + page, (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 500)); }
    await p.close();
  };
  const all = Object.entries(PAGES).filter(([k]) => !only || k.includes(only)); for (let i = 0; i < all.length; i += 3) await Promise.all(all.slice(i, i + 3).map(one));
  await browser.close(); assert.deepEqual(bad, []); console.log('PASS every page goes on with the backup when Energy-Charts is silent');
})().catch(e => { console.error(e); process.exit(1); });
