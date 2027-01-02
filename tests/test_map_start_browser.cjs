// OpenFreeMap refuses, hangs, or sends its style and no tiles: the map's own layers are drawn all the same, a line says the background is missing, and it comes back by itself.
// Every answer of OpenFreeMap is made here. Run against the public build with ENERGY_TEST_URL.
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, failed = [], cors = { 'access-control-allow-origin': '*' }, OFM = 'https://tiles.openfreemap.org/';
const STYLE = { version: 8, glyphs: OFM + 'fonts/{fontstack}/{range}.pbf', sources: { openmaptiles: { type: 'vector', url: OFM + 'planet' } }, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#111' } }, { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' }] };
const good = r => { const u = r.request().url(); return /styles/.test(u) ? r.fulfill({ headers: cors, json: STYLE }) : /planet$/.test(u) ? r.fulfill({ headers: cors, json: { tilejson: '3.0.0', tiles: [OFM + 't/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 } }) : r.fulfill({ headers: cors, contentType: 'application/x-protobuf', body: Buffer.alloc(0) }); };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const open = async (answer, width, at = 'map.html?layers=price#map=4/52/12') => { const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }); p.errors = []; p.asked = 0; p.answer = answer; p.on('pageerror', e => p.errors.push(String(e)));
    await p.route(OFM + '**', r => { if (/styles/.test(r.request().url())) p.asked++; return p.answer(r); }); await p.goto(base + at, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.__wm, null, { timeout: 40000 }); assert.equal(await p.evaluate(() => window.__wm.getLayer('nothing') || null), null, 'the map can be asked before its background is there');
    p.note = () => p.evaluate(() => { const n = document.querySelector('#wmSat'); return n.hidden ? '' : n.innerText.trim(); });
    p.prices = ms => p.waitForFunction(() => { const m = window.__wm; try { return m.getLayer('price') && m.queryRenderedFeatures({ layers: ['price'] }).length > 5; } catch { return false; } }, null, { timeout: ms, polling: 300 });
    p.end = async () => { assert.deepEqual(p.errors, []); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.close(); }; return p; };
  const part = async (name, f) => { const t = Date.now(); try { await f(); console.log('ok', name, Math.round((Date.now() - t) / 1000) + ' s'); } catch (e) { failed.push(name + ': ' + String(e.message).slice(0, 300)); } };
  const down = (name, answer, width) => part(name, async () => { const p = await open(answer, width); await p.prices(40000);
    await p.waitForFunction(() => window.__wm.getLayer('start-land'), null, { timeout: 20000 }); await p.waitForFunction(() => !document.querySelector('#wmSat').hidden, null, { timeout: 12000 }); assert.match(await p.note(), /^The background map did not load\. Simple outlines are shown; names and numbers/); assert.ok(!/satellite|relief/i.test(await p.note()));
    if (shots) { await p.waitForTimeout(800); await p.screenshot({ path: `${shots}/start-${name.split(' ')[0]}.png` }); }
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    // it answers again: the background comes by itself, the line goes, the layer stays
    p.answer = good; await p.waitForFunction(() => window.__wm.getLayer('water') && document.querySelector('#wmSat').hidden, null, { timeout: 60000 }); assert.equal(await p.evaluate(() => !!window.__wm.getLayer('start-land')), false); await p.prices(20000); await p.end(); });
  const credits = p => p.evaluate(() => { const a = document.querySelector('.maplibregl-ctrl-attrib'); return a.classList.contains('maplibregl-compact-show') && a.textContent.includes('OpenStreetMap'); });
  try {
    // a phone: the credits have their first seconds, then they fold and the line comes in their place
    await part('credits first on a phone', async () => { const p = await open(r => r.abort(), 390, 'map.html'); await p.waitForFunction(() => window.__wm.getLayer('start-land') && document.querySelector('.maplibregl-ctrl-attrib').textContent.includes('OpenStreetMap'), null, { timeout: 30000, polling: 100 });
      assert.ok(await credits(p), 'the credits are shown'); assert.equal(await p.note(), ''); await p.waitForTimeout(2000); assert.ok(await credits(p), 'they stay some seconds'); assert.equal(await p.note(), '');
      await p.waitForFunction(() => !document.querySelector('#wmSat').hidden, null, { timeout: 12000 }); assert.match(await p.note(), /^The background map did not load/); assert.equal(await credits(p), false);
      // details open: the map is low, the line steps aside and comes back
      const seen = () => p.locator('#wmSat').isVisible(); assert.ok(await seen()); await p.evaluate(() => document.body.classList.add('wm-detail')); assert.equal(await seen(), false); await p.evaluate(() => document.body.classList.remove('wm-detail')); assert.ok(await seen()); await p.end(); });
    await part('works', async () => { const p = await open(good, 1200); await p.prices(40000); await p.waitForTimeout(6500); assert.equal(await p.note(), ''); assert.equal(p.asked, 1, 'asked once'); assert.ok(await p.evaluate(() => !!window.__wm.getLayer('water') && !window.__wm.getLayer('start-land')));
      // another background that refuses: the one before stays, and Satellite, which needs no OpenFreeMap style, takes the line away
      p.answer = r => r.abort(); const press = b => p.evaluate(b => document.querySelector(`[data-base=${b}]`).click(), b); await press('relief'); await p.waitForFunction(() => !document.querySelector('#wmSat').hidden, null, { timeout: 15000 }); assert.match(await p.note(), /^The new background did not load yet/); assert.ok(await p.evaluate(() => !!window.__wm.getLayer('water')));
      await press('satellite'); await p.waitForFunction(() => window.__wm.getLayer('sat') && window.__wm.getLayer('price'), null, { timeout: 20000 }); assert.equal(await p.note(), ''); await p.end(); });
    await down('refused', r => r.abort(), 1200); await down('hangs', () => {}, 390);
    await down('tiles refused, style comes', r => /styles/.test(r.request().url()) ? good(r) : r.abort(), 1200);
  } finally { await browser.close(); }
  if (failed.length) { console.error('FAILED\n' + failed.join('\n')); process.exit(1); } console.log('PASS the map starts without its background');
})();
