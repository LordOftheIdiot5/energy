// Real things country by country on the Simulated map, in the page: what is fetched and when, the button for one more country, what is not complete,
// a German plant in a plan and after opening the page again, a file that fails, and the Nordic countries as light as before. Uses the public build (ENERGY_TEST_URL).
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const outside = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => !e.closest('.wm-sr') && !e.matches('option')).map(e => [e.tagName + '.' + e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.left < -1 || r.right > innerWidth + 1)).map(x => x[0]), sel);

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); let tell = async () => '';
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = [], files = []; let broken = '';
    p.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 400))); p.on('request', q => { const m = /world-map\/((?:real|nordic-power|norway-small)[a-z-]*-v1\.json)/.exec(q.url()); if (m) files.push(m[1]); });
    await p.route('**/real-*-v1.json*', r => broken && r.request().url().includes(broken) ? r.abort() : r.continue());
    tell = async () => JSON.stringify({ errors, files, here: await p.locator('[data-here]').innerText().catch(String), status: await p.locator('#wmStatus').textContent().catch(String) });
    const start = async () => { await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot') && window.__wm.getLayer('real-here-line'), null, { timeout: 60000 }); };
    const look = async (center, zoom) => { await p.waitForTimeout(400); await p.waitForFunction(() => !window.__wm.isMoving()); await p.evaluate(v => { window.__wm.jumpTo(v); }, { center, zoom, pitch: 0 }); await p.waitForFunction(() => !window.__wm.isMoving()); };
    const click = s => p.locator(s).first().evaluate(b => b.click()), here = () => p.locator('[data-here]').evaluate(e => e.textContent), lands = () => p.evaluate(() => NordlReal.lands), loaded = l => p.waitForFunction(l => NordlReal.lands.includes(l) && NordlReal.view, l, { timeout: 30000 });
    const menu = async () => { if (phone && !await p.locator('#wmPanel').isVisible()) await p.locator('.wm-panel-toggle').click(); }, shot = async n => { if (shots) { await p.waitForTimeout(900); await p.screenshot({ path: `${shots}/europe_${n}_${width}.png` }); } };

    // 1. nothing before it is asked for; over Germany only the list and Germany, not the Nordic file and not the neighbours
    await start(); await look([8.9, 50.1], 9.2); assert.deepEqual(files.filter(f => f.startsWith('real-')), []); const early = files.length; await menu(); await p.locator('[data-real="show"]').focus(); await p.keyboard.press('Enter'); await loaded('DE');
    assert.deepEqual(files.slice(early), ['real-countries-v1.json', 'real-de-v1.json']); assert.deepEqual(await lands(), ['DE']); const v = await p.evaluate(() => ['plant', 'station', 'line'].map(k => NordlReal.view[k].length)); assert.ok(v[0] >= 2 && v[1] > 10 && v[2] > 20, v.join());
    assert.equal(await p.evaluate(async () => (await window.__wm.getSource('real-here').getData()).features.length), v[0] + v[1] + v[2]); await shot('germany'); await menu();
    let t = await here(); assert.match(t, /Germany is not complete: the power plants here are about \d+% of its installed power\. Calculated/); assert.match(t, /Germany: we show about \d+% of the solar power and \d+% of the wind power\. .*Ember’s figures for 20\d\d \(CC BY 4\.0\)/); assert.match(t, /OpenStreetMap contributors \(ODbL\)/); assert.match(t, /Global Energy Monitor/); assert.doesNotMatch(t, /Norway|NVE/); assert.deepEqual(await outside(p, '#wmPanel *'), []); await shot('list');

    // 2. a German plant: its values and credit, into the plan, larger, before and after; after opening the page again it is still the same one, and its country's file is all that is read
    await p.evaluate(() => NordlReal.card(NordlReal.all.plant.filter(x => x.kind === 'coal' && !x.rough)[0])); t = await p.locator('#wmInfo').innerText(); assert.match(t, /Real · /i); assert.match(t, /MW From source/); assert.match(t, /Global Energy Monitor, .*CC BY 4\.0/); assert.doesNotMatch(t, /not exact/); await shot('card');
    await click('[data-add]'); const [a] = await p.evaluate(() => NordlSim.items); assert.equal(a.real.land, 'DE'); assert.equal(a.size, a.real.was.mw); const size = p.locator('[data-r="size"]'); await size.fill(String(a.size * 2)); await size.press('Tab');
    await p.waitForFunction(() => document.querySelector('[data-effect]') && /installed|at a time|not known/i.test(document.querySelector('[data-effect]').textContent), null, { timeout: 30000 }); assert.doesNotMatch(await p.locator('#wmInfo').innerText(), /NaN|undefined|null/); assert.deepEqual(await outside(p, '#wmInfo *'), []); await shot('larger');
    files.length = 0; await start(); await p.waitForFunction(() => NordlReal.lands.length, null, { timeout: 30000 }); assert.deepEqual(await lands(), ['DE']); assert.deepEqual(files.filter(f => f.startsWith('real-')), ['real-de-v1.json']); assert.deepEqual(await p.evaluate(() => NordlSim.changes().map(x => [x.state, x.gone])), [['changed', false]]);
    await p.evaluate(() => NordlReal.card(NordlReal.all.plant.find(x => x.rough))); assert.match(await p.locator('#wmInfo').innerText(), /Place\s+About right, not exact From source/); await click('#wmInfo .wm-x');

    // 3. on to Poland: said once, a button with the size, nothing fetched before it is pressed; a file that fails says so and the next press works
    await menu(); await look([8.9, 50.1], 9.2); await click('[data-real="show"]'); await p.waitForFunction(() => NordlReal.view && NordlReal.view.line.length, null, { timeout: 30000 }); files.length = 0; await look([19.0, 50.2], 9.2); await p.waitForFunction(() => /press “Show Poland too” under Build/.test(document.querySelector('#wmStatus').textContent), null, { timeout: 15000 });
    await menu(); assert.match(await here(), /What is in Poland is not loaded yet/); assert.match(await p.locator('[data-real-more="PL"]').textContent(), /^Show Poland too \([\d.]+ (kB|MB)\)$/); assert.deepEqual(files, []); await shot('next');
    broken = 'real-pl'; await click('[data-real-more="PL"]'); await p.waitForFunction(() => /Poland did not load\. Press the button to try again/.test(document.querySelector('[data-here]').textContent), null, { timeout: 30000 }); assert.deepEqual(await lands(), ['DE']); broken = '';
    await p.locator('[data-real-more="PL"]').focus(); await p.keyboard.press('Enter'); await loaded('PL'); assert.deepEqual([...new Set(files)], ['real-pl-v1.json']); t = await here(); assert.match(t, /Poland is not complete/); assert.doesNotMatch(t, /did not load|Germany is not complete/); assert.equal(await p.evaluate(() => document.activeElement.dataset.real), 'show', 'the keyboard keeps a place'); assert.ok(await p.evaluate(() => NordlReal.view.plant.some(x => x.land === 'PL'))); await shot('poland');

    // 4. a country we do not have says so, and fetches nothing
    files.length = 0; await look([2.3, 48.8], 9); await p.waitForFunction(() => /This works in Norway, .*Germany so far\. Move the map there/.test(document.querySelector('[data-here]').textContent), null, { timeout: 15000 }); assert.deepEqual(files, []); assert.equal(await p.locator('[data-real-more]').count(), 0);

    // 5. in Norway: the Nordic files and the small list, no other country
    await p.evaluate(() => { NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [], links: [] })); }); files.length = 0; await start(); await look([10.4, 59.9], 9.2); await menu(); await click('[data-real="show"]'); await loaded(''); assert.deepEqual([...new Set(files)].sort(), ['nordic-power-v1.json', 'norway-small-hydro-v1.json', 'real-countries-v1.json']); assert.deepEqual(await lands(), ['']); assert.doesNotMatch(await here(), /is not complete/);
    // the list itself fails: the Nordic countries still work
    broken = 'real-countries'; await start(); await look([10.4, 59.9], 9.2); await menu(); await click('[data-real="show"]'); await loaded(''); assert.ok(await p.evaluate(() => NordlReal.view.line.length > 50)); assert.equal(await p.locator('[data-real-more]').count(), 0);
    assert.deepEqual(errors, []); console.log('PASS real things country by country', width);
  } catch (e) { console.error(width, await tell()); throw e; } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
