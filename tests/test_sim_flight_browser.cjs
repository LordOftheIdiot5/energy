// Opening a plan or choosing a thing on the Simulated map flies there a moment later. A visitor who moves the map in that moment keeps it: the flight is dropped.
// Each movement comes in the same moment as the choice, so that it is always before the flight. ENERGY_TEST_URL: the built site; WIDTH: only that width
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/';
const HALL = { id: 1, kind: 'datacentre', name: 'Hall', lon: 10.3, lat: 59.9, size: 100, turn: 0 }, YARD = { id: 2, kind: 'substation', name: 'Yard', lon: 6.5, lat: 61.55, size: 200, turn: 0 }, AWAY = [15, 63];

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), lost = [];
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.message)));
    await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
    const plan = JSON.stringify({ schemaVersion: 1, items: [HALL, YARD], links: [] });
    /* first: 'open' the plan or 'choose' the hall in the list; then: what the visitor does in the same moment. Answers how far the middle of the map is from the hall and the yard, in degrees */
    const go = async (first, then) => {
      await p.evaluate(t => { NordlSim.deselect(); NordlSim.read(t); }, plan); await p.waitForTimeout(1500); await p.evaluate(at => window.__wm.jumpTo({ center: at, zoom: 6, pitch: 0, bearing: 0 }), AWAY); await p.waitForTimeout(500);
      const moved = await p.evaluate(([t, first, then]) => {
        const m = window.__wm, box = m.getCanvas(), r = box.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, o = { bubbles: true, cancelable: true, view: window }, say = (C, k, more, at = box) => at.dispatchEvent(new C(k, { ...o, ...more })), view = () => JSON.stringify([m.getCenter(), m.getZoom(), m.getPitch()]);
        window.before = view(); if (first === 'open') NordlSim.read(t); else document.querySelector('[data-go="1"]').click();
        if (then === 'wheel') say(WheelEvent, 'wheel', { deltaY: -200, clientX: x, clientY: y });
        if (then === 'drag') { const at = d => ({ clientX: x + d, clientY: y, button: 0, buttons: 1 }); say(PointerEvent, 'pointerdown', at(0)); say(MouseEvent, 'mousedown', at(0)); for (const d of [10, 40, 80]) say(MouseEvent, 'mousemove', at(d), window.document); say(MouseEvent, 'mouseup', { ...at(80), buttons: 0 }, window.document); }
        if (then === 'pinch') { const f = d => [1, -1].map((s, i) => new Touch({ identifier: i + 1, target: box, clientX: x + s * d, clientY: y })), t = (k, d, up) => say(TouchEvent, k, { touches: up ? [] : f(d), targetTouches: up ? [] : f(d), changedTouches: f(d) }); t('touchstart', 40); t('touchmove', 70); t('touchmove', 110); t('touchend', 110, true); }
        if (then === 'key') { box.focus(); say(KeyboardEvent, 'keydown', { key: 'ArrowRight', keyCode: 39 }); }
        if (then === 'button') document.querySelector('.maplibregl-ctrl-zoom-in').click();
        if (then === 'fly') m.flyTo({ center: [14, 62.5], zoom: 7, essential: true, duration: 600 });      // what the search does with a name that was picked
        if (then === 'jump') m.jumpTo({ center: [14, 62.5], zoom: 7 });
        if (then === 'size') m.resize();
        if (then === 'other') document.querySelector('[data-go="2"]').click();
        return true;
      }, [plan, first, then]); assert.ok(moved);
      await p.waitForTimeout(1800); return p.evaluate(([a, b]) => { const c = window.__wm.getCenter(), far = q => Math.hypot(c.lng - q[0], c.lat - q[1]); return { hall: far(a), yard: far(b), moved: JSON.stringify([c, window.__wm.getZoom(), window.__wm.getPitch()]) !== window.before }; }, [[HALL.lon, HALL.lat], [YARD.lon, YARD.lat]]);
    };
    // 1. every way to move the map; all are tried before the test ends, so that a failure names each
    for (const first of phone ? ['open'] : ['open', 'choose']) for (const then of phone ? ['pinch', 'fly', 'jump'] : ['wheel', 'drag', 'key', 'button', 'fly', 'jump']) { const s = await go(first, then); if (s.hall < 1) lost.push(`${first}, ${then}: taken to the hall`); else if (!s.moved) lost.push(`${first}, ${then}: the visitor's own movement did nothing`); }
    assert.deepEqual(lost, [], 'the map stays with the visitor');
    // 2. nobody moved it: the flight comes, also when the map gets a new size meanwhile, as when the details open on a phone; of two choices the last one counts
    for (const first of ['open', 'choose']) for (const then of ['', 'size']) { const s = await go(first, then); assert.ok(s.hall < .1, `${first} ${then}: flies to the hall (${s.hall})`); }
    { const s = await go('choose', 'other'); assert.ok(s.yard < .1, `the last choice (${s.yard})`); }
    // 3. the same while a flight is under way, with movement on: the next choice is still flown to
    { await p.emulateMedia({ reducedMotion: 'no-preference' }); await p.evaluate(() => document.querySelector('[data-go="1"]').click()); await p.waitForFunction(() => window.__wm.isMoving(), null, { timeout: 5000 }); await p.evaluate(() => document.querySelector('[data-go="2"]').click()); await p.waitForTimeout(400);
      await p.waitForFunction(at => { const c = window.__wm.getCenter(); return !window.__wm.isMoving() && Math.hypot(c.lng - at[0], c.lat - at[1]) < .1; }, [YARD.lon, YARD.lat], { timeout: 20000 }); }
    assert.deepEqual(errors, []); console.log('PASS the map stays where the visitor moved it', width);
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
