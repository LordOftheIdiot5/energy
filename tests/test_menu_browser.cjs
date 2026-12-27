// The top menu in a browser: hover, click, keys, Escape and the phone menu; the search and what it loads; and links that work when the script is lost.
// The map library is held back, so no map is drawn here: this is about the menu, and it stays quick. The maps have their own tests.
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS;
setTimeout(() => { console.error('FAIL: the menu test took more than two minutes'); process.exit(1); }, +process.env.LIMIT || 120000).unref();
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] }), PLANTS = 'https://tiles.nordl.dev/test-plants.json';
  const open = async (page, width, height, set = {}) => {
    const c = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width < 1000, ...set }), p = await c.newPage(); p.setDefaultTimeout(15000); p.asked = []; p.errors = [];
    p.on('request', r => p.asked.push(r.url())); p.on('pageerror', e => p.errors.push(String(e)));
    await c.route(u => !u.href.startsWith(base), r => r.request().url() === PLANTS ? r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { rows: [['g1', 'Testberg wind farm', 'Norway', 'wind', 'operating', 120, 6.5, 60.25]] } }) : r.abort());
    await c.route('**/data/world-map/tiles-v1.json*', r => r.fulfill({ json: { files: { 'plants-search-v1.json': { url: PLANTS } } } }));
    if (set.lost) await c.route('**/energy-menu.js*', r => r.abort());
    await p.goto(base + page, { waitUntil: 'load' }); return p;
  };
  const shown = p => p.evaluate(() => [...document.querySelectorAll('.nl-heads details')].filter(d => d.open).map(d => d.querySelector('summary').textContent));
  const until = async (p, want, what) => { let s; for (let i = 0; i < 30; i++) { s = await shown(p); if (JSON.stringify(s) === JSON.stringify(want)) return; await p.waitForTimeout(100); } assert.deepEqual(s, want, what); };
  const over = p => p.evaluate(() => { const w = innerWidth; return { wide: document.documentElement.scrollWidth - w, out: [...document.querySelectorAll('.nl-top a, .nl-top summary, .nl-top input, .nl-top button')].map(e => [e.textContent || e.tagName, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.left < -.5 || r.right > w + .5)).map(x => x[0]),
    low: [...document.querySelectorAll('.nl-top a, .nl-top summary, .nl-top input, .nl-top button')].map(e => [e.textContent || e.tagName, e.getBoundingClientRect()]).filter(([, r]) => r.width && r.height < 43.5).map(x => x[0]),
    small: [...document.querySelectorAll('.nl-top *')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && !e.classList.contains('nl-sr') && parseFloat(getComputedStyle(e).fontSize) < 14).map(e => e.textContent) }; });
  const fits = { wide: 0, out: [], low: [], small: [] };
  try {
    // a wide screen
    for (const page of ['map.html', 'power-map.html?old=1&region=europe']) {
      const p = await open(page, 1440, 900); assert.deepEqual(await over(p), fits, page);
      const at = await p.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(); return [r('.nl-top').bottom, r('.nl-under').top, r('.nl-under').bottom, innerHeight, r(document.querySelector('.wm-panel') ? '.wm-top' : '.pm-top').top]; });
      assert.equal(at[0], at[1], page + ': the map begins where the menu ends'); assert.equal(at[2], at[3], page); assert.ok(at[4] >= at[0], page + ': the map’s own bar is below the menu');
      if (page === 'map.html') assert.equal(await p.locator('.nl-heads a[aria-current] b').textContent(), 'Infrastructure atlas', page);
      await p.locator('summary', { hasText: 'Power' }).hover(); await until(p, ['Power'], 'opens on hover'); if (shots) await p.screenshot({ path: `${shots}/menu-1440-${page.slice(0, 5)}.png` });
      await p.locator('summary', { hasText: 'Fuels' }).hover(); await until(p, ['Fuels'], 'the next one takes over');
      await p.mouse.move(700, 850); await until(p, [], 'closes when the mouse has left');
      await p.locator('summary', { hasText: 'Fuels' }).click(); await p.mouse.move(700, 850); await p.waitForTimeout(400); await until(p, ['Fuels'], 'a click keeps it open');
      await p.keyboard.press('Escape'); await until(p, [], 'Escape closes'); assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Fuels', 'the keyboard is back on the heading');
      await p.keyboard.press('Enter'); await until(p, ['Fuels'], 'opens by keyboard'); await p.keyboard.press('Tab'); assert.match(await p.evaluate(() => document.activeElement.href), /oil[.]html$/);
      await p.mouse.click(700, 850); await until(p, [], 'a click outside closes'); assert.deepEqual(p.errors, [], page); await p.context().close();
    }
    // the search: nothing is loaded before the visitor types, and the list of plants only when asked for
    { const p = await open('map.html', 1440, 900), got = s => p.asked.filter(u => u.includes(s)).length, box = p.locator('.nl-find input'), first = () => p.locator('.nl-find li a').first();
      assert.equal(got('region-power-v1'), 0, 'no list of countries before typing'); assert.equal(got('test-plants'), 0);
      await box.fill('gas st'); await first().waitFor(); assert.match(await first().innerText(), /Gas storage/); assert.match(await first().getAttribute('href'), /^index[.]html#gas$/);
      await box.fill('norw'); await p.locator('.nl-find a', { hasText: 'Norway' }).waitFor(); assert.match(await p.locator('.nl-find a', { hasText: 'Norway' }).getAttribute('href'), /region=europe&country=NOR$/); assert.equal(got('region-power-v1'), 1);
      // pages that a joined entry has taken in are still found, each at its own address
      for (const [q, title, to] of [['china', 'China', 'energy-map.html?region=china'], ['pump', 'Pump prices', 'index.html#pump'], ['datasets', 'Datasets and API', 'index.html#datasets'], ['infrastructure', 'Infrastructure atlas', 'map.html']]) { await box.fill(q); await p.locator(`.nl-find a[href="${to}"]`, { hasText: title }).first().waitFor(); }
      await box.fill('testberg'); await p.locator('.nl-find button').waitFor(); assert.equal(got('test-plants'), 0, 'the plants wait for a press'); await p.locator('.nl-find button').click();
      const plant = p.locator('.nl-find a', { hasText: 'Testberg wind farm' }); await plant.waitFor(); assert.equal(await plant.getAttribute('href'), 'map.html?layers=grid,plants#map=11/60.25/6.5'); assert.match(await plant.innerText(), /Wind, 120 MW, Norway/);
      if (shots) await p.screenshot({ path: `${shots}/menu-search.png` });
      await box.press('ArrowDown'); assert.match(await p.evaluate(() => document.activeElement.textContent), /Testberg/); await p.keyboard.press('Escape'); assert.equal(await p.locator('.nl-find ul').isVisible(), false); assert.equal(await p.evaluate(() => document.activeElement.tagName), 'INPUT');
      await box.fill('zzzz'); await p.locator('.nl-find li', { hasText: 'Nothing found' }).waitFor(); assert.deepEqual(p.errors, []); await p.context().close(); }
    // small screens
    for (const [w, h] of [[768, 1024], [390, 844], [360, 740], [844, 390]]) for (const page of ['map.html', 'power-map.html?old=1']) {
      const at = `${page} ${w}`, p = await open(page, w, h); assert.deepEqual(await over(p), fits, at); const burger = p.locator('.nl-burger');
      assert.equal(await p.locator('.nl-menu').isVisible(), false, at); await burger.tap(); assert.equal(await p.locator('.nl-menu').isVisible(), true, at); assert.equal(await burger.getAttribute('aria-expanded'), 'true');
      await p.locator('summary', { hasText: 'Companies and tools' }).tap(); await until(p, ['Companies and tools'], at); assert.deepEqual(await over(p), fits, at + ' open');
      const last = p.locator('.nl-panel a', { hasText: 'Methods' }); await last.scrollIntoViewIfNeeded(); assert.ok(await last.evaluate(e => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && e.contains(document.elementFromPoint(r.left + 20, r.top + r.height / 2)); }), at + ': the last entry can be reached');
      if (shots) await p.screenshot({ path: `${shots}/menu-${w}-${page.slice(0, 5)}.png` });
      await p.keyboard.press('Escape'); assert.equal(await p.locator('.nl-menu').isVisible(), false, at); if (shots) await p.screenshot({ path: `${shots}/page-${w}-${page.slice(0, 5)}.png` }); assert.deepEqual(p.errors, [], at); await p.context().close();
    }
    // the script does not come: every link is there, and the Menu button of a phone still opens them
    for (const [w, set] of [[1440, { lost: true }], [390, { lost: true }], [390, { javaScriptEnabled: false }]]) {
      const p = await open('power-map.html?old=1', w, 844, set); if (w < 1000) await p.locator('.nl-burger').click(); assert.equal(await p.locator('.nl-heads a').count(), 30);
      await p.locator('summary', { hasText: 'Fuels' }).click(); await p.locator('.nl-heads a', { hasText: 'Oil' }).click(); await p.waitForURL('**/oil.html'); await p.context().close();
    }
    // the look follows the device, and changes nothing on a page that does not use its names
    for (const [colorScheme, bg] of [['light', 'rgb(255, 255, 255)'], ['dark', 'rgb(8, 19, 32)']]) {
      const p = await open('data-coverage/', 390, 844, { colorScheme }), look = () => p.evaluate(() => [...document.querySelectorAll('body, body *')].slice(0, 400).map(e => { const s = getComputedStyle(e); return [s.color, s.backgroundColor, s.font, s.margin, s.padding].join(); }).join('|')), before = await look();
      await p.addStyleTag({ url: base + 'energy-look.css' }); assert.equal(await look(), before, 'an old page looks the same'); await p.evaluate(() => { document.body.innerHTML = '<main class="nl-page"><h1>A</h1></main>'; });
      assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('main')).backgroundColor), bg); await p.context().close();
    }
    console.log('PASS the menu: hover, click, keys, phones, search, and without its script');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
