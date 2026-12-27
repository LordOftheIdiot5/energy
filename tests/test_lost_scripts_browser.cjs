// A script of index.html that gets lost on the way: fetched once more without holding up the page; the few that others need make the page
// load again, once at most and never under a visitor who has begun; and a part that stays without its script says so.
// portal.js, workspace.js and data-cache.js: test_page_scripts_browser.cjs. ONLY=<part> runs one part, WIDTH=<n> one width.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.LOST_SHOTS;
(async () => {
  const launch = () => chromium.launch({args: ['--no-sandbox']}); let browser = await launch();
  // block: name -> what happens to request n (1, 2, ...): 'lost', 'fine', 'hangs' or a number of ms to wait
  async function open(width, block, hash = '', before) {
    const c = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce', timezoneId: 'Europe/Oslo'}), p = await c.newPage(), errors = [], asked = {}, again = []; let pages = 0;
    p.on('pageerror', e => errors.push(String(e))); p.on('request', r => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) pages++; if (/[?&]again=/.test(r.url()) && r.url().startsWith(base)) again.push(new URL(r.url()).pathname); });
    for (const [name, how] of Object.entries(block)) await p.route(u => u.pathname.endsWith('/' + name), async r => { const n = asked[name] = (asked[name] || 0) + 1, h = how(n);
      if (h === 'lost') return r.abort(); if (h === 'hangs') return; if (h > 0) await new Promise(x => setTimeout(x, h)); return r.continue().catch(() => {}); });
    if (before) await before(p); await p.goto(base + 'index.html?old=1' + hash, {waitUntil: 'commit'});
    return {p, errors, asked, again, pages: () => pages, notes: p.locator('.en-lost:visible'), key: () => p.evaluate(() => sessionStorage.getItem('nordl-loaded-again')), end: () => c.close(),
      settled: () => p.waitForFunction(() => document.readyState === 'complete', null, {timeout: 60000})};
  }
  const once = ms => n => n === 1 ? 'lost' : ms || 'fine', ever = () => 'lost';
  // script, page, what it draws
  const DRAWS = [['prices-answer.js', '#prices', '#priceNow .pa-big'], ['grid-answer.js', '#grid', '#gaAnswer .pa-big, #gaAnswer p'], ['company-answer.js', '#market', '#coAnswer .pa-big, #coAnswer p'], ['weather-answer.js', '#weather', '#waAnswer .pa-big, #waAnswer p']];
  const PARTS = {
    async normal(width) {
      const o = await open(width, {}); await o.p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000}); await o.settled(); await o.p.waitForTimeout(1500);
      assert.deepEqual(o.again, [], 'nothing is asked for twice'); assert.equal(o.pages(), 1); assert.equal(await o.p.locator('.en-lost').count(), 0); assert.equal(await o.key(), null); assert.deepEqual(o.errors, []); await o.end();
    },
    async back(width) { // lost once: fetched again while the page goes on working
      for (const [name, hash, sel] of DRAWS) {
        const o = await open(width, {[name]: once(2500)}, hash); await o.p.waitForFunction(() => document.querySelector('.en-crumb')?.textContent.startsWith('Energy / '), null, {timeout: 30000});
        for (let i = 0; i < 100 && o.asked[name] !== 2; i++) await o.p.waitForTimeout(100); assert.equal(o.asked[name], 2);
        // no standstill: the page answers at once while the second request is on its way
        const t = Date.now(); await o.p.evaluate(() => { location.hash = '#calculators'; }); await o.p.locator('#calculators').waitFor({timeout: 2000}); assert.ok(Date.now() - t < 2000, name + ': the page stands still');
        await o.p.evaluate(h => { location.hash = h; }, hash); await o.p.locator(sel).first().waitFor({timeout: 30000}); assert.equal(await o.p.locator('.en-lost').count(), 0); assert.equal(o.asked[name], 2); assert.equal(o.pages(), 1); assert.deepEqual(o.errors, []); await o.end();
      }
    },
    async order(width) { // two lost, the first slower than the second: they still run in their order
      const o = await open(width, {'economics-overview.js': once(2500), 'company-answer.js': once()}, '#market', p => p.addInitScript(() => { window.ran = [];
        new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => { const x = n.tagName === 'SCRIPT' && /sourceURL=\S*\/([a-z-]+)\.js/.exec(n.textContent.slice(-200)); if (x) ran.push(x[1]); }))).observe(document, {childList: true, subtree: true}); }));
      await o.p.waitForFunction(() => ran.length === 2, null, {timeout: 40000}); assert.deepEqual(await o.p.evaluate(() => ran), ['economics-overview', 'company-answer']); await o.p.locator('#coAnswer p').first().waitFor({timeout: 30000});
      assert.equal(await o.p.locator('.en-lost').count(), 0); assert.deepEqual(o.errors, []); await o.end();
    },
    async gone(width) { // lost for good: its part says so, the others do not
      const o = await open(width, {'company-answer.js': ever}, '#market'); await o.notes.waitFor({timeout: 40000}); await o.settled(); assert.equal(await o.notes.count(), 1);
      assert.match(await o.notes.innerText(), /^This part did not load in full\.\s*Load the page again$/); assert.equal(await o.notes.evaluate(e => e.parentElement.id), 'market'); assert.doesNotMatch(await o.p.locator('#market').innerText(), /Loading|Waiting/, 'and nothing still says it is loading'); assert.equal(o.asked['company-answer.js'], 2, 'once more, then no more');
      const b = o.notes.locator('button'); assert.ok((await b.boundingBox()).height >= (width > 760 ? 32 : 44), 'large enough for a mouse, and for a finger on a phone'); assert.ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
      if (shots) await o.p.screenshot({path: `${shots}/lost-${width}.png`});
      await o.p.evaluate(() => { location.hash = '#prices'; }); await o.p.locator('#priceNow .pa-big').waitFor({timeout: 30000}); assert.equal(await o.notes.count(), 0, 'not on another page');
      await o.p.evaluate(() => { location.hash = '#market'; }); await b.click(); await o.p.waitForFunction(() => performance.getEntriesByType('navigation')[0]?.type === 'reload', null, {timeout: 20000}); assert.equal(o.pages(), 2); await o.end();
    },
    async hangs(width) { // the second request never ends: 15 seconds, then the part says so
      const o = await open(width, {'company-answer.js': n => n === 1 ? 'lost' : 'hangs'}, '#market'); await o.notes.waitFor({timeout: 45000}); assert.equal(o.asked['company-answer.js'], 2); assert.deepEqual(o.errors, []); await o.end();
    },
    async map(width) { // the Overview's own script lost once: the map comes by itself, also when energy.json is refused at the same time
      for (const refused of [false, true]) {
        const o = await open(width, {'overview-v2.js': once()}, '', p => refused ? p.route('**/data/energy.json*', r => r.fulfill({status: 404, body: ''})) : null); await o.p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
        assert.equal(o.asked['overview-v2.js'], 2); assert.equal(o.pages(), 1); assert.equal(await o.p.locator('.en-lost').count(), 0); assert.equal(await o.p.evaluate(() => document.body.classList.contains('ov2-ready')), true, 'the new Overview, not the old one'); assert.deepEqual(o.errors, []); await o.end();
      }
    },
    async overview(width) { // without its script the old overview comes, and the note stands on the Overview only
      const o = await open(width, {'overview-v2.js': ever}); await o.notes.waitFor({timeout: 40000}); assert.equal(await o.notes.count(), 1); assert.equal(await o.p.evaluate(() => document.body.classList.contains('ov2-wait')), false, 'the old overview is there');
      assert.match(await o.notes.innerText(), /^This part did not load in full\.\s*Load the page again$/); assert.ok(await o.p.locator('#energyMap').isVisible(), 'not blank'); if (shots) await o.p.screenshot({path: `${shots}/lost-overview-${width}.png`});
      await o.p.evaluate(() => { location.hash = '#prices'; }); await o.p.locator('#priceNow .pa-big').waitFor({timeout: 30000}); assert.equal(await o.notes.count(), 0); await o.end();
    },
    async needed(width) { // others need it: the page loads again by itself, once, and forgets it when all is well
      const o = await open(width, {'generation-now.js': once()}, '#grid'); for (let i = 0; i < 300 && o.pages() < 2; i++) await o.p.waitForTimeout(100); assert.equal(o.pages(), 2);
      await o.p.waitForLoadState('load', {timeout: 60000}); await o.p.locator('#gaAnswer p').first().waitFor({timeout: 30000}); assert.equal(await o.p.evaluate(() => location.hash), '#grid'); assert.equal(await o.p.locator('.en-lost').count(), 0); await o.p.waitForTimeout(500); assert.equal(await o.key(), null); assert.equal(o.pages(), 2); await o.end();
    },
    async overviewNeeds(width) { // without gas-use.js the Overview would say that there is no gas data
      const o = await open(width, {'gas-use.js': once()}); for (let i = 0; i < 300 && o.pages() < 2; i++) await o.p.waitForTimeout(100); assert.equal(o.pages(), 2); await o.p.waitForLoadState('load', {timeout: 60000});
      await o.p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000}); assert.doesNotMatch(await o.p.locator('#ov2').innerText(), /No gas data available/); assert.equal(await o.p.locator('.en-lost').count(), 0); await o.end();
    },
    async seen(width) { // the Overview's script lost for good: the note is on the screen, not above it or under the top bar, also when the browser jumps to #overview, before or after the older overview appears
      for (const w of width === 390 ? [390] : [1200, 1440]) for (const hash of ['', '#overview']) {
        const o = await open(w, {'overview-v2.js': ever}, hash), label = `${w} ${hash}`; await o.notes.first().waitFor({timeout: 60000}); await o.settled(); await o.p.locator('#energyMap').waitFor({timeout: 60000}); await o.p.waitForTimeout(1500);
        const look = () => o.p.evaluate(() => { const n = document.querySelector('.en-lost'), r = n.getBoundingClientRect(), at = y => n.contains(document.elementFromPoint(r.left + 30, y)); return {height: r.height, seen: r.top >= 0 && r.bottom <= innerHeight && at(r.top + 3) && at(r.bottom - 3)}; });
        let l = await look(); assert.ok(l.seen, label + ': on the screen'); if (w > 760) assert.ok(l.height <= 44, `${label}: one low line, ${l.height}`);
        if (hash) { await o.p.evaluate(() => document.getElementById('overview').scrollIntoView()); l = await look(); assert.ok(l.seen, label + ': on the screen after the jump itself'); } await o.end();
      }
    },
    async stays(width) { // each script that others need, lost for good: the Overview has figures, and nothing on it says "Loading" for ever
      const first = (await (await fetch(base + 'index.html')).text()).match(/FIRST='([^']+)'/)[1].split(' '); assert.ok(first.length >= 9);
      for (const name of [...first, 'overview-v2', 'overview-world']) {
        const o = await open(width, {[name + '.js']: ever}); await o.notes.first().waitFor({timeout: 60000}); await o.settled(); const map = o.p.locator('#ov2 .ov2-svg:visible, #energyMap:visible'); await map.first().waitFor({timeout: 60000});
        // "Europe and the world" is empty until the new Overview is ready, and starts when it is reached; under the older overview, or without its own script, it stays empty
        if (name !== 'overview-world' && await o.p.evaluate(() => document.body.classList.contains('ov2-ready'))) { const w = o.p.locator('#ov2w'); await w.waitFor({timeout: 60000}); await w.scrollIntoViewIfNeeded(); await w.locator('section').first().waitFor({timeout: 60000}); }
        const loading = () => o.p.evaluate(() => [...document.querySelectorAll('main *')].filter(e => !e.children.length && /^\s*Loading/.test(e.textContent) && e.checkVisibility()).map(e => e.textContent.trim()));
        for (let i = 0; i < 60 && (await loading()).length; i++) await o.p.waitForTimeout(250); assert.deepEqual(await loading(), [], name);
        assert.equal(await map.count(), 1, name + ': one overview, not blank'); await o.end(); await browser.close(); browser = await launch();   // a fresh browser for each: eleven full pages in one are heavy
      }
    },
    async circle(width) { // lost for good: one new load, then the note, and nothing more by itself
      const o = await open(width, {'generation-now.js': ever}, '#grid'); await o.notes.waitFor({timeout: 60000}); await o.p.waitForTimeout(4000); assert.equal(o.pages(), 2, 'loaded again once'); assert.match(await o.notes.innerText(), /^Part of this page could not be loaded\.\s*Load the page again$/);
      await o.notes.locator('button').click(); for (let i = 0; i < 200 && o.pages() < 3; i++) await o.p.waitForTimeout(100); await o.p.waitForLoadState('load'); await o.notes.waitFor({timeout: 60000}); await o.p.waitForTimeout(3000); assert.equal(o.pages(), 3, 'the button loads once, not twice'); await o.end();
    },
    async begun(width) { // the visitor has pressed, typed or scrolled: never loaded again under their hands
      for (const act of [p => p.keyboard.press('Tab'), p => p.mouse.wheel(0, 200), p => p.mouse.click(5, 5)]) {
        const o = await open(width, {'generation-now.js': ever, 'workspace.js': n => n === 1 ? 3000 : 'fine'}, '#grid'); await o.p.waitForFunction(() => document.querySelector('#overview')); await act(o.p);
        await o.notes.waitFor({timeout: 60000}); await o.p.waitForTimeout(1500); assert.equal(o.pages(), 1); await o.end(); }
    },
    async storage(width) { // the browser allows no storage: then the page cannot know, and never loads again by itself
      const o = await open(width, {'generation-now.js': ever}, '#grid', p => p.addInitScript(() => Object.defineProperty(window, 'sessionStorage', {get() { throw new DOMException('denied', 'SecurityError'); }})));
      await o.notes.waitFor({timeout: 60000}); await o.p.waitForTimeout(2500); assert.equal(o.pages(), 1); await o.end();
    }
  };
  let red = 0;
  try {
    for (const [name, part] of Object.entries(PARTS)) for (const width of process.env.WIDTH ? [+process.env.WIDTH] : [1200, 390]) {
      if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) continue;
      try { await part(width); console.log('ok', name, width); } catch (e) { red++; console.log('FAILED', name, width, e.message.split('\n').filter(Boolean).slice(0, 5).join(' | '), (e.stack.match(/scripts_browser\.cjs:\d+/) || [''])[0]); }
    }
  } finally { await browser.close(); }
  if (red) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
