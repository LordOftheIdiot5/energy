// TEMPORARY: the waits for the real substations of two tests, repeated
const { chromium } = require('playwright'), told = require('./map_report.cjs'), base = process.env.ENERGY_TEST_URL;
async function line14(width, height) {
  const HALL = { id: 1, kind: 'datacentre', name: 'Hall', lon: 6.3, lat: 61.5, size: 100, turn: 0 }, YARD = { id: 2, kind: 'substation', name: 'Yard', lon: 6.5, lat: 61.55, size: 200, turn: 0 };
  const phone = false, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.message))); told.files(p);
    await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('real-here-line'), null, { timeout: 60000 });
    await told.listen(p);
    const rested = () => p.waitForFunction(() => !NordlSim.moving, null, { timeout: 10000 });
    const read = async () => { await p.evaluate(t => { NordlSim.deselect(); NordlSim.read(t); }, JSON.stringify({ schemaVersion: 1, items: [HALL, YARD], links: [] })); await rested(); };      // opening a plan flies to it: that comes first
    await read(); await p.evaluate(() => { window.__wm.jumpTo({ center: [10.4, 59.9], zoom: 9.5, pitch: 0 }); document.querySelector('[data-real="show"]').click(); }); await told.waited(p, p.waitForFunction(() => NordlReal.view && NordlReal.view.station.length, null, { timeout: 30000 }));
    console.log('  moves', JSON.stringify(await p.evaluate(() => [window.__told, NordlReal.view.station.length])));
  } finally { await browser.close(); }
}
async function line32(width, height) {
  const HALL = { id: 1, kind: 'datacentre', name: 'Hall', lon: 10.3, lat: 59.9, size: 100, turn: 0 }, YARD = { id: 2, kind: 'substation', name: 'Yard', lon: 10.5, lat: 59.95, size: 200, turn: 0 };
  const phone = false, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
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

    await start(); await p.evaluate(() => { if (!NordlReal.on) document.querySelector('[data-real="show"]').click(); }); await told.waited(p, p.waitForFunction(() => NordlReal.view && NordlReal.view.station.length, null, { timeout: 30000 }));
    console.log('  moves', JSON.stringify(await p.evaluate(() => [window.__told, NordlReal.view.station.length])));
  } finally { await browser.close(); }
}
(async () => { const count = {}; for (let n = 0; n < 15; n++) for (const [name, run] of [['line 14', line14], ['line 32', line32]]) { const t = Date.now(); let r = 'came'; await run(1200, 760).catch(e => { r = 'STAYED AWAY'; console.log(e.message.split('\n')[0]); }); count[`${name} ${r}`] = (count[`${name} ${r}`] || 0) + 1; console.log(n, name, r, Date.now() - t, 'ms', JSON.stringify(count)); } })();
