// The layer "How often the power goes out": which figures it may show, and what it says when it has none.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')), H = require('../outage-history.js');
const history = read('data/outage-history-v1.json'), get = async u => read(u), middle = l => { const s = [...l].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
(async () => {
  let j = await H.layer(history, get); const of = (j, id) => j.data.features.find(f => f.properties.id === id).properties;
  const unclear = history.sources.filter(s => !s.licenceClear).map(s => s.credit); assert.ok(unclear.length);
  assert.equal(j.data.features.length, 341, '290 municipalities, 50 states and Washington DC'); assert.equal(j.count, 341);
  assert.deepEqual([...new Set(j.data.features.map(f => f.properties.country))], ['SE', 'US']);
  for (const c of unclear) assert.ok(!j.attribution.includes(c.replace('Source: ', '')), 'terms not clear: ' + c);
  assert.match(j.attribution, /Energimarknadsinspektionen[\s\S]*SCB[\s\S]*Energy Information Administration[\s\S]*Census/);
  // a typical year is the middle one, and each way of counting has its own colours
  const sorsele = history.areas.filter(r => r.name === 'Sorsele').map(r => r.minutes); assert.equal(of(j, history.areas.find(r => r.name === 'Sorsele').geo).value, middle(sorsele));
  const se = history.scales['se-long-unplanned'], us = history.scales['us-all']; j.data.features.forEach(f => { const p = f.properties; assert.ok((p.country === 'SE' ? se : us).colours.includes(p.color), p.name); });
  assert.ok(!se.colours.some(c => us.colours.includes(c)));
  assert.deepEqual([0, 29.9, 30, 59, 60, 240, 9999].map(v => H.step(v, se.minutes)), [0, 0, 1, 1, 2, 4, 4]);
  // storms in or out changes the United States only
  const all = of(j, 'US-WV').value, sweden = of(j, 'SE-0114').value; j = H.set('storms', 'normal'); assert.ok(of(j, 'US-WV').value < all); assert.equal(of(j, 'SE-0114').value, sweden); H.set('storms', 'all');
  // a year that a country does not have: grey, never "few power cuts"
  j = H.set('year', '2016'); assert.equal(of(j, 'US-WV').value, null); assert.equal(of(j, 'US-WV').color, history.unknownColour); assert.equal(of(j, 'SE-0114').value, 17.6); assert.equal(j.count, 290);
  assert.match(H.details(of(j, 'US-WV')).find(r => r[0] === 'No power')[1], /no figure/); H.set('year', 'typical');
  assert.equal(H.value([{ year: 1, minutes: 5 }, { year: 2, minutes: 9 }], 'minutes', 'typical'), null, 'two years are no typical year');
  const rows = Object.fromEntries(H.details(of(H.shapes(), 'SE-0114'))); assert.match(rows.Counted, /unannounced cuts over 3 minutes/); assert.match(rows.Area, /says nothing about a single address/); assert.match(rows.Figures, /CC0/);
  assert.match(H.words(), /Only Sweden and the United States: no figures here for other places, which does not mean few power cuts/);
  // a source that loses its clear terms disappears; one outline file missing is said; none is an error
  const held = { ...history, sources: history.sources.map(s => s.id === 'eia' ? { ...s, licenceClear: false } : s) }; j = await H.layer(held, get); assert.equal(of(j, 'US-WV').value, null); assert.doesNotMatch(j.attribution, /Energy Information/);
  j = await H.layer(history, async u => /-us-/.test(u) ? null : read(u)); assert.equal(j.data.features.length, 290); assert.match(H.words(), /United States could not be loaded/);
  await assert.rejects(H.layer(history, async () => null)); await assert.rejects(H.layer({ schemaVersion: 2 }, get));
  console.log('Outage history layer: clear terms only, own colours per way of counting, typical year, grey where there is no figure');
})().catch(e => { console.error(e); process.exit(1); });
