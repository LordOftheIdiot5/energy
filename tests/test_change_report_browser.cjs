// What a plan changes on real things, as a report that prints on A4, as a table for a spreadsheet, and beside another plan from a file.
// Real things from our data; the expected figures are worked out here. Uses the public build (ENERGY_TEST_URL).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const climate = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/world-map/nordic-climate-v1.json'), 'utf8')), three = v => (+v.toPrecision(3)).toLocaleString('en-GB');
const NEW = { id: 90, kind: 'datacentre', name: 'My new hall', lon: 10.7, lat: 59.94, size: 777, turn: 0 };

async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce', acceptDownloads: true }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 400)));
    const began = Date.now(); await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.NordlChange && window.__wm && window.__wm.getLayer && window.__wm.getLayer('real-here-line'), null, { timeout: 150000 }); console.log(`map ready after ${Math.round((Date.now() - began) / 1000)} s`, width);
    const click = s => p.locator(s).first().evaluate(b => b.click()), add = async (of, test) => { await p.evaluate(([of, t]) => { const f = eval(t); NordlReal.card(NordlReal.all[of].find(f)); }, [of, String(test)]); await click('[data-add]'); };
    // the button is shut while the file is being made (the picture of the map alone may take 48 s on a slow computer): wait as long as the page is at work, and fail if it finishes without a file
    const save = async s => {
      let f = null; const got = d => { f = d; }; p.once('download', got); const b = await p.locator(s).first().elementHandle(); await b.evaluate(b => b.click());
      try { for (const t = Date.now(); !f && Date.now() - t < 180000;) { const busy = await b.evaluate(b => b.disabled); if (!busy) { for (let k = 0; !f && k < 100; k++) await p.waitForTimeout(100); break; } await p.waitForTimeout(100); } } finally { p.off('download', got); }
      assert.ok(f, `${s}: the page is done, and gave no file`); return { name: f.suggestedFilename(), text: fs.readFileSync(await f.path(), 'utf8') };
    };
    const wide = (page, s) => page.evaluate(s => [...document.querySelectorAll(s)].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map(e => e.tagName + '.' + e.className), s);
    const size = async v => { await p.locator('[data-r="size"]').fill(String(v)); await p.locator('[data-r="size"]').press('Tab'); };
    if (phone) await p.locator('.wm-panel-toggle').click(); await click('[data-real="show"]'); await p.waitForFunction(() => NordlReal.all, null, { timeout: 90000 });
    assert.ok(await p.locator('[data-act="versus"]').isDisabled(), 'an empty map has nothing to compare'); assert.equal(await p.locator('[data-act="csv"]').count(), 0);

    // a wind farm closed, a hydro plant doubled, a line with another circuit and a new hall: the first is known, the second not, the hall is in no figure
    await add('plant', x => x.kind === 'turbine' && x.mw >= 50 && x.lon > 5 && x.lon < 9 && x.lat > 58 && x.lat < 62); assert.equal(await p.locator('[data-act="csv"]').count(), 0, 'nothing is changed yet'); await click('[data-r="close"]');
    await add('plant', x => x.kind === 'hydro' && x.mw >= 100 && x.lon > 6 && x.lon < 9 && x.lat > 59 && x.lat < 61); const [wind, hydro] = await p.evaluate(() => NordlSim.changes()); await size(hydro.was.mw * 2);
    await add('line', x => x.ends[0] && x.ends[1] && x.ends[0].name && x.kv === 132 && x.circuits === 1 && x.type === 'line' && x.km > 10); await p.locator('[data-r="circuits"]').fill('2'); await p.locator('[data-r="circuits"]').press('Tab');
    await p.evaluate(n => { const d = { schemaVersion: 2, items: [...NordlSim.items, n], links: NordlSim.links }; NordlSim.read(JSON.stringify(d)); }, NEW);
    const less = three(wind.was.mw * 8.76 * climate.countries.Norway.fullPowerShare.wind / 100), first = `This plan changes 3 real things: 2 power plants and 1 line or cable. 1 of the 2 plants you changed would make about ${less} GWh less a year`;
    await p.waitForFunction(() => /real things/.test((document.querySelector('[data-sum]') || {}).textContent)); assert.ok((await p.locator('[data-sum]').textContent()).startsWith(first), await p.locator('[data-sum]').textContent()); assert.deepEqual(await wide(p, '#wmSim *'), []);
    if (shots) { if (phone && !await p.locator('#wmPanel').isVisible()) await p.locator('.wm-panel-toggle').click(); await p.locator('.wm-plan').scrollIntoViewIfNeeded(); await p.waitForTimeout(300); await p.screenshot({ path: `${shots}/plan_${width}.png` }); }

    // the report: the answer first, a table per thing, what the sum leaves out, the sources; no new thing and no price in the figures
    const r = await save('[data-act="report"]'); assert.match(r.name, /^nordl-plan-report-20\d\d-\d\d-\d\d\.html$/); const q = await c.newPage(); await q.setViewportSize({ width, height }); await q.setContent(r.text);
    const said = (await q.locator('body').innerText()).replace(/\s+/g, ' '); assert.ok(said.indexOf(first) > 0 && said.indexOf(first) < said.indexOf('Before'), said.slice(0, 600)); assert.equal(await q.locator('table').count(), 4);
    assert.ok(said.includes(`Left out, because it is not known: ${hydro.was.name}.`)); assert.match(said, /The most it can give at a time ?MW/); assert.match(said, /How it was worked out/); assert.match(said, /Sources Global Energy Monitor|Sources NVE/); assert.ok(said.includes('Global Energy Monitor') || said.includes('NVE')); assert.match(said, /OpenStreetMap/);
    assert.ok(!said.includes('777') && !said.includes(NEW.name)); assert.match(said, /One new thing or connection is in this plan too\. It is simulated/); assert.doesNotMatch(said, /undefined|NaN|€/); assert.deepEqual(await wide(q, 'body *'), []);
    const end = await p.evaluate(() => NordlSim.links[0].a.name); assert.ok(end && !said.includes(end), 'no line or station is named');
    if (!phone) {      // on A4 nothing is cut off at the side, and no table row is split
      const pdf = await q.pdf({ preferCSSPageSize: true, printBackground: true }), pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length; assert.ok(pages >= 2 && pages <= 5, `${pages} pages`); assert.match(pdf.toString('latin1'), /\/MediaBox\s*\[0 0 59[45][.\d]* 84[12][.\d]*\]/); if (shots) fs.writeFileSync(`${shots}/plan.pdf`, pdf);
      await q.emulateMedia({ media: 'print' }); await q.setViewportSize({ width: 680, height: 1000 }); assert.deepEqual(await wide(q, 'body *'), [], 'as wide as A4 between its margins');
    } else if (shots) await q.screenshot({ path: `${shots}/plan_report_${width}.png`, fullPage: true });
    await q.close();

    // the same as a table
    const t = await save('[data-act="csv"]'); assert.match(t.name, /^nordl-plan-changes-.*\.csv$/); const lines = t.text.replace(/^\ufeff/, '').trim().split('\r\n'); assert.equal(lines.length, 1 + 4 + 4 + 3 + 2); assert.ok(lines[0].startsWith('Status,Real thing,')); assert.ok(lines.some(l => l.includes('Power it makes,GWh a year') && l.includes('Not known')) && !t.text.includes(NEW.name));

    // beside a plan saved before: here the wind farm is not closed but doubled, and nothing else is changed
    const items = await p.evaluate(() => NordlSim.items), links = await p.evaluate(() => NordlSim.links), kept = JSON.stringify([items, links]), { closed, ...open } = items[0]; assert.equal(closed, true);
    const compare = async (plan, name) => { const [f] = await Promise.all([p.waitForEvent('filechooser'), click('[data-act="versus"]')]); await f.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(typeof plan === 'string' ? plan : JSON.stringify(plan)) }); };
    await compare({ schemaVersion: 2, items: [{ ...open, id: 5, size: wind.was.mw * 2 }], links: [] }, 'Bigger wind.json'); await p.locator('#wmCompare[open] table').first().waitFor(); const v = (await p.locator('#wmCompare').innerText()).replace(/\s+/g, ' ');
    assert.ok(v.includes('Bigger wind') && v.includes(`−${less}`) && v.includes(`+${less}`), v); assert.ok(v.includes('As today') && v.includes(`Without ${hydro.was.name}: not known`)); assert.match(v, /1 in this plan, 0 in the other/); assert.doesNotMatch(v, /undefined|NaN|€/); assert.equal(await p.locator('#wmCompare h3').count(), 4, 'one part for the sum and one per real thing');
    assert.deepEqual(await wide(p, '#wmCompare, #wmCompare *'), []); if (shots) await p.locator('#wmCompare').screenshot({ path: `${shots}/plan_compare_${width}.png` }); await click('#wmCompare .wm-x'); assert.equal(JSON.stringify([await p.evaluate(() => NordlSim.items), await p.evaluate(() => NordlSim.links)]), kept, 'looking at another plan changes nothing');
    await compare('not a plan', 'x.json'); await p.waitForFunction(() => /not a build from this map/.test(document.querySelector('#wmStatus').textContent)); assert.ok(!await p.locator('#wmCompare').isVisible());
    // this plan changes nothing real, the other does
    await p.evaluate(n => NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [n], links: [] })), NEW); await compare({ schemaVersion: 2, items, links }, 'Real.json'); await p.locator('#wmCompare[open] table').first().waitFor(); assert.match((await p.locator('#wmCompare').innerText()).replace(/\s+/g, ' '), /This plan changes nothing real\./); await click('#wmCompare .wm-x');

    // the report on a new site says what the plan changes on real things, apart from the site itself
    await p.evaluate(d => NordlSim.read(JSON.stringify(d)), { schemaVersion: 2, items, links }); await click(`[data-go="${items.find(i => !i.real).id}"]`); await p.waitForFunction(() => document.querySelector('[data-report]'), null, { timeout: 60000 }); const site = (await save('[data-report]')).text.replace(/<style>[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const i = site.indexOf('What your plan changes on real things'); assert.ok(i > 0 && site.indexOf('This plan changes 3 real things') > i); assert.ok(!site.slice(i, site.indexOf('Not worked out for the site')).includes('777'));

    // real lines on masts shared with other voltages: a number of circuits the map gives is from the source, one it does not give is an estimate, everywhere
    for (const known of [true, false]) {
      await p.evaluate(() => NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [], links: [] }))); await add('line', known ? x => x.shared && x.shared.known && x.circuits === 1 : x => x.shared && !x.shared.known);
      const n = await p.evaluate(() => NordlSim.links[0].circuits); await p.locator('[data-r="circuits"]').fill(String(n + 1)); await p.locator('[data-r="circuits"]').press('Tab'); await p.locator('[data-effect] [data-plan="csv"]').waitFor({ state: 'attached' });
      const seen = [await p.locator('[data-effect]').evaluate(e => e.textContent), (await save('[data-effect] [data-plan="report"]')).text.replace(/<style>[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' '), (await save('[data-effect] [data-plan="csv"]')).text];
      for (const t of seen) assert.equal(t.includes(`at least ${n} × `) && t.includes('(number of circuits estimated)'), !known, t.slice(0, 900));
      for (const t of seen.slice(0, 2)) { assert.match(t, known ? /The map says 1 circuit at \d+ kV\. The same masts also carry/ : /The map does not say how many circuits run at \d+ kV\. We count at least/); assert.doesNotMatch(t, /also says 1 when it does not know/); }
    }
    assert.deepEqual(errors, []); console.log('PASS what a plan changes: report, table, two plans', width);
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
