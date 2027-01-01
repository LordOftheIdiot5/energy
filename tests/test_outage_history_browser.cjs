// "How often the power goes out" on the infrastructure map, and power flows whose direction is not confirmed.
// Run against the public build with ENERGY_TEST_URL. Needs no tiles.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const open = async (browser, width, query, route) => {
  const c = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e)));
  if (route) await route(p);
  await p.goto(base + 'map.html' + query, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__wm && document.querySelector('[data-reset]'), null, { timeout: 60000 }); return p;
};
const drawn = (p, layer) => p.waitForFunction(l => window.__wm.getLayer(l) && window.__wm.queryRenderedFeatures({ layers: [l] }).length > 0, layer, { timeout: 60000 });
const look = (p, center, zoom) => p.evaluate(([center, zoom]) => { window.__wm.jumpTo({ center, zoom }); }, [center, zoom]);
const choose = async (p, k, v) => { await p.evaluate(() => { document.querySelector('.wm-more[data-group="more-cuthistory"]').open = true; }); await p.locator(`[data-hist=${k}]`).selectOption(v); };
// the page folds the credits when the map has loaded; without tiles that never happens, so do it here for the pictures
const fold = p => p.evaluate(() => document.querySelectorAll('.maplibregl-ctrl-attrib').forEach(a => a.classList.remove('maplibregl-compact-show')));
// what of the colour key is hidden by the source line or below the window, with the measured places
const hidden = p => p.evaluate(() => { const l = document.querySelector('.maplibregl-ctrl-attrib').getBoundingClientRect(), n = Math.round; return ['.hist-title', '.hist-none', '.hist-steps', '.maplibregl-ctrl-scale'].flatMap(s => {
  const e = document.querySelector(s); if (!e) return [`${s} is missing`]; const r = e.getBoundingClientRect();
  return r.bottom > innerHeight || (r.left < l.right && r.right > l.left && r.top < l.bottom && r.bottom > l.top) ? [`${s} ${n(r.top)} to ${n(r.bottom)}, source line ${n(l.top)} to ${n(l.bottom)}, window ${innerHeight}`] : []; }); });
// the page moves the key with the next frame it draws, and a slow machine can take longer than any fixed pause for that: wait for it, then it must stay clear
const keyClear = async (p, what) => {
  const t = Date.now(); let bad; while ((bad = await hidden(p)).length && Date.now() - t < 10000) await p.waitForTimeout(50);
  const took = Date.now() - t; assert.deepEqual(bad, [], `${what}: still hidden after ${took} ms`); if (took > 300) console.log(`${what}: clear after ${took} ms`);
  await p.waitForTimeout(300); assert.deepEqual(await hidden(p), [], `${what}: hidden again`);
};
const pressOn = async (p, ll, want, layer = 'cuthistory') => { await look(p, ll, 6); await p.waitForFunction(([ll, want, layer]) => { const m = window.__wm, f = m.queryRenderedFeatures(m.project(ll), { layers: [layer] })[0]; return f && want === f.properties.name; }, [ll, want, layer], { timeout: 60000 });
  // on a phone the map shrinks when the box opens: press only when the map has taken its new size, and where the point is on it
  let q = null; for (let i = 0, last = ''; i < 200; i++) { q = await p.evaluate(ll => { const m = window.__wm, r = m.getCanvas().getBoundingClientRect(), c = m.project(ll), x = r.x + c.x, y = r.y + c.y, f = m.getContainer(); return Math.abs(r.width - f.clientWidth) < 1 && Math.abs(r.height - f.clientHeight) < 1 && document.elementFromPoint(x, y) === m.getCanvas() ? [x, y] : null; }, ll);
    if (q && String(q) === last) break; last = String(q); q = null; await p.waitForTimeout(100); }
  assert.ok(q, 'a point to press for ' + want); await p.mouse.click(...q); await p.waitForFunction(want => (document.querySelector('#wmInfo') || {}).innerText?.includes(want), want, { timeout: 30000 }).catch(() => {}); const t = await p.evaluate(() => (document.querySelector('#wmInfo') || {}).innerText || 'no box'); assert.ok(t.includes(want), `pressed ${q} for ${want}, the box says: ${t.slice(0, 160)}`); return t; };
