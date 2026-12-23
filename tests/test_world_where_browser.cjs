// "Where can it go?" on the Simulated map, on a computer and on phones: pick a kind, see the coloured map, tap for why, put it there, clear.
// Uses the public build (ENERGY_TEST_URL). Needs no tiles.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
async function run(width, height, touch) {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' }), p = await c.newPage(), errors = [], asked = []; p.on('pageerror', e => errors.push(String(e))); p.on('request', r => asked.push(r.url()));
    await p.goto(base + 'map.html', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
    assert.ok(!await p.locator('#wmWhere').isVisible(), 'not on the real map'); assert.ok(!asked.some(u => u.includes('nordic-where')), 'the grid is not loaded before it is wanted');
    await p.locator('[data-mode="sim"]').click(); if (touch && !await p.locator('#wmWhere').isVisible()) await p.locator('.wm-panel-toggle').first().click();
    await p.locator('#wmWhere .wm-where > summary').click(); assert.equal(await p.locator('[data-kind]').count(), 6);
    await p.locator('[data-kind="turbine"]').click(); await p.waitForFunction(() => window.NordlWhere.last && document.querySelector('#wmWhere .wm-key'), null, { timeout: 40000 });
    assert.equal(await p.evaluate(() => window.__wm.getLayoutProperty('sim-where', 'visibility')), 'visible'); assert.equal(await p.locator('[data-best]').count(), 5);
    const area = () => p.locator('.wm-key').first().innerText(), first = await area();
    await p.locator('[data-w="country"]').selectOption('Denmark'); await p.waitForFunction(t => { const k = document.querySelector('#wmWhere .wm-key'); return k && k.innerText !== t; }, first, { timeout: 20000 });
    await p.locator('.wm-tune > summary').click(); const dk = await area(); await p.locator('[data-w="noFarm"]').check(); await p.waitForFunction(t => { const k = document.querySelector('#wmWhere .wm-key'); return k && k.innerText !== t; }, dk, { timeout: 20000 });
    const out = await p.evaluate(() => [...document.querySelectorAll('#wmWhere *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map(e => e.tagName + '.' + e.className)); assert.deepEqual(out, [], 'inside the screen');
    if (shots) await p.screenshot({ path: `${shots}/where_menu_${width}.png` });
    await p.locator('[data-w="country"]').selectOption(''); await p.waitForFunction(() => window.NordlWhere.last && window.NordlWhere.last.rules.country === '' && document.querySelector('[data-best]'), null, { timeout: 20000 });
    assert.match(await p.locator('.maplibregl-ctrl-attrib').innerText().catch(() => ''), touch ? /[^]*/ : /Global Wind Atlas/, 'the credit is on the map');
    // the colours really are on the map
    await p.waitForTimeout(500); const drawn = await p.evaluate(() => { const l = window.NordlWhere.last; return l.count; }); assert.ok(drawn[4] > 1000 && drawn[1] > drawn[4]);
    if (shots) { if (touch) await p.locator('[data-act="see"]').click(); await p.waitForTimeout(1500); await p.screenshot({ path: `${shots}/where_map_${width}.png` }); if (touch) await p.locator('.wm-panel-toggle').click(); }
    // a best place explains itself, and a click elsewhere answers too
    await p.locator('[data-best="0"]').click(); await p.waitForSelector('#wmInfo .wm-verdict'); assert.match(await p.locator('#wmInfo').innerText(), /Fits all the limits[^]*Wind[^]*m\/s[^]*Power grid[^]*km to[^]*Nature/);
    await p.waitForTimeout(600); if (shots) await p.screenshot({ path: `${shots}/where_place_${width}.png` });
    await p.locator('#wmInfo .wm-x').click(); await p.waitForTimeout(700); await p.evaluate(() => { window.__wm.jumpTo({ center: [9.8, 61.95], zoom: 9 }); }); await p.waitForTimeout(700); const m = await p.evaluate(() => { const r = window.__wm.getCanvas().getBoundingClientRect(), q = window.__wm.project([9.8, 61.95]); return [r.left + q.x, r.top + q.y]; });
    if (touch) { await p.evaluate(() => { document.body.classList.remove('wm-open'); }); await p.touchscreen.tap(...m); } else await p.mouse.click(...m);
    await p.waitForFunction(() => /protected/.test((document.querySelector('#wmInfo .wm-faults') || {}).innerText || '') && document.querySelector('#wmInfo .wm-verdict.bad'), null, { timeout: 15000 });
    // put one there: it is in the build at that place and size, and the ordinary panel takes over
    await p.locator('[data-put]').click(); const put = await p.evaluate(() => NordlSim.items.map(i => [i.kind, i.size, Math.abs(i.lon - 9.8) < .05, Math.abs(i.lat - 61.95) < .05])); assert.deepEqual(put, [['turbine', 100, true, true]]);
    // only places with published room: every best place says so; the count of each sort is shown without it
    await p.locator('#wmInfo .wm-x').click(); if (touch) await p.locator('.wm-panel-toggle').click(); assert.equal(await p.locator('.wm-room li').count(), 3);
    await p.locator('[data-w="mw"]').fill('20'); await p.locator('[data-w="mw"]').press('Tab'); await p.waitForFunction(() => window.NordlWhere.last.rules.mw === 20 && document.querySelector('.wm-room'), null, { timeout: 20000 });
    await p.locator('[data-w="room"]').check(); await p.waitForFunction(() => window.NordlWhere.last.rules.room && document.querySelector('[data-best]'), null, { timeout: 20000 }); assert.equal(await p.locator('.wm-room').count(), 0);
    if (shots) { await p.locator('[data-w="room"]').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${shots}/where_room_${width}.png` }); }
    await p.locator('[data-best="0"]').click(); await p.waitForFunction(() => /Published as having room/.test((document.querySelector('#wmInfo .wm-faults') || {}).innerText || ''), null, { timeout: 15000 }); assert.ok(await p.locator('#wmInfo .wm-links a').count());
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#wmInfo *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).length), 0); await p.waitForTimeout(500); if (shots) await p.screenshot({ path: `${shots}/where_room_place_${width}.png` });
    // off on the real map, back on the simulated one, gone after Clear
    const sight = () => p.evaluate(() => window.__wm.getLayoutProperty('sim-where', 'visibility')), panel = async () => { if (touch && !await p.locator('#wmWhere').isVisible()) await p.locator('.wm-panel-toggle').first().click(); };
    await p.evaluate(() => NordlSim.set(false)); assert.equal(await sight(), 'none'); await p.evaluate(() => NordlSim.set(true)); assert.equal(await sight(), 'visible');
    await p.evaluate(() => { document.body.classList.remove('wm-detail'); if (innerWidth <= 760) document.body.classList.add('wm-open'); }); await p.locator('#wmWhere [data-act="clear"]').click(); assert.equal(await sight(), 'none'); assert.equal(await p.locator('.wm-key').count(), 0);
    // nothing about the search went out: no address holds a place, a kind or a size
    assert.deepEqual(asked.filter(u => !/model-/.test(u) && /turbine|61\.9|9\.80|noFarm/.test(u.replace(/world-map-models[^ ]*/, ''))), []);
    assert.deepEqual(errors, []); console.log(`where in the browser, ${width}: ok`);
  } finally { await browser.close(); }
}
(async () => { const only = process.env.ONLY; const all = [[1200, 760, false], [390, 780, true], [320, 640, true]].filter(a => !only || String(a[0]) === only); for (const a of all) await run(...a); })().catch(e => { console.error(e); process.exit(1); });
