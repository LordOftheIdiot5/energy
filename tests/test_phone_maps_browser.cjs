// Both maps on two phones (Pixel 412 x 732, Samsung 360 x 640), upright and on their side: nothing lies under the figures or the list, the whole globe or region is
// in view, a finger can hit the buttons, the credits fold, lost graphics are told and come back, and the satellite picture says where it is coarse.
// Run against the public build with ENERGY_TEST_URL. The parts are tried one by one, and all that failed is told at the end.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', failed = [];
const PHONES = { pixel: [412, 732, 2.625], samsung: [360, 640, 3] };
const part = async (name, f) => { try { await f(); } catch (e) { failed.push(name + ': ' + String(e.message).slice(0, 300)); } };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // what lies where: the map, the parts on it, and whether a finger on a button hits that button
  const look = p => p.evaluate(() => { const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }, map = document.querySelector('.maplibregl-map'), shown = s => [...document.querySelectorAll(s)].filter(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width && r.height && c.visibility !== 'hidden' && +c.opacity > 0; });
    const hit = e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return !!t && (t === e || e.contains(t)); }, buttons = shown('.maplibregl-ctrl-group button, .maplibregl-ctrl-attrib-button');
    return { map: box(map), canvas: box(map.querySelector('canvas')), over: shown('.pm-panel, .pm-top, .wm-panel, .wm-info').map(e => [e.className.split(' ')[0], ...box(e)]), missed: buttons.filter(e => !hit(e)).map(e => e.getAttribute('aria-label')), buttons: buttons.length,
      small: shown('.maplibregl-ctrl-group button, .pm-btn, .pm-regions a, .wm-chip, .wm-mode button, .wm-panel-toggle').filter(e => e.getBoundingClientRect().height < 38 || e.getBoundingClientRect().width < 36).map(e => e.textContent || e.getAttribute('aria-label')), sideways: document.documentElement.scrollWidth > innerWidth }; });
  const free = (s, why) => { for (const [n, l, t, r, b] of s.over) assert.ok(Math.min(r, s.map[2]) - Math.max(l, s.map[0]) <= 1 || Math.min(b, s.map[3]) - Math.max(t, s.map[1]) <= 1, `${why}: ${n} [${[l, t, r, b]}] lies on the map [${s.map}]`);
    assert.deepEqual(s.canvas, s.map, why + ': the drawn map is as large as its room'); assert.ok(s.buttons >= 1 && !s.missed.length, `${why}: covered buttons ${s.missed}`); assert.equal(s.sideways, false, why + ': no scrolling sideways'); };
  // the globe is whole: its middle is on the map's surface, and nowhere at the edge of the map
  const whole = (p, key) => p.evaluate(key => { const m = window.__pm, w = m.getContainer().clientWidth, h = m.getContainer().clientHeight;
    if (key === 'world') { const on = (x, y) => m.transform.isPointOnMapSurface({ x, y }), edge = []; for (let k = 0; k <= 20; k++) edge.push([w * k / 20, 1], [w * k / 20, h - 1], [1, h * k / 20], [w - 1, h * k / 20]); return on(w / 2, h / 2) && !edge.some(q => on(...q)) && on(w / 2, h / 2 - Math.min(w, h) * .4); }
    return [[-10, 36], [30, 70], [-10, 70], [30, 36]].every(c => { const q = m.project(c); return q.x >= 0 && q.y >= 0 && q.x <= w && q.y <= h; }); }, key);
  // a slow machine lays the page out later: wait until the drawn map fills its room (at most 15 seconds), then a moment for the fit
  const settle = async p => { await p.waitForTimeout(600); await p.waitForFunction(() => { const c = document.querySelector('.maplibregl-canvas'), m = document.querySelector('.maplibregl-map'); if (!c || !m) return true; const a = c.getBoundingClientRect(), b = m.getBoundingClientRect(); return b.height > 0 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1; }, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300); }, lose = p => p.evaluate(() => { const c = document.querySelector('.maplibregl-canvas'); window.__lost = (c.getContext('webgl2') || c.getContext('webgl')).getExtension('WEBGL_lose_context'); window.__lost.loseContext(); });
  const phone = async ([w, h, d]) => { const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: d, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }), p = await c.newPage(); p.errors = []; await p.route('**/tiles.maps.eox.at/**', r => r.abort()); p.on('pageerror', e => p.errors.push(String(e))); p.done = async () => { assert.deepEqual(p.errors, []); await c.close(); }; return p; };
  try {
    for (const [name, size] of Object.entries(PHONES)) {
      const [w, h] = size;
      for (const key of ['world', 'europe']) await part(`power map, ${name}, ${key}`, async () => {
        const p = await phone(size); await p.goto(base + 'power-map.html?old=1&region=' + key, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelectorAll('#pmKpis > div').length >= 3 && document.querySelector('.maplibregl-canvas'), null, { timeout: 60000 }); await settle(p);
        let s = await look(p); free(s, 'at the start'); assert.deepEqual(s.small, [], 'large enough for a finger'); assert.ok(s.map[3] - s.map[1] > h * .55, 'the map has most of the screen'); await p.waitForFunction(() => window.__pm.style && window.__pm.style._loaded, null, { timeout: 40000 }); await settle(p); assert.ok(await whole(p, key), 'the whole is in view');
        assert.ok((await p.locator('#pmPanel').innerText()).includes('power map'), 'the title can be read'); const main = await p.locator('#pmKpis .pm-main').count(); assert.equal(await p.locator('#pmKpis > div:visible').count(), main); assert.ok(main > 0 && main <= 2);
        // figures open, phone turned with them open, folded, turned back, address bar gone and back
        const step = async (why, f) => { await f(); await settle(p); free(await look(p), why); assert.ok(await whole(p, key), why + ': the whole is in view'); };
        await step('figures open', () => p.locator('.pm-panel-toggle').tap()); assert.equal(await p.locator('.pm-panel-toggle').getAttribute('aria-expanded'), 'true'); assert.ok(await p.locator('#pmLayers').isVisible());
        await step('turned', () => p.setViewportSize({ width: h, height: w })); await step('folded', () => p.locator('.pm-panel-toggle').tap()); await step('turned back', () => p.setViewportSize({ width: w, height: h }));
        await step('the address bar is gone', () => p.setViewportSize({ width: w, height: h + 56 })); await step('and back', () => p.setViewportSize({ width: w, height: h }));
        // the credits: there at first, folded by the touches above, back with the i button
        const credits = () => p.evaluate(() => document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show')); if (key === 'world') { await p.locator('.maplibregl-canvas').tap({ position: { x: 8, y: 8 } }); assert.equal(await credits(), false, 'folded at a touch'); await p.locator('.maplibregl-ctrl-attrib-button').tap(); assert.equal(await credits(), true); assert.match(await p.locator('.maplibregl-ctrl-attrib-inner').innerText(), /OpenStreetMap/); }
        // a map the visitor has moved keeps its place
        await p.locator('.maplibregl-ctrl-zoom-in').tap(); await settle(p); const zoom = await p.evaluate(() => window.__pm.getZoom()); await p.locator('.pm-panel-toggle').tap(); await settle(p); assert.ok(Math.abs(await p.evaluate(() => window.__pm.getZoom()) - zoom) < .01, 'the place stays');
        if (name === 'pixel' && key === 'europe') { await p.waitForFunction(() => window.__pm.getLayer('countries'), null, { timeout: 40000 }); await lose(p); await p.locator('.map-lost').waitFor({ timeout: 8000 }); assert.ok(await p.locator('.map-lost button').isVisible()); await p.evaluate(() => window.__lost.restoreContext()); await p.locator('.map-lost').waitFor({ state: 'hidden', timeout: 8000 }); await p.waitForFunction(() => window.__pm.isStyleLoaded() && window.__pm.getLayer('countries') && window.__pm.getLayer('plants'), null, { timeout: 40000 }); }
        await p.done();
      });
      await part(`infrastructure map, ${name}`, async () => {
        const p = await phone(size); await p.goto(base + 'map.html?layers=grid,plants,flows,price#map=4/52/12', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__wm && window.__wm.getLayer('price') && window.__wm.getLayer('plants') && document.querySelector('[data-reset]'), null, { timeout: 60000 });
        assert.deepEqual((await look(p)).small, [], 'large enough for a finger');
        const list = () => p.locator('.wm-panel-toggle').tap(); await list(); await settle(p); free(await look(p), 'the list is open');
        await p.setViewportSize({ width: h, height: w }); await settle(p); const s = await look(p); free(s, 'turned, the list open'); assert.ok(s.map[2] - s.map[0] > h * .45 && s.map[3] - s.map[1] > w * .7, 'there is a map beside the list: ' + s.map);
        await list(); await settle(p); const t = await look(p); assert.deepEqual([t.map[0], t.map[2]], [0, h], 'the list is closed'); assert.deepEqual(t.missed, []); await p.setViewportSize({ width: w, height: h }); await settle(p);
        if (name === 'samsung') { await lose(p); await p.locator('.map-lost').waitFor({ timeout: 8000 }); await p.evaluate(() => window.__lost.restoreContext()); await p.locator('.map-lost').waitFor({ state: 'hidden', timeout: 8000 }); await p.waitForFunction(() => window.__wm.getLayer('price') && window.__wm.getLayer('plants'), null, { timeout: 40000 }); }
        // satellite: close up it says what it can show, and never draws one flat colour as if it were a picture
        const note = p.locator('#wmSat'), go = z => p.evaluate(z => { window.__wm.jumpTo({ center: [10.7, 59.9], zoom: z }); }, z), sat = () => p.evaluate(() => { const l = window.__wm.getLayer('sat'); return !!l && window.__wm.getZoom() < l.maxzoom; });
        await p.locator('[data-base=satellite]').tap(); await p.waitForFunction(() => window.__wm.getLayer('sat'), null, { timeout: 30000 }); await go(5); await settle(p); assert.ok(await note.isHidden()); assert.ok(await sat());
        await go(16); await settle(p); assert.match(await note.innerText(), /No satellite picture this close/); assert.equal(await sat(), false); assert.deepEqual((await look(p)).missed, [], 'the note covers no button');
        await note.locator('button').tap(); await p.waitForFunction(() => window.__wm.getLayer('sat') === undefined, null, { timeout: 30000 }); assert.ok(await note.isHidden()); assert.equal(await p.locator('[data-base=relief]').getAttribute('aria-pressed'), 'true');
        await p.done();
      });
    }
    assert.deepEqual(failed, []); console.log('Phones: both maps are whole and free, upright and turned; buttons can be hit; lost graphics are told and come back; the satellite picture says where it ends');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
