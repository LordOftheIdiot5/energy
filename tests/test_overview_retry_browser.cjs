// A file of the live overview that does not arrive: the page says so (not "no data"), asks again a few times with growing
// waits, and draws the figures when they come, without a reload and without losing the visitor's layer, country, hour or place.
// Uses the public build at ENERGY_TEST_URL. The waits are shortened here; their real lengths are read from the calls.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.RETRY_SHOTS;
const FILE = {en: 'energy.json', eg: 'europe-grid-v1.json', geo: 'geo-views-v1.json', gb: 'gb-fuel-mix-v1.json'};
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    const eu = await (await fetch(new URL('data/' + FILE.eg, base))).json();
    delete eu.countries.DK; if (eu.backup) delete eu.backup.countries.DK;   // Denmark then comes from energy.json only
    // Fixed figures for the visitor's hour, whatever the files of the moment hold. The hours on the slider are those of countries with at
    // least half of all generation. Germany and Finland (66 of 110 GW) have 24 hours up to H, France 12 up to H-1. So without energy.json
    // the slider has 24 hours and ends at H; with it Sweden's 60 GW come in, France is needed too, and it has 12 hours and ends at H-1.
    const H = Math.floor(Date.now() / 3600e3) * 3600e3 - 3600e3, iso = back => new Date(H - back * 3600e3).toISOString().slice(0, 19) + 'Z', 
      // an hour from yesterday has its day in front, as on the page
      label = back => (iso(back).slice(0, 10) === new Date().toISOString().slice(0, 10) ? '' : new Date(iso(back)).getUTCDate() + ' ' + new Date(iso(back)).toUTCString().slice(8, 11) + ', ') + iso(back).slice(11, 13) + ':00 UTC';
    const land = (name, mw, from, to) => { const mix = {nuclear: mw / 2, hydro: mw / 2}, row = back => [iso(back), ...eu.hourlyFields.map(f => f === 'loadMw' ? mw : f === 'netImportMw' ? 0 : f === 'renewableShareOfLoadPct' ? 50 : mix[f.slice(0, -2)] ?? null)];
      return {name, fetchedAt: iso(0), intervalMinutes: 60, groupsReported: Object.keys(mix), latest: {timeUtc: iso(to), loadMw: mw, netImportMw: 0, renewableShareOfLoadPct: 50, mixMw: mix}, hourly: Array.from({length: from - to + 1}, (_, i) => row(from - i))}; };
    const real = async k => (await fetch(new URL('data/' + FILE[k], base))).json(), en = await real('en'), gb = await real('gb'), at = new Date().toISOString();
    en.grid = {...en.grid, checkedAt: at, since: {SE: at}, byCountry: {SE: {hydro: 30000, wind: 10000, nuclear: 20000, consumption: 60000}}, flows: []};
    const fixed = {eg: {...eu, corrections: undefined, backup: undefined, flows: {}, countries: {DE: land('Germany', 60000, 23, 0), FI: land('Finland', 6000, 23, 0), FR: land('France', 44000, 12, 1)}}, en, gb: {...gb, rows: []}};
    // what: how a file fails ('abort' or a status) while down[key] is true
    async function open(width, down, what, speed, own = {eg: eu}) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [], asked = {en: 0, eg: 0, geo: 0, gb: 0};
      p.on('pageerror', e => errors.push(String(e)));
      await p.addInitScript(k => { const t = window.setTimeout; window.waits = [];   // only the waits between tries are not whole seconds; a library sometimes sets a timer of 24 days
        window.setTimeout = (f, ms, ...a) => { const w = ms > 2000 && ms < 200000 && ms % 1000 !== 0; if (w) window.waits.push(ms); return t(f, w ? ms / k : ms, ...a); }; }, speed);
      for (const [k, name] of Object.entries(FILE)) await p.route('**/data/' + name + '*', r => { asked[k]++;
        if (down[k]) return what === 'abort' ? r.abort() : r.fulfill({status: what, body: ''});
        return own[k] ? r.fulfill({json: own[k]}) : r.continue(); });
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      return {p, errors, asked, note: p.locator('#ov2 .ov2-loadnote'), text: s => p.locator('#ov2 ' + s).innerText()};
    }
    const ready = p => p.locator('#ov2 .ov2-svg').waitFor({timeout: 30000});

    for (const width of [1200, 390]) {
      const down = {en: true}, {p, errors, note, text} = await open(width, down, 'abort', 4, fixed), hours = () => p.locator('#ov2-hour').getAttribute('max');
      await ready(p); await p.evaluate(() => { window.sameVisit = true; });
      assert.match(await note.innerText(), /Could not be loaded: prices, Denmark.*trying again by itself/, 'said at the top');
      const kpis = await text('.ov2-kpis');
      assert.match(kpis, /could not be loaded/); assert.doesNotMatch(kpis, /\b0 of \d+ price zones/);
      await p.locator('#ov2 [data-layer=price]').click();
      assert.match(await text('.ov2-pricegap'), /could not be loaded/);
      await p.locator('#ov2 [data-sel=DK]').first().dispatchEvent('click');
      assert.match(await text('.ov2-side'), /The figures for this country could not be loaded/);
      await p.locator('#ov2w').scrollIntoViewIfNeeded(); await p.locator('#ov2w .ov2-loadnote').waitFor();
      assert.match(await p.locator('#ov2w section').first().innerText(), /could not be loaded/);
      // the visitor's own choices
      await p.locator('#ov2 [data-layer=demand]').click();
      const code = await p.locator('#ov2 .ov2-svg .ov2-col').first().getAttribute('data-sel');
      await p.locator(`#ov2 .ov2-svg .ov2-col[data-sel="${code}"]`).focus(); await p.keyboard.press('Enter');
      await p.locator('#ov2-hour').focus(); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowLeft');
      const now = () => p.evaluate(() => ({layer: document.querySelector('#ov2 [data-layer][aria-pressed=true]').dataset.layer, name: document.querySelector('#ov2 .ov2-selname').textContent,
        hour: document.querySelector('#ov2 .ov2-at').textContent, focus: document.activeElement.id, y: Math.round(document.querySelector('#ov2-hour').getBoundingClientRect().top), visit: window.sameVisit}));
      const before = await now(); assert.equal(before.layer, 'demand'); assert.equal(before.focus, 'ov2-hour'); assert.equal(before.hour, label(3)); assert.equal(await hours(), '23', '24 hours before the late file');
      if (shots) await p.screenshot({path: `${shots}/retry-${width}-missing.png`});
      down.en = false; await note.waitFor({state: 'detached', timeout: 30000});
      assert.equal(await hours(), '11', 'the late file has moved the hours: 12, up to one hour earlier');
      const after = await now(); delete before.y; delete after.y;
      assert.deepEqual(after, before, width + ': layer, country, hour, keyboard place and visit are kept');
      assert.match(await text('.ov2-kpis'), /€\/MWh/); assert.doesNotMatch(await text('.ov2-kpis'), /could not be loaded/);
      await p.waitForFunction(() => document.querySelector('#stamp').textContent !== 'could not load data', null, {timeout: 10000});   // the header recovers too
      assert.equal(await p.locator('#ov2w .ov2-loadnote').count(), 0); assert.ok(await p.locator('#ov2w section').first().locator('.ov2-heat').count(), 'price table drawn');
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, width + ': no sideways scroll');
      assert.deepEqual(errors, []); await p.close();
    }

    { // a few tries, each wait longer, then none until the visitor asks; no European figure from the few countries left
      const down = {eg: true}, {p, errors, asked, note, text} = await open(390, down, 503, 60);
      await ready(p); const button = p.locator('#ov2 [data-load-again]'); await button.waitFor({timeout: 20000});
      const first = asked.eg, waits = await p.evaluate(() => window.waits);
      assert.equal(first, 5, 'one request and four more, shared by both sections'); assert.ok(waits.length >= 4);
      waits.slice(0, 4).forEach((w, i) => { const s = [3, 10, 30, 90][i] * 1000; assert.ok(w >= s * .8 && w <= s * 1.2, 'wait ' + i + ': ' + w); });
      await p.waitForTimeout(1500); assert.equal(asked.eg, first, 'no more by itself');
      assert.match(await note.innerText(), /did not reach this page/);
      assert.match(await text('.ov2-lede'), /could not be loaded, so there is no European total/);
      assert.doesNotMatch(await text('.ov2-kpis'), /countries reporting/);
      if (shots) await p.screenshot({path: `${shots}/retry-390-stopped.png`});
      assert.ok((await button.boundingBox()).height >= 44);
      down.eg = false; await button.click(); await note.waitFor({state: 'detached', timeout: 20000});
      assert.equal(asked.eg, first + 1); assert.match(await text('.ov2-kpis'), /countries/);
      assert.deepEqual(errors, []); await p.close();
    }
    { // a refusal is not repeated; playback goes on when the file comes
      const down = {en: true}, {p, errors, asked, note} = await open(1200, down, 404, 60);
      await ready(p); await p.locator('#ov2 [data-load-again]').waitFor(); const n = asked.en;
      await p.waitForTimeout(1500); assert.equal(asked.en, n, '404 is asked for once');
      await p.locator('#ov2 [data-play]').click(); down.en = false; await p.locator('#ov2 [data-load-again]').click();
      await note.waitFor({state: 'detached', timeout: 20000}); assert.match(await p.locator('#ov2 [data-play]').innerText(), /Pause/);
      assert.deepEqual(errors, []); await p.close();
    }
    // Each country in the map's own boxes: a missing file is "could not be loaded" for the countries that depend on it, and only for them.
    const GONE = /figures for this country could not be loaded/i, NONE = /No data for this layer|has not arrived|No price for this hour/;
    for (const key of ['en', 'gb', 'eg']) {
      const {p, errors} = await open(1200, {[key]: true}, 404, 60); await ready(p); await p.locator('#ov2 .ov2-loadnote').waitFor();
      const boxes = layer => p.evaluate(l => { document.querySelector(`#ov2 [data-layer=${l}]`).click(); const box = document.querySelector('#ov2 .ov2-tip'), out = {};
        for (const s of document.querySelectorAll('#ov2 path.ov2-shape')) { s.dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: 400, clientY: 400})); out[s.dataset.sel] = box.innerText; }
        return out; }, layer);
      const side = async k => { await p.locator(`#ov2 path.ov2-shape[data-sel=${k}]`).dispatchEvent('click'); const t = await p.locator('#ov2 .ov2-side').innerText(); await p.locator(`#ov2 path.ov2-shape[data-sel=${k}]`).dispatchEvent('click'); return t; };
      for (const layer of ['ren', 'demand', 'co2', 'price']) {
        const b = await boxes(layer), gone = Object.keys(b).filter(k => GONE.test(b[k])), label = key + ' ' + layer + ': ' + gone;
        assert.ok(Object.keys(b).length > 40, label); assert.ok(!GONE.test(b.TR) && !GONE.test(b.TN), label + ' (never had figures)');
        if (layer === 'price') { if (key === 'en') { assert.ok(['DK', 'FR', 'LU', 'NO'].every(k => GONE.test(b[k]) || /€/.test(b[k])), label); assert.ok(Object.values(b).every(t => !/has not arrived/.test(t)), label); } else assert.deepEqual(gone, [], label); continue; }
        if (key === 'en') { assert.match(b.DK, GONE, label); assert.ok(gone.every(k => ['DK', 'NO', 'SE', 'FI', 'EE', 'LV', 'LT'].includes(k)), label); }
        if (key === 'gb') assert.deepEqual(gone, ['GB'], label);
        if (key === 'eg') { assert.ok(['FR', 'DE', 'ES', 'IT', 'PL'].every(k => GONE.test(b[k]) && !NONE.test(b[k])), label); assert.ok(!gone.includes('GB'), label); }
        for (const k of gone.slice(0, 3)) assert.match(await side(k), GONE, label + ' panel ' + k);
      }
      assert.deepEqual(errors, []); await p.close();
    }
    { // the map file itself
      const down = {geo: true}, {p, errors} = await open(1200, down, 503, 4);
      await p.waitForTimeout(300); down.geo = false; await ready(p); assert.equal(await p.locator('#overview.lede').isVisible(), false);
      assert.deepEqual(errors, []); await p.close();
    }
    console.log('overview retry ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
