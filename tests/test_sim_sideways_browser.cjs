// The Simulated map keeps room only for panels that lie over it: a phone on its side has none, a tablet and a narrow window have those that are open.
// So a plan fills the map, and a thing in view does not make the map slide. ENERGY_TEST_URL: the built site; WIDTH: only that width
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/';
const HALL = { id: 1, kind: 'datacentre', name: 'Hall', lon: 10.3, lat: 59.9, size: 100, turn: 0 }, YARD = { id: 2, kind: 'substation', name: 'Yard', lon: 10.9, lat: 60.0, size: 200, turn: 0 };
const LINE = { id: 1, type: 'line', a: { item: 1 }, b: { item: 2 }, via: [], kv: 132, circuits: 1 };

async function run(width, height, touch, closed) {
  const wide = width === 1200, tablet = !wide && height > 500, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.message)));
    await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
    const still = () => p.waitForFunction(() => !NordlSim.moving && !window.__wm.isMoving(), null, { timeout: 20000 });
    const size = () => p.evaluate(() => { const b = window.__wm.getCanvas(); return [b.clientWidth, b.clientHeight]; });
    const told = [], ways = []; if (closed) { await p.locator('.wm-panel-toggle').first().click(); await p.waitForTimeout(400); assert.ok(await p.evaluate(() => document.body.classList.contains('wm-closed'))); }
    const hidden = at => p.evaluate(at => { const m = window.__wm, c = m.getCanvas().getBoundingClientRect(), q = m.project(at), x = q.x + c.left, y = q.y + c.top; return ['#wmPanel', '#wmInfo'].filter(s => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return !e.hidden && getComputedStyle(e).opacity !== '0' && r.width && x > r.left && x < r.right && y > r.top && y < r.bottom; }).join(); }, at);
    // 1. a plan with only a line opens with nothing beside the map: the line is shown whole, over a good part of it
    await p.evaluate(() => { const m = window.__wm, f = m.fitBounds.bind(m); window.pads = []; m.fitBounds = (b, o, e) => { window.pads.push(o.padding); return f(b, o, e); }; });
    await p.evaluate(links => NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [], links })), [{ id: 1, type: 'line', a: { at: [HALL.lon, HALL.lat], name: 'Alfa', kvs: [132] }, b: { at: [YARD.lon, YARD.lat], name: 'Beta', kvs: [132] }, via: [], kv: 132, circuits: 1 }]);
    await p.waitForFunction(() => window.pads.length, null, { timeout: 5000 }); await p.waitForTimeout(700); await still(); told.push(`room kept ${JSON.stringify(await p.evaluate(() => window.pads[0]))} on ${(await size()).join('x')}`);
    const under = [await hidden([HALL.lon, HALL.lat]), await hidden([YARD.lon, YARD.lat])].join('');
    const span = await p.evaluate(at => { const m = window.__wm, [a, b] = at.map(x => m.project(x)), c = m.getCanvas(); return { x: Math.abs(a.x - b.x) / c.clientWidth, y: Math.abs(a.y - b.y) / c.clientHeight, inside: [a, b].every(q => q.x > 0 && q.y > 0 && q.x < c.clientWidth && q.y < c.clientHeight) }; }, [[HALL.lon, HALL.lat], [YARD.lon, YARD.lat]]);
    told.push(`the line takes ${Math.round(span.x * 100)}% of the width, ${Math.round(span.y * 100)}% of the height`); const small = !(span.inside && (wide || span.x > .3));
    await p.evaluate(([items, links]) => NordlSim.read(JSON.stringify({ schemaVersion: 1, items, links })), [[HALL, YARD], [LINE]]); await p.waitForTimeout(700); await still();
    if (!closed) {
    // 2. "Where can it go?" shows the whole area with the same rule
    if (!await p.locator('#wmWhere').isVisible()) await p.locator('.wm-panel-toggle').first().click(); await p.locator('#wmWhere .wm-where > summary').click(); await p.evaluate(() => { window.pads.length = 0; }); await p.locator('[data-kind="turbine"]').click(); await p.waitForFunction(() => window.pads.length, null, { timeout: 40000 });
    const pad = await p.evaluate(() => window.pads[0]); told.push(`where ${JSON.stringify(pad)}`); if (wide || tablet) assert.equal(pad.left, 390); else assert.equal(pad, 20, 'no room kept for panels that are not there');
    await still(); await p.locator('[data-kind="turbine"]').click(); if (touch) await p.evaluate(() => document.body.classList.remove('wm-open')); await p.waitForTimeout(400);
    }
    // 3. a thing placed well in view leaves the map where it is; one at the edge is brought in
    const slides = async (fx, fy) => { await p.evaluate(at => { NordlSim.deselect(); document.body.classList.remove('wm-open', 'wm-detail'); window.__wm.jumpTo({ center: at, zoom: 14, pitch: 0, bearing: 0 }); }, [HALL.lon, HALL.lat]); await p.waitForTimeout(500);
      const [w, h] = await size(), n = await p.evaluate(() => { document.querySelector('[data-pick]').click(); return NordlSim.items.length; }); await p.waitForTimeout(300);
      const box = await p.evaluate(() => { const r = window.__wm.getCanvas().getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }), at = await p.evaluate(() => JSON.stringify(window.__wm.getCenter())); await p.mouse.click(box[0] + box[2] * fx, box[1] + box[3] * fy);
      await p.waitForFunction(n => NordlSim.items.length === n + 1, n, { timeout: 5000 }); await p.waitForTimeout(700); await still(); const own = await p.evaluate(() => { const i = NordlSim.items[NordlSim.items.length - 1]; return [i.lon, i.lat]; }); return { covered: await hidden(own), after: (await size())[0], moved: at !== await p.evaluate(() => JSON.stringify(window.__wm.getCenter())), w, h }; };
    const near = await slides(wide ? .33 : tablet && !closed ? .52 : .35, .5), low = await slides(.5, .7), edge = await slides(wide || tablet ? .9 : .04, .5); told.push(`map ${near.w}x${near.h}, ${near.after} wide with the details`, `slides at a third from the left ${near.moved}, at 70% down ${low.moved}, at the edge ${edge.moved}`);
    // 4. on a tablet and in a narrow window: a line pressed in the list is seen whole between the list and its details, whatever its direction, and "Show all of it" shows the same
    if (tablet) for (const [way, a, b] of [['east-west', [10.3, 59.9], [10.9, 60.0]], ['north-south', [10.6, 59.7], [10.62, 60.05]], ['slanting', [10.2, 59.7], [10.7, 60.05]]]) {
      await p.evaluate(([a, b]) => NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [], links: [{ id: 1, type: 'line', a: { at: a, name: 'Alfa', kvs: [132] }, b: { at: b, name: 'Beta', kvs: [132] }, via: [], kv: 132, circuits: 1 }] })), [a, b]); await p.waitForTimeout(500); await still();
      const ends = async what => { await p.waitForTimeout(700); await still(); const drawn = await p.waitForFunction(at => { const m = window.__wm, q = at.map(x => m.project(x)); return q.every(q => m.queryRenderedFeatures([[q.x - 6, q.y - 6], [q.x + 6, q.y + 6]], { layers: ['sim-link'] }).length); }, [a, b], { timeout: 15000 }).then(() => true, () => false), r = await p.evaluate(at => { const m = window.__wm, c = m.getCanvas(), o = c.getBoundingClientRect(), q = at.map(x => m.project(x)); return { on: q.map(q => { const e = document.elementFromPoint(q.x + o.left, q.y + o.top); return e === c ? 'map' : e ? (e.closest('#wmInfo, #wmPanel') || e).id || String(e.className) : 'outside'; }), long: Math.round(Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y)) }; }, [a, b]); told.push(`${way}, ${what}: ${r.on.join('+')} ${r.long} px${drawn ? '' : ', NOT DRAWN'}`); return { ...r, drawn }; };
      const go = closed ? null : p.locator('[data-go="L1"]'); if (go) await go.click(); else await p.evaluate(() => document.querySelector('[data-go="L1"]').click()); assert.ok(await p.locator('#wmInfo').isVisible()); const one = await ends('from the list'); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/line_${way}_${width}${closed ? '_closed' : ''}.png` });
      await p.evaluate(() => window.__wm.jumpTo({ center: [10.75, 59.95], zoom: 12 })); await p.locator('[data-do="view"]').click(); const all = await ends('Show all of it');
      ways.push([way, one, all]);
    }
    console.log(width, height, closed ? 'panel closed' : '', told.join('; '));
    assert.equal(under, '', 'an end of the line under a panel'); for (const x of [near, low, edge]) assert.equal(x.covered, '', 'a placed thing under a panel');
    for (const [way, ...both] of ways) for (const r of both) { assert.deepEqual(r.on, ['map', 'map'], way + ': an end of the line is not seen'); assert.ok(r.drawn, way + ': the line is not drawn at both ends'); assert.ok(r.long > 40, way + ': too small'); }
    assert.ok(!small, 'the whole line, not a small piece in the middle'); assert.equal(near.moved, false, 'a thing at a third from the left'); if (!wide) assert.equal(low.moved, false, 'a thing in the lower part of the map'); assert.equal(edge.moved, true, 'a thing at the edge is brought in'); assert.deepEqual(errors, []);
    console.log('PASS room for panels on the Simulated map', width, height, closed ? 'panel closed' : '');
  } finally { await browser.close(); }
}
(async () => { const only = Number(process.env.WIDTH) || 0, bad = []; for (const [w, h, t, shut] of [[844, 390, true], [932, 430, true], [820, 1180, true], [820, 1180, true, true], [1024, 768, true], [1024, 768, true, true], [900, 700, false], [900, 700, false, true], [1200, 760, false]]) if (!only || only === w) await run(w, h, t, shut).catch(e => { bad.push(w); console.error(w, e); }); if (bad.length) process.exit(1); })();
