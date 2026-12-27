// What every page in the new look has to pass, in a real browser: four widths, light and dark. A page's own test calls run(page, options, fn).
const assert = require('assert'), base = process.env.ENERGY_TEST_URL;
const SIZES = [[1440, 900, 'light'], [768, 1024, 'dark'], [390, 844, 'dark'], [360, 780, 'light']];

async function look(p, name) {
  const bad = await p.evaluate(() => {
    const seen = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden'; }, id = e => `${e.tagName}#${e.id}.${e.className} "${(e.textContent || '').trim().slice(0, 40)}"`, main = [...document.querySelectorAll('main *')].filter(seen);
    const scrolls = e => { for (let q = e.parentElement; q && q.tagName !== 'MAIN'; q = q.parentElement) if (/auto|scroll/.test(getComputedStyle(q).overflowX)) return true; return false; };
    return {
      small: main.filter(e => !e.closest('svg') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14).map(id).slice(0, 5),
      out: main.filter(e => { const r = e.getBoundingClientRect(); return (r.right > innerWidth + 1 || r.left < -1) && !scrolls(e) && !e.closest('.nl-sr'); }).map(id).slice(0, 5),
      finger: main.filter(e => e.matches('button,select,input,summary') && e.getBoundingClientRect().height < 43.5).map(id).slice(0, 5),
      wide: document.documentElement.scrollWidth > innerWidth + 1, words: (document.querySelector('main').innerText.match(/undefined|NaN|\[object|Invalid Date|\bnull\b/g) || []).slice(0, 3),
      empty: [...document.querySelectorAll('select')].filter(s => seen(s) && (s.options.length < 1 || s.selectedIndex < 0 || !s.options[s.selectedIndex].text.trim())).map(id)
    };
  });
  assert.deepEqual(bad, { small: [], out: [], finger: [], wide: false, words: [], empty: [] }, name + ' ' + JSON.stringify(bad));
}

// fn(p, {width, theme, say, open, shot}) is the page's own part, after the common one
async function run(page, { ready = 'body[data-ready]', back = () => { } }, fn) {
  const { chromium } = require('playwright'), browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const [width, height, theme] of SIZES) {
      const c = await browser.newContext({ viewport: { width, height }, hasTouch: width < 700, reducedMotion: 'reduce', colorScheme: theme }), p = await c.newPage(), errors = [], tag = `${page} ${width} ${theme}`; p.on('pageerror', e => errors.push(String(e)));
      const open = async (q = '') => { await p.goto('about:blank'); await p.goto(base + page + q, { waitUntil: 'domcontentloaded' }); await p.locator(ready).waitFor({ state: 'attached', timeout: 45000 }); await p.waitForTimeout(300); };
      const shot = async n => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${page.replace('.html', '')}_${n}_${width}_${theme}.png`, fullPage: n !== 'top' }); };
      await open(); await shot('top'); await shot('page'); await look(p, tag); assert.equal(await p.locator('h1').count(), 1, tag + ': one main heading'); assert.ok((await p.locator('.nl-m-lead').innerText()).length > 20, tag);
      if (page !== 'us-grid.html') assert.equal(await p.locator('meta[name=robots]').count(), 0, 'search engines may show it');
      await fn(p, { width, theme, open, shot, tag });
      // everything unfolded
      for (const d of await p.locator('main details:not([open]) > summary').all()) if (await d.isVisible()) await d.click(); await p.waitForTimeout(600); await look(p, tag + ' unfolded'); await shot('open');
      // to another page and back: no menu is empty and the figures stand there
      await p.goto(base + 'transformers.html', { waitUntil: 'domcontentloaded' }); await p.goBack({ waitUntil: 'domcontentloaded' }); await p.locator(ready).waitFor({ state: 'attached', timeout: 45000 }); await p.waitForTimeout(600); await look(p, tag + ' after going back'); await back(p, tag);
      assert.deepEqual(errors, [], tag); await c.close(); console.log('PASS', tag);
    }
    { // a script that does not arrive is said
      const p = await browser.newPage(), own = page.replace('.html', '.js'); await p.route(u => u.pathname.endsWith('/' + own), r => r.abort()); await p.goto(base + page, { waitUntil: 'domcontentloaded' }); await p.locator('#npLost button').waitFor({ timeout: 40000 }); await p.close();
    }
  } finally { await browser.close(); }
}
// old addresses: [from, page, what stands after #]
async function old(list) {
  const { chromium } = require('playwright'), browser = await chromium.launch({ args: ['--no-sandbox'] });
  try { for (const [from, to, hash] of list) { const p = await browser.newPage(); await p.goto(base + from, { waitUntil: 'domcontentloaded' }).catch(() => { }); await p.waitForURL(u => u.pathname.endsWith('/' + to), { timeout: 20000 }).catch(() => { throw new Error(`${from} leads to ${p.url()}, not ${to}`); }); assert.equal(new URL(p.url()).hash, hash || '', from); await p.close(); } }
  finally { await browser.close(); }
  console.log('PASS old addresses');
}
module.exports = { run, look, old, base };
