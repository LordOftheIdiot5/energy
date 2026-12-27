// The World map in other browser engines: node tests/test_world_map_engines.cjs webkit|firefox|chromium [desktop|phone]
// Run by hand against the public build (ENERGY_TEST_URL); the engine must match the installed Playwright version
// (webkit-2203 and firefox-1490 belong to Playwright 1.55). Every step is tried, and the list says what works and what does not.
const playwright = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', engine = process.argv[2] || 'webkit', phone = process.argv[3] === 'phone', shots = process.env.SHOTS;
const software = { chromium: { args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  firefox: { firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disable-fail-if-major-performance-caveat': true } }, webkit: {} }[engine];
(async () => {
  const browser = await playwright[engine].launch(software); let failed = 0;
  try {
    const p = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1200, height: 800 }, reducedMotion: 'reduce' }), errors = [];
    p.on('pageerror', e => {
      // WebKit words a request that the map itself cancelled (a tile no longer needed) as "due to access control checks"
      if (!(engine === 'webkit' && String(e).includes('due to access control checks'))) errors.push(String(e)); });
    if (process.env.VERBOSE) p.on('console', m => { if (m.type() === 'error') console.log('   console:', m.text().slice(0, 220)); });
    // the tile bucket answers browsers on energy.nordl.dev only
    await p.route('https://tiles.nordl.dev/**', async r => {
      try { const x = await r.fetch(); await r.fulfill({ response: x, headers: { ...x.headers(), 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Length,Content-Range,ETag,Accept-Ranges' } }); } catch { /* the page moved on */ }
    });
    const step = async (name, f) => {
      const t = Date.now();
      try { const x = await f(); console.log(`ok    ${engine} ${name}${x ? ': ' + x : ''} (${Date.now() - t} ms)`); }
      catch (e) { failed++; console.log(`FAIL  ${engine} ${name}: ${String(e.message).split('\n').slice(0, 2).join(' ')}`); if (shots) await p.screenshot({ path: `${shots}/${engine}-fail-${failed}.png` }).catch(() => {}); }
    };
    const until = (f, a, ms = 30000) => p.waitForFunction(f, a, { timeout: ms, polling: 200 });
    const need = (x, why) => { if (!x) throw Error(why); return x; };
    const panel = async open => { if (phone && await p.locator('#wmPanel').isVisible() !== open) { await p.locator('.wm-panel-toggle').click(); await p.waitForTimeout(400); } };
    const set = async (id, on) => { await panel(true); await p.evaluate(() => document.querySelectorAll('.wm-group').forEach(d => { d.open = true; })); await p.locator(`[data-layer=${id}]`).setChecked(on); };
    const drawn = id => until(id => window.__wm.getLayer(id) && window.__wm.queryRenderedFeatures({ layers: [id] }).length > 0, id);
    const jump = v => p.evaluate(v => { window.__wm.jumpTo(v); }, v);

    await step('page and globe', async () => { await p.goto(base + 'map.html', { waitUntil: 'domcontentloaded' }); await until(() => window.__wm && window.__wm.getLayer('models3d') && document.querySelector('[data-reset]'), null, 60000); });
    await step('power lines and plants from tiles', async () => { await drawn('grid'); await drawn('plants'); });
    for (const [id, least] of [['dams', 30000], ['waterworks', 30000], ['wastewater', 60000], ['hydrowaste', 58000], ['refineries', 700], ['magasin', 1500], ['hydrology', 1800]]) {
      await step('layer ' + id, async () => {
        if (id === 'magasin' || id === 'hydrology') await jump({ center: [8, 60.5], zoom: 6 });
        await set(id, true); await drawn(id);
        const n = Number((await p.locator(`[data-layer=${id}] ~ span .wm-n`).innerText()).replace(/,/g, '')); need(n >= least, 'only ' + n);
        if (id !== 'dams') await set(id, false);
        return n + ' sites';
      });
    }
    await step('canals from tiles', async () => { await jump({ center: [5, 52], zoom: 7 }); await set('canals', true); await drawn('canals'); await set('canals', false); });
    await step('plant filter', async () => {
      await jump({ center: [10, 50], zoom: 5 }); await p.evaluate(() => { document.querySelector('[data-type=solar]').click(); });
      await until(() => { const f = window.__wm.queryRenderedFeatures({ layers: ['plants'] }); return f.length && f.every(x => x.properties.type !== 'solar'); });
    });
    await step('search and fly there', async () => {
      await panel(true); await p.locator('#wmFind').fill('Hoover'); await p.locator('#wmHits li[data-i]').first().waitFor({ timeout: 60000 });
      need((await p.locator('#wmHits').innerText()).includes('Dams and river barriers'), 'no dam among the hits');
      await p.locator('#wmHits li[data-i]').first().click(); await until(() => window.__wm.getZoom() > 7);
    });
    await step('3D symbol and its details on a click', async () => {
      await panel(false); await jump({ center: [-114.735, 36.018], zoom: 14.3, pitch: 60 }); await until(() => NordlMap3D.shown.some(s => s.name === 'Hoover'));
      const at = await (await until(() => { const q = window.__wm.project([-114.73501, 36.01819]), f = NordlMap3D.hit({ x: q.x, y: q.y - 20 }); return f && f.properties.name === 'Hoover' && [q.x + window.__wm.getCanvas().getBoundingClientRect().left, q.y - 20 + window.__wm.getCanvas().getBoundingClientRect().top]; })).jsonValue();
      if (shots) await p.screenshot({ path: `${shots}/${engine}-3d.png` });
      await p.mouse.click(at[0], at[1]); await p.locator('#wmInfo h2', { hasText: 'Hoover' }).waitFor({ timeout: 5000 });
      need((await p.locator('#wmInfo .wm-src').innerText()).includes('Global Dam Watch'), 'no source'); await p.locator('#wmInfo .wm-x').click();
    });
    await step('click on a flat dot', async () => {
      await jump({ center: [8, 46.5], zoom: 7, pitch: 0 }); await drawn('dams'); await p.waitForTimeout(800);
      const at = await p.evaluate(() => { const m = window.__wm, w = m.getCanvas().clientWidth, h = m.getCanvas().clientHeight;
        return m.queryRenderedFeatures([[w * .45, h * .3], [w * .75, h * .6]], { layers: ['dams'] }).map(f => m.project(f.geometry.coordinates)).map(q => [q.x + m.getCanvas().getBoundingClientRect().left, q.y + m.getCanvas().getBoundingClientRect().top])[0]; });
      need(at, 'no dam in view'); await p.mouse.click(at[0], at[1]); await p.locator('#wmInfo dl').waitFor({ timeout: 5000 }); await p.locator('#wmInfo .wm-x').click();
    });
    await step('24-hour view', async () => {
      await set('flows', true); await set('price', true); await until(() => window.__wm.getLayer('flows-arrow')); await p.locator('#wmTime').waitFor();
      await p.locator('#wmTime input').evaluate(e => { e.value = 3; e.dispatchEvent(new Event('input', { bubbles: true })); });
      const t = await p.locator('#wmTime b').innerText(); need(t.includes('UTC'), t); await p.locator('[data-latest]').click(); return t;
    });
    await step('credits', async () => { need((await p.locator('.maplibregl-ctrl-attrib-inner').textContent()).includes('Global Dam Watch'), 'missing'); });
    await step('satellite, relief and flat', async () => {
      await panel(false); for (const b of ['satellite', 'relief']) { await p.locator(`[data-base=${b}]`).click(); await until(() => window.__wm.getLayer('hill') && window.__wm.getLayer('dams')); }
      await drawn('dams'); await p.locator('[data-proj=mercator]').click(); need((await p.evaluate(() => window.__wm.getProjection())).type === 'mercator', 'not flat');
    });
    if (shots) await p.screenshot({ path: `${shots}/${engine}-map${phone ? '-phone' : ''}.png` });

    await step('Simulated map opens from its link', async () => { await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await until(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer('sim-dot'), null, 60000); });
    await step('place a data centre', async () => {
      await jump({ center: [10.75, 60.1], zoom: 13.5, pitch: 40 }); await panel(true);
      const b = p.locator('[data-pick="datacentre"]'); if (!await b.isVisible()) await p.locator('#wmSim details', { has: b }).locator('summary').click();
      await b.click(); await p.locator('[data-middle]').click();
      await until(() => NordlSim.items.length === 1 && NordlMap3D.shown.some(s => s.kind === 'datacentre'));
    });
    await step('what it leads to', async () => { await until(() => document.querySelector('.wm-verdict'), null, 40000); return (await p.locator('.wm-verdict').first().innerText()).trim(); });
    await step('check nature and land (European Environment Agency)', async () => {
      const replies = []; p.on('response', r => { if (r.url().includes('discomap.eea.europa.eu')) replies.push(r.status()); });
      await p.evaluate(() => { const b = document.querySelector('[data-nature]'); b.closest('details').open = true; b.click(); });
      const line = () => p.evaluate(() => { const d = document.querySelector('[data-row="nature"] summary'); return d ? d.textContent : ''; });
      await until(() => { const d = document.querySelector('[data-row="nature"] summary'); return d && !d.textContent.includes('Checking') && !document.querySelector('[data-nature]'); }, null, 60000);
      const t = `${await line()} (replies: ${replies.join(' ') || 'none'})`; need(!t.includes('Not checked'), t); return t;
    });
    await step('back to the real map', async () => { await panel(false); await p.locator('[data-mode="real"]').click(); need(!await p.evaluate(() => NordlSim.on), 'still simulated'); });
    await step('no page errors', async () => { need(!errors.length, [...new Set(errors)].join(' | ')); });
  } finally { await browser.close(); }
  console.log(`${engine}: ${failed ? failed + ' steps failed' : 'every step works'}`); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
