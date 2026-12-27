// The figures behind the Generation & flows page (grid-answer.js), without a browser.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), G = require('../grid-answer.js');
const NOW = Date.parse('2026-12-24T22:50:00Z'), H = 3600e3, iso = h => new Date(NOW - h * H).toISOString();
const st = (by, flows, more) => ({ grid: { checkedAt: iso(0), since: Object.fromEntries(Object.keys(by).map(k => [k, iso(.2)])), byCountry: by, flows, ...more } });
const eg = (h, load, mix, net = null) => ({ intervalMinutes: 60, latest: { timeUtc: iso(h), loadMw: load, netImportMw: net, mixMw: mix } }), back = o => ({ countries: {}, flows: {}, backup: { countries: Object.fromEntries(Object.entries(o).map(([k, c]) => [k, { source: 'ENTSO-E', ...c }])) } });
// every other neighbour of k with a reported 0, so that the reading is whole
const rest = (k, ...has) => G.TO[k].filter(c => !has.includes(c)).map(c => ({ from: c, to: k, mw: 0 }));
const see = (d, e, k, gb = null) => G.picture(d, e, gb, k, NOW);

// measured: only borders with other countries count, EN is Great Britain, and the sum has a sign
const no = st({ NO: { hydro: 11000, wind: 1500, consumption: 16100 } }, [{ from: 'SE3', to: 'NO1', mw: 2000 }, { from: 'NO4', to: 'SE1', mw: 300 }, { from: 'EN', to: 'NO2', mw: 1900 }, { from: 'NO2', to: 'NO1', mw: 900 }, ...rest('NO', 'SE', 'GB')]);
let P = see(no, null, 'NO'); assert.deepEqual([P.kind, P.net, P.b.nb], ['measured', 3600, [{ k: 'GB', mw: 1900 }, { k: 'SE', mw: 1700 }]]); assert.equal(P.make.made, 12500); assert.equal(P.gap, null);
assert.equal(G.netText(P), 'Takes in 3.6 GW, most from Great Britain (1.9 GW).'); assert.equal(G.madeText(P.make), 'mostly from water (88 %)');
// a border whose direction is not certain: no sum is made
P = see(st(no.grid.byCountry, no.grid.flows, { flowsUnconfirmed: [{ areas: ['NO2', 'DK1'], mw: 800 }] }), null, 'NO'); assert.deepEqual([P.kind, P.net, P.b.unsure], ['part', null, [{ k: 'DK', mw: 800 }]]); assert.match(G.netText(P), /do not know/);

// what is made and used is the figure every page shows; Statnett's own reading only when that one is older than 7 hours
const se = st({ SE: { hydro: 12900, nuclear: 5960, consumption: 19140 } }, [{ from: 'SE4', to: 'DK2', mw: 4300 }, ...rest('SE', 'DK')]);
P = see(se, back({ SE: eg(2, 14100, { hydro: 13200, nuclear: 5960 }) }), 'SE'); assert.deepEqual([P.make.src, P.make.used, P.net, P.gap], ['ENTSO-E', 14100, -4300, null]);
P = see(se, back({ SE: eg(12, 14100, { hydro: 13200, nuclear: 5960 }) }), 'SE'); assert.equal(P.make.src, 'Statnett');
// Statnett's use for Sweden is wrong: never shown, but worked out from made and the borders, and called an estimate; not known without certain borders
assert.deepEqual([P.make.used, P.make.usedKind, P.net, P.gap], [18860 - 4300, 'estimated', -4300, null]);
P = see(st(se.grid.byCountry, se.grid.flows, { flowsUnconfirmed: [{ areas: ['SE4', 'PL'], mw: 300 }] }), null, 'SE'); assert.deepEqual([P.make.used, P.make.usedKind, P.net, P.kind], [null, 'unknown', null, 'part']);
const N = require('../generation-now.js'), two = { ...se.grid, byCountry: { ...se.grid.byCountry, NO: { hydro: 11000, consumption: 16100 } } };
assert.equal(N.useTogether(two), 'about 30,700 MW used (Sweden estimated)'); assert.equal(N.useTogether({ ...two, flows: [] }), 'use not known now'); assert.equal(N.useTogether({ byCountry: { NO: { hydro: 1, consumption: 16100 } } }), '16,100 MW used'); assert.equal(N.useTogether(null), 'use not known now');
let all = N.newest(null, two, null, NOW); assert.deepEqual([], Object.keys(all)); all = N.newest(null, { grid: two }, null, NOW); assert.deepEqual([all.SE.loadMw, all.SE.loadKind, all.NO.loadMw, all.NO.loadKind], [14560, 'estimated', 16100, 'measured']);
// figures from the same hour that do not add up are said to: 16100 used, 11000 made, 1000 taken in
P = see(st({ NO: { hydro: 11000, consumption: 16100 } }, [{ from: 'SE3', to: 'NO1', mw: 1000 }, ...rest('NO', 'SE')]), null, 'NO'); assert.equal(P.gap, 4100);
// a cable that Statnett's reading does not have (it writes 0 for Norway's sea cables, and zeros are not in our file) is missing, never zero: no total
const land = st(no.grid.byCountry, [{ from: 'SE3', to: 'NO1', mw: 2700 }, { from: 'FI', to: 'NO4', mw: 30 }]); P = see(land, null, 'NO'); assert.deepEqual([P.kind, P.net, P.gap, P.b.gone], ['part', null, null, ['DK', 'DE', 'NL', 'GB']]);
// then the reading with the most borders is used, although it is a little older; and a whole one goes before both
const more = (net, nb, missing) => ({ countries: {}, flows: { NO: { intervalMinutes: 60, source: 'ENTSO-E', missing, neighbours: Object.keys(nb).map(c => ({ id: c, code: c })), latest: { timeUtc: iso(2), netImportMw: net, byNeighbourMw: nb } } } });
P = see(land, more(null, { SE: 2664, DE: 1210, DK: 254, NL: 357, FI: 33 }, ['GB']), 'NO'); assert.deepEqual([P.b.src, P.net, P.b.gone, P.b.nb.length], ['ENTSO-E', null, ['GB'], 5]);
P = see(land, more(5000, { SE: 2664, DE: 1210, DK: 254, NL: 357, FI: 33, GB: 482 }, []), 'NO'); assert.deepEqual([P.b.src, P.kind, P.net], ['ENTSO-E', 'measured', 5000]);

