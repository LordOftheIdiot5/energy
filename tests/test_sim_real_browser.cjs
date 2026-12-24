// Real things in a build on the Simulated map: show what is here, add, change, close, replace, put back, build around, save, open, undo, the limits,
// a size nobody knows, a thing that is gone from our data, the keyboard, and nothing of it on the ordinary map. Uses the public build (ENERGY_TEST_URL).
const assert = require('node:assert/strict'), fs = require('node:fs'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const PLANT = { id: 1, kind: 'gas', name: 'Unknown size', lon: 10.8, lat: 59.95, size: null, real: { of: 'plant', source: 'Old source', date: '2020-01', was: { kind: 'gas', name: 'Unknown size', mw: null } } };
const outside = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => !e.closest('.wm-sr') && !e.matches('option')).map(e => [e.tagName + '.' + e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.left < -1 || r.right > innerWidth + 1)).map(x => x[0]), sel);

async function run(width, height) {
  const phone = width < 760, HOME = phone ? [10.00, 59.93] : [10.4, 59.9],      // on a phone the view is narrow: next to a few power plants
    browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let tell = async () => '';
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce', acceptDownloads: true }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 400)));
    tell = async () => JSON.stringify({ errors, page: await p.evaluate(() => ({ simulated: !!window.NordlSim && NordlSim.on, map: !!(window.__wm && window.__wm.getLayer), here: (document.querySelector('[data-here]') || {}).innerText, status: document.querySelector('#wmStatus').textContent, info: document.querySelector('#wmInfo').innerText.slice(0, 300) })).catch(String) });
    const start = async () => { await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot') && window.__wm.getLayer('real-here-line'), null, { timeout: 60000 }); };
    const items = () => p.evaluate(() => NordlSim.items), links = () => p.evaluate(() => NordlSim.links), changes = () => p.evaluate(() => NordlSim.changes()), view = () => p.evaluate(() => NordlReal.view && Object.fromEntries(['plant', 'station', 'line'].map(k => [k, NordlReal.view[k].length])));
    const click = s => p.locator(s).first().evaluate(b => b.click()), info = () => p.locator('#wmInfo').innerText(), list = () => p.locator('#wmSim').evaluate(e => e.textContent), drawn = id => p.evaluate(async id => (await window.__wm.getSource(id).getData()).features.length, id);
    const look = async v => { await p.waitForTimeout(400); await p.waitForFunction(() => !window.__wm.isMoving()); await p.evaluate(v => { window.__wm.jumpTo(v); }, v); },      // adding, choosing and opening move the map a moment later: let that end first
       menu = async () => { if (phone && !await p.locator('#wmPanel').isVisible()) await p.locator('.wm-panel-toggle').click(); }, shot = async n => { if (shots) { await p.waitForTimeout(900); await p.screenshot({ path: `${shots}/real_${n}_${width}.png` }); } };
    const real = id => p.evaluate(id => document.querySelector(`[data-real="${id}"]`) || null, id), still = () => p.waitForFunction(() => !window.__wm.isMoving());
    const row = (of, test = () => true) => p.evaluate(([of, t]) => { const f = eval(t); const x = NordlReal.view[of].find(f); return x && { id: x.id, title: NordlReal.title(x), mw: x.mw, kvs: x.kvs, kv: x.kv, lon: x.lon, lat: x.lat }; }, [of, String(test)]);
    const choose = async t => { await p.evaluate(id => NordlReal.card(NordlReal.get(id)), t.id); };
    await start(); await look({ center: HOME, zoom: 9.2, pitch: 0 }); await still(); await menu();
    assert.equal(await drawn('real-here'), 0, 'nothing real before it is asked for'); await shot('start');

    // 1. show what is here, with the keyboard; the lists follow the map
    await p.locator('[data-real="show"]').focus(); await p.keyboard.press('Enter'); await p.waitForFunction(() => NordlReal.view && NordlReal.view.line.length, null, { timeout: 30000 });
    const v = await view(); assert.ok(v.plant && v.station > 20 && v.line > 50, JSON.stringify(v)); assert.equal(await drawn('real-here'), v.plant + v.station + v.line); assert.equal(await p.locator('#wmSimNote').textContent(), 'Teal is yours, amber is real'); await shot('here');
    await menu(); assert.deepEqual(await outside(p, '#wmPanel *'), []); assert.match(await p.locator('[data-here]').innerText(), /Power plants/); await shot('list');
    await look({ center: HOME, zoom: 5.5, pitch: 0 }); await still(); await p.waitForFunction(() => NordlReal.view.min === 200); assert.match(await list(), /Lines and substations under 200 kV: zoom in to see them/); await look({ center: HOME, zoom: 9.2, pitch: 0 }); await still(); await p.waitForFunction(() => NordlReal.view.min === 0);

    // 2. a real plant from the list, by keyboard: its values and how sure they are; then into the plan
    const b = p.locator('[data-real^="plant"]').first(); await b.focus(); await p.keyboard.press('Enter'); await p.locator('[data-add]').waitFor(); let t = await info(); assert.match(t, /Real · /i); assert.match(t, /MW From source/); assert.ok(t.includes('“From source” means we read it there. We did not measure it ourselves.') && !/Measured/.test(t), t); assert.match(t, /Global Energy Monitor/); assert.match(t, /data of 20\d\d-\d\d/); assert.deepEqual(await items(), [], 'looking adds nothing'); await still(); await shot('card'); assert.deepEqual(await outside(p, '#wmInfo *'), []);
    await p.locator('[data-add]').focus(); await p.keyboard.press('Enter'); let [a] = await items(); assert.ok(a.real && a.real.was.mw === a.size && a.size >= 20); assert.equal((await changes())[0].state, 'same'); assert.equal((await changes())[0].gone, false); assert.match(await list(), /Real, as it is/); assert.ok(!(await list()).includes('not connected'), 'we do not know how a real plant is connected, and do not claim it is not');
    assert.ok(await p.evaluate(() => !NordlReal.view.plant.some(x => x.name === NordlSim.items[0].name)), 'not twice on the map'); await still(); await shot('added'); assert.deepEqual(await outside(p, '#wmInfo *'), []);

    // 3. bigger, undo, redo, put back; another kind; closed
    const size = p.locator('[data-r="size"]'), mw = a.size; await size.fill(String(mw * 2)); await size.press('Tab'); assert.equal((await items())[0].size, mw * 2); assert.match(await list(), /Real, changed by you/); assert.match(await info(), /As it really is/);
    await click('[data-act="undo"]'); assert.deepEqual(await items(), [a], 'undo across a change to a real thing'); await click('[data-act="redo"]'); assert.equal((await items())[0].size, mw * 2); await click('[data-r="back"]'); assert.deepEqual(await items(), [a]);
    await size.fill('0'); await size.press('Tab'); assert.deepEqual(await items(), [a], 'no plant of 0 MW: it is closed instead');
    const other = a.kind === 'solar' ? 'gas' : 'solar'; await p.locator('[data-r="kind"]').selectOption(other); let ch = (await changes())[0]; assert.deepEqual([ch.state, ch.was.kind, ch.now.kind, ch.now.mw], ['changed', a.kind, other, mw]);
    await click('[data-r="close"]'); ch = (await changes())[0]; assert.deepEqual([ch.state, ch.now, ch.was.mw], ['closed', null, mw]); assert.match(await info(), /Closed in your plan only/); assert.match(await list(), /Can make0 MW/); await shot('closed'); await click('[data-r="back"]'); assert.deepEqual(await items(), [a]);

    // 4. a substation: its size is not known, but the visitor can type a number; something new connects to it like to anything else
    const s = await row('station', x => x.name && x.kvs.length > 1 && x.kvs.some(k => k >= 100)); await choose(s); assert.match(await info(), /Size\s+Not known/); await click('[data-add]'); let i = (await items())[1]; assert.deepEqual([i.kind, i.size, i.real.of], ['substation', null, 'station']); assert.match(await info(), /We do not know its real size/);
    await p.locator('[data-r="size"]').fill('400'); await p.locator('[data-r="size"]').press('Tab'); ch = (await changes())[1]; assert.deepEqual([ch.state, ch.was.mva, ch.now.mva], ['changed', null, 400]); assert.match(await list(), /400 MVA, your number/); await click('[data-r="back"]'); assert.deepEqual((await items())[1], i, 'back to not known');
    await menu(); const pick = p.locator('[data-pick="datacentre"]'); if (!await pick.isVisible()) await p.locator('#wmSim details', { has: pick }).locator('summary').click(); await pick.click(); await look({ center: [s.lon + .05, s.lat + .02], zoom: 11, pitch: 0 }); await p.locator('[data-middle]').click();
    await p.waitForFunction(() => document.querySelector('[data-find] [data-build]') || document.querySelector('[data-find] ul'), null, { timeout: 30000 }); await click('[data-from="line"]'); await p.locator('#wmPlace select').selectOption(String(i.id));
    let l = await links(); assert.deepEqual([l.length, l[0].a, l[0].b], [1, { item: 3 }, { item: 2 }]); assert.ok(s.kvs.includes(l[0].kv), 'the voltage is one the real substation has'); assert.match(await list(), /New, placed by you/); assert.ok(!(await p.evaluate(() => NordlSim.faults)).some(f => /too small: .* through transformers/.test(f.text)), 'no verdict on a size we do not know');
    await click('[data-go="3"]'); await p.waitForFunction(() => document.querySelector('[data-result] [data-row="grid"]'), null, { timeout: 30000 }); assert.ok((await p.locator('[data-result]').innerText()).includes(s.title), 'the answer knows it is connected to the real grid');
    await click('[data-go="2"]'); await click('[data-r="close"]'); assert.ok((await p.evaluate(() => NordlSim.faults)).some(f => f.bad && f.text.includes('taken away in your plan'))); await click('[data-act="undo"]');
    // taken out of the plan: the new line stays, on the real substation; undo brings the copy back
    const full = [await items(), await links()]; await click('[data-r="out"]'); l = await links(); assert.deepEqual([(await items()).length, l.length, l[0].b.name], [2, 1, s.title.slice(0, 60)]); assert.ok(l[0].b.at); await click('[data-act="undo"]'); assert.deepEqual([await items(), await links()], full);

    // 5. a line: voltage, circuits, taken away, put back; a real line is never called full or empty
    await click('[data-do="done"]').catch(() => {}); await look({ center: HOME, zoom: 9.2, pitch: 0 }); await still(); const w = await row('line', x => x.ends[0] && x.ends[1] && x.kv >= 100); await choose(w); assert.match(await info(), /Load today\s+Not known/); await click('[data-add]'); l = await links(); let r = l[l.length - 1]; assert.deepEqual([r.real.of, r.kv], ['line', w.kv]); await still();
    t = await info(); assert.match(t, /How much of that is free is not known/); assert.ok(!/Carries at most/.test(t)); await shot('line'); assert.deepEqual(await outside(p, '#wmInfo *'), []); const other_ = w.kv === 300 ? '420' : '300';
    await p.locator('[data-r="kv"]').selectOption(other_); await p.locator('[data-r="circuits"]').fill('2'); await p.locator('[data-r="circuits"]').press('Tab'); ch = (await changes()).find(x => x.of === 'line'); assert.deepEqual([ch.state, ch.now.kv, ch.now.circuits, ch.was.kv], ['changed', +other_, 2, w.kv]);
    await click('[data-r="close"]'); assert.match(await info(), /Taken away in your plan only/); await click('[data-r="back"]'); assert.deepEqual((await links()).find(x => x.real), r);

    // 6. to a file and back; the file says which are copies; an old file still opens
    await menu(); const all = [await items(), await links()], [d] = await Promise.all([p.waitForEvent('download'), click('[data-act="save"]')]), text = fs.readFileSync(await d.path(), 'utf8'); assert.equal(JSON.parse(text).schemaVersion, 2);
    await click('[data-act="clear"]'); assert.deepEqual([await items(), await links()], [[], []]); await p.evaluate(t => NordlSim.read(t), text); assert.deepEqual([await items(), await links()], all); await start(); assert.deepEqual([await items(), await links()], all, 'kept on this device'); await p.waitForFunction(() => NordlSim.changes().every(x => x.gone === false), null, { timeout: 30000 });
    const old = { schemaVersion: 1, note: 'A build from the Nordl Energy Simulated map. Not real sites.', items: [{ id: 1, kind: 'datacentre', name: 'Old', lon: 10.7, lat: 59.94, size: 100, turn: 0 }], links: [{ id: 1, type: 'line', a: { item: 1 }, b: { at: [10.6, 59.9], name: 'Hamang', kvs: [300, 132] }, via: [], kv: 132, circuits: 1 }] };
    await p.evaluate(t => NordlSim.read(t), JSON.stringify(old)); assert.deepEqual([await items(), await links(), await changes()], [old.items, old.links, []], 'an old file opens as it was'); assert.ok(!(await list()).includes('Real, as it is'));

    // 7. nobody knows its size, and it is no longer in our data; a damaged copy never passes as something new
    await p.evaluate(t => NordlSim.read(t), JSON.stringify({ schemaVersion: 2, items: [PLANT, { ...PLANT, id: 2, real: { of: 'plant' } }, { ...old.items[0], id: 3 }], links: [] })); assert.deepEqual((await items()).map(x => [x.id, x.size]), [[1, null], [3, 100]]);
    await p.waitForFunction(() => document.querySelector('#wmSim').textContent.includes('not found in our data now'), null, { timeout: 30000 }); t = await list(); assert.match(t, /size not known/); assert.match(t, /1 without a known size is left out/); assert.match(t, /Can make0 MW/); assert.ok(!/NaN|undefined|null/.test(t), t);
    await click('[data-go="1"]'); t = await info(); assert.match(t, /can no longer find it for certain in our data/); assert.match(t, /Size\s+Not known/); assert.ok(!/NaN|undefined|null/.test(t), t); assert.equal((await changes())[0].gone, true);

    // 8. the limit counts them; Delete takes one out, Ctrl+Z brings it back
    await p.evaluate(o => NordlSim.read(JSON.stringify({ schemaVersion: 1, items: Array.from({ length: 200 }, (x, n) => ({ ...o, id: n + 1, lon: 10 + n / 1000 })), links: [] })), old.items[0]); await look({ center: HOME, zoom: 9.2, pitch: 0 }); await still(); await menu(); if (!await p.evaluate(() => NordlReal.on)) await click('[data-real="show"]'); await p.waitForFunction(() => NordlReal.view && NordlReal.view.plant.length);
    await choose(await row('plant')); await click('[data-add]'); assert.equal((await items()).length, 200); assert.match(await p.locator('#wmStatus').innerText(), /can hold 200 things/);
    await click('[data-act="clear"]'); await choose(await row('plant')); await click('[data-add]'); assert.equal((await items()).length, 1); await p.keyboard.press('Delete'); assert.equal((await items()).length, 0); await p.keyboard.press('Control+z'); assert.equal((await items()).length, 1);
    // pressed on the map itself, not in a list; and it cannot be dragged away
    if (!phone) {
      await click('[data-do="done"]'); await look({ center: HOME, zoom: 9.2, pitch: 0 }); await still(); 
      const q = await (await p.waitForFunction(() => { const m = window.__wm, i = NordlSim.items[0]; for (const s of NordlReal.view.station) { const q = m.project([s.lon, s.lat]); if (q.x < 430 || q.x > 1100 || q.y < 150 || q.y > 640) continue; const h = NordlReal.hit(q); if (h && h.id === s.id) return [q.x, q.y, NordlReal.title(s)]; } return null; }, null, { timeout: 30000 })).jsonValue(); await p.mouse.click(q[0], q[1]); await p.locator('[data-add]').waitFor(); assert.ok((await info()).includes(q[2]));
      const was = (await items())[0]; await look({ center: [was.lon, was.lat], zoom: 9.2 }); await still(); const z = await p.evaluate(() => { const i = NordlSim.items[0], q = window.__wm.project([i.lon, i.lat]); return [q.x, q.y]; }); await p.mouse.move(...z); await p.mouse.down(); await p.mouse.move(z[0] + 60, z[1] + 40, { steps: 5 }); await p.mouse.up(); assert.deepEqual((await items())[0], was, 'a real thing stays where it is');
    }

    // 9. another map style keeps it; the ordinary map has none of it, and no real layer of its own is changed
    if (phone) await p.evaluate(() => document.querySelector('[data-base="satellite"]').click()); else await p.locator('[data-base="satellite"]').click(); await p.waitForFunction(() => window.__wm.getLayer('sat') && window.__wm.getLayer('real-here-line') && window.__wm.getLayer('sim-dot'), null, { timeout: 30000 }); assert.ok(await drawn('real-here') > 0);
    await p.evaluate(() => document.querySelector('[data-mode="real"]').click()); for (const id of ['real-here', 'sim', 'sim-links', 'sim-real', 'sim-draft']) assert.equal(await drawn(id), 0, id + ' on the ordinary map'); assert.equal(await p.evaluate(() => NordlReal.on), false); assert.ok(!await p.locator('#wmInfo').isVisible());
    await p.evaluate(() => document.querySelector('[data-mode="sim"]').click()); assert.equal((await items()).length, 1); assert.equal(await drawn('real-here'), 0, 'off until asked for again');
    // outside the Nordic countries it says so
    await look({ center: [2.3, 48.8], zoom: 9, pitch: 0 }); await still(); await menu(); await click('[data-real="show"]'); await p.waitForFunction(() => /Norway, Sweden, Finland and Denmark so far/.test(document.querySelector('[data-here]').textContent), null, { timeout: 30000 });
    assert.deepEqual(errors, []); console.log('PASS real things in a build', width);
  } catch (e) { console.error(width, await tell()); throw e; } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
