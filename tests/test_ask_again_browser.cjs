// A data file that does not come: power map, world map and past briefings ask again by themselves, say in one line what is missing, and
// offer "Try again" at the end. A missing file is never "no data", zero or an empty list.
// ENERGY_TEST_URL: the built site; SHOTS: a folder for pictures; WIDTH: only that width; ONLY: only the cases whose name has this word
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS;
// the pages wait 3, 10, 30 and 90 seconds between tries: here those waits are twenty times shorter (12 and 60 s are limits, and stay; the maps' limit for an answer, 20 s, is 5)
const hurry = () => { const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms === 20000 ? 5000 : ms >= 2400 && ms <= 108000 && ![5000, 12000, 60000].includes(ms) ? ms / 20 : ms, ...a); };

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), failed = [];
  let net = [];      // requests that failed without the test asking for it: told when a case fails
  const visit = async (address, lost) => {      // lost: { part of a file's name: how many requests fail, or 'hangs': no answer at all }
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = [], asked = {}; p.setDefaultTimeout(+process.env.WAIT || 45000);
    p.on('pageerror', e => errors.push(String(e.message))); p.on('requestfailed', r => { if (!Object.keys(lost).some(k => r.url().includes(k))) net.push(`${r.url().slice(0, 120)} ${(r.failure() || {}).errorText}`); }); await p.addInitScript(hurry);
    for (const k of Object.keys(lost)) { asked[k] = 0; await c.route(u => u.pathname.includes(k), r => { asked[k]++; if (lost[k] === 'hangs') return; if (lost[k] === 'none') return r.fulfill({ status: 404, body: '' }); if (lost[k] > 0) { lost[k]--; return r.abort(); } return r.continue(); }); }
    await p.goto(base + address, { waitUntil: 'domcontentloaded' });
    const text = s => p.locator(s).first().innerText(), says = (s, re) => p.waitForFunction(([s, re]) => new RegExp(re).test((document.querySelector(s) || {}).textContent || ''), [s, re.source]);
    const shot = async n => { if (shots) { await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/${n}_${width}.png` }); } };
    const seen = async s => { const b = await p.locator(s).first().boundingBox(); assert.ok(b && b.x >= 0 && b.x + b.width <= width + 1 && b.y >= 0, s + ' is outside the screen: ' + JSON.stringify(b)); return b; };
    const end = async () => { assert.deepEqual(errors, []); await c.close(); };
    return { p, errors, asked, lost, text, says, shot, seen, end };
  };
  // the search list has 15 MB: here a short one of the same shape
  const plantList = v => v.p.context().route(u => u.pathname.includes('plants-search-v1'), r => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { rows: [['g1', 'Testberg wind farm', 'Norway', 'wind', 'operating', 120, 9.5, 60.5]] } }));
  const find = async (v, re) => { if (phone && !await v.p.locator('#wmFind').isVisible()) await v.p.locator('.wm-panel-toggle').click(); await v.p.locator('#wmFind').fill('testberg'); await v.says('#wmHits', re); };
  const tileLayers = v => v.p.waitForFunction(() => { const m = window.__wm; return m && m.getLayer && ['grid', 'stations', 'plants', 'canals', 'refineries'].every(l => m.getLayer(l)); });
  const lowest = v => v.p.evaluate(() => { const o = window.__wm.getLayersOrder(), at = l => o.indexOf(l); return at('canals') < at('grid') && at('grid') < at('plants') && at('plants') < at('refineries'); });
  const NEVER = 1e9, cases = {
    'briefings: the list comes at the third try': async () => {
      const v = await visit('briefings.html', { 'briefings/index.json': 2 }); await v.p.waitForSelector('#days a'); await v.p.waitForSelector('#brief .story');
      assert.equal(v.asked['briefings/index.json'], 3); assert.equal(await v.p.locator('.ov2-loadnote').count(), 0); await v.end();
    },
    'briefings: the list never comes': async () => {
      const v = await visit('briefings.html', { 'briefings/index.json': NEVER }); await v.says('.layout nav', /list of briefings.*Try again/); assert.doesNotMatch(await v.text('body'), /No briefings yet|Loading/); await v.seen('[data-load-again]'); await v.shot('briefings_list');
      v.lost['briefings/index.json'] = 0; await v.p.locator('[data-load-again]').click(); await v.p.waitForSelector('#brief .story'); assert.equal(await v.p.locator('.ov2-loadnote').count(), 0); await v.end();
    },
    'briefings: one day never comes, another does': async () => {
      const v = await visit('briefings.html?d=2026-12-23', { '2026-12-23.json': NEVER }); await v.says('.layout', /this briefing.*Try again/); assert.doesNotMatch(await v.text('.layout'), /Loading/); await v.shot('briefings_day');
      await v.p.locator('#days a[data-d="2026-12-22"]').evaluate(a => a.click()); await v.p.waitForSelector('#brief .story'); assert.equal(await v.p.locator('.ov2-loadnote').count(), 0, 'the line belongs to the other day'); assert.match(await v.text('#brief'), /22 Dec/); await v.end();
    },
    'power map: capacity never comes': async () => {
      const v = await visit('power-map.html?old=1&region=europe', { 'region-power-v1.json': NEVER }); await v.says('.pm-says', /Could not be loaded: operating capacity by country.*Try again/);
      const all = await v.p.locator('#pmPanel').textContent(); for (const x of ['0 GW', '0 plants', '0 countries', '0 of ', 'No recent']) assert.ok(!new RegExp('(^|[^0-9.,])' + x).test(all), x + ' / ' + all.slice(0, 600));
      for (const at of ['#pmCap', '#pmTop']) assert.equal(await v.p.locator(at).textContent(), 'Not loaded'); assert.match(await v.p.locator('#pmKpis').textContent(), /Operating capacityNot loaded/); await v.seen('.pm-says [data-load-again]'); await v.shot('power_capacity');
      v.lost['region-power-v1.json'] = 0; await v.p.locator('[data-load-again]').click(); await v.p.waitForSelector('#pmTop tbody tr', { state: 'attached' }); await v.p.waitForFunction(() => !document.querySelector('.ov2-loadnote')); assert.doesNotMatch(await v.p.locator('#pmKpis').textContent(), /Not loaded/); await v.end();
    },
    'power map: prices come at the third try': async () => {
      const v = await visit('power-map.html?old=1&region=europe', { 'data/energy.json': 2 }); await v.p.waitForSelector('#pmTop tbody tr', { state: 'attached' }); await v.p.waitForFunction(() => { const e = [...document.querySelectorAll('#pmKpis div')].find(x => /day-ahead price/.test(x.textContent)); return e && /€|No data/.test(e.textContent); });
      assert.ok(v.asked['data/energy.json'] >= 3, 'asked ' + v.asked['data/energy.json']); assert.equal(await v.p.locator('.ov2-loadnote').count(), 0); await v.end();
    },
    'power map: prices, shares and US figures never come': async () => {
      let v = await visit('power-map.html?old=1&region=europe', { 'data/energy.json': NEVER }); await v.says('.pm-says', /day-ahead prices and Nordic generation.*Try again/); assert.match(await v.p.locator('#pmTop').textContent(), /not loaded/); // the United Kingdom's share comes from files that did load: when those are over 7 hours old, "no data" is true for it
      const rows = await v.p.locator('#pmTop tbody tr').evaluateAll(l => l.map(x => x.textContent)); assert.ok(rows.length > 5); for (const x of rows.filter(x => !x.startsWith('United Kingdom'))) assert.doesNotMatch(x, /no data/); await v.shot('power_prices'); await v.end();
      v = await visit('power-map.html?old=1&region=europe', { 'gb-fuel-mix-v1.json': NEVER }); await v.says('.pm-says', /generation in Great Britain.*Try again/);
      assert.match(await v.p.locator('#pmLede').textContent(), /[0-9]+ of [0-9]+ countries .*so not all countries are counted[.]/, 'the count stays'); assert.doesNotMatch(await v.p.locator('#pmBadge').textContent(), /Not loaded/); await v.end();
      v = await visit('power-map.html?old=1&region=north-america', { 'ember-renewables-v1.json': NEVER, 'us-grid-v1.json': NEVER }); await v.says('.pm-says', /yearly wind and solar shares; demand and generation in the United States.*Try again/); const k = await v.p.locator('#pmKpis').textContent(); assert.match(k, /Wind \+ solar shareNot loaded/); assert.match(k, /US demand, averageNot loaded/); await v.end();
    },
    'world map: a layer comes at the third try': async () => {
      const v = await visit('map.html?layers=refineries', { 'refineries-v1.json': 2 }); await v.p.waitForFunction(() => window.__wm && window.__wm.getLayer && window.__wm.getLayer('refineries')); assert.equal(v.asked['refineries-v1.json'], 3); assert.equal(await v.p.locator('#wmLost').textContent(), ''); await v.end();
    },
    'world map: prices never come': async () => {
      const v = await visit('map.html?layers=price,refineries', { 'data/energy.json': NEVER }); await v.says('#wmLost', /Could not be loaded: Day-ahead price by zone\. The data exist.*Try again/); await v.p.waitForFunction(() => window.__wm.getLayer('refineries'));
      assert.ok(await v.p.locator('[data-layer="price"]').evaluate(e => e.checked), 'the layer stays on'); assert.match(await v.p.locator('[data-on="price"]').textContent(), /not loaded/); assert.ok((await v.seen('#wmLost button')).height >= 44); await v.shot('world_price');
      if (phone) { await v.p.locator('.wm-panel-toggle').click(); await v.shot('world_price_list'); await v.p.locator('.wm-panel-toggle').click(); }
      v.lost['data/energy.json'] = 0; await v.p.locator('#wmLost button').click(); await v.p.waitForFunction(() => window.__wm.getLayer('price') && !document.querySelector('#wmLost').textContent); assert.doesNotMatch(await v.p.locator('[data-on="price"]').textContent(), /not loaded/); await v.end();
    },
    'world map: a second file of a layer': async () => {      // the flows are drawn without Statnett's, and complete when that file comes
      const v = await visit('map.html?layers=flows', { 'data/energy.json': NEVER }); await v.says('#wmLost', /part of Power flows between areas.*Try again/); assert.ok(await v.p.evaluate(() => !!window.__wm.getLayer('flows'))); v.lost['data/energy.json'] = 0; await v.p.locator('#wmLost button').click(); await v.p.waitForFunction(() => !document.querySelector('#wmLost').textContent); await v.end();
    },
    'world map: a layer that is switched off is not missed': async () => {
      const v = await visit('map.html?layers=refineries', { 'refineries-v1.json': NEVER }); await v.says('#wmLost', /Oil refineries.*Try again/); await v.p.evaluate(() => document.querySelector('[data-layer="refineries"]').click()); await v.p.waitForFunction(() => !document.querySelector('#wmLost').textContent);
      v.lost['refineries-v1.json'] = 0; await v.p.evaluate(() => document.querySelector('[data-layer="refineries"]').click()); await v.p.waitForFunction(() => window.__wm.getLayer('refineries')); await v.end();
    },
    'world map: a file that gets no answer': async () => {      // read in the background, where the limit is the real one
      const v = await visit('map.html?layers=refineries,price', { 'refineries-v1.json': 'hangs' }); await v.says('#wmLost', /Could not be loaded: Oil refineries/); await v.p.waitForFunction(() => window.__wm.getLayer('price')); await v.end();
    },
    'world map: the line covers no colour key and no credits': async () => {
      for (const layers of ['large', 'outages', 'outages,large,cuthistory']) {
        const v = await visit('map.html?layers=price,' + layers, { 'data/energy.json': NEVER, 'outages-large-v1.json': NEVER, 'outages-live-v1.json': NEVER }); await v.says('#wmLost', /Try again/); await v.p.waitForFunction(n => document.querySelectorAll('.large-onmap, .cut-onmap, .hist-onmap').length === n, layers.split(',').length);
        const met = async () => { await v.p.waitForTimeout(400); return v.p.evaluate(() => { const at = e => e.getBoundingClientRect(), a = at(document.querySelector('#wmLost')); if (getComputedStyle(document.querySelector('#wmLost')).visibility === 'hidden') return []; return [...document.querySelectorAll('.large-onmap, .cut-onmap, .hist-onmap, .maplibregl-ctrl-attrib, #wmPanel, #wmInfo, .wm-top, .wm-base')].filter(e => { if (e.contains(document.querySelector('#wmLost'))) return false; const b = at(e); return getComputedStyle(e).visibility !== 'hidden' && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }).map(e => e.id || e.className); }); };
        await v.shot('line_' + layers.replaceAll(',', '_')); assert.deepEqual(await met(), [], layers); await v.seen('#wmLost button');
        await v.p.evaluate(() => { const l = document.querySelector('.maplibregl-ctrl-attrib'); if (!l.classList.contains('maplibregl-compact-show')) l.querySelector('.maplibregl-ctrl-attrib-button').click(); }); assert.deepEqual(await met(), [], layers + ', credits open');
        if (phone) { await v.p.locator('.wm-panel-toggle').click(); await v.p.waitForTimeout(400); assert.deepEqual(await met(), [], layers + ', list open'); await v.seen('#wmLost button'); assert.ok(await v.p.locator('#wmPanel #wmLost button').isVisible()); await v.shot('line_list_' + layers.replaceAll(',', '_')); await v.p.locator('.wm-panel-toggle').click(); await v.p.waitForTimeout(400); assert.deepEqual(await met(), [], layers + ', list closed again'); assert.ok(await v.p.locator('#wmLost button').isVisible()); } await v.end();
      }
    },
    'world map: the line steps aside for the details': async () => {
      const v = await visit('map.html?layers=refineries,large#map=6.5/51.6/4.6', { 'outages-large-v1.json': NEVER }); await v.says('#wmLost', /Try again/); await v.p.waitForFunction(() => window.__wm.getLayer('refineries') && document.querySelector('.large-onmap'));
      const spot = await (await v.p.waitForFunction(() => { const m = window.__wm; if (!m.areTilesLoaded()) return null; const box = m.getContainer().getBoundingClientRect(); for (const f of m.queryRenderedFeatures({ layers: ['refineries'] })) { if (f.geometry.type !== 'Point') continue; const q = m.project(f.geometry.coordinates), x = q.x + box.left, y = q.y + box.top; if (document.elementFromPoint(x, y) === m.getCanvas()) return { x, y }; } return null; })).jsonValue();
      await v.p.mouse.click(spot.x, spot.y); await v.p.locator('#wmInfo .wm-x').waitFor(); await v.p.waitForTimeout(600);
      const met = await v.p.evaluate(() => { const at = e => e.getBoundingClientRect(), l = document.querySelector('#wmLost'), a = at(l); if (getComputedStyle(l).visibility === 'hidden') return []; return [...document.querySelectorAll('.large-onmap, #wmInfo, .wm-top')].filter(e => { const b = at(e); return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }).map(e => e.id || e.className); });
      await v.shot('line_details'); assert.deepEqual(met, []); await v.p.locator('#wmInfo .wm-x').click(); await v.p.waitForTimeout(600); assert.ok(await v.p.locator('#wmLost button').isVisible(), 'back when the details are closed'); await v.seen('#wmLost button'); await v.end();
    },
    'world map: the list of tile files comes at the third try': async () => {
      const v = await visit('map.html?layers=grid,plants,refineries', { 'tiles-v1.json': 2 }); await plantList(v); await tileLayers(v); assert.equal(v.asked['tiles-v1.json'], 3); assert.equal(await v.p.locator('#wmLost').textContent(), '');
      assert.ok(await lowest(v), 'under the layers that came first'); assert.equal(await v.p.evaluate(() => window.__wm.getLayoutProperty('plants', 'visibility')), 'visible'); assert.equal(await v.p.evaluate(() => window.__wm.getLayoutProperty('canals', 'visibility')), 'none');
      assert.doesNotMatch(await v.p.locator('#wmLayers').textContent() + await v.p.locator('#wmStatus').textContent(), /being published|[Nn]ot loaded/); await find(v, /Testberg wind farm/); await v.end();
    },
    'world map: the list of tile files never comes': async () => {
      const v = await visit('map.html?layers=grid,plants,refineries', { 'tiles-v1.json': NEVER }); await plantList(v); await v.says('#wmLost', /Could not be loaded: Power lines, power plants.*Try again/); await v.p.waitForFunction(() => window.__wm.getLayer('refineries'));
      assert.equal(v.asked['tiles-v1.json'], 5); assert.doesNotMatch(await v.p.locator('#wmLayers').textContent() + await v.p.locator('#wmStatus').textContent(), /being published/); for (const id of ['grid', 'plants']) { assert.match(await v.p.locator(`[data-on="${id}"]`).textContent(), /Not loaded/); assert.ok(await v.p.locator(`[data-layer="${id}"]`).evaluate(e => e.checked), id + ' stays on'); }
      await v.seen('#wmLost button'); await v.shot('tiles_never'); await find(v, /No match.*list of power plants has not loaded/);
      v.lost['tiles-v1.json'] = 0; await v.p.locator('#wmLost button').click(); await tileLayers(v); await v.says('#wmHits', /Testberg wind farm/); assert.ok(await lowest(v)); assert.equal(await v.p.locator('#wmLost').textContent(), ''); await v.shot('tiles_came'); await v.end();
    },
    'world map: the list of tile files gets no answer': async () => {
      const v = await visit('map.html?layers=grid,refineries', { 'tiles-v1.json': 'hangs' }); await v.p.waitForFunction(() => window.__wm && window.__wm.getLayer && window.__wm.getLayer('refineries')); assert.equal(v.asked['tiles-v1.json'], 1, 'the map does not wait for it'); await v.says('#wmLost', /Power lines, power plants/); await v.end();
    },
    'world map: there is no list of tile files': async () => {
      const v = await visit('map.html?layers=grid,refineries', { 'tiles-v1.json': 'none' }); await v.says('#wmStatus', /being published/); await v.says('[data-on="grid"]', /being published/); await v.p.waitForTimeout(2000); assert.equal(v.asked['tiles-v1.json'], 1); assert.equal(await v.p.locator('#wmLost').textContent(), ''); assert.ok(await v.p.locator('[data-layer="grid"]').isDisabled()); await v.end();
    },
    'simulated map: the list of tile files comes at the third try, and never': async () => {
      const ready = v => v.p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'));
      let v = await visit('map.html?map=simulated&layers=grid,plants,refineries', { 'tiles-v1.json': 2 }); await plantList(v); await ready(v); await v.p.waitForFunction(() => window.__wm.getLayer('plants')); assert.equal(v.asked['tiles-v1.json'], 3);
      assert.equal(await v.p.evaluate(() => window.__wm.getLayoutProperty('plants', 'visibility')), 'none', 'no real layers on the Simulated map'); assert.equal(await v.p.locator('#wmLost').textContent(), ''); await find(v, /Testberg wind farm/); await v.end();
      v = await visit('map.html?map=simulated&layers=grid,plants,refineries', { 'tiles-v1.json': NEVER }); await plantList(v); await ready(v); await v.says('#wmLost', /Could not be loaded: the power plants in the search.*Try again/); await v.seen('#wmLost button'); await v.shot('tiles_sim');
      await v.p.locator('[data-mode=real]').click(); await v.says('#wmLost', /Power lines, power plants/); v.lost['tiles-v1.json'] = 0; await v.p.locator('#wmLost button').evaluate(b => b.click()); await tileLayers(v); assert.equal(await v.p.evaluate(() => window.__wm.getLayoutProperty('plants', 'visibility')), 'visible'); await v.end();
    },
    'simulated map: a file that gets no answer': async () => {
      const v = await visit('map.html?map=simulated', { 'nordic-climate-v1.json': 'hangs' }); await v.p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'));
      await v.p.evaluate(() => { NordlSim.read(JSON.stringify({ schemaVersion: 2, items: [{ id: 1, kind: 'turbine', name: 'Test wind', lon: 9.5, lat: 60.5, size: 50, turn: 0 }], links: [] })); document.querySelector('#wmSim [data-go]').click(); });
      await v.says('[data-result]', /Could not be loaded: climate figures\..*Try again/); assert.match(await v.p.locator('[data-find]').textContent(), /price area/i); await v.end();
    },
    'simulated map: an answer without the grid data': async () => {
      const v = await visit('map.html?map=simulated', { 'nordic-power-v1.json': NEVER }); await v.p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot') && window.__wm.getLayer('real-here-line'));
      await v.p.evaluate(() => { NordlSim.read(JSON.stringify({ schemaVersion: 2, items: [{ id: 1, kind: 'turbine', name: 'Test wind', lon: 9.5, lat: 60.5, size: 50, turn: 0 }], links: [] })); document.querySelector('#wmSim [data-go]').click(); });
      await v.says('[data-result]', /Could not be loaded: .*the grid data.*Try again/).catch(async e => { throw Error(e.message + ' / asked ' + v.asked['nordic-power-v1.json'] + ' / ' + (await v.p.locator('#wmInfo').innerText()).split('\n').join(' ') + ' / ' + v.errors.join()); }); const t = await v.p.locator('#wmInfo').textContent(); assert.doesNotMatch(t, /only checked in the Nordic|works in Norway/); await v.p.locator('[data-result]').scrollIntoViewIfNeeded(); await v.shot('sim_answer');
      v.lost['nordic-power-v1.json'] = 0; await v.p.locator('[data-result] [data-ask]').evaluate(b => b.click()); await v.p.waitForFunction(() => /Power it makes/.test(document.querySelector('[data-result]').textContent) && /price area/i.test(document.querySelector('[data-find]').textContent)); await v.end();
    }
  };
  try { for (const [name, test] of Object.entries(cases)) if (!process.env.ONLY || name.includes(process.env.ONLY)) try { net = []; await test(); console.log('PASS', width, name); } catch (e) { failed.push(name); if (net.length) console.error('  requests that failed by themselves:', net.slice(0, 6).join(' | ')); console.error('FAIL', width, name, String(e.message).split('\n').slice(0, 4).join(' ').slice(0, 900)); } }
  finally { await browser.close(); }
  return failed;
}
(async () => { let bad = 0; for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) bad += (await run(w, h)).length; if (bad) process.exit(1); })().catch(e => { console.error(e); process.exit(1); });