// estimated: a direction only when the gap is larger than the country's own usual error, and 5 %
const one = (k, load, made) => see(null, back({ [k]: eg(2, load, { gas: made }) }), k);
P = one('FR', 50000, 60000); assert.deepEqual([P.kind, P.net, P.give], ['estimated', -10000, 2500]); assert.equal(G.netText(P), 'Probably sends out power, about 10.0 GW. We do not know to whom.');
assert.equal(one('FR', 50000, 48000).kind, 'balance'); P = one('IT', 20000, 16100); assert.deepEqual([P.kind, P.net, P.est], ['unsure', null, 3900]); assert.match(G.netText(P), /^Used 3\.9 GW more than it made\. The figures are too rough/);
assert.equal(one('IT', 20000, 14000).kind, 'estimated'); assert.equal(one('NO', 20000, 10000).kind, 'none', 'no error known for this country: nothing is guessed'); assert.equal(see(null, back({ FR: eg(2, null, { gas: 5 }) }), 'FR').kind, 'none');
Object.values(G.ERR).forEach(v => assert.ok(v >= 5 && v < 40)); Object.keys(G.ERR).forEach(k => assert.ok(G.C[k], k));

// measured goes before estimated; border figures older than 7 hours are only kept as old; nothing older than 7 hours is the answer
const flows = h => ({ intervalMinutes: 60, neighbours: [{ id: 'germany', code: 'DE' }], latest: { timeUtc: iso(h), netImportMw: -9000, byNeighbourMw: { germany: -9000 } } });
P = see(null, { ...back({ FR: eg(2, 50000, { gas: 60000 }) }), flows: { FR: flows(3) } }, 'FR'); assert.deepEqual([P.kind, P.net, P.b.src], ['measured', -9000, 'Energy-Charts']);
P = see(null, { ...back({ FR: eg(2, 50000, { gas: 60000 }) }), flows: { FR: flows(9) } }, 'FR'); assert.deepEqual([P.kind, P.b, P.old.net], ['estimated', null, -9000]);
// borders from ENTSO-E while Energy-Charts is hours behind: named as the source, and with a border missing there is no measured net, only the estimate
const est = (h, by, missing = [], more) => ({ source: 'ENTSO-E', intervalMinutes: 60, missing, neighbours: ['DE', 'ES', 'BE'].map(c => ({ id: c, code: c })), latest: { timeUtc: iso(h), netImportMw: missing.length ? null : Object.values(by).reduce((a, x) => a + x, 0), byNeighbourMw: by }, hourly: [], ...more });
const both = (f, o) => { const e = { ...back({ FR: eg(2, 50000, { gas: 60000 }) }), flows: { FR: flows(30), PL: flows(30) } }; e.backup.flows = { FR: f, ...o }; return e; };
P = see(null, both(est(2, { DE: -7000, ES: -3000 })), 'FR'); assert.deepEqual([P.kind, P.net, P.b.src], ['measured', -10000, 'ENTSO-E']);
P = see(null, both(est(2, { DE: -7000 }, ['ES', 'GB'])), 'FR'); assert.deepEqual([P.kind, P.net, P.b.net, P.b.gone], ['estimated', -10000, null, ['ES', 'GB']]); assert.match(G.netText(P), /Not every border has a figure/);
P = see(null, { ...both(est(2, { DE: -7000 }, ['GB'])), backup: { countries: {}, flows: { FR: est(2, { DE: -7000 }, ['GB']) } } }, 'FR'); assert.deepEqual([P.kind, P.net], ['part', null]);
// every page: a border once, from the first country that has it, a row past the page's limit never stands in the way of the other side, and rows left a day behind are not shown next to today's
let L = N.links(both(est(2, { DE: -7000 }), { DE: est(3, { ES: 5 }, [], { neighbours: [{ id: 'ES', code: 'ES' }, { id: 'FR', code: 'FR' }], latest: { timeUtc: iso(1), byNeighbourMw: { FR: 6500, ES: 5 } } }) }));
assert.deepEqual(Object.keys(L).sort(), ['DE-ES', 'DE-FR']); assert.deepEqual([L['DE-FR'].from, L['DE-FR'].to, L['DE-FR'].mw, L['DE-FR'].src], ['FR', 'DE', 7000, 'ENTSO-E']);
const age = h => new Date(Date.now() - h * H).toISOString(), two2 = { flows: { FR: { ...flows(0), latest: { timeUtc: age(8), byNeighbourMw: { germany: -9000 } } }, DE: { neighbours: [{ id: 'france', code: 'FR' }], latest: { timeUtc: age(2), byNeighbourMw: { france: 8000 } } } } };
assert.deepEqual([N.links(two2)['DE-FR'].mw, N.links(two2, 7 * H)['DE-FR'].mw], [9000, 8000]);
L = N.links({ flows: { FR: flows(30), PL: flows(30) } }); assert.deepEqual([Object.keys(L).sort(), L['DE-FR'].src], [['DE-FR', 'DE-PL'], 'Energy-Charts']); assert.deepEqual(N.links(null), {});
// each link names its own source: the border with Great Britain comes from Elexon, also where the rest of the country is ENTSO-E's
L = N.links({ backup: { flows: { FR: { source: 'ENTSO-E', neighbours: [{ id: 'DE', code: 'DE', source: 'ENTSO-E' }, { id: 'GB', code: 'GB', source: 'Elexon' }], latest: { timeUtc: iso(1), byNeighbourMw: { DE: 100, GB: -600 } } } } } });
assert.deepEqual([L['DE-FR'].src, L['FR-GB'].src, L['FR-GB'].from, L['FR-GB'].mw], ['ENTSO-E', 'Elexon', 'FR', 600]);
// Ireland has only cables to Great Britain: Elexon is named and linked
P = see(null, { backup: { countries: {}, flows: { IE: { source: 'Elexon', intervalMinutes: 60, missing: [], neighbours: [{ id: 'GB', code: 'GB', source: 'Elexon' }], latest: { timeUtc: iso(1), netImportMw: 775, byNeighbourMw: { GB: 775 } } } } } }, 'IE');
assert.deepEqual([P.b.src, /elexon/.test(P.b.url), P.net], ['Elexon', true, 775]);
P = see(null, back({ FR: eg(9, 50000, { gas: 60000 }) }), 'FR'); assert.deepEqual([P.make, P.kind], [null, 'none']); assert.ok(P.lastMake);
const nothing = see(null, null, 'FR'); assert.deepEqual([nothing.make, nothing.kind, nothing.net], [null, 'none', null]);

