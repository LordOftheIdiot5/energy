// A phone on its side has no panels over the Simulated map, so a plan fills the map and a thing in view does not make the map slide. ENERGY_TEST_URL: the built site; WIDTH: only that width
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/';
const HALL = { id: 1, kind: 'datacentre', name: 'Hall', lon: 10.3, lat: 59.9, size: 100, turn: 0 }, YARD = { id: 2, kind: 'substation', name: 'Yard', lon: 10.9, lat: 60.0, size: 200, turn: 0 };
const LINE = { id: 1, type: 'line', a: { item: 1 }, b: { item: 2 }, via: [], kv: 132, circuits: 1 };

async function run(width, height, touch) {
  const wide = width === 1200, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.message)));
    await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
    const still = () => p.waitForFunction(() => !NordlSim.moving && !window.__wm.isMoving(), null, { timeout: 20000 });
    const size = () => p.evaluate(() => { const b = window.__wm.getCanvas(); return [b.clientWidth, b.clientHeight]; });
    const told = [];
    // 1. a plan with only a line opens with nothing beside the map: the line is shown whole, over a good part of it
    await p.evaluate(() => { const m = window.__wm, f = m.fitBounds.bind(m); window.pads = []; m.fitBounds = (b, o, e) => { window.pads.push(o.padding); return f(b, o, e); }; });
    await p.evaluate(links => NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [], links })), [{ id: 1, type: 'line', a: { at: [HALL.lon, HALL.lat], name: 'Alfa', kvs: [132] }, b: { at: [YARD.lon, YARD.lat], name: 'Beta', kvs: [132] }, via: [], kv: 132, circuits: 1 }]);
    await p.waitForFunction(() => window.pads.length, null, { timeout: 5000 }); await p.waitForTimeout(700); await still(); told.push(`room kept ${JSON.stringify(await p.evaluate(() => window.pads[0]))} on ${(await size()).join('x')}`);
    const span = await p.evaluate(at => { const m = window.__wm, [a, b] = at.map(x => m.project(x)), c = m.getCanvas(); return { x: Math.abs(a.x - b.x) / c.clientWidth, y: Math.abs(a.y - b.y) / c.clientHeight, inside: [a, b].every(q => q.x > 0 && q.y > 0 && q.x < c.clientWidth && q.y < c.clientHeight) }; }, [[HALL.lon, HALL.lat], [YARD.lon, YARD.lat]]);
    told.push(`the line takes ${Math.round(span.x * 100)}% of the width, ${Math.round(span.y * 100)}% of the height`); const small = !(span.inside && (wide || span.x > .3 || span.y > .3));
    await p.evaluate(([items, links]) => NordlSim.read(JSON.stringify({ schemaVersion: 1, items, links })), [[HALL, YARD], [LINE]]); await p.waitForTimeout(700); await still();
    // 2. "Where can it go?" shows the whole area with the same rule
    if (!await p.locator('#wmWhere').isVisible()) await p.locator('.wm-panel-toggle').first().click(); await p.locator('#wmWhere .wm-where > summary').click(); await p.evaluate(() => { window.pads.length = 0; }); await p.locator('[data-kind="turbine"]').click(); await p.waitForFunction(() => window.pads.length, null, { timeout: 40000 });
    const pad = await p.evaluate(() => window.pads[0]); told.push(`where ${JSON.stringify(pad)}`); if (wide) assert.equal(pad.left, 390); else assert.equal(pad, 20, 'no room kept for panels that are not there');
    await still(); await p.locator('[data-kind="turbine"]').click(); if (touch) await p.evaluate(() => document.body.classList.remove('wm-open')); await p.waitForTimeout(400);
    // 3. a thing placed well in view leaves the map where it is; one at the edge is brought in
    const slides = async (fx, fy) => { await p.evaluate(at => { NordlSim.deselect(); document.body.classList.remove('wm-open', 'wm-detail'); window.__wm.jumpTo({ center: at, zoom: 14, pitch: 0, bearing: 0 }); }, [HALL.lon, HALL.lat]); await p.waitForTimeout(500);
      const [w, h] = await size(), n = await p.evaluate(() => { document.querySelector('[data-pick]').click(); return NordlSim.items.length; }); await p.waitForTimeout(300);
      const box = await p.evaluate(() => { const r = window.__wm.getCanvas().getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }), at = await p.evaluate(() => JSON.stringify(window.__wm.getCenter())); await p.mouse.click(box[0] + box[2] * fx, box[1] + box[3] * fy);
      await p.waitForFunction(n => NordlSim.items.length === n + 1, n, { timeout: 5000 }); await p.waitForTimeout(700); await still(); return { after: (await size())[0], moved: at !== await p.evaluate(() => JSON.stringify(window.__wm.getCenter())), w, h }; };
    const near = await slides(wide ? .33 : .35, .5), low = await slides(.5, .7), edge = await slides(wide ? .9 : .04, .5); told.push(`map ${near.w}x${near.h}, ${near.after} wide with the details`, `slides at a third from the left ${near.moved}, at 70% down ${low.moved}, at the edge ${edge.moved}`);
    console.log(width, height, told.join('; '));
    assert.ok(!small, 'the whole line, not a small piece in the middle'); assert.equal(near.moved, false, 'a thing at a third from the left'); if (!wide) assert.equal(low.moved, false, 'a thing in the lower part of the map'); assert.equal(edge.moved, true, 'a thing at the edge is brought in'); assert.deepEqual(errors, []);
    console.log('PASS the Simulated map on its side', width, height);
  } finally { await browser.close(); }
}
(async () => { const only = Number(process.env.WIDTH) || 0, bad = []; for (const [w, h, t] of [[844, 390, true], [932, 430, true], [1200, 760, false]]) if (!only || only === w) await run(w, h, t).catch(e => { bad.push(w); console.error(w, e); }); if (bad.length) process.exit(1); })();
