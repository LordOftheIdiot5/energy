// The maps inside the pages (gas storage, power plants): never an empty field, dark on the dark site, and weather rows that read apart.
// Run against the public build with ENERGY_TEST_URL. The background tiles are simulated, so this needs no outside map service.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
const PAGES = [['gas', '#gasAtlas'], ['plants', '#geoEuropeMap']];
const INK = { dark: [17, 24, 32], positron: [240, 240, 236] };
const style = name => ({ version: 8, sources: { tiles: { type: 'vector', tiles: ['https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf'], maxzoom: 14 } },
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': `rgb(${INK[name]})` } }, { id: 'water', type: 'fill', source: 'tiles', 'source-layer': 'water' }] });
// what is drawn on the map, as a list of colours and their share, from a screenshot of it
async function colours(p, sel) {
  const png = (await p.locator(sel + ' canvas').screenshot()).toString('base64');
  return p.evaluate(async src => {
    const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
    const d = x.getImageData(0, 0, i.width, i.height).data, n = {}; for (let k = 0; k < d.length; k += 4) { const id = [d[k], d[k + 1], d[k + 2]].join(); n[id] = (n[id] || 0) + 1; }
    return Object.entries(n).map(([k, v]) => [k, v / (d.length / 4)]).sort((a, b) => b[1] - a[1]);
  }, png);
}
const light = c => c.reduce((s, [k, share]) => s + k.split(',').reduce((a, b) => a + +b, 0) / 765 * share, 0);
async function visit(browser, width, mode) {
  const c = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
  let open = mode !== 'late'; const later = [];
  await p.route('**/tiles.openfreemap.org/**', async r => {
    const s = /styles\/(\w+)/.exec(r.request().url());
    if (mode === 'no style') return r.abort();
    if (s) return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(style(s[1])) });
    if (mode === 'no tiles') return r.abort();
    if (!open) await new Promise(done => later.push(done));
    return r.fulfill({ contentType: 'application/x-protobuf', headers: { 'access-control-allow-origin': '*' }, body: '' }).catch(() => {});
  });
  return { p, errors, close: () => c.close(), release: () => { open = true; later.forEach(f => f()); } };
}
const go = async (p, id, sel) => {
  await p.goto(base + '?old=1#' + id, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(s => document.querySelectorAll(s + ' .maplibregl-marker').length > 2, sel, { timeout: 40000 }); await p.locator(sel).scrollIntoViewIfNeeded();
};
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const width of [1200, 390]) for (const [id, sel] of PAGES) {
      const note = p => p.locator(sel + ' .map-base-note'), at = `${id} ${width}`;
      // the tiles come: the dark style on the dark site, the light one after the switch, and the page's own marks stay
      {
        const { p, errors, close } = await visit(browser, width, 'fine'); await go(p, id, sel); await p.waitForTimeout(1200);
        assert.ok(light(await colours(p, sel)) < .35, at + ': dark on the dark site'); assert.ok(await note(p).isHidden(), at);
        const marks = await p.locator(sel + ' .maplibregl-marker').count(); await p.evaluate(() => { document.body.dataset.theme = 'light'; }); await p.waitForTimeout(2000);
        assert.ok(light(await colours(p, sel)) > .65, at + ': light on the light site'); assert.equal(await p.locator(sel + ' .maplibregl-marker').count(), marks); assert.deepEqual(errors, []); await close();
      }
      // they do not come, or not even the style: land, sea and borders from our own file, and the map says so
      for (const mode of ['no tiles', 'no style']) {
        const { p, errors, close } = await visit(browser, width, mode); await go(p, id, sel); await note(p).waitFor({ timeout: 10000 }); await p.waitForTimeout(1500);
        const c = await colours(p, sel); assert.ok(c[0][1] < .9 && c[1][1] > .08, `${at}, ${mode}: land and sea, not one empty colour: ${JSON.stringify(c.slice(0, 3))}`);
        assert.ok(light(c) < .4, `${at}, ${mode}: still dark`); if (shots) await p.screenshot({ path: `${shots}/${id}_${mode.replace(' ', '_')}_${width}.png` }); assert.deepEqual(errors, []); await close();
      }
    }
    // slow tiles: outlines meanwhile, and gone again when the real background comes
    {
      const { p, errors, close, release } = await visit(browser, 1200, 'late'); await go(p, 'gas', '#gasAtlas'); const note = p.locator('#gasAtlas .map-base-note'); await note.waitFor({ timeout: 15000 });
      // judged by the sea of the outlines, not by how much one colour fills: the page's own labels cover more when more countries report
      const sea = c => (c.find(([k]) => k === '11,23,36') || [0, 0])[1]; await p.waitForTimeout(1500); const before = await colours(p, '#gasAtlas'); assert.ok(sea(before) > .08, 'outlines meanwhile: ' + JSON.stringify(before.slice(0, 3)));
      release(); await note.waitFor({ state: 'hidden', timeout: 15000 }); await p.waitForTimeout(800); const c = await colours(p, '#gasAtlas'); assert.ok(sea(c) < .01, 'the outlines are gone again: ' + JSON.stringify(c.slice(0, 3))); assert.deepEqual(errors, []); await close();
    }
    // the shapes the page draws survive a change of theme
    {
      const { p, errors, close } = await visit(browser, 1200, 'fine'), drawn = () => p.waitForFunction(() => +document.querySelector('#geoEuropeMap').dataset.renderedPolygons > 0, null, { timeout: 45000 });
      await go(p, 'plants', '#geoEuropeMap'); await p.locator('#geoLayer').selectOption('catchments'); await drawn();
      await p.evaluate(() => { document.querySelector('#geoEuropeMap').dataset.renderedPolygons = '0'; document.body.dataset.theme = 'light'; }); await drawn(); assert.deepEqual(errors, []); await close();
    }
    // weather: code, place and time are apart, and the time is one people read
    for (const width of [1200, 390]) {
      const { p, errors, close } = await visit(browser, width, 'fine'); await p.goto(base + '?old=1#weather', { waitUntil: 'domcontentloaded' }); await p.locator('#waAreas > summary').click(); await p.locator('#weatherRows .wx').first().waitFor();
      const rows = await p.locator('#weatherRows .wx .zone-name').evaluateAll(l => l.map(e => {
        const box = n => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); }, parts = [e.firstChild, ...e.querySelectorAll('small')].map(box);
        const apart = (a, b) => b.top >= a.bottom - 4 || b.left >= a.right + 4;
        return { text: [...e.querySelectorAll('small')].map(x => x.textContent), apart: parts.length === 3 && apart(parts[0], parts[1]) && apart(parts[1], parts[2]) && apart(parts[0], parts[2]) };
      }));
      assert.ok(rows.length >= 9); for (const r of rows) { assert.ok(r.apart, `${width}: ${r.text}`); assert.match(r.text[1], /^\d{1,2} [A-Z][a-z]+,? \d\d:\d\d UTC/); }
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); assert.deepEqual(errors, []); await close();
    }
    console.log('Page maps: dark and light, outlines without tiles or style, slow tiles, shapes kept, weather rows apart; no page errors');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
