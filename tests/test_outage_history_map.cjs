// The layer "How often the power goes out": which figures it may show, and what it says when it has none.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')), H = require('../outage-history.js');
const history = read('data/outage-history-v1.json'), get = async u => read(u), middle = l => { const s = [...l].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
(async () => {
  let j = await H.layer(history, get); const of = (j, id) => j.data.features.find(f => f.properties.id === id).properties;
  // Norway was approved by the owner on 24 December 2026 although its terms are not clear; every other such source stays off
  const unclear = history.sources.filter(s => !s.licenceClear && s.id !== 'nve'); assert.deepEqual(unclear.map(s => s.id).sort(), ['ceer', 'energiavirasto', 'energinet-2024', 'energinet-2025', 'nve-2018']);
  assert.equal(j.count, 412, '290 municipalities, 71 grid companies, 50 states and Washington DC'); assert.equal(j.data.features.length, 416, 'and the four grey places in Norway');
  assert.deepEqual([...new Set(j.data.features.map(f => f.properties.country))], ['SE', 'NO', 'US']);
  for (const s of unclear.filter(s => s.id !== 'nve-2018')) assert.ok(!j.attribution.includes(s.credit.replace('Source: ', '')), 'terms not clear: ' + s.id);
  assert.match(j.attribution, /Energimarknadsinspektionen[\s\S]*SCB[\s\S]*NVE\/RME \(reuse terms not clearly stated\)[\s\S]*NLOD[\s\S]*NVE[\s\S]*© Kartverket[\s\S]*Energy Information Administration[\s\S]*Census/);
  // a typical year is the middle one, and each way of counting has its own colours
  const sorsele = history.areas.filter(r => r.name === 'Sorsele').map(r => r.minutes); assert.equal(of(j, history.areas.find(r => r.name === 'Sorsele').geo).value, middle(sorsele));
  const se = history.scales['se-long-unplanned'], us = history.scales['us-all']; j.data.features.forEach(f => { const p = f.properties; if (p.value != null) assert.ok(({ SE: se, US: us, NO: history.scales['no-long-all-company'] })[p.country].colours.includes(p.color), p.name); });
  assert.ok(!se.colours.some(c => us.colours.includes(c)));
  assert.deepEqual([0, 29.9, 30, 59, 60, 240, 9999].map(v => H.step(v, se.minutes)), [0, 0, 1, 1, 2, 4, 4]);
  // storms in or out changes the United States only
  const all = of(j, 'US-WV').value, sweden = of(j, 'SE-0114').value; j = H.set('storms', 'normal'); assert.ok(of(j, 'US-WV').value < all); assert.equal(of(j, 'SE-0114').value, sweden); H.set('storms', 'all');
  // a year that a country does not have: grey, never "few power cuts"
  j = H.set('year', '2016'); assert.equal(of(j, 'US-WV').value, null); assert.equal(of(j, 'US-WV').color, history.unknownColour); assert.equal(of(j, 'SE-0114').value, 17.6); assert.equal(j.count, 290);
  assert.match(H.details(of(j, 'US-WV')).find(r => r[0] === 'No power')[1], /no figure/); H.set('year', 'typical');
  assert.equal(H.value([{ year: 1, minutes: 5 }, { year: 2, minutes: 9 }], 'minutes', 'typical'), null, 'two years are no typical year');
  const rows = Object.fromEntries(H.details(of(H.shapes(), 'SE-0114'))); assert.match(rows.Counted, /unannounced cuts over 3 minutes/); assert.match(rows.Area, /says nothing about a single address/); assert.match(rows.Figures, /CC0/);
  assert.match(H.words(), /Only Sweden, Norway \(2025\) and the United States: no figures here for other places, which does not mean few power cuts\. Do not compare the countries: Norway counts planned cuts too, Sweden only unannounced ones/);
  // the approval covers one source by name: the same rows under any other source with unclear terms are not shown
  { const other = { ...history, areas: history.areas.map(r => r.source === 'nve' ? { ...r, source: 'nve-2018' } : r) }; const k = await H.layer(other, get); assert.ok(k.data.features.filter(f => f.properties.country === 'NO').every(f => f.properties.value === null)); assert.doesNotMatch(k.attribution, /NVE\/RME/); assert.equal(k.count, 341); }
  // Norway: figures for 2025 only, never a typical year, and its own colours
  j = await H.layer(history, get); const no = history.scales['no-long-all-company'], norway = j => j.data.features.filter(f => f.properties.country === 'NO').map(f => f.properties), row = history.areas.find(r => r.year === 2025 && r.name === 'RØROS E-VERK NETT AS');
  assert.equal(of(j, row.geo).value, row.minutes); assert.equal(of(j, row.geo).name, 'Røros E-verk Nett AS'); assert.ok(norway(j).filter(p => p.value != null).every(p => no.colours.includes(p.color)));
  assert.ok(![...se.colours, ...us.colours].some(c => no.colours.includes(c)));
  let about = Object.fromEntries(H.details(of(j, row.geo))); assert.match(about.Year, /^2025 only: .* no typical year$/); assert.match(about.Counted, /announced and unannounced.*do not compare with Sweden/); assert.match(about.Figures, /NVE\/RME.*reuse terms for these figures are not clearly stated/); assert.match(about.Outline, /NVE.*NLOD.*Kartverket.*CC BY/);
  assert.doesNotMatch(JSON.stringify(about) + H.words() + H.panel(), /open data/i); assert.match(H.panel(), /9 of the 80 grid companies are not drawn/); assert.match(H.panel(), /reuse terms for the figures are not clearly stated/);
  { const all = history.areas.filter(r => r.year === 2025 && r.definition === 'no-long-all-company'); assert.equal(all.length, 80); assert.equal(all.filter(r => !r.geo).length, 9); }
  for (const y of ['2024', '2019']) { j = H.set('year', y); assert.ok(norway(j).every(p => p.value === null && p.color === history.unknownColour), y); about = Object.fromEntries(H.details(of(j, row.geo))); assert.match(about.Year, /not shown\. Companies have merged/); assert.equal(about['No power'], 'no figure'); }
  j = H.set('year', '2025'); assert.equal(of(j, row.geo).value, row.minutes); assert.ok(j.count > 400); j = H.set('year', 'typical');
  // places without a company: grey, with the reason
  const grey = norway(j).filter(p => p.why); assert.equal(grey.length, 4); assert.ok(grey.every(p => p.value === null && p.color === history.unknownColour)); assert.match(H.details(grey[0])[0][1], /merged/); assert.match(H.details(grey[2])[0][1], /do not know why/);
  j = await H.layer(history, async u => { if (/-gaps-/.test(u)) throw Error('gone'); return read(u); }); assert.equal(j.count, 412); assert.equal(norway(j).length, 71); j = await H.layer(history, get);
  // a source that loses its clear terms disappears; one outline file missing is said; none is an error
  const held = { ...history, sources: history.sources.map(s => s.id === 'eia' ? { ...s, licenceClear: false } : s) }; j = await H.layer(held, get); assert.equal(of(j, 'US-WV').value, null); assert.doesNotMatch(j.attribution, /Energy Information/);
  j = await H.layer(history, async u => /-us-/.test(u) ? null : read(u)); assert.equal(j.count, 361); assert.match(H.words(), /United States could not be loaded/);
  await assert.rejects(H.layer(history, async () => null)); await assert.rejects(H.layer({ schemaVersion: 2 }, get));
  console.log('Outage history layer: clear terms and Norway by name only, own colours per way of counting, typical year, grey where there is no figure');
})().catch(e => { console.error(e); process.exit(1); });
