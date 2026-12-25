// A project picked on the atlas before the detailed map is ready: the choice stays, and the map goes there when it arrives.
// Run: ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_atlas_pick_browser.cjs
const assert = require('assert'), {chromium} = require('playwright'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8765/';
(async () => {
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox']});
  try {
    const p = await browser.newPage({viewport: {width: 1440, height: 900}}), errors = []; p.on('pageerror', e => errors.push(String(e)));
    let let_go; const held = new Promise(ok => { let_go = ok; }); await p.route(/maplibre-gl[^/]*\.js|maplibre-gl@[^/]*\/dist\/.*\.js/, async r => { await held; await r.continue(); });   // the map waits for us
    await p.goto(base + '#energyMap', {waitUntil: 'domcontentloaded'}); const r = (await (await p.request.get(base + 'data/energy-projects-v1.json')).json()).rows[0];
    await p.locator('#globalProjects').check(); await p.waitForFunction(() => document.getElementById('globalProjectResults').options.length > 1, null, {timeout: 45000}); await p.getByText('Project filters', {exact: true}).click();
    await p.locator('#globalProjectFind').fill(r.id); await p.waitForFunction(() => document.getElementById('globalProjectResults').options.length === 2); await p.locator('#globalProjectResults').selectOption(r.id);
    assert.equal(await p.evaluate(() => !!window.NordlAtlasProjects.getMap()), false, 'the map is not there yet'); let_go();
    await p.waitForFunction(() => window.NordlAtlasProjects.getMap()?.getLayer('nordl-project-point'), null, {timeout: 60000});
    assert.equal(await p.locator('#globalProjectResults').inputValue(), r.id, 'the choice stays'); assert.ok((await p.locator('#globalProjectInspector').innerText()).includes(r.name));
    await p.waitForFunction(q => { const m = window.NordlAtlasProjects.getMap(), c = m.getCenter(); return Math.abs(c.lng - q[0]) < .05 && Math.abs(c.lat - q[1]) < .05 && m.getZoom() >= 9; }, r.points[0], {timeout: 30000});
    await p.locator('#globalProjectFind').fill('no such project'); assert.equal(await p.locator('#globalProjectResults').inputValue(), ''); assert.equal(await p.locator('#globalProjectInspector').isVisible(), false);
    assert.deepEqual(errors, []); console.log('PASS a project picked before the atlas map is ready');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
