// Large outages in Europe as a layer on the infrastructure map (map.html). A fixed sample is answered here, dated now or too old,
// so that the test does not depend on the day.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.OUTAGE_SHOTS;
const sample = require('./fixtures/outages-large-sample.json'), made = Date.parse(sample.generatedAt);
const moved = (ago) => { const by = Date.now() - ago - made, t = v => v && Date.parse(v) < Date.parse('2090-01-01') ? new Date(Date.parse(v) + by).toISOString() : v;
  return {...sample, generatedAt: t(sample.generatedAt), outages: sample.outages.map(o => ({...o, start: t(o.start), end: t(o.end)}))}; };
const placed = new Set(sample.outages.filter(o => o.plantRef && Date.parse(o.start) <= made && Date.parse(o.end) > made).map(o => o.plantRef)).size;
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = []; let asked = 0;
      p.on('pageerror', e => errors.push(String(e)));
      let answer = () => moved(1000);
      await p.route('**/data/outages-large-v1.json*', r => { asked++; const d = answer(); return d ? r.fulfill({json: d}) : r.fulfill({status: 404, body: ''}); });
      const ready = () => p.waitForFunction(() => window.__wm && document.querySelector('[data-reset]'), null, {timeout: 60000});
      const row = p.locator('.wm-row[data-on=large]'), key = p.locator('.large-onmap'), info = p.locator('#wmInfo');
      const seen = () => key.evaluate(k => { const r = k.getBoundingClientRect(); k.style.pointerEvents = 'auto'; const free = [4, r.height / 2, r.height - 4].every(y => k.contains(document.elementFromPoint(r.left + 14, r.top + y))); k.style.pointerEvents = '';
        return free && r.width > 50 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
      await p.goto(base + 'map.html?layers=price#map=3.4/51/13'); await ready();
      assert.equal(asked, 0, 'not read until asked for'); assert.ok(!await p.evaluate(() => !!window.__wm.getLayer('large')), 'off at the start');
      if (width < 760) await p.locator('.wm-panel-toggle').click();
      await p.locator('[data-view=large]').click();
      await p.waitForFunction(() => window.__wm.getLayer('large') && window.__wm.queryRenderedFeatures({layers: ['large']}).length > 0, null, {timeout: 60000});
      const told = await row.innerText();
      assert.match(told, new RegExp(`Large outages in Europe ${placed}[^0-9]`)); assert.match(told, /with a unit out, as of [\s\S]*closed or long-term[\s\S]*No source: [\s\S]*Great Britain/); assert.ok(!/no outages(?! reported)/i.test(told));
      // the lists: lines by border, and units without a place
      const fold = p.locator('.wm-more[data-group=more-large]'); await fold.locator('summary').click();
      const lists = await fold.innerText(); assert.match(lists, /Lines between countries[\s\S]*Germany\/Luxembourg – Poland[\s\S]*lines are not drawn[\s\S]*Units without a sure place[\s\S]*Italy: \d+/);
      if (shots) await p.screenshot({path: `${shots}/large-lists-${width}.png`});
      await fold.locator('summary').click();
      if (width < 760) await p.locator('.wm-panel-toggle').click();
      assert.match(await key.innerText(), /large plants with a unit out[\s\S]*closed or long-term[\s\S]*grey = not known/); assert.ok(await seen(), 'the key is in full view');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
      if (shots) await p.screenshot({path: `${shots}/large-map-${width}.png`});
      // a press: a plant, a country without a source, a country that was read
      const press = async (ll, layers, zoom, says) => {
        // on a phone the open details take half of the map, which learns its new size a moment later: aim only after that
        await p.waitForFunction(() => { const m = window.__wm; return m.getCanvas().clientHeight === m.getContainer().clientHeight; }, null, {timeout: 60000}); await p.evaluate(([c, z]) => window.__wm.jumpTo({center: c, zoom: z}), [ll, zoom]);
        // right after a jump the map can still answer with what stood there before: wait for this country, or a mark at this place
        await p.waitForFunction(([c, l, n]) => window.__wm.queryRenderedFeatures(window.__wm.project(c), {layers: l}).some(f => n ? f.properties.name === n : f.geometry.type === 'Point' && Math.hypot(f.geometry.coordinates[0] - c[0], f.geometry.coordinates[1] - c[1]) < 0.02), [ll, layers, says], {timeout: 60000});
        await p.mouse.click(...await p.evaluate(c => { const m = window.__wm, b = m.getCanvas().getBoundingClientRect(), q = m.project(c); return [q.x + b.x, q.y + b.y]; }, ll));
        await p.locator('#wmInfo h2', {hasText: says}).waitFor({timeout: 20000}); return info.innerText(); };
      const one = sample.outages.find(o => o.plantRef && o.kind === 'fault' && Date.parse(o.start) <= made && Date.parse(o.end) > made);
      const plant = await press([one.lon, one.lat], ['large'], 8, ''); assert.match(plant, /MW out, since [\s\S]*several messages can be about the same unit[\s\S]*Source: Large outages: ENTSO-E Transparency Platform/); assert.ok(plant.includes(one.name.replace(/ +/g, ' ')));
      if (shots) await p.screenshot({path: `${shots}/large-plant-${width}.png`});
      assert.match(await press([-1.5, 52.6], ['large-gap'], 6, 'Great Britain'), /no source: we don’t know/);
      assert.match(await press([12.9, 43.1], ['large-cover'], 6, 'Italy'), /Units without a sure place[\s\S]*MW out/);
      // a country with many lines: messages have the whole width, and no word is broken
      assert.match(await press([19.4, 52.1], ['large-cover'], 6, 'Poland'), /Lines, Germany\/Luxembourg – Poland[\s\S]*more about lines/);
      assert.ok(await info.evaluate(box => { const full = box.querySelector('dl').clientWidth; return [...box.querySelectorAll('.wm-wide')].length > 3 && [...box.querySelectorAll('.wm-wide')].every(e => e.getBoundingClientRect().width > full - 2 && e.scrollWidth <= e.clientWidth + 1); }), 'messages use the full width');
      if (shots) await p.screenshot({path: `${shots}/large-poland-${width}.png`});
      // both outage layers at once: two keys, neither on top of the other
      // and with the outage history's key as a third one; also with a wide font, and in a low window
      const three = ['.cut-onmap', '.large-onmap', '.hist-onmap'], boxes = () => p.evaluate(all => all.map(s => { const r = document.querySelector(s).getBoundingClientRect(); return {s, l: r.left, r: r.right, t: r.top, b: r.bottom}; }), three);
      await p.goto(base + 'map.html?layers=outages,large,cuthistory#map=3.6/60/8'); await ready(); for (const s of three) await p.locator(s).waitFor({timeout: 60000});
      // the page moves the keys with the next frame it draws, and a slow machine takes longer than any fixed pause for that: wait until they stand right, then they must stay so
      const wrong = async height => { const B = await boxes(); return [...B.filter(a => !(a.l >= 0 && a.r <= width && a.t >= 0 && a.b <= height)).map(a => `not on the screen: ${JSON.stringify(a)}`),
        ...B.flatMap((a, i) => B.slice(i + 1).filter(b => !(a.b <= b.t || b.b <= a.t || a.r <= b.l || b.r <= a.l)).map(b => `not apart: ${JSON.stringify([a, b])}`))]; };
      const settled = async (height, what) => { const t = Date.now(); while ((await wrong(height)).length && Date.now() - t < 10000) await p.waitForTimeout(50); assert.deepEqual(await wrong(height), [], `${what}, height ${height}, after ${Date.now() - t} ms`);
        await p.waitForTimeout(300); assert.deepEqual(await wrong(height), [], `${what}, height ${height}: wrong again`); };
      for (const [font, height] of [['', 900], ['Verdana, "DejaVu Sans"', 900], ['Verdana, "DejaVu Sans"', width > 760 ? 600 : 844]]) {
        await p.setViewportSize({width, height}); await p.evaluate(([all, f]) => all.forEach(s => { document.querySelector(s).style.fontFamily = f; }), [three, font]); await p.waitForTimeout(400);
        await settled(height, font || 'own font');
        if (shots) await p.screenshot({path: `${shots}/large-three-keys-${width}-${height}${font ? '-wide' : ''}.png`});
      }
      // the credits opened by the visitor push the outage history's key up, without changing its size: the key of this layer has to move with it
      if (width > 760) { const credits = open => p.evaluate(open => document.querySelector('.maplibregl-ctrl-attrib').classList.toggle('maplibregl-compact-show', open), open);
        for (const height of [680, 720, 760]) { await credits(false); await p.setViewportSize({width, height: 900}); await p.waitForTimeout(300); await p.setViewportSize({width, height}); await settled(height, 'credits folded'); await credits(true); await settled(height, 'credits open'); } }
      await p.setViewportSize({width, height: 900});
      // plants switched off in the file: no plant marks, no plant words, and still a layer that answers
      answer = () => { const d = moved(1000); return {...d, unplaced: [], outages: d.outages.filter(o => o.what === 'line'), coverage: {...d.coverage, plants: d.coverage.plants.map(z => ({zone: z.zone, status: 'no source', readAt: null}))}}; };
      await p.goto(base + 'map.html?layers=large&lines=1#map=4/51/13'); await ready(); await key.waitFor({timeout: 30000});
      assert.match(await key.innerText(), /Lines out on \d+ borders[\s\S]*grey = not known/); assert.ok(await seen());
      const lined = await press([12.9, 43.1], ['large-cover'], 6, 'Italy'); assert.match(lined, /Lines to other areas[\s\S]*Lines, /);
      assert.match(await press([-1.5, 52.6], ['large-gap'], 6, 'Great Britain'), /no source: we don’t know/);
      const all = await row.evaluate(e => e.textContent) + await p.locator('.wm-more[data-group=more-large]').evaluate(e => e.textContent) + await key.innerText() + lined; assert.ok(!/plant|\bunits?\b|MW/i.test(all), 'nothing about plants');
      // no plant marks: read when the whole source is there for this view, because a source that is still loading has none either
      await p.evaluate(() => new Promise(done => { const m = window.__wm; m.once('render', done); m.jumpTo({center: [13, 51], zoom: 3.4}); m.triggerRepaint(); }));
      const marks = await (await p.waitForFunction(() => { const m = window.__wm; if (!m.isSourceLoaded('large')) return null; const l = m.querySourceFeatures('large').map(f => f.properties.is); return l.length && {all: l.length, plants: l.filter(x => x === 'plant').length}; }, null, {timeout: 60000})).jsonValue();
      assert.equal(marks.plants, 0, JSON.stringify(marks));
      if (shots) { await p.locator('#wmInfo .wm-x').click(); await p.waitForFunction(() => window.__wm.areTilesLoaded()); await p.screenshot({path: `${shots}/large-lines-only-${width}.png`}); }
      // no plant area could be read, lines could
      answer = () => { const d = moved(1000); return {...d, unplaced: [], outages: d.outages.filter(o => o.what === 'line'), coverage: {...d.coverage, plants: d.coverage.plants.map(z => ({zone: z.zone, status: 'not read', readAt: null}))}}; };
      await p.goto(base + 'map.html?layers=large&blind=1#map=4/51/13'); await ready(); await key.waitFor({timeout: 30000});
      const blind = await key.innerText() + await row.evaluate(e => e.textContent); assert.match(blind, /Large plants: we don’t know right now[\s\S]*Large plants: we don’t know right now/); assert.ok(!/no outages|closed or long-term/i.test(blind)); assert.ok(await seen());
      for (const [why, a] of [['too old', () => moved(7 * 3600e3)], ['no answer', () => null]]) {
        answer = a; await p.goto(base + 'map.html?layers=large&x=' + why.length); await ready(); await key.waitFor({timeout: 30000});
        assert.match(await row.evaluate(e => e.textContent), /don’t know right now/, why); assert.equal(await row.locator('.wm-n').count(), 0, 'no "0" for not known'); assert.match(await key.innerText(), /don’t know right now[\s\S]*grey = not known/, why); assert.ok(await seen());
        await p.waitForFunction(() => window.__wm.getSource('large')); assert.equal(await p.evaluate(() => window.__wm.queryRenderedFeatures({layers: ['large', 'large-cover']}).length), 0, why);
      }
      assert.deepEqual(errors, []); await p.close();
    }
    console.log('Large outages: marks, details, lists and key on the infrastructure map; grey without a source; old or missing data says so');
  } finally { await browser.close(); }
})().catch(e => { console.error(String(e.stack || e).slice(0, 2500)); process.exit(1); });
