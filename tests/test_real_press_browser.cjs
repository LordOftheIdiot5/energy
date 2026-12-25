// Real things on the Simulated map: a press at the instant the map swaps its data, and plans saved with a number of circuits that has been corrected since.
// ENERGY_TEST_URL: the built site; SHOTS: a folder for pictures; WIDTH: only that width
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, SPOT = [22.273, 62.9162];      // on the line Seinäjoki–Tuovila, Finland
async function run(width, height) {
  let said_ = () => []; const phone = width < 760, browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e.message))); said_ = () => errors;
    const start = async () => { await p.goto(base + 'map.html?map=simulated', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.NordlSim && NordlSim.on && window.__wm && window.__wm.getLayer && window.__wm.getLayer('real-here-line'), null, { timeout: 60000 }); };
    const click = s => p.locator(s).first().evaluate(b => b.click()), shot = async n => { if (shots) { await p.waitForTimeout(600); await p.screenshot({ path: `${shots}/press_${n}_${width}.png` }); } }, menu = async () => { if (phone && !await p.locator('#wmPanel').isVisible()) await p.locator('.wm-panel-toggle').click(); };
    const wide = () => p.evaluate(() => [...document.querySelectorAll('#wmPanel *, #wmInfo *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).length);
    await start(); await menu(); await click('[data-real="show"]'); await p.waitForFunction(() => NordlReal.all, null, { timeout: 30000 }); if (phone) await p.locator('.wm-panel-toggle').click();

    // 1. the press. MapLibre's own error, for as long as told from the moment of the press
    const aim = async at => { await p.evaluate(at => { window.__wm.jumpTo({ center: at, zoom: 11, pitch: 0 }); }, at); await p.waitForFunction(at => { const m = window.__wm; if (m.isMoving() || !NordlReal.view) return false; const h = NordlReal.hit(m.project(at)); return at[0] < 22 ? !h : !!h; }, at, { timeout: 30000 }); return p.evaluate(at => { const q = window.__wm.project(at), r = window.__wm.getCanvas().getBoundingClientRect(); return [q.x + r.left, q.y + r.top]; }, at); };
    await p.evaluate(() => { const m = window.__wm, ask = m.queryRenderedFeatures.bind(m); window.swap = { ms: 0, until: 0, asked: 0 };
      m.queryRenderedFeatures = (g, o) => { const l = (o && o.layers) || (g && g.layers) || []; if (l.some(x => x.startsWith('real-here')) && performance.now() < window.swap.until) { window.swap.asked++; throw new Error('feature index out of bounds'); } return ask(g, o); };
      m.getCanvasContainer().addEventListener('click', () => { window.swap.until = performance.now() + window.swap.ms; if (window.swap.push) { const k = window.swap.push; window.swap.push = 0; setTimeout(() => m.panBy([k, 0], { duration: 0 }), 20); } }, true); });
    const pressing = async (q, ms, push = 0, opens = false) => { await p.evaluate(([ms, push]) => { Object.assign(window.swap, { ms, push, asked: 0 }); const h = document.querySelector('#wmInfo h2'); if (h) h.textContent = ''; }, [ms, push]); await (phone ? p.touchscreen.tap(...q) : p.mouse.click(...q)); if (opens) await p.waitForFunction(() => window.swap.asked > 0 && !document.querySelector('#wmInfo').hidden && document.querySelector('#wmInfo h2').textContent, null, { timeout: 10000 }).catch(() => {}); else await p.waitForTimeout(700); return p.evaluate(() => [window.swap.asked, document.querySelector('#wmInfo').hidden ? '' : document.querySelector('#wmInfo h2').textContent]); };
    const q = await aim(SPOT); let [asked, card] = await pressing(q, 100, 0, true); assert.ok(asked > 0, 'the swap was hit'); assert.match(card, /^400 kV line/, 'the press opens the card, although the map swapped its data just then'); await shot('opened');
    await aim(SPOT); [asked, card] = await pressing(await aim(SPOT), 100, 200, true); assert.ok(asked > 0); assert.match(card, /^400 kV line/, 'the place that was pressed, not the old point on the screen');
    // on empty map: the open card closes, also when the swap lasts; it does not go on asking
    [asked, card] = await pressing(await aim([21.2, 62.3]), 100); assert.equal(card, '', 'empty map closes the card'); [asked, card] = await pressing(await aim(SPOT), 5000); const after = asked; await p.waitForTimeout(300); assert.deepEqual([card, await p.evaluate(() => window.swap.asked) - after], ['', 0], 'given up after a while'); await p.evaluate(() => { window.swap.until = 0; });
    assert.deepEqual(errors, []);

    // 2. a plan saved before the correction: said, never changed by itself, taken over with a button, and undone
    const line = await p.evaluate(at => { const t = NordlReal.all.line.find(x => x.kv === 400 && NordlFind.off(x.path, ...at) < .05), l = NordlReal.copy(t); delete l.real.was.shared; l.circuits = l.real.was.circuits = 2; return { id: 1, ...l }; }, SPOT);
    const own = { ...line, circuits: 3 }, plan = l => JSON.stringify({ schemaVersion: 2, items: [], links: [l] });
    await p.evaluate(t => NordlSim.read(t), plan(line)); await p.waitForFunction(() => document.querySelector('[data-correct]'), null, { timeout: 30000 }); await menu();
    const said = () => p.locator('[data-here]').innerText(), circuits = () => p.evaluate(() => { const l = NordlSim.links[0]; return [l.circuits, l.real.was.circuits, (l.real.was.shared || { kvs: [] }).kvs.join()]; });
    assert.match(await said(), /in your plan: the map has a corrected number for this line, 1 instead of 2\. The other circuits on the same masts run at 110 kV/); assert.match(await p.locator('#wmStatus').textContent(), /corrected number for a line in your plan/); assert.deepEqual(await circuits(), [2, 2, ''], 'not changed by itself'); assert.equal(await wide(), 0); await shot('corrected');
    await start(); await p.waitForFunction(() => document.querySelector('[data-correct]'), null, { timeout: 30000 }); assert.deepEqual(await circuits(), [2, 2, ''], 'nor when the page is opened again'); await menu();
    await click('[data-go="L1"]'); assert.match(await p.locator('#wmInfo').innerText(), /Corrected on the map\s+1 circuit at 400 kV instead of 2\. You can take it over under Build/); assert.equal(await wide(), 0); await shot('card'); await click('#wmInfo .wm-x'); await menu();
    await p.locator('[data-correct]').focus(); await p.keyboard.press('Enter'); assert.deepEqual(await circuits(), [1, 1, '110']); assert.equal(await p.locator('[data-correct]').count(), 0); assert.equal(await p.evaluate(() => NordlSim.changes()[0].state), 'same');
    await click('[data-act="undo"]'); assert.deepEqual(await circuits(), [2, 2, '']); await p.waitForFunction(() => document.querySelector('[data-correct]'));
    await p.evaluate(t => NordlSim.read(t), plan(own)); await p.waitForFunction(() => document.querySelector('[data-correct]')); await click('[data-correct]'); assert.deepEqual(await circuits(), [3, 1, '110'], 'a number the visitor typed stays');
    assert.deepEqual(errors, []); console.log('PASS press and corrected lines', width);
  } catch (e) { console.error(width, JSON.stringify(said_()), await browser.contexts()[0].pages()[0].locator('[data-here]').innerText().then(x => x.slice(0, 200), String)); throw e; } finally { await browser.close(); }
}
(async () => { for (const [w, h] of [[1200, 760], [390, 844]]) if (!process.env.WIDTH || +process.env.WIDTH === w) await run(w, h); })().catch(e => { console.error(e); process.exit(1); });
