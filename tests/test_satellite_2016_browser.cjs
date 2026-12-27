// Satellite, closer in: only the 2016 pictures of EOX (CC BY 4.0), asked for only when Satellite is chosen, with their year on the map and their credit behind the i button.
// When EOX is down, refuses (429) or is slow, the coarse picture stays, a short line says so, and it is left alone. Every answer is made here: nothing is asked of EOX, NASA or the background map; only the map library itself is fetched.
// Run against the public build with ENERGY_TEST_URL.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS, failed = [];
const OURS = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/';
// the addresses of pictures in the code (cloudless.eox.at is the credit's link): the 2016 layer has no year in its name; every other year has one, and those pictures are not free for us
const code = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
const named = (code.match(/https:\/\/[a-z.]*eox\.at\/[^'"\s<)]*/g) || []).filter(u => !u.startsWith('https://cloudless.eox.at/')); assert.ok(named.length >= 1); for (const u of named) assert.ok(u.startsWith(OURS), 'not the 2016 pictures: ' + u); assert.ok(!/s2cloudless-20/.test(code), 'another year');
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const blank = await browser.newPage(), picture = c => blank.evaluate(c => { const k = document.createElement('canvas'); k.width = k.height = 256; const x = k.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 256, 256); return k.toDataURL('image/png').split(',')[1]; }, c);
    const red = Buffer.from(await picture('rgb(200,60,40)'), 'base64'), green = Buffer.from(await picture('rgb(40,190,70)'), 'base64'), cors = { 'access-control-allow-origin': '*' };
    const open = async answer => { const c = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }), p = await c.newPage(); p.asked = []; p.errors = []; p.on('pageerror', e => p.errors.push(String(e)));
      // no other server is asked for maps: the background map is one plain colour, and what we do not answer here is refused
      await p.route(u => !u.href.startsWith(new URL(base).origin) && !u.hostname.endsWith('jsdelivr.net'), r => r.abort()); await p.route('**/tiles.openfreemap.org/styles/**', r => r.fulfill({ headers: cors, json: { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#101820' } }] } }));
      await p.route('**/gibs.earthdata.nasa.gov/**', r => r.fulfill({ contentType: 'image/png', headers: cors, body: red })); await p.route('**/*eox.at/**', r => { p.asked.push(r.request().url()); return answer(r); });
      await p.goto(base + 'map.html?layers=plants#map=9/52/12', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__wm && document.querySelector('[data-reset]') && window.__wm.getLayer('plants'), null, { timeout: 60000 }); await p.waitForTimeout(500);
      p.go = async (z, x = 12) => { await p.evaluate(([z, x]) => { window.__wm.jumpTo({ center: [x, 52], zoom: z }); }, [z, x]); await p.waitForTimeout(700); }; p.note = () => p.evaluate(() => { const n = document.querySelector('#wmSat'); return n.hidden ? '' : n.querySelector('span').textContent; });
      p.choose = b => p.locator(`[data-base=${b}]`).tap();
      // the colour in the middle of what is drawn: red is the coarse picture, green the sharper one
      p.colour = async () => { const box = Buffer.from(await p.screenshot({ clip: { x: 60, y: 200, width: 120, height: 120 } })).toString('base64'); return blank.evaluate(async src => { const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode(); const k = document.createElement('canvas'); k.width = i.width; k.height = i.height; const x = k.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, i.width, i.height).data; let r = 0, g = 0; for (let n = 0; n < d.length; n += 4) { r += d[n]; g += d[n + 1]; } r /= d.length / 4; g /= d.length / 4; return r > g + 40 ? 'coarse' : g > r + 40 ? 'sharp' : `neither ${Math.round(r)} ${Math.round(g)}`; }, box); };
      // the picture may be drawn late: look again for up to 20 seconds, then tell what was seen
      p.becomes = async want => { let c; for (let i = 0; i < 40; i++) { c = await p.colour(); if (c === want) break; await p.waitForTimeout(500); } return c; };
      p.end = async () => { assert.deepEqual(p.errors, []); await p.unrouteAll({ behavior: 'ignoreErrors' }); await c.close(); }; return p; };
    const part = async (name, f) => { try { await f(); } catch (e) { failed.push(name + ': ' + String(e.message).slice(0, 300)); } };
    const works = part('EOX answers', async () => {
      const p = await open(r => r.fulfill({ contentType: 'image/png', headers: cors, body: green })); assert.deepEqual(p.asked, [], 'not asked before Satellite is chosen');
      await p.go(4); await p.choose('satellite'); await p.waitForFunction(() => window.__wm.getLayer('s2'), null, { timeout: 30000 }); await p.go(4.5); assert.deepEqual(p.asked, [], 'not asked from afar'); assert.equal(await p.note(), '');
      await p.go(9); // until the first sharp picture is drawn the note rightly calls the picture coarse; a slow machine needs a while for that
      await p.waitForFunction(() => /^Satellite pictures/.test(document.querySelector('#wmSat span').textContent), null, { timeout: 30000 }).catch(() => {}); assert.equal(await p.note(), 'Satellite pictures from 2016'); assert.ok(await p.locator('#wmSat button').isHidden()); await p.waitForTimeout(700); assert.equal(await p.becomes('sharp'), 'sharp');
      assert.ok(p.asked.length > 0 && p.asked.every(u => u.startsWith(OURS)), p.asked[0]); if (shots) await p.screenshot({ path: `${shots}/satellite-2016.png` });
      const line = p.locator('.maplibregl-ctrl-attrib'); if (!await line.evaluate(e => e.classList.contains('maplibregl-compact-show'))) await line.locator('.maplibregl-ctrl-attrib-button').tap();
      const credit = await line.locator('.maplibregl-ctrl-attrib-inner').evaluate(e => [e.textContent, [...e.querySelectorAll('a')].map(a => a.href).join(' ')]); assert.ok(credit[0].includes('EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)'), credit[0]); assert.ok(credit[1].includes('https://creativecommons.org/licenses/by/4.0/')); await line.locator('.maplibregl-ctrl-attrib-button').tap();
      await p.go(15); assert.match(await p.note(), /^Satellite pictures from 2016, coarse this close/); await p.go(17); assert.equal(await p.note(), 'No satellite picture this close.'); assert.ok(await p.locator('#wmSat button').isVisible());
      // on a wide screen the whole credit stands on the map
      assert.ok(await p.locator('#wmSat small').isHidden()); await p.setViewportSize({ width: 1200, height: 800 }); await p.go(9); assert.ok(await p.locator('#wmSat small').isVisible()); await line.evaluate(e => { if (!e.classList.contains('maplibregl-compact-show')) e.querySelector('.maplibregl-ctrl-attrib-button').click(); }); 
      // the note moves up in the frame in which the credits open; a slow machine draws that frame late
      await p.waitForFunction(() => document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show') && document.querySelector('#wmSat').getBoundingClientRect().bottom <= document.querySelector('.maplibregl-ctrl-attrib').getBoundingClientRect().top, null, { timeout: 15000 }).catch(() => { throw Error('the note covers the credits'); }); assert.match(await p.locator('#wmSat small').innerText(), /EOX IT Services GmbH .*2016 & 2017/); if (shots) await p.screenshot({ path: `${shots}/satellite-2016-1200.png` }); await p.setViewportSize({ width: 360, height: 640 });
      await p.go(9); await p.choose('dark'); await p.waitForFunction(() => !window.__wm.getLayer('s2'), null, { timeout: 30000 }); const n = p.asked.length; await p.go(8, 20); assert.equal(p.asked.length, n, 'not asked when another map is chosen'); assert.equal(await p.note(), ''); await p.end();
    });
    const refused = (name, answer) => part(name, async () => {
      const p = await open(answer); await p.choose('satellite'); await p.waitForFunction(() => /do not answer now/.test(document.querySelector('#wmSat span').textContent), null, { timeout: 30000 }); await p.waitForTimeout(800);
      assert.equal(await p.note(), 'The sharper pictures do not answer now. This one is coarse: one dot is about 500 m.'); assert.equal(await p.becomes('coarse'), 'coarse'); const n = p.asked.length; assert.ok(n > 0 && n <= 40, n + ' questions');
      for (const x of [16, 20, 24]) await p.go(9, x); assert.equal(await p.becomes('coarse'), 'coarse'); await p.choose('dark'); await p.waitForFunction(() => !window.__wm.getLayer('sat'), null, { timeout: 30000 }); await p.choose('satellite'); await p.waitForFunction(() => window.__wm.getLayer('sat'), null, { timeout: 30000 }); await p.go(8, 28);
      assert.equal(p.asked.length, n, 'it is left alone'); assert.match(await p.note(), /do not answer now/); assert.ok(!/2016/.test(await p.note())); if (shots) await p.screenshot({ path: `${shots}/satellite-${name.split(' ').pop()}.png` });
      await p.go(12); assert.equal(await p.note(), 'No satellite picture this close. The sharper pictures do not answer now.'); await p.end();
    });
    const slow = part('EOX is slow', async () => {
      const p = await open(() => {}); await p.choose('satellite'); await p.waitForFunction(() => /slow to come/.test(document.querySelector('#wmSat span').textContent), null, { timeout: 40000 }); assert.equal(await p.becomes('coarse'), 'coarse', 'the coarse picture meanwhile');
      await p.waitForFunction(() => /do not answer now/.test(document.querySelector('#wmSat span').textContent), null, { timeout: 30000 }); const n = p.asked.length; await p.go(9, 16); assert.equal(p.asked.length, n, 'it is left alone'); assert.equal(await p.becomes('coarse'), 'coarse'); await p.end();
    });
    await Promise.all([works, slow]); await Promise.all([refused('EOX is down', r => r.abort()), refused('EOX answers 429', r => r.fulfill({ status: 429, headers: cors, body: '' }))]);
    assert.deepEqual(failed, []); console.log('Satellite: only the 2016 pictures, only when chosen, with year and credit; down, refusing or slow, the coarse picture stays, the map says so and EOX is left alone');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
