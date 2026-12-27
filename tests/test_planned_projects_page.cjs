// Planned projects (planned-projects.html): the sums, that old entries stay apart, and the page itself. Run: node tests/test_planned_projects_page.cjs
// With ENERGY_TEST_URL=http://127.0.0.1:8782/ also in a real browser.
const assert = require('assert'), fs = require('fs'), path = require('path'), T = require('../planned-projects.js'), { run, old, look, base } = require('./page_look.cjs');
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8')), n0 = v => Math.round(v).toLocaleString('en-GB');

const row = (step, mw, kind = 'solar', name = 'A') => [0, 0, name, kind, mw, step, '2026-01', ''], few = T.sums([row('building', 10), row('building', 5, 'battery'), row('building', null)]);
assert.deepEqual(few.building, { projects: 3, noSize: 1, power: { projects: 1, mw: 10 }, storage: { projects: 1, mw: 5 } }, 'power and storage beside each other, a missing size is counted and never zero');
assert.deepEqual(T.found([row('building', 1, 'wind', 'Nord'), row('early', 9, 'wind', 'Nord sea')], 'nord', '', '').map(r => r[4]), [9, 1]); assert.equal(T.found([row('building', 1)], 'nothing', '', '').length, 0);
assert.deepEqual([T.dated(null), T.dated('2026'), T.dated('2026-10'), T.dated('2026-10-05')], ['not given', '2026', 'October 2026', '5 October 2026']);
for (const k of ['gb', 'us', 'sea']) { const d = read(`planned-${k}-v1.json`), s = T.sums(d.rows); assert.equal(Object.values(s).reduce((a, q) => a + q.projects, 0), d.rows.length, k); for (const step in s) { assert.ok(T.STEP.some(q => q[0] === step), step); const q = s[step]; assert.equal(q.projects, q.noSize + q.power.projects + q.storage.projects); } }
const near = read('planned-near-v1.json'), no = T.norwayRows(near); assert.equal(no.length, near.projects.length); assert.ok(no.every(r => r[0] > 0 && r[0] < 35 && r[1] > 55 && r[1] < 75), 'every point in Norway');
console.log('PASS sums');

if (base) (async () => {
  const D = await (await fetch(base + 'data/planned-projects-v1.json')).json(), N = D.norway, B = D.britain, US = T.sums(read('planned-us-v1.json').rows);
  await old([['index.html#news', 'planned-projects.html'], ['?x=1#news', 'planned-projects.html'], ['index.html#plRegister', 'planned-projects.html', '#plRegister'], ['index.html#plBritain', 'planned-projects.html', '#plBritain']]);
  await run('planned-projects.html', {
    back: async (p, tag) => { assert.equal(await p.locator('#plArea select, #plArea [aria-pressed=true], #plArea [aria-checked=true]').count() > 0, true, tag); assert.match(await p.locator('#plTitle').innerText(), /United States/, 'the choice is remembered'); assert.ok(await p.locator('#plStep option').count() > 3, 'steps to choose from'); }
  }, async (p, { width, tag, open, shot }) => {
    const text = s => p.locator(s).innerText(), wait = (s, re) => p.waitForFunction(([s, re]) => new RegExp(re).test(document.querySelector(s).innerText), [s, re.source], { timeout: 45000 });
    let t = await text('#plAnswer'); assert.match(await text('#plTitle'), /Norway/); for (const s of [N.waiting.stations, N.given.stations, N.notice.stations + N.draft.stations]) assert.ok(t.includes(n0(s)), `${tag}: ${s}`); assert.match(t, /Planned does not mean built/); assert.match(t, /water power only/); assert.match(await text('#plTitle'), /power and grid/); assert.match(t, /cases and plans for lines, cables and substations/);
    assert.equal(await p.locator('#plTop').evaluate(s => s.options[s.selectedIndex].text), 'Norway'); assert.ok(await p.locator('.np-figs small b').evaluateAll(l => l.length && l.every(b => parseFloat(getComputedStyle(b).fontSize) < 17 && getComputedStyle(b).display === 'inline')), 'amounts in small text stay small');
    assert.match(await text('#plWhy'), /We have no cost figures/); await wait('#plNews', /20\d\d/); assert.equal(await p.locator('#plNews li').count(), 8); assert.ok(await p.locator('.pl-links a').count() >= 5);
    // Great Britain: only recent entries in the answer, the old ones beside, never one sum; storage apart
    await open('?area=gb'); await wait('#plTitle', /Great Britain/); t = await text('#plAnswer'); for (const s of [`${n0(B.building.projects)} projects are reported`, `${n0(B.buildingOld.projects)} more are listed as being built, but nobody has updated them`, 'Northern Ireland is not included', 'the two are not added']) assert.ok(t.includes(s), `${tag}: ${s}`);
    assert.ok(!t.includes(n0(B.building.projects + B.buildingOld.projects)), 'old and new never as one'); await shot('gb');
    await p.locator('#plFindFold > summary').click(); await wait('#plFound', /fit/); await p.locator('#plFind').fill('Hornsea'); await wait('#plFound', /Hornsea/); assert.match(await text('#plFound'), /MW/);
    await open('?area=sea'); await wait('#plTitle', /sea/); assert.match(await text('#plAnswer'), /give no size, so we show no sum/);
    // Norway's whole register, with a file to keep
    await open('?area=no#projectTracker'); await wait('#plFound', /fit/); await p.waitForFunction(() => document.querySelector('#plFindFold').open && Math.abs(document.querySelector('#find').getBoundingClientRect().top) < 200);
    await open('?area=no#plRegister'); await wait('#plFound', /[\d,]+ of 1,\d\d\d fit/); await p.locator('#plFind').fill('Nedre Driva'); await wait('#plFound', /Nedre Driva/);
    if (width === 1440) { const [f] = await Promise.all([p.waitForEvent('download'), p.locator('#plSave').click()]); assert.match(fs.readFileSync(await f.path(), 'utf8'), /Nedre Driva/); }
    // files that do not arrive are said, and no menu is blank
    if (width === 390) for (const f of ['planned-projects-v1', 'planned-near-v1']) { await p.route(`**/data/${f}.json*`, r => r.fulfill({ status: 404, body: '' })); await open('?area=no'); await p.waitForTimeout(500); await look(p, tag + ' without ' + f); await wait('main', /could not be loaded/); await p.unroute(`**/data/${f}.json*`); }
    // from the card on the map: the page follows
    await open('?area=no'); await p.locator('#plTop').selectOption('gb'); await wait('#plTitle', /Great Britain/); assert.match(await text('.nl-m-h1'), /Great Britain/);
    // from the address: the map follows
    await open('?area=us'); await wait('#plTitle', /United States/); t = await text('#plAnswer'); assert.ok(t.includes(`${n0(US.building.projects)} power and storage projects are being built`), tag); assert.match(await text('.nl-m-lead'), /power and storage projects/);
  });
})().catch(e => { console.error(e); process.exit(1); });
