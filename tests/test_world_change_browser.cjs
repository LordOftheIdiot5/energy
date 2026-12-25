// Before and after on the Simulated map: real plants, a line and a substation are added, changed and closed, and the panel says what that leads to.
// The expected figures are worked out here from the values NordlSim.changes() gives. Uses the public build (ENERGY_TEST_URL).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const climate = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/world-map/nordic-climate-v1.json'), 'utf8'));
const three = v => +v.toPrecision(3), first = s => { const m = /([\d,.]*\d)( million)?/.exec(s); return m ? +m[1].replace(/,/g, '') * (m[2] ? 1e6 : 1) : null; };
const UNKNOWN = { id: 1, kind: 'gas', name: 'Unknown size', lon: 10.8, lat: 59.95, size: null, closed: true, real: { of: 'plant', source: 'Old source', date: '2020-01', was: { kind: 'gas', name: 'Unknown size', mw: null } } };

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 400)));
    const began = Date.now(); await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.NordlChange && window.__wm && window.__wm.getLayer && window.__wm.getLayer('real-here-line'), null, { timeout: 150000 }); console.log(`map ready after ${Math.round((Date.now() - began) / 1000)} s`, width);
    const click = s => p.locator(s).first().evaluate(b => b.click()), changes = () => p.evaluate(() => NordlSim.changes()), box = p.locator('[data-effect]');
    const add = async (of, test) => { await p.evaluate(([of, t]) => { const f = eval(t); NordlReal.card(NordlReal.all[of].find(f)); }, [of, String(test)]); await click('[data-add]'); };
    const said = async () => { await p.waitForFunction(() => { const e = document.querySelector('[data-effect]'); return e && !e.textContent.includes('Working out'); }, null, { timeout: 30000 }); return box.evaluate(e => e.textContent.replace(/\s+/g, ' ').trim()); };
    const cell = (row, n) => p.locator(`[data-effect] [data-row="change-${row}"] dl dd`).nth(n).evaluate(e => e.textContent);
    const clean = async t => { assert.doesNotMatch(t, /undefined|null|NaN|€/); assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#wmInfo *')].map(e => [e.tagName + '.' + e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.left < -1 || r.right > innerWidth + 1)).map(x => x[0])), [], 'nothing outside the screen'); };
    const shot = async n => { if (shots) { await p.waitForTimeout(700); await p.locator('[data-effect]').evaluate(e => e.scrollIntoView({ block: 'start' })); await p.waitForTimeout(200); await p.screenshot({ path: `${shots}/change_${n}_${width}.png` }); } };
    if (phone) await p.locator('.wm-panel-toggle').click(); await click('[data-real="show"]'); await p.waitForFunction(() => NordlReal.all, null, { timeout: 30000 });

    // 1. a real wind farm in Norway as it is: nothing to say; twice the size: twice the energy, by what Norway's wind farms made
    await add('plant', x => x.kind === 'turbine' && x.mw >= 50 && x.lon > 5 && x.lon < 9 && x.lat > 58 && x.lat < 62); assert.equal(await box.count(), 0, 'nothing is changed yet');
    const [real] = await changes(), mw = real.was.mw, gwh = mw * 8.76 * climate.countries.Norway.fullPowerShare.wind / 100, grams = climate.plants.gramsPerKwh.wind; assert.equal(real.was.kind, 'turbine');
    const size = p.locator('[data-r="size"]'); await size.fill(String(mw * 2)); await size.press('Tab'); let t = await said(); await clean(t);
    assert.match(t, /^Before and after/); assert.match(t, /would make about [\d,.]+ GWh more a year/); assert.match(t, /tonnes a year\. Estimated ?Power it makes/, 'the answer itself is labelled'); assert.ok(!t.includes('not calculated yet'));
    assert.equal(first(await cell('energy', 0)), three(gwh)); assert.equal(first(await cell('energy', 1)), three(gwh * 2)); assert.match(await cell('energy', 2), /more Estimated/); assert.equal(first(await cell('climate', 0)), three(gwh * grams));
    assert.match(t, /Land it takes ?Not known/); assert.match(t, /Not worked out here: The price of power; Whether the grid holds/); await shot('bigger');
    // what is unfolded stays unfolded after the next change
    await p.locator('[data-row="change-energy"] summary').click(); await p.waitForFunction(() => document.querySelector('[data-row="change-energy"]').open); await p.waitForTimeout(100); await size.fill(String(mw * 3)); await size.press('Tab'); await said(); assert.equal(first(await cell('energy', 1)), three(gwh * 3)); assert.ok(await p.locator('[data-row="change-energy"]').evaluate(d => d.open)); await clean(await said()); await shot('open');
    await click('[data-r="close"]'); t = await said(); await clean(t); assert.match(t, /Without .* GWh a year is no longer made/); assert.match(t, /What would make the power instead is not known/); assert.equal(first(await cell('energy', 1)), 0);
    await click('[data-r="back"]'); assert.equal(await box.count(), 0, 'put back: no effect'); await click('[data-r="close"]'); await said();

    // 2. a second plant: the sum of both is said, as an estimate
    await add('plant', x => x.kind === 'hydro' && x.mw >= 100 && x.lon > 6 && x.lon < 9 && x.lat > 59 && x.lat < 61); const wet = (await changes())[1].was.mw;
    // made larger: only what it can give at a time is known. The river gets no more water
    await p.locator('[data-r="size"]').fill(String(wet * 2)); await p.locator('[data-r="size"]').press('Tab'); t = await said(); await clean(t); assert.match(t, /could give up to [\d,.]+ MW at a time instead of [\d,.]+ MW\. How much more it would make in a year is not known\. Calculated/); assert.match(t, /depends on the water/); assert.doesNotMatch(t, /GWh more|tonnes a year more/);
    assert.equal(first(await cell('power', 1)), three(wet * 2)); assert.equal(await cell('energy', 1), 'Not known'); assert.equal(await cell('energy', 2), 'Not known'); assert.equal(await cell('climate', 1), 'Not known'); await shot('hydro');
    await click('[data-r="close"]'); t = await said(); await clean(t);
    const h = (await changes())[1].was.mw * 8.76 * climate.countries.Norway.fullPowerShare.hydro / 100, sum = /All your changes to real plants: Together, the plants you changed would make about ([\d,.]+) GWh less/.exec(t); assert.ok(sum, t); assert.equal(first(sum[1]), three(gwh + h));

    // 3. a line with one circuit gets one more: what ordinary wires carry doubles; the line is not named in the answer, and nothing is claimed about its load
    await add('line', x => x.ends[0] && x.ends[1] && x.ends[0].name && x.kv === 132 && x.circuits === 1 && x.type === 'line' && x.km > 10); const line = (await changes()).find(x => x.of === 'line'), can = .85 * Math.sqrt(3) * 132 * .96;
    await p.locator('[data-r="circuits"]').fill('2'); await p.locator('[data-r="circuits"]').press('Tab'); t = await said(); await clean(t);
    assert.equal(first(await cell('carry', 0)), three(can)); assert.equal(first(await cell('carry', 1)), three(can * 2)); assert.equal(first(await cell('lose', 0)), three(can * can / 132 ** 2 * .059 * line.was.km)); assert.equal(first(await cell('land', 0)), three(line.was.km * 3));
    assert.match(t, /This power line could carry about 373 MW instead of 187 MW/); assert.match(t, /also says 1 when it does not know/); assert.doesNotMatch(t, /overload|too small|weak/i);
    const name = await p.evaluate(() => NordlSim.links[0].a.name); assert.ok(name && !t.includes(name), 'no line or station is named'); await shot('line');

    // 4. a substation: nothing can be worked out, and the page says so
    await add('station', x => x.name && x.kvs[0] >= 100); await p.locator('[data-r="size"]').fill('400'); await p.locator('[data-r="size"]').press('Tab'); t = await said(); await clean(t); assert.match(t, /The effect of this change is not calculated yet\. How large the transformers/); await shot('station');
    // 5. a plant nobody knows the size of: not known, never 0
    await p.evaluate(x => NordlSim.read(JSON.stringify({ schemaVersion: 2, items: [x], links: [] })), UNKNOWN); await click('[data-go="1"]'); t = await said(); await clean(t); assert.match(t, /not calculated yet\. The size is not in our source/); assert.doesNotMatch(t, /\b0 (GWh|tonnes)/);
    assert.deepEqual(errors, []); console.log('PASS before and after', width);
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
