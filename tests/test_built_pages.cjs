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
