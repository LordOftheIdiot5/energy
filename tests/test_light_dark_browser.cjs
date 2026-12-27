// The button for light and dark: on every page with the top menu, first after the device, then after the visitor's choice, kept over reloads and pages,
// right before anything is drawn; and in both colours every text on a plain background has a contrast of at least 4.5 (3 when it is large).
// Text on the big maps and on pictures is left out: they stay dark in both.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8766/', shots = process.env.SHOTS, only = process.env.ONLY && process.env.ONLY.split(',');
const root = path.join(__dirname, '..'), pages = fs.readdirSync(root).filter(f => f.endsWith('.html') && fs.readFileSync(path.join(root, f), 'utf8').includes('<!-- energy-menu -->') && f !== 'power-map.html');   // power-map.html only leads on
const weak = () => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), seen = new Map();
  const rgba = c => { if (!seen.has(c)) { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; seen.set(c, [d[0], d[1], d[2], d[3] / 255]); } return seen.get(c); };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])), lum = c => c.slice(0, 3).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((t, v, i) => t + v * [.2126, .7152, .0722][i], 0);
  const ground = e => { const stack = []; for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage !== 'none' || n.matches('.nl-m-stage,.maplibregl-map,svg')) return null; const c = rgba(s.backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] > .85) break; } if (n.parentElement && n.parentElement.querySelector(':scope > canvas')) return null; }
    let g = stack.length && stack[stack.length - 1][3] > .85 ? null : rgba(matchMedia('(prefers-color-scheme: dark)').matches ? '#121212' : '#fff'); while (stack.length) { const c = stack.pop(); g = g ? over(c, g) : c.slice(0, 3); } return g; };
  const bad = new Map(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const t = walk.currentNode, e = t.parentElement; if (!t.data.trim() || !e || e.closest('script,style,noscript,option,svg,[hidden],.nl-sr') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; if (e.closest('button:disabled,select:disabled')) continue;
    const s = getComputedStyle(e), g = ground(e); if (!g) continue; const f = over(rgba(s.color), g), [a, b] = [lum(f), lum(g)].sort((x, y) => y - x), c = (a + .05) / (b + .05), size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.6 && +s.fontWeight >= 700);
    if (c < (large ? 3 : 4.5) - .02) { const k = `${c.toFixed(1)} ${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]} "${t.data.trim().slice(0, 28)}" ${s.color}`; if (![...bad.values()].includes(k)) bad.set(e, k); } }
  return [...bad.values()].slice(0, 9); };
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); let n = 0; const ok = s => { n++; console.log('ok -', s); }, faults = [];
  try {
    if (!only) for (const [device, choice] of [['light', 'dark'], ['dark', 'light']]) {
      const ctx = await browser.newContext({ colorScheme: device, viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }), p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
      const paper = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor), go = a => p.goto(new URL(a, base).href, { waitUntil: 'domcontentloaded' }), light = c => +/\d+/.exec(c)[0] > 128;
      await go('data.html'); const b = p.locator('.nl-mode'); await b.waitFor(); assert.equal(light(await paper()), device === 'light', 'first after the device');
      assert.equal(await b.getAttribute('aria-label'), `Use ${choice} colours`); const box = await b.boundingBox(); assert.ok(box.width >= 44 && box.height >= 44);
      await b.focus(); await p.keyboard.press('Enter'); assert.equal(light(await paper()), choice === 'light', 'changes at once'); assert.equal(await b.getAttribute('aria-label'), `Use ${device} colours`);
      // before the page's own scripts: the choice is there as soon as the head is read
      await p.addInitScript(() => { new MutationObserver((_, o) => { if (document.body) { window.EARLY = document.documentElement.dataset.theme || 'none'; o.disconnect(); } }).observe(document, { childList: true, subtree: true }); });
      for (const a of ['data.html', 'power-prices.html', 'index.html', 'briefings.html', 'map.html']) { await go(a); await b.waitFor(); assert.deepEqual([await p.evaluate(() => window.EARLY), await p.evaluate(() => document.documentElement.dataset.theme)], [choice, choice], a); }
      await go('index.html?old=1#news'); await p.waitForFunction(c => document.body.dataset.theme === c, choice); assert.deepEqual(errors, []); await ctx.close(); ok(`device ${device}, choice ${choice}: at once, after a reload, on the next page and in the old parts`);
    }
    for (const width of [1280, 390]) for (const theme of ['light', 'dark']) for (const f of pages.filter(f => !only || only.includes(f))) {
      const ctx = await browser.newContext({ colorScheme: theme === 'light' ? 'dark' : 'light', viewport: { width, height: 850 }, reducedMotion: 'reduce' }), p = await ctx.newPage(); await p.addInitScript(t => localStorage.setItem('nl-theme', t), theme);
      await p.goto(new URL(f, base).href, { waitUntil: 'domcontentloaded' }); const b = p.locator('.nl-mode'); await b.waitFor(); await p.waitForTimeout(2500); const box = await b.boundingBox();
      assert.ok(box && box.width >= 44 && box.x >= 0 && box.x + box.width <= width && box.y < 60, `${f} ${width}: the button is in the bar`); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${f} ${width}: no sideways scroll`);
      const w = await p.evaluate(weak); if (w.length) faults.push(`${f} ${width} ${theme}:\n   ${w.join('\n   ')}`); if (shots) await p.screenshot({ path: `${shots}/${f.slice(0, -5)}-${width}-${theme}.png`, fullPage: process.env.FULL === '1' }); await ctx.close();
    }
    assert.equal(faults.length, 0, 'too little contrast\n' + faults.join('\n')); ok(`${pages.length} pages in both colours, wide and phone`);
    console.log(`PASS ${n} checks of light and dark`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e.message || e); process.exit(1); });
