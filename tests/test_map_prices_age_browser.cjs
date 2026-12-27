// Infrastructure map: every zone with a price for the hour is shown, from the day that holds the hour and with that day's source; a zone without one is grey
// and named. Region power map: figures over two hours old show their age and are not called live or "now".
// The figures are made here, relative to the real clock; the rest is the public build at ENERGY_TEST_URL.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const HOUR = 3600e3, H = Math.floor(Date.now() / HOUR) * HOUR, iso = (h, min = 0) => new Date(H + h * HOUR + min * 60e3).toISOString();
// a day of quarters: { hour from now: [four prices in cents] }
const day = (hours, priceSource) => ({ startsUtc: Object.keys(hours).flatMap(h => [0, 15, 30, 45].map(m => iso(+h, m))), cents: Object.values(hours).flat(), priceSource });
const even = v => [v, v, v, v];
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const close = async p => { await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.close(); };
  try {
    const energy = await (await fetch(new URL('data/energy.json', base))).json(), grid = await (await fetch(new URL('data/europe-grid-v1.json', base))).json();
    // ---- the price layer. The test runs within one hour: if the hour ends meanwhile, run it again
    const zone = (zone, name, d, more) => ({ zone, name, stale: false, ...d, ...more });
    const europe = energy.europe.filter(z => !['CZ', 'IT-Sicily', 'HR', 'GR', 'SE3', 'FI'].includes(z.zone)).map(z => zone(z.zone, z.name, day({ '-5': even(4), 0: even(5) }, 'ENTSO-E')))
      .concat([zone('CZ', 'Czechia', day({ 0: [10, 20, 30, 40] }, 'today source'), { previousDay: day({ '-5': even(7) }, 'yesterday source') }),
        zone('IT-Sicily', 'Sicily', day({ '-5': even(1), '-1': even(99) }, 'today source'), { nextDay: day({ 0: even(12) }, 'tomorrow source') }),      // just after midnight
        zone('HR', 'Croatia', day({ '-1': even(99), 0: even(null) }, 'today source')), zone('GR', 'Greece', day({ 0: even(0) }, 'today source')),
        zone('SE3', 'Central Sweden', day({ '-5': even(6), 0: even(9) }, 'first')), zone('FI', 'Finland', day({ 0: even(9) }, 'today source'), { stale: true }), zone('XX', 'Nowhere', day({ 0: even(9) }, 'today source'))]);
    const zones = [{ zone: 'SE3', country: 'SE', label: 'Stockholm', stale: false, today: { hourStartsUtc: [iso(-1)], eur: [.5] }, tomorrow: { hourStartsUtc: [iso(0)], eur: [.092] }, displaySource: 'second' }];
    // every country's flow hours end with the last full hour, so the slider offers the hour five back
    const flows = Object.fromEntries(Object.entries(grid.flows).map(([k, f]) => { const rows = f.hourly || [], last = Math.max(...rows.map(r => Date.parse(r[0]))); return [k, { ...f, hourly: rows.map(r => [new Date(Date.parse(r[0]) + H - HOUR - last).toISOString(), ...r.slice(1)]) }]; }));
    for (const width of [1200, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/energy.json*', r => r.fulfill({ json: { ...energy, europe, zones } })); await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({ json: { ...grid, flows } }));
      await p.goto(base + 'map.html?layers=price,flows#map=3.6/48/14', { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => window.__wm && window.__wm.getLayer('price-label') && window.__wm.getLayer('flows'), null, { timeout: 60000 });
      const prices = () => p.evaluate(async () => Object.fromEntries((await window.__wm.getSource('price').getData()).features.map(f => [f.properties.zone, { ...f.properties, at: f.geometry.coordinates }])));
      const note = () => p.evaluate(() => document.querySelector('.wm-row[data-on=price]').textContent), count = l => Object.values(l).filter(x => 'eur' in x).length;
      const live = await prices(), words = await note(), at = ` ${width}`;
      for (const z of europe) if (!['XX', 'HR', 'FI'].includes(z.zone)) assert.ok(live[z.zone] && 'eur' in live[z.zone], z.zone + ' has a price and is on the map' + at);
      assert.deepEqual([live.CZ.eur, live.CZ.src], [250, 'today source'], 'the mean of the four quarters');
      assert.deepEqual([live['IT-Sicily'].eur, live['IT-Sicily'].src], [120, 'tomorrow source'], 'the stored tomorrow is in force after midnight');
      assert.deepEqual([live.SE3.eur, live.SE3.src], [92, 'second'], 'one price, also after midnight'); assert.deepEqual([live.GR.eur, live.GR.label], [0, '€0'], 'a real zero stays a price');
      for (const k of ['HR', 'FI', 'GB']) { assert.ok(live[k] && !('eur' in live[k]) && live[k].label === '–', k + ' is grey, not zero' + at); assert.ok(words.includes({ HR: 'Croatia', FI: 'Finland', GB: 'Great Britain' }[k]), words); }
      assert.match(words, /No price for this hour/); assert.match(words, /no place on this map yet: XX/); assert.ok(!words.includes('Greece'));
      assert.equal(await p.locator('.wm-row[data-on=price] .wm-n').textContent(), String(count(live)), 'only prices are counted');
      const spots = Object.values(live).map(x => x.at); assert.equal(new Set(spots.map(String)).size, spots.length, 'every zone has its own place');
      // a plate is about 34 by 17 pixels: from zoom 3.7 no price covers another
      const covered = await p.evaluate(l => { const m = window.__wm, at = [m.getCenter(), m.getZoom()]; m.jumpTo({ center: [14, 50], zoom: 3.7 }); const q = l.map(x => [x.zone, m.project(x.at)]); m.jumpTo({ center: at[0], zoom: at[1] });
        return q.flatMap(([a, u], i) => q.slice(i + 1).filter(([, v]) => Math.abs(u.x - v.x) < 30 && Math.abs(u.y - v.y) < 15).map(([b]) => a + '/' + b)); }, Object.values(live)); assert.deepEqual(covered, [], 'prices on each other');
      const credit = await p.evaluate(() => document.querySelector('.maplibregl-ctrl-attrib-inner').textContent); for (const s of ['ENTSO-E', 'yesterday source', 'tomorrow source', 'Nord Pool via second']) assert.ok(credit.includes(s), s + ': ' + credit);
      // five hours back: that hour's price, from the day that holds it
      const max = Number(await p.locator('#wmTime input').getAttribute('max')); assert.ok(max >= 6, 'hours: ' + max);
      const to = v => p.locator('#wmTime input').evaluate((e, x) => { e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); }, String(v)), clock = iso(-5).slice(11, 16);
      for (let v = max - 1; v >= 0; v--) { await to(v); if ((await p.locator('#wmTime b').textContent()).includes(', ' + clock + '–')) break; }
      const past = await prices(); assert.ok(past.CZ.time.includes(clock), past.CZ.time);
      assert.deepEqual([past.CZ.eur, past.CZ.src, past['IT-Sicily'].eur, past['IT-Sicily'].src, past.SE3.eur, past.SE3.src], [70, 'yesterday source', 10, 'today source', 60, 'first']);
      assert.ok(!('eur' in past.GR)); assert.match(await note(), /No price for the chosen hour[^.]*Greece/); assert.ok((await p.locator('#wmTime small').textContent()).includes(`· ${count(past)} prices`));
      if (shots) await p.screenshot({ path: `${shots}/zones-past-${width}.png` });
      await p.locator('#wmTime [data-latest]').evaluate(b => b.click()); assert.deepEqual(await prices(), live, 'back to this hour');
      if (shots) { await p.waitForTimeout(1500); await p.screenshot({ path: `${shots}/zones-${width}.png` }); }
      // a press on a grey zone says so
      if (width === 1200) {
        await p.locator('[data-remove=flows]').click(); await p.evaluate(() => window.__wm.jumpTo({ center: [16.4, 45.4], zoom: 6 }));
        await p.waitForFunction(() => window.__wm.queryRenderedFeatures({ layers: ['price'] }).some(f => f.properties.zone === 'HR'), null, { timeout: 30000 });
        const q = await p.evaluate(() => { const r = window.__wm.getCanvas().getBoundingClientRect(), x = window.__wm.project([16.4, 45.4]); return [r.x + x.x, r.y + x.y]; });
        await p.mouse.click(...q); await p.locator('#wmInfo').waitFor(); assert.match(await p.locator('#wmInfo').innerText(), /Croatia[\s\S]*no price for this hour/);
      }
      assert.deepEqual(errors, []); await close(p);
    }
    // ---- the region power map
    const ago = h => new Date(Date.now() - h * HOUR).toISOString().slice(0, 19) + 'Z';
    const aged = f => ({ ...grid, backup: undefined, countries: Object.fromEntries(Object.entries(grid.countries).map(([k, c]) => [k, c.latest ? { ...c, latest: { ...c.latest, timeUtc: ago(f(k)) } } : c])),
      flows: Object.fromEntries(Object.entries(grid.flows).map(([k, c]) => [k, c.latest ? { ...c, latest: { ...c.latest, timeUtc: ago(f(k)) } } : c])) });
    const cases = { fresh: aged(() => 1.5), mixed: aged(k => k === 'DE' ? 5 : 1), old: aged(() => 5), none: aged(() => 9) };
    for (const width of [1200, 390]) for (const [name, doc] of Object.entries(cases)) {
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), errors = [], at = `${name} ${width}`; p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({ json: doc })); await p.route('**/data/energy.json*', r => r.fulfill({ json: { ...energy, grid: null } })); await p.route('**/data/gb-fuel-mix-v1.json*', r => r.fulfill({ status: 404 }));      // Energy-Charts alone
      await p.goto(base + 'power-map.html?old=1&region=europe', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelectorAll('#pmKpis > div').length >= 3, null, { timeout: 60000 });
      const s = await p.evaluate(() => { const t = id => document.getElementById(id).textContent; return { badge: t('pmBadge'), lede: t('pmLede'), kpis: t('pmKpis'), layers: t('pmLayers'), top: t('pmTop'),
        germany: [...document.querySelectorAll('#pmTop tr')].find(r => r.textContent.includes('Germany')).textContent, wide: document.documentElement.scrollWidth > innerWidth + 1 }; }), all = Object.values(s).join(' | ');
      assert.ok(!s.wide, 'no sideways scroll ' + at);
      if (name === 'fresh') { assert.match(s.badge, /^Live/); assert.match(s.kpis, /Generation now/); assert.match(s.layers, /flows now/); assert.ok(!/ago|as of/.test(all), 'no age under two hours: ' + all); }
      else {
        assert.ok(!/\blive\b|\bnow\b/i.test([s.badge, s.lede, s.kpis, s.layers, s.top].join(' ')), `${at}: called live: ${all}`);
        if (name === 'none') { assert.match(s.badge, /^No recent/); assert.match(s.lede, /^0 of/); assert.match(s.kpis, /No data/); assert.match(s.germany, /no data/); }
        else { for (const x of ['lede', 'kpis', 'layers']) assert.match(s[x], /as of .*\d\d:\d\d UTC · 5 h ago/, at + ' ' + x + ': ' + s[x]); assert.match(s.germany, /5 h ago/); assert.equal((s.top.match(/h ago/g) || []).length > 1, name === 'old', 'only old rows carry an age'); }
      }
      if (shots) await p.screenshot({ path: `${shots}/power-${name}-${width}.png` });
      if (width === 1200 && name !== 'none') {
        await p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 60000 }); await p.locator('#pmTop button', { hasText: 'Germany' }).click();
        const pop = await p.locator('.pm-pop').innerText(); if (name === 'fresh') assert.match(pop, /Renewable share now/); else { assert.match(pop, /Renewable share \d+ %.*5 h ago/); assert.ok(!/share now/.test(pop)); }
      }
      assert.deepEqual(errors, []); await close(p);
    }
    console.log('Prices: every zone with a price, right hour and source, grey where there is none; power map: ages over two hours, live only when it is');
  } finally { await Promise.all(browser.contexts().flatMap(c => c.pages()).map(p => p.unrouteAll({ behavior: 'ignoreErrors' }))); await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
