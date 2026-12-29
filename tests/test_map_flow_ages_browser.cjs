// Infrastructure map, "Prices and flows": an arrow measured over two hours ago looks old and says its age, and the bar says the times behind the arrows.
// On a phone the credits fold after the first touch or five seconds, and the i button brings them back.
// The times are made here, relative to the real clock; the rest is the public build at ENERGY_TEST_URL. Every part is tried, and all that failed is told at the end.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const HOUR = 3600e3, NOW = Date.now(), ago = h => new Date(NOW - h * HOUR).toISOString(), failed = [];
const words = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const part = async (name, f) => { try { await f(); } catch (e) { failed.push(name + ': ' + String(e.message).slice(0, 400)); } };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const energy = await (await fetch(new URL('data/energy.json', base))).json(), grid = await (await fetch(new URL('data/europe-grid-v1.json', base))).json();
    // one source outside the Nordics, whose times are made below: the backup's figures take part under Energy-Charts's name, so that there are hours also while Energy-Charts is silent
    const { backup, ...file } = grid, all = { ...grid.flows, ...Object.fromEntries(Object.entries((backup && backup.flows) || {}).map(([k, { source, ...f }]) => [k, { ...f, neighbours: f.neighbours.map(({ source, ...n }) => n) }])) };
    // hours since each country was measured; the hours of the slider end with the last full hour
    const europe = age => ({ ...file, flows: Object.fromEntries(Object.entries(all).filter(([, f]) => (f.hourly || []).length).map(([k, f]) => { const rows = f.hourly || [], last = Math.max(...rows.map(r => Date.parse(r[0]))), end = Math.floor(NOW / HOUR) * HOUR - HOUR;
      return [k, { ...f, latest: f.latest && { ...f.latest, timeUtc: ago(age(k)) }, hourly: rows.map(r => [new Date(Date.parse(r[0]) + end - last).toISOString(), ...r.slice(1)]) }]; })) });
    const open = async (width, nordic, age, at = 'map.html?layers=flows,price#map=4.4/50/14') => {
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }); p.errors = []; p.on('pageerror', e => p.errors.push(String(e)));
      await p.route('**/data/energy.json*', r => r.fulfill({ json: { ...energy, grid: { ...energy.grid, checkedAt: ago(nordic) } } })); await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({ json: europe(age) }));
      await p.goto(base + at, { waitUntil: 'domcontentloaded' }); return p; };
    const drawn = p => p.waitForFunction(() => window.__wm && window.__wm.getLayer('flows-label') && window.__wm.getLayer('price-label'), null, { timeout: 60000 });
    const close = async p => { await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.close(); };
    const arrows = p => p.evaluate(async () => (await window.__wm.getSource('flows').getData()).features.map(f => f.properties));
    const said = p => p.evaluate(() => ({ bar: document.querySelector('#wmTime b').textContent, small: document.querySelector('#wmTime small').textContent, map: document.querySelector('#wmStatus').dataset.time || '', row: (document.querySelector('[data-flow-age]') || {}).textContent }));
    for (const width of [1200, 390]) {
      const phone = width < 760;
      await part(`old arrows, ${width}`, async () => {
        const p = await open(width, 0.2, k => k === 'PL' ? 20 : 13); await drawn(p);
        const list = await arrows(p), nordic = list.filter(f => f.src === 'Statnett'), rest = list.filter(f => f.src !== 'Statnett'); assert.ok(nordic.length > 5 && rest.length > 20, 'both sources have arrows');
        assert.ok(nordic.every(f => f.old == null && !f.label.includes('ago')), 'a fresh arrow says no age');
        for (const f of rest) { assert.ok([13, 20].includes(f.old), f.name + ' is old: ' + f.old); assert.ok(f.label.endsWith(` · ${f.old} h ago`), f.label); }
        // what is painted: the old ones are fainter, line, arrow and case, also where they carry most power
        await p.waitForFunction(() => window.__wm.queryRenderedFeatures({ layers: ['flows'] }).length > 5 && window.__wm.queryRenderedFeatures({ layers: ['flows-arrow'] }).some(f => f.properties.old != null), null, { timeout: 30000 });
        const paint = await p.evaluate(() => { const m = window.__wm, q = (l, k) => m.queryRenderedFeatures({ layers: [l] }).map(f => [f.properties.old != null, f.properties.flow, f.layer.paint[k]]); return { flows: q('flows', 'line-opacity'), 'flows-arrow': q('flows-arrow', 'icon-opacity'), 'flows-case': q('flows-case', 'line-opacity') }; });
        for (const [l, all] of Object.entries(paint)) { const old = all.filter(x => x[0]), fresh = all.filter(x => !x[0] && x[1] > 800); assert.ok(old.length, l + ' draws old ones'); assert.ok(old.every(x => x[2] <= .5), l + ' faint: ' + JSON.stringify(old.slice(0, 3))); assert.ok(fresh.every(x => x[2] >= .7), l + ' clear: ' + JSON.stringify(fresh.slice(0, 3))); }
        // the words
        const s = await said(p); for (const t of [words(NOW - 20 * HOUR), new Date(NOW - .2 * HOUR).toISOString().slice(11, 16)]) assert.ok(s.bar.includes(t), `the bar says ${t}: ${s.bar}`); assert.ok(!/latest|now/i.test(s.bar), s.bar);
        for (const k of ['small', 'map', 'row']) assert.equal(s[k], 'Fainter arrows are 13 to 20 hours old', k);
        if (phone) { const pill = await p.locator('#wmStatus').evaluate(e => getComputedStyle(e, '::after').content); assert.ok(pill.includes('Fainter arrows are 13 to 20 hours old'), 'a phone says it on the map: ' + pill); }
        else { const box = await p.evaluate(() => { const b = document.querySelector('#wmTime'), i = b.querySelector('input').getBoundingClientRect(); return [b.scrollWidth <= b.clientWidth, b.getBoundingClientRect().bottom <= innerHeight, i.width > 150]; }); assert.deepEqual(box, [true, true, true], 'the bar holds its words'); }
        if (shots) { await p.waitForTimeout(3000); await p.screenshot({ path: `${shots}/ages-${width}.png` }); }
        // another hour chosen: it has its own name, and nothing is called old
        if (!phone) { await p.locator('#wmTime input').press('ArrowLeft'); const h = await said(p); assert.ok(!/Fainter/.test(h.small + h.map + h.row), JSON.stringify(h)); assert.ok((await arrows(p)).every(f => f.old == null)); await p.locator('#wmTime [data-latest]').click(); assert.equal((await said(p)).bar, s.bar); }
        // the page stays open for three hours: the fresh ones are old now, without a new file
        await p.evaluate(h => { const now = Date.now; Date.now = () => now() + h; document.dispatchEvent(new Event('visibilitychange')); }, 3 * HOUR);
        assert.ok((await arrows(p)).filter(f => f.src === 'Statnett').every(f => f.old === 3), 'they grow old on the page'); assert.equal((await said(p)).map, 'All arrows are faint: 3 to 23 hours old');
        assert.deepEqual(p.errors, []); await close(p);
      });
      await part(`fresh arrows, ${width}`, async () => {
        const p = await open(width, 0.2, () => 1.5); await drawn(p); assert.ok((await arrows(p)).every(f => f.old == null)); const s = await said(p);
        assert.deepEqual([s.map, s.row], ['', ''], 'nothing is called old'); assert.match(s.bar, /^Measured .* UTC$/); assert.match(s.small, /^Slide back/); await close(p);
      });
    }
    await part('credits, 390', async () => {
      const p = await open(390, 0.2, () => 1, 'map.html'), shown = () => p.evaluate(() => document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show')), button = p.locator('.maplibregl-ctrl-attrib-button');
      const is = (v, why, timeout) => p.waitForFunction(v => { const a = document.querySelector('.maplibregl-ctrl-attrib'); return a && a.classList.contains('maplibregl-compact') && a.textContent.length > 20 && a.classList.contains('maplibregl-compact-show') === v; }, v, { timeout }).catch(() => { throw new Error(why); });
      await is(true, 'they are shown when the map opens', 30000); await is(false, 'they fold by themselves', 40000);
      await button.click(); await p.waitForTimeout(6000); assert.equal(await shown(), true, 'opened by the visitor they stay'); assert.match(await p.locator('.maplibregl-ctrl-attrib-inner').innerText(), /OpenStreetMap/);
      if (shots) await p.screenshot({ path: `${shots}/credits-open.png` }); await button.click(); assert.equal(await shown(), false); if (shots) await p.screenshot({ path: `${shots}/credits-folded.png` });
      // the first touch folds them at once
      await p.reload({ waitUntil: 'domcontentloaded' }); await is(true, 'shown again', 30000); await p.mouse.move(195, 420); await p.mouse.down(); assert.equal(await shown(), false, 'folded at the first touch'); await p.mouse.up();
      assert.deepEqual(p.errors, []); await close(p);
    });
    assert.deepEqual(failed, []); console.log('Flow ages: old arrows are fainter with their age, the bar says the times, credits fold on a phone and come back; no page errors');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
