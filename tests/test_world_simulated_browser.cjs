// The Simulated map: place, size, turn, move, copy, undo, save, open and remove; nothing real shows in it and nothing of it shows on the real map.
// Uses the public build (ENERGY_TEST_URL). Needs no tiles.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const SPOT = { center: [10.75, 59.91], zoom: 14.6, pitch: 50, bearing: 0 };
const open = () => chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const items = p => p.evaluate(() => NordlSim.items);
const shown = (p, kinds) => p.waitForFunction(k => NordlMap3D.shown.map(s => s.kind).sort().join() === k, [...kinds].sort().join(), { timeout: 20000 });
async function page(browser, width, height, query = '', touch = false) {
  const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: touch ? 'no-preference' : 'reduce', acceptDownloads: true }), p = await c.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e)));
  await p.goto(base + 'map.html' + query, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__wm && window.__wm.getLayer && window.__wm.getLayer('models3d') && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
  return p;
}
const look = (p, v = SPOT) => p.evaluate(v => { window.__wm.jumpTo(v); }, v);
const pick = async (p, kind) => { const b = p.locator(`[data-pick="${kind}"]`); if (!await b.isVisible()) await p.locator('#wmSim details', { has: b }).locator('summary').click(); await b.click(); };
// elements that stick out of the screen on the left or right
const outside = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => !e.closest('.wm-sr') && !e.matches('option')).map(e => [e.tagName + '.' + e.className, e.getBoundingClientRect()])
  .filter(([, r]) => r.width && (r.left < -1 || r.right > innerWidth + 1)).map(x => x[0]), sel);

