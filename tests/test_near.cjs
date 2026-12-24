// What is being built near me: distances, groups and words. With ENERGY_TEST_URL set, the page itself too (SHOTS=<folder>).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), N = require('../near.js');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/planned-near-v1.json'), 'utf8')), places = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/norway-places-v1.json'), 'utf8')).places;
const grid = o => ({ id: 'G1', of: 'grid', name: 'x', step: 'granted', status: 's', kv: [132], has: ['line'], owner: '', at: [[10000, 60000, 11000, 60000]], ...o });

// the distance is to the line itself, not to its ends; an area counts as here when one stands in it
assert.ok(Math.abs(N.far([10.5, 60.1], grid()) - 11.06) < .05); assert.ok(Math.abs(N.far([9.9, 60], grid()) - 5.57) < .05); assert.ok(Math.abs(N.far([10, 60.01], grid({ at: [[10000, 60000]] })) - 1.1) < .02);
const area = grid({ of: 'plan', at: undefined, area: [[10000, 60000, 10200, 60000, 10200, 60200, 10000, 60200, 10000, 60000]] }); assert.equal(N.far([10.1, 60.1], area), 0); assert.ok(N.far([10.3, 60.1], area) > 5);
assert.deepEqual(N.near([grid({ id: 'far', at: [[12000, 60000]] }), grid({ id: 'b', at: [[10100, 60000]] }), grid({ id: 'a', at: [[10010, 60000]] })], [10, 60], 25).map(r => r.x.id), ['a', 'b']);
// a permission where a line already stands is not shown as something new; alternatives are always possible routes
assert.equal(N.near([grid({ stands: 95 })], [10, 60], 25)[0].group, 'stands'); assert.equal(N.near([grid({ old: true, stands: 0 })], [10, 60], 25)[0].group, 'stands'); assert.equal(N.near([grid({ stands: 40 })], [10, 60], 25)[0].group, 'granted'); assert.equal(N.near([grid({ stands: 95, step: 'building' })], [10, 60], 25)[0].group, 'building');
assert.match(N.facts({ x: grid({ routes: true }), km: 3 })[0], /^Nearest possible route/); assert.match(N.notes(grid({ routes: true, stands: 0 })).join(), /Not all of them will be built/); assert.match(N.notes(grid({ stands: null })).join(), /could not check/); assert.deepEqual(N.notes(grid({ step: 'applied' })), []); assert.match(N.notes(grid({ stands: 95, step: 'building' })).join(), /may be finished/);
assert.ok(!N.inNorway([12.57, 55.68])); assert.ok(places.every(p => N.inNorway([p[2], p[3]])), 'every municipality is in Norway');
for (const x of data.projects) { assert.ok(N.STEPS.some(s => s[0] === x.step), x.id); const t = [...N.facts({ x, km: 5 }), ...N.notes(x), N.years(x)].join(); assert.ok(!/undefined|NaN|null/.test(t), x.id + t); }
const count = places.map(p => N.near(data.projects, [p[2], p[3]], 25).length); console.log(`near: ${data.projects.length} projects; within 25 km of a municipality's middle: ${[...count].sort((a, b) => a - b)[count.length >> 1]} in the middle case, ${count.filter(n => !n).length} of ${count.length} have none`);

