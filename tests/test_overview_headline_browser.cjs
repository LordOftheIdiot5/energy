// The overview's headline: "right now" and LIVE only while most of the generation shown is at most 2 hours old.
// Otherwise it names the time of the data, even when the file itself is new and a few small countries are fresh.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.HEADLINE_SHOTS;
const ago = h => new Date(Math.floor((Date.now() - h * 3600e3) / 900e3) * 900e3).toISOString().slice(0, 19) + 'Z';
(async () => {
  const eu = await (await fetch(new URL('data/europe-grid-v1.json', base))).json(), energy = await (await fetch(new URL('data/energy.json', base))).json();
  const row = (k, h, mw) => ({name: k, ecCode: k.toLowerCase(), groupsReported: ['windOnshore', 'gas'], fetchedAt: ago(0), hourly: [],
    latest: {timeUtc: ago(h), loadMw: mw, netImportMw: 0, renewableShareOfLoadPct: null, mixMw: {windOnshore: mw * .6, gas: mw * .4}, missingSeries: []}});
  const file = big => ({...eu, corrections: undefined, backup: undefined, collectedAt: ago(0), countries: Object.fromEntries([['DE', big, 60000], ['FR', big, 60000], ['ES', big, 60000], ['PL', big, 30000], ['AT', .5, 9000], ['CH', .5, 9000]].map(([k, h, mw]) => [k, row(k, h, mw)]))});
  const browser = await chromium.launch({args: ['--no-sandbox']});
  try {
    for (const width of [1200, 390]) for (const hours of [8, 5, .5]) {   // 5 h: reporting, but not "right now"
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [], old = hours > 2, label = `${width} ${hours} h`, doc = file(hours);
      const clock = doc.countries.DE.latest.timeUtc.slice(11, 16);
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('**/data/europe-grid-v1.json*', r => r.fulfill({json: doc}));
      await p.route('**/data/energy.json*', r => r.fulfill({json: {...energy, zones: [], europe: energy.europe.slice(0, 13), grid: undefined}}));
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      const text = s => p.locator('#ov2 ' + s).innerText(), head = await text('.ov2-head'), title = await text('.ov2-title'), all = head + await text('.ov2-kpis') + await text('.ov2-why');
      if (old) {
        assert.ok(title.startsWith('Europe\u2019s power around ') && title.endsWith(clock + ' UTC'), `${label}: ${title}`);
        assert.ok(!/LIVE|right now|generation now/i.test(all), `${label}: ${all}`);
        assert.ok(/latest figures/i.test(head) && head.includes(clock + ' UTC or earlier (' + hours + ' h ago)') && head.includes('Newest: '), `${label}: ${head}`);
        assert.equal(await p.locator('#ov2 .ov2-live').count(), 0, label);
        assert.match(head, hours > 7 ? /· [23] of \d+ countries from the last 7 hours/ : /· [67] of \d+ countries from the last 7 hours/, label);   // Great Britain is one more when it is fresh
        if (hours > 7) { assert.match(all, /countries, [23] of them from the last 7 hours/, label); assert.doesNotMatch(all, /reporting/, label); }
        // "Not known right now" (a live source that does not answer) says what we do not know: that is always allowed
        assert.ok(!/right now/.test(await p.locator('#ov2').innerText().then(t => t.replace(/Today in energy[\s\S]*?Europe\n/, '').replace(/(not known|don.t know) right now/gi, ''))), label + ': "right now" elsewhere on the page');
      } else {
        assert.equal(title, 'Europe\u2019s power, right now', label);
        assert.ok(/LIVE/.test(head) && head.includes('is renewable right now') && head.includes('Data '), `${label}: ${head}`);
      }
      const lede = await text('.ov2-lede'), zones = lede.match(/Among the (\d+) of (\d+) price zones with a price this hour, power is cheapest in /);
      assert.ok(zones ? +zones[1] < +zones[2] : !lede.includes('cheapest'), `${label}: ${lede}`);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ': no sideways scroll');
      if (shots) await p.screenshot({path: `${shots}/${width}-${hours}h.png`});
      assert.deepEqual(errors, [], label); await p.close();
    }
    console.log('PASS overview headline');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
