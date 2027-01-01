// The Solar & Wind page: the answer for Norway, the world, an old country; nothing large loads before a fold opens; old addresses open their fold.
const { chromium } = require('playwright'), a = require('node:assert/strict'), fs = require('node:fs'), W = require('../solar-wind-answer.js');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', url = base + 'solar-wind.html?old=1';
(async () => {
  const b = await chromium.launch(); fs.mkdirSync('visual-audit/n60', { recursive: true });
  try {
    for (const width of [1200, 390]) {
      const c = await b.newContext({ viewport: { width, height: 844 } }), p = await c.newPage(), errors = [], asked = [];
      p.on('pageerror', e => errors.push(String(e))); p.on('request', r => { if (/\/data\//.test(r.url())) asked.push(r.url().split('/data/')[1].split('?')[0]); });
      await p.goto(url); await p.locator('#swAnswer .pa-card').first().waitFor();
      const D = await (await p.request.get(base + 'data/solar-wind-answer-v1.json')).json(), N = D.norway, E = D.ember, text = async s => (await p.locator(s).innerText()).replace(/\s+/g, ' ');
      const answer = () => text('#swAnswer'), has = async L => { const t = await answer(); for (const x of L) a.ok(t.includes(x), `${width}: "${x}" in: ${t}`); };
      await has([W.month(N.from) + ' to ' + W.month(N.to), W.twh(N.wind.now), W.twh(N.solar.now), 'only the solar power that reaches the grid', 'Statistics Norway']);
      a.equal((await answer()).includes('Ember'), false, 'Norway is not mixed with Ember');
      a.deepEqual([...new Set(asked)].sort(), ['gb-renewable-mix-v1.json', 'solar-wind-answer-v1.json'], 'only small files before a fold opens');
      const top = await p.evaluate(() => { const r = document.querySelector('#swAnswer .pa-cards').getBoundingClientRect(); return r.bottom; }); a.ok(top < 844, `both figures on the first screen, end at ${top}`);
      // the world: partly estimated in the answer itself
      await p.locator('#swPlace').selectOption('World'); const w = E.places.find(x => x.name === 'World');
      await has([W.twh(w.solar.now), W.twh(w.wind.now), 'partly estimated', W.month(w.from) + ' to ' + W.month(w.to)]);
      if (E.first) await has([`${E.first.year} was the first year`]);
      // a country whose months are too old: its last whole year, named
      const old = E.places.find(x => !x.from && x.to) || E.places.find(x => !x.from);
      await p.locator('#swPlace').selectOption(old.name); await has([`The whole year ${old.year.period}`, 'not for now']); a.equal((await answer()).includes('twelve months before'), false);
      a.equal(await p.locator('#swPlace option[value="Norway"]').count(), 0, 'Norway is there once');
      const names = await p.locator('#swPlace option').allTextContents(); a.deepEqual(names.filter(n => /[()]/.test(n)), [], 'names as people write them'); a.equal(new Set(names).size, names.length, 'no name twice');
      // the choice is remembered, and no page is wider than the screen
      await p.locator('#swPlace').selectOption('Denmark'); await p.reload(); await p.waitForFunction(() => document.querySelector('#swTitle').textContent.includes('Denmark'));
      a.equal(await p.locator('#swPlace').inputValue(), 'Denmark');
      a.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await p.screenshot({ path: `visual-audit/n60/answer-${width}.png`, fullPage: true });
      // a link inside the page opens its fold, and the script comes only then
      a.equal(await p.locator('#renew-inventory').getAttribute('open'), null);
      await p.locator('#swWhy a[href="#renew-places"]').click(); await p.waitForFunction(() => !document.querySelector('#renew-source').disabled);
      await p.waitForFunction(() => { const y = document.querySelector('#renew-places').getBoundingClientRect().top; return y > -200 && y < innerHeight; });
      // sums of GW only for the American list
      for (const [id, sum] of [['eia', true], ['wri', false], ['repd', false]]) { await p.locator('#renew-source').selectOption(id); a.equal((await text('#renew-kpis')).includes('Not added up'), !sum, id); a.equal(/ GW/.test(await text('#renew-chart')), sum, id); a.equal((await text('#renew-chart-note')).includes('GW'), sum, id); a.equal((await text('#renew-rows tr:first-child')).includes('Not added up'), !sum, id); }
      await p.locator('#state-renewables > summary').click(); a.equal(await p.locator('#swUS tbody tr').count(), D.us.length);
      a.deepEqual(errors, []); await c.close();
    }
    // every old address opens its fold
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    for (const id of ['ember-world', 'renew-places', 'norway-renewables', 'state-renewables', 'renew-generation', 'gb-generation', 'renew-evidence']) {
      await p.goto('about:blank'); await p.goto(url + '?old=1#' + id); await p.waitForFunction(i => { const e = document.getElementById(i), d = e.closest('details'); return d.open && !d.dataset.script; }, id);
    }
    // The data comes late: the visitor stands at the top of what they asked for, before and after it arrives. Once they scroll themselves, they are left alone.
    for (const width of [1200, 390]) {
      const c = await b.newContext({ viewport: { width, height: 844 } }), q = await c.newPage(); let hold = [], late = true;
      await q.route('**/data/**', r => (late ? hold.push(r) : r.continue()));
      const top = i => q.evaluate(x => Math.round(document.getElementById(x).getBoundingClientRect().top), i), let_go = async () => { late = false; await Promise.all(hold.splice(0).map(r => r.continue())); };
      const filled = { 'ember-world': '#ember-rows tr', 'renew-places': '#renew-rows tr', 'norway-renewables': '#no-renew-rows tr', 'state-renewables': '#state-rows tr', 'renew-generation': '#gen-rows tr', 'gb-generation': '#gb-gen-rows tr' };
      const there = async (i, when) => { const at = await q.waitForFunction(x => { const y = document.getElementById(x).getBoundingClientRect().top, end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2; return (y >= -1 && y <= 120) || (end && y > 0 && y < innerHeight); }, i, { timeout: 5000 }).catch(() => null); a.ok(at, `${width} #${i} ${when}: top ${await top(i)}`); };
      for (const id in filled) {
        late = true; await q.goto('about:blank'); await q.goto(url + '?old=1#' + id); await q.waitForTimeout(300); await there(id, 'before the data');
        await let_go(); await q.locator(filled[id]).first().waitFor({ state: 'attached' }); await q.locator('#swAnswer .pa-card').first().waitFor({ state: 'attached' }); await q.waitForTimeout(300); await there(id, 'after the data');
      }
      late = true; await q.goto('about:blank'); await q.goto(url + '?old=1#renew-places'); await q.waitForTimeout(300); await q.mouse.move(width / 2, 400); await q.mouse.wheel(0, -500); await q.waitForTimeout(200);
      await let_go(); await q.locator('#renew-rows tr').first().waitFor({ state: 'attached' }); await q.waitForTimeout(300); a.ok(await top('renew-places') > 844, `${width}: left alone after scrolling, top ${await top('renew-places')}`);
      await c.close();
    }
    // a file that does not come is said, and "Try again" fetches it
    await p.goto('about:blank'); await p.route('**/data/solar-wind-answer-v1.json', r => r.fulfill({ status: 404, body: '' })); await p.goto(url); await p.locator('#swAnswer [data-load-again]').waitFor();
    await p.unroute('**/data/solar-wind-answer-v1.json'); await p.locator('#swAnswer [data-load-again]').click(); await p.locator('#swAnswer .pa-card').first().waitFor();
    // The lists of plants: the first request is lost, and the page asks again by itself; the same for one country's plants. A file that is not there gives a button.
    for (const width of [1200, 390]) {
      const c = await b.newContext({ viewport: { width, height: 844 } }), q = await c.newPage(), n = {}, errors = []; let gone = false; q.on('pageerror', e => errors.push(String(e)));
      const said = async (s, x) => { await q.waitForFunction(([s, x]) => document.querySelector(s).textContent.includes(x), [s, x], { timeout: 30000 }); };
      await q.route(u => /data\/(solar-wind-v1\.json|renewable-places\/)/.test(u.href), r => { const k = r.request().url(); n[k] = (n[k] || 0) + 1; return gone ? r.fulfill({ status: 404, body: '' }) : n[k] === 1 ? r.abort() : r.continue(); });
      await q.goto(url + '?old=1#renew-places'); await said('#renew-status', 'trying again by itself'); await q.locator('#renew-rows tr').first().waitFor({ state: 'attached' });
      a.equal((await q.locator('#renew-status').textContent()).includes('trying again'), false); a.deepEqual(Object.values(n), [2], 'asked twice, not more');
      const region = await q.locator('#renew-region option').nth(1).getAttribute('value'); await q.locator('#renew-region').selectOption(region); await said('#renew-place-status', 'trying again by itself');
      await q.locator('#renew-place-rows tr').first().waitFor({ state: 'attached' }); a.deepEqual(Object.values(n), [2, 2]);
      gone = true; const next = await q.locator('#renew-region option').nth(2).getAttribute('value'); await q.locator('#renew-region').selectOption(next); await q.locator('#renew-place-status [data-load-again]').waitFor();
      a.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await q.screenshot({ path: `visual-audit/n60/lost-${width}.png` });
      gone = false; await q.locator('#renew-place-status [data-load-again]').click(); await q.locator('#renew-place-rows tr').first().waitFor({ state: 'attached' }); a.ok((await q.locator('#renew-place-status').textContent()).startsWith(next));
      a.deepEqual(errors, []); await c.close();
    }
    // a script that does not come can be asked for again
    await p.route('**/norway-renewables.js*', r => r.abort()); await p.locator('#norway-renewables > summary').click(); await p.waitForFunction(() => document.querySelector('#no-renew-status').textContent.includes('open it again'));
    await p.unroute('**/norway-renewables.js*'); await p.locator('#norway-renewables > summary').click(); await p.locator('#norway-renewables > summary').click(); await p.waitForFunction(() => !document.querySelector('#no-renew-area').disabled);
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
