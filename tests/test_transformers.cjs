// The transformer page: its arithmetic and its facts file. With ENERGY_TEST_URL set, the page itself too (ONLY=<width>, SHOTS=<folder>).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { line, rebase, trade, words, one, cash, port, EU } = require('../transformers.js'), root = path.join(__dirname, '..', 'data'), read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

// 100 MW at 132 kV over 100 km: 437 A, and 3 x I² x 6 ohm = 3.44 MW
const a = line(100, 132, 100); assert.ok(Math.abs(a.amps - 437.4) < 0.1); assert.ok(Math.abs(a.mw - 3 * a.amps ** 2 * 6 / 1e6) < 1e-9); assert.ok(a.works);
const b = line(100, 66, 100); assert.ok(Math.abs(b.amps / a.amps - 2) < 1e-9 && Math.abs(b.mw / a.mw - 4) < 1e-9, 'half the voltage: twice the current, four times the loss');
assert.equal(line(100, 22, 100).works, false);
const s = rebase([{ label: 'x', source: '', observations: [{ period: '2019-01-01', value: 50 }, { period: '2019-02-01', value: 60 }] }, { label: 'y', source: '', observations: [{ period: '2019-02-01', value: 10 }, { period: '2019-03-01', value: 15 }] }]);
assert.deepEqual(s.map(x => x.points.map(p => p.v)), [[100], [100, 150]]);
// the trade: shares, totals and sentences, first on made-up figures, then on the real file
const tiny = { us: { period: '2026-10' }, eu: { year: '2025', month: '2026-09' }, countries: {}, ports: {}, groups: [{ hs6: '850423', us: [['KR', '1', 6e6], ['MX', '1', 3e6], ['KR', '2', 1e6], ['SE', '2', 0]], euYear: [['CN', 'DE', 5e6], ['HR', 'DE', 4e6]], euYearNoCountry: 1e6, euMonth: [], euMonthNoCountry: 0 }] }, called = k => ({ KR: 'South Korea', MX: 'Mexico', CN: 'China', HR: 'Croatia', DE: 'Germany' })[k] || k;
const u = trade(tiny, 'us'); assert.equal(u.total, 10e6); assert.deepEqual(u.from.map(r => [r.k, r.share]), [['KR', .7], ['MX', .3]], 'nothing sold is left out, not shown as zero');
assert.equal(words(u, called).lead, 'In October 2026 the US imported large transformers for $10 million. The largest sellers were South Korea (70 %) and Mexico (30 %).');
const y = trade(tiny, 'year'); assert.equal(y.total, 10e6, 'goods without a country count in the total'); assert.equal(words(y, called).most, 'In 2025, 40 % came from other EU countries, and 50 % from outside the EU.');
assert.match(words(trade(tiny, 'month'), called).lead, /^No imports of large transformers to EU countries were reported for September 2026/);
assert.equal(one(tiny, 'SE').us, null); assert.equal(one(tiny, 'DE').buys.total, 9e6); assert.equal(one(tiny, 'US').buys.total, 10e6); assert.equal(cash(4e4, '€'), 'under €0.1 million'); assert.equal(port('NEW YORK, NY'), 'New York, NY'); assert.equal(EU.length, 27);
const T = read('grid-equipment-trade-v1.json'), cat = read('equipment-port-imports-v1.json'); if (cat.period.startsWith(T.us.period)) assert.equal(trade(T, 'us').total, cat.categories.find(c => c.hs6 === '850423').reportedPortValueUSD, 'the countries add up to the published total');
for (const to of ['us', 'year', 'month']) { const r = trade(T, to), w = words(r, called); assert.ok(r.from.length && Math.abs(r.from.reduce((s, q) => s + q.v, r.unknown) - r.total) < 1 && Math.abs(r.into.reduce((s, q) => s + q.v, r.unknown) - r.total) < 1); assert.doesNotMatch(w.lead + w.most, /undefined|NaN/); if (to !== 'us') assert.ok(r.into.every(q => EU.includes(q.k)), 'only EU countries buy'); }

