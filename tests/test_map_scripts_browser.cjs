// Every script that map.html loads is lost in turn, on the Map and on the Simulated map. The map must stand with its layers, its list and its details, and say what is
// missing where a layer or the Simulated map went with the script. Without the map library or world-map.js there is no map, and the page says so.
// The scripts are read from map.html, so a new one is tried too. ENERGY_TEST_URL: the built site; SHOTS: a folder for pictures; ONLY: part of a script's name
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, failed = [];
const STOPS = { 'maplibre-gl.js': /The map library could not load/, 'world-map.js': /The map could not be loaded/ };
// what the line over the map names; the scripts not here take only an extra with them
const NAMED = { 'pmtiles.js': 'Power lines, power plants', 'outages-now.js': 'Power outages now', 'outages-large.js': 'Large outages in Europe', 'outage-history.js': 'How often the power goes out',
  'world-map-sim.js': 'the Simulated map', 'world-map-find.js': 'the Simulated map', 'world-map-real.js': 'the Simulated map', 'world-map-result.js': 'the Simulated map' };
(async () => {
  const html = await (await fetch(base + 'map.html')).text(), all = html.split('<script').slice(1).filter(x => x.split('>')[0].includes('src="')).map(x => x.split('src="')[1].split('"')[0].split('?')[0]);
  assert.ok(all.length >= 16, 'the scripts were read from map.html'); for (const n of [...Object.keys(STOPS), ...Object.keys(NAMED)]) assert.ok(all.some(f => f.endsWith('/' + n) || f === n), n + ' is on the page');
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const open = async (file, url, size) => {
    const c = await browser.newContext({ viewport: { width: size[0], height: size[1] }, isMobile: size[0] < 760, hasTouch: size[0] < 760, reducedMotion: 'reduce' }), p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e) + String(e.stack).slice(0, 300))); let lost = 0;
    await p.route(u => file && (u.origin + u.pathname).endsWith('/' + file.split('/').pop()), r => { lost++; return r.abort(); }); await p.goto(base + url, { waitUntil: 'domcontentloaded' }); if (file) assert.equal(lost, 1, 'the script was asked for and lost'); return p;
  };
  const layer = (p, id) => p.waitForFunction(id => window.__wm && window.__wm.getLayer && !!window.__wm.getLayer(id), id, { timeout: 40000 }), line = p => p.locator('#wmLost').innerText(), pick = (p, sel) => p.evaluate(sel => document.querySelector(sel).click(), sel);
  // world-map-sim.js itself stops when a script it leans on is lost: that error is its own, and the page goes on
  const clean = (p, name) => assert.deepEqual(p.errors.filter(e => !(name === 'world-map-result.js' && e.includes('world-map-sim.js'))), []);
  const tryOne = async (file, size) => {
    const name = file.split('/').pop(), at = `${name || 'nothing lost'} ${size[0]}`;
    try {
      if (STOPS[name]) { const p = await open(file, 'map.html', size); await p.waitForFunction(() => /could not/.test(document.querySelector('#wmStatus').textContent), null, { timeout: 20000 }); assert.match(await p.locator('#wmStatus').innerText(), STOPS[name]); assert.match(await p.locator('#wmLayers').evaluate(e => e.textContent), /Load the page again/); clean(p, name); await p.context().close(); console.log('PASS', at); return; }
      const p = await open(file, 'map.html?layers=refineries,dams,outages,large,cuthistory#map=5/52/4', size);
      await layer(p, 'refineries'); await p.waitForFunction(() => document.querySelectorAll('#wmLayers [data-on]').length > 0 && !document.querySelector('#wmStatus').textContent, null, { timeout: 40000 }); await p.waitForTimeout(400);
      if (NAMED[name]) { assert.ok((await line(p)).includes(NAMED[name]), 'the line names it: ' + await line(p)); assert.equal(await p.locator('#wmLost button').innerText(), 'Load the page again'); } else assert.equal(await line(p), '');
      if (shots && NAMED[name]) await p.screenshot({ path: `${shots}/${name}-${size[0]}.png` });
      // the page goes on working: another base, a layer's details, a ready-made set
      await pick(p, '[data-base=relief]'); await p.waitForFunction(() => window.__wm.getLayer('refineries') && document.querySelector('[data-base=relief]').getAttribute('aria-pressed') === 'true', null, { timeout: 30000 });
      const spot = await (await p.waitForFunction(() => { const m = window.__wm, b = m.getContainer().getBoundingClientRect(); if (!m.getLayer('refineries') || !m.areTilesLoaded() || m.isMoving()) return null; for (const f of m.queryRenderedFeatures({ layers: ['refineries'] })) { const q = m.project(f.geometry.coordinates), x = q.x + b.left, y = q.y + b.top; if (document.elementFromPoint(x, y) === m.getCanvas()) return { x, y }; } return null; }, null, { timeout: 40000 })).jsonValue();
      await p.evaluate(() => new Promise(done => { window.__wm.once('idle', done); window.__wm.triggerRepaint(); setTimeout(done, 15000); }));      // a press while the new base still comes in is test_map_press_browser's matter
      await p.mouse.click(spot.x, spot.y); await p.locator('#wmInfo .wm-x').waitFor({ timeout: 15000 }); await pick(p, '#wmInfo .wm-x'); assert.ok(await p.locator('#wmInfo').isHidden()); await pick(p, '[data-view=oil]'); await layer(p, 'pipes'); clean(p, name); await p.context().close();
      const s = await open(file, 'map.html?map=simulated', size), sim = NAMED[name] === 'the Simulated map';
      if (sim) { await s.waitForFunction(() => document.querySelector('#wmLost').textContent.includes('the Simulated map'), null, { timeout: 40000 }); assert.ok(await s.locator('[data-mode=sim]').isDisabled()); } else { await layer(s, 'sim-dot'); assert.ok(await s.evaluate(() => NordlSim.on)); }
      clean(s, name); await s.context().close(); console.log('PASS', at);
    } catch (e) { failed.push(at); console.error('FAIL', at, String(e.message).slice(0, 500)); }
  };
  try {
    const jobs = ['', ...all].filter(f => !process.env.ONLY || f.includes(process.env.ONLY)).map(f => [f, [1200, 800]]); if (!process.env.ONLY) jobs.push(...all.filter(f => ['outage-history.js', 'world-map-real.js', 'world-map.js'].includes(f)).map(f => [f, [390, 844]]));
    const worker = async () => { while (jobs.length) await tryOne(...jobs.shift()); }; await Promise.all([worker(), worker()]);
  } finally { await browser.close(); }
  if (failed.length) process.exit(1); console.log('Every script of the map lost in turn: the map stands, and says what is missing');
})().catch(e => { console.error(e); process.exit(1); });
