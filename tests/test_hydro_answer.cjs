// The rules behind the first answer on the Hydro page. Run: node tests/test_hydro_answer.cjs
const assert = require('assert'), fs = require('fs'), path = require('path');
const H = require('../hydro-answer.js'), data = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', f), 'utf8'));

const years = v => v.map((x, i) => ({ year: 2026 - v.length + 1 + i, v: x })), say = v => H.placeText(H.place(years(v), 2026), 51), kind = v => H.place(years(v), 2026).kind;
const base = Array.from({ length: 31 }, (_, i) => 50 + i);   // 1996 to 2026 without this year: 50 to 80
{
  const low = say([...base, 40]); assert.equal(low[0], 'Lowest of 32 years'); assert.match(low[1], /since 1995\. The lowest before was 50\.0 % in 1995\./);
  const high = say([...base, 90]); assert.equal(high[0], 'Highest of 32 years'); assert.match(high[1], /The highest before was 80\.0 % in 2025\./);
  // two years that read the same with one decimal are both named
  assert.match(say([45.56, 45.64, ...base.slice(2), 44.5])[1], /45\.6 % in 1995 and 1996/);
  // the third lowest is unusual, the fourth is not; its place is still said
  assert.deepEqual(say([...base, 51.5]), ['Unusually low', 'The 3rd lowest of 32 years for week 51. Last lower: 51.0 % in 1996.']);
  assert.deepEqual(say([...base, 52.5]), ['Within the usual range', 'The 4th lowest of 32 years for week 51. Last lower: 52.0 % in 1997.']);
  assert.deepEqual(say([...base, 77.5]), ['Within the usual range', 'The 4th highest of 32 years for week 51. Last higher: 80.0 % in 2025.']);
  assert.equal(say([...base, 78.5])[0], 'Unusually high'); assert.match(say([...base, 78.5])[1], /The 3rd highest of 32 years.*Last higher: 80\.0 % in 2025/);
  assert.equal(say([...base, 65.5])[0], 'Within the usual range'); assert.match(say([...base, 65.5])[1], /16 of 31 earlier years were lower in week 51, 15 were higher/);
  assert.equal(kind(Array(20).fill(60)), 'range', 'the same figure every year is neither lowest nor highest');
  assert.equal(kind([...base.map(() => 60), 60]), 'range');
  assert.equal(H.place(years([50, 60, 70]), 2026), null, 'too few years: no verdict'); assert.match(H.placeText(null, 51)[1], /Too few/);
  assert.equal(H.place(years([...base, 40]), 2030), null, 'no figure for the year: no verdict');
}
{ // an area: a week that is missing gives no change, never a change over two weeks
  const rows = [{ year: 2026, week: 49, zone: 'NO1', fill_pct: 60, stored_twh: 3 }, { year: 2026, week: 51, zone: 'NO1', fill_pct: 55, stored_twh: 2.8 }];
  const A = H.area('NO1', { rows }, null); assert.equal(A.change, null); assert.equal(A.normal, null); assert.equal(A.place, null); assert.equal(H.area('NO2', { rows }, null), null);
  assert.equal(H.area('NO1', { rows: [...rows, { year: 2026, week: 50, zone: 'NO1', fill_pct: 57 }] }, null).change, -2);
  // over the new year: week 1 follows week 53 of 2020
  assert.equal(H.area('NO1', { rows: [{ year: 2020, week: 53, zone: 'NO1', fill_pct: 60 }, { year: 2021, week: 1, zone: 'NO1', fill_pct: 58 }] }, null).change, -2);
}
{ // snow: first and newest day of each point, nothing filled in
  const s = H.snow([{ rows: [{ id: 'A', date: '2026-12-01', value_mm: 5 }, { id: 'A', date: '2026-12-03', value_mm: 9 }, { id: 'B', date: '2026-12-01', value_mm: null }, { id: 'B', date: '2026-12-03', value_mm: 0 }] }, null]);
  assert.deepEqual(s.map(p => [p.id, p.first, p.last, p.then, p.now, p.days.length]), [['A', '2026-12-01', '2026-12-03', 5, 9, 2], ['B', '2026-12-03', '2026-12-03', 0, 0, 1]]);
}
{ // use: only whole hours, and only when most of the day is there
  const t = Date.parse('2026-12-24T12:00:00Z'), hour = (i, o) => ({ h: new Date(t - i * 36e5).toISOString().slice(0, 13), gap: [], mix: { hydro: 100, wind: 20 }, load: 110, ...o });
  const day = Array.from({ length: 24 }, (_, i) => hour(23 - i)); const u = H.use(day, t + 36e5); assert.deepEqual([u.n, u.hydro, u.made, u.used], [24, 100, 120, 110]);
  assert.equal(H.use(day.map((r, i) => (i % 3 ? { ...r, gap: ['hydro'] } : r)), t + 36e5), null); assert.equal(H.use(day, t + 48 * 36e5), null, 'old hours say nothing about now'); assert.equal(H.use(null, t), null);
}
{ // the real files: every area has a normal that is NVE's, a verdict, and the country is NVE's own row
  const h = data('hydro-v1.json'), n = data('hydro-normal-v1.json');
  for (const z of Object.keys(H.AREA)) { const A = H.area(z, h, n); assert.ok(A && A.place && A.normal > 0 && A.min <= A.normal && A.normal <= A.max, z); assert.ok(A.place.n >= 32, z);
    assert.equal(A.normal, n.rows.find(r => r.zone === z && r.week === A.week).median_pct); }
  assert.equal(H.area('NO', h, n).fill, n.norway[n.norway.length - 1].fill_pct);
}
console.log('PASS hydro answer rules');
