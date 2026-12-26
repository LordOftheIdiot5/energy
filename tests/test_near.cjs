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
// the answer: no zero, no sum of grid and water, and the steps of the grid projects are all of them
const rows = (...s) => s.map(([of, group]) => ({ x: { of }, group }));
assert.equal(N.answer(rows(['grid', 'granted'], ['plan', 'early'], ['water', 'granted']), 25, 'X'), 'Within 25 km of X we found 2 grid projects and 1 planned water power station.'); assert.equal(N.answer([], 10, 'X'), 'Within 10 km of X we found no grid projects and no planned water power stations.');
assert.equal(N.steps([]), ''); assert.equal(N.steps(rows(['water', 'granted'])), ''); assert.equal(N.steps(rows(['grid', 'granted'], ['plan', 'early'], ['grid', 'applied'])), 'Grid projects: 1 has permission and 2 are only applied for or planned.');
for (const p of places) { const r = N.near(data.projects, [p[2], p[3]], 50); assert.equal((N.steps(r).match(/\d+/g) || []).reduce((a, b) => a + +b, 0), r.filter(q => q.x.of !== 'water').length, p[0]); }
// an entry that has not changed for five years says that we do not know; one being built or a grid company's own plan does not
const now = Date.parse('2026-12-26'); assert.ok(N.old(grid({ since: '2021-12-01' }), now)); assert.ok(!N.old(grid({ since: '2022-01-05' }), now)); assert.ok(!N.old(grid({ since: '2011-12-12', step: 'building' }), now)); assert.ok(!N.old(grid({ since: '2011-12-12', of: 'plan' }), now)); assert.match(N.notes(grid({ since: '2011-12-12' })).join(), /do not know if it is still planned/);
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
    await p.locator('#nrPlace').fill('Sogndal'); await p.locator('#nrPlace').press('Enter'); await said(/Within 25 km of the middle of Sogndal, Vestland we found \d+ grid projects and /); assert.match(await p.locator('#nrMore').innerText(), /^Grid projects: \d+ /);
    assert.match(await p.locator('#nrWhen').innerText(), /^From NVE's own lists, read on \d+ [A-Z][a-z]+ 20\d\d\./); assert.match(await p.locator('#nrSource').innerText(), /NVE, licence cases and grid plans \(20.*NLOD/); assert.match(await p.locator('#water').innerText(), /do not add the two numbers/);
    assert.ok(await p.evaluate(() => document.querySelector('#nrSay').getBoundingClientRect().bottom < document.querySelector('.nr-item').getBoundingClientRect().top), 'the answer first, then the list'); const n = await p.locator('.nr-item').count(); assert.ok(n > 5); await whole(); await shot('list');
    assert.match(p.url(), /place=Sogndal/); assert.ok(await p.locator('.nr-page a[target=_blank]').evaluateAll(l => l.length && l.every(x => x.protocol === 'https:' && x.rel === 'noopener')));
    assert.ok(await p.locator('.nr-tag').evaluateAll(l => l.every(x => /^(Planned · |Being )/.test(x.textContent))), 'what is not being built is always called planned');
    assert.ok(await p.locator('.nr-page button:visible, .nr-page select, .nr-page input, .nr-page summary').evaluateAll(l => l.every(x => x.getBoundingClientRect().height >= 43.5)), 'big enough for a finger');
    await p.locator('#nrFar').selectOption('10'); await said(/Within 10 km/); assert.ok(await p.locator('.nr-item').count() < n);
    // a link opens the same list; two municipalities have one name; nonsense is said
    await p.goto(base + 'near.html?place=Oslo,%20Oslo&km=50', { waitUntil: 'domcontentloaded' }); await said(/Within 50 km of the middle of Oslo, Oslo/); const more = p.locator('[data-all]').first(); const before = await p.locator('.nr-item').count(); await more.click(); assert.ok(await p.locator('.nr-item').count() > before); assert.equal(await p.evaluate(() => document.activeElement.dataset.all !== undefined), true); await whole();
    await p.locator('#nrPlace').fill('Våler'); await p.locator('#nrPlace').press('Enter'); await said(/More than one municipality fits/); await p.locator('#nrPlace').fill('Atlantis'); await p.locator('#nrPlace').press('Enter'); await said(/do not know that municipality/);
    // where I am: shown, and sent nowhere
    asked.length = 0; await p.locator('#nrMine').click(); await said(/km of where you are we found/); assert.doesNotMatch(p.url(), /63\.|10\.4|place/); assert.deepEqual(asked, []);
    await c.setGeolocation({ longitude: 12.57, latitude: 55.68 }); await p.locator('#nrPlace').fill(''); await p.evaluate(() => { navigator.geolocation.getCurrentPosition = f => f({ coords: { longitude: 12.57, latitude: 55.68 } }); }); await p.locator('#nrMine').click(); await said(/covers Norway only/);
    // nothing loads: said, and tried again
    broken = true; asked.length = 0; await p.goto(base + 'near.html', { waitUntil: 'domcontentloaded' }); const note = p.locator('.ov2-loadnote').first(); await note.waitFor({ timeout: 40000 }); assert.match(await note.innerText(), /list of projects.*trying again/);
    assert.ok(!/Loading/.test(await p.locator('.nr-page').innerText()), 'not "Loading" any more'); await whole(); broken = false; await said(/Choose a place/); assert.equal(await p.locator('.ov2-loadnote').count(), 0); assert.ok(asked.filter(u => u.startsWith(base) && u.includes('planned-near')).length <= 5, 'by itself, and not in a rush');
    // refused, not lost: said at once, and the button asks again
    let refused = true; await p.route('**/data/norway-places-v1.json', r => refused ? r.fulfill({ status: 404, body: '' }) : r.continue()); await p.goto(base + 'near.html', { waitUntil: 'domcontentloaded' }); await said(/did not load/); refused = false; await p.locator('#nrAgain').click(); await said(/Choose a place/);
    // a script that does not arrive: said, with a button that loads the page again
    for (const lost of ['near.js', 'data-cache.js']) { let gone = true; await p.route(u => u.pathname.endsWith('/' + lost), r => gone ? r.abort() : r.continue()); await p.goto(base + 'near.html', { waitUntil: 'domcontentloaded' }); await said(/did not load in full/); await p.waitForLoadState(); await said(/did not load in full/); gone = false; await p.locator('#nrAgain').click(); await said(/Choose a place/); }
    // the daily list is used when it is fresh; one that has stood still is not used when the site has a newer one
    const made = (days, source) => ({ json: { ...data, generated: new Date(Date.now() - days * 864e5).toISOString(), source } });
    for (const [days, want] of [[0, 'DAILY'], [9, 'SITE']]) { await p.unroute('**/live-planned/**'); await p.route(u => u.pathname.endsWith('/data/planned-near-v1.json'), r => r.fulfill(made(4, 'SITE'))); await p.route('**/live-planned/**', r => r.fulfill({ ...made(days, 'DAILY'), headers: { 'access-control-allow-origin': '*' } }));
      await p.goto(base + 'near.html', { waitUntil: 'domcontentloaded' }); await said(/Choose a place/); assert.match(await p.locator('#nrSource').innerText(), new RegExp(want)); assert.equal(/days ago/.test(await p.locator('#nrWhen').innerText()), days > 3); }
    assert.deepEqual(errors, []); await c.close(); console.log('PASS near', width, theme);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
