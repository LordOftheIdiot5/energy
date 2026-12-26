// The Simulated map: 1. the request for the map data fails while a saved plan is opened: the page asks again by itself, and says so if it never comes.
// 2. a note our data has about a plant (Hywind Tampen feeds oil platforms, not the grid on land) follows it into the card, the sum, the report and the table.
// ENERGY_TEST_URL: the built site; SHOTS: a folder for pictures; WIDTH: only that width
const assert = require('node:assert/strict'), fs = require('node:fs'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, NOTE = /not the grid on land/;
const LOST = { id: 1, kind: 'turbine', name: 'Hordavind wind farm', lon: 5.7661, lat: 60.8574, size: 682, turn: 0, real: { of: 'plant', source: 'Global Energy Monitor', date: '2026-08', was: { kind: 'turbine', name: 'Hordavind wind farm', mw: 682 } } };
const plan = (...items) => JSON.stringify({ schemaVersion: 2, items, links: [] });

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const errors = [], fresh = () => browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce', acceptDownloads: true });
    const open = async () => { const c = await fresh(), p = await c.newPage(), net = { fail: 0, asked: 0 }; p.on('pageerror', e => errors.push(String(e.message)));
      await p.route('**/nordic-power-v1.json*', r => { net.asked++; if (net.fail > 0) { net.fail--; return r.abort(); } return r.continue(); });
      await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('real-here-line'), null, { timeout: 120000 }); return { p, net }; };      // each time a new visitor, with no plan saved from the case before
    const menu = async p => { if (phone && !await p.locator('#wmPanel').isVisible()) await p.locator('.wm-panel-toggle').click(); }, click = (p, s) => p.locator(s).first().evaluate(b => b.click());
    const shot = async (p, n, s) => { if (shots) { if (s) await p.locator(s).first().scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await p.screenshot({ path: `${shots}/${n}_${width}.png` }); } };
    const wide = p => p.evaluate(() => [...document.querySelectorAll('#wmPanel *, #wmInfo *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).length);
    const gone = p => p.waitForFunction(() => /not found in our data now/.test(document.querySelector('#wmSim').textContent), null, { timeout: 60000 });

    { // the first request fails, and nobody presses "Show what's here"
      const { p, net } = await open(); assert.equal(await p.evaluate(() => !!NordlReal.all), false, 'the data is not here yet'); net.fail = 1; net.asked = 0;
      await p.evaluate(t => NordlSim.read(t), plan(LOST)); await gone(p); assert.ok(net.asked >= 2, `asked ${net.asked} times`); assert.equal(net.fail, 0);
      assert.equal(await p.evaluate(() => NordlReal.on), false); assert.equal(await p.locator('[data-unchecked]').count(), 0); assert.equal(await p.evaluate(() => NordlSim.items[0].size), 682, 'the plan is not changed'); await p.close();
    }
    { // it never comes: said in plain words, and "Try again" works
      const { p, net } = await open(); net.fail = 1e9; net.asked = 0; await p.evaluate(t => NordlSim.read(t), plan(LOST));
      await p.waitForFunction(() => document.querySelector('[data-unchecked]'), null, { timeout: 60000 }); assert.equal(net.asked, 4, 'a few times, not for ever'); await p.waitForTimeout(3000); assert.equal(net.asked, 4);
      await menu(p); const said = await p.locator('[data-unchecked]').innerText(); assert.match(said, /The map data did not load\..*could not check whether the real things in your plan are still in our data/); assert.match(await p.locator('#wmStatus').textContent(), /did not load/);
      assert.doesNotMatch(await p.locator('#wmSim').textContent(), /not found in our data now/, 'not claimed when we could not look'); assert.equal(await wide(p), 0); await shot(p, 'unchecked', '[data-unchecked]');
      net.fail = 0; await click(p, '[data-act="check"]'); await gone(p); assert.equal(await p.locator('[data-unchecked]').count(), 0); assert.equal(await p.locator('#wmStatus').textContent(), ''); await p.close();
    }
    { // the note
      const { p } = await open(); await p.evaluate(() => NordlReal.load(u => fetch(u).then(r => r.json()))); const [one, other] = await p.evaluate(() => { const l = NordlReal.all.plant, a = l.find(x => /^Hywind Tampen/.test(x.name)), b = l.find(x => x.kind === 'turbine' && !x.said && x.mw > 50 && x.lon > 5 && x.lon < 9 && x.lat > 58 && x.lat < 62); return [{ id: 1, ...NordlReal.copy(a) }, { id: 2, ...NordlReal.copy(b) }]; });
      assert.equal(one.size, 88); const sum = () => p.waitForFunction(() => { const e = document.querySelector('[data-sum]'); return e && !/Working/.test(e.textContent) && e.textContent; }, null, { timeout: 30000 }).then(h => h.jsonValue());
      const save = async s => { await menu(p); const [d] = await Promise.all([p.waitForEvent('download', { timeout: 180000 }), click(p, s)]); return fs.readFileSync(await d.path(), 'utf8'); };
      const rows = t => t.replace(/^\ufeff/, '').trim().split('\r\n');
      // as it is, then closed: the card has the note both times
      await p.evaluate(t => NordlSim.read(t), plan(one)); await menu(p); await click(p, '[data-go="1"]'); assert.match(await p.locator('#wmInfo [data-said]').innerText(), NOTE); assert.match(await p.locator('#wmInfo [data-said]').innerText(), /Equinor/); await click(p, '[data-r="close"]');
      await p.waitForFunction(() => document.querySelector('#wmInfo .wm-verdict')); assert.match(await p.locator('#wmInfo [data-said]').innerText(), NOTE); assert.equal(await wide(p), 0); await shot(p, 'note_card', '#wmInfo [data-said]');
      assert.match(await sum(), NOTE); let csv = rows(await save('[data-act="csv"]')); assert.ok(csv.length > 3 && csv.slice(1).every(l => NOTE.test(l)), csv[1]);
      // with a second plant: beside the sum of both, on its own rows, and on nobody else's
      await p.evaluate(t => NordlSim.read(t), plan({ ...one, closed: true }, { ...other, closed: true })); const both = await p.waitForFunction(() => { const e = document.querySelector('[data-sum]'); return e && /2 power plants/.test(e.textContent) && e.textContent; }, null, { timeout: 30000 }).then(h => h.jsonValue()); assert.match(both, /Hywind Tampen[^:]*: It stands at sea.*not the grid on land/);
      csv = rows(await save('[data-act="csv"]')); const cells = l => l.split('"').map((t, i) => i % 2 ? t.replaceAll(',', ';') : t).join('').split(','), has = n => csv.slice(1).filter(l => cells(l)[1] === n); assert.ok(has(one.name).length && has(one.name).every(l => NOTE.test(l))); assert.ok(has(other.name).length && has(other.name).every(l => !NOTE.test(l))); assert.ok(has('All changed plants together').length === 2 && has('All changed plants together').every(l => NOTE.test(l)));
      const html = await save('[data-act="report"]'), q = await p.context().newPage(); await q.setViewportSize({ width, height }); await q.setContent(html); const text = (await q.locator('body').innerText()).replace(/\s+/g, ' ');
      assert.ok(text.search(NOTE) > 0 && text.search(NOTE) < text.indexOf('Before'), 'before the first figure'); assert.equal(await q.locator('[data-note]').count(), 1); assert.match(text, /Note on Hywind Tampen[^:]*: Equinor/); assert.doesNotMatch(text, /undefined|NaN/); assert.equal(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      if (shots) { await q.waitForTimeout(300); await q.screenshot({ path: `${shots}/note_report_${width}.png`, fullPage: true }); } await menu(p); await shot(p, 'note_sum', '.wm-plan'); await q.close(); await p.close();
    }
    assert.deepEqual(errors, []); console.log('PASS data asked for again, and the note of a plant', width);
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 800], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e.message, e.stack); process.exit(1); });
