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
    await p.waitForFunction(() => { const i = NordlSim.items[1], m = window.__wm; if (!i || m.isMoving()) return false; const q = m.project([i.lon, i.lat]); return q.y > 100 && q.y < m.getCanvas().clientHeight - 60; }, null, { timeout: 60000 });
    // chosen in the list: the map goes there and it ends in the middle of what is left of the map
    await p.locator('[data-do="done"]').tap(); await p.evaluate(() => { window.__wm.jumpTo({ center: [10.6, 59.8], zoom: 13 }); }); await p.locator('.wm-panel-toggle').tap(); await p.locator('[data-go="2"]').tap();
    await p.waitForFunction(() => { const i = NordlSim.items[1], m = window.__wm; if (m.isMoving()) return false; const q = m.project([i.lon, i.lat]); return Math.abs(q.y - m.getCanvas().clientHeight / 2) < 12; }, null, { timeout: 60000 });
    assert.equal((await items(p)).length, 2); assert.deepEqual(await outside(p, '#wmInfo *'), []); if (shots) { await p.waitForTimeout(700); await p.screenshot({ path: `${shots}/sim_phone_${width}.png` }); }
    assert.deepEqual(p.errors, []); console.log('PASS phone', width);
  } finally { await browser.close(); }
}
// real power near a place, and connections: built in one go, drawn by hand, sized, removed with their thing
const links = p => p.evaluate(() => NordlSim.links), count = (p, id) => p.evaluate(async id => (await window.__wm.getSource(id).getData()).features.length, id);
const act0 = (p, a) => p.locator(`[data-act="${a}"]`).evaluate(b => b.click());
const place = (p, kind, lon, lat) => pick(p, kind).then(() => look(p, { ...SPOT, center: [lon, lat], pitch: 0 })).then(() => p.locator('[data-middle]').click());
// A saved report, part by part, so that a failure names what is missing. The picture is data (base64): any three letters turn up in it by chance,
// "NaN" in about half of the large ones, so the words are looked for in the text and the picture is judged as a picture.
async function wholeReport(p, h, more = {}) {
  const pic = (h.match(/<img src="(data:image\/jpeg;base64,[^"]+)"/) || [])[1], words = h.replace(/data:image\/jpeg;base64,[^"]+/g, 'PICTURE');
  const need = { 'what is not worked out': 'Not worked out', 'room on the grid': 'Room on the grid', 'who to ask about room': 'wattapp.no', 'the numbers': '<h2>The numbers</h2>', connections: '<h2>Connections</h2>', ...more };
  const missing = Object.entries(need).filter(([, t]) => !words.includes(t)).map(([n]) => n), broken = ['undefined', 'NaN', 'Checking'].filter(t => words.includes(t));
  if (!pic) missing.unshift('the map picture');
  else { // more than one colour: an empty picture is also a valid JPEG
    const colours = await p.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 48; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 48, 48); const d = x.getImageData(0, 0, 48, 48).data, s = new Set(); for (let k = 0; k < d.length; k += 4) s.add(d[k] >> 3 << 10 | d[k + 1] >> 3 << 5 | d[k + 2] >> 3); return s.size; }, pic);
    if (colours < 8) missing.unshift(`a map in the picture (${colours} colours)`);
  }
  assert.deepEqual({ missing, broken }, { missing: [], broken: [] }, 'the saved report');
}
// what it leads to: the answer, the numbers behind it, nature only after a yes, a fault with its remedy, two places side by side, a report
async function outcome(p, width) {
  const sent = [], ring = [[[10.6, 59.9], [10.7056, 59.9], [10.7056, 59.99], [10.6, 59.99], [10.6, 59.9]]]; await p.route('**/*.discomap.eea.europa.eu/**', r => { const u = r.request().url(), b = decodeURIComponent(r.request().postData() || ''); sent.push(b);
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ features: u.includes('Corine') ? [{ attributes: { Code_18: '312' }, geometry: { rings: ring } }] : u.includes('CDDA') ? [{ attributes: { siteName: '<b>Reserve</b>', iucnCategory: 'Ia', natDAId: 7 }, geometry: { rings: ring } }] : [] }) }); });
  const click = s => p.locator(s).first().evaluate(b => b.click()), text = () => p.locator('[data-result]').innerText(), dots = () => p.evaluate(() => Object.fromEntries(NordlSim.result.rows.map(r => [r.id, r.dot])));
  await click('[data-go="1"]'); await p.waitForFunction(() => document.querySelector('[data-result] [data-row="climate"]')); let t = await text();
  assert.match(t, /Could work, with one thing to look at/); assert.match(t, /Nature and land\s+Not checked yet/); assert.match(t, /876 GWh a year, 0\.6% of Norway/); let d = await dots(); assert.deepEqual([d.grid, d.nature], ['good', 'unknown']); assert.ok(d.room !== 'good' && d.room !== 'bad');
  // room on the grid as published: the figure, its date, who to ask and where it comes from
  await click('[data-row="room"] > summary'); await click('[data-row="room-proof"] > summary'); t = await p.locator('[data-row="room"]').innerText(); assert.match(t, /Room on the grid/); assert.match(t, /Published as .*\(\w+ 20\d\d\)/); assert.match(t, /\d MW Estimated/); assert.equal(await p.locator('[data-row="room"] dd em').evaluateAll(l => l.filter(x => x.offsetHeight > 24).length), 0, 'the label stays on one line'); assert.match(t, /estimate, not a promise/); assert.match(t, /WattApp/); const go = p.locator('[data-row="room"] .wm-links a'); assert.ok(await go.count() >= 1 && (await go.evaluateAll(l => l.every(x => x.protocol.startsWith('http') && x.rel === 'noopener' && x.target === '_blank')))); assert.deepEqual(await outside(p, '#wmInfo *'), []);
  if (shots) { await p.locator('[data-row="room"]').scrollIntoViewIfNeeded(); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/sim_room_${width}.png` }); } assert.equal(sent.length, 0, 'no place leaves the browser before a yes');
  // why, and the proof
  await click('[data-row="energy"] > summary'); await click('[data-row="energy-proof"] > summary'); t = await text(); assert.ok(t.includes('138.2 TWh') && t.includes('From source') && t.includes('Estimated') && t.includes('Ember, Yearly Electricity Data'), t);
  await p.locator('[data-load]').fill('50'); await p.locator('[data-load]').press('Tab'); await p.waitForFunction(() => document.querySelector('[data-result]') && document.querySelector('[data-result]').innerText.includes('438 GWh')); await click('[data-act="undo"]');
  await p.locator('[data-nature]').evaluate(b => b.click()); await p.waitForFunction(() => document.querySelector('[data-result]').innerText.includes('Reserve'), null, { timeout: 15000 });
  assert.ok(sent.length >= 3); assert.equal(await p.locator('[data-result] dl b').count(), 0, 'names from outside stay text'); assert.ok(await count(p, 'sim-nature') === 1); assert.deepEqual(await outside(p, '#wmInfo *'), []);
  if (shots) { await p.locator('.wm-verdict').first().scrollIntoViewIfNeeded(); await p.waitForTimeout(900); await p.screenshot({ path: `${shots}/sim_result_${width}.png` }); }
  // a line that is too small turns red, says so, and is put right with one press
  await click('[data-go="L2"]'); await p.locator('[data-l="kv"]').selectOption('22'); assert.ok((await p.evaluate(() => NordlSim.faults)).some(f => f.link === 2 && f.bad)); assert.ok((await p.locator('.wm-faults').innerText()).includes('has 132')); if (shots) await p.screenshot({ path: `${shots}/sim_fault_${width}.png` });
  assert.deepEqual(await outside(p, '#wmInfo *'), []); await click('[data-act="undo"]'); await p.locator('[data-l="type"]').selectOption('sea'); await p.locator('[data-l="type"]').selectOption('dc'); assert.ok((await p.locator('#wmInfo').innerText()).includes('needs a converter')); await click('[data-act="undo"]'); await click('[data-act="undo"]'); assert.deepEqual((await p.evaluate(() => NordlSim.faults)).filter(f => f.bad), []);
  // straight from a site to the grid at 132 kV: a substation is missing, and Fix it puts one there
  const was = [await items(p), await links(p)]; await p.evaluate(() => { const l = NordlSim.links[1]; NordlSim.read(JSON.stringify({ schemaVersion: 1, items: NordlSim.items.slice(0, 1), links: [{ ...l, a: { item: 1 } }] })); }); await click('[data-go="1"]'); await p.waitForFunction(() => NordlSim.result && NordlSim.result.dot === 'bad' && document.querySelector('[data-row="grid"] [data-fix]'));
  assert.ok((await text()).includes('needs a substation in between')); await click('[data-row="grid"] [data-fix]'); assert.deepEqual((await items(p)).map(x => x.kind), ['datacentre', 'substation']); assert.deepEqual(await p.evaluate(() => NordlSim.faults), []);
  // side by side with a copy, and the report
  await click('[data-do="copy"]'); await p.waitForFunction(() => document.querySelector('[data-with]')); await p.locator('[data-with]').selectOption('1'); await p.locator('#wmCompare[open] .wm-two').first().waitFor(); await p.waitForTimeout(800);
  t = await p.locator('#wmCompare').innerText(); assert.ok(t.includes('Data centre 2') && t.includes('Not connected yet') && t.includes('Climate'), t); assert.deepEqual(await outside(p, '#wmCompare, #wmCompare *'), []); if (shots) await p.screenshot({ path: `${shots}/sim_compare_${width}.png` }); await click('#wmCompare .wm-x');
  await click('[data-go="1"]'); await p.waitForFunction(() => document.querySelector('[data-report]') && document.querySelector('[data-result]').innerText.includes('Reserve')); const [f] = await Promise.all([p.waitForEvent('download'), click('[data-report]')]), h = require('node:fs').readFileSync(await f.path(), 'utf8');
  await wholeReport(p, h, { figure: '876 GWh', 'the reserve, as text': '&lt;b&gt;Reserve' }); if (shots) require('node:fs').writeFileSync(`${shots}/report_${width}.html`, h);
  await p.evaluate(([i, l]) => { NordlSim.read(JSON.stringify({ schemaVersion: 1, items: i, links: l })); }, was); assert.deepEqual([await items(p), await links(p)], was); await p.waitForTimeout(300);
}
async function power(width, height) {
  const browser = await open();
  try {
    const p = await page(browser, width, height, '?map=simulated', width < 760), menu = async () => { if (width < 760 && !await p.locator('#wmPanel').isVisible()) await p.locator('.wm-panel-toggle').click(); };
    await menu(); await place(p, 'datacentre', 10.7058, 59.944); await p.locator('[data-build]').waitFor({ timeout: 20000 });
    const f = await p.evaluate(() => NordlSim.found), t = await p.locator('[data-find]').innerText();
    assert.ok(f.strong.length === 3 && f.strong.every(s => s.kvs[0] >= 100 && s.km < 10) && f.line.kv >= 100, JSON.stringify(f)); assert.ok(t.includes('Price area NO1, Norway') && t.includes('Only the grid company can promise it'), t); assert.ok(await count(p, 'sim-real') > 10);
    assert.deepEqual(await outside(p, '#wmInfo *'), []);
    // the whole connection in one go, and one undo for all of it
    await p.locator('[data-build]').click(); let i = await items(p), l = await links(p); assert.deepEqual(i.map(x => x.kind), ['datacentre', 'substation']); assert.deepEqual([i[1].size, i[1].units, i[1].hi, i[1].lo], [240, 2, 132, 33]);
    await act0(p, 'undo'); assert.equal((await items(p)).length, 1); assert.deepEqual(await links(p), []); await act0(p, 'redo'); assert.deepEqual([await items(p), await links(p)], [i, l]);
    assert.deepEqual(l.map(x => [x.type, x.a.item, x.b.item || x.b.name === f.strong[0].name, x.kv, x.circuits]), [['cable', 1, 2, 33, 5], ['line', 2, true, 132, 1]]);
    await p.waitForTimeout(2200); if (shots) await p.screenshot({ path: `${shots}/sim_power_${width}.png` });
    await p.locator('[data-go="2"]').first().evaluate(b => b.click()); await p.waitForFunction(() => NordlMap3D.shown.some(s => s.extra), null, { timeout: 20000 }); if (shots) { await p.waitForTimeout(800); await p.screenshot({ path: `${shots}/sim_line_${width}.png` }); }
    await outcome(p, width);
    // the smallest phone: the answer has to fit and read well. Drawing by tapping the map is tested at the two larger sizes
    if (width < 360) { assert.deepEqual(p.errors, []); console.log('PASS power', width); return; }
    const act = a => p.locator(`[data-act="${a}"]`).evaluate(b => b.click());
    await act('undo'); await act('redo'); assert.deepEqual([await items(p), await links(p)], [i, l]);
    // by hand: a gas pipe with a corner, first and last thing tapped on the map
    await menu(); await place(p, 'gas', 10.7158, 59.944); await look(p, { ...SPOT, center: [10.711, 59.944], pitch: 0, zoom: 14 });
    await p.locator('[data-from="gas"]').click(); await p.waitForTimeout(500);
    // the details close, and the map takes the whole screen only a moment later, on a busy machine after more than half a second: points measured before that lie half a screen too high
    await p.waitForFunction(() => { const m = window.__wm; return m.getCanvas().clientHeight === m.getContainer().clientHeight && !document.body.classList.contains('wm-detail'); }, null, { timeout: 20000 });
    const xy = c => p.evaluate(c => { const q = window.__wm.project(c); return [q.x, q.y]; }, c);
    const at = [await xy([10.711, 59.9405]), await xy([10.7058, 59.944])], under = await p.evaluate(at => at.map(q => { const e = document.elementFromPoint(...q); return e && (e.className || e.id || e.tagName); }), at);
    await p.evaluate(() => { window.took = []; const m = window.__wm; m.on('click', e => window.took.push([+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5), m.isSourceLoaded('sim'), m.isMoving(), Math.round(performance.now()), NordlSim.links.length])); });
    const box = () => p.evaluate(() => { const c = window.__wm.getCanvas(), q = window.__wm.getCenter(); return [c.clientWidth, c.clientHeight, +q.lng.toFixed(5), +q.lat.toFixed(5), +window.__wm.getZoom().toFixed(2), window.__wm.getContainer().clientHeight]; }), before = await box();
    await p.mouse.click(...at[0]); await p.mouse.click(...at[1]); l = await links(p);
    const out = { width, first: l.length, ms: 0, under, before, bar: await p.locator('#wmPlace').innerText().catch(String), status: await p.locator('#wmStatus').textContent(), shift: null }; const t0 = Date.now();
    while (l.length < 3 && Date.now() - t0 < 9000) { await p.waitForTimeout(50); l = await links(p); } out.ms = Date.now() - t0; out.end = l.length; out.via = l[2] && l[2].via.length; out.ends = l[2] && [l[2].a.item, l[2].b.item];
    if (out.end < 3) { out.after = await p.locator('#wmPlace').innerText().catch(String); out.said = await p.locator('#wmStatus').textContent(); out.shift = [at, [await xy([10.711, 59.9405]), await xy([10.7058, 59.944])]]; }
    out.took = await p.evaluate(() => window.took); out.box = await box();
    console.log('PIPE ' + JSON.stringify(out)); return;
    assert.deepEqual([l[2].type, l[2].a.item, l[2].b.item, l[2].via.length, l[2].kv], ['gas', 3, 1, 1, null]); assert.ok((await p.locator('#wmInfo').innerText()).includes('Gas pipe'));
    // turned into a power line: it needs a voltage, and says when it is too small
    await p.locator('[data-l="type"]').selectOption('line'); await p.locator('[data-l="kv"]').selectOption('22'); assert.ok((await p.locator('#wmInfo').innerText()).includes('is too small: 400 MW')); assert.deepEqual(await outside(p, '#wmInfo *'), []);
    await p.locator('[data-l="kv"]').selectOption('420'); assert.ok((await p.locator('#wmInfo').innerText()).includes('is too small') === false);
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
// a report asked for at a bad moment is still whole: nature has not answered yet, or the browser has just taken the graphics away
async function badMoment() {
  const browser = await open();
  try {
    const p = await page(browser, 1200, 760, '?map=simulated'); let slow = 5000;
    await p.route('**/*.discomap.eea.europa.eu/**', async r => { await new Promise(done => setTimeout(done, slow)); await r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"features":[]}' }).catch(() => {}); });
    const start = async () => { await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 }); await look(p); };
    const save = async () => { const b = p.locator('[data-report]'), [f] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), b.evaluate(b => b.click())]); return require('node:fs').readFileSync(await f.path(), 'utf8'); };
    await start(); await place(p, 'datacentre', 10.7058, 59.944); await p.locator('[data-build]').click(); await p.locator('[data-go="1"]').first().evaluate(b => b.click());
    await p.locator('[data-nature]').waitFor({ state: 'attached', timeout: 20000 }); await p.locator('[data-nature]').evaluate(b => b.click());
    await p.waitForFunction(() => /Checking protected areas/.test(document.querySelector('[data-result]').textContent)); await wholeReport(p, await save(), { 'the answer on nature': 'No protected area within 1 km' });
    slow = 0; const stood = await p.evaluate(() => NordlMap3D.shown.map(s => s.kind)); assert.ok(stood.includes('datacentre') && stood.includes('substation'), stood.join());
    await p.evaluate(() => { const x = window.__wm.painter.context.gl.getExtension('WEBGL_lose_context'); x.loseContext(); setTimeout(() => x.restoreContext(), 3000); });
    await p.waitForFunction(() => window.__wm.getCanvas().getContext('webgl2').isContextLost()); await wholeReport(p, await save());
    // and the map itself is back, not left empty
    await shown(p, stood); assert.ok(await p.evaluate(() => window.__wm.getLayer('sim-dot') && window.__wm.getLayer('models3d'))); assert.deepEqual(p.errors, []); console.log('PASS a report at a bad moment');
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
    await p.waitForFunction(() => window.__wm.getZoom() > 14, null, { timeout: 60000 }).catch(async e => { throw Error('the map did not go to the placed turbine: ' + JSON.stringify(await p.evaluate(() => ({ zoom: window.__wm.getZoom(), moving: window.__wm.isMoving(), simulated: NordlSim.on, items: NordlSim.items.length }))), { cause: e }); }); await shown(p, ['turbine']);
    for (const w of [761, 900, 1000]) {
      await p.setViewportSize({ width: w, height: 640 }); await p.waitForTimeout(250); assert.deepEqual(await outside(p, '.wm-top, .wm-top *, .wm-base'), []);
      const r = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return [r('.wm-top').right, r('.wm-base').left, r('.wm-panel-toggle').right]; });
      assert.ok(r[0] <= r[1] && r[2] <= r[0], `header clear of the style bar at ${w}: ${r}`);
    }
    assert.deepEqual(p.errors, []); console.log('PASS storage');
  } finally { await browser.close(); }
}
(async () => { for (let n = 0; n < Number(process.env.TIMES || 6); n++) { const r = await Promise.allSettled([storage(), power(1200, 760), power(390, 844), power(390, 844), power(390, 844)]); r.filter(x => x.status === 'rejected').forEach(x => console.log('OTHER ' + String(x.reason && x.reason.message).slice(0, 200))); } })();
