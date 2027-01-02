// World infrastructure map (map.html): globe, layer panel, our published layers, search, base maps, phone layout.
// Run against the allowlisted public build with ENERGY_TEST_URL. The grid and plant tiles live in R2; when the build
// has no data/world-map/tiles-v1.json the page must say so and keep every other layer working.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
const HOUR = 3600e3;
// The time bar follows the published file, so this works out what it must offer from that file, by the rule written above flowHistory() in
// world-map.js: hours of the last 27, only those that at least half as many borders reported as in the fullest hour, and the newest 24 of them.
const parts = eg => [...Object.entries(eg.flows), ...Object.entries((eg.backup && eg.backup.flows) || {})], SOURCES = ['Energy-Charts', 'ENTSO-E', 'Elexon'];
function offered(eg, now) {
  const borders = new Map(), newest = [];
  const last_ = {};   // a country in the backup (eg.backup.flows) counts with its newest hour from either source
  for (const [country, f] of parts(eg)) {
    let last = -Infinity;
    for (const [time, ...values] of f.hourly || []) values.forEach((mw, i) => {
      const to = f.neighbours[i] && f.neighbours[i].code; if (!to || mw == null) return; const t = Date.parse(time);
      if (!borders.has(t)) borders.set(t, new Set()); borders.get(t).add([country, to].sort().join('-')); last = Math.max(last, t);
    });
    last_[country] = Math.max(last, last_[country] ?? -Infinity);
  }
  newest.push(...Object.values(last_));
  const fullest = Math.max(0, ...[...borders.values()].map(b => b.size)), recent = h => newest.filter(t => now - t < h * HOUR).length * 2 >= newest.length;
  return { hours: [...borders].filter(([t, b]) => t > now - 27 * HOUR && b.size * 2 >= fullest).map(([t]) => t).sort((a, b) => a - b).slice(-24),
    fresh: recent(6),       // at least half of the countries have an hour from the last 6 hours: then the source is not behind
    drawn: recent(71) };    // the live lines are drawn for up to 72 hours
}
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  // On a phone no control may cover another: header, style bar, scale, zoom buttons, attribution and the open sheet.
  const overlaps = p => p.evaluate(() => {
    const seen = [['header', '.wm-top'], ['style bar', '.wm-base'], ['scale', '.maplibregl-ctrl-scale'], ['zoom', '.maplibregl-ctrl-group'],
      ['attribution', '.maplibregl-ctrl-attrib'], ['panel', '#wmPanel'], ['details', '#wmInfo'], ...(innerWidth > 760 ? [['time bar', '#wmTime']] : [])].map(([n, q]) => {
      const e = document.querySelector(q); if (!e || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return null;
      const r = e.getBoundingClientRect(); return {n, l: r.left, t: r.top, r: r.right, b: r.bottom};
    }).filter(Boolean), bad = [];
    seen.forEach((a, i) => { if (a.l < -1 || a.t < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1) bad.push(a.n + ' off screen');
      seen.slice(i + 1).forEach(b => { if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1) bad.push(a.n + ' x ' + b.n); }); });
    return {names: seen.map(s => s.n), bad};
  });
  const clear = async (p, when, need) => {
    const o = await overlaps(p); assert.deepEqual(o.bad, [], when); for (const n of need) assert.ok(o.names.includes(n), n + ' visible, ' + when);
  };
  try {
    // the left menu opens this map; the classic atlas keeps its own link and address
    const home = await browser.newPage({viewport: {width: 1440, height: 900}});
    await home.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
    assert.equal(await home.locator('#enNav a', {hasText: 'Global infrastructure atlas'}).getAttribute('href'), 'map.html');
    // so does every other link that promises the atlas or the map; only links that say "classic", or the 2021 plant card, keep the old one
    for (const page of ['', 'grid-supply.html', 'solar-wind.html']) {
      const html = await (await home.request.get(base + page)).text();
      const old = [...html.matchAll(/<a [^>]*href="\/?#energyMap"[^>]*>(.*?)<\/a>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
      assert.ok(old.length, page + ' keeps a link to the classic atlas');
      assert.deepEqual(old.filter(t => !/classic atlas/i.test(t)), [], page);
    }
    assert.equal(await home.locator('.en-map-jump').getAttribute('href'), 'map.html');
    await home.locator('#enNav a[href="#energyMap"]').click();
    await home.locator('#energyMap #atlasMap').waitFor();
    await home.close();
    for (const width of [1440, 390]) {
      const p = await browser.newPage({viewport: {width, height: 860}, reducedMotion: 'reduce'});
      const errors = [];
      p.on('pageerror', e => errors.push(String(e)));
      // The tile bucket answers browsers on energy.nordl.dev only, so the test fetches the same published tiles itself.
      await p.route('https://tiles.nordl.dev/**', async r => {
        // an answer over the real network can stop halfway: asked for three times, then lost as for a visitor
        let res = null; for (let n = 0; !res && n < 3; n++) res = await r.fetch({timeout: 20000}).catch(() => null);
        if (!res) { console.log('No answer: ' + r.request().url()); await r.abort().catch(() => {}); return; }
        await r.fulfill({response: res, headers: {...res.headers(), 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Length,Content-Range,ETag,Accept-Ranges'}});
      });
      // What the map shows is compared with the very file the page read, in its latest version: the published files change every few
      // minutes, so a copy fetched apart by the test may be a newer or older one. Files read in the background worker are kept too.
      const got = new Map();
      p.context().on('response', r => { const m = /\/data\/([^?]+[.]json)/.exec(r.url()); if (m && r.status() === 200) got.set(m[1], r.json().catch(() => null)); });
      const read = async n => { assert.ok(got.has(n), 'the page read ' + n); const d = await got.get(n); assert.ok(d, n + ' as the page read it'); return d; };
      // first visit: two layers, nothing else fetched, and names in one alphabet
      const asked = []; p.on('request', r => asked.push(r.url()));
      const mine = () => p.locator('.wm-row').evaluateAll(r => r.map(x => x.dataset.on));
      const up = () => p.waitForFunction(() => window.__wm && window.__wm.getLayer('models3d') && document.querySelector('[data-reset]'), null, {timeout: 60000});
      await p.goto(base + 'map.html'); await up(); await p.waitForTimeout(1500);
      assert.deepEqual(await mine(), ['grid', 'plants']);
      assert.deepEqual(asked.filter(u => /\/data\/(?!world-map\/tiles-v1|atlas-world-(land|borders)-)/.test(u)), [], 'no layer data before it is asked for');
      assert.ok(asked.filter(u => /\/fonts\//.test(u)).length <= 5, 'fonts ' + asked.filter(u => /\/fonts\//.test(u)).length);
      if (width < 760) await p.locator('.wm-panel-toggle').click();
      // a ready-made view takes the place of the one before; what the visitor ticked stays; all can be cleared, one can be removed, and the device remembers it
      const view = v => p.locator(`[data-view=${v}]`), pressed = () => p.locator('[data-view][aria-pressed=true]').evaluateAll(b => b.map(x => x.dataset.view));
      const tick = id => p.evaluate(id => { const c = document.querySelector(`[data-layer=${id}]`); c.checked = !c.checked; c.onchange(); }, id);
      await view('grid').click(); assert.deepEqual((await mine()).sort(), ['grid', 'plants', 'stations']); await view('weather').click(); assert.deepEqual((await mine()).sort(), ['price', 'snow', 'weather'], 'the grid is gone'); assert.deepEqual(await pressed(), ['weather']);
      for (const v of ['oil', 'water', 'market']) await view(v).click(); assert.deepEqual((await mine()).sort(), ['flows', 'grid', 'price'], 'only the last view'); assert.deepEqual(await pressed(), ['market']);
      await tick('dc'); await tick('dams'); await view('weather').click(); assert.deepEqual((await mine()).sort(), ['dams', 'dc', 'price', 'snow', 'weather'], 'ticked layers stay'); await view('weather').click(); assert.deepEqual((await mine()).sort(), ['dams', 'dc'], 'pressed again it goes away');
      await tick('canals'); await tick('waterworks'); assert.deepEqual(await pressed(), ['water']); await view('water').click(); assert.deepEqual(await mine(), ['dc'], 'a view ticked together can be pressed away too');
      await tick('dc'); await view('market').click();
      // a press still counts when a layer arrives, and the list is due to be rebuilt, between press and release
      // the list is rebuilt whenever a layer arrives, and a button that is just being replaced has no place: ask again
      let box = null; for (let i = 0; i < 100 && !(box = await view('grid').boundingBox()); i++) await p.waitForTimeout(50); assert.ok(box, 'the button of the ready-made view is there');
      await p.mouse.move(box.x + 20, box.y + 10); await p.mouse.down();
      await p.evaluate(() => { const c = document.querySelector('[data-layer=stations]'); c.checked = true; c.onchange(); }); await p.waitForTimeout(150); await p.mouse.up(); await p.waitForTimeout(100);
      assert.deepEqual(await pressed(), ['grid'], 'the press was not lost');
      await p.locator('[data-clear]').click(); assert.deepEqual(await mine(), []); assert.equal(await p.locator('[data-clear]').count(), 0); assert.deepEqual(await pressed(), []);
      await view('market').click(); await p.waitForFunction(() => window.__wm.getLayer('price') && window.__wm.getLayer('flows'), null, {timeout: 30000});
      assert.deepEqual((await mine()).sort(), ['flows', 'grid', 'price']); assert.equal(await p.locator('[data-view=market]').getAttribute('aria-pressed'), 'true');
      await p.locator('[data-remove=flows]').click(); assert.deepEqual((await mine()).sort(), ['grid', 'price']);
      await p.reload(); await up(); assert.deepEqual((await mine()).sort(), ['grid', 'price'], 'remembered');
      // a shared link wins, unknown names are ignored, and it does not overwrite the visitor's own choice
      await p.goto(base + 'map.html?layers=dams,nonsense'); await up(); assert.deepEqual(await mine(), ['dams']);
      assert.deepEqual(JSON.parse(await p.evaluate(() => localStorage.getItem('nordl-map-layers'))).sort(), ['grid', 'price']);
      if (width < 760) await p.locator('.wm-panel-toggle').click();
      await p.locator('[data-reset]').click(); assert.deepEqual(await mine(), ['grid', 'plants']); assert.equal(await p.evaluate(() => localStorage.getItem('nordl-map-layers')), null);
      const opened = Date.now();
      await p.goto(base + 'map.html?layers=grid,stations,plants,flows,price');
      await p.waitForFunction(() => window.__wm && window.__wm.isStyleLoaded() && window.__wm.getLayer('price'), null, {timeout: 60000});
      assert.equal((await p.evaluate(() => window.__wm.getProjection())).type, 'globe');
      const manifest = await p.request.get(base + 'data/world-map/tiles-v1.json');
      if (!manifest.ok()) {
        assert.ok((await p.locator('#wmStatus').innerText()).includes('being published'));
        assert.ok(await p.locator('[data-layer=grid]').isDisabled());
      } else {   // published tiles: power lines and plants are really drawn
        await p.waitForFunction(() => ['grid', 'plants'].every(l => window.__wm.queryRenderedFeatures({layers: [l]}).length > 0), null, {timeout: 60000});
      }
      if (width < 760) {
        const tog = p.locator('.wm-panel-toggle'), all = ['header', 'style bar', 'scale', 'zoom', 'attribution'];
        assert.ok(!(await p.locator('#wmPanel').isVisible()), 'panel starts closed on a phone');
        assert.equal(await tog.getAttribute('aria-expanded'), 'false');
        assert.ok((await p.locator('.maplibregl-ctrl-attrib-inner').innerText()).includes('OpenStreetMap'), 'credits readable on load');
        await clear(p, 'panel closed', all);
        await p.screenshot({path: 'world-map-phone-closed.png'});
        for (const [w, h] of [[390, 667], [320, 568], [406, 948], [390, 860]]) {   // open and closed on other phones too
          await p.setViewportSize({width: w, height: h}); await p.waitForTimeout(300); await clear(p, `closed ${w}x${h}`, all);
          await tog.click(); await p.waitForTimeout(500); await clear(p, `open ${w}x${h}`, [...all.filter(n => n !== 'zoom' || h > 760), 'panel']);   // short phones pinch to zoom
          await tog.click(); await p.waitForTimeout(500);
        }
        await tog.click(); await p.waitForTimeout(500);
        assert.ok(await p.locator('#wmPanel').isVisible()); assert.equal(await tog.getAttribute('aria-expanded'), 'true');
        await p.screenshot({path: 'world-map-phone-open.png'});
      }
      assert.deepEqual(await p.locator('.wm-group h2').allTextContents(),
        ['Electricity grid', 'Power plants', 'Oil and gas', 'Water', 'Country detail', 'Norway in detail', 'Digital and industry', 'Live market (Europe)', 'Weather (Norway and Sweden)']);
      assert.equal(await p.locator('.wm-group[open]').count(), 0, 'groups start folded');
      await p.evaluate(() => document.querySelectorAll('.wm-group').forEach(d => { d.open = true; })); await p.waitForTimeout(200);
      // live power flows: on by default, each border once, real direction and time, one arrow per line
      await p.waitForFunction(() => window.__wm.getLayer('flows') && window.__wm.getLayer('flows-arrow'), null, {timeout: 30000});
      const flows = await p.evaluate(() => { const s = window.__wm.getStyle().sources; return {rows: s.flows.data.features.map(f => ({...f.properties, a: f.geometry.coordinates[0], b: f.geometry.coordinates.at(-1)})), mid: s['flows-mid'].data.features.length}; });
      const eg = await read('europe-grid-v1.json'); assert.ok(flows.rows.length > (offered(eg, Date.now()).drawn ? 30 : 0), 'flows ' + flows.rows.length); assert.equal(flows.mid, flows.rows.length);
      assert.equal(new Set(flows.rows.map(f => [f.from, f.to].sort().join('-'))).size, flows.rows.length, 'a border is drawn once');
      assert.ok(flows.rows.every(f => f.flow >= 0 && /UTC(, hourly average)?$/.test(f.time) && (f.src === 'ENTSO-E' || f.src === 'Elexon') === f.time.endsWith('average') && ['Statnett', ...SOURCES].includes(f.src)));
      let en = await read('energy.json');
      const nordic = en.grid.flows.filter(f => f.from !== 'EN' && f.to !== 'EN' && f.mw > 0);
      if (Date.now() - Date.parse(en.grid.checkedAt) < 71 * 3600e3) for (const f of nordic) assert.ok(flows.rows.some(r => r.from === f.from && r.to === f.to && r.flow === Math.round(f.mw)), f.from + ' to ' + f.to);
      // flow history: every offered hour equals the published hourly means, prices follow, and "Latest" returns to the live view
      const bar = p.locator('#wmTime'), slide = bar.locator('input');
      const shown = () => p.evaluate(() => { const s = window.__wm.getStyle().sources; return {flows: s.flows.data.features.map(f => f.properties), mid: s['flows-mid'].data.features.length, prices: s.price.data.features.map(f => f.properties)}; });
      const setHour = v => slide.evaluate((e, x) => { e.value = x; e.dispatchEvent(new Event('input', {bubbles: true})); }, String(v));
      const then = offered(eg, opened), due = offered(eg, Date.now()), counts = [then.hours.length, due.hours.length];   // two counts only when an hour ended in between
      if (due.fresh) assert.ok(due.hours.length >= 12, `the source is fresh, but the file holds only ${due.hours.length} hours`);
      let kept = null, n = 0;
      if (!(await bar.isVisible())) {   // with fewer than two hours there is nothing to slide between
        assert.ok(Math.min(...counts) < 2, `the time bar is hidden, but the file holds ${due.hours.length} hours`);
        console.log(`Time bar ${width}: hidden, as it should be with ${due.hours.length} hours in the file. Its steps are skipped`);
      } else {
      n = Number(await slide.getAttribute('max')); assert.ok(n >= 2 && n <= 24 && counts.includes(n), `hours ${n}, the file holds ${due.hours.length}`);
      console.log(`Time bar ${width}: ${n} hours, as in the file${due.fresh ? '' : '. The source is behind'}`);
      if (width >= 760) await clear(p, 'time bar', ['time bar', 'zoom', 'panel']);
      else assert.ok(await p.evaluate(() => document.querySelector('#wmPanel').contains(document.querySelector('#wmTime'))), 'on a phone the time bar is in the sheet');
      const live = await shown();
      for (const v of [0, n - 1]) {
        await setHour(v); const now = await shown(), text = await bar.locator('b').innerText();
        assert.ok(now.flows.length > 30 && now.mid === now.flows.length, 'hour ' + v + ': ' + now.flows.length);
        assert.ok(now.flows.every(f => f.time === text + ', hourly average' && SOURCES.includes(f.src)));
        assert.equal(new Set(now.flows.map(f => [f.from, f.to].sort().join('-'))).size, now.flows.length, 'a border is drawn once');
        assert.ok(now.prices.every(q => q.time === text), 'prices belong to the same hour');
        const key = text.match(/, (\d\d:\d\d)/)[1];
        for (const f of now.flows) {   // the value is in the file, with the sign that gives this direction
          const val = (a, b) => parts(eg).filter(([k]) => k === a).flatMap(([, c]) => (c.hourly || []).filter(r => r[0].slice(11, 16) === key).map(r => r[1 + c.neighbours.findIndex(x => x.code === b)]));
          assert.ok([...val(f.to, f.from), ...val(f.from, f.to).map(x => x == null ? x : -x)].some(x => x != null && Math.abs(x - f.flow) <= 0.5), f.name + ' ' + text);
        }
      }
      if (width < 760) {   // sheet closed: the map itself says that it shows a past hour
        await p.locator('.wm-panel-toggle').click();
        assert.ok((await p.locator('#wmStatus').evaluate(e => getComputedStyle(e, '::after').content)).includes('Flows and prices'));
        await p.locator('.wm-panel-toggle').click(); await p.waitForTimeout(400);
      }
      await bar.locator('[data-latest]').click();
      assert.deepEqual((await shown()).flows, live.flows); assert.match(await bar.locator('b').innerText(), /^Measured .* UTC$/);
      if (n >= 8) {   // an hour a second: with fewer, playing can end before the pause is pressed
        await bar.locator('[data-play]').click(); const first = await bar.locator('b').innerText();
        await p.waitForFunction(t => document.querySelector('#wmTime b').textContent !== t, first, {timeout: 5000});
        await bar.locator('[data-play]').click(); const paused = await bar.locator('b').innerText();
        await p.waitForTimeout(1500); assert.equal(await bar.locator('b').innerText(), paused, 'pause holds the hour');
      } else console.log(`Time bar ${width}: too few hours to test playing`);
      await p.locator('[data-layer=flows]').uncheck(); assert.ok(await bar.isHidden());
      assert.ok((await shown()).prices.every(q => q.time === 'this hour'), 'without flows the prices are live again');
      await p.locator('[data-layer=flows]').check(); await bar.waitFor(); await setHour(n - 2);   // stays selected through the base map change below
      kept = await bar.locator('b').innerText();
      }
      // reservoir levels: the published percentages, off until switched on
      assert.ok(!(await p.locator('[data-layer=reservoirs]').isChecked()));
      await p.locator('[data-layer=reservoirs]').check();
      await p.waitForFunction(() => window.__wm.getLayer('reservoirs'), null, {timeout: 30000});
      const res = await p.evaluate(() => window.__wm.getStyle().sources.reservoirs.data.features.map(f => f.properties));
      en = await read('energy.json'); assert.equal(res.length, Object.keys(en.reservoirs.zones).length);
      for (const r of res) assert.ok(Math.abs(r.fill - en.reservoirs.zones[r.zone].fill * 100) < 1e-6 && r.week === en.reservoirs.week);
      await p.locator('[data-layer=reservoirs]').uncheck();
      // weather: the published forecast for each city; snow: the published model points
      const on = async (l, layer = l) => { await p.locator(`[data-layer=${l}]`).check(); await p.waitForFunction(id => window.__wm.getLayer(id), layer, {timeout: 30000}); };
      // what the map draws from: layers prepared in the background keep only an address in the style, so ask the source itself
      const props = l => p.evaluate(async id => (await window.__wm.getSource(id).getData()).features.map(f => f.properties), l);
      await on('weather'); const wx = await props('weather'); en = await read('energy.json');
      assert.equal(wx.length, Object.values(en.weather).filter(w => w.windPoint).length);
      for (const w of wx) { const d = en.weather[w.zone]; assert.ok(w.temp === d.tempNow && w.speed === d.windNow && w.turn === (d.windFromDegrees + 180) % 360 && w.time.endsWith('UTC'), w.zone); }
      await on('snow'); assert.equal((await props('snow')).length, (await read('weather-geography-v1.json')).snow.length);
      // the Norwegian register: every published station and outline, and transfers joined to real catchments
      await on('nvestations'); assert.equal((await props('nvestations')).length, (await read('nve-stations-v1.json')).rows.length);
      await on('magasin'); assert.ok((await props('magasin')).length > 1500);
      await on('catchments'); const areas = await props('catchments'); assert.ok(areas.length > 3000);
      await on('transfers'); const moves = await props('transfers'), known = new Set(areas.map(a => a.catchmentId));
      assert.ok(moves.length > 100 && moves.every(m => known.has(m.from) && known.has(m.to)), 'transfers ' + moves.length);
      await on('hydrology'); const gauges = await props('hydrology');
      assert.ok(gauges.length > 1800 && gauges.filter(g => g.discharge || g.stage || g.watertemp).length > 100);
      for (const g of gauges) {   // a faulty gauge's number is never shown as a reading
        const t = parseFloat(g.watertemp), q = parseFloat(String(g.discharge).replace(/,/g, '')); assert.ok(!(t < -2 || t > 40) && !(q > 10000), g.station);
      }
      await on('nvegrid', 'nve-published-grid-overlay'); await on('topo');
      await p.waitForFunction(() => ['Official power grid: NVE', 'Kartverket', 'MET Norway', 'HydAPI'].every(t => document.querySelector('.maplibregl-ctrl-attrib-inner').textContent.includes(t)), null, {timeout: 30000});
      const order = await p.evaluate(() => window.__wm.getStyle().layers.map(l => l.id)), at = l => order.indexOf(l);
      assert.ok(at('topo') < at('catchments') && at('catchments') < at('magasin') && at('magasin') < at('nve-published-grid-overlay') && at('nve-published-grid-overlay') < at('nvestations') && at('nvestations') < at('weather') && at('weather') < at('price'), order.slice(-30).join());
      await p.locator('[data-group=more-nvegrid] summary').click();
      await p.locator('[data-nve]').selectOption('regional');
      await p.waitForFunction(() => window.__wm.getStyle().sources['nve-published-grid'].tiles[0].includes('show:1&'), null, {timeout: 60000});
      if (width < 760) for (const [w, h] of [[320, 568], [390, 860]]) { await p.setViewportSize({width: w, height: h}); await p.waitForTimeout(400); await clear(p, `Norwegian layers ${w}x${h}`, ['attribution', 'panel']); }
      for (const l of ['snow', 'nvestations', 'magasin', 'catchments', 'transfers', 'hydrology', 'nvegrid']) await p.locator(`[data-layer=${l}]`).uncheck();
      assert.equal(await p.evaluate(() => window.__wm.getLayoutProperty('nve-published-grid-overlay', 'visibility')), 'none');
      // refineries and water plants: every published site is drawn, a missing capacity stays missing, the 2017 refineries are gone
      for (const [l, least] of [['refineries', 700], ['waterworks', 30000], ['wastewater', 60000], ['hydrowaste', 58502], ['desalination', 100], ['pumping', 25000], ['nacei', 1200]]) {
        await on(l); const n = Number((await p.locator(`[data-layer=${l}] ~ span .wm-n`).innerText()).replace(/,/g, ''));
        const file = l === 'nacei' ? null : await read(`world-map/${l}-v1.json`);
        assert.ok(n >= least && (!file || n === file.rows.length), l + ' ' + n);
        if (l === 'refineries') { const shownRef = await props(l); assert.ok(shownRef.some(r => r.bpd > 500000) && !shownRef.some(r => r.bpd === 0)); }
        if (l === 'hydrowaste') { const all = await props(l); assert.ok(['Primary', 'Secondary', 'Advanced'].every(v => all.some(a => a.level === v)) && all.every(a => a.level && a.status && a.country && a.peopleQ && a.flowQ)); }
        if (l === 'nacei') assert.equal(n, 1278 + 15);
        await p.locator(`[data-layer=${l}]`).uncheck();
      }
      const water = manifest.ok() && (await manifest.json()).files['water.pmtiles'];   // canals and towers wait for the first tile run
      for (const l of ['canals', 'towers']) {
        if (!water) { assert.ok(await p.locator(`[data-layer=${l}]`).isDisabled(), l); continue; }
        await on(l); await p.waitForFunction(id => window.__wm.queryRenderedFeatures({layers: [id]}).length > 0, l, {timeout: 30000}); await p.locator(`[data-layer=${l}]`).uncheck();
      }
      await p.locator('[data-layer=dams]').check();
      // 3D symbols: only close up, only for layers that are on, and a tap on one opens that site
      await p.waitForFunction(() => window.__wm.getLayer('dams') && window.__wm.getLayer('models3d'), null, {timeout: 30000});
      assert.equal(await p.evaluate(() => NordlMap3D.shown.length), 0, 'no models while zoomed out');
      const was = await p.evaluate(() => { const m = window.__wm, v = {center: m.getCenter().toArray(), zoom: m.getZoom()}; m.jumpTo({center: [-114.735, 36.018], zoom: 14.3, pitch: 60}); return v; });
      await p.waitForFunction(() => NordlMap3D.shown.some(s => s.kind === 'dam' && s.name === 'Hoover'), null, {timeout: 30000});
      assert.ok(await p.locator('#wm3dNote').isVisible(), 'says the models are symbols');
      assert.equal(await p.locator('[data-tilt]').getAttribute('aria-pressed'), 'true');
      // the tap needs the model drawn, which is a frame after it was chosen
      await p.waitForFunction(() => { const q = window.__wm.project([-114.73501, 36.01819]); return NordlMap3D.hit({x: q.x, y: q.y - 20})?.properties.name === 'Hoover'; }, null, {timeout: 30000});
      // substations and water towers wait for a closer look; a small substation keeps its dot
      await p.evaluate(() => { window.__wm.jumpTo({center: [4.95, 52.31], zoom: 13}); }); await p.waitForTimeout(2500);
      assert.ok(!(await p.evaluate(() => NordlMap3D.shown.some(s => s.kind === 'substation'))), 'no substations yet');
      if (manifest.ok()) { await p.evaluate(() => { window.__wm.jumpTo({center: [4.95, 52.31], zoom: 14}); }); await p.waitForFunction(() => NordlMap3D.shown.some(s => s.kind === 'substation'), null, {timeout: 30000}); }
      await p.evaluate(v => { window.__wm.jumpTo({...v, pitch: 0}); }, was);
      await p.waitForFunction(() => NordlMap3D.shown.length === 0 && document.querySelector('#wm3dNote').hidden, null, {timeout: 30000});
      await p.waitForFunction(() => window.__wm.getLayer('dams'), null, {timeout: 30000});
      const dams = Number((await p.locator('[data-layer=dams] ~ span .wm-n').innerText()).replace(/,/g, ''));
      assert.ok(dams > 30000, 'dams ' + dams);
      if (width < 760) {   // more layers mean longer credits; they must still fit, on the smallest phone too
        for (const l of ['pipes', 'mfg', 'dc', 'refineries', 'wastewater']) { await p.locator(`[data-layer=${l}]`).check(); await p.waitForFunction(id => window.__wm.getLayer(id), l, {timeout: 30000}); }
        await p.waitForFunction(() => document.querySelector('.maplibregl-ctrl-attrib-inner').textContent.includes('GeoNames'), null, {timeout: 30000});
        for (const [w, h] of [[320, 568], [390, 860]]) { await p.setViewportSize({width: w, height: h}); await p.waitForTimeout(400); await clear(p, `many layers ${w}x${h}`, ['attribution', 'panel']); }
      }
      await p.locator('#wmFind').fill('Jenpeg');
      await p.locator('#wmHits li[data-i]').first().waitFor();
      await p.locator('#wmHits li[data-i]').first().click();
      await p.waitForFunction(() => window.__wm.getZoom() > 7, null, {timeout: 60000});
      if (width < 760) {   // tapping a feature swaps the panel for its details, still clear of everything else
        const spots = () => window.__wm.queryRenderedFeatures({layers: ['plants', 'dams'].filter(l => window.__wm.getLayer(l))}).length;
        await p.waitForFunction(spots, null, {timeout: 30000});
        const at = await p.evaluate(() => { const m = window.__wm, r = m.getContainer().getBoundingClientRect(), c = [r.width / 2, r.height / 2];
          return m.queryRenderedFeatures({layers: ['plants', 'dams'].filter(l => m.getLayer(l))}).map(f => m.project(f.geometry.coordinates)).map(q => [q.x + r.left, q.y + r.top, Math.hypot(q.x - c[0], q.y - c[1])]).sort((a, b) => a[2] - b[2])[0]; });
        await p.mouse.click(at[0], at[1]); await p.locator('#wmInfo').waitFor(); await p.waitForTimeout(500);
        await clear(p, 'details open', ['details', 'style bar', 'zoom', 'attribution']);
        assert.ok(!(await p.locator('#wmPanel').isVisible()), 'details replace the panel');
        await p.screenshot({path: 'world-map-phone-details.png'});
        await p.locator('#wmInfo .wm-x').click();
      }
      await p.locator('[data-base=satellite]').click();
      await p.waitForFunction(() => window.__wm.isStyleLoaded() && window.__wm.getLayer('sat') && window.__wm.getLayer('dams') && window.__wm.getLayer('price') && window.__wm.getLayer('flows-arrow') && window.__wm.hasImage('flow-arrow') && window.__wm.getLayer('topo') && window.__wm.getLayer('weather-arrow') && window.__wm.hasImage('wind-pointer'), null, {timeout: 30000});
      if (kept) assert.ok((await shown()).flows.every(f => f.time.startsWith(kept)), 'a base map change keeps the chosen hour');
      await p.locator('[data-proj=mercator]').click();
      assert.equal((await p.evaluate(() => window.__wm.getProjection())).type, 'mercator');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await p.screenshot({path: 'world-map-' + width + '.png'});
      assert.deepEqual(errors, []);
      await p.unrouteAll({behavior: 'ignoreErrors'});   // tiles still loading are dropped
      await p.close();
    }
    console.log('World map: globe, 9 layer groups, dams, weather and Norwegian layers, flow history, search fly-to, satellite + flat switch, phone panel; no page errors');
  } finally {
    // requests the test still answers are dropped only now: one that fails during the test still fails it, and a failed check is shown with its own reason
    await Promise.all(browser.contexts().flatMap(c => c.pages()).map(p => p.unrouteAll({behavior: 'ignoreErrors'})));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