// every statement has a source, a known stage and no empty text
const d = read('transformers-v1.json'), https = u => assert.match(u, /^https:\/\/[^\s"<>]+$/);
for (const f of d.facts) { https(f.url); for (const k of ['value', 'label', 'period', 'kind', 'note', 'source']) assert.ok(f[k], f.id + ' ' + k); assert.ok(['Estimated', 'Planned', 'Reported', 'Measured'].includes(f.kind)); }
for (const t of d.technologies) { https(t.url); assert.ok(d.stages[t.stage] && t.what && t.why && t.but && t.source, t.id); assert.ok(t.asOf === null || /^\d{4}-\d{2}$/.test(t.asOf), t.id); (t.more || []).forEach(m => https(m.url)); }
[...d.rules, ...d.makers].forEach(r => https(r.url)); assert.equal(new Set(d.technologies.map(t => t.id)).size, d.technologies.length);
console.log('transformers: arithmetic and facts ok');

const base = process.env.ENERGY_TEST_URL; if (base) (async () => {
  const { chromium } = require('playwright'), browser = await chromium.launch({ args: ['--no-sandbox'] }), shots = process.env.SHOTS, said = t => console.log('ok - ' + t);
  const open = async (q, { width = 1440, dark = false, before, errors } = {}) => { const c = await browser.newContext({ viewport: { width, height: width < 700 ? 780 : 900 }, reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light', acceptDownloads: true }), p = await c.newPage(); if (errors) p.on('pageerror', e => errors.push(q + ': ' + e)); if (before) await before(p); await p.goto(base + 'transformers.html' + q); await p.waitForSelector('body[data-ready]', { timeout: 30000 }); return p; };
  const text = (p, q) => p.locator(q).innerText(), errors = [], done = p => p.context().close();
  try {
    for (const width of process.env.ONLY ? [+process.env.ONLY] : [1440, 768, 390, 360]) for (const dark of [false, true]) {
      const p = await open('', { width, dark, errors }); await p.evaluate(() => document.querySelectorAll('main details').forEach(d => { d.open = true; })); await p.waitForSelector('#tfChart svg');
      const bad = await p.evaluate(() => { const bad = [], shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; document.querySelectorAll('main *, .np-path *').forEach(e => { if (!shown(e) || e.closest('.nl-sr')) return; if ([...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14) bad.push('small text: ' + e.textContent.slice(0, 40)); const r = e.getBoundingClientRect(); if (!e.closest('.np-table') && r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push('sticks out: ' + e.outerHTML.slice(0, 80)); });
        document.querySelectorAll('main button, main input, main summary, main .tf-go a').forEach(e => { if (shown(e) && e.getBoundingClientRect().height < 43.5) bad.push('small target: ' + e.outerHTML.slice(0, 80)); }); if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll: ' + document.documentElement.scrollWidth); return bad; });
      if (shots) await p.screenshot({ path: `${shots}/tf-${width}${dark ? '-dark' : ''}.png`, fullPage: true }); assert.deepEqual(bad, []); assert.doesNotMatch(await text(p, 'body'), /undefined|NaN|Invalid|null/); await done(p); said(`${width} px${dark ? ', dark' : ''}: fits and can be read`);
    }
    if (process.env.ONLY) return;
    {   // everything today's page had
      const p = await open('', { errors }); for (const id of ['overview', 'try', 'where', 'price', 'from', 'new', 'makers', 'rules', 'use']) assert.equal(await p.locator('#' + id).count(), 1, 'the old address #' + id);
      assert.equal(await p.locator('#tfFacts > div').count(), d.facts.length); assert.equal(await p.locator('#tfTech article').count(), d.technologies.length); assert.equal(await p.locator('#tfPlaces li').count(), d.places.length); assert.equal(await p.locator('#tfMakers > div').count(), d.makers.length); assert.equal(await p.locator('#tfRules > div').count(), d.rules.length);
      const page = await text(p, 'main'); for (const f of d.facts) assert.ok(page.includes(f.value) && page.includes(`${f.label}, ${f.period}`), 'the year stands beside the figure: ' + f.id); const links = await p.locator('main a').evaluateAll(l => l.map(a => a.href)); for (const x of [...d.facts, ...d.rules, ...d.makers, ...d.technologies, ...d.technologies.flatMap(t => t.more || [])]) assert.ok(links.includes(new URL(x.url).href), x.url);
      assert.ok(await p.locator('main a[target=_blank]').evaluateAll(l => l.every(x => x.protocol === 'https:' && x.rel === 'noopener'))); assert.match(await text(p, '#tfPriceSay'), /from January 2019 to/);
      assert.match(await text(p, '#tfAnswer'), /3\.4 % of the power is lost/); for (const name of ['Voltage in the line', 'Power to send', 'Distance']) assert.equal(await p.getByRole('slider', { name, exact: true }).count(), 1, 'a slider named ' + name);
      await p.locator('#tfVolt').focus(); await p.keyboard.press('Home'); assert.match(await text(p, '#tfAnswer'), /does not work/); await p.keyboard.press('End'); await p.keyboard.press('ArrowLeft'); assert.match(await text(p, '#tfAnswer'), /0\.3 %/); assert.equal(await p.locator('#tfVolt').getAttribute('aria-valuetext'), '420 kilovolts');
      const chart = p.locator('#tfChart svg'); await chart.focus(); await p.keyboard.press('Home'); assert.match(await text(p, '#tfChart .np-read'), /January 2019.* 100\.0.* 100\.0/); await done(p); said('all of today\'s page is here, and the tools answer');
    }
    {   // the map and the content follow each other
      const p = await open('', { errors }), us = trade(T, 'us'), eu = trade(T, 'year'); assert.match(await text(p, '.nl-m-h1'), /^Where large transformers come from$/); assert.match(await text(p, '#tfFromSay'), /countries sold to the US in/); assert.equal(await p.locator('#tfPeriod').isVisible(), false);
      await p.locator('[data-map=eu]').click(); assert.match(await text(p, '#tfFromTitle'), /EU countries/); assert.match(p.url(), /to=eu/); await p.locator('#tfPeriod [data-k=month]').click(); assert.match(await text(p, '.nl-m-lead'), /^In [A-Z][a-z]+ \d{4} EU countries/); await p.locator('#tfPeriod [data-k=year]').click();
      await p.locator('.nl-m-card select').selectOption('TR'); assert.match(await text(p, '#tfOne'), /^T.rk.*sold to EU countries for/); assert.match(p.url(), /country=TR/); await p.locator('#tfTo [data-k=us]').click(); assert.equal(await p.locator('[data-map=us]').getAttribute('aria-pressed'), 'true'); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'TR', 'the country stays when the buyer changes');
      await p.locator('#tfList summary').click(); assert.equal(await p.locator('#tfAll tbody tr').count(), us.from.length); const [file] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=trade]').click()]); assert.equal(fs.readFileSync(await file.path(), 'utf8').trim().split('\r\n').length, us.pairs.length + 1); await done(p);
      const q = await open('?to=eu&country=de#new', { errors }); assert.match(await text(q, '#tfOne'), /^Germany.*bought from abroad/); assert.equal(await q.locator('[data-map=eu]').getAttribute('aria-pressed'), 'true'); assert.ok(eu.into.some(r => r.k === 'DE')); const top = await q.locator('#new').evaluate(e => e.getBoundingClientRect().top); assert.ok(top > -5 && top < 200, 'an address with #new ends there: ' + top); await done(q); if (shots) for (const w of [1440, 390]) { const e = await open('?to=eu&country=tr', { width: w }); await e.waitForTimeout(800); await e.screenshot({ path: `${shots}/tf-eu-${w}.png` }); await done(e); } said('map, lists, address and download agree');
    }
    {   // a lost file is said, and the rest still works
      const p = await open('', { errors, before: q => q.route(/transformer-ppi|grid-equipment/, r => r.fulfill({ status: 404, body: '' })) }); assert.equal(await p.locator('#tfChart .tf-miss').count(), 1); assert.equal(await p.locator('#tfFrom .tf-miss').count(), 1); assert.match(await text(p, '.nl-m-lost'), /could not be loaded/); assert.equal(await p.locator('#tfTech article').count(), d.technologies.length); assert.doesNotMatch(await text(p, 'body'), /undefined|NaN|Loading/); await done(p); said('lost files are said');
    }
    {   // the other pages' menus still lead here
      const p = await browser.newPage(); for (const f of ['solar-wind.html', 'oil.html', 'us-grid.html', 'grid-supply.html']) { await p.goto(base + f, { waitUntil: 'domcontentloaded' }); assert.ok(await p.locator('a[href="/transformers.html"], a[href="transformers.html"]').count(), f); } await p.goto(base + 'transformers.html', { waitUntil: 'domcontentloaded' }); assert.ok(await p.locator('header a[href="near.html"], nav a[href="near.html"]').count(), 'the new menu leads to Near me'); said('menus lead here');
    }
    assert.deepEqual(errors, []); console.log('PASS transformers page');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