// Great Britain: only cables that bring power in are in the file, so never a sum
const gb = { intervalMinutes: 30, rows: [{ startUtc: iso(.7), fuels: { WIND: 13000, CCGT: 3000, OCGT: 0, INTFR: 1200, INTELEC: 600, INTNEM: 0 } }] }; P = see(null, null, 'GB', gb);
assert.deepEqual([P.kind, P.net, P.make.used, P.make.made, P.b.nb], ['part', null, null, 16000, [{ k: 'FR', mw: 1800 }]]);
assert.deepEqual(G.parts({ windOnshore: 3, windOffshore: 1, gas: 4, solar: 0, coal: null }).map(x => [x.g, x.mw, x.share]), [['wind', 4, 50], ['gas', 4, 50]]);

// the real files: every country gives an answer, and no figure is invented
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', f), 'utf8')), d = read('energy.json'), e = read('europe-grid-v1.json'), b = read('gb-fuel-mix-v1.json'), then = Date.parse(d.generated) + 3e5;
for (const k of Object.keys(G.C)) { const p = G.picture(d, e, b, k, then); assert.doesNotMatch(G.netText(p) + (p.make ? G.madeText(p.make) : ''), /NaN|undefined|null|Infinity/, k); if (p.net == null) assert.doesNotMatch(G.netText(p), /^(Takes in|Sends out|Probably)/, k); }
console.log('PASS the figures of generation and flows');
