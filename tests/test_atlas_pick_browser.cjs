// A project or a power unit picked on the atlas before the detailed map is ready: the choice stays, and the map goes there when it
// arrives. For the Norwegian and British projects and the US generators. With PICK=uk only that layer.
// Run: ENERGY_TEST_URL=http://127.0.0.1:8766/ node tests/test_atlas_pick_browser.cjs
const assert = require('assert'), {chromium} = require('playwright'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8765/';
const LAYERS = [
  {id: 'norway', on: '#globalProjects', find: '#globalProjectFind', list: 'globalProjectResults', card: '#globalProjectInspector', file: 'data/energy-projects-v1.json', name: r => r.name, at: r => r.points[0], zoom: 9},
  {id: 'uk', on: '#globalUkProjects', find: '#ukProjectFind', list: 'ukProjectResults', card: '#ukProjectInspector', file: 'data/uk-repd-projects-v1.json', name: r => r.name, at: r => r.geometry, zoom: 10},
  {id: 'us', on: '#globalUsGenerators', find: '#usGeneratorFind', list: 'usGeneratorResults', card: '#usGeneratorInspector', file: null, name: r => r.plant, at: r => r.coordinates, zoom: 11}
];
(async () => {
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox']}), wrong = [];
  try {
    for (const L of LAYERS.filter(l => !process.env.PICK || process.env.PICK === l.id)) try {
      const p = await browser.newPage({viewport: {width: 1440, height: 900}}), errors = []; p.on('pageerror', e => errors.push(String(e)));
      let go; const held = new Promise(ok => { go = ok; }); await p.route(/maplibre-gl[^/]*\.js|maplibre-gl@[^/]*\/dist\/.*\.js/, async r => { await held; await r.continue().catch(() => {}); });   // the map waits for us
      await p.goto(base + '?old=1#energyMap', {waitUntil: 'domcontentloaded'}); await p.evaluate(() => { for (const d of document.querySelectorAll('#energyMap details')) d.open = true; });
      const count = () => p.evaluate(id => document.getElementById(id).options.length, L.list); if (!await p.locator(L.on).isChecked()) await p.locator(L.on).check();
      await p.waitForFunction(id => document.getElementById(id).options.length > 1, L.list, {timeout: 45000});
      const file = L.file || `data/eia860m/${await p.locator('#usGeneratorInventory').inputValue()}-v1.json`, rows = (await (await p.request.get(base + file)).json()).rows;
      const id = await p.evaluate(q => document.getElementById(q).options[1].value, L.list), r = rows.find(x => x.id === id); assert.ok(r, 'the first in the list stands in the file');
      await p.locator('#' + L.list).selectOption(id); assert.equal(await p.evaluate(() => !!window.NordlAtlasProjects.getMap()), false, 'the map is not there yet'); go();
      await p.waitForFunction(() => window.NordlAtlasProjects.getMap()?.isStyleLoaded(), null, {timeout: 60000}); await p.waitForTimeout(500);
      assert.equal(await p.locator('#' + L.list).inputValue(), id, 'the choice stays'); assert.ok((await p.locator(L.card).innerText()).includes(L.name(r)), 'the card stays');
      await p.waitForFunction(([q, z]) => { const m = window.NordlAtlasProjects.getMap(), c = m.getCenter(); return Math.abs(c.lng - q[0]) < .05 && Math.abs(c.lat - q[1]) < .05 && m.getZoom() >= z; }, [L.at(r), L.zoom], {timeout: 20000}).catch(() => assert.fail('the map does not go there'));
      await p.locator(L.find).fill('no such place at all'); await p.waitForFunction(q => document.getElementById(q).options.length === 1, L.list); assert.equal(await p.locator('#' + L.list).inputValue(), '', 'a choice outside the filter is not kept'); assert.equal(await count(), 1);
      assert.deepEqual(errors, []); console.log('PASS', L.id); await p.close();
    } catch (e) { wrong.push(L.id); console.log('WRONG', L.id, String(e.message || e).split('\n')[0]); }
  } finally { await browser.close(); }
  assert.deepEqual(wrong, [], 'Error: a choice made before the map is ready is lost'); console.log('PASS a choice made before the atlas map is ready');
})().catch(e => { console.error(e); process.exit(1); });
