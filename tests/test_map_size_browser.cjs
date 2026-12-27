// Infrastructure map: the drawn map is always as high as the room it has. On a phone the list and the details take half of the map; when one closes and the
// other opens almost at once, the map could keep its full height behind the list. Run against the public build with ENERGY_TEST_URL.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const width of [390, 1200]) {
      const phone = width < 760, p = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      await p.goto(base + 'map.html?layers=price#map=4/55/12', { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => window.__wm && window.__wm.getLayer('price') && document.querySelector('[data-reset]'), null, { timeout: 60000 });
      const size = () => p.evaluate(() => { const m = window.__wm, b = m.getContainer(), middle = m.project(m.getCenter()); return { drawn: m.getCanvas().clientHeight, room: b.clientHeight, middle: Math.round(middle.y) }; });
      // wait until it is right, and then that it stays so; a map that keeps the wrong size is named with its numbers
      const right = async (room, why) => { await p.waitForFunction(h => { const m = window.__wm; return m.getCanvas().clientHeight === h && m.getContainer().clientHeight === h; }, room, { timeout: 10000 }).catch(() => {});
        await p.waitForTimeout(300); const s = await size(); assert.deepEqual([s.drawn, s.room], [room, room], `${why}, ${width}: ${JSON.stringify(s)}`); assert.ok(Math.abs(s.middle - room / 2) <= 1, `${why}, ${width}: the middle of the map is in the middle of its room ${JSON.stringify(s)}`); };
      const full = 900 - await p.evaluate(() => document.querySelector('.nl-top').offsetHeight), half = phone ? full / 2 : full,      // the map stands under the top menu
        toggle = () => p.evaluate(() => document.querySelector('.wm-panel-toggle').click());
      await right(full, 'at the start');
      for (let k = 0; k < 2; k++) { await toggle(); await right(phone && k === 0 ? half : full, 'the list ' + (k ? 'closes' : 'opens')); }
      // The map library sizes the map again a moment after a change, with the room it finds then. Here that moment falls between the details closing and the
      // list opening. The browser reports only what is different in the next frame: the room is half again, as before, so nobody tells the map.
      await p.evaluate(() => { document.body.classList.add('wm-detail'); }); await right(half, 'the details are open');
      await p.evaluate(() => { document.body.classList.remove('wm-detail'); window.__wm.resize(); document.body.classList.add('wm-open'); });
      await right(half, 'the details close and the list opens almost at once'); if (shots) await p.screenshot({ path: `${shots}/size-${width}.png` });
      // and the other way round: the list closes while the map was told of the half
      await p.evaluate(() => { document.body.classList.remove('wm-open'); }); await right(full, 'the list is closed');
      await p.evaluate(() => { document.body.classList.add('wm-open'); window.__wm.resize(); document.body.classList.remove('wm-open'); }); await right(full, 'the list opens and closes almost at once');
      // it settles: the map is not sized again and again
      const again = await p.evaluate(() => new Promise(done => { let n = 0; const f = () => n++; window.__wm.on('resize', f); setTimeout(() => { window.__wm.off('resize', f); done(n); }, 700); })); assert.equal(again, 0, 'the map is at rest');
      assert.deepEqual(errors, []); await p.close();
    }
    console.log('Map size: as high as its room after every opening and closing, also when they follow each other at once');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
