// Visual standard v2 (13 Dec 2026): overview layout rules — wide page, map as tall as the readings
// column within limits, sticky map kept, KPI cards split into value + unit with time and source.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {overviewMapHeight, splitReading, headlineReadings} = require('../visual-terminal.js');
const root = path.join(__dirname, '..');

// Map height: follows the readings column, at least 640 px, at most the viewport under the sticky header.
assert.equal(overviewMapHeight(900, 1440, 77), 900);          // readings fit the screen: equal heights
assert.equal(overviewMapHeight(1107, 1080, 77), 987);         // long readings: map fills the screen (1080 - 77 - 16)
assert.equal(overviewMapHeight(400, 1440, 77), 640);          // short readings: minimum height
assert.equal(overviewMapHeight(1107, 700, 77), 640);          // short screen: still the minimum
assert.equal(overviewMapHeight(800, 1440, undefined), 800);   // no sticky header
assert.equal(overviewMapHeight(NaN, 1080, 77), null);
assert.equal(overviewMapHeight(800, undefined, 77), null);
console.log('PASS overview map height rule');

// KPI value + unit split; anything else stays whole.
assert.deepEqual(splitReading('21.59 GW'), {num: '21.59', unit: 'GW'});
assert.deepEqual(splitReading('61.6%'), {num: '61.6', unit: '%'});
assert.deepEqual(splitReading('1,234.5 MW'), {num: '1,234.5', unit: 'MW'});
assert.deepEqual(splitReading('-0.02 NOK/kWh'), {num: '-0.02', unit: 'NOK/kWh'});
assert.deepEqual(splitReading('Unavailable'), {num: 'Unavailable', unit: ''});
assert.deepEqual(splitReading(null), {num: '', unit: ''});
console.log('PASS KPI value and unit split');

// Each headline card carries its own observation time; values are unchanged.
const head = {cards: [{label: 'Consumption', value: 21590, unit: 'MW', period: '2026-12-13T21:51:19+00:00'}]};
const nor = {publication: {sources: {reservoirs: 'NVE / NLOD'}}, reservoirs: {year: 2026, week: 49, national: {fill: .616}}};
const rows = headlineReadings('country:NOR', head, nor);
assert.equal(rows[0].value, '21.59 GW');
assert.equal(rows[0].time, '2026-12-13 21:51 UTC');
assert.equal(rows[1].value, '61.6%');
assert.equal(rows[1].time, '2026 W49');
assert.equal(headlineReadings('country:NOR', {cards: [{...head.cards[0], period: 'not a time'}]}, null)[0].time, null);
console.log('PASS KPI card time per card');

// The stylesheet is linked last, shipped in the public build, and carries the layout rules.
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'overview-layout.css'), 'utf8');
const build = fs.readFileSync(path.join(root, 'scripts', 'build_public_site.py'), 'utf8');
const links = [...html.matchAll(/<link rel="stylesheet" href="([^"?]+)/g)].map(m => m[1]);
assert.equal(links.at(-1), 'overview-layout.css', 'overview-layout.css must load after the older overview rules');
assert.match(build, /\boverview-layout\.css\b/, 'public build allowlist');
assert.match(css, /max-width:2400px/);
assert.match(css, /min-height:640px/);
assert.match(css, /position:sticky;top:var\(--overview-sticky-top/);
assert.match(css, /height:var\(--overview-map-h,/);
assert.match(css, /@media \(max-width:520px\)/);
console.log('PASS overview layout stylesheet wiring');
