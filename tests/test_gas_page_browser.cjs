/* gas.html in a browser: fits on every screen, the map and the content together, figures on the countries, downloads and lost files.
 * The clock stands at the time the flows were collected, so the page is tested as visitors saw it then. */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8862/', shots = process.env.SHOTS, read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const I = require('../gas.js'), G = require('../gas-use.js'), flows = read(G.FLOWS), now = Date.parse(flows.collectedAt), S = I.stores(read('data/energy.json'), now), L = I.lng(flows, now), U = G.model(flows, read(G.CHECK), now, read(G.YEARLY), read(G.MONTHLY)), used = I.used(U);
let n = 0; const ok = t => { n++; console.log('ok ' + t); };
(async () => {
  const browser = await chromium.launch(), errors = [], text = async (p, q) => (await p.locator(q).innerText()).replace(/\u00a0/g, ' '), done = p => p.context().close();
  const open = async (q, o = {}, before) => {
    const c = await browser.newContext({ viewport: { width: o.width || 1440, height: o.height || 900 }, reducedMotion: 'reduce', colorScheme: o.dark ? 'dark' : 'light', timezoneId: 'Europe/Oslo', acceptDownloads: true }), p = await c.newPage(); p.on('pageerror', e => errors.push(q + ': ' + e)); await p.clock.setFixedTime(now);
    await p.addInitScript(() => { window.drawn = []; const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { window.drawn.push(String(t)); return f.call(this, t, ...a); }; });
    if (before) await before(p); await p.goto(new URL('gas.html' + q, base).href); await p.waitForFunction(() => { const e = document.querySelector('#gpUseSay'); return e && e.textContent && !/Loading/.test(document.querySelector('main').textContent + document.querySelector('.nl-m-lead').textContent); }, null, { timeout: 30000 }); return p;
  };
  const view = async (p, k) => { await p.locator('.nl-m-views[data-row=views]').evaluate(r => r.scrollTo({ left: r.scrollWidth, behavior: 'instant' })); await p.evaluate(() => { window.drawn = []; }); await p.locator(`[data-map=${k}]`).click(); };
  const onMap = (p, t) => p.waitForFunction(t => window.drawn.includes(t), t, { timeout: 8000 }).catch(() => assert.fail(`"${t}" is not written on the map`));
  try {
    for (const [width, height, dark] of [[2000, 900, false], [1440, 900, false], [1440, 900, true], [768, 1024, false], [390, 844, false], [390, 844, true], [360, 740, false]]) {
      const p = await open('?country=DE', { width, height, dark }); await p.evaluate(() => document.querySelectorAll('main details').forEach(d => { d.open = true; })); await p.waitForSelector('#gpDaily table');
      for (const k of ['stores', 'use', 'lng', 'pipes']) {
        await view(p, k); const seen = await p.evaluate(() => {
          const bad = [], shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; document.querySelectorAll('main *, .np-path *, .nl-map *').forEach(e => { if (shown(e) && [...e.childNodes].some(q => q.nodeType === 3 && q.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14) bad.push('small text: ' + e.textContent.slice(0, 40)); });
          document.querySelectorAll('main button, main select, main summary').forEach(e => { if (shown(e) && e.getBoundingClientRect().height < 43.5) bad.push('small target: ' + e.outerHTML.slice(0, 80)); }); if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll: ' + document.documentElement.scrollWidth); document.querySelectorAll('main svg text').forEach(e => { if (getComputedStyle(e.ownerSVGElement).overflowX !== 'visible' && e.getBBox().x < 0 || e.getBoundingClientRect().left < 4) bad.push('cut number: ' + e.textContent); }); return bad;
        }); assert.deepEqual(seen, [], `${width} px, ${k}`); if (shots) await p.screenshot({ path: `${shots}/gas-${width}${dark ? '-dark' : ''}-${k}.png`, fullPage: k === 'stores' });
      }
      assert.doesNotMatch(await text(p, 'main'), /NaN|undefined|null/); await done(p); ok(`${width} px${dark ? ', dark' : ''}: fits and can be read on all four maps`);
    }
    {
      const p = await open(''); assert.equal(await text(p, '.nl-m-h1'), `Europe’s gas stores ${S.eu.old ? 'were' : 'are'} ${I.pct(S.eu.pct)} full`); assert.ok((await text(p, '.nl-m-lead')).includes(I.day(S.eu.day)));
      await onMap(p, Math.round(S.rows.find(r => r.code === 'DE').pct) + '%'); assert.ok(!(await p.evaluate(() => window.drawn.some(t => /Map of gas/.test(t)))), 'the page’s label is not a figure');
      await view(p, 'lng'); assert.ok((await text(p, '.nl-m-h1')).startsWith('Most LNG comes in through')); await onMap(p, Math.round(L[0].v).toLocaleString('en-GB')); assert.match(p.url(), /map=lng/);
      await view(p, 'use'); await onMap(p, Math.round(used[0].value).toLocaleString('en-GB')); await view(p, 'pipes'); await p.waitForFunction(() => /pipelines in operation/.test(document.querySelector('.nl-map').innerText)); assert.match(await text(p, '.nl-m-lead'), /do not know how much gas/); ok('four maps, each with its own figures on the countries');
      await p.reload(); await p.waitForSelector('[data-map=pipes][aria-pressed=true]'); await done(p); ok('the link keeps the map');
    }
    {
      const p = await open('?country=NL'), nl = S.rows.find(r => r.code === 'NL'), f = I.flow(flows, 'NL', now); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'NL'); assert.ok((await text(p, '#gpSay')).startsWith(`The gas stores in the Netherlands are ${I.pct(nl.pct)} full`)); assert.equal(await p.locator('#gpFigs b').first().innerText(), I.pct(nl.pct)); assert.ok((await text(p, '.nl-m-card')).includes(I.gwh(f.at.lng)));
      assert.equal(await text(p, '#gpFlowSay'), I.flowSays(f, 'Netherlands', 'NL')); assert.equal(await p.locator('#gpFlow tbody tr').count(), f.next.length); assert.ok(await p.locator('#gpFlowChart').isHidden());
      await p.locator('.nl-m-card select').selectOption('GB'); assert.equal(await p.locator('#gpCountry').inputValue(), 'GB'); assert.match(p.url(), /country=GB/); assert.match(await text(p, '#gpSay'), /no store level for Great Britain.*not mean/); assert.equal(await p.locator('#gpFigs b').first().innerText(), '–'); assert.match(await text(p, '#gpDaysSay'), /have not kept daily levels for Great Britain, so this is Europe/);
      await p.locator('#gpCountry').selectOption('FR'); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'FR'); await p.locator('#gpCountry').selectOption('EU'); assert.equal(await p.locator('.nl-m-card select').inputValue(), '', 'all of Europe: no country is chosen on the map'); assert.equal(await text(p, '#gpFlowSay'), I.supplySays(U.supply)); assert.ok(await p.locator('#gpFlowChart').isVisible()); assert.ok(!/country=/.test(p.url())); ok('the map, the list and the content show the same country');
      await p.locator('#gpDaysPick button').nth(1).click(); assert.match(await text(p, '#gpDaysSay'), /TWh/); await p.locator('#gpDays svg').focus(); await p.keyboard.press('Home'); assert.match(await text(p, '#gpDays .np-read'), /2026: [\d,.]+ TWh/); assert.match(await text(p, '#gpDaysSrc'), /begins on 16 November 2026, so we cannot compare with earlier winters/); ok('day by day, in percent and TWh');
      assert.equal(await p.locator('#gpLng li').count(), L.length); assert.ok((await text(p, '#gpLng li:first-child >> nth=0')).includes(I.gwh(L[0].v))); assert.equal(await p.locator('#gpUse > div:first-child li').count(), used.length);
      const long = await p.locator('#gpUse u').evaluateAll(a => a.map(e => parseFloat(e.style.width))), all = [...used.map(c => c.value), ...U.monthly.map(k => U.C[k].monthly.value).sort((a, b) => b - a)], top = Math.max(...all); used.forEach((c, i) => assert.ok(Math.abs(long[i] - c.value / top * 100) < 1.5, 'both lists have one scale')); ok('LNG and gas use, on one scale');
      await p.locator('#gpTable summary').click(); await p.locator('#gpSort').selectOption('pct'); const first = await text(p, '#gpAll tbody tr:first-child'); assert.ok(first.includes(I.pct(S.rows[0].pct)), first); assert.match(await text(p, '#gpAll'), /No figure/);
      const [a] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=countries]').click()]), csv = fs.readFileSync(await a.path(), 'utf8'); assert.ok(csv.includes(String(S.eu.pct)) && /GIE AGSI/.test(csv) && /ENTSOG TP/.test(csv)); assert.doesNotMatch(csv, /null|undefined|NaN/);
      await p.locator('#gasWeeks summary').click(); const [b] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=days]').click()]); assert.ok(fs.readFileSync(await b.path(), 'utf8').split('\r\n').length > 100); await p.locator('#gpReasons summary').click(); assert.match(await text(p, '#gpWhy'), /Norway/); await p.locator('#gpSources summary').click(); assert.match(await text(p, '#gpSources'), /not sponsored or endorsed by ENTSOG/); assert.match(await text(p, '#gpMonthly'), /Eurostat/); await done(p); ok('every country, sorting, both downloads, reasons and sources');
    }
    {
      const lose = f => x => x.route(f, r => r.fulfill({ status: 404, body: '' })), p = await open('', {}, lose('**/data/energy.json*')); assert.match(await text(p, '#gpSay'), /could not be loaded/); assert.match(await text(p, '#gpFlowSay'), /% of the gas came from/); assert.doesNotMatch(await text(p, 'main'), /NaN|undefined|null/);
      await p.unroute('**/data/energy.json*'); await p.locator('#gpSay [data-load-again]').click(); await p.waitForFunction(() => /are [\d.]+% full/.test(document.querySelector('#gpSay').textContent)); await done(p); ok('the store file is lost: said, the rest works, and trying again helps');
      const q = await open('?country=DE', {}, lose('**/data/entsog-gas-flows-v1.json*')); assert.match(await text(q, '#gpSay'), /% full/); assert.match(await text(q, '#gpFlowSay'), /could not be loaded/); assert.match(await text(q, '#gpLngSay'), /could not be loaded/); await done(q); const w = await open('', {}, lose('**/data/last-weeks-v1.json*')); assert.match(await text(w, '#gpDaysSay'), /could not be loaded/); await done(w); ok('the flows or the kept days are lost: the stores are still there');
    }
    assert.deepEqual(errors, []); console.log(`${n} parts of the gas page work`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
