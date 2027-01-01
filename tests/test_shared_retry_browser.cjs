// data-cache.js asks again for every file. Seven pages with the first request for each file lost end up the same as without the loss;
// a long outage is said in the part itself with "Try again"; one request at a time per file; a second source is used at once.
const { chromium } = require('playwright'), a = require('node:assert/strict');
const only = process.env.ONLY, base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
const PAGES = [['solar-wind.html?old=1', 'main'], ['index.html?old=1#market', '#market'], ['index.html?old=1#hydro', '#hydro'], ['index.html?old=1#hydroLab', '#hydroLab'], ['index.html?old=1#plants', '#plants'], ['index.html?old=1#grid', '#grid'], ['index.html?old=1#gridHistory', '#gridHistory'],
  ['index.html?old=1#news', '#news'], ['index.html?old=1#sources', '#sources'], ['index.html?old=1#datasets', '#datasets']];
const file = u => { const x = new URL(u); return x.origin + '/' === base && /\.json$/.test(x.pathname) ? x.pathname.slice(1) : null; };
(async () => {
  const b = await chromium.launch();
  async function open(url, answer, width = 1200, { at, ...o } = {}) {   // at: the page's clock stands still at this time; its waits still run
    const c = await b.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce', timezoneId: 'Europe/Oslo', ...o }), p = await c.newPage(), asked = {}, now = {}, most = {}, errors = [], broken = [];
    p.on('requestfailed', r => { if (!file(r.url()) && r.url().startsWith(base)) broken.push(r.url().slice(base.length) + ' ' + r.failure().errorText); });
    p.on('pageerror', e => errors.push(String(e)));
    await p.route(u => !!file(u.href), async r => { const k = file(r.request().url()); asked[k] = (asked[k] || 0) + 1; return answer(r, k, asked[k]); });
    const exact = r => file(r.url()) && r.url(), gone = r => { const k = exact(r); if (k) now[k]--; }; p.on('request', r => { const k = exact(r); if (k) { now[k] = (now[k] || 0) + 1; most[k] = Math.max(most[k] || 0, now[k]); } }); p.on('requestfinished', gone); p.on('requestfailed', gone);
    if (at) await p.clock.setFixedTime(at); await p.goto(base + url, { waitUntil: 'commit' });
    return { c, p, asked, most, errors, broken };
  }
  const unfold = p => p.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelectorAll('details:not([open])').forEach(d => { if (d.parentElement.getClientRects().length) d.open = true; }); });
  // what a visitor reads, without the clock's own words
  const read = (p, s) => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.getClientRects().length).map(e => e.innerText).join('\n').replace(/\b\d+ (seconds?|minutes?|hours?|h) (ago|old)\b/g, 'x ago').replace(/\s+/g, ' '), s);
  // the same text three times in a row, a second apart, with nothing under way
  async function settled(p, s) { let t = '', same = 0; for (let i = 0; i < 60 && same < 3; i++) { await p.waitForTimeout(1000); const n = await read(p, s); same = n === t && n.length > 200 && !/\bLoading\b|\bChecking\b|trying again by itself/.test(n) ? same + 1 : 0; t = n; } return t; }
  try {
    for (const [url, sel] of only ? (only[0] === '#' ? PAGES.filter(x => x[1] === only) : []) : PAGES) {
      const text = [], at = new Date();   // both runs at the same time, so "delayed (207 min)" is the same in both
      for (const lose of [false, true]) {
        const v = await open(url, (r, k, n) => lose && n === 1 ? r.abort() : r.continue(), 1200, { at }); await v.p.waitForTimeout(1500); await unfold(v.p); let t = await settled(v.p, sel);
        const due = () => Object.entries(v.asked).some(([k, n]) => n < 2 && !/eia-state/.test(k)); for (let i = 0; lose && i < 20 && due(); i++) await v.p.waitForTimeout(1000);
        await unfold(v.p); t = await settled(v.p, sel); text.push(t);   // folds that came late too
        a.deepEqual(v.errors, [], url); for (const [k, n] of Object.entries(v.most)) a.equal(n, 1, `${url}: ${k} asked for once at a time`);
        if (lose) for (const [k, n] of Object.entries(v.asked)) a.ok(n >= 2 || (k === 'data/eia-state-renewables-v1.json' && v.asked['data/eia-state-renewables-delivery-v1.json']), `${url}: ${k} is asked for again`);   // the American states go to their second file instead
        if (v.broken.length) console.log('  also lost here:', v.broken.join(', '));
        await v.c.close();
      }
      if (text[0] !== text[1]) { let i = 0; while (text[0][i] === text[1][i]) i++; a.fail(`${url} differs after a loss.\n without: ${text[0].slice(Math.max(0, i - 80), i + 160)}\n with:    ${text[1].slice(Math.max(0, i - 80), i + 160)}`); }
      a.ok(text[0].length > 200, `${url} has text`); console.log('same after a loss:', url);
    }
    // everything lost for good, then back: in the part itself, no "Loading", no zero; "Try again" brings all of it
    for (const width of only && only !== 'outage' ? [] : [390, 1200]) for (const [url, sel, parts] of [['solar-wind.html?old=1', 'main', ['ember-status', 'no-renew-status', 'state-status', 'gen-status', 'gb-gen-status']], ['index.html?old=1#datasets', '#datasets', ['openDatasetCatalog', 'historyArchiveStatus', 'energyDataWorkbench', 'nordicDatasetCatalog']], ['index.html?old=1#plants', '#plants', ['ownerTable', 'geoStatus']]]) {
      let down = true;
      const c = await b.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce', timezoneId: 'Europe/Oslo' }), p = await c.newPage(), asked = {}; await p.clock.install();
      await p.route(u => !!file(u.href), r => { const k = file(r.request().url()); asked[k] = (asked[k] || 0) + 1; return down ? r.fulfill({ status: 503, body: 'down' }) : r.continue(); });
      await p.goto(base + url); await p.clock.runFor(500); await unfold(p); await new Promise(r => setTimeout(r, 2000));   // scripts load in real time, the waits run on the test's clock
      const box = id => p.evaluate(id => { let e = document.getElementById(id); e = e.closest('table') || e; const t = []; let x = e.previousElementSibling; while (x && x.className === 'nd-wait') { t.push(x.innerText); x = x.previousElementSibling; } return { note: t.join(' '), own: e.innerText }; }, id);
      const pass = async s => { for (let i = 0; i < s; i++) { await p.clock.runFor(1000); await new Promise(r => setTimeout(r, 15)); } };
      await pass(16); for (const id of parts) { const x = await box(id); a.match(x.note, /Could not be loaded: .*trying again by itself/, `${width} ${id} says so within 16 seconds`); a.doesNotMatch(x.own, /Loading|Checking|\b0\b/, `${id} neither loads nor shows a zero`); }
      if (sel === '#plants') a.doesNotMatch(await p.locator(sel).innerText(), /\b0 (matching|visible)/, 'a missing register is not zero plants');
      await pass(150); for (const id of parts) a.match((await box(id)).note, /The figures exist, but did not reach this page\.\s*Try again/, `${id} offers the button`);
      const n = { ...asked }, own = k => /energy.json|us-grid|economic-reference/.test(k); await pass(200);   // the price file has its own calendar, and portal.js asks once for its small charts each time that file is tried
      for (const [k, x] of Object.entries(asked)) { a.ok(own(k) ? x - n[k] <= 4 : x === n[k], `${k}: no more requests until the visitor asks, ${n[k]} then ${x}`); if (!own(k)) a.ok(x <= 5, `${k}: ${x} requests in all`); }
      const high = await p.locator(`${sel} .nd-wait [data-load-again]:visible`).first().evaluate(e => e.getBoundingClientRect().height); a.ok(high >= 44, `the button is ${high} px high`);
      const flat = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); a.ok(flat, `${width} nothing wider than the screen`);
      if (process.env.SHOTS) { await p.locator(`${sel} .nd-wait:visible`).first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${process.env.SHOTS}/retry-${sel.replace(/\W/g, '')}-${width}.png` }); }
      down = false; await p.locator(`${sel} .nd-wait [data-load-again]:visible`).first().click(); await pass(8);
      for (const id of parts) { const x = await box(id); a.equal(x.note, '', `${id}: the note is gone`); a.ok(x.own.trim().length > 5, `${id} is filled`); }
      console.log('outage and back:', width, url); await c.close();
    }
    // "Try again" and a connection that comes back work while the page is still trying by itself: pressed right after the page's own
    // second try, when its next one is at least 8 seconds away. Impatient presses give one request per file, and the old wait asks no more.
    for (const [url, how] of [['solar-wind.html?old=1', 'press'], ['index.html?old=1#hydro', 'press'], ['index.html?old=1#hydro', 'online']]) {
      let down = true, slow = 0; const v = await open(url, async r => { if (down) return r.abort(); await new Promise(x => setTimeout(x, slow)); return r.continue(); }, 390), button = v.p.locator('.pa-again[data-load-again]:visible').first();
      const main = url === 'solar-wind.html?old=1' ? 'data/solar-wind-answer-v1.json' : 'data/hydro-v1.json';
      await button.waitFor(); for (let i = 0; i < 300 && !(v.asked[main] >= 2); i++) await v.p.waitForTimeout(50); a.equal(v.asked[main], 2, `${main}: the page has tried a second time`);
      await v.p.waitForTimeout(1200); down = false; slow = 700; const n = { ...v.asked };   // files asked for a little later have had their second try too
      a.ok(await button.isVisible()); if (how === 'press') for (let i = 0; i < 4; i++) await button.dispatchEvent('click'); else await v.p.evaluate(() => dispatchEvent(new Event('online')));
      await button.waitFor({ state: 'detached', timeout: 5000 }).catch(() => a.fail(`${url}: ${how} brings the figures`)); a.equal(v.asked[main], 3, 'one request for four presses');
      await v.p.waitForTimeout(14000); for (const k of Object.keys(n)) if (!/energy.json|us-grid|economic-reference/.test(k)) a.ok(v.asked[k] <= n[k] + 1, `${k}: asked for once more, not ${v.asked[k] - n[k]} times`);
      for (const [k, x] of Object.entries(v.most)) a.equal(x, 1, `${k}: one at a time`); a.deepEqual(v.errors, []); await v.c.close(); console.log(how, 'while the page is still trying:', url);
    }
    // the American states: the second file at once, and the first one when there is no second
    for (const second of [true, false]) {
      let body = null; const first = 'data/eia-state-renewables-v1.json', next = 'data/eia-state-renewables-delivery-v1.json', t0 = Date.now(); let when = 0;
      const v = await open('solar-wind.html?old=1', async (r, k, n) => { if (k === first && (second || n === 1)) return r.abort(); if (k === next) { when = Date.now(); if (!second) return r.fulfill({ status: 404, body: '' }); body = await (await v2.get(base + first)).text(); return r.fulfill({ status: 200, contentType: 'application/json', body }); } return r.continue(); });
      var v2 = v.p.request; await unfold(v.p); await v.p.waitForFunction(() => /\d/.test(document.getElementById('state-status').textContent), null, { timeout: 20000 });
      a.equal(v.asked[next], 1); if (second) a.equal(v.asked[first], 1, 'the first file is not waited for'); else a.equal(v.asked[first], 2);
      a.ok(when && Date.now() - when < 3000, 'drawn within three seconds of the switch'); await v.c.close();
    }
    // the engine by itself: refusals, giving up, sharing, the hidden tab
    const v = await open('solar-wind.html?old=1', (r, k) => k === 'data/x-refused.json' ? r.fulfill({ status: 404, body: '' }) : k.startsWith('data/x-') ? r.abort() : r.continue());
    await v.p.waitForFunction(() => window.NordlData); const out = await v.p.evaluate(async () => {
      const D = NordlData, t = async (path, o) => { const s = performance.now(); return D.json(path, o).then(() => 'came', e => [e.status || 0, performance.now() - s]); };
      return { refused: await t('data/x-refused.json'), once: await t('data/x-once.json', { tries: 1 }), three: await Promise.all([1, 2, 3].map(() => t('data/x-lost.json'))) };
    });
    a.equal(out.refused[0], 404); a.ok(out.refused[1] < 2500, 'a refusal is told at once'); a.equal(v.asked['data/x-refused.json'], 1); a.ok(out.once[1] < 2500); a.equal(v.asked['data/x-once.json'], 1);
    a.equal(v.asked['data/x-lost.json'], 3, 'three parts share the three requests'); for (const x of out.three) a.ok(x[1] > 9000 && x[1] < 20000, `given up after ${x[1]} ms`);
    await v.p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => window.away, configurable: true }); window.away = true; NordlData.json('data/x-hidden.json').catch(() => { window.told = true; }); });
    await v.p.waitForTimeout(6000); a.equal(v.asked['data/x-hidden.json'], 1, 'not while the tab is hidden');
    await v.p.evaluate(() => { window.away = false; document.dispatchEvent(new Event('visibilitychange')); }); await v.p.waitForTimeout(1500); a.equal(v.asked['data/x-hidden.json'], 2, 'again when the visitor is back'); await v.c.close();
    console.log('shared retry ok');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
