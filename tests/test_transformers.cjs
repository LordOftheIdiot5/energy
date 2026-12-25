// The transformer page: its arithmetic and its facts file. With ENERGY_TEST_URL set, the page itself too (ONLY=<width>, SHOTS=<folder>).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { line, rebase, origins } = require('../transformers.js'), root = path.join(__dirname, '..', 'data'), read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

// 100 MW at 132 kV over 100 km: 437 A, and 3 x I² x 6 ohm = 3.44 MW
const a = line(100, 132, 100); assert.ok(Math.abs(a.amps - 437.4) < 0.1); assert.ok(Math.abs(a.mw - 3 * a.amps ** 2 * 6 / 1e6) < 1e-9); assert.ok(a.works);
const b = line(100, 66, 100); assert.ok(Math.abs(b.amps / a.amps - 2) < 1e-9 && Math.abs(b.mw / a.mw - 4) < 1e-9, 'half the voltage: twice the current, four times the loss');
assert.equal(line(100, 22, 100).works, false);
const s = rebase([{ label: 'x', source: '', observations: [{ period: '2019-01-01', value: 50 }, { period: '2019-02-01', value: 60 }] }, { label: 'y', source: '', observations: [{ period: '2019-02-01', value: 10 }, { period: '2019-03-01', value: 15 }] }]);
assert.deepEqual(s.map(x => x.points.map(p => p.v)), [[100], [100, 150]]);
const o = origins(read('equipment-port-imports-v1.json'), read('census-trade-labels-v1.json').countries, '850423'); assert.ok(Math.abs(o.total - o.rows.reduce((t, r) => t + r.usd, 0) - o.rest) < 1 && o.rows.every(r => !/^Country code/.test(r.name)));
const cat = read('equipment-port-imports-v1.json').categories.find(c => c.hs6 === '850423'); assert.equal(o.total, cat.reportedPortValueUSD, 'the countries add up to the published total');

// every statement has a source, a known stage and no empty text
const d = read('transformers-v1.json'), https = u => assert.match(u, /^https:\/\/[^\s"<>]+$/);
for (const f of d.facts) { https(f.url); for (const k of ['value', 'label', 'period', 'kind', 'note', 'source']) assert.ok(f[k], f.id + ' ' + k); assert.ok(['Estimated', 'Planned', 'Reported', 'Measured'].includes(f.kind)); }
for (const t of d.technologies) { https(t.url); assert.ok(d.stages[t.stage] && t.what && t.why && t.but && t.source, t.id); assert.ok(t.asOf === null || /^\d{4}-\d{2}$/.test(t.asOf), t.id); (t.more || []).forEach(m => https(m.url)); }
[...d.rules, ...d.makers].forEach(r => https(r.url)); assert.equal(new Set(d.technologies.map(t => t.id)).size, d.technologies.length);
console.log('transformers: arithmetic and facts ok');

const base = process.env.ENERGY_TEST_URL; if (base) (async () => {
  const { chromium } = require('playwright'), browser = await chromium.launch({ args: ['--no-sandbox'] }), bad = [];
  const one = async (width, theme) => {
    const c = await browser.newContext({ viewport: { width, height: width < 700 ? 780 : 900 }, reducedMotion: 'reduce', hasTouch: width < 700 }), p = await c.newPage(), errors = [];
    p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await p.goto(base + 'transformers.html', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(n => document.querySelectorAll('#tfTech article').length === n && document.querySelector('#tfChart svg') && document.querySelector('#tfFrom li'), d.technologies.length, { timeout: 30000 });
    if (theme === 'light') await p.evaluate(() => document.body.dataset.theme = 'light');
    const say = () => p.locator('#tfAnswer').innerText(); assert.match(await say(), /3\.4% of the power is lost/);
    for (const name of ['Voltage in the line', 'Power to send', 'Distance']) assert.equal(await p.getByRole('slider', { name, exact: true }).count(), 1, 'a slider named ' + name);
    const set = (id, v) => p.locator(id).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    await set('#tfVolt', 0); assert.match(await say(), /does not work/); await set('#tfVolt', 4); assert.match(await say(), /0\.3%/); assert.equal(await p.locator('#tfVolt').getAttribute('aria-valuetext'), '420 kilovolts'); await set('#tfVolt', 2);
    assert.match(await p.locator('#tfPriceSay').innerText(), /since Jan 2019/); assert.equal(await p.locator('.tf-legend span').count(), 2); assert.equal(await p.locator('.tf-miss').count(), 0);
    const box = await p.locator('#tfChart svg').boundingBox(); await p.locator('#tfChart svg').scrollIntoViewIfNeeded(); await p.locator('#tfChart svg').hover({ position: { x: box.width / 2, y: box.height / 2 } }); assert.ok(await p.locator('.tf-tip').isVisible());
    // nothing sticks out, nothing is cut off, links are safe, every control is big enough for a finger
    const wide = await p.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.tf-page *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && !e.closest('.table-wrap') && (r.right > innerWidth + 1 || r.left < -1); }).map(e => e.tagName + '.' + (e.className.baseVal ?? e.className))]);
    assert.ok(wide[0] <= 1 && wide.length === 1, width + ' sticks out: ' + wide); assert.ok(await p.locator('.tf-page a[target=_blank]').evaluateAll(l => l.length > 12 && l.every(x => x.protocol === 'https:' && x.rel === 'noopener')));
    assert.ok(await p.locator('.tf-go a').evaluateAll(l => l.every(x => x.getBoundingClientRect().height >= 44))); assert.ok(!/undefined|NaN|Invalid/.test(await p.locator('.tf-page').innerText()));
    if (process.env.SHOTS) { await p.mouse.move(0, 0); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: `${process.env.SHOTS}/tf_${width}_${theme}.png`, fullPage: true }); }
    assert.deepEqual(errors, []); await c.close(); console.log('transformers page', width, theme, 'ok');
  };
  // every page's menu leads here
  const menus = async () => { const p = await browser.newPage(); for (const f of ['index.html', 'solar-wind.html', 'oil.html', 'us-grid.html', 'grid-supply.html']) { await p.goto(base + f, { waitUntil: 'domcontentloaded' }); assert.equal(await p.locator('#enNav a[href="/transformers.html"]').count(), 1, f); } await p.locator('#enNav a[href="/transformers.html"]').click(); await p.locator('#tfTech article').first().waitFor(); assert.equal(await p.locator('#enNav [aria-current=page]').innerText().then(t => t.includes('Transformers')), true); await p.close(); console.log('menus ok'); };
  // a file that is missing says so, and the rest still works
  const missing = async () => { const p = await browser.newPage(); await p.route('**/transformer-ppi-v1.json', r => r.fulfill({ status: 404 })); await p.goto(base + 'transformers.html'); await p.locator('#tfChart .tf-miss').waitFor(); await p.locator('#tfTech article').first().waitFor(); await p.close(); console.log('missing file ok'); };
  for (const r of await Promise.allSettled([one(1200, 'dark'), one(1920, 'dark'), one(390, 'dark'), one(320, 'dark'), one(390, 'light'), one(1200, 'light'), missing(), menus()])) if (r.status === 'rejected') bad.push(r.reason);
  await browser.close(); bad.forEach(e => console.error(e)); if (bad.length) process.exit(1);
})();
