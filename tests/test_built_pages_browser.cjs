// The pages about what is being built, in a browser: they fit and can be read on every size, their tools work, a lost file is said, and old addresses lead to them.
// Run with ENERGY_TEST_URL; ONLY=<part of a name> runs some of it.
const assert = require('node:assert/strict'), { chromium } = require('playwright'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', only = process.env.ONLY, errors = [];
const PAGES = {
  'data-centres.html': { files: /data-centres-v1|data-centre-power|region-power/, old: ['grid-supply.html#data-centres'], views: 3 },
  'materials-trade.html': { files: /grid-equipment-trade|equipment-port-imports|transformer-ppi|grid-procurement/, old: ['grid-supply.html#materials-trade', 'grid-supply.html#procurement'], views: 2 },
  'grid-supply-chains.html': { files: /grid-supply-v1/, old: ['grid-supply.html#demand'], views: 2 },
  'manufacturing.html': { files: /grid-manufacturing-projects|grid-supply-v1/, old: ['grid-supply.html#companies', 'grid-supply.html#supply-chain'], views: 2 }
};
const look = () => {   // text under 14 px, targets under 44 px, sideways scroll
  const bad = [], shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  document.querySelectorAll('main *, .np-path *').forEach(e => { if (shown(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13.9) bad.push('small text: ' + e.outerHTML.slice(0, 90)); });
  document.querySelectorAll('main button, main select, main input, main summary').forEach(e => { if (shown(e) && e.getBoundingClientRect().height < 43.5) bad.push('small target: ' + e.outerHTML.slice(0, 90)); });
  // text against the colour behind it, 4.5 to 1
  const rgb = c => (c.match(/[0-9.]+/g) || []).map(Number), lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  document.querySelectorAll('main *, .np-path *').forEach(e => { if (!shown(e) || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return; let a = e, back = null; while (a && !back) { const c = rgb(getComputedStyle(a).backgroundColor); if (c.length === 3 || c[3] === 1) back = c.slice(0, 3); a = a.parentElement; }
    const x = lum(rgb(getComputedStyle(e).color).slice(0, 3)), y = lum(back || [255, 255, 255]), k = (Math.max(x, y) + .05) / (Math.min(x, y) + .05); if (k < 4.5) bad.push(`weak text ${k.toFixed(1)}: ` + e.outerHTML.slice(0, 90)); });
  if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll'); return bad.slice(0, 5);
};
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const open = async (q, o = {}, before) => { const c = await browser.newContext({ viewport: { width: o.width || 1280, height: o.height || 800 }, reducedMotion: o.motion ? 'no-preference' : 'reduce', colorScheme: o.dark ? 'dark' : 'light', acceptDownloads: true }), p = await c.newPage(); p.on('pageerror', e => errors.push(q + ' ' + e.message)); if (before) await before(p);
    await p.goto(base + q, { waitUntil: 'domcontentloaded' }); return p; };
  const ready = p => p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 45000 }), done = p => p.context().close(), text = async (p, q) => (await p.locator(q).innerText()).split('\u00a0').join(' ');
  const part = async (name, f) => { if (only && !name.includes(only)) return; await f(); console.log('ok - ' + name); };
  try {
    for (const [page, x] of Object.entries(PAGES)) {
      for (const [width, height, dark] of [[1440, 900, false], [768, 1024, true], [390, 844, false], [360, 740, true]]) await part(`${page} ${width}${dark ? ' dark' : ''}: fits and can be read`, async () => {
        const p = await open(page, { width, height, dark }); await ready(p); assert.equal(await p.locator('.nl-m-views:not([data-row=places]) [data-map]').count(), x.views); for (const s of await p.locator('main details > summary').all()) await s.click(); await p.waitForTimeout(300);
        assert.deepEqual(await p.evaluate(look), []); await p.evaluate(t => { document.documentElement.dataset.theme = t; }, dark ? 'light' : 'dark'); await p.waitForTimeout(350); assert.deepEqual(await p.evaluate(look), [], 'the other colours, chosen by the visitor'); assert.doesNotMatch(await text(p, 'main'), /undefined|NaN|\bnull\b|Loading/); await done(p); });
      await part(`${page}: lost files are said, and nothing becomes zero`, async () => { const p = await open(page, {}, p => p.route(x.files, r => r.fulfill({ status: 404, body: '' }))); await ready(p); const t = await text(p, 'main'); assert.match(t, /could not be loaded/); assert.match(t, /Try again/); assert.doesNotMatch(t, /undefined|NaN|Loading/); await done(p); });
      await part(`${page}: old addresses`, async () => { for (const a of x.old) { const p = await open(a); await p.waitForURL('**/' + page + '*', { timeout: 30000 }); await done(p); const q = await open(a.replace('.html', '.html?old=1')); assert.match(q.url(), /old=1/); await done(q); } });
    }
    await part('data-centres.html: country, search and downloads', async () => {
      const p = await open('data-centres.html?country=no'); await ready(p); assert.equal(await text(p, '#dcPlaceTitle'), 'The power in Norway'); assert.match(await text(p, '#dcPlaceSay'), /no published figure/);
      await p.locator('#dcPick').selectOption('IE'); assert.match(await text(p, '#dcPlaceSay'), /use 23 % of the power in Ireland/); assert.match(p.url(), /country=IE/);
      await p.locator('#dcCountry').selectOption('NO'); assert.ok(await p.locator('#dcList tbody tr').count() > 3); await p.locator('#dcCountry').selectOption(''); await p.locator('#dcFind').fill('equinix'); assert.match(await p.locator('#dcList tbody tr').first().innerText(), /equinix/i);
      const [f] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=sites]').click()]); assert.equal(f.suggestedFilename(), 'nordl-data-centres.csv');
      await p.locator('[data-map=power]').click(); assert.match(await text(p, '.nl-m-h1'), /23 % of the power in Ireland/); await done(p);
    });
    for (const q of Object.keys(PAGES)) await part(q + ': the map moves, with no error in any view', async () => {
      for (const [width, height] of [[1440, 900], [390, 844]]) { const p = await open(q, { width, height, motion: true }); await ready(p); const n = await p.locator('.nl-m-views [data-map]').count();
        for (let i = 0; i < n; i++) { await p.locator('.nl-m-views [data-map]').nth(i).click(); await p.waitForTimeout(700); assert.deepEqual(errors, [], `${width} view ${i}`); } await done(p); }
    });
    await part('manufacturing.html: filters, makers and download', async () => {
      const p = await open('manufacturing.html'); await ready(p); assert.equal(await p.locator('#mfList article').count(), 8); await p.locator('#mfKind button', { hasText: 'Cables' }).click(); assert.equal(await p.locator('#mfList article').count(), 2); await p.locator('#mfLand button', { hasText: 'Sweden' }).click(); assert.match(await text(p, '#mfList'), /Karlskrona/);
      const [f] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=projects]').click()]); assert.equal(f.suggestedFilename(), 'nordl-grid-factories.csv'); await p.locator('#mfMake button', { hasText: 'Cables' }).click(); assert.match(await text(p, '#mfWho'), /Prysmian/); assert.equal(await p.locator('#mfNews dt').count(), 7); await done(p);
    });
    await part('grid-supply-chains.html: places and download', async () => {
      const p = await open('grid-supply-chains.html'); await ready(p); assert.match(await text(p, '#gsEuSay'), /2,820 new transformers/); assert.equal(await p.locator('#gsSteps li').count(), 4); await p.locator('#gsPlace button', { hasText: 'India' }).click(); assert.match(await text(p, '#gsPlaces'), /139,000 km are to be added/); await p.locator('#gsPlace button', { hasText: 'Norway' }).click(); assert.match(await text(p, '#gsPlaces'), /rising to about 20–30 billion kroner a year[^]*150 to 200 billion kroner over ten years/);
      const [f] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=needs]').click()]); assert.equal(f.suggestedFilename(), 'nordl-grid-needs.csv'); await done(p);
    });
    await part('materials-trade.html: groups, buyers, notices and downloads', async () => {
      const p = await open('materials-trade.html'); await ready(p); assert.match(await text(p, '#mtSay'), /large transformers to the United States/); assert.ok(await p.evaluate(() => document.getElementById('top').nordlFrame.map.report().ways) > 5, 'lines on the map');
      await p.locator('#mtGroup button', { hasText: 'Converters' }).click(); assert.match(await text(p, '#mtSay'), /converters and chargers/); await p.locator('#mtTo button', { hasText: 'whole year' }).click(); assert.match(await text(p, '#mtSay'), /EU countries for €/); assert.equal(await p.evaluate(() => document.getElementById('top').nordlFrame.state().view), 'eu', 'the map follows'); assert.equal(await text(p, '#mtWays'), '');
      const rows = await p.locator('#mtTed li').count(); assert.equal(rows, 10); await p.locator('#mtMore').click(); assert.equal(await p.locator('#mtTed li').count(), 30); await p.locator('#mtLand').selectOption('DEU'); assert.ok((await p.locator('#mtTed li').allInnerTexts()).every(t => t.includes('Germany')));
      const [f] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=trade]').click()]); assert.equal(f.suggestedFilename(), 'nordl-trade-850440-year.csv'); const [h] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=notices]').click()]); assert.equal(h.suggestedFilename(), 'nordl-grid-notices.csv'); await done(p);
    });
    assert.deepEqual(errors, []); console.log('PASS the pages about what is being built');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
