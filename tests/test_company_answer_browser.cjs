// Company economics: the list first, every company and industry gives an answer, Stockwatch's links work, the figures behind it are folded, the calculator agrees.
const { chromium } = require('playwright'), a = require('node:assert/strict'), C = require('../company-answer.js'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS;
(async () => {
  const b = await chromium.launch();
  try {
    { // going back, the browser can empty the calculator's menus before its price file arrives: they get their first choice and nothing breaks
      const p = await b.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.stack || e))); let let_go; const held = new Promise(r => { let_go = r; });
      await p.route('**/data/economic-reference-v1.json*', async r => { await held; await r.continue(); });
      await p.goto(base + '?old=1#market'); await p.locator('#ceModel').waitFor({ state: 'attached' });
      const menus = ['ceCompany', 'ceModel', 'ceScenario', 'cePowerZone'], at = () => p.evaluate(ids => ids.map(i => document.getElementById(i).selectedIndex), menus);
      await p.evaluate(ids => ids.forEach(i => { document.getElementById(i).selectedIndex = -1; }), menus); a.deepEqual(await at(), [-1, -1, -1, -1]);
      const came = p.waitForResponse('**/data/economic-reference-v1.json*'); let_go(); await (await came).finished();
      await p.waitForFunction(() => document.getElementById('ceModel').selectedIndex === 0, null, { timeout: 5000 }).catch(() => {}); a.deepEqual(errors, []); a.deepEqual(await at(), [0, 0, 0, 0]);
      a.match(await p.locator('#ceModelNote').textContent(), /gasoline/); await p.close();
    }
    for (const width of [1200, 390]) {
      const ctx = await b.newContext({ viewport: { width, height: 844 } }), p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.stack || e)));
      const text = async s => (await p.locator(s).innerText()).replace(/\s+/g, ' '), wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
      await p.goto(base + '?old=1#market'); await p.locator('#coAnswer .co-row').first().waitFor();
      const D = C.repair(await (await p.request.get(base + 'data/economics-v1.json')).json()), O = D.overview, by = id => O.models.find(m => m.model_id === id);
      const list = await text('#coAnswer'), first = C.FIRST.map(by).filter(m => m && m.latest); a.equal(await p.locator('#coAnswer .co-row').count(), C.FIRST.filter(by).length);
      for (const m of first) { const s = C.say(m); for (const t of [s.period, s.left && `${s.left.text} ${s.left.after}`]) if (t) a.ok(list.includes(t), `${t} in ${list}`); }
      for (const t of ['Not the profit of any company', 'Do not rank them or add them together']) a.ok(list.includes(t), t);
      a.equal(await p.locator('#market details[open]').count(), 0, 'all folded'); a.ok(await wide(), 'list'); const tall = await p.evaluate(() => document.documentElement.scrollHeight / innerHeight); console.log(width, 'screens', tall.toFixed(1)); a.ok(tall < (width < 500 ? 5.5 : 3.5), `${tall} screens`);
      if (shots) await p.screenshot({ path: `${shots}/economics-${width}-list.png`, fullPage: true });
      const options = await p.locator('#coPick option').evaluateAll(o => o.map(x => x.value).filter(Boolean)); a.equal(options.length, O.companies.length + O.industries.length);
      for (const o of options) { await p.locator('#coPick').selectOption(o); const t = await text('#coAnswer'); a.ok(await p.locator('#coAnswer .co-row, #coAnswer .pa-miss').count(), o); a.doesNotMatch(t, /NaN|undefined|null|\bbuy|\bsell/i, o); a.ok(await wide(), o); }
      const choose = async (o, name) => { await p.locator('#coPick').selectOption(o); if (shots) await p.screenshot({ path: `${shots}/economics-${width}-${name}.png`, fullPage: true }); return text('#coAnswer'); };
      let t = await choose('c:NHY.OL', 'Hydro'); a.match(t, /Hydropower: we have no fitting figure\./); a.doesNotMatch(t, /Denmark/); a.match(t, /Why the two aluminium figures differ/);
      t = await choose('c:ref:XHEL:FORTUM', 'Fortum'); a.match(t, /Power generation: we have no fitting figure\./); a.equal(await p.locator('#ceCompanyFold').isVisible(), false);
      t = await choose('c:ref:XOSL:EQNR', 'Equinor'); a.match(t, /western Denmark only/);
      await p.locator('#ceCompanyFold > summary').click(); await p.locator('#ceChart0 svg, #ceChart0 canvas').first().waitFor(); a.ok(await p.locator('#ceChart0').evaluate(e => e.clientWidth > 200)); a.ok(await wide(), 'history');
      for (const id of ['ceOthers', 'ceModels', 'cePrices', 'ceCompanies', 'ceChanges']) { await p.locator(`#${id} > summary`).click(); a.ok((await text(`#${id} > div`)).length > 200, id); a.ok(await wide(), id); }
      a.match(await text('#cePrices'), /average of .* against/); const all = await text('#economicsOverview'); a.doesNotMatch(all, /largest contribution|Inputs as of|\bcurrent\b/); a.match(await text('#ceModels'), /Yearly figure/);
      await p.locator('#ceChanges a').first().click(); a.equal(await p.locator('#market').isVisible(), true, 'a link to a figure stays on the page');
      await p.locator('#ceCompanies .ce-open').first().click(); a.equal(await p.locator('#coPick').inputValue(), 'c:' + await p.locator('#ceCompanies .ce-open').first().getAttribute('data-company'));
      await p.reload(); await p.locator('#coAnswer .co-row').first().waitFor(); a.notEqual(await p.locator('#coPick').inputValue(), '', 'the choice is remembered');
      // the calculator, with the file's own figures
      const m = by('aluminium.power_contribution'), x = Object.fromEntries(m.latest.inputs.map(i => [i.key, i.value])); await p.locator('#advancedScenario > summary').click(); await p.locator('#ceModel').selectOption('aluminium'); await p.locator('#ceScenario').selectOption('custom');
      a.equal(await p.locator('#ceIntensity').inputValue(), String(m.assumptions.find(k => k.key === 'mwh_per_t').value)); for (const [id, v] of [['ceAluminium', x.aluminium], ['cePower', x.power], ['ceEurUsd', x.fx], ['ceSource', 'test'], ['ceObservedDate', '2026-12-01']]) await p.locator('#' + id).fill(String(v));
      await p.locator('#ceCalculate').click(); a.match(await text('#companyScenarioResults'), new RegExp(m.latest.value.toLocaleString('en-GB', { maximumFractionDigits: 2 }).replace('.', '\\.'))); a.equal(await text('#ceStatus'), 'Calculated with the figures above.');
      await p.locator('#cePower').fill('60'); a.match(await text('#ceStatus'), /Recalculate/); a.match(await text('#correlations'), /no comparison with share prices/); a.ok(await wide(), 'calculator');
      // Stockwatch's links, every company
      for (const c of O.companies) { await p.goto('about:blank'); await p.goto(`${base}?old=1&economics_company=${encodeURIComponent(c.id)}#market`); await p.waitForFunction(n => document.querySelector('#coAnswer h2')?.textContent.startsWith(n), c.name); const top = await p.locator('#coAnswer h2').evaluate(e => e.getBoundingClientRect().top); a.ok(top > 0 && top < 700, `${c.name} at ${top}`); }
      await p.goto('about:blank'); await p.goto(base + '?old=1&economics_company=nobody#market'); await p.locator('#coAnswer .co-row').first().waitFor(); a.match(await text('#coAnswer'), /not among those we have figures for/);
      a.deepEqual(errors, []); await ctx.close();
    }
    const p = await b.newPage(); await p.route('**/data/economics-v1.json', r => r.fulfill({ status: 404, body: '' })); await p.goto(base + '?old=1#market'); await p.locator('#coAnswer [data-load-again]').waitFor(); a.equal(await p.locator('#advancedScenario').isVisible(), true);
    await p.unroute('**/data/economics-v1.json'); await p.locator('#coAnswer [data-load-again]').click(); await p.locator('#coAnswer .co-row').first().waitFor();
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
