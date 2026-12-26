// A press on the Simulated map while the map swaps its data: MapLibre then throws "feature index out of bounds" for a moment. The error is made here, so that
// it comes every time. Uses the public build (ENERGY_TEST_URL).
const assert = require('node:assert/strict'), { chromium } = require('playwright'), told = require('./map_report.cjs');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
const HALL = { id: 1, kind: 'datacentre', name: 'Hall', lon: 10.3, lat: 59.9, size: 100, turn: 0 }, YARD = { id: 2, kind: 'substation', name: 'Yard', lon: 10.5, lat: 59.95, size: 200, turn: 0 };

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.message))); told.files(p);
    await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot') && window.__wm.getLayer('real-here-line'), null, { timeout: 60000 });
    await told.listen(p);
    // from the first question on, the map fails for `ms`; only: for questions about these layers
    await p.evaluate(() => {
      const m = window.__wm, ask = m.queryRenderedFeatures.bind(m); window.__fail = null; window.__failed = 0;
      m.queryRenderedFeatures = (...a) => { const f = window.__fail, o = a[a.length - 1] || {}; if (f && (!f.only || (o.layers || []).some(l => l.startsWith(f.only)))) { f.from = f.from || performance.now(); if (performance.now() - f.from < f.ms) { window.__failed++; throw new Error(f.text); } } return ask(...a); };
    });
    const fail = (ms, only = '', text = 'feature index out of bounds') => p.evaluate(f => { window.__failed = 0; window.__fail = f; }, { ms, only, text }), failed = () => p.evaluate(() => window.__failed);
    const links = () => p.evaluate(() => NordlSim.links), click = s => p.locator(s).first().evaluate(b => b.click());
    const home = async (center = [10.4, 59.9], zoom = 9.5) => { await p.waitForFunction(() => !NordlSim.moving, null, { timeout: 10000 }); await p.evaluate(v => window.__wm.jumpTo(v), { center, zoom, pitch: 0, bearing: 0 }); await p.waitForFunction(([c]) => { const m = window.__wm; if (m.isMoving()) return false; if (window.__fail && window.__fail.ms) return true; const things = NordlSim.items.filter(i => Math.hypot(i.lon - c[0], i.lat - c[1]) < 1e-6); if (!things.length) return true; const q = m.project(c); return m.queryRenderedFeatures([[q.x - 8, q.y - 8], [q.x + 8, q.y + 8]], { layers: ['sim-dot'] }).length > 0; }, [center], { timeout: 10000 }); await p.waitForTimeout(300); };
    const press = async at => { const [x, y] = await p.evaluate(at => { const q = window.__wm.project(at), r = window.__wm.getCanvas().getBoundingClientRect(); return [q.x + r.left, q.y + r.top]; }, at); if (phone) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); };
    const read = d => p.evaluate(d => { NordlSim.deselect(); NordlSim.read(JSON.stringify({ schemaVersion: 1, ...d })); }, d);
    const start = async () => { await read({ items: [HALL, YARD], links: [] }); await home([HALL.lon, HALL.lat]); };

    // 1. a press on a thing opens it
    await start(); await fail(120); await press([HALL.lon, HALL.lat]); await p.waitForFunction(() => { const b = document.querySelector('#wmInfo'); return !b.hidden && /Data centre/i.test(b.textContent); }, null, { timeout: 5000 }); assert.ok(await failed() > 0, 'the error did come');

    // 2. while connecting, the press reaches the thing, and leaves no corner
    await click('[data-from="line"]'); await home([YARD.lon, YARD.lat]); await fail(120); await press([YARD.lon, YARD.lat]); await p.waitForFunction(() => NordlSim.links.length === 1, null, { timeout: 5000 }); let [l] = await links();
    assert.ok(await failed() > 0); assert.deepEqual([l.a, l.b, l.via], [{ item: 1 }, { item: 2 }, []]);

    // 3. the same for a real substation, whose layers alone fail
    await start(); await p.evaluate(() => { if (!NordlReal.on) document.querySelector('[data-real="show"]').click(); }); await told.waited(p, p.waitForFunction(() => NordlReal.view && NordlReal.view.station.length, null, { timeout: 30000 }));
    const s = await p.evaluate(() => { const v = NordlReal.view.station.filter(x => x.kvs[0] >= 100), far = x => Math.min(...NordlReal.view.station.concat(NordlReal.view.plant).filter(y => y !== x).map(y => Math.hypot(x.lon - y.lon, 2 * (x.lat - y.lat)))); const x = v.sort((a, b) => far(b) - far(a))[0]; return { title: NordlReal.title(x), at: [x.lon, x.lat] }; });
    await p.evaluate(() => document.querySelector('[data-go="1"]').click()); await click('[data-from="line"]'); await home(s.at, 11); await fail(120, 'real-here'); await press(s.at); await told.waited(p, p.waitForFunction(() => NordlSim.links.length === 1, null, { timeout: 5000 }), s.at); [l] = await links();
    assert.ok(await failed() > 0); assert.equal(l.b.name, s.title.slice(0, 60)); assert.deepEqual(l.via, []);

    // 4. an error that stays: no corner that nobody asked for, the visitor is told, and the next press works
    await start(); await p.evaluate(() => document.querySelector('[data-go="1"]').click()); await click('[data-from="line"]'); await home([YARD.lon, YARD.lat]); await fail(60000); await press([YARD.lon, YARD.lat]);
    await p.waitForFunction(() => /Press once more/.test(document.querySelector('#wmStatus').textContent), null, { timeout: 5000 }); assert.equal((await links()).length, 0); await fail(0); await p.waitForTimeout(400); await press([YARD.lon, YARD.lat]); await p.waitForFunction(() => NordlSim.links.length === 1, null, { timeout: 5000 }); assert.deepEqual((await links())[0].via, []);
    // an empty place is still a corner
    await start(); await p.evaluate(() => document.querySelector('[data-go="1"]').click()); await click('[data-from="line"]'); await home([10.42, 59.8], 12); await fail(120); await press([10.42, 59.8]); await p.waitForTimeout(600); await p.locator('#wmPlace select').selectOption('2'); [l] = await links(); assert.equal(l.via.length, 1); assert.ok(Math.hypot(l.via[0][0] - 10.42, l.via[0][1] - 59.8) < .002, JSON.stringify(l.via));

    // 5. the pointer and a drag: nothing found just then, no error on the page
    if (!phone) { await start(); await fail(60000); const [x, y] = await p.evaluate(at => { const q = window.__wm.project(at), r = window.__wm.getCanvas().getBoundingClientRect(); return [q.x + r.left, q.y + r.top]; }, [HALL.lon, HALL.lat]); await p.mouse.move(x, y); await p.mouse.move(x + 3, y); await p.mouse.down(); await p.mouse.up(); assert.ok(await failed() > 1); await fail(0); }

    // 6. "stands on land" is only said when the map could be read
    await start(); await fail(60000); await p.evaluate(() => { NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [{ id: 1, kind: 'offshore', name: 'Sea wind', lon: 10.9, lat: 60.3, size: 100, turn: 0 }], links: [] })); }); await home([10.9, 60.3], 11); await p.evaluate(() => document.querySelector('[data-go="1"]').click());
    const idle = () => p.evaluate(() => { window.__wm.fire('idle'); }); await idle(); await p.waitForFunction(() => window.__failed > 0, null, { timeout: 15000 }); assert.ok(await p.locator('[data-ground]').isHidden(), 'nothing is claimed'); await fail(0); await idle(); await p.waitForFunction(() => { const e = document.querySelector('[data-ground]'); return e && !e.hidden && /stands on land/.test(e.textContent); }, null, { timeout: 15000 });
    assert.deepEqual(errors, [], 'no error reached the page');

    // 7. any other error is not hidden
    await start(); await fail(100, '', 'something else'); await press([HALL.lon, HALL.lat]); await p.waitForTimeout(500); assert.ok(errors.length && errors.every(t => /something else/.test(t)), JSON.stringify(errors));
    console.log('PASS a press while the map swaps its data', width);
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
