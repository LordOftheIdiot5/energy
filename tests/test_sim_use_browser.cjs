// "Real power near here" on the building map: what a country uses. Statnett's Swedish figure is wrong and is never shown; the estimate says that it is one.
// Uses the public build (ENERGY_TEST_URL); energy.json gets made-up figures here.
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS, now = new Date().toISOString();
const GRID = { source: 'Statnett driftsdata', sourceUrl: 'https://driftsdata.statnett.no/', checkedAt: now, since: { NO: now, SE: now }, byCountry: { NO: { hydro: 15000, wind: 1000, consumption: 16170 }, SE: { hydro: 12000, nuclear: 6000, consumption: 20496 } } };
const FLOWS = [{ from: 'SE4', to: 'DK2', mw: 4500 }, { from: 'NO4', to: 'SE1', mw: 520 }, { from: 'SE1', to: 'SE2', mw: 3000 }];
let held; const energy = async () => { for (let n = 0; !held; n++) try { held = await (await fetch(base + 'data/energy.json')).json(); } catch (e) { if (n > 4) throw e; await new Promise(d => setTimeout(d, 1000)); } return held; };
async function run(width, height) {
  const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const say = async (at, more) => {
      const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
      const file = await energy(); await p.route('**/data/energy.json*', r => r.fulfill({ json: { ...file, grid: { ...GRID, flows: FLOWS, ...more } } }));
      await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('sim-dot'), null, { timeout: 60000 });
      await p.evaluate(([lon, lat]) => { NordlSim.read(JSON.stringify({ schemaVersion: 1, items: [{ id: 3, kind: 'datacentre', name: 'Hall', lon, lat, size: 100, turn: 0 }], links: [] })); document.querySelector('[data-go="3"]').click(); }, at);
      const line = p.locator('[data-find] p').filter({ hasText: 'now makes' }); await line.waitFor({ state: 'attached', timeout: 60000 }); const text = await line.evaluate(e => e.textContent);
      if (shots) { await line.evaluate(e => { for (let d = e.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; e.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/use-${at[0] > 12 ? 'se' : 'no'}${more ? '-unknown' : ''}-${width}.png` }); }
      const wide = await line.evaluate(e => e.scrollWidth - e.clientWidth); assert.ok(wide <= 1, 'the line fits'); assert.deepEqual(errors, []); await c.close(); return text;
    };
    const se = await say([17.6, 59.6]); assert.match(se, /Sweden now makes 18,000 MW, .*and uses about 14,000 MW Estimated\. 100 MW is about 0\.7% of that use\. We worked it out.*Give or take 900 MW/); assert.doesNotMatch(se, /20,496|NaN|null|undefined/);
    const no = await say([10.4, 59.9]); assert.match(no, /Norway now makes 16,000 MW, .*and uses 16,170 MW\. 100 MW is 0\.62% of that use\./); assert.doesNotMatch(no, /Estimated/);
    const none = await say([17.6, 59.6], { flowsUnconfirmed: [{ areas: ['SE4', 'PL'], mw: 300 }] }); assert.match(none, /What it uses is not known now\./); assert.doesNotMatch(none, /20,496|of that use|NaN|null|undefined/);
    console.log('PASS what a country uses', width);
  } finally { await browser.close(); }
}
(async () => { for (const [w, h] of (process.env.WIDTH ? [[+process.env.WIDTH, 844]] : [[1200, 900], [390, 844]])) await run(w, h); })().catch(e => { console.error(e.message, e.stack); process.exit(1); });
