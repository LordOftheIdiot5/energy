// Power cuts on the overview map (index.html) and as a layer on the infrastructure map (map.html).
// The live file is answered here with the committed sample, dated now or dated yesterday, so the test does not depend on the day.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.OUTAGE_SHOTS;
const sample = require('../data/outages-live-v1.json');
const drawn = sample.outages.filter(o => o.lon != null).length;   // a power cut without a position is counted, not drawn
const stamp = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';
const dated = ago => ({...sample, generatedAt: stamp(Date.now() - ago), goodUntil: stamp(Date.now() - ago + 3600e3),
  norway: {id: 'tensio', name: 'Tensio', area: 'Most of Trøndelag', url: 'https://www.tensio.no/no/kunde/strombruddskart', licence: 'We found no licence text', credit: 'Source: Tensio', status: 'ok', readAt: stamp(Date.now() - ago), now: [],
    planned: [{kind: 'planned', municipality: 'Rennebu', customers: null, few: false, start: stamp(Date.now() + 864e5), expectedEnd: stamp(Date.now() + 9e7), cause: 'repair'}]},
  norwayMore: [['elvia', 'Elvia', [{kind: 'fault', municipality: 'Ringsaker', customers: 168, few: false, start: stamp(Date.now() - ago - 36e5), expectedEnd: stamp(Date.now() + 36e5), cause: null}]], ['arva', 'Arva', []], ['linja', 'Linja', []]]
    .map(([id, name, now]) => ({id, name, area: name, url: 'https://example.org/', licence: 'We found no licence text', credit: 'Source: ' + name, status: 'ok', readAt: stamp(Date.now() - ago), now, planned: []})),
  finland: {id: 'finland', name: 'Sähkökatkokartta', area: 'Finland', url: 'https://sahkokatkokartta.fi/', licence: 'We found no licence text', credit: 'Source: Energiateollisuus, Sähkökatkokartta', status: 'ok', readAt: stamp(Date.now() - ago), asOf: stamp(Date.now() - ago),
    areas: [{municipality: 'Lohja', customers: null, few: true, kind: 'fault'}], notAnswering: ['Tenergia Oy']}});
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [];
      p.on('pageerror', e => errors.push(String(e)));
      let answer = () => dated(5 * 60e3);
      await p.route('**/live-outages/outages-live-v1.json', r => { const d = answer(); return d ? r.fulfill({json: d, headers: {'access-control-allow-origin': '*'}}) : r.abort(); });
      await p.route('https://tiles.nordl.dev/**', async r => { const res = await r.fetch().catch(() => null); if (!res) return r.abort();
        await r.fulfill({response: res, headers: {...res.headers(), 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Length,Content-Range,ETag,Accept-Ranges'}}); });

      // ---- overview: on from the start, on Great Britain, with words for what is not known
      const dots = p.locator('#ov2 .ov2-cutdots .ov2-cut'), line = p.locator('#ov2 .ov2-cuts'), chip = p.locator('#ov2 [data-cuts]');
      const open = async () => { await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'}); await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000}); await p.evaluate(() => document.querySelector('#ov2 .ov2-mapcard').scrollIntoView()); await line.locator('a[href^="map.html"]').waitFor({timeout: 30000}); };
      await open();
      assert.equal(await dots.count(), drawn);
      assert.equal(await chip.getAttribute('aria-pressed'), 'true');
      assert.match(await line.innerText(), /power cuts in the UK areas we can read[\s\S]*No live source here: [\s\S]*Northern Ireland/); assert.match(await line.innerText(), /^\d+ power cuts[^\n]*as of \d\d:\d\d UTC/, 'the main number and its time come first');
      await line.locator('.ov2-cutsrc summary').click(); assert.match(await line.innerText(), /Northern Powergrid Open Data/); await line.locator('.ov2-cutsrc summary').click();
      assert.equal(await p.locator('#ov2 .ov2-cutdots .ov2-cutarea[data-state=live]').count(), 16); assert.equal(await p.locator('#ov2 .ov2-cutdots .ov2-cutarea[data-state=none]').count(), 5);
      assert.match(await line.innerText(), /Norway: 1 power cut, 168 customers in the areas of Tensio, Elvia, Arva and Linja, read [\s\S]*Ringsaker: fault[\s\S]*1 planned power cut[\s\S]*The rest of Norway: no source yet[\s\S]*Finland: power cuts in 1 municipality[\s\S]*Lohja: fewer than 5 customers/);
      assert.ok(await p.locator('#ov2 .ov2-cutdots .ov2-cut[data-kind=planned]').count() < drawn);
      const inside = await p.evaluate(() => { const gb = document.querySelector('#ov2 .ov2-shape[data-sel=GB]').getBBox(); return [...document.querySelectorAll('#ov2 .ov2-cutdots .ov2-cut')].filter(c => { const b = c.getBBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
        return x > gb.x - 8 && x < gb.x + gb.width + 8 && y > gb.y - 45 && y < gb.y + gb.height + 8; }).length; });
      assert.equal(inside, drawn, 'every dot lies on Great Britain, or north of it: the outline leaves out Orkney and Shetland');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
      if (shots) await p.locator('#ov2 .ov2-mapcard').screenshot({path: `${shots}/overview-${width}.png`});
      if (shots) { await p.evaluate(() => { document.body.dataset.theme = 'light'; document.documentElement.dataset.theme = 'light'; }); await p.locator('#ov2 .ov2-mapcard').screenshot({path: `${shots}/overview-light-${width}.png`}); }
      assert.equal(await p.locator('#ov2 .ov2-cutzoom .ov2-cut').count(), width < 640 ? drawn : 0);
      if (width < 640) {   // a phone: the larger map of the UK, where a finger can hit one power cut
        const mark = p.locator('#ov2 .ov2-cutzoom .ov2-cut').last(), b = await mark.boundingBox(); assert.ok(b.width >= 8, `a mark of ${b.width} px`);
        assert.ok(await p.evaluate(() => { const z = document.querySelector('#ov2 .ov2-cutsvg').getBoundingClientRect(); return [...document.querySelectorAll('#ov2 .ov2-cutsvg .ov2-cut')].every(c => { const r = c.getBoundingClientRect(); return r.left >= z.left && r.right <= z.right && r.top >= z.top && r.bottom <= z.bottom; }); }), 'every mark is inside the larger map');
        // found, shown and read in one step: between two steps the page may redraw or see the real mouse, and closes the box
        const tip = await p.evaluate(b => { [...document.querySelectorAll('#ov2 .ov2-cutzoom .ov2-cut')].pop().dispatchEvent(new PointerEvent('pointerdown', {pointerType: 'touch', clientX: b.x, clientY: b.y, bubbles: true})); const t = document.querySelector('#ov2 .ov2-tip:not([hidden])'); return t ? t.innerText : ''; }, b);
        assert.match(tip, /Customers without power/);
      }
      if (width > 900) {
        // found, shown and read in one step: between two steps the page may redraw or see the real mouse, and closes the box
        const tip = await p.evaluate(() => { const hit = [...document.querySelectorAll('#ov2 .ov2-cut')].map(c => { c.scrollIntoView({block: 'center'}); const r = c.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return document.elementFromPoint(x, y) === c ? c : null; }).filter(Boolean), c = hit[hit.length - 1]; if (!c) return 'no mark on top';
          c.scrollIntoView({block: 'center'}); const r = c.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
          document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: x, clientY: y})); const t = document.querySelector('#ov2 .ov2-tip:not([hidden])'); return t ? t.innerText : ''; });
        assert.match(tip, /Power cut: (fault|planned work)[\s\S]*Customers without power[\s\S]*Postcode[\s\S]*Grid company[\s\S]*Rough place/);
      }
      await chip.click(); assert.equal(await dots.count(), 0); assert.equal(await line.innerText(), ''); assert.equal(await chip.getAttribute('aria-pressed'), 'false');
      await chip.click(); assert.equal(await dots.count(), drawn);
      // a past hour and the world view have no power cuts
      if (await p.locator('#ov2-hour').count()) {
        await p.locator('#ov2-hour').evaluate(s => { s.value = 0; s.dispatchEvent(new Event('input')); }); assert.equal(await dots.count(), 0, 'not in a past hour'); await p.locator('#ov2 [data-live]').click(); assert.ok(await dots.count());
      }
      await p.locator('#ov2 [data-view=world]').click(); assert.equal(await chip.count(), 0); assert.equal(await dots.count(), 0);
      for (const [why, a] of [['too old', () => dated(24 * 3600e3)], ['no answer', () => null]]) {
        answer = a; await open(); assert.equal(await dots.count(), 0, why); assert.match(await line.innerText(), /don’t know right now/, why); assert.doesNotMatch(await line.innerText(), /No power cuts/, why);
        assert.equal(await p.locator('#ov2 .ov2-cutarea[data-state=live]').count(), 0, why);
      }

      // one company fails: its area is not known, and its power cuts are gone
      answer = () => { const d = dated(5 * 60e3); return {...d, sources: d.sources.map(s => s.id === 'npg' ? {...s, status: 'failed'} : s)}; }; await open();
      assert.match(await line.innerText(), /Not known right now: /); assert.equal(await p.locator('#ov2 .ov2-cutdots .ov2-cutarea[data-state=unknown]').count(), 2);
      assert.equal(await dots.count(), sample.outages.filter(o => o.lon != null && o.source !== 'npg').length);

      // ---- infrastructure map: a layer that is off until asked for
      answer = () => dated(5 * 60e3);
      await p.goto(base + 'map.html?layers=price#map=5/54.2/-2.6'); await p.waitForFunction(() => window.__wm && document.querySelector('[data-reset]'), null, {timeout: 60000});
      assert.ok(!await p.evaluate(() => !!window.__wm.getLayer('outages')), 'off at the start');
      if (width < 760) await p.locator('.wm-panel-toggle').click();
      await p.locator('[data-view=outages]').click();
      await p.waitForFunction(() => window.__wm.getLayer('outages') && window.__wm.queryRenderedFeatures({layers: ['outages']}).length > 0, null, {timeout: 60000});
      const row = p.locator('.wm-row[data-on=outages]');
      assert.match(await row.innerText(), new RegExp(`Power outages now ${sample.outages.length}[\\s\\S]*No live source here: [\\s\\S]*Northern Ireland`));
      assert.equal(await p.locator('[data-view=outages]').getAttribute('aria-pressed'), 'true');
      if (shots) await p.screenshot({path: `${shots}/map-${width}.png`});
      if (width < 760) await p.locator('.wm-panel-toggle').click();
      // the list of layers is closed on a phone: the key on the map still says that grey is not known, in full view
      const key = p.locator('.cut-onmap'), seen = () => key.evaluate(k => { const r = k.getBoundingClientRect(); k.style.pointerEvents = 'auto'; const free = [4, r.height / 2, r.height - 4].every(y => k.contains(document.elementFromPoint(r.left + 14, r.top + y))); k.style.pointerEvents = '';
        return free && r.width > 50 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
      assert.match(await key.innerText(), /\d+ power cuts, \d\d:\d\d UTC[\s\S]*grey = not known/); assert.ok(await seen());
      if (shots) await p.screenshot({path: `${shots}/map-closed-${width}.png`});
      // on a phone the map learns a moment later that the list or the details have given or taken half of it: a place worked out before that is another place when it is pressed
      const sized = () => p.waitForFunction(() => { const m = window.__wm; return m.getCanvas().clientHeight === m.getContainer().clientHeight; }, null, {timeout: 60000});
      await sized();
      const spot = await p.evaluate(() => { const m = window.__wm, box = m.getCanvas().getBoundingClientRect();
        for (const f of m.queryRenderedFeatures({layers: ['outages']})) { const q = m.project(f.geometry.coordinates), x = q.x + box.x, y = q.y + box.y; if (document.elementFromPoint(x, y) === m.getCanvas()) return [x, y]; } return null; });
      assert.ok(spot, 'a power cut that can be pressed'); await p.mouse.click(...spot); await p.locator('#wmInfo:not([hidden])').waitFor();
      const told = await p.locator('#wmInfo').innerText();
      assert.match(told, /Customers without power[\s\S]*Postcode[\s\S]*Since[\s\S]*xpected back[\s\S]*Grid company[\s\S]*Credit[\s\S]*Position[\s\S]*Source: Power outages: UK Power Networks/);
      if (shots) await p.screenshot({path: `${shots}/map-detail-${width}.png`});
      // a press on an area without a live source says so; close up, a rough area takes the place of the mark
      const press = async (lon, lat) => { await sized(); await p.evaluate(ll => window.__wm.jumpTo({center: ll, zoom: 7}), [lon, lat]);
        await p.waitForFunction(ll => window.__wm.queryRenderedFeatures(window.__wm.project(ll), {layers: ['outages-cover', 'outages-gap']}).length, [lon, lat], {timeout: 60000});
        // until the map has drawn the new place, it still answers with the mark that stood there before: press only when the mark is gone
        await p.waitForFunction(ll => { const m = window.__wm, c = m.project(ll); return !m.queryRenderedFeatures([[c.x - 4, c.y - 4], [c.x + 4, c.y + 4]], {layers: ['outages']}).length; }, [lon, lat], {timeout: 60000}); const was = await p.locator('#wmInfo').innerText();
        const [x, y, under] = await p.evaluate(ll => { const m = window.__wm, b = m.getCanvas().getBoundingClientRect(), c = m.project(ll), e = document.elementFromPoint(c.x + b.x, c.y + b.y); return [c.x + b.x, c.y + b.y, e === m.getCanvas() ? 'map' : e && (e.id || e.className)]; }, [lon, lat]);
        assert.equal(under, 'map', 'the map itself is pressed'); await p.mouse.click(x, y);
        await p.waitForFunction(t => document.querySelector('#wmInfo').innerText !== t, was, {timeout: 30000}).catch(() => {}); return p.locator('#wmInfo').innerText(); };   // a slow machine: do not read the box of the press before
      assert.match(await press(-6.9, 54.65), /NIE Networks[\s\S]*No live source here/);
      const one = sample.outages.find(o => o.lon != null && o.precision !== 'region');
      await p.evaluate(ll => window.__wm.jumpTo({center: ll, zoom: 12}), [one.lon, one.lat]);
      await p.waitForFunction(() => window.__wm.queryRenderedFeatures({layers: ['outages-area']}).length > 0 && !window.__wm.queryRenderedFeatures({layers: ['outages']}).length, null, {timeout: 60000}).catch(() => {});   // the line below says what is wrong
      assert.ok(await p.evaluate(() => window.__wm.queryRenderedFeatures({layers: ['outages-area']}).length > 0), 'the rough area is drawn');
      assert.equal(await p.evaluate(() => window.__wm.queryRenderedFeatures({layers: ['outages']}).length), 0, 'no exact mark close up');
      if (shots) await p.screenshot({path: `${shots}/map-close-${width}.png`});
      // a press in the same moment as the map moves, with power cuts at fixed places: the one that stands there now opens, and none where one stood before
      const FIXED = {T1: [-3.5, 50.7], T2: [-1.9, 52.5], T3: [.2, 51.3], T4: [-1.6, 54.9], T5: [.9, 52.6], T6: [-4, 51.8]}, HOME = {center: [-2, 52.8], zoom: 5, pitch: 0, bearing: 0};
      answer = () => ({...dated(5 * 60e3), outages: Object.entries(FIXED).map(([place, [lon, lat]]) => ({...one, id: 'nged:' + place, place, lon, lat, customers: 400}))});
      await p.goto(base + 'map.html?layers=outages&x=fixed'); await p.waitForFunction(() => window.__wm && document.querySelector('[data-reset]') && window.__wm.getLayer('outages'), null, {timeout: 60000});
      let there = 0, before = 0; const wrong = [];
      for (const by of [[1.6, .2], [-1.6, .3], [.3, 1.1], [-.4, -1.1], [1.5, -.9], [.1, 1.7], [-.1, -.8]]) {
        await p.evaluate(h => { const x = document.querySelector('#wmInfo .wm-x'); if (x && !document.querySelector('#wmInfo').hidden) x.click(); window.__wm.jumpTo(h); }, HOME); await sized();
        await p.evaluate(h => window.__wm.jumpTo(h), HOME);      // drawn: every mark in view is found where it stands
        await p.waitForFunction(at => { const m = window.__wm, c = m.getCanvas(); return !m.isMoving() && Object.values(at).every(ll => { const q = m.project(ll); return q.x < 5 || q.y < 5 || q.x > c.clientWidth - 5 || q.y > c.clientHeight - 5 || m.queryRenderedFeatures(q, {layers: ['outages']}).length; }); }, FIXED, {timeout: 60000});
        const r = await p.evaluate(([at, by, h]) => { const m = window.__wm, c = m.getCanvas(), b = c.getBoundingClientRect(), info = document.querySelector('#wmInfo'), names = Object.keys(at), was = names.map(n => m.project(at[n])), out = {there: 0, before: 0, wrong: []};
          m.jumpTo({center: [h.center[0] + by[0], h.center[1] + by[1]]}); const now = names.map(n => m.project(at[n])), free = q => q.x > 0 && q.y > 0 && document.elementFromPoint(q.x + b.x, q.y + b.y) === c;
          const press = q => { info.querySelectorAll('[data-old]').forEach(x => x.remove()); info.insertAdjacentHTML('beforeend', '<i data-old></i>'); ['mousedown', 'mouseup', 'click'].forEach(t => c.dispatchEvent(new MouseEvent(t, {clientX: q.x + b.x, clientY: q.y + b.y, bubbles: true, detail: 1}))); return info.querySelector('[data-old]') ? '' : info.innerText; };      // still the same box: nothing opened. It keeps its close button
          names.forEach((n, i) => {
            if (free(now[i])) { out.there++; const t = press(now[i]); if (!/Customers without power/.test(t) || !t.includes(n)) out.wrong.push(`${n} pressed, moved by ${by}: ${t.slice(0, 60)}`); }
            if (free(was[i]) && now.every(q => Math.hypot(q.x - was[i].x, q.y - was[i].y) > 45)) { out.before++; const t = press(was[i]); if (/Customers without power/.test(t)) out.wrong.push(`${n} opens where it stood before, moved by ${by}`); }
          }); return out; }, [FIXED, by, HOME]);
        there += r.there; before += r.before; wrong.push(...r.wrong);
      }
      console.log(`${width}: ${there} presses on a power cut, ${before} where one stood before`); assert.ok(there >= 10 && before >= 5, 'enough places tried'); assert.deepEqual(wrong, [], 'pressed while the map moves');
      for (const [why, a] of [['too old', () => dated(24 * 3600e3)], ['no answer', () => null]]) {
        answer = a; await p.goto(base + 'map.html?layers=outages&x=' + why.length); await p.waitForFunction(() => window.__wm && document.querySelector('[data-reset]'), null, {timeout: 60000});
        await p.waitForFunction(() => document.querySelector('.wm-cuts'), null, {timeout: 30000}); assert.match(await row.innerHTML(), /don’t know right now/, why); assert.equal(await row.locator('.wm-n').count(), 0, 'no "0" for not known');
        assert.match(await key.innerText(), /don’t know right now[\s\S]*grey = not known/, why); assert.ok(await seen()); assert.doesNotMatch(await p.locator('#wmStatus').innerText(), /could not load/, why);
      }
      assert.deepEqual(errors, []);
      await p.unrouteAll({behavior: 'ignoreErrors'}); await p.close();   // a tile still being fetched has no page to go to any more; all errors up to here still count
    }
    console.log('Power cuts: dots, words and off switch on the overview; a layer with details on the infrastructure map; old or missing data says so');
  } finally {
    await Promise.all(browser.contexts().flatMap(c => c.pages()).map(p => p.unrouteAll({behavior: 'ignoreErrors'})));   // a failed check is shown with its own reason
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
