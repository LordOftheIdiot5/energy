// The Overview's text that lies on the page itself can be read in the light and the dark theme, and a price on the infrastructure map stands on a plate as wide as its text.
// Run against the public build with ENERGY_TEST_URL.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
// every visible text of #ov2 that is not on a card, with its contrast against the page behind it
const onPage = () => {
  const rgb = c => (c.match(/[\d.]+/g) || []).map(Number), out = {};
  const light = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const walk = document.createTreeWalker(document.querySelector('#ov2'), NodeFilter.SHOW_TEXT); let n;
  while ((n = walk.nextNode())) {
    const e = n.parentElement; if (!n.textContent.trim() || !e.getClientRects().length || e.closest('svg, option')) continue;
    let back = null, card = false;
    for (let a = e; a; a = a.parentElement) { const s = getComputedStyle(a), c = rgb(s.backgroundColor), inside = !!a.closest('#ov2'); if (inside && s.backgroundImage !== 'none') { card = true; break; } if (c.length && (c[3] == null || c[3] > .5)) { back = c.slice(0, 3); card = inside; break; } }
    if (card) continue;
    const x = light(rgb(getComputedStyle(e).color).slice(0, 3)), y = light(back || [255, 255, 255]), k = (Math.max(x, y) + .05) / (Math.min(x, y) + .05), id = String(e.className || e.tagName);
    if (!(id in out) || out[id] > k) out[id] = +k.toFixed(2);
  }
  return out;
};
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await p.locator('#ov2 .ov2-lede').waitFor({ timeout: 60000 });
      for (const theme of ['light', 'dark']) for (const view of ['world', 'europe']) {
        await p.evaluate(([t, v]) => { document.body.dataset.theme = t; document.querySelector(`#ov2 [data-view=${v}]`).click(); }, [theme, view]); await p.locator(`#ov2 [data-view=${view}][aria-pressed=true]`).waitFor({ timeout: 60000 });
        await p.waitForTimeout(400);      // colours may fade over
        const seen = await p.evaluate(onPage), at = `${theme}, ${view}, ${width}`;
        for (const c of ['ov2-eyebrow', 'ov2-title', 'ov2-lede', 'ov2-src']) assert.ok(c in seen, `${c} is on the page: ${at} ${JSON.stringify(seen)}`);
        assert.deepEqual(Object.entries(seen).filter(([, k]) => k < 4.5), [], 'too weak: ' + at);
        if (shots) await p.screenshot({ path: `${shots}/ov-${theme}-${view}-${width}.png` });
      }
      assert.deepEqual(errors, []); await p.close();
    }
    // prices of every length, on the dark and on the bright map: left and right of the text there is still plate, not map
    for (const width of [1200, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      // a zone that two sources know (SE3) gets one price, one that only one knows (FI) keeps its own
      const hour = new Date(Math.floor(Date.now() / 3600e3) * 3600e3).toISOString();
      await p.route('**/data/energy.json*', async r => { const res = await r.fetch(), d = await res.json(); await r.fulfill({ response: res, json: { ...d, europe: ['SE3', 'FI'].map(zone => ({ zone, name: zone, startsUtc: [hour], cents: [9.1], priceSource: 'first' })), zones: [{ zone: 'SE3', label: 'Stockholm', today: { hourStartsUtc: [hour], eur: [.092] }, displaySource: 'second' }] } }); });
      await p.goto(base + 'map.html?layers=price#map=4/60/15', { waitUntil: 'domcontentloaded' });
      // the map draws tile by tile: the first labels can all be zones without a price. Wait until the whole source is there with both zones, and read it in that same moment;
      // what the prices are is judged after the wait, so a wrong or a double price still fails, and a zone that never comes fails by time
      const shown = await (await p.waitForFunction(() => { const m = window.__wm; if (!m || !m.getLayer('price-label') || !m.isSourceLoaded('price') || !m.queryRenderedFeatures({ layers: ['price-label'] }).length) return null;
        const l = m.querySourceFeatures('price').filter(f => 'eur' in f.properties).map(f => f.properties), has = z => l.some(x => x.zone === z); return has('FI') && has('SE3') && l.map(x => x.zone + ' ' + x.label + ' ' + x.src).sort().filter((x, i, a) => x !== a[i - 1]); }, null, { timeout: 60000 })).jsonValue();
      assert.deepEqual(shown, ['FI €91 first', 'SE3 €92 second'], 'one price a zone');
      assert.equal(await p.locator('.wm-row[data-on=price] .wm-n').textContent(), '2');
      // when OpenFreeMap is slow the map starts on simple outlines, without numbers: what is measured here needs its letters
      await p.waitForFunction(() => window.__wm.getSource('openmaptiles') && document.querySelector('#wmSat').hidden && window.__wm.getLayer('price-label'), null, { timeout: 60000 });
      for (const theme of ['dark', 'relief']) {
        if (theme !== 'dark') { await p.evaluate(() => { window.__styled = false; window.__wm.once('style.load', () => { window.__styled = true; }); }); await p.locator('[data-base=relief]').click(); await p.waitForFunction(() => window.__styled, null, { timeout: 60000 }); }      // a new style builds the layers again
        await p.waitForFunction(() => window.__wm && window.__wm.getLayer('price-label') && window.__wm.getSource('price'), null, { timeout: 60000 });
        // [price, half the width of its text]
        const prices = [[9, 6], [146, 13], [-20, 11], [1250, 16]];
        await p.evaluate(prices => window.__wm.getSource('price').setData({ type: 'FeatureCollection', features: prices.map(([eur], i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [13 + i * 4, 60] }, properties: { eur, label: '€' + eur, name: 'Test', zone: 'T' + i } })) }), prices);
        await p.evaluate(() => window.__wm.jumpTo({ center: [19, 60], zoom: 4 }));
        await p.waitForFunction(() => window.__wm.queryRenderedFeatures({ layers: ['price-label'] }).length >= 4, null, { timeout: 60000 });
        const look = () => p.evaluate(prices => new Promise(done => { const m = window.__wm; m.once('render', () => { const c = m.getCanvas(), k = c.width / c.clientWidth, d = document.createElement('canvas'); d.width = c.width; d.height = c.height; const x = d.getContext('2d'); x.drawImage(c, 0, 0);
          done(prices.map(([eur, half], i) => { const q = m.project([13 + i * 4, 60]), at = dx => [...x.getImageData(Math.round((q.x + dx) * k), Math.round(q.y * k), 1, 1).data].slice(0, 3); return { eur, left: at(-half - 2), right: at(half + 2), over: at(half + 14) }; })); }); m.triggerRepaint(); }), prices);
        const want = { 9: [61, 219, 176], 146: [233, 157, 74], '-20': [61, 219, 176], 1250: [255, 77, 109] }, near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 45);
        const t = Date.now(); let got; do { got = await look(); if (got.every(g => near(g.left, want[g.eur]) && near(g.right, want[g.eur]))) break; await p.waitForTimeout(200); } while (Date.now() - t < 15000);
        if (shots) await p.screenshot({ path: `${shots}/prices-${theme}-${width}.png` });
        got.forEach(g => { assert.ok(near(g.left, want[g.eur]) && near(g.right, want[g.eur]), `€${g.eur} on ${theme}, ${width}: the plate ends inside the text: ${JSON.stringify(g)}`); assert.ok(!near(g.over, want[g.eur]), `€${g.eur}: the plate ends beside the text ${JSON.stringify(g)}`); });
      }
      // the plate is pressed like the circle before
      const at = await p.evaluate(() => { const m = window.__wm, r = m.getCanvas().getBoundingClientRect(), q = m.project([25, 60]); return [r.x + q.x + 15, r.y + q.y]; });
      await p.mouse.click(...at); await p.locator('#wmInfo').waitFor(); assert.match(await p.locator('#wmInfo').innerText(), /Day-ahead price[\s\S]*1,250 €\/MWh/);
      assert.deepEqual(errors, []); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.close();
    }
    console.log('Overview text on the page is readable in light and dark; prices on the map stand on plates as wide as their text');
  } finally { await Promise.all(browser.contexts().flatMap(c => c.pages()).map(p => p.unrouteAll({ behavior: 'ignoreErrors' }))); await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
