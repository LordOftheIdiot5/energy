// No number on the map without its unit and what it is; price areas with their own price; numbers on the flows; what is known of countries with
// figures missing; and room for everything on screens from a phone to 2560 px.
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/';
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); let n = 0; const ok = t => { n++; console.log('ok', t); };
  // every text the map draws is kept, so that the test can read the map
  const spy = () => { window.TEXTS = new Set(); const old = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { window.TEXTS.add(t); return old.call(this, t, ...a); }; };
  try {
    for (const [w, h] of [[1440, 900], [1920, 1000], [2560, 1300], [390, 844]]) {
      const p = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(e.message)); await p.addInitScript(spy);
      await p.goto(base + 'index.html', { waitUntil: 'domcontentloaded' }); await p.locator('.nl-m-views [data-map=prices]').waitFor({ timeout: 60000 }); await p.locator('.nl-m-figs .nl-m-num').first().waitFor({ timeout: 60000 });
      const text = q => p.locator(q).innerText(), views = await p.locator('.nl-m-views [data-map]').evaluateAll(a => a.map(b => b.dataset.map)); assert.equal(views.length, 11);
      for (const v of views) {
        await p.locator(`.nl-m-views [data-map=${v}]`).click(); await p.waitForTimeout(300); const at = `${v} ${w}`, colours = await p.locator('.nl-m-ramp').count(), flows = await p.evaluate(() => document.querySelector('.nl-m-ly input[value=flows]').checked);
        if (colours) { assert.ok((await text('.nl-m-means')).length > 20, at + ': the figure is explained'); assert.match(await text('.nl-m-nums'), /In the countries: |Colours: |On the lines: /, at); }
        if (flows && v !== 'world' && await p.locator('.nl-m-nums').count()) assert.match(await text('.nl-m-nums'), v === 'flows' ? /in GW or MW/ : /largest flows only|In the countries/, at);
        const box = await p.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(), s = r('.nl-m-stage'), t = r('.nl-m-h1'), k = r('.nl-m-key'), b = r('.nl-m-views:not([data-row=places])'); return { top: t.top - s.top, key: b.top - k.bottom, mid: (b.left + b.right) / 2 / innerWidth, over: document.documentElement.scrollWidth - innerWidth }; });
        assert.ok(box.over <= 0, at + ': no sideways scroll'); assert.ok(box.top >= 0, at + ': the headline is inside the map area ' + JSON.stringify(box));
        if (w > 1300) { assert.ok(box.key >= -1, at + ': the text ends above the buttons ' + JSON.stringify(box)); assert.ok(Math.abs(box.mid - .53) < .01, at + ': the buttons are under the map ' + JSON.stringify(box)); }
      }
      ok(`each of the 11 views says what its numbers are ${w}`);
      await p.locator('.nl-m-views [data-map=prices]').click(); assert.match(await text('.nl-m-means'), /Market price this hour, euro per MWh\. €100 per MWh is 10 cents per kWh\. Without tax and grid fees\./);
      const list = p.locator('.nl-m-card select'), card = () => text('.nl-m-card');
      if (await p.evaluate(() => /per MWh, /.test(document.querySelector('.nl-m-figs').innerText))) {   // there are prices for this hour
        assert.match(await text('.nl-m-ramp'), /per MWh/); await p.evaluate(() => TEXTS.clear()); await list.selectOption('NO'); await p.waitForTimeout(500);
        const zones = await p.locator('.nl-m-card dl').first().locator('dd').allInnerTexts(), seen = await p.evaluate(() => [...TEXTS]);
        if (/Price in each zone/.test(await card())) { assert.equal(zones.length, 5, 'the five areas of Norway'); assert.match(await card(), /per MWh is .+ cents per kWh/); assert.ok(zones.filter(z => seen.includes(z)).length >= 2 || seen.some(t => t.startsWith('average €')), 'areas or average: ' + seen.join(' | ')); }
      }
      ok(`price areas ${w}`);
      await p.locator('.nl-m-views [data-map=flows]').click();
      for (const k of ['GB', 'UA', 'TR']) { await list.selectOption(k); assert.match(await card(), /Missing now: .*Our sources have no figures? for that/, k); }
      await p.evaluate(() => TEXTS.clear()); await list.selectOption('GB'); await p.waitForTimeout(500); const rows = await p.locator('.nl-m-card dl dd').allInnerTexts(), all = await p.evaluate(() => [...TEXTS]);
      if (rows.length) assert.ok(rows.some(r => all.includes(r.replace(String.fromCharCode(160), ' '))), `the numbers of Great Britain stand on the map: ${rows} / ${all}`);
      ok(`Great Britain, Ukraine and Turkey ${w}`); assert.deepEqual(errors, []); await p.close();
    }
    for (const w of [1300, 1440, 1700, 2560]) {   // the globe stands beside the text, never under it
      const p = await browser.newPage({ viewport: { width: w, height: w > 2000 ? 1300 : 900 }, reducedMotion: 'reduce' }); await p.goto(base + 'energy-map.html?region=world', { waitUntil: 'domcontentloaded' }); await p.locator('.nl-m-figs .nl-m-num').first().waitFor({ timeout: 60000 }); await p.waitForTimeout(800);
      const [left, right] = await p.evaluate(() => { const c = NordlEnergyMap.frame.map.report().globe; return [c[0] - c[2], document.querySelector('.nl-m-say').getBoundingClientRect().right]; }); assert.ok(left > right, `${w}: globe from ${left}, text to ${right}`); await p.close();
    } ok('the globe does not lie under the text');
    console.log(`PASS ${n} checks of what the map says`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
