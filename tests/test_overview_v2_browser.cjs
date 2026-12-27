// The live overview (overview-v2.js): map, layers, hover cards, 24 h playback, World view and layout.
// Run against the allowlisted public build with ENERGY_TEST_URL. Uses current source data, so it checks
// structure and behaviour, not particular values. A layer whose feed is unavailable may be disabled.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/';
(async () => {
  const browser = await chromium.launch({args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  try {
    for (const width of [1440, 390]) {
      const p = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'});
      const errors = [];
      p.on('pageerror', e => errors.push(String(e)));
      // Today in energy: serve the committed briefing dated today, so the check does not depend on the file's age
      await p.route('**/data/briefings/latest.json*', async r => { const res = await r.fetch(); const j = await res.json();
        j.date = new Date().toISOString().slice(0, 10); await r.fulfill({response: res, json: j}); });
      await p.goto(base + '?old=1', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 .ov2-svg').waitFor({timeout: 60000});
      assert.ok(await p.evaluate(() => document.body.classList.contains('ov2-ready')));
      await p.locator('#ov2 .ov2-brief').waitFor({timeout: 30000});
      assert.equal(await p.locator('#ov2-brief-h').innerText(), 'Today in energy');
      assert.match(await p.locator('#ov2 .ov2-brief-meta').innerText(), /^\w{3} \d{1,2} \w{3}( · updated \d\d:\d\d UTC)?$/);
      assert.equal(await p.locator('#ov2 .ov2-brief-past').getAttribute('href'), 'briefings.html');
      assert.ok((await p.locator('#ov2 .ov2-brief-lead h3').innerText()).length > 10);
      assert.match(await p.locator('#ov2 .ov2-brief-lead .ov2-brief-src').innerText(), /\w/);
      const cards = p.locator('#ov2 .ov2-brief-card');
      assert.ok(await cards.count() >= 1 && await cards.count() <= 3, 'briefing cards');
      assert.equal(await cards.last().locator('.ov2-brief-tag').innerText(), 'TOMORROW');
      // briefing sits between the headline figures and the map
      const order = await p.evaluate(() => ['.ov2-kpis', '.ov2-brief', '.ov2-mapcard'].map(s => document.querySelector('#ov2 ' + s).getBoundingClientRect().top));
      assert.ok(order[0] < order[1] && order[1] < order[2], 'briefing order ' + order);
      // phone: the other stories become a short list (titles and links only)
      assert.equal(await cards.first().locator('.ov2-brief-d').isVisible(), width > 640);
      // the old header is replaced, not shown twice
      assert.equal(await p.locator('#overview.lede').isVisible(), false);
      assert.match(await p.locator('#ov2 .ov2-title').innerText(), /^Europe\u2019s power(, right now| around (\d+ \w{3}, )?\d\d:\d\d UTC)$/);   // which one: test_overview_headline_browser.cjs
      assert.equal(await p.locator('#ov2 .ov2-kpi').count(), 5);
      const cols = await p.locator('#ov2 .ov2-svg .ov2-col').count();
      assert.ok(cols >= 5, 'map columns: ' + cols);
      // every enabled layer redraws the map and its legend
      for (const chip of await p.locator('#ov2 [data-layer]').all()) {
        if (await chip.isDisabled()) continue;
        const name = await chip.innerText();
        await chip.click();
        assert.equal(await p.locator('#ov2 [data-layer][aria-pressed=true]').innerText(), name);
        assert.match(await p.locator('#ov2 .ov2-legend').innerText(), /Colour and column height/);
      }
      await p.locator('#ov2 [data-layer=ren]').click();
      // hover card on a map column (pointer devices)
      if (width > 900) {
        // found, shown and read in one step: between two steps the page may redraw or see the real mouse, and closes the box
        const tip = await p.evaluate(() => { const b = document.querySelector('#ov2 .ov2-svg .ov2-col').getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
          document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerType: 'mouse', clientX: x, clientY: y}));
          const t = document.querySelector('#ov2 .ov2-tip:not([hidden])'); return t ? t.innerText : ''; });
        assert.match(tip, /Renewables|No recent data/);
      }
      // a country click pins it in the side panel
      const first = p.locator('#ov2 .ov2-svg .ov2-col').first();
      const code = await first.getAttribute('data-sel');
      await first.focus(); await p.keyboard.press('Enter');
      assert.notEqual(await p.locator('#ov2 .ov2-selname').innerText(), 'Europe', 'selected ' + code);
      await p.locator('#ov2 .ov2-svg .ov2-col[data-sel="' + code + '"]').focus(); await p.keyboard.press('Enter');
      assert.match(await p.locator('#ov2 .ov2-side .ov2-eyebrow').innerText(), /^EUROPE · LATEST · /);
      // every measured link is drawn: one arc per link in the headline "N measured links"
      const links = +((await p.locator('#ov2').innerText()).match(/(\d+) measured links/) || [0, 0])[1];
      assert.equal(await p.locator('#ov2 .ov2-svg .ov2-arc').count(), links, 'arcs = measured links (' + links + ')');
      // flows are coloured by size, and the legend explains the steps
      if (links > 10) assert.ok(await p.locator('#ov2 .ov2-flow').evaluateAll(a => new Set(a.map(x => x.getAttribute('stroke'))).size) >= 3, 'flow colours by size');
      assert.match(await p.locator('#ov2 .ov2-legend').innerText(), /Power flow between countries, GW/);
      // the headline's cheapest and dearest zone agree with the price map (Norway and Sweden included)
      const said = (await p.locator('#ov2').innerText()).match(/cheapest in [^(]*\(€(-?[\d,]+)\/MWh\)(?: and dearest in [^(]*\(€(-?[\d,]+))?/);
      await p.locator('#ov2 [data-layer=price]').click();
      const values = () => p.locator('#ov2 .ov2-svg .ov2-col').evaluateAll(a => a.map(x => +x.getAttribute('aria-label').replace(/^[^:]*: /, '').replace(/[^\d.-]/g, '')));
      const eur = await values();
      if (said && eur.length) {
        assert.equal(+said[1].replace(',', ''), Math.min(...eur), 'cheapest zone in the headline');
        if (said[2]) assert.equal(+said[2].replace(',', ''), Math.max(...eur), 'dearest zone in the headline');
      }
      // gas: hours not reported yet arrive as zeros and must never show as a measured zero
      if (!await p.locator('#ov2 [data-layer=gas]').isDisabled()) {
        await p.locator('#ov2 [data-layer=gas]').click();
        assert.ok(!(await p.locator('#ov2 .ov2-svg .ov2-col').evaluateAll(a => a.map(x => x.getAttribute('aria-label')))).some(t => / 0\.0 GWh/.test(t)), 'no placeholder zeros on the gas layer');
      }
      await p.locator('#ov2 [data-layer=ren]').click();
      // 24 h playback: slider to the first hour, then back to now
      if (await p.locator('#ov2-hour').count()) {
        if (links) {   // a played-back hour draws that hour's flows from the hourly rows
          await p.locator('#ov2-hour').evaluate(s => { s.value = Math.round(+s.max * .75); s.dispatchEvent(new Event('input', {bubbles: true})); });
          // Energy-Charts can be hours behind the generation figures: then the page says that the hour has no flows
          const arcs = await p.locator('#ov2 .ov2-svg .ov2-arc').count(), told = /No cross-border flows are reported for this hour yet/.test(await p.locator('#ov2 .ov2-legend').innerText());
          assert.ok(arcs > 0 !== told, `flows during playback: ${arcs}, ${told}`);
        }
        await p.locator('#ov2-hour').evaluate(s => { s.value = 0; s.dispatchEvent(new Event('input', {bubbles: true})); });
        assert.match(await p.locator('#ov2 .ov2-at').innerText(), /^(\d{1,2} [A-Z][a-z]{2}, )?\d\d:00 UTC$/);
        assert.match(await p.locator('#ov2 .ov2-side').innerText(), /EUROPE AT (\d{1,2} [A-Z]{3}, )?\d\d:00 UTC · /);
        await p.locator('#ov2 [data-play]').click();
        assert.match(await p.locator('#ov2 [data-play]').innerText(), /Pause/);
        await p.locator('#ov2 [data-play]').click();
        await p.locator('#ov2 [data-live]').click();
        assert.match(await p.locator('#ov2 .ov2-at').innerText(), /^(Now|Latest(, (\d{1,2} [A-Z][a-z]{2}, )?\d\d:\d\d UTC)?)$/);
      }
      // freshness under the heading: age only when the newest data is over 2 hours old
      assert.match(await p.locator('#ov2 .ov2-fresh').innerText(), /^(Data|Newest:) \d\d:\d\d UTC( \(\d+ (h|days) ago\))? · \d+ of \d+ countries from the last 7 hours$/);
      // why it's like this: one or two plain sentences, from our data
      const why = await p.locator('#ov2 .ov2-why').innerText();
      assert.match(why, /Renewables (supply \d+ % of the power generated right now|supplied \d+ % of the power generated around )/);
      assert.ok(why.split(/\.\s/).length <= 3, 'one or two sentences: ' + why);
      // notable hours: chips jump the map to that hour, and back to now
      const chips = p.locator('#ov2 .ov2-mkchip');
      const nChips = await chips.count();
      assert.ok(nChips >= 4 && nChips <= 6, 'notable-hour chips: ' + nChips);
      assert.ok(await p.locator('#ov2 .ov2-mk').count() >= nChips, 'markers on the bar');
      const firstChip = chips.first(), label = await firstChip.innerText();
      await firstChip.click();
      assert.equal(await p.locator('#ov2 .ov2-at').innerText().then(t => t.slice(-9, -4)), label.slice(-5), 'jumped to ' + label);
      assert.equal(await p.locator('#ov2 .ov2-mkchip[aria-pressed=true]').count() >= 1, true);
      assert.ok((await p.locator('#ov2 .ov2-mkdetail').innerText()).length > 10);
      await p.locator('#ov2 [data-live]').click();
      // grid frequency and plants running now
      // the data file decides which answer is right: a reading from the last 24 hours, or the plain words that there is none
      const hz = await p.evaluate(async () => (await (await fetch('data/europe-grid-v1.json')).json()).frequency?.latest?.timeUtc);
      const hours = hz ? (Date.now() - Date.parse(hz)) / 36e5 : Infinity, freq = await p.locator('#ov2-freq').innerText();
      if (hours < 23.9) assert.match(freq, /\d{2}\.\d{3}\s*Hz[\s\S]*mHz from 50 Hz[\s\S]*Energy-Charts/);
      if (hours > 24) { assert.match(freq, /No frequency reading from the last 24 hours/); assert.doesNotMatch(freq, /\d{2}\.\d{3}\s*Hz[\s\S]*mHz from/); }
      assert.match(await p.locator('#ov2-plants').innerText(), /ESTIMATE[\s\S]*(Largest plants by estimated output now|still being collected|No country has generation figures from the last 6 hours)/i);
      // charts are all present; none of them is empty because of a script error
      assert.equal(await p.locator('#ov2 section.ov2-card h2').count(), 10);   // 9 charts + Today in energy
      // World view: monthly layers
      await p.locator('#ov2 [data-view=world]').click();
      await p.waitForFunction(() => /Highest/.test(document.querySelector('#ov2 .ov2-side')?.innerText || ''), null, {timeout: 30000});
      assert.deepEqual(await p.locator('#ov2 [data-layer]').allInnerTexts(), ['Wind + solar', 'Wind', 'Solar', 'Crude oil output', 'Refining']);
      await p.locator('#ov2 [data-layer=solar]').click();
      assert.match(await p.locator('#ov2 .ov2-side').innerText(), /WORLD · SOLAR[\s\S]*Highest/);
      await p.locator('#ov2 [data-view=europe]').click();
      await p.locator('#ov2 .ov2-kpi').first().waitFor();
      // the old Norway panel is replaced by "Europe and the world"
      // one map standard: five numbered legend steps + no data, and price columns per bidding zone
      assert.equal(await p.locator('#ov2 .ov2-legend > .ov2-lg').count(), 6);
      assert.equal(await p.locator('#ov2 .ov2-legend-f .ov2-lg').count(), 5);   // flow sizes
      await p.locator('#ov2 [data-layer=price]').click();
      assert.match(await p.locator('#ov2 .ov2-legend').innerText(), /one column per bidding zone/);
      assert.match(await p.locator('#ov2 .ov2-side').innerText(), /EUROPE · LATEST · PRICE[\s\S]*average of \d+ bidding zones/);
      await p.locator('#ov2 [data-layer=ren]').click();
      assert.equal(await p.locator('#energyMap').isVisible(), false);
      assert.equal(await p.locator('#enKpis').isVisible(), false);
      await p.locator('#ov2w').scrollIntoViewIfNeeded();
      await p.locator('#ov2w section.ov2-card h2').first().waitFor({timeout: 60000});
      assert.deepEqual(await p.locator('#ov2w section.ov2-card h2').allInnerTexts(), ['Prices across Europe today', 'Renewable share, country by country', 'A month of gas',
        'Wind and solar, worldwide', 'Crude oil prices', 'Tankers counted in the chokepoints', 'Largest crude oil producers', 'The US grid by region']);
      assert.ok(await p.locator('#ov2w .ov2-heat').count() === 2, 'two heatmaps');
      // World view: oil layers
      await p.locator('#ov2 [data-view=world]').click();
      await p.locator('#ov2 [data-layer=crude]').click();
      assert.match(await p.locator('#ov2 .ov2-side').innerText(), /WORLD · CRUDE OIL OUTPUT[\s\S]*Highest/);
      await p.locator('#ov2 [data-view=europe]').click();
      // other workspaces do not show the overview
      await p.goto(base + '?old=1#hydro', {waitUntil: 'domcontentloaded'});
      await p.waitForFunction(() => document.body.dataset.workspace === 'hydro');
      assert.equal(await p.locator('#ov2').isVisible(), false);
      assert.equal(await p.locator('#ov2w').isVisible(), false);
      // sidebar scope links still work by URL
      await p.goto(base + '?old=1&scope=region%3AWorld', {waitUntil: 'domcontentloaded'});
      await p.locator('#ov2 [data-view=world][aria-pressed=true]').waitFor({timeout: 60000});
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll at ' + width);
      assert.deepEqual(errors, []);
      console.log('PASS overview v2 map, layers, playback and World view', width);
      await p.unrouteAll({behavior: 'ignoreErrors'});   // a briefing still on its way is dropped
      await p.close();
    }
  } finally {
    // requests the test still answers are dropped only now: one that fails during the test still fails it, and a failed check is shown with its own reason
    await Promise.all(browser.contexts().flatMap(c => c.pages()).map(p => p.unrouteAll({behavior: 'ignoreErrors'})));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
