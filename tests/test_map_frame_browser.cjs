// The shared map area on a page of its own: tests/map-frame-example.html, which has nothing from the front page. ENERGY_TEST_URL is the root of the repository or the build.
// Run: python -m http.server 8766, then ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_map_frame_browser.cjs
'use strict';
const assert = require('node:assert/strict'), { chromium } = require('playwright'), path = require('node:path'), PAGE = require('node:fs').readFileSync(path.join(__dirname, 'map-frame-example.html'), 'utf8');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS; let n = 0; const ok = t => { n++; console.log('ok -', t); };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const [width, height] of [[1280, 800], [360, 740]]) {
      const p = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/map-frame-test', r => r.fulfill({ contentType: 'text/html', body: PAGE }));
      for (const f of ['living-map.js', 'map-frame.js', 'map-frame.css', 'data/living-map-v1.json', 'data/living-map-layers-v1.json']) await p.route('**/' + f, r => r.fulfill({ path: path.join(__dirname, '..', f) }));
      await p.goto(new URL('map-frame-test', base).href); await p.locator('#list li').first().waitFor({ timeout: 20000 });
      const report = () => p.evaluate(() => { const { at, ...r } = frame.map.report(); return r; }), text = q => p.locator(q).innerText();
      assert.match(await text('.nl-m-h1'), /Where water makes power/); assert.equal(await p.locator('.nl-m-figs .nl-m-num').count(), 4); assert.match(await p.locator('.nl-m-key').textContent(), /Hydro/); assert.doesNotMatch(await p.locator('.nl-m-key').textContent(), /Nuclear/, 'only the fuel this page shows');
      assert.ok(await p.locator('.nl-m-play').isHidden(), 'no playback without a clock'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (shots) await p.screenshot({ path: `${shots}/frame-${width}.png` });
      await p.locator('[data-map=countries]').click(); await p.waitForTimeout(600); const m = await report(); assert.ok(m.colours > 3 && m.texts > 5, width + ' ' + JSON.stringify(m)); assert.match(await p.locator('.nl-m-key').textContent(), /Grey: no figure/);
      await p.locator('.nl-m-ly summary').click(); await p.locator('.nl-m-ly input[value=arrows]').check(); await p.waitForTimeout(100); assert.equal((await report()).marks, 2); assert.match(await p.locator('.nl-m-key').textContent(), /not measured/); if (shots) await p.screenshot({ path: `${shots}/frame-b-${width}.png` }); await p.keyboard.press('Escape');
      await p.locator('#list li').first().click(); const k = await p.locator('#list li').first().getAttribute('data-k'); assert.equal(await p.locator('.nl-m-card select').inputValue(), k, 'the content chooses on the map');
      await p.waitForFunction(() => !/Loading/.test(document.querySelector('.nl-m-cardin').textContent), null, { timeout: 15000 }); for (const t of [/water power/, /capacity in the 2021 list/, /Data centres/, /Out of service now/]) assert.match(await text('.nl-m-cardin'), t);
      await p.locator('.nl-m-card select').selectOption('SE'); assert.equal(await p.locator('#list li[data-k=SE]').evaluate(e => e.style.fontWeight), '700', 'the map chooses in the content');
      assert.deepEqual(errors, []); await p.close(); ok(`a page of its own at ${width} px`);
    }
    {
      const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
      await p.route('**/map-frame-test', r => r.fulfill({ contentType: 'text/html', body: PAGE })); for (const f of ['living-map.js', 'map-frame.js', 'map-frame.css']) await p.route('**/' + f, r => r.fulfill({ path: path.join(__dirname, '..', f) })); await p.route('**/data/living-map-*', r => r.abort());
      await p.goto(new URL('map-frame-test', base).href); await p.waitForFunction(() => /could not be loaded/.test(document.querySelector('.nl-m-lost').textContent), null, { timeout: 15000 }); await p.close(); ok('lost files are said');
    }
    for (const [width, height] of [[1280, 800], [390, 844]]) {
      // rings that move, also left of the map: the drawing must not stop
      const p = await browser.newPage({ viewport: { width, height }, reducedMotion: 'no-preference' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/map-frame-test', r => r.fulfill({ contentType: 'text/html', body: PAGE })); for (const f of ['living-map.js', 'map-frame.js', 'map-frame.css', 'data/living-map-v1.json', 'data/living-map-layers-v1.json']) await p.route('**/' + f, r => r.fulfill({ path: path.join(__dirname, '..', f) }));
      await p.goto(new URL('map-frame-test', base).href); await p.locator('#list li').first().waitFor({ timeout: 20000 });
      await p.evaluate(() => { const ring = at => ({ at, kind: 'ring', size: 8, colour: '#ff9a4d', html: '' }); frame.map.set({ marks: [ring([-40, 45]), ring([-25, 60]), ring([10, 50])] }); }); assert.equal(await p.evaluate(() => frame.map.report().rings), 3); await p.waitForTimeout(400);
      const was = await p.evaluate(() => frame.map.report().frames); await p.waitForTimeout(1800); assert.deepEqual(errors, []); assert.ok(await p.evaluate(() => frame.map.report().frames) > was, 'the map still moves'); await p.close(); ok(`rings left of the map ${width}`);
    }
    for (const [width, height] of [[1280, 800], [390, 844]]) {
      // one page, several places: old addresses, the globe, the back button
      const p = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' }), errors = [], PLACES = require('node:fs').readFileSync(path.join(__dirname, 'map-frame-places.html'), 'utf8'); p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/power-map-test*', r => r.fulfill({ contentType: 'text/html', body: PLACES })); for (const f of ['living-map.js', 'map-frame.js', 'map-frame.css', 'data/living-map-v1.json', 'data/living-map-layers-v1.json', 'data/living-map-world-v1.json', 'data/living-map-shapes-v1.json']) await p.route('**/' + f, r => r.fulfill({ path: path.join(__dirname, '..', f) }));
      const report = () => p.evaluate(() => { const { at, ...r } = frame.map.report(); return r; }), text = q => p.locator(q).innerText(), place = () => p.evaluate(() => frame.state().place), here = () => p.locator('[data-place][aria-pressed=true]').getAttribute('data-place');
      const open = async q => { await p.goto(new URL('power-map-test' + q, base).href); await p.waitForFunction(() => !/…/.test(document.querySelector('.nl-m-figs').textContent), null, { timeout: 20000 }); await p.waitForTimeout(200); };
      const where = { '': 'world', '?region=world': 'world', '?region=europe': 'europe', '?region=EU': 'europe', '?region=north-america': 'north-america', '?region=south-america': 'south-america', '?region=asia': 'asia', '?region=china': 'china', '?region=nowhere': 'world' }, seen = new Set();
      for (const [q, k] of Object.entries(where)) { await open(q); assert.equal(await place(), k, q); assert.equal(await here(), k); const seat = await p.locator(`[data-place=${k}]`).boundingBox(); assert.ok(seat.x >= 0 && seat.x + seat.width <= width, k + ': the chosen button can be seen'); const m = await report(); assert.equal(m.area, k === 'europe' ? 'europe' : 'world'); assert.ok(m.shapes > 40); seen.add(m.at0.map(v => v.toFixed(1)).join()); if (shots && q) await p.screenshot({ path: `${shots}/place-${k}-${width}.png` }); }
      assert.equal(seen.size, 6, 'each place stands somewhere of its own'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      { // the large file is slow, then lost: the countries stand there all the same, nothing is counted from the small file, and what is missing is said
        let lose; const wait = new Promise(r => { lose = r; }); await p.route('**/data/living-map-world-v1.json*', async r => { await wait; await r.fulfill({ status: 404, body: '' }); });
        await p.goto(new URL('power-map-test?region=world', base).href); await p.waitForFunction(() => frame.map.report().shapes > 170, null, { timeout: 15000 }); assert.equal(await p.evaluate(() => frame.layers), null); assert.ok(await p.locator('.nl-m-card select option').count() > 170);
        lose(); await p.waitForFunction(() => /could not be loaded/.test(document.querySelector('.nl-m-lost').textContent), null, { timeout: 15000 }); assert.ok((await report()).shapes > 170); await p.unroute('**/data/living-map-world-v1.json*'); }
      { // a line and an area of the page's own: drawn, pointed at, and the arrow of a long row goes away when its last button can be pressed
        await open('?region=china'); await p.locator('.nl-m-ly summary').click(); await p.locator('.nl-m-ly input[value=places]').check(); await p.locator('.nl-m-ly summary').click(); await p.waitForTimeout(300); const c = p.locator('.nl-m-canvas'), b = await c.boundingBox();
        const s = await p.evaluate(() => { const e = document.querySelector('.nl-m-canvas'), x = e.getContext('2d').getImageData(0, 0, e.width, e.height).data; let green = 0; for (let i = 0; i < x.length; i += 4) if (x[i + 1] > 150 && x[i] < 80 && x[i + 2] < 90) green++; return green; }); assert.ok(s > 300, 'the area is drawn: ' + s);
        const r = await report(), [mx, my] = r.globe; assert.deepEqual([r.ways, r.areas, r.marks], [1, 1, 2]); let tips = new Set(); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { await c.dispatchEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: b.x + mx + i * 14, clientY: b.y + my + j * 14 }); tips.add(await p.locator('.nl-m-tip').textContent()); } assert.ok(tips.has('A square'), [...tips].join('|'));
        if (width < 760) { const row = p.locator('[data-row=places]'); await row.evaluate(e => { e.scrollLeft = 1e5; }); await p.waitForTimeout(150); assert.equal(await row.locator('.nl-m-next').isVisible(), false); await row.evaluate(e => { e.scrollLeft = 0; }); await p.waitForTimeout(150); assert.equal(await row.locator('.nl-m-next').isVisible(), true); } }
      await open('?region=china'); assert.deepEqual(await p.locator('.nl-m-card select option').evaluateAll(a => a.map(o => o.value)), ['', 'CN']); assert.match(await p.locator('.nl-m-key').textContent(), /Provinces are not[^]*60.MW or more/); const few = await text('.nl-m-figs');
      await p.locator('[data-map=gas]').click(); assert.equal(await place(), 'china', 'another map keeps the place'); await p.locator('[data-map=plants]').click();
      await p.locator('[data-place=asia]').click(); await p.waitForTimeout(150); assert.match(p.url(), /region=asia/); assert.notEqual(await text('.nl-m-figs'), few); assert.equal(await text('#below'), 'Asia'); assert.ok(await p.locator('.nl-m-card select option').count() > 30);
      await p.locator('[data-place=europe]').click(); await p.waitForTimeout(150); assert.equal((await report()).area, 'europe'); await p.goBack(); assert.equal(await place(), 'asia', 'the back button'); assert.equal(await text('#below'), 'Asia');
      // the globe: a country by click and list, its card, turning it, the page's own points only on the side we see
      await p.locator('[data-place=world]').click(); await p.waitForTimeout(150); const c = p.locator('.nl-m-canvas'), box = await c.boundingBox(), at = await p.evaluate(() => frame.map.report().at('EG')); await c.click({ position: { x: at[0], y: at[1] } }); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'EG');
      assert.match(await text('.nl-m-cardin'), /plants with [^]*capacity in the 2021 list[^]*Data centres/); assert.doesNotMatch(await text('.nl-m-cardin'), /Out of service|Loading/); await p.locator('[data-zoom="0"]').click(); await p.waitForTimeout(100);
      const lon = (await report()).at0[0]; await c.scrollIntoViewIfNeeded(); const b = await c.boundingBox(), y = b.y + Math.min(b.height, height - b.y) * .4, x = b.x + b.width * .55; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x - 120, y, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(100); assert.ok((await report()).at0[0] > lon + 5, 'the globe turns');
      await p.evaluate(() => frame.country('AU')); await p.waitForTimeout(100); assert.ok((await p.evaluate(() => frame.map.report().at('AU')))[2] > .9, 'a chosen country comes to the front'); assert.ok((await p.evaluate(() => frame.map.report().at('CA')))[2] < 0.1, 'and the other side is hidden');
      await p.locator('.nl-m-ly summary').click(); assert.equal(await p.locator('.nl-m-ly label:visible').count(), 4, 'no flows and outages on the globe'); assert.deepEqual(errors, []); await p.close(); ok(`several places on one page, old addresses and the globe at ${width} px`);
    }
    console.log(`PASS ${n} checks of the shared map area`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
