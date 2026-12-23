// Power cuts on the overview map (index.html) and as a layer on the infrastructure map (map.html).
// The live file is answered here with the committed sample, dated now or dated yesterday, so the test does not depend on the day.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.OUTAGE_SHOTS;
const sample = require('../data/outages-live-v1.json');
const drawn = sample.outages.filter(o => o.lon != null).length;   // a power cut without a position is counted, not drawn
const stamp = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';
const dated = ago => ({...sample, generatedAt: stamp(Date.now() - ago), goodUntil: stamp(Date.now() - ago + 3600e3)});
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  try {
    for (const width of [1440, 390]) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [];
      p.on('pageerror', e => errors.push(String(e)));
      let answer = () => dated(5 * 60e3);
      await p.route('**/live-outages/outages-live-v1.json', r => { const d = answer(); return d ? r.fulfill({json: d, headers: {'access-control-allow-origin': '*'}}) : r.abort(); });
      await p.route('https://tiles.nordl.dev/**', async r => { const res = await r.fetch().catch(() => null); if (!res) return r.abort();
        await r.fulfill({response: res, headers: {...res.headers(), 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Length,Content-Range,ETag,Accept-Ranges'}}); });

      // ---- overview: on from the start, on Great Britain, with words for what is not known
      const dots = p.locator('#ov2 .ov2-cut'), line = p.locator('#ov2 .ov2-cuts'), chip = p.locator('#ov2 [data-cuts]');
      const open = async () => { await p.goto(base, {waitUntil: 'domcontentloaded'}); await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000}); await line.locator('a').waitFor({timeout: 30000}); };
      await open();
      assert.equal(await dots.count(), drawn);
      assert.equal(await chip.getAttribute('aria-pressed'), 'true');
      assert.match(await line.innerText(), /power cuts now in the parts of the UK we can read[\s\S]*Not known: [\s\S]*Northern Ireland[\s\S]*Northern Powergrid Open Data/);
      const inside = await p.evaluate(() => { const gb = document.querySelector('#ov2 .ov2-shape[data-sel=GB]').getBBox(); return [...document.querySelectorAll('#ov2 .ov2-cut')].filter(c => { const x = +c.getAttribute('cx'), y = +c.getAttribute('cy');
        return x > gb.x - 8 && x < gb.x + gb.width + 8 && y > gb.y - 45 && y < gb.y + gb.height + 8; }).length; });
      assert.equal(inside, drawn, 'every dot lies on Great Britain, or north of it: the outline leaves out Orkney and Shetland');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
      if (shots) await p.locator('#ov2 .ov2-mapcard').screenshot({path: `${shots}/overview-${width}.png`});
      if (width > 900) {
        const at = await p.evaluate(() => { const hit = [...document.querySelectorAll('#ov2 .ov2-cut')].map(c => { c.scrollIntoView({block: 'center'}); const r = c.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return document.elementFromPoint(x, y) === c ? [x, y] : null; }).filter(Boolean); return hit[hit.length - 1]; });
        await p.mouse.move(...at); await p.locator('#ov2 .ov2-tip:not([hidden])').waitFor();
        assert.match(await p.locator('#ov2 .ov2-tip').innerText(), /Power cut: (fault|planned work)[\s\S]*Without power[\s\S]*Postcode[\s\S]*Rough position/);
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
      }

      // ---- infrastructure map: a layer that is off until asked for
      answer = () => dated(5 * 60e3);
      await p.goto(base + 'map.html?layers=price#map=5/54.2/-2.6'); await p.waitForFunction(() => window.__wm && document.querySelector('[data-reset]'), null, {timeout: 60000});
      assert.ok(!await p.evaluate(() => !!window.__wm.getLayer('outages')), 'off at the start');
      if (width < 760) await p.locator('.wm-panel-toggle').click();
      await p.locator('[data-view=outages]').click();
      await p.waitForFunction(() => window.__wm.getLayer('outages') && window.__wm.queryRenderedFeatures({layers: ['outages']}).length > 0, null, {timeout: 60000});
      const row = p.locator('.wm-row[data-on=outages]');
      assert.match(await row.innerText(), new RegExp(`Power cuts now \\(UK\\) ${sample.outages.length}[\\s\\S]*Not known: [\\s\\S]*Northern Ireland`));
      assert.equal(await p.locator('[data-view=outages]').getAttribute('aria-pressed'), 'true');
      if (shots) await p.screenshot({path: `${shots}/map-${width}.png`});
      if (width < 760) await p.locator('.wm-panel-toggle').click();
      const spot = await p.evaluate(() => { const m = window.__wm, box = m.getCanvas().getBoundingClientRect();
        for (const f of m.queryRenderedFeatures({layers: ['outages']})) { const q = m.project(f.geometry.coordinates), x = q.x + box.x, y = q.y + box.y; if (document.elementFromPoint(x, y) === m.getCanvas()) return [x, y]; } return null; });
      assert.ok(spot, 'a power cut that can be pressed'); await p.mouse.click(...spot); await p.locator('#wmInfo:not([hidden])').waitFor();
      const told = await p.locator('#wmInfo').innerText();
      assert.match(told, /Customers without power[\s\S]*Postcode[\s\S]*Since[\s\S]*xpected back[\s\S]*Grid company[\s\S]*Position[\s\S]*Source: Power cuts: UK Power Networks/);
      if (shots) await p.screenshot({path: `${shots}/map-detail-${width}.png`});
      for (const [why, a, says] of [['too old', () => dated(24 * 3600e3), /don’t know right now/], ['no answer', () => null, null]]) {
        answer = a; await p.goto(base + 'map.html?layers=outages&x=' + why.length); await p.waitForFunction(() => window.__wm && document.querySelector('[data-reset]'), null, {timeout: 60000});
        if (says) { await p.waitForFunction(() => document.querySelector('.wm-cuts'), null, {timeout: 30000}); assert.match(await row.innerHTML(), says); assert.equal(await row.locator('.wm-n').count(), 0, 'no "0" for not known'); }
        else { await p.waitForFunction(() => /could not load/.test(document.querySelector('#wmStatus').textContent), null, {timeout: 30000}); assert.equal(await row.count(), 0); }
      }
      assert.deepEqual(errors, []);
      await p.close();
    }
    console.log('Power cuts: dots, words and off switch on the overview; a layer with details on the infrastructure map; old or missing data says so');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
