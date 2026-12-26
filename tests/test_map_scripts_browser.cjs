// Every script that map.html loads is lost in turn, on the Map and on the Simulated map. The map must stand with its layers, its list and its details, and say what is
// missing where a layer or the Simulated map went with the script. Without the map library or world-map.js there is no map, and the page says so.
// The scripts are read from map.html, so a new one is tried too. ENERGY_TEST_URL: the built site; SHOTS: a folder for pictures; ONLY: part of a script's name
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, failed = [];
const STOPS = { 'maplibre-gl.js': /The map library could not load/, 'world-map.js': /The map could not be loaded/ };
// what the line over the map names; the scripts not here take only an extra with them
const NAMED = { 'pmtiles.js': 'Power lines, power plants', 'outages-now.js': 'Power outages now', 'outages-large.js': 'Large outages in Europe', 'outage-history.js': 'How often the power goes out',
  'world-map-sim.js': 'the Simulated map', 'world-map-find.js': 'the Simulated map', 'world-map-real.js': 'the Simulated map', 'world-map-result.js': 'the Simulated map' };
const BOTH = 'together';
(async () => {
  const html = await (await fetch(base + 'map.html')).text(), all = html.split('<script').slice(1).filter(x => x.split('>')[0].includes('src="')).map(x => x.split('src="')[1].split('"')[0].split('?')[0]);
  assert.ok(all.length >= 16, 'the scripts were read from map.html'); for (const n of [...Object.keys(STOPS), ...Object.keys(NAMED)]) assert.ok(all.some(f => f.endsWith('/' + n) || f === n), n + ' is on the page');
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const open = async (file, url, size) => {
    const c = await browser.newContext({ viewport: { width: size[0], height: size[1] }, isMobile: size[0] < 760, hasTouch: size[0] < 760, reducedMotion: 'reduce' }), p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e) + String(e.stack).slice(0, 300))); let lost = 0;
    await p.route(u => file && (u.origin + u.pathname).endsWith('/' + file.split('/').pop()), r => { lost++; return r.abort(); }); await p.goto(base + url, { waitUntil: 'domcontentloaded' }); if (file) assert.equal(lost, 1, 'the script was asked for and lost'); return p;
  };
  const layer = (p, id) => p.waitForFunction(id => window.__wm && window.__wm.getLayer && !!window.__wm.getLayer(id), id, { timeout: 40000 }), line = p => p.locator('#wmLost').innerText(), pick = (p, sel) => p.evaluate(sel => document.querySelector(sel).click(), sel);
  const clean = p => assert.deepEqual(p.errors, []);
  const tryOne = async (file, size) => {
    const name = file.split('/').pop(), at = `${name || 'nothing lost'} ${size[0]}`;
    try {
      if (STOPS[name]) { const p = await open(file, 'map.html', size); await p.waitForFunction(() => /could not/.test(document.querySelector('#wmStatus').textContent), null, { timeout: 20000 }); assert.match(await p.locator('#wmStatus').innerText(), STOPS[name]); assert.match(await p.locator('#wmLayers').evaluate(e => e.textContent), /Load the page again/); clean(p); await p.context().close(); console.log('PASS', at); return; }
      const p = await open(file, 'map.html?layers=refineries,dams,outages,large,cuthistory#map=5/52/4', size);
      await layer(p, 'refineries'); await p.waitForFunction(() => document.querySelectorAll('#wmLayers [data-on]').length > 0 && !document.querySelector('#wmStatus').textContent, null, { timeout: 40000 }); await p.waitForTimeout(400);
      if (NAMED[name]) { assert.ok((await line(p)).includes(NAMED[name]), 'the line names it: ' + await line(p)); assert.equal(await p.locator('#wmLost button').innerText(), 'Load the page again'); } else assert.equal(await line(p), '');
      if (shots && NAMED[name]) await p.screenshot({ path: `${shots}/${name}-${size[0]}.png` });
      // the page goes on working: another base, a layer's details, a ready-made set
      await pick(p, '[data-base=relief]'); await p.waitForFunction(() => window.__wm.getLayer('refineries') && document.querySelector('[data-base=relief]').getAttribute('aria-pressed') === 'true', null, { timeout: 30000 });
      const spot = await (await p.waitForFunction(() => { const m = window.__wm, b = m.getContainer().getBoundingClientRect(); if (!m.getLayer('refineries') || !m.areTilesLoaded() || m.isMoving()) return null; for (const f of m.queryRenderedFeatures({ layers: ['refineries'] })) { const q = m.project(f.geometry.coordinates), x = q.x + b.left, y = q.y + b.top; if (document.elementFromPoint(x, y) === m.getCanvas()) return { x, y }; } return null; }, null, { timeout: 40000 })).jsonValue();
      await p.evaluate(() => new Promise(done => { window.__wm.once('idle', done); window.__wm.triggerRepaint(); setTimeout(done, 15000); }));      // a press while the new base still comes in is test_map_press_browser's matter
      await p.mouse.click(spot.x, spot.y); await p.locator('#wmInfo .wm-x').waitFor({ timeout: 15000 }); await pick(p, '#wmInfo .wm-x'); assert.ok(await p.locator('#wmInfo').isHidden()); await pick(p, '[data-view=oil]'); await layer(p, 'pipes'); clean(p); await p.context().close();
      const s = await open(file, 'map.html?map=simulated', size), sim = NAMED[name] === 'the Simulated map';
      if (sim) { await s.waitForFunction(() => document.querySelector('#wmLost').textContent.includes('the Simulated map'), null, { timeout: 40000 }); assert.ok(await s.locator('[data-mode=sim]').isDisabled()); } else { await layer(s, 'sim-dot'); assert.ok(await s.evaluate(() => NordlSim.on)); }
      clean(s); await s.context().close(); console.log('PASS', at);
    } catch (e) { failed.push(at); console.error('FAIL', at, String(e.message).slice(0, 500)); }
  };
  // the line about the lost script and the satellite note are both there, and neither lies on the other, the credits or the zoom buttons, whatever the note says.
  // The pictures are made here: nothing is asked of EOX or NASA
  const together = async (_, size) => {
    const at = `the line and the satellite note ${size[0]}`, dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    try {
      const p = await open('outage-history.js', 'map.html?layers=refineries#map=9/52/5', size); for (const host of ['**/gibs.earthdata.nasa.gov/**', '**/*eox.at/**']) await p.route(host, r => r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: dot }));
      await layer(p, 'refineries'); await p.waitForFunction(() => document.querySelector('[data-reset]')); await pick(p, '[data-base=satellite]'); await layer(p, 's2');
      for (const [zoom, words] of [[9, '^Satellite pictures from 2016$'], [15, 'coarse this close'], [17, 'No satellite picture this close'], [9, '^Satellite pictures from 2016$']]) {
        await p.evaluate(z => window.__wm.jumpTo({ center: [5, 52], zoom: z }), zoom);
        const look = () => p.evaluate(() => { const box = q => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility !== 'hidden' ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null; };
          return { says: document.querySelector('#wmSat span').textContent, line: box('#wmLost .wm-lostnote'), note: box('#wmSat'), credits: box('.maplibregl-ctrl-attrib'), zoom: box('.maplibregl-ctrl-group'), bars: box('.wm-base'), screen: [0, 0, innerWidth, innerHeight] }; });
        const apart = (a, b) => Math.min(a[2], b[2]) <= Math.max(a[0], b[0]) || Math.min(a[3], b[3]) <= Math.max(a[1], b[1]), good = s => s.line && s.note && new RegExp(words).test(s.says) && [[s.line, s.note], [s.line, s.credits], [s.line, s.zoom], [s.line, s.bars], [s.note, s.credits], [s.note, s.zoom]].every(([a, b]) => apart(a, b)) && s.line[1] >= 0 && s.line[2] <= s.screen[2];
        let s = await look(); for (let n = 0; n < 60 && !good(s); n++) { await p.waitForTimeout(250); s = await look(); } assert.ok(good(s), `zoom ${zoom}: ${JSON.stringify(s)}`); if (shots) await p.screenshot({ path: `${shots}/together-${size[0]}-${zoom}.png` });
      }
      clean(p); await p.context().close(); console.log('PASS', at);
    } catch (e) { failed.push(at); console.error('FAIL', at, String(e.message).slice(0, 700)); }
  };
  try {
    const jobs = ['', ...all].filter(f => !process.env.ONLY || f.includes(process.env.ONLY)).map(f => [f, [1200, 800]]); if (!process.env.ONLY) jobs.push(...all.filter(f => ['outage-history.js', 'world-map-real.js', 'world-map.js'].includes(f)).map(f => [f, [390, 844]]));
    if (!process.env.ONLY || process.env.ONLY === BOTH) jobs.push([BOTH, [390, 844]], [BOTH, [1200, 800]]);
    const worker = async () => { while (jobs.length) { const [file, size] = jobs.shift(); await (file === BOTH ? together : tryOne)(file, size); } }; await Promise.all([worker(), worker()]);
  } finally { await browser.close(); }
  if (failed.length) process.exit(1); console.log('Every script of the map lost in turn: the map stands, and says what is missing');
})().catch(e => { console.error(e); process.exit(1); });
