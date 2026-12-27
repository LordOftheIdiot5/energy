/* internet.html in a browser: fits on every screen, the map and the content together, cables and masts read only when asked for, outages in words only,
 * search, downloads and lost files. */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8848/', shots = process.env.SHOTS, read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const I = require('../internet.js'), D = read('data/internet/broadband-coverage-v1.json'), cables = read('data/internet/sea-cables-v1.json'), masts = read('data/internet/mast-density-v1.json'), ok = t => console.log('ok - ' + t); let n = 0;
(async () => {
  const browser = await chromium.launch(), errors = [];
  const open = async (q, o = {}, before) => { const c = await browser.newContext({ viewport: { width: o.width || 1440, height: o.height || 900 }, reducedMotion: 'reduce', colorScheme: o.dark ? 'dark' : 'light', timezoneId: o.zone || 'Europe/Oslo', acceptDownloads: true }), p = await c.newPage(); p.asked = []; p.on('pageerror', e => errors.push(q + ': ' + e)); p.on('request', r => p.asked.push(new URL(r.url()).pathname)); if (before) await before(p); await p.goto(new URL('internet.html' + q, base).href);
    await p.waitForFunction(() => !/Loading/.test(document.querySelector('#imSay').textContent + document.querySelector('.nl-m-lead').textContent), null, { timeout: 30000 }); return p; };
  const text = (p, q) => p.locator(q).innerText(), done = p => p.context().close(), read1 = (p, f) => p.asked.some(a => a.endsWith(f));
  const view = async (p, k) => { await p.locator('.nl-m-views[data-row=views]').evaluate(r => r.scrollTo({ left: r.scrollWidth, behavior: 'instant' }));      // on a narrow phone an arrow lies over the last button until then
    await p.locator(`[data-map=${k}]`).click(); await p.waitForFunction(() => !/Loading/.test(document.querySelector('.nl-m-lead').textContent), null, { timeout: 30000 }); };
  const no = I.figure(D, 'NO', 'fibre', 'total'), CABLE = [95, 227, 255], DENSE = [187, 201, 130];
  // how many points of the map are close to a colour
  const point = async (p, c, words) => { const at = await p.evaluate(c => { const v = document.querySelector('.nl-m-canvas'), r = v.getBoundingClientRect(), k = v.width / r.width, d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data; for (let y = Math.round(v.height * .3); y < v.height * .8; y++) for (let x = Math.round(v.width * .45); x < v.width * .7; x++) if (c.every((q, j) => Math.abs(d[(y * v.width + x) * 4 + j] - q) < 30)) return [r.left + x / k, r.top + y / k]; return null; }, c);
    assert.ok(at, 'nothing to point at'); await p.mouse.move(...at); assert.match(await text(p, '.nl-m-tip'), words); };
  const marks = (p, c) => p.evaluate(c => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => { const v = document.querySelector('.nl-m-canvas'), d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (c.every((x, j) => Math.abs(d[i + j] - x) < 30)) n++; r(n); }))), c);
  const drawn = async (p, c, least, words) => { let n = 0; for (let i = 0; i < 40 && n < least; i++) { n = await marks(p, c); if (n < least) await p.waitForTimeout(250); } assert.ok(n >= least, `${words}: ${n}`); };      // the globe's own file can come after the page's
  try {
    for (const [width, height, dark] of [[1440, 900, false], [1440, 900, true], [768, 1024, false], [768, 1024, true], [390, 844, false], [390, 844, true], [360, 740, false], [360, 740, true]]) {
      const p = await open('?country=NO', { width, height, dark }); await p.evaluate(() => document.querySelectorAll('main details').forEach(d => { d.open = true; })); await p.waitForSelector('#imCableList table');
      for (const k of ['cover', 'cables', 'masts']) {
        await view(p, k); const seen = await p.evaluate(() => { const bad = [], shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; document.querySelectorAll('main *, .np-path *, .nl-map *').forEach(e => { if (!shown(e)) return; if ([...e.childNodes].some(q => q.nodeType === 3 && q.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14) bad.push('small text: ' + e.textContent.slice(0, 40)); });
          document.querySelectorAll('main button, main select, main input, main summary').forEach(e => { if (shown(e) && e.getBoundingClientRect().height < 43.5) bad.push('small target: ' + e.outerHTML.slice(0, 80)); }); if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll: ' + document.documentElement.scrollWidth); return bad; });
        assert.deepEqual(seen, [], `${width} px, ${k}`); if (shots) await p.screenshot({ path: `${shots}/internet-${width}${dark ? '-dark' : ''}-${k}.png`, fullPage: k === 'cover' });
      }
      await done(p); n++; ok(`${width} px${dark ? ', dark' : ''}: fits and can be read on all three maps`);
    }
    {
      const p = await open('?country=NO'); assert.equal(await text(p, '.nl-m-h1'), `Fibre reaches ${I.pct(no)} of homes in Norway`); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'NO'); assert.ok((await text(p, '.nl-m-card')).includes(String(no)), 'the card has the same figure'); assert.ok((await text(p, '#imFigs')).includes(I.pct(no)));
      assert.ok(!read1(p, 'sea-cables-v1.json') && !read1(p, 'mast-density-v1.json'), 'the large files wait until they are asked for');
      await p.locator('.nl-m-card select').selectOption('GR'); assert.match(await text(p, '#imTitle'), /^Greece/); assert.match(p.url(), /country=GR/); await p.locator('#imCountry').selectOption('DK'); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'DK'); assert.match(await text(p, '.nl-m-h1'), /Denmark/);
      await p.locator('[data-pick=fiveRural]').click(); assert.match(await text(p, '.nl-m-h1'), /^5G reaches .* of rural homes in Denmark/);
      await p.locator('#imCountry').selectOption('EU'); assert.match(await text(p, '#imTitle'), /^EU/); await p.locator('.nl-m-card select').selectOption('UA'); assert.match(await text(p, '#imSay'), /Eurostat gives no fibre figure for Ukraine/); assert.doesNotMatch(await text(p, '#imFigs'), /\b0%/); assert.equal((await text(p, '#imFigs')).split('No figure').length, 5); n++; ok('the map and the content follow each other; a country without figures is said');
      await p.locator('#imCountry').selectOption('NO'); const chart = p.locator('#imYears svg'); await chart.focus(); await p.keyboard.press('Home'); assert.match(await text(p, '#imYears .np-read'), new RegExp('^' + D.years[0])); await p.locator('#imYearsPick button').nth(1).click(); assert.match(await text(p, '#imYearsTitle'), /^5G/);
      const G = I.gaps(D, 'fibre').rows; assert.ok((await text(p, '#imGapLists div:first-child li:first-child')).startsWith(G[0].name)); const long = await p.locator('#imGapLists u').evaluateAll(a => a.map(e => parseFloat(e.style.width))); assert.ok(Math.abs(long[long.length - 1] - Math.abs(G[G.length - 8].gap) / G[0].gap * 100) < .2, 'both lists have one scale'); if (G.some(r => r.gap < 0)) assert.match(await text(p, '#imGapLists'), /points ahead/);
      await p.locator('#imA').selectOption('SE'); await p.locator('#imB').selectOption('RO'); assert.match(await text(p, '#imCompare thead'), /Sweden\s+Romania/); assert.ok((await text(p, '#imCompare tbody tr:first-child')).includes(I.pct(I.figure(D, 'RO', 'fibre', 'total')))); n++; ok('years, town and country, two countries');
      await p.locator('#imTable summary').click(); assert.equal(await p.locator('#imAll tbody tr').count(), D.rows.length); await p.locator('#imSort').selectOption('five'); assert.equal(await text(p, '#imAll tbody tr:first-child th'), I.sorted(D, 'five', '')[0].name); await p.locator('#imFind').fill('nor'); assert.equal(await p.locator('#imAll tbody tr').count(), 1); await p.locator('#imFind').fill('zzz'); assert.match(await text(p, '#imAll'), /No country with that name/);
      const [file] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=all]').click()]); assert.equal(fs.readFileSync(await file.path(), 'utf8').trim().split('\r\n').length, 1 + D.rows.length * Object.keys(D.technologies).length * 2 * D.years.length);
      await p.locator('#imMasts summary').click(); const [two] = await Promise.all([p.waitForEvent('download'), p.locator('[data-save=masts]').click()]); assert.equal(fs.readFileSync(await two.path(), 'utf8').trim().split('\r\n').length, 1 + masts.rows.filter(r => r[2] > 0).length); await done(p); n++; ok('every country, search, sorting and downloads');
    }
    {
      const p = await open('?country=NO'); assert.ok((await marks(p, DENSE)) < 50, 'no masts before they are chosen');
      await view(p, 'cables'); assert.match(await text(p, '.nl-m-lead'), /This map is incomplete\./); assert.ok((await text(p, '.nl-m-lead')).includes(`${cables.notFound.length} of ${cables.lookedFor} well-known cables were not found`)); await drawn(p, CABLE, 1000, 'the cables are drawn as lines'); await point(p, CABLE, /km mapped/); assert.match(p.url(), /map=cables/); assert.ok(!read1(p, 'mast-density-v1.json'));
      await view(p, 'masts'); assert.match(await text(p, '.nl-m-lead'), /does not show coverage/); assert.match(await text(p, '.nl-m-key'), /None mapped/); await drawn(p, DENSE, 5000, 'the squares are filled'); await point(p, DENSE, /per 1,000 km²[^]*mapped in this square/);
      await view(p, 'cover'); assert.equal(await p.locator('.nl-m-card select').inputValue(), 'NO', 'the country is kept'); await p.locator('.nl-m-ly summary').click(); await p.locator('.nl-m-ly input[value=cables]').check(); await drawn(p, CABLE, 200, 'cables can lie on the map of Europe too'); await done(p); n++; ok('cables and masts on the map');
      const q = await open('?map=masts'); assert.equal(await q.locator('[data-map=masts]').getAttribute('aria-pressed'), 'true'); await done(q);
    }
    {
      const p = await open('?country=NO#imSources'); assert.ok(await p.locator('#imSources').evaluate(e => e.open)); await p.waitForFunction(() => /Not found by name/.test(document.querySelector('#imFound').textContent)); for (const c of cables.notFound) assert.ok((await text(p, '#imFound')).includes(c), c);
      const out = await text(p, '#outages'); assert.match(out, /We have no source for internet outages that we may use/); assert.doesNotMatch(out, /\d/); assert.equal(await p.locator('#outages :is(svg, canvas, table)').count(), 0); assert.doesNotMatch(p.asked.join(), /ioda/i); await done(p); n++; ok('sources, cables not found, and outages in words only');
    }
    {
      const p = await open('', { zone: 'America/New_York' }); assert.match(await text(p, '#imTitle'), /^EU/); await done(p); const q = await open('', { zone: 'Europe/Stockholm' }); assert.match(await text(q, '#imGuess'), /We guessed Sweden/); await done(q);
      const r = await open('?country=NO', {}, x => x.route('**/data/internet/broadband*', f => f.fulfill({ status: 404, body: '' }))); assert.match(await text(r, '#imSay'), /could not be loaded/); assert.match(await text(r, '.nl-m-lost'), /could not be loaded/); assert.doesNotMatch(await text(r, 'main'), /NaN|undefined|null/);
      await r.unroute('**/data/internet/broadband*'); await r.locator('.nl-m-lost [data-load-again]').click(); await r.waitForFunction(() => /Fibre reaches/.test(document.querySelector('#imSay').textContent)); await done(r); n++; ok('first visit, a lost file, and trying again');
    }
    assert.deepEqual(errors, []); console.log(`PASS ${n} checks of the page Internet and mobile`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
