// "Demand" on the Overview is what a country uses, never what it makes. Great Britain's source gives no use: "not known", made is shown as made, and no total
// or list counts it. Sweden from Statnett alone is an estimate and says so. Figures are made here, relative to the real clock.
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, HOUR = 3600e3;
const top = Math.floor(Date.now() / HOUR) * HOUR, hour = n => new Date(top - n * HOUR).toISOString().slice(0, 19) + 'Z', ago = h => new Date(Date.now() - h * HOUR).toISOString();
(async () => {
  const files = {}; for (const f of ['energy.json', 'europe-grid-v1.json', 'gb-fuel-mix-v1.json']) for (let n = 0; !files[f]; n++) try { files[f] = await (await fetch(new URL('data/' + f, base))).json(); } catch (e) { if (n > 4) throw e; await new Promise(d => setTimeout(d, 1000)); }
  const eu = files['europe-grid-v1.json'], en = files['energy.json'], F = eu.hourlyFields;
  const land = (name, load, mix) => ({ name, ecCode: name, groupsReported: Object.keys(mix), fetchedAt: hour(0), latest: { timeUtc: hour(1), loadMw: load, netImportMw: 0, renewableShareOfLoadPct: null, mixMw: mix, missingSeries: [] },
    hourly: Array.from({ length: 24 }, (_, i) => [hour(24 - i)].concat(F.map(f => f === 'loadMw' ? load : mix[f.slice(0, -2)] ?? null))) });
  const eg = { ...eu, backup: undefined, flows: {}, countries: { DE: land('Germany', 45000, { windOnshore: 20000, gas: 20000 }), FR: land('France', 50000, { nuclear: 55000 }), IT: land('Italy', null, { gas: 26000 }) } };
  const gb = { ...files['gb-fuel-mix-v1.json'], rows: Array.from({ length: 48 }, (_, i) => ({ startUtc: new Date(top - (48 - i) * HOUR / 2).toISOString(), fuels: { WIND: 20000, CCGT: 10000, INTFR: 3000 } })) };
  const grid = { ...en.grid, checkedAt: ago(.05), since: { SE: ago(.1) }, denmark: undefined, flowsUnconfirmed: undefined, byCountry: { SE: { hydro: 12000, nuclear: 6000, consumption: 20496 } }, flows: [{ from: 'SE4', to: 'DK2', mw: 4500 }, { from: 'NO4', to: 'SE1', mw: 500 }] };
  const cases = { estimated: grid, unknown: { ...grid, flowsUnconfirmed: [{ areas: ['SE4', 'PL'], mw: 300 }] } }, browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const width of [1200, 390]) for (const [name, g] of Object.entries(cases)) {
      const p = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), errors = [], label = `${width} ${name}`, est = name === 'estimated'; p.on('pageerror', e => errors.push(String(e)));
      for (const [f, json] of [['energy', { ...en, grid: g }], ['europe-grid-v1', eg], ['gb-fuel-mix-v1', gb]]) await p.route(`**/data/${f}.json*`, r => r.fulfill({ json }));
      await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await p.locator('#ov2 .ov2-svg').waitFor({ timeout: 60000 });
      // the page draws itself again with each file that comes, and a press in that very moment is lost: all files first
      await p.waitForLoadState('networkidle'); await p.locator('#ov2 [data-layer=demand]').click(); await p.waitForFunction(() => document.querySelector('#ov2 [data-layer=demand]').getAttribute('aria-pressed') === 'true', null, { timeout: 10000 }).catch(() => { throw Error(label + ': the press on Demand was lost'); });
      const flat = s => s.replace(/\s+/g, ' '), all = async () => flat(await p.locator('#ov2').innerText());
      const tip = async k => flat(await p.evaluate(k => { document.querySelector(`#ov2 .ov2-shape[data-sel=${k}]`).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300 })); return document.querySelector('#ov2 .ov2-tip').innerText; }, k));
      await p.waitForFunction(() => /not known for/.test(document.querySelector('#ov2 .ov2-kpis').innerText), null, { timeout: 30000 });
      // 45 + 50 GW, and 14 GW for Sweden when it can be worked out; never Great Britain's 30 GW or Italy's 26 GW of generation
      const total = est ? '109.0' : '95.0', count = est ? 3 : 2, left = est ? /not known for (Great Britain and Italy|Italy and Great Britain)/ : /not known for [A-Z][^;]*Sweden|not known for Sweden/, k = flat(await p.locator('#ov2 .ov2-kpis').innerText());
      assert.match(k, new RegExp(`Demand ${total.replace('.', '\\.')} ?GW ${count} of \\d+ countries reporting; `), `${label}: ${k}`); assert.match(k, left, `${label}: ${k}`);
      assert.match(await all(), new RegExp(`${total.replace('.', '\\.')} GW total of ${count} countries; not known for`), `${label}: ${await all()}`);
      const list = flat(await p.locator('#ov2 .ov2-row').allInnerTexts().then(a => a.join(' | '))); assert.match(list, /France 50\.0 GW/, label); assert.doesNotMatch(list, /Great Britain|Italy/, label); if (est) assert.match(list, /Sweden \(est\.\) 14\.0 GW/, `${label}: ${list}`);
      if (shots) await p.screenshot({ path: `${shots}/use-overview-${name}-${width}.png`, fullPage: true });
      let t = await tip('GB'); assert.match(t, /What it uses is not known.*Demand not known.*Made 30\.0 GW/, `${label}: ${t}`); t = await tip('DE'); assert.match(t, /Demand 45\.0 GW/, label); assert.doesNotMatch(t, /Made|est\.\) 45/, label);
      t = await tip('SE'); assert.match(t, est ? /Demand \(est\.\) 14\.0 GW/ : /Demand not known.*Made 18\.0 GW/, `${label}: ${t}`); assert.doesNotMatch(t, /20\.5/, label);
      // the panel of a chosen country says the same
      await p.locator('#ov2 .ov2-shape[data-sel=GB]').dispatchEvent('click'); await p.waitForFunction(() => /SELECTED/.test(document.querySelector('#ov2').innerText)); t = await all(); assert.match(t, /Demand not known Made 30\.0 GW/, label);
      await p.locator('#ov2 .ov2-shape[data-sel=SE]').dispatchEvent('click'); await p.waitForFunction(() => /SELECTED[\s\S]{0,60}Sweden/.test(document.querySelector('#ov2').innerText)); t = await all(); assert.match(t, est ? /Demand \(est\.\) 14\.0 GW/ : /Demand not known Made 18\.0 GW/, label);
      // an earlier hour
      await p.locator('#ov2-hour').evaluate(n => { n.value = 9; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); });
      t = await tip('GB'); assert.match(t, /Demand not known.*Made 30\.0 GW/, `${label}, earlier: ${t}`); assert.match(await tip('DE'), /Demand 45\.0 GW/, label);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ': no scrolling sideways'); assert.deepEqual(errors, [], label); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.close();
    }
    // The file of the other countries does not come: Great Britain's own figures did, now and at a chosen hour, on the map and in the panel
    for (const width of [1200, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), errors = [], label = `${width} lost`; p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({ status: 404, body: '' })); for (const [f, json] of [['energy', { ...en, grid }], ['gb-fuel-mix-v1', gb]]) await p.route(`**/data/${f}.json*`, r => r.fulfill({ json }));
      await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await p.locator('#ov2 .ov2-svg').waitFor({ timeout: 60000 }); await p.locator('#ov2 .ov2-loadnote').waitFor({ timeout: 60000 }); await p.locator('#ov2 [data-layer=demand]').click();
      const flat = s => s.replace(/\s+/g, ' '), GONE = /could not be loaded/i, tip = async k => flat(await p.evaluate(k => { document.querySelector(`#ov2 .ov2-shape[data-sel=${k}]`).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 300 })); return document.querySelector('#ov2 .ov2-tip').innerText; }, k));
      const look = async when => { const side = async () => flat(await p.locator('#ov2 .ov2-side').innerText());
        for (const t of [await tip('GB'), await side()]) { assert.match(t, /Demand not known.*Made 30\.0 GW/, `${label} ${when}: ${t}`); assert.doesNotMatch(t, GONE, `${label} ${when}: ${t}`); } assert.match(await tip('FR'), GONE, `${label} ${when}`); };
      await p.locator('#ov2 .ov2-shape[data-sel=GB]').dispatchEvent('click'); await p.waitForFunction(() => /SELECTED/.test(document.querySelector('#ov2 .ov2-side').innerText)); await look('now');
      await p.locator('#ov2-hour').evaluate(n => { n.value = 3; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForFunction(() => /SELECTED · .*UTC/.test(document.querySelector('#ov2 .ov2-side').innerText)); await look('at an hour');
      assert.deepEqual(errors, [], label); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.close();
    }
    console.log('PASS use on the Overview: never what is made, and who is left out');
  } finally { await browser.close(); }
})().catch(e => { console.error(e.message, e.stack); process.exit(1); });
