// 3D symbols on the World map: the right symbol on real sites of our own layers. Needs no tiles. Uses the public build (ENERGY_TEST_URL).
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
// layer, symbol, and how to pick a site from the layer's own data
const CASES = [
  ['dc', 'datacentre', () => true], ['nacei', 'lng', p => /import|export/i.test(p.kind)], ['nacei', 'gasplant', p => /processing/i.test(p.kind)],
  ['waterworks', 'waterworks', () => true], ['wastewater', 'wastewater', () => true], ['desalination', 'desalination', () => true], ['pumping', 'pumping', () => true],
  ['nvestations', 'hydro', p => p.mw > 100], ['hydrology', 'gauge', () => true],
  ['uk', 'battery', p => p.kind === 'Battery' && p.status === 'Operational'], ['uk', 'offshore', p => p.kind === 'Wind Offshore' && p.status === 'Operational'],
  ['uk', 'hydrogen', p => p.kind === 'Hydrogen' && p.status === 'Awaiting Construction'], ['uk', 'tidal', p => p.kind === 'Tidal Stream' && !/Refused|Withdrawn|Abandoned|Expired|Decommissioned/.test(p.status)],
  ['uk', 'bio', p => /^Biomass \(ded/.test(p.kind) && p.status === 'Operational'], ['us', 'coal', p => /coal/i.test(p.kind)], ['us', 'gas', p => /natural gas.*combined cycle/i.test(p.kind) && p.name === 'West County Energy Center'], ['us', 'geothermal', p => /geothermal/i.test(p.kind)],
];
(async () => {
  // one browser per group: several software-drawn globes in one browser stall each other
  const open = () => chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const run = async (cases, width) => {
    const browser = await open();
    try {
    const p = await browser.newPage({ viewport: { width, height: width < 760 ? 800 : 640 } }), errors = []; p.on('pageerror', e => errors.push(String(e)));
    let layer = null, sites = {};
    for (const [id, kind, pick] of cases) {
      if (id !== layer) {
        await p.goto(base + 'map.html?show=' + id, { waitUntil: 'domcontentloaded' }); layer = id;
        await p.waitForFunction(l => window.__wm && window.__wm.getLayer && window.__wm.getLayer(l) && window.__wm.getLayer('models3d'), id, { timeout: 60000 });
        // every site of this layer in one go: asking the map for its whole data again is slow
        sites = await p.evaluate(async ([l, want]) => { const all = (await window.__wm.getSource(l).getData()).features.filter(x => x.geometry.type === 'Point');
          return Object.fromEntries(want.map(([k, fn]) => { const pick = eval(fn), f = all.find(x => pick(x.properties)); return [k, f && f.geometry.coordinates]; })); },
        [id, cases.filter(c => c[0] === id).map(c => [c[1], '(' + c[2] + ')'])]);
      }
      const at = sites[kind];
      assert.ok(at, `${id} has a site for ${kind}`);
      await p.evaluate(c => { window.__wm.jumpTo({ center: c, zoom: 14.6, pitch: 58, bearing: -20 }); }, at);
      await p.waitForFunction(([k, c]) => NordlMap3D.shown.some(s => s.kind === k && Math.abs(s.lon - c[0]) < .01 && Math.abs(s.lat - c[1]) < .01), [kind, at], { timeout: 30000 });
      if (kind === 'hydrogen') assert.ok(await p.evaluate(() => NordlMap3D.shown.filter(s => s.kind === 'hydrogen').every(s => s.faded)), 'a project that is not running is see-through');
      if (kind === 'battery') await p.waitForFunction(c => { const q = window.__wm.project(c); return !!NordlMap3D.hit({ x: q.x, y: q.y - 6 }); }, at, { timeout: 20000 });
      if (shots) { await p.waitForTimeout(1500); await p.screenshot({ path: `${shots}/map_${kind}_${width}.png` }); }
    }
    assert.deepEqual(errors, []); await p.close();
    console.log('PASS ' + cases.map(c => c[1]).join(' ') + ' ' + width);
    } finally { await browser.close(); }
  };
  const dropped = async () => {
    const browser = await open();
    try {
    const p = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await p.goto(base + 'map.html?show=uk', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.__wm && window.__wm.getLayer && window.__wm.getLayer('uk') && window.__wm.getLayer('models3d'), null, { timeout: 60000 });
    const at = await p.evaluate(async () => { const all = (await window.__wm.getSource('uk').getData()).features, bad = x => /Refused|Withdrawn|Abandoned|Expired/.test(x.properties.status);
      const f = all.find(x => bad(x) && !all.some(y => !bad(y) && Math.abs(y.geometry.coordinates[0] - x.geometry.coordinates[0]) < .12 && Math.abs(y.geometry.coordinates[1] - x.geometry.coordinates[1]) < .08)); return f && f.geometry.coordinates; });
    assert.ok(at); await p.evaluate(c => { window.__wm.jumpTo({ center: c, zoom: 14 }); }, at);
    await p.waitForFunction(() => window.__wm.queryRenderedFeatures({ layers: ['uk'] }).length > 0, null, { timeout: 20000 }); await p.waitForTimeout(1500);
    assert.equal(await p.evaluate(() => NordlMap3D.shown.length), 0, 'a refused project gets no symbol'); console.log('PASS no symbol for a refused project');
    } finally { await browser.close(); }
  };
  const by = (...l) => CASES.filter(c => l.includes(c[0]));
  const jobs = [() => run(by('dc', 'nacei', 'desalination'), 1000), () => run(by('waterworks', 'wastewater', 'pumping'), 1000), () => run(by('nvestations', 'hydrology', 'us'), 1000),
    () => run(by('uk'), 1000), () => run(by('dc'), 390), dropped];
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); }));   // three at a time
})().catch(e => { console.error(e); process.exitCode = 1; });