async function desktop() {
  const browser = await open();
  try {
    const p = await page(browser, 1200, 760, '?show=nvestations'); await look(p);
    await p.waitForFunction(() => window.__wm.getLayer('nvestations'), null, { timeout: 40000 });
    await p.locator('[data-mode="sim"]').click();
    assert.equal(await p.evaluate(() => window.__wm.getLayoutProperty('nvestations', 'visibility')), 'none', 'real layers are hidden');
    assert.equal(await p.locator('[data-pick]').count(), 33); assert.deepEqual(await items(p), []);
    assert.ok(await p.locator('#wmSimNote').isVisible()); assert.ok(!await p.locator('#wmLayers').isVisible());
    // place two things by clicking
    await pick(p, 'nuclear'); await p.mouse.click(700, 420); await shown(p, ['nuclear']);
    await pick(p, 'datacentre'); await p.mouse.click(760, 640); await shown(p, ['nuclear', 'datacentre']);
    let a = await items(p); assert.deepEqual(a.map(i => [i.kind, i.size]), [['nuclear', 1000], ['datacentre', 100]]);
    // size, name (with characters that would be HTML) and turn
    await p.locator('[data-f="size"]').fill('250.5'); await p.locator('[data-f="size"]').press('Tab');
    await p.locator('[data-f="name"]').fill('<img src=x onerror=alert(1)>'); await p.locator('[data-f="name"]').press('Tab');
    await p.locator('[data-do="right"]').click(); a = await items(p); assert.deepEqual([a[1].size, a[1].name, a[1].turn], [250.5, '<img src=x onerror=alert(1)>', 15]);
    assert.equal(await p.locator('#wmSim img, #wmInfo img').count(), 0);
    await p.locator('[data-f="size"]').fill('-4'); await p.locator('[data-f="size"]').press('Tab'); assert.equal((await items(p))[1].size, 250.5, 'a size below zero is refused');
    assert.match(await p.locator('.wm-sum').innerText(), /1,000 MW[^]*250\.5 MW/);
    if (shots) { await p.waitForTimeout(700); await p.screenshot({ path: shots + '/sim_desktop.png' }); }
    // drag the nuclear plant; the map itself must stay where it is
    const q = await p.evaluate(() => { const i = NordlSim.items[0], q = window.__wm.project([i.lon, i.lat]); return [q.x, q.y, window.__wm.getCenter().lng]; });
    await p.mouse.move(q[0], q[1] - 6); await p.mouse.down(); await p.mouse.move(q[0] - 60, q[1] + 30, { steps: 5 }); await p.mouse.move(q[0] - 120, q[1] + 60, { steps: 5 }); await p.mouse.up();
    const b = await items(p); assert.ok(b[0].lon < a[0].lon && b[0].lat < a[0].lat, 'dragged'); assert.equal(await p.evaluate(() => window.__wm.getCenter().lng), q[2]);
    await p.locator('[data-act="undo"]').click(); assert.deepEqual((await items(p))[0], a[0], 'one undo takes the whole drag back');
    await p.locator('[data-act="redo"]').click(); assert.deepEqual((await items(p))[0], b[0]);
    // move with the button, copy, remove, undo with the keyboard
    await p.locator('[data-go="1"]').click(); await p.locator('[data-do="move"]').click(); await p.locator('[data-middle]').click();
    await p.locator('[data-do="copy"]').click(); await shown(p, ['nuclear', 'nuclear', 'datacentre']);
    await p.locator('.wm-panel-toggle').focus(); await p.keyboard.press('Delete'); assert.equal((await items(p)).length, 2);
    await p.keyboard.press('Control+z'); assert.equal((await items(p)).length, 3);
    // Escape stops placing
    await pick(p, 'gas'); await p.keyboard.press('Escape'); assert.ok(!await p.locator('#wmPlace').isVisible());
    // save as a file, remove all, open the file again
    const before = await items(p), [d] = await Promise.all([p.waitForEvent('download'), p.locator('[data-act="save"]').click()]);
    const text = require('node:fs').readFileSync(await d.path(), 'utf8'); await p.locator('[data-act="clear"]').click(); assert.deepEqual(await items(p), []);
    await p.evaluate(t => { NordlSim.read(t); }, text); assert.deepEqual(await items(p), before);
    await p.evaluate(() => { NordlSim.read('{"schemaVersion":1,"items":"no"}'); NordlSim.read('nonsense'); }); assert.deepEqual(await items(p), before, 'a broken file changes nothing');
    // another map style, then back to the real map: the build is gone from view and the real layer is back
    await p.locator('[data-base="satellite"]').click();
    await p.waitForFunction(() => window.__wm.getLayer('sat') && window.__wm.getLayer('sim-dot') && window.__wm.getLayer('nvestations'), null, { timeout: 20000 });
    assert.equal(await p.evaluate(() => window.__wm.getLayoutProperty('nvestations', 'visibility')), 'none'); await look(p); await shown(p, ['nuclear', 'nuclear', 'datacentre']);
    await p.locator('[data-mode="real"]').click(); assert.equal(await p.evaluate(() => NordlMap3D.shown.filter(s => s.kind !== 'hydro').length), 0);
    assert.equal(await p.evaluate(() => window.__wm.getLayoutProperty('nvestations', 'visibility')), 'visible');
    assert.equal(await p.evaluate(async () => (await window.__wm.getSource('sim').getData()).features.length), 0);
    // kept on this device
    await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on); assert.deepEqual(await items(p), before);
    assert.deepEqual(p.errors, []); console.log('PASS desktop');
  } finally { await browser.close(); }
}
async function phone(width, height) {
  const browser = await open();
  try {
    const p = await page(browser, width, height, '?show=grid', true); await look(p);
    assert.deepEqual(await outside(p, '.wm-top, .wm-top *, .wm-base'), []); await p.locator('[data-mode="sim"]').tap();
    await p.locator('.wm-panel-toggle').tap(); await p.waitForTimeout(400); if (shots) await p.screenshot({ path: `${shots}/sim_menu_${width}.png` });
    assert.deepEqual(await outside(p, '#wmPanel *'), []);
    await pick(p, 'datacentre'); assert.deepEqual(await outside(p, '#wmPlace, #wmPlace *'), []);
    if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: `${shots}/sim_place_${width}.png` }); }
    await p.locator('[data-middle]').tap(); await shown(p, ['datacentre']); assert.equal((await items(p)).length, 1); assert.ok(await p.locator('#wmInfo').isVisible());
    // tapped low on the map, where the details then open: it must slide into view, and Done closes the details and keeps the thing
    await p.locator('[data-do="done"]').tap(); assert.ok(!await p.locator('#wmInfo').isVisible()); await p.locator('.wm-panel-toggle').tap(); await pick(p, 'solar'); await p.touchscreen.tap(width / 2, height - 130);
    await p.waitForFunction(() => { const i = NordlSim.items[1], m = window.__wm; if (!i || m.isMoving()) return false; const q = m.project([i.lon, i.lat]); return q.y > 100 && q.y < m.getCanvas().clientHeight - 60; }, null, { timeout: 10000 });
    // chosen in the list: the map goes there and it ends in the middle of what is left of the map
    await p.locator('[data-do="done"]').tap(); await p.evaluate(() => { window.__wm.jumpTo({ center: [10.6, 59.8], zoom: 13 }); }); await p.locator('.wm-panel-toggle').tap(); await p.locator('[data-go="2"]').tap();
    await p.waitForFunction(() => { const i = NordlSim.items[1], m = window.__wm; if (m.isMoving()) return false; const q = m.project([i.lon, i.lat]); return Math.abs(q.y - m.getCanvas().clientHeight / 2) < 12; }, null, { timeout: 15000 });
    assert.equal((await items(p)).length, 2); assert.deepEqual(await outside(p, '#wmInfo *'), []); if (shots) { await p.waitForTimeout(700); await p.screenshot({ path: `${shots}/sim_phone_${width}.png` }); }
    assert.deepEqual(p.errors, []); console.log('PASS phone', width);
  } finally { await browser.close(); }
}
// real power near a place, and connections: built in one go, drawn by hand, sized, removed with their thing
const links = p => p.evaluate(() => NordlSim.links), count = (p, id) => p.evaluate(async id => (await window.__wm.getSource(id).getData()).features.length, id);
const place = (p, kind, lon, lat) => pick(p, kind).then(() => look(p, { ...SPOT, center: [lon, lat], pitch: 0 })).then(() => p.locator('[data-middle]').click());
async function power(width, height) {
  const browser = await open();
  try {
    const p = await page(browser, width, height, '?map=simulated', width < 760), menu = async () => { if (width < 760 && !await p.locator('#wmPanel').isVisible()) await p.locator('.wm-panel-toggle').click(); };
    await menu(); await place(p, 'datacentre', 10.7058, 59.944); await p.locator('[data-build]').waitFor({ timeout: 20000 });
    const f = await p.evaluate(() => NordlSim.found), t = await p.locator('[data-find]').innerText();
    assert.ok(f.strong.length === 3 && f.strong.every(s => s.kvs[0] >= 100 && s.km < 10) && f.line.kv >= 100, JSON.stringify(f)); assert.ok(t.includes('Price area NO1, Norway') && t.includes('Not known here'), t); assert.ok(await count(p, 'sim-real') > 10);
    assert.deepEqual(await outside(p, '#wmInfo *'), []);
    // the whole connection in one go, and one undo for all of it
    await p.locator('[data-build]').click(); let i = await items(p), l = await links(p); assert.deepEqual(i.map(x => x.kind), ['datacentre', 'substation']); assert.equal(i[1].size, 120);
    assert.deepEqual(l.map(x => [x.type, x.a.item, x.b.item || x.b.name === f.strong[0].name, x.kv, x.circuits]), [['cable', 1, 2, 33, 7], ['line', 2, true, 132, 1]]);
    await p.waitForTimeout(2200); if (shots) await p.screenshot({ path: `${shots}/sim_power_${width}.png` });
    await p.locator('[data-go="2"]').first().evaluate(b => b.click()); await p.waitForFunction(() => NordlMap3D.shown.some(s => s.extra), null, { timeout: 20000 }); if (shots) { await p.waitForTimeout(800); await p.screenshot({ path: `${shots}/sim_line_${width}.png` }); }
    const act = a => p.locator(`[data-act="${a}"]`).evaluate(b => b.click());
    await act('undo'); assert.equal((await items(p)).length, 1); assert.deepEqual(await links(p), []); await act('redo'); assert.deepEqual([await items(p), await links(p)], [i, l]);
    // by hand: a gas pipe with a corner, first and last thing tapped on the map
    await menu(); await place(p, 'gas', 10.7158, 59.944); await look(p, { ...SPOT, center: [10.711, 59.944], pitch: 0, zoom: 14 });
    await p.locator('[data-from="gas"]').click(); await p.waitForTimeout(500); const xy = c => p.evaluate(c => { const q = window.__wm.project(c); return [q.x, q.y]; }, c);
    await p.mouse.click(...await xy([10.711, 59.9405])); await p.mouse.click(...await xy([10.7058, 59.944])); l = await links(p);
    assert.deepEqual([l[2].type, l[2].a.item, l[2].b.item, l[2].via.length, l[2].kv], ['gas', 3, 1, 1, null]); assert.ok((await p.locator('#wmInfo').innerText()).includes('Gas pipe'));
    // turned into a power line: it needs a voltage, and says when it is too small
    await p.locator('[data-l="type"]').selectOption('line'); await p.locator('[data-l="kv"]').selectOption('22'); assert.ok((await p.locator('#wmInfo').innerText()).includes('Too little for 400 MW')); assert.deepEqual(await outside(p, '#wmInfo *'), []);
    await p.locator('[data-l="kv"]').selectOption('420'); assert.ok((await p.locator('#wmInfo').innerText()).includes('enough for 400 MW'));
    // from the list instead of the map, then kept and read back as it was
    await p.locator('[data-do="done"]').click(); await menu(); await p.locator('[data-join="water"]').click(); const s = p.locator('#wmPlace select'); assert.deepEqual(await outside(p, '#wmPlace, #wmPlace *'), []); await s.selectOption('2'); await s.selectOption('3'); assert.equal((await links(p)).length, 4);
    const all = [await items(p), await links(p)]; await p.evaluate(() => { NordlSim.read(localStorage.getItem('nordl-sim-v1')); }); assert.deepEqual([await items(p), await links(p)], all);
    // a thing takes its connections with it
    await p.locator('[data-rm="3"]').evaluate(b => b.click()); assert.equal((await links(p)).length, 2); await act('undo'); assert.equal((await links(p)).length, 4);
    // outside the Nordic countries it says so, and shows nothing real
    await menu(); await place(p, 'datacentre', 10, 53.6); await p.waitForFunction(() => document.querySelector('[data-find]').textContent.includes('Norway, Sweden, Finland and Denmark so far')); assert.equal(await p.evaluate(() => NordlSim.found), null);
    await p.locator('[data-mode="real"]').click(); for (const id of ['sim', 'sim-links', 'sim-real', 'sim-draft']) assert.equal(await count(p, id), 0, id + ' on the real map');
    // connections in a damaged file: only those with two valid ends stay
    await p.evaluate(() => { NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [{ id: 5, kind: 'gas', lon: 5, lat: 60 }, { id: 9, kind: 'town', lon: 5.1, lat: 60 }], links: [{ type: 'line', a: { item: 5 }, b: { item: 9 }, kv: -1, circuits: 900, via: [[1, 'x'], [5.05, 60.01]] }, { type: 'line', a: { item: 5 }, b: { item: 77 } }, { type: 'toString', a: { item: 5 }, b: { item: 9 } }, { type: 'gas', a: { item: 5 }, b: { item: 5 } }, { type: 'line', a: { item: 5 }, b: { at: [5, 95] } }, null] })); });
    assert.deepEqual(await links(p), [{ id: 1, type: 'line', a: { item: 5 }, b: { item: 9 }, via: [[5.05, 60.01]], kv: 132, circuits: 1 }]);
    assert.deepEqual(p.errors, []); console.log('PASS power', width);
  } finally { await browser.close(); }
}
// damaged storage: only known kinds at real positions get through; then placing from far away, and the header at in-between widths
async function storage() {
  const browser = await open();
  try {
    const p = await page(browser, 900, 640);
    await p.evaluate(() => { localStorage.setItem('nordl-sim-v1', JSON.stringify({ schemaVersion: 1, items: [{ id: 4, kind: 'castle', lon: 1, lat: 1 }, { kind: 'constructor', lon: 1, lat: 1 }, { kind: 'gas', lon: 'x', lat: 1 }, { kind: 'gas', lon: 5, lat: 99 }, null,
      { id: 7, kind: 'gas', lon: 5, lat: 50, size: -3, name: 7, turn: 370 }, { id: 7, kind: 'dam', lon: 6, lat: 50, size: 9 }] })); });
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
    assert.ok(!await p.evaluate(() => NordlSim.on), 'the real map is always the start');
    assert.deepEqual(await items(p), [{ id: 7, kind: 'gas', name: 'Gas plant', lon: 5, lat: 50, size: 400, turn: 10 }, { id: 8, kind: 'dam', name: 'Dam', lon: 6, lat: 50, size: null, turn: 0 }]);
    await p.locator('[data-mode="sim"]').click(); await look(p, { center: [5, 55], zoom: 4, pitch: 0 }); await pick(p, 'turbine'); await p.locator('[data-middle]').click();
    await p.waitForFunction(() => window.__wm.getZoom() > 14, null, { timeout: 10000 }); await shown(p, ['turbine']);
    for (const w of [761, 900, 1000]) {
      await p.setViewportSize({ width: w, height: 640 }); await p.waitForTimeout(250); assert.deepEqual(await outside(p, '.wm-top, .wm-top *, .wm-base'), []);
      const r = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return [r('.wm-top').right, r('.wm-base').left, r('.wm-panel-toggle').right]; });
      assert.ok(r[0] <= r[1] && r[2] <= r[0], `header clear of the style bar at ${w}: ${r}`);
    }
    assert.deepEqual(p.errors, []); console.log('PASS storage');
  } finally { await browser.close(); }
}
(async () => {
  const r = await Promise.allSettled([desktop(), phone(390, 844), phone(320, 568), storage(), power(1200, 760), power(390, 844)]);
  const bad = r.filter(x => x.status === 'rejected'); bad.forEach(x => console.error(x.reason)); if (bad.length) process.exit(1);
})();