const base = process.env.ENERGY_TEST_URL; if (base) (async () => {
  const { chromium } = require('playwright'), browser = await chromium.launch({ args: ['--no-sandbox'] });
  for (const [width, height, theme] of [[1200, 850, 'dark'], [390, 844, 'dark'], [390, 844, 'light']]) {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: width < 700, reducedMotion: 'reduce', geolocation: { longitude: 10.4, latitude: 63.43 }, permissions: ['geolocation'] }), p = await c.newPage(), errors = [], asked = []; let broken = false;
    p.on('pageerror', e => errors.push(String(e))); p.on('request', q => asked.push(q.url())); await p.route('**/live-planned/**', r => r.abort()); await p.route('**/data/planned-near-v1.json', r => broken ? r.abort() : r.continue());
    const say = () => p.locator('#nrSay').innerText(), said = re => p.waitForFunction(s => new RegExp(s).test(document.querySelector('#nrSay').textContent), re.source, { timeout: 30000 }), shot = async n => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/near_${n}_${width}_${theme}.png`, fullPage: n !== 'top' }); };
    const whole = async () => { const wide = await p.evaluate(() => [...document.querySelectorAll('.nr-page *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map(e => e.tagName + '.' + e.className)); assert.deepEqual(wide, []); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); assert.ok(!/undefined|NaN|Invalid|null/.test(await p.locator('.nr-page').innerText())); };
    // the copy on the site is used when the daily list does not answer
    await p.goto(base + 'near.html', { waitUntil: 'domcontentloaded' }); await said(/Choose a place to see the list/); if (theme === 'light') await p.evaluate(() => { document.body.dataset.theme = 'light'; }); await whole(); await shot('top');
    await p.locator('#nrPlace').fill('Sogndal'); await p.locator('#nrPlace').press('Enter'); await said(/Within 25 km of the middle of Sogndal, Vestland: \d+ grid projects/); const n = await p.locator('.nr-item').count(); assert.ok(n > 5); await whole(); await shot('list');
    assert.match(p.url(), /place=Sogndal/); assert.ok(await p.locator('.nr-page a[target=_blank]').evaluateAll(l => l.length && l.every(x => x.protocol === 'https:' && x.rel === 'noopener')));
    assert.ok(await p.locator('.nr-tag').evaluateAll(l => l.every(x => /^(Planned · |Being )/.test(x.textContent))), 'what is not being built is always called planned');
    assert.ok(await p.locator('.nr-page button:visible, .nr-page select, .nr-page input, .nr-page summary').evaluateAll(l => l.every(x => x.getBoundingClientRect().height >= 43.5)), 'big enough for a finger');
    await p.locator('#nrFar').selectOption('10'); await said(/Within 10 km/); assert.ok(await p.locator('.nr-item').count() < n);
    // a link opens the same list; two municipalities have one name; nonsense is said
    await p.goto(base + 'near.html?place=Oslo,%20Oslo&km=50', { waitUntil: 'domcontentloaded' }); await said(/Within 50 km of the middle of Oslo, Oslo/); const more = p.locator('[data-all]').first(); const before = await p.locator('.nr-item').count(); await more.click(); assert.ok(await p.locator('.nr-item').count() > before); assert.equal(await p.evaluate(() => document.activeElement.dataset.all !== undefined), true); await whole();
    await p.locator('#nrPlace').fill('Våler'); await p.locator('#nrPlace').press('Enter'); await said(/More than one municipality fits/); await p.locator('#nrPlace').fill('Atlantis'); await p.locator('#nrPlace').press('Enter'); await said(/do not know that municipality/);
    // where I am: shown, and sent nowhere
    asked.length = 0; await p.locator('#nrMine').click(); await said(/km of where you are/); assert.doesNotMatch(p.url(), /63\.|10\.4|place/); assert.deepEqual(asked, []);
    await c.setGeolocation({ longitude: 12.57, latitude: 55.68 }); await p.locator('#nrPlace').fill(''); await p.evaluate(() => { navigator.geolocation.getCurrentPosition = f => f({ coords: { longitude: 12.57, latitude: 55.68 } }); }); await p.locator('#nrMine').click(); await said(/covers Norway only/);
    // nothing loads: said, and tried again
    broken = true; await p.goto(base + 'near.html', { waitUntil: 'domcontentloaded' }); await said(/did not load/); broken = false; await p.locator('#nrAgain').click(); await said(/Choose a place/);
    assert.deepEqual(errors, []); await c.close(); console.log('PASS near', width, theme);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
