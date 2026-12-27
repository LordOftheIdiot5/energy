// Gas storage map: no label covers another or another country's point; a country without room for its label is a dot that can be read. Run against the public build with ENERGY_TEST_URL.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { gasLayout } = require('../regional-atlas.js');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
// the rule by itself: the larger store gets the room, the other moves aside or is a dot
const item = (id, x, y, rank) => ({ id, x, y, w: 50, h: 22, rank });
let o = gasLayout([item('small', 104, 100, 1), item('large', 100, 100, 9)], 400, 400); assert.equal(o.get('small'), null); assert.ok(o.get('large') === null || o.get('large'), 'one of two on the same spot at most');
o = gasLayout([item('a', 100, 100, 1), item('b', 135, 100, 9)], 400, 400); assert.ok(o.get('a') && o.get('b'), 'two neighbours: the smaller moves aside'); assert.deepEqual([o.get('b')[0], o.get('a')[0] < 0], [0, true]);
assert.equal(gasLayout([item('out', -40, 100, 9)], 400, 400).get('out'), null);
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const [width, wide] of [[1200, false], [390, false], [390, true]]) {   // wide: the letters of another computer
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      await p.goto(base + '?old=1#gas', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelectorAll('#gasAtlas .maplibregl-marker').length > 10, null, { timeout: 40000 }); if (wide) await p.addStyleTag({ content: '#gasAtlas .atlas-observation{font-family:Verdana,"DejaVu Sans",sans-serif;letter-spacing:.4px}' }); await p.setViewportSize({ width: width - 1, height: 844 }); await p.locator('#gasAtlas').scrollIntoViewIfNeeded(); await p.mouse.move(2, 2); await p.waitForTimeout(500);
      const look = () => p.evaluate(() => { const area = document.querySelector('#gasAtlas').getBoundingClientRect(), all = [...document.querySelectorAll('#gasAtlas .maplibregl-marker')].map(e => { const r = e.getBoundingClientRect(); return { code: e.dataset.gasCode, text: e.textContent, name: e.getAttribute('aria-label'), dot: r.width < 18, box: [r.left, r.top, r.right, r.bottom] }; }).filter(m => m.box[2] > area.left && m.box[0] < area.right && m.box[3] > area.top && m.box[1] < area.bottom), over = [];
        all.forEach((a, i) => all.slice(i + 1).forEach(b => { if (a.dot && b.dot) return; const x = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]), y = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]); if (x > 0.5 && y > 0.5) over.push(a.code + '/' + b.code); })); return { all, over, inside: all.filter(m => m.box[0] > area.left + 45 && m.box[2] < area.right - 45 && m.box[1] > area.top + 20 && m.box[3] < area.bottom - 20) }; });
      const first = await look(); assert.deepEqual(first.over, [], 'covered at ' + width);
      const read = first.all.filter(m => !m.dot && /%/.test(m.text)), dots = first.all.filter(m => m.dot && /% full/.test(m.name)); assert.ok(read.length >= (width < 760 ? 8 : 12), `${read.length} levels can be read at ${width}`); const large = ['DE', 'IT', 'FR', 'NL', 'AT'].filter(c => read.some(m => m.code === c)); assert.ok(large.length >= 2, `large stores are among them: ${large}`);
      const status = await p.locator('#gasAtlasStatus').innerText(); if (dots.length) assert.ok(status.includes(`${dots.length} of them as dots`), status);
      if (shots) await p.locator('#gasAtlas').screenshot({ path: `${shots}/gas-${width}.png` });
      // a dot is the way in to its country, and shows its level when pointed at
      if (dots.length) { const d = p.locator(`#gasAtlas [data-gas-code="${dots[0].code}"]`); await d.hover(); assert.ok((await d.boundingBox()).width > 25, 'a dot opens'); await d.click(); assert.ok((await p.locator('#gasDetail').innerText()).includes(dots[0].name.split(' ')[0])); await p.evaluate(() => document.activeElement.blur()); await p.mouse.move(2, 2); }
      // closer there is room for more
      await p.locator('#gasAtlas .maplibregl-ctrl-zoom-in').click(); await p.waitForTimeout(900); await p.evaluate(() => document.activeElement.blur()); await p.mouse.move(2, 2); await p.waitForTimeout(300); const near = await look(); assert.deepEqual(near.over, [], 'covered closer at ' + width);
      const share = l => l.filter(m => !m.dot && /%/.test(m.text)).length / l.filter(m => /% full/.test(m.name)).length; assert.ok(share(near.inside) >= share(first.inside), `closer, as many or more can be read: ${share(first.inside)}, ${share(near.inside)}`);
      assert.deepEqual(errors, []); console.log(`${width}${wide ? ', wide letters' : ''}: ${read.length} labels, ${dots.length} dots`); await p.close();
    }
    console.log('Gas map: no label covers another; the rest are dots that open');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
