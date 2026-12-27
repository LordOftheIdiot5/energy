// Phones on their side, 844 x 390 and 932 x 430: both maps have one bar, the list or the details to the left of the map, and buttons a finger can hit.
// A low window with a mouse keeps the wide layout. And without map-lost.js the map still has its layers.
// ENERGY_TEST_URL: the built site; SHOTS: a folder for pictures; ONLY: a part's name
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, failed = [];
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const look = p => p.evaluate(() => {
    const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
    const shown = s => [...document.querySelectorAll(s)].filter(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width && r.height && c.visibility !== 'hidden' && +c.opacity > 0; });
    const hit = e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return !!t && (t === e || e.contains(t)); }, name = e => e.getAttribute('aria-label') || e.textContent.trim();
    const bars = shown('.wm-chip, .wm-mode button, .wm-panel-toggle, .wm-info .wm-x, .maplibregl-ctrl-group button, .maplibregl-ctrl-attrib-button');
    return { phone: matchMedia('(pointer: coarse)').matches, map: box(document.querySelector('.maplibregl-map')), canvas: box(document.querySelector('.maplibregl-canvas')), over: shown('.wm-top, .wm-base, .wm-panel, .wm-info').map(e => [e.className.split(' ')[0], ...box(e)]),
      covered: bars.filter(e => !hit(e)).map(name), zoom: shown('.maplibregl-ctrl-group button').length, sideways: document.documentElement.scrollWidth > innerWidth,
      small: bars.filter(e => !e.matches('.maplibregl-ctrl-attrib-button')).filter(e => e.getBoundingClientRect().height < 38 || e.getBoundingClientRect().width < 36).map(name) };
  });
  const free = async (p, why, name, half) => {
    await p.waitForTimeout(700); await p.waitForFunction(() => { const a = document.querySelector('.maplibregl-canvas').getBoundingClientRect(), b = document.querySelector('.maplibregl-map').getBoundingClientRect(); return Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1; }, null, { timeout: 15000 });
    const s = await look(p), [w, h] = [p.viewportSize().width, p.viewportSize().height]; if (shots) await p.screenshot({ path: `${shots}/${name}.png` });
    assert.ok(s.phone, 'this browser says it is for fingers'); assert.deepEqual(s.small, [], why + ': large enough for a finger'); assert.deepEqual(s.covered, [], why + ': covered'); assert.equal(s.sideways, false, why + ': no scrolling sideways');
    for (const [n, l, t, r, b] of s.over) { assert.ok(l >= 0 && r <= w && b <= h, `${why}: ${n} is on the screen`); assert.ok(Math.min(r, s.map[2]) - Math.max(l, s.map[0]) <= 1 || Math.min(b, s.map[3]) - Math.max(t, s.map[1]) <= 1, `${why}: ${n} [${[l, t, r, b]}] lies on the map [${s.map}]`); }
    assert.ok(s.map[2] - s.map[0] > w * (half ? .45 : .99) && s.map[3] - s.map[1] > h * .7, `${why}: room for the map [${s.map}]`); if (!half) assert.equal(s.zoom, 3, why + ': zoom and compass');
    if (half) { const box = s.over.find(o => o[0] === half); assert.ok(box && box[4] - box[2] > h * .7, `${why}: room for ${half}`); }
  };
  const part = async (name, size, f, touch = true) => { if (process.env.ONLY && !name.includes(process.env.ONLY)) return; const c = await browser.newContext({ viewport: { width: size[0], height: size[1] }, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
    try { await f(p, name.replaceAll(' ', '-')); assert.deepEqual(errors, []); console.log('PASS', name); } catch (e) { failed.push(name); console.error('FAIL', name, String(e.message).slice(0, 500)); } await c.close(); };
  const open = async p => { await p.goto(base + 'map.html?layers=refineries#map=6.5/51.6/4.6', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => { const m = window.__wm; return m && m.getLayer && m.getLayer('refineries') && m.areTilesLoaded() && document.querySelector('[data-reset]'); }, null, { timeout: 60000 }); };
  const list = p => p.locator('.wm-panel-toggle').click();
  try {
    for (const size of [[844, 390], [932, 430]]) {
      await part(`map ${size[0]}`, size, async (p, name) => {
        await open(p); await free(p, 'at the start', name); await list(p); await free(p, 'the list open', name + '-list', 'wm-panel'); await list(p); await free(p, 'the list closed', name + '-closed');
        const spot = await (await p.waitForFunction(() => { const m = window.__wm, box = m.getContainer().getBoundingClientRect(); for (const f of m.queryRenderedFeatures({ layers: ['refineries'] })) { const q = m.project(f.geometry.coordinates), x = q.x + box.left, y = q.y + box.top; if (document.elementFromPoint(x, y) === m.getCanvas()) return { x, y }; } return null; }, null, { timeout: 30000 })).jsonValue();
        await p.mouse.click(spot.x, spot.y); await p.locator('#wmInfo .wm-x').waitFor(); await free(p, 'the details open', name + '-details', 'wm-info');
      });
      await part(`simulated map ${size[0]}`, size, async (p, name) => {
        await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
        await p.evaluate(() => NordlSim.read(JSON.stringify({ schemaVersion: 2, items: [{ id: 1, kind: 'turbine', name: 'Test wind', lon: 9.5, lat: 60.5, size: 50, turn: 0 }], links: [] })));
        if (!await p.evaluate(() => document.body.classList.contains('wm-open'))) await list(p); await free(p, 'the list open', name + '-list', 'wm-panel');
        await p.evaluate(() => document.querySelector('#wmSim [data-go]').click()); await p.locator('[data-result]').waitFor(); await free(p, 'the details open', name + '-details', 'wm-info');
        const at = await p.evaluate(() => { const q = window.__wm.project([9.5, 60.5]), c = window.__wm.getContainer(); return q.x > 0 && q.y > 0 && q.x < c.clientWidth && q.y < c.clientHeight; }); assert.ok(at, 'the chosen thing is in view');
        await p.locator('#wmInfo .wm-x').click(); if (await p.evaluate(() => document.body.classList.contains('wm-open'))) await list(p); await free(p, 'nothing open', name + '-closed');
      });
    }
    await part('low window with a mouse', [932, 430], async p => { await open(p); const s = await look(p); assert.equal(s.phone, false); const menu = await p.evaluate(() => Math.round(document.querySelector('.nl-top').getBoundingClientRect().bottom)); assert.ok(menu > 0 && menu <= 64, 'the menu is low'); assert.deepEqual([s.map[0], s.map[1], s.map[2], s.map[3]], [0, menu, 932, 430], 'the map fills all under the menu, and lies under the panels'); assert.equal(s.over.find(o => o[0] === 'wm-panel')[1], 12, 'the list is open at the left'); }, false);
    await part('without map-lost.js', [390, 844], async p => { await p.route('**/map-lost.js*', r => r.abort()); await open(p); assert.equal(await p.evaluate(() => typeof window.NordlMapLost), 'undefined'); await p.locator('[data-base=relief]').click(); await p.waitForFunction(() => window.__wm.getLayer('refineries'), null, { timeout: 30000 }); });
  } finally { await browser.close(); }
  if (failed.length) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
