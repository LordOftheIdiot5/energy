// Connecting to a real substation on the Simulated map, pressed right after the map was drawn again: the substation is then not found for a moment, without any
// error. The press is kept and connects; it never leaves a corner there first. ENERGY_TEST_URL: the built site; WIDTH: only that width
const assert = require('node:assert/strict'), { chromium } = require('playwright'), told = require('./map_report.cjs');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/';
// far from the substation that is pressed: the page also draws the real ones nearest to the chosen thing in a layer of its own, and those are case 2
const HALL = { id: 1, kind: 'datacentre', name: 'Hall', lon: 6.3, lat: 61.5, size: 100, turn: 0 }, YARD = { id: 2, kind: 'substation', name: 'Yard', lon: 6.5, lat: 61.55, size: 200, turn: 0 };

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.message))); told.files(p);
    await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('real-here-line'), null, { timeout: 60000 });
    await told.listen(p);
    const rested = () => p.waitForFunction(() => !NordlSim.moving, null, { timeout: 10000 });
    const read = async () => { await p.evaluate(t => { NordlSim.deselect(); NordlSim.read(t); }, JSON.stringify({ schemaVersion: 1, items: [HALL, YARD], links: [] })); await rested(); };      // opening a plan flies to it: that comes first
    await read(); await p.evaluate(() => { window.__wm.jumpTo({ center: [10.4, 59.9], zoom: 9.5, pitch: 0 }); document.querySelector('[data-real="show"]').click(); }); await told.waited(p, p.waitForFunction(() => NordlReal.view && NordlReal.view.station.length, null, { timeout: 30000 }));
    const spot = await p.evaluate(() => { const all = NordlReal.view.station.concat(NordlReal.view.plant), far = x => Math.min(...all.filter(y => y !== x).map(y => Math.hypot(x.lon - y.lon, 2 * (x.lat - y.lat)))), x = NordlReal.view.station.filter(x => x.kvs[0] >= 100).sort((a, b) => far(b) - far(a))[0]; return { title: NordlReal.title(x), at: [x.lon, x.lat] }; });
    // the corners of the connection being made: the draft holds where it starts, then its corners
    const state = () => p.evaluate(() => ({ links: NordlSim.links, corners: window.drafts, open: !document.querySelector('#wmPlace').hidden, status: document.querySelector('#wmStatus').textContent }));
    await p.evaluate(() => { const s = window.__wm.getSource('sim-draft'), give = s.setData; window.drafts = 0; s.setData = function (d) { const f = d && d.features && d.features[0]; window.drafts = Math.max(window.drafts, f ? f.geometry.coordinates.length - 1 : 0); return give.call(s, d); }; });

    /* The press, at `at`, in the same moment as the drawing starts. The real substations are first taken off the map, so that they are missing every time and not
       only on a slow machine. how: what the map does meanwhile; then: what the visitor does next */
    const press = async (at, how = '', then = '') => {
      await read(); await p.evaluate(at => window.__wm.jumpTo({ center: at, zoom: 11, pitch: 0 }), spot.at); await p.waitForFunction(at => { const t = NordlReal.hit(window.__wm.project(at)); return t && t.of === 'station'; }, spot.at, { timeout: 20000 });
      await p.evaluate(() => { document.querySelector('[data-go="1"]').click(); document.querySelector('[data-from="line"]').click(); }); await rested(); await p.evaluate(at => window.__wm.jumpTo({ center: at, zoom: 11, pitch: 0 }), spot.at); await p.waitForTimeout(300);
      return p.evaluate(async ([at, sub, how, then]) => {
        const m = window.__wm, s = m.getSource('real-here'), rest = ms => new Promise(r => setTimeout(r, ms)), r = m.getCanvas().getBoundingClientRect(), ask = m.queryRenderedFeatures, loaded = m.isSourceLoaded;
        s.setData({ type: 'FeatureCollection', features: [] }); for (let n = 0; n < 300 && (NordlReal.hit(m.project(sub)) || !m.isSourceLoaded('real-here')); n++) await rest(20);
        window.drafts = 0; const q = m.project(at); NordlReal.refresh(); const missing = !NordlReal.hit(m.project(sub)) && !m.isSourceLoaded('real-here');
        const gone = how === 'never' ? 1e9 : how ? performance.now() + 900 : 0;      // longer than the 300 ms an error was waited for before
        if (gone) m.queryRenderedFeatures = function (g, o) { const l = (o && o.layers) || (g && g.layers) || []; if (!l.some(x => x.startsWith('real-here')) || performance.now() > gone) return ask.call(m, g, o); if (how === 'error') throw new Error('feature index out of bounds'); return []; };
        if (how === 'never') m.isSourceLoaded = id => id === 'real-here' ? false : loaded.call(m, id);
        window.heal = () => { m.queryRenderedFeatures = ask; m.isSourceLoaded = loaded; };
        const say = (k, C = MouseEvent, o = {}) => m.getCanvas().dispatchEvent(new C(k, { bubbles: true, cancelable: true, view: window, clientX: q.x + r.left, clientY: q.y + r.top, ...o }));
        say('pointerdown', PointerEvent); say('mousedown'); say('mouseup'); say('click');
        const first = { links: NordlSim.links.length, corners: window.drafts };
        if (then === 'escape') document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); if (then === 'cancel') document.querySelector('#wmPlace [data-cancel]').click(); if (then === 'press') document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); if (then === 'move') m.panBy([40, 0], { duration: 0 });
        return { missing, first };
      }, [at, spot.at, how, then]);
    };
    const linked = () => told.waited(p, p.waitForFunction(() => NordlSim.links.length === 1, null, { timeout: 6000 })).catch(() => {});
    for (const [how, then, why] of [['', '', 'right after a drawing'], ['nothing', '', 'drawn, but not found for a while'], ['error', '', 'an error for longer than 300 ms'], ['', 'move', 'the map moves by itself meanwhile']]) {
      const { missing, first } = await press(spot.at, how, then); assert.equal(missing, true, 'pressed while it was away'); assert.equal(first.links, 0, 'not found by the press itself'); await linked(); const s = await state();
      assert.deepEqual([s.links.length, s.corners], [1, 0], `${why}: connected, and never a corner (${JSON.stringify([s.links.length, s.corners, s.status])})`); assert.equal(s.links[0].b.name, spot.title.slice(0, 60), why); assert.deepEqual(s.links[0].via, [], why); assert.equal(s.open, false);
    }
    // 2. the same for the real substations nearest to the chosen thing, which are drawn without "Show what's here"
    { await p.evaluate(() => { if (NordlReal.on) document.querySelector('[data-real="show"]').click(); }); await read(); await p.evaluate(() => document.querySelector('[data-go="1"]').click());
      const near = await p.waitForFunction(() => { const d = window.__wm.getSource('sim-real').serialize().data, f = ((d && d.features) || []).filter(x => x.geometry.type === 'Point'); return f.length ? f[0].geometry.coordinates : null; }, null, { timeout: 30000 }).then(h => h.jsonValue());
      await p.evaluate(() => document.querySelector('[data-from="line"]').click()); await p.waitForTimeout(500); await p.evaluate(at => window.__wm.jumpTo({ center: at, zoom: 11, pitch: 0 }), near); await p.waitForTimeout(500);
      const first = await p.evaluate(async at => { const m = window.__wm, s = m.getSource('sim-real'), all = s.serialize().data, r = m.getCanvas().getBoundingClientRect(), q = m.project(at), seen = () => m.queryRenderedFeatures([[q.x - 12, q.y - 12], [q.x + 12, q.y + 12]], { layers: ['sim-real'] }).length;
        s.setData({ type: 'FeatureCollection', features: [] }); for (let n = 0; n < 300 && (seen() || !m.isSourceLoaded('sim-real')); n++) await new Promise(d => setTimeout(d, 20)); window.drafts = 0; s.setData(all); const missing = !seen() && !m.isSourceLoaded('sim-real');
        for (const [k, C] of [['pointerdown', PointerEvent], ['mousedown', MouseEvent], ['mouseup', MouseEvent], ['click', MouseEvent]]) m.getCanvas().dispatchEvent(new C(k, { bubbles: true, cancelable: true, view: window, clientX: q.x + r.left, clientY: q.y + r.top })); return { missing, links: NordlSim.links.length }; }, near);
      assert.deepEqual(first, { missing: true, links: 0 }); await linked(); const s = await state(); assert.deepEqual([s.links.length, s.corners], [1, 0], 'nearest ones'); assert.deepEqual(s.links[0].b.at, near);
      await p.evaluate(() => { if (!NordlReal.on) document.querySelector('[data-real="show"]').click(); }); await p.waitForFunction(() => NordlReal.view, null, { timeout: 30000 }); }
    // 3. the same for the visitor's own things. A connecting press; then an ordinary one on a thing that Undo has just brought back, where nothing is made up; then what ends the waiting
    { const at = [YARD.lon, YARD.lat], box = () => p.evaluate(() => document.querySelector('#wmInfo').hidden ? '' : document.querySelector('#wmInfo h2').textContent);
      const own = (how, then = '') => p.evaluate(async ([at, how, then]) => { const m = window.__wm, s = m.getSource('sim'), r = m.getCanvas().getBoundingClientRect(), rest = ms => new Promise(d => setTimeout(d, ms)); let q = m.project(at); const seen = () => m.queryRenderedFeatures([[q.x - 8, q.y - 8], [q.x + 8, q.y + 8]], { layers: ['sim-dot'] }).length, gone = async () => { for (let n = 0; n < 300 && (seen() || !m.isSourceLoaded('sim')); n++) await rest(20); };
        if (how === 'undo') { document.querySelector('[data-rm="2"]').click(); await gone(); await rest(400); m.jumpTo({ center: at, zoom: 11, pitch: 0 }); await rest(400); document.querySelector('[data-act="undo"]').click(); } else { const all = s.serialize().data; s.setData({ type: 'FeatureCollection', features: [] }); await gone(); s.setData(all); }
        q = m.project(at); window.drafts = 0; const missing = !seen() && !m.isSourceLoaded('sim'); for (const [k, C] of [['pointerdown', PointerEvent], ['mousedown', MouseEvent], ['mouseup', MouseEvent], ['click', MouseEvent]]) m.getCanvas().dispatchEvent(new C(k, { bubbles: true, cancelable: true, view: window, clientX: q.x + r.left, clientY: q.y + r.top }));
        if (then === 'escape') document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); if (then === 'press') document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return missing; }, [at, how, then]);
      const go = async line => { await read(); await p.evaluate(line => { if (line) { document.querySelector('[data-go="1"]').click(); document.querySelector('[data-from="line"]').click(); } }, line); await rested(); await p.evaluate(at => window.__wm.jumpTo({ center: at, zoom: 11, pitch: 0 }), at); await p.waitForTimeout(500); };
      await go(true); assert.equal(await own('data'), true, 'pressed while it was away'); await linked(); const s = await state(); assert.deepEqual([s.links.length, s.corners], [1, 0], 'own thing: connected, and never a corner'); assert.deepEqual([s.links[0].b, s.links[0].via], [{ item: 2 }, []]);
      await go(false); assert.equal(await own('undo'), true); await p.waitForFunction(() => !document.querySelector('#wmInfo').hidden, null, { timeout: 6000 }).catch(() => {}); assert.equal(await box(), 'Yard', 'brought back by Undo: the press opens it');
      for (const then of ['escape', 'press']) { await go(false); assert.equal(await own('undo', then), true); await p.waitForTimeout(1500); assert.equal(await box(), '', `after ${then} nothing opens`); } }
    // the visitor's next press, Escape or a stopped connection ends the waiting: nothing is connected behind them
    for (const then of ['escape', 'cancel', 'press']) { const { missing, first } = await press(spot.at, '', then); assert.equal(missing, true); assert.equal(first.links, 0); await p.waitForFunction(() => window.__wm.isSourceLoaded('real-here'), null, { timeout: 20000 }); await p.waitForTimeout(900); const s = await state(); assert.deepEqual([s.links.length, s.corners, s.open], [0, 0, then === 'press'], `after ${then}`); }
    // the map never answers: given up after a while, in words, without a corner
    { await press(spot.at, 'never'); await p.waitForFunction(() => /Press once more/.test(document.querySelector('#wmStatus').textContent), null, { timeout: 9000 }); await p.evaluate(() => window.heal()); const s = await state(); assert.deepEqual([s.links.length, s.corners, s.open], [0, 0, true]); }
    // an empty place is a corner at once, also during a drawing: nobody waits there
    { const empty = await p.evaluate(at => { const m = window.__wm; m.jumpTo({ center: at, zoom: 11, pitch: 0 }); const o = m.project(at); for (let d = 60; d < 160; d += 10) for (let a = 0; a < 6.2; a += .4) { const q = { x: o.x + d * Math.cos(a), y: o.y + d * Math.sin(a) }; if ([...NordlReal.view.station, ...NordlReal.view.plant].every(t => { const r = m.project([t.lon, t.lat]); return Math.hypot(r.x - q.x, r.y - q.y) > 40; })) { const l = m.unproject([q.x, q.y]); return [l.lng, l.lat]; } } return null; }, spot.at);
      assert.ok(empty); const { missing, first } = await press(empty); assert.equal(missing, true); assert.deepEqual(first, { links: 0, corners: 1 }, 'at once'); await p.waitForTimeout(900); const s = await state(); assert.deepEqual([s.links.length, s.corners], [0, 1]); }
    assert.deepEqual(errors, []); console.log('PASS a connecting press while the map is drawn', width);
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e.message, e.stack); process.exit(1); });
