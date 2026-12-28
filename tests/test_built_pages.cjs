// The pages about what is being built: their rules and their files, without a browser. In a browser: test_built_pages_browser.cjs.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..'), read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

{ // Data centres: published shares only, measured before estimated, and nothing for a country without a figure
  const { TWO, share, mix, find, the } = require('../data-centres-page.js'), P = read('data/data-centre-power-v1.json'), R = read('data/region-power-v1.json'), D = read('data/world-map/data-centres-v1.json');
  const ie = share(P, 'IE'); assert.equal(ie.measured, true); assert.equal(ie.year, 2025); assert.ok(Math.abs(ie.v - 7663 / 32986 * 100) < 1e-9); assert.equal(share(P, 'US').measured, false); assert.equal(share(P, 'NO'), null, 'no figure, not zero'); assert.equal(share(null, 'IE'), null);
  for (const q of P.shares) { assert.deepEqual(q.rows.map(r => r[0]), P.shares[0].rows.map(r => r[0])); for (const r of q.rows) assert.ok(r[1] > 0 && r[1] < 30, q.name); }
  for (const q of P.measured) for (const r of q.rows) assert.ok(r[1] > 0 && r[1] < r[2]);
  assert.ok(Math.abs(P.world.share - P.shares.find(q => q.k === 'world').rows.slice(-1)[0][1]) < .01, 'one figure for the world, not two'); assert.ok(P.world.nextYear > P.world.year);
  for (const s of [P.world, P.shareSource, ...P.measured]) { assert.match(s.url, /^https:[/][/]/); assert.equal(s.license, 'CC BY 4.0'); }
  const m = mix(R, 'IE'); assert.ok(Math.abs(m.fuels.reduce((a, f) => a + f[2], 0) - 100) < 1e-6); assert.ok(m.fuels.every((f, i) => !i || f[1] <= m.fuels[i - 1][1])); assert.equal(mix(R, 'XX'), null);
  const lost = D.countries.filter(c => c[0] !== '??' && !mix(R, c[0])).map(c => c[0]); assert.ok(lost.length < 8, 'countries without a list of plants: ' + lost);
  assert.equal(find(D, '', '').length, D.sites); assert.ok(find(D, 'NO', '').every(r => r[4] === 'NO')); assert.match(String(find(D, '', 'EQUINIX')[0].slice(2, 4)), /equinix/i); assert.equal(find(D, '', 'no such name anywhere').length, 0);
  assert.equal(TWO.DE, 'DEU'); assert.equal(the('United States'), 'the United States'); assert.equal(the('Ireland'), 'Ireland'); console.log('ok - data centres');
}

{ // Manufacturing: every project and every piece of news has its words, its place and a step we know
  const M = require('../manufacturing.js'), P = read('data/grid-manufacturing-projects-v1.json'), G = read('data/grid-supply-v1.json');
  assert.deepEqual(P.rows.map(r => r.id).sort(), Object.keys(M.WORDS).sort(), 'a new project needs words and a place in manufacturing.js');
  for (const r of P.rows) { assert.ok(M.STEPS[r.status], r.status); const [x, y] = M.WORDS[r.id][0]; assert.ok(r.country === 'US' ? x > -125 && x < -66 && y > 24 && y < 50 : x > 5 && x < 25 && y > 47 && y < 70, r.id); r.metrics.forEach(m => assert.ok(M.amount(m), m[2])); assert.doesNotMatch(M.ready(r.target), /undefined/); }
  for (const e of G.events) { assert.ok(M.EVENTS[e.kind], e.kind); assert.ok(M.NEWS[e.company], e.company + ' needs words in manufacturing.js'); } assert.equal(G.watch.length, M.MAKERS.length);
  assert.equal(M.ready('2027-Q2'), 'Spring 2027'); assert.equal(M.ready(null), 'Not said'); assert.equal(M.amount(['', 528, 'USDm']), '528 million dollars'); assert.equal(M.amount(['', 25, 'percent_upper_bound']), 'up to 25 % more'); assert.equal(M.pick(P.rows, 'cables', '').length, 2); console.log('ok - manufacturing');
}

{ // Grid supply chains: every figure of the file has its words, and no word is left with a hole
  const C = require('../grid-supply-chains.js'), G = C.withNewer(read('data/grid-supply-v1.json')); assert.equal(G.indicators.length, read('data/grid-supply-v1.json').indicators.length + 1, 'Statnett’s newer plan');
  assert.deepEqual(G.indicators.map(r => r.id).sort(), Object.keys(C.WORDS).sort(), 'a new figure needs words in grid-supply-chains.js');
  for (const r of G.indicators) { const w = C.words(r); assert.ok(C.PLACES[w.place], r.id); assert.doesNotMatch(w.value + w.note, /NaN|undefined|[{}]/, r.id); assert.ok(G.sources[r.source], r.id); }
  for (const id of [...C.LINES, ...C.MONEY]) assert.ok(C.PLACES[C.WORDS[id][0]][1], id); assert.equal(C.times(119, 38), 'about 3 times as many as today'); assert.equal(C.times(2820, 5649), 'about 50 % of what stands there today');
  console.log('ok - grid supply chains');
}

{ // Materials and trade: the sums are the file's own, dollars and euros stay apart, and every code has a name
  const M = require('../materials-trade.js'), T = read('data/grid-equipment-trade-v1.json'), W = read('data/equipment-port-imports-v1.json'), P = read('data/transformer-ppi-v1.json'), D = read('data/grid-procurement-v1.json');
  assert.deepEqual(T.groups.map(q => q.hs6).sort(), Object.keys(M.GROUPS).sort());
  for (const G of T.groups) for (const to of ['us', 'year', 'month']) { const t = M.trade(T, G.hs6, to), sum = a => a.reduce((n, r) => n + r[1], 0); assert.equal(t.cur, to === 'us' ? '$' : '€'); assert.ok(Math.abs(sum(t.from) - sum(t.into)) < 1); assert.ok(Math.abs(sum(t.from) + t.unknown - t.total) < 1); }
  for (const c of W.categories) { const w = M.ways(W, c.hs6); if (w) assert.ok(w.ship + w.air + w.land === w.total && w.land >= 0, c.hs6); }
  const p = M.prices(P); p.series.forEach(s => { assert.equal(s.v[0], 100); assert.equal(s.v.length, p.months.length); });
  for (const k of Object.keys(D.codes)) assert.ok(M.KINDS[k], k); for (const r of D.rows) { assert.ok(M.STAGE[r.noticeType]); r.buyerCountries.forEach(k => assert.ok(M.LANDS[k], k + ' needs a name in materials-trade.js')); }
  assert.equal(M.notices(D.rows, {}).length, D.rows.length); const a = M.arc([0, 0], [90, 0]); assert.ok(Math.abs(a[14][0] - 45) < 1e-6); assert.equal(M.cash(12345678900, '€'), '€12.3 billion'); assert.equal(M.cash(5e4, '$'), 'under $0.1 million'); console.log('ok - materials and trade');
}