const sheet = (p, phone) => phone ? p.locator('.wm-panel-toggle').click() : null;
// the large outages: a fixed sample, dated now, with one plant put on a Swedish municipality
const sample = require('./fixtures/outages-large-sample.json'), MARK = [16.3, 63.5];
const largeNow = () => { const made = Date.parse(sample.generatedAt), by = Date.now() - 1000 - made, t = v => v && Date.parse(v) < Date.parse('2090-01-01') ? new Date(Date.parse(v) + by).toISOString() : v;
  const mark = sample.outages.find(o => o.plantRef && o.kind === 'fault' && Date.parse(o.start) <= made && Date.parse(o.end) > made).plantRef;
  return { ...sample, generatedAt: t(sample.generatedAt), outages: sample.outages.map(o => ({ ...o, start: t(o.start), end: t(o.end), ...(o.plantRef === mark ? { lon: MARK[0], lat: MARK[1] } : {}) })) }; };
const KEYS = ['.hist-onmap', '.cut-onmap', '.large-onmap'];
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const width of [1200, 390]) {
      const phone = width < 760, p = await open(browser, width, '?layers=cuthistory'), key = p.locator('.hist-onmap');
      await p.waitForFunction(() => window.__wm.getLayer('cuthistory'), null, { timeout: 60000 });
      // Sweden: its own key only
      await look(p, [16.5, 62.4], 3.9); await drawn(p, 'cuthistory'); await p.waitForFunction(() => /Sweden/.test((document.querySelector('.hist-onmap') || {}).innerText || ''), null, { timeout: 30000 });
      let told = await key.innerText(); assert.match(told, /Minutes without power per customer, typical year[\s\S]*Sweden: unplanned cuts over 3 min[\s\S]*under 30[\s\S]*240 or more[\s\S]*no figure/); assert.doesNotMatch(told, /US:/);
      const box = await key.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 844, JSON.stringify(box));
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      // all of the key is on top of the map, also its last line: with the source line open on one row, on several, and folded
      if (!phone) for (const [size, center, zoom] of [[[1200, 850], [16.5, 62.4], 4.2], [[1200, 850], [-97, 39], 3.3], [[900, 850], [16.5, 62.4], 4.2], [[1900, 850], [16.5, 62.4], 4.2]]) {
        await p.setViewportSize({ width: size[0], height: size[1] }); await look(p, center, zoom);
        for (const open of [true, false]) {
          await p.evaluate(open => document.querySelectorAll('.maplibregl-ctrl-attrib').forEach(a => a.classList.toggle('maplibregl-compact-show', open)), open);
          await keyClear(p, `${size}, source line ${open ? 'open' : 'folded'}`);
          if (shots && size[0] === 1200 && open) await p.screenshot({ path: `${shots}/key-open-${zoom}.png` });
          // the open line gets more rows without the map moving: a wide, large font
          if (size[0] === 1200 && open) { const wide = await p.addStyleTag({ content: '.maplibregl-ctrl-attrib, .maplibregl-ctrl-attrib * { font: 20px Verdana, "DejaVu Sans", sans-serif !important; }' });
            await keyClear(p, `${size}, source line in a large font`); await wide.evaluate(e => e.remove()); await keyClear(p, `${size}, source line in its own font again`); }
        }
      }
      if (!phone) { await p.setViewportSize({ width, height: 844 }); await fold(p); }
      // Norway: its own key, said to be 2025 only, and the source line says that the terms are not clear
      await look(p, [10, 62], phone ? 3.6 : 4.4); await p.waitForFunction(() => /Norway, grid companies: cuts over 3 min, all causes, 2025 only/.test(document.querySelector('.hist-onmap').innerText), null, { timeout: 30000 });
      assert.match(await key.innerText(), /do not compare them/); assert.match(await p.locator('.maplibregl-ctrl-attrib-inner').textContent(), /NVE\/RME \(reuse terms not clearly stated\)[\s\S]*Kartverket/);
      const press = (ll, want) => pressOn(p, ll, want);
      told = await press([11.4, 62.6], 'Røros E-verk Nett AS'); assert.match(told, /2025 only[\s\S]*1,227 minutes per customer[\s\S]*do not compare with Sweden[\s\S]*NVE\/RME[\s\S]*not clearly stated[\s\S]*Kartverket/);
      // a phone with the details open: the map is low, so one key, whole and above the box
      if (phone) { await fold(p); await p.waitForFunction(() => { const k = document.querySelector('.hist-onmap'), r = k.getBoundingClientRect(); return /Norway,/.test(k.innerText) && !/Sweden:/.test(k.innerText) && r.top > 0 && r.bottom <= document.querySelector('#wmInfo').getBoundingClientRect().top; }, null, { timeout: 30000 }); }
      if (shots) { await look(p, [11.4, 63.4], phone ? 4.6 : 5); await p.waitForTimeout(1200); await p.screenshot({ path: `${shots}/norway-details-${width}.png` }); }
      told = await press([8.66, 60.52], 'Føie, Hallingdal Kraftnett and Hemsil Nett'); assert.match(told, /No figure[\s\S]*merged[\s\S]*does not mean few power cuts/); await p.locator('#wmInfo .wm-x').click();
      if (shots) { await p.evaluate(phone => { const c = NordlOutageHistory.SHOWN.find(c => c.country === 'NO'); window.__wm.jumpTo({ center: phone ? c.at : c.wide, zoom: phone ? c.z - .8 : c.z }); }, phone); await p.waitForTimeout(1200); await p.screenshot({ path: `${shots}/norway-${width}.png` }); }
      await look(p, [16.5, 62.4], 3.9); await p.waitForTimeout(500);
      if (shots) { await p.waitForTimeout(1500); await p.screenshot({ path: `${shots}/history-sweden-${width}.png` }); }
      // a tap on an area
      const at = await p.evaluate(() => { const m = window.__wm, r = m.getCanvas().getBoundingClientRect(); for (const ll of [[16.3, 63.5], [15.5, 62.5], [17.5, 64.8], [14.8, 61.2]]) { const q = m.project(ll), x = r.x + q.x, y = r.y + q.y; if (document.elementFromPoint(x, y) === m.getCanvas() && m.queryRenderedFeatures(q, { layers: ['cuthistory'] }).length) return [x, y]; } return null; });
      assert.ok(at, 'an area to tap'); await p.mouse.click(...at); await p.locator('#wmInfo').waitFor(); told = await p.locator('#wmInfo').innerText();
      assert.match(told, /How often the power goes out[\s\S]*typical: the middle one of 2016–2025[\s\S]*minutes per customer \([\d,]+ to [\d,]+ in single years\)[\s\S]*Counted[\s\S]*says nothing about a single address[\s\S]*Energimarknadsinspektionen/i);
      if (shots) await p.screenshot({ path: `${shots}/history-details-${width}.png` });
      await p.locator('#wmInfo .wm-x').click();
      // the United States: another key, and its own choice about storms
      await look(p, phone ? [-97, 34] : [-97, 39], phone ? 2.4 : 3); await p.waitForTimeout(500); await p.waitForFunction(() => /US:/.test(document.querySelector('.hist-onmap').innerText), null, { timeout: 30000 }); assert.doesNotMatch(await key.innerText(), /Sweden:|Norway,/);
      if (shots) { await p.waitForTimeout(1500); await p.screenshot({ path: `${shots}/history-us-${width}.png` }); }
      await p.waitForFunction(() => { const f = window.__wm.queryRenderedFeatures(window.__wm.project([-80.7, 38.7]), { layers: ['cuthistory'] })[0]; return f && f.properties.id === 'US-WV' && f.properties.color === '#fbd595'; }, null, { timeout: 30000 });
      await sheet(p, phone); await choose(p, 'storms', 'normal'); await p.waitForFunction(() => /major storms left out/.test(document.querySelector('.hist-onmap').innerText), null, { timeout: 30000 });
      await choose(p, 'year', '2016'); await p.waitForFunction(() => { const f = window.__wm.queryRenderedFeatures(window.__wm.project([-80.7, 38.7]), { layers: ['cuthistory'] })[0]; return f && f.properties.color === '#5b6673'; }, null, { timeout: 30000 });      // no figure for that year: grey
      await choose(p, 'year', 'typical'); await choose(p, 'of', 'times'); await p.waitForFunction(() => /Number of power cuts/.test(document.querySelector('.hist-onmap').innerText), null, { timeout: 30000 });
      const row = p.locator('.wm-row[data-on=cuthistory]'); assert.match(await row.innerText(), /no figures here for other places, which does not mean few power cuts[\s\S]*Do not compare the countries: Norway counts planned cuts too, Sweden only unannounced ones/);
      if (shots) await p.waitForTimeout(1500); if (shots) await p.screenshot({ path: `${shots}/history-panel-${width}.png` });
      // elsewhere the map says that it has nothing
      await look(p, [10, 48], 5); await p.waitForFunction(() => /Only Sweden, Norway \(2025\) and the United States: no figures here/.test(document.querySelector('.hist-onmap').innerText), null, { timeout: 30000 });
      await p.locator('[data-histgo=SE]').click(); await p.waitForFunction(() => /Sweden:/.test(document.querySelector('.hist-onmap').innerText), null, { timeout: 60000 });
      // away again: layer and key, and never on the Simulated map
      await p.locator('[data-mode="sim"]').click(); assert.equal(await key.count(), 0); assert.equal(await p.evaluate(() => window.__wm.getLayoutProperty('cuthistory', 'visibility')), 'none'); await p.locator('[data-mode="real"]').first().click(); await key.waitFor();
      if (phone && !await p.locator('[data-remove=cuthistory]').isVisible()) await sheet(p, phone);
      await p.locator('[data-remove=cuthistory]').click(); assert.equal(await key.count(), 0); assert.deepEqual(p.errors, []); await p.context().close();
    }
    // all three countries in view and every outage layer on: each key whole, none on top of another or on the buttons
    for (const width of [1200, 390]) {
      const p = await open(browser, width, '?layers=cuthistory,outages,large', p => p.route('**/data/outages-large-v1.json*', r => r.fulfill({ json: largeNow() }))); await p.waitForFunction(() => ['cuthistory', 'outages', 'large'].every(l => window.__wm.getLayer(l)) && document.querySelector('.cut-onmap') && document.querySelector('.large-onmap'), null, { timeout: 60000 });
      await look(p, [-32, 60], width < 760 ? 1.1 : 2); await p.waitForFunction(() => /Sweden:[\s\S]*Norway,[\s\S]*US:/.test((document.querySelector('.hist-onmap') || {}).innerText || ''), null, { timeout: 30000 });
      const wrong = () => p.evaluate(() => { const at = s => [...document.querySelectorAll(s)].filter(e => getComputedStyle(e).visibility !== 'hidden').map(e => [s, e.getBoundingClientRect()]).filter(([, r]) => r.width), L = [...at('.hist-onmap'), ...at('.cut-onmap'), ...at('.large-onmap'), ...at('.maplibregl-ctrl-group'), ...at('.maplibregl-ctrl-attrib'), ...at('.wm-panel-toggle')], out = [];
        L.forEach(([a, r], i) => { if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) out.push(`${a} leaves the window: ${Math.round(r.top)} to ${Math.round(r.bottom)}`);
          L.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom && !(b.includes('attrib') && a.includes('group'))) out.push(`${a} ${Math.round(r.top)} to ${Math.round(r.bottom)} on ${b} ${Math.round(q.top)} to ${Math.round(q.bottom)}`); }); }); return out; });
      const t = Date.now(); let bad; while ((bad = await wrong()).length && Date.now() - t < 10000) await p.waitForTimeout(100);
      if (shots) { await p.waitForTimeout(1000); await p.screenshot({ path: `${shots}/three-${width}.png` }); }
      assert.deepEqual(bad, [], 'all keys at ' + width);
      // a phone with a wide font: the keys are taller, and the source line folds; opened by the visitor, no key lies on it, and closed again every key is back
      if (width < 760) { const wide = await p.addStyleTag({ content: '.hist-onmap, .hist-onmap *, .cut-onmap, .cut-onmap *, .large-onmap, .large-onmap *, .maplibregl-ctrl-attrib-inner { font-family: Verdana, "DejaVu Sans", sans-serif !important; } .hist-onmap { padding-bottom: 40px !important; }' });
        const shown = () => p.evaluate(k => k.filter(s => getComputedStyle(document.querySelector(s)).visibility !== 'hidden').length, KEYS), open = () => p.evaluate(() => document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show')), until = async (ok, what) => { const t = Date.now(); while (!await ok() && Date.now() - t < 10000) await p.waitForTimeout(100); assert.ok(await ok(), what + ': ' + JSON.stringify(await wrong())); };
        await until(async () => !await open() && !(await wrong()).length && await shown() === 3, 'wide font, source line folded'); if (shots) await p.screenshot({ path: `${shots}/wide-390.png` });
        await p.locator('.maplibregl-ctrl-attrib-button').click(); await until(async () => await open() && !(await wrong()).length && await shown() === 2, 'wide font, source line opened'); if (shots) await p.screenshot({ path: `${shots}/wide-open-390.png` });
        await p.locator('.maplibregl-ctrl-attrib-button').click(); await until(async () => !await open() && await shown() === 3, 'wide font, source line closed'); await wide.evaluate(e => e.remove()); }
      // the small area opens, not the whole country around it; the country is folded below, with its own source
      const phone = width < 760, info = p.locator('#wmInfo'), also = info.locator('.wm-also[data-also=large]'), keys = () => p.evaluate(k => k.filter(s => document.querySelector(s)), KEYS), apart = async what => { const t = Date.now(); let bad; while ((bad = await wrong()).length && Date.now() - t < 10000) await p.waitForTimeout(100); assert.deepEqual(bad, [], what); };
      const area = await p.evaluate(async () => { const o = await (await fetch('data/world-map/outage-areas-se-v1.json')).json(); return o.features.map(f => f.properties.name); });
      const nameAt = async ll => { await look(p, ll, 6); return p.waitForFunction(ll => { const m = window.__wm, f = m.queryRenderedFeatures(m.project(ll), { layers: ['cuthistory'] })[0]; return f && f.properties.name; }, ll, { timeout: 60000 }).then(h => h.jsonValue()); };
      const place = await nameAt([15.5, 62.5]); assert.ok(area.includes(place), place);
      let told = await pressOn(p, [15.5, 62.5], place); assert.match(told, /How often the power goes out[\s\S]*Energimarknadsinspektionen/i); assert.equal(await info.locator('h2').innerText(), place);
      assert.equal(await also.locator('summary').innerText(), 'Large outages in Europe: Sweden'); assert.ok(!await also.evaluate(e => e.open), 'folded');
      // a phone with the details open: one key, that of what is open, and the source line folded; a wide screen keeps all three
      const folded = () => p.evaluate(() => !document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show'));
      assert.deepEqual(await keys(), phone ? ['.hist-onmap'] : KEYS); if (phone) assert.ok(await folded(), 'the source line is folded'); await apart('details open at ' + width);
      if (shots) { await look(p, [15.5, 62.5], phone ? 4.4 : 5); await p.waitForTimeout(1000); await p.screenshot({ path: `${shots}/together-${width}.png` }); }
      if (phone) { const free = await p.evaluate(() => { const c = window.__wm.getCanvas(), r = window.__wm.getContainer().getBoundingClientRect(); let n = 0, all = 0; document.querySelectorAll('.hist-onmap').forEach(e => { e.style.pointerEvents = 'auto'; });
          for (let x = r.left + 5; x < r.right; x += 10) for (let y = r.top + 5; y < r.bottom; y += 10) { all++; if (document.elementFromPoint(x, y) === c) n++; } document.querySelectorAll('.hist-onmap').forEach(e => { e.style.pointerEvents = ''; }); return n / all; }); assert.ok(free > .4, `only ${Math.round(free * 100)} % of the low map is free`); console.log(`390, details open: ${Math.round(free * 100)} % of the map is free`);
        // the credits stay in reach
        await p.locator('.maplibregl-ctrl-attrib-button').click(); assert.ok(!await folded()); assert.match(await p.locator('.maplibregl-ctrl-attrib-inner').innerText(), /ENTSO-E/); await apart('source line opened again');
        if (shots) await p.screenshot({ path: `${shots}/together-credits-${width}.png` }); await p.locator('.maplibregl-ctrl-attrib-button').click(); }
      await also.locator('summary').click(); assert.match(await also.innerText(), /Power plants[\s\S]*Source: Large outages: ENTSO-E Transparency Platform/);
      if (shots) { await also.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${shots}/together-country-${width}.png` }); }
      await pressOn(p, [11.4, 62.6], 'Røros E-verk Nett AS'); assert.equal(await also.locator('summary').innerText(), 'Large outages in Europe: Norway');
      // the grid company's power cuts now come after the history, folded
      assert.match(await info.locator('.wm-also[data-also=outages] summary').innerText(), /^Power outages now: /);
      // Finland: its power cuts now open first, and the large outages lie folded below
      told = await pressOn(p, [26, 63], 'Finland’s grid companies', 'outages-gap').catch(() => pressOn(p, [26, 63], 'Finland’s grid companies', 'outages-cover')); assert.match(told, /Power outages now/); assert.equal(await also.locator('summary').innerText(), 'Large outages in Europe: Finland');
      // a country without the smaller areas opens itself, and a phone then shows its key
      told = await pressOn(p, [19.5, 52], 'Poland', 'large-cover').catch(() => pressOn(p, [19.5, 52], 'Poland', 'large-gap')); assert.match(told, /Large outages in Europe/i); assert.equal(await also.count(), 0); assert.deepEqual(await keys(), phone ? ['.large-onmap'] : KEYS);
      // a mark still wins over the area under it
      const mark = await look(p, MARK, 7).then(() => p.waitForFunction(ll => { const m = window.__wm, f = m.queryRenderedFeatures(m.project(ll), { layers: ['large'] })[0]; return f && f.properties.name; }, MARK, { timeout: 60000 })).then(h => h.jsonValue());
      told = await pressOn(p, MARK, mark, 'large'); assert.match(told, /MW out, since/); assert.equal(await also.count(), 0);
      // closed again: every key is back
      await info.locator('.wm-x').click(); assert.deepEqual(await keys(), KEYS); assert.deepEqual(p.errors, []); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.context().close();
    }
    // the city card of the Weather page: a time people read
    {
      const p = await browser.newPage({ viewport: { width: 1200, height: 844 } }); await p.goto(base + 'index.html?old=1#weather', { waitUntil: 'domcontentloaded' });
      const said = () => p.evaluate(() => { const e = [...document.querySelectorAll('#energyMap p, [class*=map] p, [id*=map] p')].find(e => /^Wind [0-9.]+ m/.test(e.textContent)); return e ? e.textContent : ''; });
      await p.waitForFunction(() => [...document.querySelectorAll('p')].some(e => /^Wind [\d.]+ m/.test(e.textContent)), null, { timeout: 60000 }); assert.match(await said(), /^Wind [\d.]+ m\/s · \d+ [A-Z][a-z]+,? \d\d:\d\d UTC$/); await p.close();
    }
    // a file that does not come is said, and nothing is drawn
    {
      const p = await open(browser, 1200, '?layers=cuthistory', p => p.route('**/outage-history-v1.json*', r => r.abort())); await p.waitForFunction(() => /Could not be loaded: How often the power goes out/.test(document.querySelector('#wmLost').innerText), null, { timeout: 30000 });
      assert.equal(await p.locator('.hist-onmap').count(), 0); await p.context().close();
    }
    // power flows: the sources do not agree on DK2-SE4, so a grey broken line, no arrow, and the words
    for (const width of [1200, 390]) {
      const p = await open(browser, width, '?layers=flows', p => p.route('**/data/energy.json*', async r => { const res = await r.fetch(), d = await res.json(); d.grid.checkedAt = new Date().toISOString(); d.grid.flows = d.grid.flows.filter(f => ![f.from, f.to].includes('SE4'));
        d.grid.flowsUnconfirmed = [{ areas: ['DK2', 'SE4'], mw: 749, comparedWith: 'Energinet' }]; await r.fulfill({ response: res, json: d }); }));
      await look(p, [12.8, 55.64], width < 760 ? 7.4 : 7.8); await drawn(p, 'flows-unsure');
      const [f, arrows, white] = await p.evaluate(() => { const m = window.__wm, q = l => m.queryRenderedFeatures({ layers: [l] }).filter(f => f.properties.from === 'DK2' || f.properties.to === 'DK2').filter(f => f.properties.from === 'SE4' || f.properties.to === 'SE4'); return [q('flows-unsure')[0].properties, q('flows-arrow').length, q('flows').length]; });
      assert.equal(f.label, 'direction not confirmed'); assert.equal(f.name, 'DK2 – SE4'); assert.equal(arrows, 0); assert.equal(white, 0);
      const at = await p.evaluate(() => { const m = window.__wm, r = m.getCanvas().getBoundingClientRect(), c = m.queryRenderedFeatures({ layers: ['flows-unsure'] })[0].geometry.coordinates.flat(3), l = []; for (let i = 0; i < c.length; i += 2) l.push(m.project([c[i], c[i + 1]]));
        const q = l.find(q => document.elementFromPoint(r.x + q.x, r.y + q.y) === m.getCanvas()); return q && [r.x + q.x, r.y + q.y]; });
      assert.ok(at); await p.mouse.click(...at); await p.locator('#wmInfo').waitFor(); assert.match(await p.locator('#wmInfo').innerText(), /DK2 – SE4[\s\S]*about 749 MW, direction not confirmed[\s\S]*Statnett and Energinet do not show the same direction/);
      if (shots) { await p.waitForTimeout(1000); await p.screenshot({ path: `${shots}/flow-unsure-${width}.png` }); } assert.deepEqual(p.errors, []); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.context().close();
    }
    console.log('Outage history: own key per country, details, choices, words where there are no figures; a flow without a confirmed direction has no arrow; no page errors');
  } finally {
    // requests the test still answers are dropped only now: one that fails during the test still fails it, and a failed check is shown with its own reason
    await Promise.all(browser.contexts().flatMap(c => c.pages()).map(p => p.unrouteAll({ behavior: 'ignoreErrors' })));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
