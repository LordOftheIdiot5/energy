// A press on the infrastructure map at the instant a layer gets new figures: MapLibre's own error for a moment, and the press must still open the card, at the place that was pressed.
// ENERGY_TEST_URL: the built site
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/';
async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.message)));
    // the tiles answer browsers on energy.nordl.dev only, so the test fetches the same published tiles itself
    await p.route('https://tiles.nordl.dev/**', async r => { const res = await r.fetch(); await r.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Length,Content-Range,ETag,Accept-Ranges' } }); });
    await p.goto(base + 'map.html?layers=plants#map=9/59.9/10.7', { waitUntil: 'domcontentloaded' });
    const found = () => p.waitForFunction(() => { const m = window.__wm; if (!m || !m.getStyle) return null; let l; try { l = m.getStyle().layers.filter(l => l.type === 'circle' && l.id.startsWith('plants')).map(l => l.id); } catch { return null; } if (!l.length) return null;
      const f = m.queryRenderedFeatures({ layers: l }).filter(f => f.geometry.type === 'Point' && f.properties.name); return f.length ? f[0].geometry.coordinates : null; }, null, { timeout: 60000 }).then(h => h.jsonValue());
    const spot = await found();
    const aim = async () => { await p.evaluate(at => window.__wm.jumpTo({ center: at, zoom: 11, pitch: 0 }), spot); await p.waitForTimeout(1500); await p.evaluate(() => { const x = document.querySelector('#wmInfo .wm-x'); if (x && !document.querySelector('#wmInfo').hidden) x.click(); }); return p.evaluate(at => { const m = window.__wm, q = m.project(at), r = m.getCanvas().getBoundingClientRect(); return [q.x + r.left, q.y + r.top]; }, spot); };
    await p.evaluate(() => { const m = window.__wm, ask = m.queryRenderedFeatures.bind(m); window.swap = { ms: 0, until: 0, asked: 0, push: 0 };
      m.queryRenderedFeatures = (g, o) => { if (performance.now() < window.swap.until) { window.swap.asked++; throw new Error('feature index out of bounds'); } return ask(g, o); };
      m.getCanvasContainer().addEventListener('click', () => { window.swap.until = performance.now() + window.swap.ms; if (window.swap.push) { const k = window.swap.push; window.swap.push = 0; setTimeout(() => m.panBy([k, 0], { duration: 0 }), 20); } }, true); });
    const press = async (ms, push = 0) => { const q = await aim(); await p.evaluate(([ms, push]) => Object.assign(window.swap, { ms, push, asked: 0 }), [ms, push]); await (phone ? p.touchscreen.tap(...q) : p.mouse.click(...q)); await p.waitForTimeout(900); return p.evaluate(() => [window.swap.asked, document.querySelector('#wmInfo').hidden ? '' : document.querySelector('#wmInfo').innerText.trim().slice(0, 80)]); };
    const [, card] = await press(0); assert.ok(card, 'a plain press opens the card');
    let r = await press(100); assert.ok(r[0] > 0, 'the swap was hit'); assert.equal(r[1], card, 'the press opens the card, although the map took in new figures just then');
    r = await press(100, 150); assert.ok(r[0] > 0); assert.equal(r[1], card, 'the place that was pressed, although the map has moved since');
    r = await press(6000); assert.equal(r[1], '', 'given up after a while'); await p.evaluate(() => { window.swap.until = 0; });
    if (!phone) { const q = await aim(); await p.evaluate(() => { window.swap.until = performance.now() + 500; }); await p.mouse.move(q[0] + 3, q[1]); await p.mouse.move(q[0], q[1]); await p.waitForTimeout(700); }
    assert.deepEqual(errors, [], 'no page errors'); console.log('PASS press on the map', width);
    await p.unrouteAll({ behavior: 'ignoreErrors' });
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
