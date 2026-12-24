// Names on the Simulated map: when things stand close together their names do not cover each other. The things stay drawn and can be pressed,
// the chosen one always has its name, and every name is back closer up. Uses the public build (ENERGY_TEST_URL).
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS, FAR = 5.7, NEAR = 8.3;
// three in a row: 30 pixels apart far out, where each name is wider than all of them together, and about 180 pixels apart close up
const at = (id, more) => ({ id, kind: 'datacentre', name: `Test place ${id}`, lon: 9.6 + id * .4, lat: 60.5, size: 100, turn: 0, ...more });
const BUILD = { schemaVersion: 2, items: [at(1), at(2, { kind: 'gas', closed: true, real: { of: 'plant', source: 'Test', date: '2026-01', was: { kind: 'gas', name: 'Test place 2', mw: 100 } } }), at(3)], links: [] };

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 400)));
    await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-label'), null, { timeout: 60000 });
    await p.evaluate(b => NordlSim.read(JSON.stringify(b)), BUILD); assert.equal((await p.evaluate(() => NordlSim.items)).length, 3);
    // the middle one in the open part of the map: on a phone the sheet takes the lower half when something is chosen; then wait until the names have been placed again
    const look = async zoom => {
      await p.waitForTimeout(500); await p.waitForFunction(() => !window.__wm.isMoving());
      await p.evaluate(([zoom, x, y]) => new Promise(done => { const m = window.__wm; m.jumpTo({ center: [10.4, 60.5], zoom, pitch: 0, bearing: 0 }); const q = m.project([10.4, 60.5]); m.panBy([q.x - x, q.y - y], { duration: 0 }); setTimeout(done, 1500); }), [zoom, phone ? 195 : 700, phone ? 270 : 350]);
    };
    const drawn = layer => p.evaluate(l => [...new Set(window.__wm.queryRenderedFeatures({ layers: [l] }).map(f => f.properties.id))].sort(), layer);
    const press = async id => { const q = await p.evaluate(id => { const m = window.__wm, i = NordlSim.items.find(x => x.id === id), q = m.project([i.lon, i.lat]), r = m.getCanvas().getBoundingClientRect(); return [q.x + r.x, q.y + r.y]; }, id); await (phone ? p.touchscreen.tap(...q) : p.mouse.click(...q)); await p.waitForFunction(id => document.querySelector(`.wm-row.sel [data-go="${id}"]`), id, { timeout: 10000 }); await p.waitForTimeout(1200); };
    const shot = async n => { if (shots) await p.screenshot({ path: `${shots}/labels_${n}_${width}.png` }); };

    await look(FAR); assert.deepEqual(await drawn('sim-dot'), [1, 2, 3], 'every thing is drawn'); await shot('far');
    assert.equal((await drawn('sim-label')).length, 1, 'far out there is room for one name');
    for (const id of [3, 1, 2]) { await look(FAR); await press(id); assert.deepEqual(await drawn('sim-label'), [id], 'the chosen one has its name'); assert.deepEqual(await drawn('sim-dot'), [1, 2, 3]); }
    await shot('chosen');
    await look(NEAR); assert.deepEqual(await drawn('sim-label'), [1, 2, 3], 'every name is back closer up'); await shot('near');
    await look(FAR); assert.deepEqual(await drawn('sim-label'), [2], 'and the chosen one keeps its name on the way out');
    assert.deepEqual(errors, []); console.log('PASS names on the simulated map', width);
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
