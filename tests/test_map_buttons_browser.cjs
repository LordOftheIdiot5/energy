// The zoom and compass buttons stay free of the details box, on the Map and on the Simulated map, with the credits folded and open.
// ENERGY_TEST_URL: the built site; SHOTS: a folder for pictures
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, failed = [];
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // the buttons a finger or mouse cannot hit, and how much of the details there is
  const look = p => p.evaluate(() => { const i = document.querySelector('#wmInfo').getBoundingClientRect(), all = [...document.querySelectorAll('.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group button')].filter(b => b.getBoundingClientRect().width);
    return { buttons: all.length, high: Math.round(i.height), covered: all.filter(b => { const r = b.getBoundingClientRect(); return ![[.5, .5], [.1, .1], [.9, .9]].every(([x, y]) => b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))); }).map(b => b.getAttribute('aria-label')) }; });
  const free = async (p, why, name) => { await p.waitForTimeout(500); const s = await look(p); if (shots) await p.screenshot({ path: `${shots}/${name}.png` }); assert.equal(s.buttons, 3, why + ': three buttons'); assert.deepEqual(s.covered, [], why + ': covered'); assert.ok(s.high >= 200, `${why}: only ${s.high} px of details`); };
  const credits = p => p.evaluate(() => { const l = document.querySelector('.maplibregl-ctrl-attrib'); if (!l.classList.contains('maplibregl-compact-show')) l.querySelector('.maplibregl-ctrl-attrib-button').click(); });
  const part = async (size, name, f) => { const c = await browser.newContext({ viewport: { width: size[0], height: size[1] }, isMobile: size[0] < 760, hasTouch: size[0] < 760, reducedMotion: 'reduce' }), p = await c.newPage(), errors = [], at = size.join('x') + ' ' + name; p.on('pageerror', e => errors.push(String(e)));
    try { await f(p, name.replaceAll(' ', '-') + '-' + size[0]); assert.deepEqual(errors, []); console.log('PASS', at); } catch (e) { failed.push(at); console.error('FAIL', at, String(e.message).slice(0, 400)); } await c.close(); };
  try {
    for (const size of [[1200, 760], [1440, 900], [390, 844]]) {
      await part(size, 'map', async (p, name) => {
        await p.goto(base + 'map.html?layers=refineries#map=6.5/51.6/4.6', { waitUntil: 'domcontentloaded' });
        const spot = await (await p.waitForFunction(() => { const m = window.__wm; if (!m || !m.getLayer || !m.getLayer('refineries') || !m.areTilesLoaded()) return null; const box = m.getContainer().getBoundingClientRect(); for (const f of m.queryRenderedFeatures({ layers: ['refineries'] })) { const q = m.project(f.geometry.coordinates), x = q.x + box.left, y = q.y + box.top; if (document.elementFromPoint(x, y) === m.getCanvas()) return { x, y }; } return null; }, null, { timeout: 60000 })).jsonValue();
        await p.mouse.click(spot.x, spot.y); await p.locator('#wmInfo .wm-x').waitFor();
        await free(p, 'details', name); await credits(p); await free(p, 'details and credits', name + '-credits');
      });
      await part(size, 'simulated map', async (p, name) => {
        await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
        await p.evaluate(() => { NordlSim.read(JSON.stringify({ schemaVersion: 2, items: [{ id: 1, kind: 'turbine', name: 'Test wind', lon: 9.5, lat: 60.5, size: 50, turn: 0 }], links: [] })); document.querySelector('#wmSim [data-go]').click(); });
        await p.locator('[data-result]').waitFor(); await p.waitForFunction(() => document.querySelector('#wmInfo').textContent.length > 600, null, { timeout: 60000 });      // the answer is in, so the box is as high as it gets
        await free(p, 'a thing chosen', name);
      });
    }
  } finally { await browser.close(); }
  if (failed.length) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
