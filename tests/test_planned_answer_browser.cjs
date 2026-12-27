// The Planned projects page in a real browser: the answer on the first screen for each country, the choice remembered, the folded
// registers with nothing gone, and the old address. Run: ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_planned_answer_browser.cjs
const assert = require('assert'), {chromium} = require('playwright'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8765/', n0 = v => Math.round(v).toLocaleString('en-GB');

(async () => {
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox']});
  try {
    const sum = await (await fetch(base + 'data/planned-projects-v1.json')).json(), N = sum.norway, B = sum.britain; assert.ok(JSON.stringify(sum).length < 40000, 'small enough for a phone');
    async function open(width, route = {}) {
      const ctx = await browser.newContext({viewport: {width, height: width < 700 ? 844 : 900}, reducedMotion: 'reduce', hasTouch: width < 700}), p = await ctx.newPage(), errors = [], asked = [];
      p.on('pageerror', e => errors.push(String(e))); p.on('request', r => asked.push(r.url())); for (const [url, how] of Object.entries(route)) await p.route(url, how);
      await p.goto(base + '?old=1#news', {waitUntil: 'domcontentloaded'}); return {p, ctx, errors, asked, text: s => p.locator(s).innerText()};
    }
    for (const width of [1200, 390]) {
      const {p, ctx, errors, asked, text} = await open(width), high = width < 700 ? 844 : 900; await p.locator('#plAnswer .pa-level').waitFor({timeout: 45000});
      // 1. Norway first: the figures of the file, and that a plan is not a station
      let t = await text('#plAnswer'); assert.match(t, /^Planned water power in Norway/); for (const s of [`${n0(N.waiting.stations)} station`, `${n0(N.waiting.mw)} MW`, `${n0(N.given.stations)} station`, `${n0(N.notice.mw)} MW`, N.notice.largest[0].name, `${n0(N.draft.stations)} have a draft application`, 'Planned does not mean built.', 'Only water power, because']) assert.ok(t.includes(s), s);
      const box = await p.locator('#plAnswer .pa-level').boundingBox(); assert.ok(box.y >= 0 && box.y + box.height < high, `${width}: ends at ${Math.round(box.y + box.height)}`);
      assert.ok(!asked.some(u => u.includes('energy-projects-v1.json')), 'the large register waits until somebody opens it'); assert.match(await text('#plWhy'), /We have no cost figures for these projects/);
      const tall = await p.evaluate(() => document.documentElement.scrollHeight / innerHeight); assert.ok(tall < (width < 700 ? 4 : 2.5), `${width}: ${tall.toFixed(1)} screens`);
      assert.match(await p.locator('a.en-link[href="#news"]').first().textContent(), /Planned projects/);
      // 2. Britain: old entries are said in the answer; power and storage are not added; the choice is remembered
      await p.locator('#plCountry').selectOption('GB'); t = await text('#plAnswer'); assert.match(t, /^Being built in Great Britain/);
      for (const s of [`${n0(B.building.projects)} projects are reported`, `${n0(B.buildingOld.projects)} more are listed as being built, but nobody has updated them`, 'Northern Ireland is not included', `${n0(B.permission.projects)} project`]) assert.ok(t.includes(s), s);
      for (const r of B.buildingOld.largest.filter(r => r.mw >= 1000)) assert.ok(t.includes(r.name.replace(/ \(was.*/, '')), r.name);
      const low = await p.locator('#plAnswer .pa-level').boundingBox(); assert.ok(low.y + low.height < high, `${width}: the old entries end at ${Math.round(low.y + low.height)}`);
      await p.reload({waitUntil: 'domcontentloaded'}); await p.locator('#plAnswer .pa-level').waitFor({timeout: 45000}); assert.match(await text('#plTitle'), /Great Britain/); await p.locator('#plCountry').selectOption('NO');
      // 3. the proof, folded: every stage, the old permissions, both downloads, and the register with its search
      await p.locator('#plNorway > summary').click(); await p.locator('#plNorway > div > *').first().waitFor(); assert.equal(await p.locator('#plNorway tbody tr').count(), N.codes.length); t = await text('#plNorway'); assert.ok(t.includes(`${n0(N.givenOld.stations)} permissions are older than`)); assert.match(t, /They may have run out/);
      await p.locator('#plBritain > summary').click(); await p.locator('#plBritain > div > *').first().waitFor(); assert.equal(await p.locator('#plBritain table').last().locator('tbody tr').count(), B.stages.length);
      await p.locator('#plMethod > summary').click(); await p.locator('#plMethod > div > *').first().waitFor(); for (const f of ['planned-projects-v1', 'energy-projects-v1', 'uk-repd-projects-v1']) assert.ok((await fetch(new URL(await p.locator(`#plMethod a[href*="${f}"]`).getAttribute('href'), base), {method: 'HEAD'})).ok, f);
      await p.locator('#plWhy [data-pl-open]').click(); await p.waitForFunction(() => document.querySelectorAll('#projectSelect option').length > 100, null, {timeout: 45000});
      const k = await text('#projectKpis'); assert.ok(k.includes(n0(N.given.stations + N.givenOld.stations)), 'the register counts each station once as well: ' + k); await p.locator('#projectFind').fill('Nedre Driva'); assert.equal(await p.locator('#projectList article').count(), 1);
      assert.ok(await p.evaluate(() => ['#projectAtlas', '#projectMap'].some(s => document.querySelector(s).getClientRects().length > 0)), 'a map is there');
      assert.ok(await p.locator('.en-project-sources a').first().isVisible()); await p.waitForFunction(() => document.querySelector('#newsRows').innerText.trim(), null, {timeout: 45000});   // comes with the large snapshot
      const links = await p.locator('#projectReference a').evaluateAll(a => a.map(x => x.href)); assert.equal(links.length, 4); assert.equal(new Set(links).size, 4, 'each official page once'); assert.equal(await p.locator('#news > h3').count(), 1); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); assert.deepEqual(errors, []); await ctx.close();
    }
    { // what does not arrive is said, and the register below still opens
      const {p, ctx, text} = await open(390, {'**/data/planned-projects-v1.json*': r => r.fulfill({status: 404})}); await p.locator('#plAnswer .pa-miss').waitFor({timeout: 45000}); assert.match(await text('#plAnswer'), /could not be loaded/); assert.equal(await p.locator('#plAnswer .pa-big').count(), 0);
      await p.locator('#plRegister > summary').click(); await p.waitForFunction(() => document.querySelectorAll('#projectSelect option').length > 100, null, {timeout: 45000}); await ctx.close();
    }
    console.log('PASS planned projects page');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
