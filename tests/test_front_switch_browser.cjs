// index.html with the new front page switched on: the top menu, plain links to the places that left the menu, old addresses of "Generation and flows",
// the other parts as before, and ?old=1 with everything as it was.
// Run: python -m http.server 8765, then ENERGY_TEST_URL=http://127.0.0.1:8765/ node tests/test_front_switch_browser.cjs
'use strict';
const assert = require('node:assert/strict'), { chromium } = require('playwright'), base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8765/';
const TEN = ['map.html', 'index.html?old=1#energyMap', 'energy-map.html?region=europe', 'energy-map.html?region=north-america', 'energy-map.html?region=south-america', 'energy-map.html?region=asia', 'energy-map.html?region=china', 'fuel-prices.html#pump', 'history.html#chartLab', 'data.html#sources', 'data.html#datasets'];
(async () => {
  const browser = await chromium.launch(); let n = 0; const ok = s => { n++; console.log('ok -', s); };
  try {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const p = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(e.message));
      const seen = s => p.locator(s).first().isVisible(), at = async a => { await p.goto('about:blank'); await p.goto(new URL(a, base).href, { waitUntil: 'domcontentloaded' }); };
      await at('index.html'); await p.locator('#ov2 .nl-m-canvas').waitFor({ timeout: 45000 });
      assert.deepEqual([await seen('.nl-top'), await seen('#enNav'), await seen('.en-top')], [true, false, false]);
      for (const h of TEN) assert.ok(await seen(`.fp-places a[href="${h}"]`), h);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
      const box = await p.locator('#ov2 .nl-map').boundingBox(); assert.ok(box.x === 0 && box.width === width, 'the map has the full width'); ok(`front page ${width}`);

      await p.evaluate(() => { location.hash = '#grid'; }); await p.waitForURL('**/power-flows.html');
      for (const [from, to] of [['index.html#grid', 'power-flows.html'], ['index.html?country=NO#grid', 'power-flows.html?country=NO'], ['index.html#gridFinland', 'power-flows.html#gridFinland'], ['#gridNordic', 'power-flows.html#gridNordic'], ['#prices', 'power-prices.html'], ['index.html?zone=NO3#day', 'power-prices.html?zone=NO3#day'], ['#priceZones', 'power-prices.html#priceZones'], ['#calculators', 'calculators.html'], ['#plants', 'power-plants.html'], ['#countries', 'countries.html'], ['index.html?area=NO2#hydro', 'hydro.html?area=NO2'], ['#hydroLab', 'hydro.html#hydroLab'], ['#weather', 'weather.html'],
        ['#gas', 'gas.html'], ['#gasWeeks', 'gas.html#gasWeeks'], ['#fuels', 'fuel-prices.html#fuels'], ['index.html#pump', 'fuel-prices.html#pump'], ['index.html?economics_company=equinor#market', 'company-economics.html?economics_company=equinor'], ['#datasets', 'data.html#datasets'], ['#sources', 'data.html#sources'],
        ['index.html#news', 'planned-projects.html'], ['index.html?area=gb#news', 'planned-projects.html?area=gb'], ['#plBritain', 'planned-projects.html#plBritain'], ['#history', 'history.html'], ['#chartLab', 'history.html#chartLab'], ['#demand', 'demand-scenarios.html'], ['#analyst', 'research-assistant.html'],
        ['index.html#energyMap', 'map.html'], ['#atlas', 'map.html'], ['#solar', 'wind-solar.html'], ['#renewables', 'wind-solar.html'], ['#companies', 'company-economics.html'], ['solar-wind.html', 'wind-solar.html'], ['solar-wind.html#ember-world', 'wind-solar.html#wsAll'], ['solar-wind.html#norway-renewables', 'wind-solar.html#wsNo'], ['solar-wind.html#state-renewables', 'wind-solar.html#wsUs'], ['solar-wind.html#renew-generation', 'wind-solar.html#wsDk'], ['solar-wind.html#gb-generation', 'wind-solar.html#gb-generation'], ['solar-wind.html#renew-inventory', 'wind-solar.html#wsPlants'], ['solar-wind.html#renew-places', 'wind-solar.html#wsPlants'], ['solar-wind.html#swMethod', 'wind-solar.html#wsSources'], ['grid-supply.html', 'grid-supply-chains.html'],
        ['grid-supply.html#summary', 'outlook.html'], ['grid-supply.html#global-requirements', 'outlook.html#global-requirements'], ['grid-supply.html#materials-trade', 'materials-trade.html'], ['grid-supply.html#producer-prices', 'materials-trade.html#producer-prices'], ['grid-supply.html#demand', 'grid-supply-chains.html'], ['grid-supply.html#companies', 'manufacturing.html'],
        ['#asset/nve/53', 'power-plants.html#asset/nve/53'], ['power-map.html?region=china', 'energy-map.html?region=china'], ['power-map.html?region=europe&country=NO', 'energy-map.html?region=europe&country=NO']]) {
        await at(from); await p.waitForURL('**/' + to); await p.locator('main, .maplibregl-map').first().waitFor(); const id = to.split('#')[1]; if (id && !id.includes('/')) await p.locator('#' + id).waitFor(); }
      ok(`old addresses lead to the pages that took over ${width}`);

      await at('index.html?old=1'); await p.locator('#ov2 .ov2-kpis').waitFor({ timeout: 45000 });
      assert.deepEqual([await seen('.nl-top'), await seen('.en-top'), await seen('.fp-places'), await p.locator('#ov2 .nl-map').count()], [false, true, false, 0]);
      await at('index.html?old=1#grid'); await p.locator('#grid').waitFor({ timeout: 45000 }); assert.match(p.url(), /index\.html\?old=1#grid$/); for (const [a, id] of [['index.html?old=1#prices', '#priceNow'], ['index.html?old=1#calculators', '#calculators'], ['index.html?old=1#plants', '#plants'], ['index.html?old=1#countries', '#countries'], ['index.html?old=1#hydro', '#hydroNow'], ['index.html?old=1#weather', '#waAnswer'], ['index.html?old=1#gas', '#gasAtlas'], ['index.html?old=1#market', '#coAnswer'], ['index.html?old=1#sources', '#sources'], ['power-map.html?old=1&region=china', 'body.pm h1']]) { await at(a); await p.locator(id).first().waitFor({ timeout: 45000 }); assert.ok(p.url().endsWith(a), p.url()); }
      ok(`everything as it was with ?old=1 ${width}`);
      assert.deepEqual(errors, []); await p.close();
    }
    // the map's script is lost the first time: every new page asks for it again and has its map, without an error
    for (const page of ['power-prices.html', 'calculators.html', 'power-plants.html', 'internet.html', 'transformers.html', 'countries.html', 'hydro.html', 'weather.html', 'wind-solar.html', 'data-centres.html', 'materials-trade.html', 'grid-supply-chains.html', 'manufacturing.html', 'near.html', 'planned-projects.html', 'outlook.html', 'us-grid.html', 'gas.html', 'oil.html', 'fuel-prices.html', 'company-economics.html']) {
      const p = await browser.newPage({ reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(e.message)); let i = 0; await p.route('**/map-frame.js*', r => (i++ ? r.continue() : r.abort()));
      await p.goto(new URL(page, base).href, { waitUntil: 'domcontentloaded' }); await p.locator('.nl-m-canvas').first().waitFor({ timeout: 45000 }); assert.equal(i, 2, page); assert.equal(await p.locator('#npLost').count(), 0); assert.deepEqual(errors, [], page); await p.close();
    } ok('a lost script is asked for again on the new pages');
    console.log(`PASS ${n} checks of the switched front page`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
