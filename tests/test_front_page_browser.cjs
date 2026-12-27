// The new front page in a browser: tests/front-page.html (the same scripts and data as the site) at ENERGY_TEST_URL, the root of the repository.
// Every width in light and dark: nothing wider than the screen, no text under 14 px, buttons at least 44 px, no script errors.
// Then what the map does: layers, country, playback, hours without flows, old flows, the world.
// Run: python -m http.server 8766, then ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_front_page_browser.cjs
'use strict';
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const path = require('node:path'), PAGE = require('node:fs').readFileSync(path.join(__dirname, 'front-page.html'), 'utf8');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, flat = x => x.replace(/\s+/g, ' ').trim();
const SIZES = [[1440, 900], [768, 1024], [390, 844], [360, 740]];
let n = 0; const ok = name => { n++; console.log('ok -', name); };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const open = async (width, height, scheme, more) => {
    const p = await browser.newPage({ viewport: { width, height }, colorScheme: scheme, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
    await p.route('**/front-page-test', r => r.fulfill({ contentType: 'text/html', body: PAGE }));
    // not in the public build before index.html uses them, so they come from the repository
    for (const f of ['front-text.js', 'living-map.js', 'map-frame.js', 'map-extras.js', 'map-frame.css', 'front-page.js', 'front-page.css', 'data/living-map-v1.json', 'data/living-map-layers-v1.json', 'data/living-map-world-v1.json', 'data/living-map-shapes-v1.json', 'data/living-map-lines-v1.json']) await p.route('**/' + f, r => r.fulfill({ path: path.join(__dirname, '..', f) }));
    if (more) await more(p); await p.goto(new URL('front-page-test', base).href, { waitUntil: 'domcontentloaded' }); const lost = []; p.on('requestfailed', r => lost.push(r.url() + ' ' + r.failure().errorText));
    await p.locator('.fp-cards h2').first().waitFor({ timeout: 30000 }).catch(async e => { throw new Error(`The page did not draw at ${width} ${scheme}. It says: ${flat(await p.locator('#ov2').innerText()).slice(0, 200)}. Errors: ${errors}. Lost: ${lost}. ${e.message.split('\n')[0]}`); }); return { p, errors };
  };
  try {
    for (const [w, h] of SIZES) for (const scheme of ['light', 'dark']) {
      const { p, errors } = await open(w, h, scheme), label = `${w} ${scheme}`; await p.waitForFunction(() => NordlFront.frame.map.report().shapes > 40, null, { timeout: 15000 }); await p.waitForTimeout(700);
      const r = await p.evaluate(() => {
        const shown = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, name = e => e.className.baseVal ?? e.className;
        const small = [], low = [], walk = document.createTreeWalker(document.querySelector('#ov2'), NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (!walk.currentNode.data.trim() || !shown(e) || e.closest('svg,.ov2-sr,style')) continue; if (parseFloat(getComputedStyle(e).fontSize) < 14) small.push(name(e) + ':' + walk.currentNode.data.trim().slice(0, 30)); }
        document.querySelectorAll('#ov2 :is(button,select,summary,label,input:not([type=checkbox]))').forEach(e => { if (shown(e) && e.getBoundingClientRect().height < 43.5) low.push(e.textContent.trim().slice(0, 30) || e.id); });
        return { wide: document.documentElement.scrollWidth - innerWidth, small: [...new Set(small)].slice(0, 12), low: [...new Set(low)].slice(0, 12), shapes: NordlFront.frame.map.report().shapes, texts: NordlFront.frame.map.report().texts, h1: document.querySelectorAll('h1').length, title: document.querySelector('.nl-m-h1').textContent };
      });
      if (shots) await p.screenshot({ path: `${shots}/front-${w}-${scheme}.png`, fullPage: true });
      assert.deepEqual(errors, [], label); assert.ok(r.wide <= 0, `${label}: ${r.wide} px too wide`); assert.deepEqual(r.small, [], `${label}: text under 14 px`); assert.deepEqual(r.low, [], `${label}: buttons under 44 px`);
      assert.equal(r.h1, 1); assert.ok(r.title.length > 10); assert.ok(r.shapes > 40); await p.close(); ok(`${label}: fits, readable, "${r.title}"`);
    }
    const bad = [];
    // the left column has room above the buttons in every view, also on a low screen, and does not reach the middle of the map
    for (const [w, h, font] of [[1440, 900], [1280, 720], [1440, 900, 'Verdana,"DejaVu Sans"'], [1280, 720, 'Verdana,"DejaVu Sans"']]) { const { p } = await open(w, h, 'light'); if (font) await p.addStyleTag({ content: `.nl-map{--nl-text:${font};--nl-head:${font}}` }); await p.waitForTimeout(900);   // once more with wide letters
      for (const k of await p.locator('[data-map]').evaluateAll(a => a.map(b => b.dataset.map))) { await p.locator(`[data-map=${k}]`).click(); await p.waitForTimeout(250);
        const r = await p.evaluate(() => { const b = q => document.querySelector(q).getBoundingClientRect(), s = b('.nl-m-stage'), say = b('.nl-m-say'), key = b('.nl-m-key'), v = b('[data-row=views]'); return { top: Math.round(say.top - s.top), gap: Math.round(v.top - Math.max(say.bottom, key.bottom)), right: +(key.right / innerWidth).toFixed(2) }; });
        if (!(r.top >= 0 && r.gap >= 0 && r.right < .36)) bad.push(`${w}x${h} ${font ? 'wide letters ' : ''}${k}: ${JSON.stringify(r)}`); } await p.close(); }
    assert.deepEqual(bad, []); ok('the left column fits in every view');
    {
      const { p, errors } = await open(1440, 900, 'dark'), text = async q => flat(await p.locator(q).first().innerText());
      await p.locator('.fp-gasuse .fp-bars').first().waitFor({ timeout: 20000 });
      await p.locator('.fp-cuts').scrollIntoViewIfNeeded(); await p.waitForFunction(() => !/Loading/.test(document.querySelector('.fp-cuts').textContent), null, { timeout: 20000 });   // the live file, or that it is not known
      for (const q of ['.fp-gasuse', '.fp-cuts', '.fp-cards']) assert.ok((await text(q)).length > 60, q);
      const all = await text('.fp-cards'); for (const t of [/frequency/i, /running/i, /import/i, /reservoir|water/i]) assert.match(all, t, 'the detail keeps ' + t);
      const report = () => p.evaluate(() => { const { at, ...r } = NordlFront.frame.map.report(); return r; }), press = async k => { await p.locator(`[data-map=${k}]`).click(); await p.waitForTimeout(120); assert.equal(await p.locator('[data-map][aria-pressed=true]').getAttribute('data-map'), k); };
      await p.waitForFunction(() => !/…/.test(document.querySelector('.nl-m-figs').textContent) && document.querySelectorAll('.nl-m-key span i').length > 5, null, { timeout: 20000 });
      const heads = new Set(), figs = async () => (await p.locator('.nl-m-figs .nl-m-num').allInnerTexts()).map(flat);
      for (const [k, coloured] of Object.entries({ plants: 0, flows: 1, prices: 1, ren: 1, demand: 1, co2: 1, gas: 0, centres: 0, outages: 0, overview: 0 })) {
        await press(k); if (k === 'outages') await p.waitForFunction(() => !/Loading/.test(document.querySelector('.nl-m-lead').textContent), null, { timeout: 15000 });
        const m = await report(), f = await figs(); if (k === 'outages' && f.length && f[0] !== '0') assert.ok(m.rings > 0, 'rings on the map'); heads.add(await text('.nl-m-h1')); assert.equal(m.colours > 0, !!coloured, k + ' colours'); if (shots) await p.screenshot({ path: `${shots}/view-${k}.png` });
        if (coloured && k !== 'flows') assert.ok(m.texts > 8, `${k}: ${m.texts} figures on the map`); if (!['flows', 'outages'].includes(k)) assert.equal(f.length, 4, k + ' figures'); assert.ok(!f.some(t => /NaN|undefined|…|null/.test(t)), `${k}: ${f}`); assert.doesNotMatch(await text('.nl-m-say'), /NaN|undefined/);
      }
      assert.ok(heads.size > 7, [...heads].join(' | ')); ok('eleven map buttons, and the parts that must not be lost');
      await press('gas'); await p.locator('.nl-m-ly summary').click(); await p.locator('.nl-m-ly input[value=centres]').check(); assert.deepEqual((await p.evaluate(() => NordlFront.frame.state().on)).sort(), ['centres', 'pipes', 'plants']); assert.match(await p.locator('.nl-m-key').textContent(), /OpenStreetMap/);
      await p.keyboard.press('Escape'); assert.equal(await p.locator('.nl-m-ly').getAttribute('open'), null); ok('layers can be combined');
      await press('ren'); await p.locator('.nl-m-card select').selectOption('NO'); await p.waitForFunction(() => !/Loading/.test(document.querySelector('.nl-m-cardin').textContent), null, { timeout: 15000 });
      const joined = await text('.nl-m-cardin'); for (const t of [/renewable/, /used|use not known/, /capacity in the 2021 list/, /Data centres/, /Out of service now/, /All its figures and sources/]) assert.match(joined, t); if (shots) await p.screenshot({ path: `${shots}/card.png` });
      await press('prices'); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'NO', 'another map keeps the country'); await p.locator('.nl-m-card select').selectOption(''); await p.waitForTimeout(100);
      const at = await p.evaluate(() => { const r = document.querySelector('.nl-m-canvas').getBoundingClientRect(), q = NordlFront.frame.map.report().at('FR'); return [r.x + q[0], r.y + q[1]]; }); await p.mouse.move(...at); assert.match(await text('.nl-m-tip'), /France/); await p.mouse.click(...at); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'FR', 'a click on the map');
      await p.waitForTimeout(400); const zoom = (await report()).zoom, top = () => p.evaluate(() => scrollY), y0 = await top();
      await p.mouse.wheel(0, -240); await p.waitForTimeout(150); assert.ok((await report()).zoom > zoom, 'the wheel zooms'); assert.equal(await top(), y0, 'and the page stands still');
      for (let i = 0; i < 12 && (await report()).zoom > 1; i++) { await p.mouse.wheel(0, 240); await p.waitForTimeout(60); } assert.ok(Math.abs((await report()).zoom - 1) < .01, 'zoomed out to the whole map');
      await p.mouse.wheel(0, 300); await p.waitForTimeout(200); assert.ok(await top() > y0 + 100, 'then the wheel moves the page'); assert.ok((await report()).zoom > .98); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(400); const out = (await report()).zoom;
      await p.locator('[data-zoom="1.5"]').click(); await p.waitForTimeout(100); assert.ok((await report()).zoom > out); await p.locator('[data-zoom="0"]').click(); assert.equal(await p.locator('.nl-m-card select').inputValue(), ''); ok('a country from the list and the map, zoom, and the page scrolls');
      // each hour: lines only where that hour has flow figures; else it is said. An hour has colours, so Overview gives way to Renewables
      await press('overview'); const hours = +(await p.locator('.nl-m-play input').getAttribute('max')); assert.ok(hours > 6); let none = 0;
      for (const i of [0, Math.floor(hours / 2), hours - 1]) {
        await p.locator('.nl-m-play input').evaluate((e, i) => { e.value = i; e.dispatchEvent(new Event('input', { bubbles: true })); }, i); await p.waitForTimeout(80);
        const m = await report(), key = await p.locator('.nl-m-key').textContent(); assert.ok(m.colours > 1); if (!m.lines) { none++; assert.match(key, /No flow figures for this hour/); } else assert.doesNotMatch(key, /No flow figures/); assert.match(await text('.nl-m-play output'), /UTC$/); }
      assert.equal(await p.locator('[data-map][aria-pressed=true]').getAttribute('data-map'), 'ren'); ok(`playback hours (${none} of 3 without flows)`);
      const before = await text('.nl-m-play output'); await p.locator('.nl-m-play button').click(); await p.waitForTimeout(2600); assert.notEqual(await text('.nl-m-play output'), before); await p.locator('.nl-m-play button').click(); ok('play and pause');
      const still = await report(); await p.waitForTimeout(400); assert.equal((await report()).frames, still.frames, 'nothing is drawn while nothing changes and motion is off');
      await press('world'); await p.waitForFunction(() => !/Loading/.test(document.querySelector('.nl-m-lead').textContent), null, { timeout: 15000 }); assert.ok(await p.locator('.nl-m-play').isHidden());
      assert.match(await text('.nl-m-h1'), /power plants, in \d{3} countries/, 'opens with the lights'); assert.equal((await report()).colours, 0); assert.ok(await p.locator('.nl-m-card details').isVisible());
      for (const l of ['cables', 'lines']) { await p.locator(`.nl-m-key [data-pick=${l}]`).click(); await p.waitForFunction(() => NordlFront.frame.map.report().ways > 900, null, { timeout: 15000 }); assert.match(await p.locator('.nl-m-key').textContent(), /OpenStreetMap/); }
      await p.locator('.nl-m-key [data-pick=pipes]').click(); assert.match(await p.locator('.nl-m-key').textContent(), /Oil pipelines are not on this map/); assert.equal((await report()).ways, 0, 'the power lines are gone again');
      for (const [top, l] of [['shares', 'wind'], ['shares', 'solar'], ['oil', 'crude'], ['oil', 'refining'], ['shares', 'ws']]) { await p.locator(`.nl-m-key [data-pick=${top}]`).click(); await p.locator(`.nl-m-key [data-pick=${l}]`).click(); await p.waitForTimeout(300); assert.deepEqual(await p.locator('.nl-m-key [aria-pressed=true]').evaluateAll(a => a.map(b => b.dataset.pick)), [top, l]); const m = await report(); assert.ok(m.colours > 1 && m.shapes > 150, l); }
      assert.ok(await p.locator('.nl-m-card select option').count() > 150, 'the whole world, not only Europe'); await p.locator('.nl-m-card select').selectOption('CN'); assert.match(await text('.nl-m-cardin'), /China|%/); await p.locator('.nl-m-card select').selectOption('');
      if (shots) await p.screenshot({ path: `${shots}/view-world.png` });
      await press('internet'); await p.waitForFunction(() => /Fibre reaches/.test(document.querySelector('.nl-m-h1').textContent), null, { timeout: 15000 }); assert.ok(await p.locator('.nl-m-play').isHidden(), 'figures for a year have no hours'); assert.match(await p.locator('.nl-m-key').textContent(), /no internet outages/);
      await p.waitForFunction(() => NordlFront.frame.map.report().ways > 100, null, { timeout: 15000 }); assert.equal((await report()).marks, 0, 'masts wait'); await p.locator('.nl-m-card select').selectOption('NO'); assert.match(await text('.nl-m-cardin'), /homes with fibre/); assert.equal(await p.locator('.nl-m-cardin a').getAttribute('href'), 'internet.html');
      for (let i = 0; i < 2; i++) await p.locator('[data-zoom="1.5"]').click(); await p.waitForFunction(() => NordlFront.frame.map.report().marks > 5000, null, { timeout: 15000 }); await press('overview'); assert.equal((await report()).marks, 0); assert.deepEqual(errors, []); await p.close(); ok('the world: lights, lines and five maps with colours');
    }
    {
      // The flows in the file may be days old, and then no line may be drawn. Here the same file is moved in time, so that its newest flows are from the last hour.
      const doc = await (await fetch(new URL('data/europe-grid-v1.json', base))).json(), at = Math.max(...Object.values(doc.flows).map(f => f.latest ? Date.parse(f.latest.timeUtc) : 0)), by = Math.floor((Date.now() - at) / 3600e3) * 3600e3; delete doc.backup; const newest = new Date(at).toISOString().slice(0, 19) + 'Z';
      Object.values(doc.flows).forEach(f => { if (f.latest) f.latest.timeUtc = newest; });
      const moved = JSON.stringify(doc).replace(/"(20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?)Z?"/g, (m, t) => { const d = new Date(Date.parse(t + 'Z') + by); return isNaN(d) ? m : `"${d.toISOString().slice(0, 19)}Z"`; });
      const { p, errors } = await open(1440, 900, 'dark', p => p.route('**/data/europe-grid-v1.json*', r => r.fulfill({ contentType: 'application/json', body: moved }))), card = async () => flat(await p.locator('.nl-m-cardin').innerText());
      const report = () => p.evaluate(() => { const { at, ...r } = NordlFront.frame.map.report(); return r; });
      await p.locator('[data-map=flows]').click(); await p.waitForFunction(() => NordlFront.frame.map.report().lines > 0, null, { timeout: 15000 }); await p.waitForTimeout(150); const { lines: all, texts } = await report(); assert.ok(all > 40, `${all} lines`); assert.ok(texts > 8);
      assert.match(await p.locator('.nl-m-h1').innerText(), /largest flow goes from|Power between countries/); if (shots) await p.screenshot({ path: `${shots}/front-flows.png` });
      await p.locator('.nl-m-card select').selectOption('DE'); await p.waitForTimeout(200); const own = (await report()).bright; assert.ok(own > 2 && own < all, 'only the lines of the chosen country stay bright'); assert.match(await card(), /Power (coming in from|going out to)/);
      if (shots) await p.screenshot({ path: `${shots}/front-flows-de.png` });
      // with motion the dots move, but only while the map can be seen
      await p.emulateMedia({ reducedMotion: 'no-preference' }); await p.locator('.nl-m-card select').selectOption(''); const f1 = (await report()).frames; await p.waitForTimeout(700); const f2 = (await report()).frames; assert.ok(f2 - f1 > 3, `${f2 - f1} pictures in 0.7 s`);
      await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(500); const f3 = (await report()).frames; await p.waitForTimeout(500); assert.equal((await report()).frames, f3, 'nothing is drawn off the screen'); assert.deepEqual(errors, []); await p.close(); ok(`flows: ${all} lines, ${own} of Germany`);
    }
    console.log(`PASS ${n} checks of the new front page`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
