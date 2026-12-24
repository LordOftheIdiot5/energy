// gas-use.js: which day and which figure may a country show? A partly reported day must never pass for a low one.
const assert = require('node:assert/strict');
const G = require('../gas-use.js'), check = require('../data/gas-use-check-v1.json'), flows = require('./gas_use_fixture.cjs');
const NOW = Date.parse('2026-12-24T06:00:00Z'), run = (change, c = check, now = NOW) => G.model(flows(NOW, change), c, now);
const newest = '2026-12-22', before = '2026-12-21';

{ // a normal day: use is final consumers plus distribution, with its date
  const m = run(), gb = m.C.GB;
  assert.deepEqual([gb.name, gb.day, gb.value, gb.calculated], ['Great Britain', newest, 2500, false]);
  assert.equal(m.C.FR.value, 1500); assert.equal(m.total, 2500 + 1500 + 40); assert.equal(m.n, 3);
  assert.equal(G.range(m), 'Gas day 22 December');
}
{ // Germany reports a fifth of its use and its balance is far too high: no figure, and the reason is given
  const de = run().C.DE;
  assert.equal(de.value, null); assert.match(de.why, /^Operators report only 2\d% of Germany's official gas use/);
  assert.match(run().C.AT.why, /not reported to ENTSOG/); assert.match(run().C.CH.why, /No official monthly figure/);
}
{ // a partly reported day: the file was made while the gas day was still filling up. Show the day before
  const m = run(({ doc, set }) => { doc.collectedAt = '2026-12-23T12:00:00Z'; set('UK', newest, { finalConsumers: 500, distribution: 1700 }); });
  assert.deepEqual([m.C.GB.day, m.C.GB.value], [before, 2500]);
  assert.equal(run(({ doc }) => { doc.collectedAt = '2026-12-23T17:00:00Z'; }).C.GB.day, newest);   // twelve hours after it ended
}
{ // a missing operator: marked in the file, or (older files) seen because the sum collapses, as Great Britain's did: 29 for 2,540
  const marked = run(({ countries, set }) => { countries.FR.incomplete = { [newest]: ['distribution'] }; set('FR', newest, { distribution: 900 }); });
  assert.deepEqual([marked.C.FR.day, marked.C.FR.value], [before, 1500]);
  const old = run(({ countries, set }) => { delete countries.UK.incomplete; set('UK', newest, { finalConsumers: 29, distribution: 0 }); });
  assert.deepEqual([old.C.GB.day, old.C.GB.value], [before, 2500]);
  assert.equal(run(({ set }) => set('UK', newest, { distribution: null })).C.GB.day, before);        // no value is unknown, not zero
}
{ // a missing day, and no complete day for too long
  const m = run(({ set }) => [newest, before].forEach(d => set('FR', d, { finalConsumers: null, distribution: null })));
  assert.equal(m.C.FR.day, '2026-12-20'); assert.equal(G.range(m), 'Gas days 20 December to 22 December');
  const late = G.model(flows(NOW), check, NOW + 6 * 864e5);
  assert.deepEqual([late.C.GB.value, late.n, late.supply, G.range(late)], [null, 0, null, '']); assert.match(late.C.GB.why, /No complete gas day/);
}
{ // the balance: only when the check trusts it, labelled as calculated, and never below zero
  const c = structuredClone(check); Object.assign(c.countries.AT, { method: 'balance', why: null });
  const at = run(undefined, c).C.AT; assert.deepEqual([at.value, at.calculated], [197, true]);
  const minus = run(({ set }) => set('AT', newest, { imports: 150, exports: 300 }), c).C.AT; assert.deepEqual([minus.day, minus.value], [before, 197]);
}
{ // a country the check has never seen gets no figure
  const c = structuredClone(check); delete c.countries.FR;
  assert.equal(run(undefined, c).C.FR.value, null); assert.match(run(undefined, c).C.FR.why, /not been checked/);
}
{ // Europe's supply: only days with every reporting country; a true drop in a small country's storage is not a gap
  const m = run(); assert.deepEqual([m.supply.d, m.supply.lng, m.supply.outside, m.supply.production, m.supply.n], [newest, 2240, 3900, 530, 4]);
  const gap = run(({ countries, set }) => { countries.UK.incomplete = { [newest]: ['lng'] }; set('UK', newest, { lng: 10 }); set('LV', before, { storageWithdrawal: 0 }); });
  assert.equal(gap.supply.d, before); assert.deepEqual(gap.series.at(-1).missing, ['Great Britain']);
  const pipe = run(({ countries }) => { countries.DE.incomplete = { [newest]: ['imports'] }; }); assert.equal(pipe.supply.d, before);
}
{ // the sum over a month always covers the same countries
  const m = run(({ set }) => set('FR', before, { distribution: null })); assert.equal(m.usedOn(before), null);
}
{ // broken or missing files
  assert.equal(G.model(null, check), null); assert.equal(G.model(flows(NOW), null), null);
}
{ // three states: a daily number, known to use no gas or very little (yearly), not known
  const yearly = require('../data/gas-use-yearly-v1.json'), at = (change, y = yearly, now = NOW) => G.model(flows(NOW, change), check, now, y);
  const m = at(), base = run();
  assert.deepEqual([m.C.GB.value, m.C.GB.little], [2500, undefined]);
  assert.equal(m.C.IS.little, 'none'); assert.match(m.C.IS.why, /None used, imported or produced in 2024\. Yearly figure from Eurostat/);
  assert.equal(m.C.SE.little, 'little'); assert.match(m.C.SE.why, /9\.0 TWh in the whole of 2025, 1\.5 % .*one gas zone/);
  assert.equal(m.C.NO.little, undefined); assert.match(m.C.NO.why, /51 TWh, 14 % .* 83 % of it was used by the energy industry/);
  assert.match(m.C.DE.why, /21% of Germany.*871 TWh.*Eurostat, yearly/);
  // yearly figures stay out of the daily value, the total and the count
  assert.deepEqual([m.total, m.n, m.first, m.last], [base.total, base.n, base.first, base.last]); m.little.concat(m.grey).forEach(k => assert.equal(m.C[k].value, null, k));
  assert.ok(m.little.every(k => !m.grey.includes(k)));
  // an empty feed, an old feed, no yearly file or an old one never make a country a non-user
  const empty = at(({ countries }) => { delete countries.FR; delete countries.UK; }); assert.deepEqual([empty.C.FR.little, empty.C.FR.value, empty.C.GB.little], [undefined, null, undefined]);
  const late = at(undefined, yearly, NOW + 20 * 864e5); assert.ok(late.C.FR.value === null && !late.C.FR.little && late.grey.includes('FR'));
  assert.deepEqual(run().little, []); assert.equal(run().C.SE, undefined);
  const old = at(undefined, yearly, Date.parse('2029-02-01T00:00:00Z')); assert.deepEqual(old.little, []); assert.ok(old.grey.includes('IS') && old.grey.includes('SE'));
  // a country whose daily figure is trusted is never coloured as a non-user when its feed stops
  const odd = structuredClone(yearly); Object.assign(odd.countries.FR, { state: 'little' });
  assert.equal(at(({ countries }) => { countries.FR.rows = []; }, odd).C.FR.little, undefined);
}
{ // a fourth state between them: a recent monthly average, never in the daily value, the total or the lists
  const yearly = require('../data/gas-use-yearly-v1.json'), row = (name, more) => Object.assign({ name, source: 'eurostat', month: '2026-11', gwhPerDay: 100, estimated: false, trusted: true, yearCheck: { 2024: 1, 2023: 1 } }, more);
  const monthly = { maxMonths: 3, sources: { eurostat: { short: 'Eurostat' } }, countries: { DE: row('Germany', { gwhPerDay: 2930.1 }), CZ: row('Czechia', { estimated: true }), FR: row('France'), SE: row('Sweden'),
    TR: row('Türkiye', { month: '2026-08' }), MK: row('North Macedonia', { month: '2026-09' }), NO: row('Norway', { trusted: false, yearCheck: { 2023: 1.35, 2024: 1.25 } }) } };
  const at = (change, now = NOW) => G.model(flows(NOW, change), check, now, yearly, monthly), m = at(), base = run();
  assert.deepEqual([m.C.DE.value, m.C.DE.monthly.value, m.C.DE.monthly.text], [null, 2930.1, 'average per day in November 2026, Eurostat']);
  assert.match(m.C.CZ.monthly.text, /\(estimated\)$/);
  assert.deepEqual([m.total, m.n], [base.total, base.n]);
  // the order: daily, no gas or very little, monthly, not known; each country is in one list only
  assert.ok(m.C.FR.value === 1500 && !m.C.FR.monthly); assert.ok(m.C.SE.little === 'little' && !m.C.SE.monthly);
  assert.deepEqual(m.monthly.slice().sort(), ['CZ', 'DE', 'MK']); m.monthly.forEach(k => assert.ok(!m.grey.includes(k) && !m.little.includes(k)));
  // too old, or not fitting the official year: not shown, and the reason is given
  assert.ok(!m.C.TR.monthly && m.grey.includes('TR')); assert.match(m.C.TR.why, /from August 2026, too old to show as current/);
  assert.ok(!m.C.NO.monthly); assert.match(m.C.NO.why, /energy industry.*125 % in 2024, 135 % in 2023/);
  const late = at(undefined, Date.parse('2027-03-01T00:00:00Z')); assert.ok(!late.C.DE.monthly && late.grey.includes('DE'));
  assert.ok(at(undefined, Date.parse('2027-02-28T00:00:00Z')).C.DE.monthly);
  // when a daily feed stops, the monthly figure takes over
  assert.equal(at(({ countries }) => { countries.FR.rows = []; }).C.FR.monthly.value, 100);
}
{ // the committed check against official figures
  const c = check.countries, near = (x, lo, hi) => { assert.ok(x.low >= lo && x.high <= hi, JSON.stringify(x)); assert.ok(x.months >= 12); };
  near(c.UK.reported, .8, 1.05); near(c.FR.reported, .9, 1.05); assert.equal(c.UK.method, 'reported'); assert.equal(c.FR.method, 'reported');
  assert.equal(c.DE.method, null); assert.ok(c.DE.reported.share < .3 && c.DE.balance.low > 1.25);
  assert.ok(check.sources.every(s => s.credit && s.licence && s.url));
}
{ // the live file on this day: every figure is a trusted country's, dated, and Great Britain and France are among the largest
  const d = require('../data/entsog-gas-flows-v1.json'), m = G.model(d, check, Date.parse(d.collectedAt));
  Object.values(m.C).filter(c => c.value != null).forEach(c => { assert.ok(c.value > 0 && d.days.includes(c.day), c.name); });
  assert.equal(m.C.DE.value, null);
}
console.log('PASS gas use: complete days, trusted countries, supply');
