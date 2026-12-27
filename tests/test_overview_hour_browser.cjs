// The hour on the live overview's slider: a chosen hour is that hour or the newest figures with a line that says so, never another
// hour; the date stands with every hour that is not today; and the line holds no hours from more than 36 hours ago.
// Uses the public build at ENERGY_TEST_URL, with fixed figures and a fixed clock: 25 December 2026, 10:20 UTC.
// ONLY=<part> runs one part, WIDTH=<n> one width.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.HOUR_SHOTS;
const NOW = Date.parse('2026-12-25T10:20:00Z'), H = Date.parse('2026-12-25T09:00:00Z'), iso = back => new Date(H - back * 3600e3).toISOString().slice(0, 19) + 'Z';
const GONE = '24 December 13:00 UTC is no longer on this line. You now see the newest figures.';
(async () => {
  const get = async name => (await fetch(new URL('data/' + name, base))).json();
  const eu = await get('europe-grid-v1.json'), en0 = await get('energy.json'), gb0 = await get('gb-fuel-mix-v1.json'), brief0 = await get('briefings/latest.json');
  // a country with hours from "from" to "to" hours before 09:00; runs: more such pieces
  const land = (name, mw, ...runs) => { const mix = {nuclear: mw / 2, hydro: mw / 2}, newest = Math.min(...runs.map(r => r[1]));
    const row = back => [iso(back), ...eu.hourlyFields.map(f => f === 'loadMw' ? mw : f === 'netImportMw' ? 0 : f === 'renewableShareOfLoadPct' ? 50 : mix[f.slice(0, -2)] ?? null)];
    return {name, fetchedAt: iso(0), intervalMinutes: 60, groupsReported: Object.keys(mix), latest: {timeUtc: iso(newest), loadMw: mw, netImportMw: 0, renewableShareOfLoadPct: 50, mixMw: mix},
      hourly: runs.flatMap(([from, to]) => Array.from({length: from - to + 1}, (_, i) => row(from - i)))}; };
  const grid = countries => ({...eu, corrections: undefined, backup: undefined, flows: {}, countries});
  const en = {...en0, grid: {...en0.grid, checkedAt: iso(-1), since: {SE: iso(-1)}, byCountry: {SE: {hydro: 30000, wind: 10000, nuclear: 20000, consumption: 60000}}, flows: []}}, noSweden = {...en, grid: {...en.grid, byCountry: {}, since: {}}};
  const noGB = {...gb0, rows: []}, GB = {...gb0, latestSourceTime: iso(-1), rows: Array.from({length: 50}, (_, i) => ({startUtc: new Date(H + 1800e3 - i * 1800e3).toISOString().slice(0, 19) + 'Z', settlementPeriod: 1, fuels: {CCGT: 60000}})).reverse()};
  // Germany and Finland (66 GW) have 24 hours up to 09:00, France (44 GW) 12 hours up to 08:00. Sweden's 60 GW (energy.json) make France
  // necessary: the line goes from 24 hours to 12, from 24 December 21:00 to 25 December 08:00.
  const moving = grid({DE: land('Germany', 60000, [23, 0]), FI: land('Finland', 6000, [23, 0]), FR: land('France', 44000, [12, 1])});
  const browser = await chromium.launch({args: ['--no-sandbox']});
  async function open(width, own, down = {}) {
    const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'}), errors = [];
    p.on('pageerror', e => errors.push(String(e))); await p.clock.install({time: NOW});
    const put = (name, key) => p.route('**/data/' + name + '*', r => down[key] ? r.abort() : r.fulfill({json: own[key]}));
    await put('europe-grid-v1.json', 'eg'); await put('energy.json', 'en'); await put('gb-fuel-mix-v1.json', 'gb'); if (own.brief) await put('briefings/latest.json', 'brief');
    await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'}); await p.locator('#ov2 .ov2-svg').waitFor({timeout: 30000}); await p.locator('#ov2 [data-layer=demand]').click();
    const o = {p, at: () => p.locator('#ov2 .ov2-at').innerText(), max: () => p.locator('#ov2-hour').getAttribute('max'),
      said: () => p.locator('#ov2 ~ [role=status]').first().textContent({timeout: 2000}), line: p.locator('#ov2 .ov2-left'),
      to: async i => p.locator('#ov2-hour').evaluate((s, v) => { s.focus(); s.value = v; s.dispatchEvent(new Event('input', {bubbles: true})); }, i),
      // the page asks for a lost file again by itself; its waits go by on the page's own clock
      until: async max => { for (let i = 0; i < 60 && await o.max() !== max; i++) { await p.clock.runFor(4000); await p.waitForTimeout(100); } assert.equal(await o.max(), max, 'the hours after the late file'); },
      end: async () => { assert.deepEqual(errors, []); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + ': no sideways scroll'); await p.close(); }};
    return o;
  }
  const PARTS = {
    async gone(width) { // the chosen hour leaves the line
      const down = {en: true}, o = await open(width, {eg: moving, en, gb: noGB}, down);
      await o.to(3); assert.match(await o.at(), /13:00 UTC$/); assert.equal(await o.max(), '23'); down.en = false; await o.until('11');
      assert.equal(await o.at(), 'Now', 'the newest figures, not another hour'); assert.equal(await o.line.innerText(), GONE); assert.equal(await o.said(), GONE, 'read out');
      assert.equal(await o.p.evaluate(() => document.activeElement.id), 'ov2-hour', 'the keyboard keeps its place');
      const box = await o.line.boundingBox(), bar = await o.p.locator('#ov2-hour').boundingBox(); assert.ok(box.y > bar.y && box.y - bar.y < 120, 'under the slider');
      await o.p.evaluate(() => { window.told = 0; new MutationObserver(() => told++).observe(document.querySelector('#ov2 ~ [role=status]'), {childList: true, characterData: true, subtree: true}); });
      if (shots) await o.p.locator('#ov2 .ov2-play').scrollIntoViewIfNeeded().then(() => o.p.screenshot({path: `${shots}/hour-${width}-gone.png`}));
      await o.p.locator('#ov2 [data-layer=ren]').click(); assert.equal(await o.line.count(), 1, 'it stays when the map is drawn again'); assert.equal(await o.p.evaluate(() => told), 0, 'and is read out once');
      await o.p.locator('#ov2-hour').focus(); await o.p.keyboard.press('ArrowLeft'); assert.equal(await o.at(), '07:00 UTC'); assert.equal(await o.line.count(), 0, 'until the visitor chooses an hour'); assert.equal(await o.said(), '');
      await o.p.locator('#ov2 [data-live]').click(); assert.equal(await o.at(), 'Now'); assert.equal(await o.line.count(), 0, 'it does not come back');
      await o.end();
    },
    async last(width) { // the chosen hour is now the last one of the line: still that hour, not "Now"
      const down = {en: true}, o = await open(width, {eg: moving, en, gb: noGB}, down);
      await o.to(22); assert.equal(await o.at(), '08:00 UTC'); down.en = false; await o.until('11');
      assert.equal(await o.at(), '08:00 UTC', 'the same hour at the end of the slider'); assert.equal(await o.line.count(), 0);
      await o.p.locator('#ov2 [data-live]').click(); assert.equal(await o.at(), 'Now'); await o.end();
    },
    async back(width) { // another late file brings the hour back: the visitor has the chosen hour again, and the line goes
      const down = {en: true, gb: true}, o = await open(width, {eg: moving, en, gb: GB}, down);
      await o.to(3); down.en = false; await o.until('11'); assert.equal(await o.line.innerText(), GONE); down.gb = false; await o.until('23');
      assert.equal(await o.at(), '24 Dec, 13:00 UTC'); assert.equal(await o.line.count(), 0); assert.equal(await o.said(), ''); await o.end();
    },
    async playing(width) { // the hour leaves the line during playback: nobody chose it, so playback goes on along the new line
      const down = {en: true}, o = await open(width, {eg: moving, en, gb: noGB}, down);
      await o.p.locator('#ov2 [data-play]').click(); assert.equal(await o.at(), '24 Dec, 10:00 UTC'); down.en = false; await o.until('11');
      assert.match(await o.p.locator('#ov2 [data-play]').innerText(), /Pause/); assert.match(await o.at(), /^(24 Dec, 2[123]|0[0-7]):00 UTC$/); assert.equal(await o.line.count(), 0); assert.equal(await o.said(), '');
      await o.p.clock.runFor(20000); assert.equal(await o.at(), 'Now', 'to the end of the line'); assert.equal(await o.line.count(), 0); await o.end();
    },
    async date(width) { // the date with every hour that is not today
      const o = await open(width, {eg: moving, en: noSweden, gb: noGB}), $ = s => o.p.locator('#ov2 ' + s);
      await o.to(0); assert.equal(await o.at(), '24 Dec, 10:00 UTC'); assert.equal(await o.p.locator('#ov2-hour').getAttribute('aria-valuetext'), '24 Dec, 10:00 UTC');
      assert.match(await $('.ov2-legend').innerText(), /Hour shown: 24 Dec, 10:00 UTC/); assert.match(await $('.ov2-side').innerText(), /EUROPE AT 24 DEC, 10:00 UTC/i);
      assert.match(await $('.ov2-svg').getAttribute('aria-label'), /at 24 Dec, 10:00 UTC/);
      if (shots) await o.p.screenshot({path: `${shots}/hour-${width}-date.png`});
      await o.to(13); assert.equal(await o.at(), '24 Dec, 23:00 UTC'); await o.to(14); assert.equal(await o.at(), '00:00 UTC'); await o.to(23); assert.equal(await o.at(), 'Now');
      await $('[data-play]').click(); assert.equal(await o.at(), '24 Dec, 10:00 UTC', 'playback'); await o.p.clock.runFor(1400); assert.equal(await o.at(), '24 Dec, 11:00 UTC'); await $('[data-play]').click();
      const charts = await o.p.locator('.ov2-chart').evaluateAll(a => a.map(e => e.textContent)); assert.equal(charts.filter(t => /24 Dec, 10:00/.test(t)).length, 2, 'both lines say where they start'); await o.end();
      // every figure is from yesterday: the right end says so too, and the notable hours count from today
      const y = await open(width, {eg: grid({DE: land('Germany', 60000, [35, 19]), FR: land('France', 44000, [35, 19])}), en: noSweden, gb: noGB});
      assert.equal(await y.at(), 'Latest, 24 Dec, 14:00 UTC'); await y.to(0); assert.equal(await y.at(), '23 Dec, 23:00 UTC', '22:00 began more than 36 hours ago');
      const tell = await y.p.locator('#ov2 .ov2-mkchip').evaluateAll(a => a.map(e => e.title)); assert.ok(tell.length); tell.forEach(t => assert.match(t, / (yesterday|on 23 Dec)$/, t)); await y.end();
    },
    async old(width) { // hours from more than 36 hours ago are not on the line, although more countries have them
      const o = await open(width, {eg: grid({DE: land('Germany', 60000, [63, 40], [12, 1]), FI: land('Finland', 6000, [63, 40], [12, 1]), FR: land('France', 44000, [63, 40], [0, 0])}), en: noSweden, gb: noGB});
      assert.equal(await o.max(), '11'); await o.to(0); assert.equal(await o.at(), '24 Dec, 21:00 UTC'); await o.end();
      const n = await open(width, {eg: grid({DE: land('Germany', 60000, [63, 40]), FR: land('France', 44000, [63, 40])}), en: noSweden, gb: noGB});
      assert.equal(await n.p.locator('#ov2-hour').count(), 0, 'no slider'); assert.match(await n.p.locator('#ov2-line-note').innerText(), /No country has figures by the hour from the last 36 hours/);
      assert.doesNotMatch(await n.p.locator('#ov2').innerText(), /last 0 hours|still building up|undefined|NaN/); await n.end();
    },
    async link(width) { // the briefing points at an hour that is not on the line
      const brief = {...brief0, date: '2026-12-25', stories: ['2026-12-23T15:00:00Z', '2026-12-24T13:00:00Z'].map((hour, i) => ({...brief0.stories[0], title: 'Story ' + i, link: {href: '#overview', view: 'europe', layer: 'demand', hour, label: 'Map'}}))};
      const o = await open(width, {eg: moving, en: noSweden, gb: noGB, brief}), go = o.p.locator('#ov2 [data-go*="hour"]'); await go.first().waitFor({timeout: 15000});
      await go.nth(0).click(); assert.equal(await o.at(), 'Now'); assert.equal(await o.line.innerText(), GONE.replace('24 December 13:00', '23 December 15:00'));
      await go.nth(1).click(); assert.equal(await o.at(), '24 Dec, 13:00 UTC'); assert.equal(await o.line.count(), 0); await o.end();
    }
  };
  let red = 0;
  try {
    for (const [name, part] of Object.entries(PARTS)) for (const width of process.env.WIDTH ? [+process.env.WIDTH] : [1200, 390]) {
      if (process.env.ONLY && process.env.ONLY !== name) continue;
      try { await part(width); console.log('ok', name, width); } catch (e) { red++; console.log('FAILED', name, width, e.message.split('\n').filter(Boolean).slice(0, 5).join(' | '), (e.stack.match(/hour_browser\.cjs:\d+/) || [''])[0]); }
    }
  } finally { await browser.close(); }
  if (red) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
