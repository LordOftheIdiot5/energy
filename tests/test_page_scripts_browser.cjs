// A page script that does not arrive must not leave a visitor with every section at once.
// portal.js (sections), workspace.js (menu on a phone) and data-cache.js: blocked once, blocked for good, and slow.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox']});
  const seen = p => p.evaluate(() => [...document.querySelectorAll('main > section.panel')].filter(x => x.getClientRects().length).map(x => x.id));
  const PRICES = ['priceNow', 'day', 'priceZones'];
  async function open(width, block, hash = '#prices') {
    const ctx = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce', timezoneId: 'Europe/Oslo'}), p = await ctx.newPage(), errors = [], asked = {};
    p.on('pageerror', e => errors.push(String(e)));
    // the most sections ever drawn, from the first moment on
    await p.addInitScript(() => { window.most = 0; const f = () => { const m = document.querySelector('main'); if (m) window.most = Math.max(window.most, [...m.children].filter(x => x.matches('section.panel') && x.getClientRects().length).length); requestAnimationFrame(f); }; f(); });
    for (const [name, how] of Object.entries(block)) await p.route(u => u.pathname.endsWith('/' + name), async r => { const n = asked[name] = (asked[name] || 0) + 1; if (how === 'ever' || (how === 'once' && n === 1)) return r.abort(); if (how === 'slow' && n === 1) await new Promise(q => setTimeout(q, 7000)); await r.continue().catch(() => {}); });
    await p.goto(base + 'index.html?old=1' + hash, {waitUntil: 'commit'}); if (hash) await p.waitForFunction(() => window.most > 0, null, {timeout: 30000});
    return {p, ctx, errors, asked};
  }
  const runs = p => p.waitForFunction(() => document.querySelector('.en-crumb')?.textContent === 'Energy / Power prices', null, {timeout: 25000});   // only portal.js writes this
  async function normal(width) {
    const {p, ctx, errors, asked} = await open(width, {'portal.js': 'count', 'workspace.js': 'count'}); await runs(p); await p.locator('#priceNow .pa-big').waitFor({timeout: 30000});
    assert.deepEqual(await seen(p), PRICES); assert.ok(await p.evaluate(() => window.most) <= 3, 'no flash of the whole list'); await p.waitForTimeout(4500);
    assert.deepEqual(asked, {'portal.js': 1, 'workspace.js': 1}, 'nothing is asked for twice'); assert.equal(await p.locator('#enLate').count(), 0); assert.deepEqual(errors, []); await ctx.close();
  }
  async function once(width) {
    const {p, ctx, errors, asked} = await open(width, {'portal.js': 'once', 'workspace.js': 'once', 'data-cache.js': 'once'}); await runs(p); await p.locator('#priceNow .pa-big').waitFor({timeout: 30000});
    assert.equal(asked['data-cache.js'], 2); for (const n of ['portal.js', 'workspace.js']) assert.ok(asked[n] >= 2 && asked[n] <= 3, n + ' asked for ' + asked[n] + ' times'); assert.deepEqual(await seen(p), PRICES); assert.ok(await p.evaluate(() => window.most) <= 3); assert.ok(await p.evaluate(() => document.querySelector('#priceNow').getBoundingClientRect().top) < 450);
    if (width < 700) { await p.locator('#enMenu').click(); assert.ok(await p.locator('#enNav a[href="#gas"]').isVisible(), 'the menu opens'); }
    assert.equal(await p.locator('#enLate').count(), 0); assert.deepEqual(errors, []); await ctx.close();
  }
  async function slow(width) {
    const {p, ctx, errors} = await open(width, {'portal.js': 'slow'}); await p.waitForTimeout(1500); assert.deepEqual(await seen(p), PRICES, 'while it is on its way');
    await runs(p); await p.waitForTimeout(4500);   // now the first, slow copy has arrived too
    await p.locator('#priceNow .pa-big').waitFor({timeout: 30000}); assert.deepEqual(await seen(p), PRICES); assert.ok(await p.evaluate(() => window.most) <= 3); assert.equal(await p.locator('#enLate').count(), 0); assert.deepEqual(errors, []); await ctx.close();
  }
  async function never(width) {
    const {p, ctx, asked} = await open(width, {'portal.js': 'ever'}); await p.locator('#priceNow .pa-big').waitFor({timeout: 30000});
    assert.deepEqual(await seen(p), PRICES); assert.equal((await p.locator('#enDetailTitle').innerText()).trim(), 'Power prices');
    const go = async (h, want) => { if (width < 700) await p.locator('#enMenu').click(); await p.locator(`#enNav a[href="${h}"]`).click(); await p.waitForTimeout(400); assert.deepEqual(await seen(p), want, h);
      await p.waitForFunction(() => scrollY < 50, null, {timeout: 10000}).catch(() => {}); const y = await p.evaluate(() => scrollY); assert.ok(y < 50, `${h} starts at the top, not at ${y}`); };   // a slow machine gets time, the demand is the same
    await go('#gas', ['gas']); await go('#prices', PRICES);
    await p.locator('#enLate').waitFor({timeout: 15000}); assert.match(await p.locator('#enLate').innerText(), /trying again/); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    await p.locator('#enLate button').waitFor({timeout: 60000}); assert.match(await p.locator('#enLate').innerText(), /could not be loaded/); assert.equal(asked['portal.js'], 5); assert.ok(await p.evaluate(() => window.most) <= 3);
    await ctx.close();
  }
  // A page picked in the menu while the whole page still loads: the visitor stands at its top, before and after the loading ends. Who scrolls is left alone.
  async function early(width) {
    for (const how of ['fine', 'ever']) for (const h of ['#gas', '#market', '#gas scroll', '#hydro scroll']) {
      const held = [], [hash, scroll] = h.split(' ');
      const c = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce', timezoneId: 'Europe/Oslo'}), q = await c.newPage(), y = () => q.evaluate(() => scrollY), atTop = async when => { const ok = await q.waitForFunction(() => scrollY < 50, null, {timeout: 2000}).catch(() => null); assert.ok(ok, `${how} ${hash} ${when}: ${await y()}`); };   // the browser may jump for a moment; the visitor ends at the top
      await q.route('**/brand/energy-mark.svg', r => { held.push(r); }); if (how === 'ever') await q.route(u => u.pathname.endsWith('/portal.js'), r => r.abort());
      await q.goto(base + 'index.html?old=1#prices', {waitUntil: 'commit'}); await q.waitForFunction(() => performance.timing.domContentLoadedEventEnd > 0, null, {timeout: 30000});   // the page's own scripts have run
      if (width < 700) await q.locator('#enMenu').click(); await q.locator(`#enNav a[href="${hash}"]`).click(); await q.locator(hash).waitFor(); await q.waitForTimeout(400);
      assert.equal(await q.evaluate(() => document.readyState), 'interactive', 'still loading'); await atTop('before');
      if (scroll) { await q.mouse.move(width / 2, 500); await q.mouse.wheel(0, 600); await q.waitForFunction(() => scrollY > 200); }
      for (const r of held) await r.continue(); await q.waitForFunction(() => document.readyState === 'complete'); await q.waitForTimeout(700);
      if (scroll) assert.ok(await y() > 200, `${how}: left alone after scrolling, ${await y()}`); else await atTop('after');
      await c.close();
    }
  }
  // From a link, a bookmark or a reload: a page of its own opens at its top, a part of a page at that part. Back returns to where the visitor was reading.
  async function direct(width) {
    const c = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce', timezoneId: 'Europe/Oslo'}), q = await c.newPage(), y = () => q.evaluate(() => Math.round(scrollY));
    const loaded = async () => { await q.waitForFunction(() => document.readyState === 'complete', null, {timeout: 60000}); await q.waitForTimeout(1500); };
    const down = async () => { await q.mouse.move(width / 2, 500); await q.mouse.wheel(0, 700); await q.waitForFunction(() => scrollY > 300); await q.waitForTimeout(300); };
    for (const h of ['#gas', '#weather', '#market', '#fuels', '#news', '#prices', '#hydro']) { await q.goto('about:blank'); await q.goto(base + 'index.html?old=1' + h, {waitUntil: 'commit'}); await loaded(); assert.ok(await y() < 50, `${h} opened at ${await y()}`); }
    await q.goto('about:blank'); await q.goto(base + 'index.html?old=1#demand', {waitUntil: 'commit'}); await loaded(); const top = await q.evaluate(() => document.querySelector('#demand').getBoundingClientRect().top), end = await q.evaluate(() => innerHeight + scrollY >= document.documentElement.scrollHeight - 2); assert.ok(await y() > 300 && (Math.abs(top) < 150 || end), `#demand is a part of a page: at ${top}`);
    for (const h of ['#prices', '#gas']) {
      await q.goto('about:blank'); await q.goto(base + 'index.html?old=1' + h, {waitUntil: 'commit'}); await loaded(); assert.equal(await q.evaluate(() => history.scrollRestoration), 'manual', h + ': set on the first load'); await down();
      await q.reload(); await loaded(); assert.ok(await y() < 50, `${h} after a reload: ${await y()}`);
    }
    await down(); const was = await y(); await q.goto(base + 'solar-wind.html?old=1'); await q.goBack({waitUntil: 'commit'}); await loaded(); assert.ok(await y() > 200, `#gas after Back: ${await y()}, was ${was}`);
    await c.close();
  }
  async function noData(width) {   // without data-cache.js there are no figures: say so, one section only
    const {p, ctx} = await open(width, {'data-cache.js': 'ever'}); await p.locator('#enLate button').waitFor({timeout: 30000}); assert.deepEqual(await seen(p), PRICES); await ctx.close();
  }
  async function overview(width) {   // the overview still starts, also when portal.js comes late
    const {p, ctx, errors} = await open(width, {'portal.js': 'once'}, ''); await p.locator('#ov2 .ov2-svg').first().waitFor({timeout: 60000}); await p.waitForFunction(() => document.querySelector('.en-crumb').textContent === 'Energy / Overview'); assert.ok((await seen(p)).length <= 1); assert.deepEqual(errors, []); await ctx.close();
  }
  try {
    // two pages at a time: most of this is waiting
    const jobs = [normal, once, slow, never, early, direct, noData, overview].flatMap(f => [1200, 390].map(w => [f, w])), bad = [];
    const work = async () => { for (let j; (j = jobs.shift());) await j[0](j[1]).then(() => console.log('ok', j[0].name, j[1]), e => { bad.push(e); console.log('FAIL', j[0].name, j[1], String(e.message).split('\n')[0]); }); };
    await Promise.all([work(), work()]); if (bad.length) throw bad[0];
    console.log('page scripts ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
