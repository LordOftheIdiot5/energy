// The sentences of the Planned projects page. Run: node tests/test_planned_answer.cjs
const assert = require('assert'), fs = require('fs'), path = require('path'), P = require('../planned-answer.js');
const q = (stations, withSize, mw) => ({stations, withSize, mw});
assert.equal(P.size(q(56, 45, 2503.5)), '45 give a size, together <b>2,504 MW</b>'); assert.equal(P.size(q(2, 1, 4.5)), '1 gives a size, together <b>4.5 MW</b>');
assert.equal(P.size(q(3, 3, 5.5)), 'Together <b>5.5 MW</b>'); assert.equal(P.size(q(3, 0, 0)), 'None gives a size', 'no size is not 0 MW');
const g = (power, storage) => ({power: {mw: power}, storage: {mw: storage}});
assert.equal(P.power(g(12188.7, 8294.7)), '<b>12.2 GW</b> that makes power and <b>8.3 GW</b> of storage'); assert.equal(P.power(g(0, 67114.9)), '<b>67 GW</b> of storage'); assert.equal(P.power(g(0, 0)), 'No sizes given');
const row = (name, mw, updated) => ({name, mw, updated});
assert.equal(P.giants({largest: [row('Dogger Bank A & B (was Creyke Beck A & B)', 2400, '2022-04-12'), row('Dogger Bank C (was Teesside A)', 1200, '2022-04-12'), row('Small', 300, '2021-09-28')]}),
  'The largest of them are Dogger Bank A & B (2,400 MW) and Dogger Bank C (1,200 MW), last updated in April 2022.');
assert.equal(P.giants({largest: [row('One', 1000, '2023-01-02')]}), 'The largest of them is One (1,000 MW), last updated in January 2023.'); assert.equal(P.giants({largest: [row('Small', 300, '2021-09-28')]}), '');
assert.equal(P.clean('East Anglia 3 (EA 3)'), 'East Anglia 3 (EA 3)'); assert.equal(P.clean('Mauranger 2 (trinn 1)'), 'Mauranger 2, stage 1'); assert.equal(P.kind('Small Hydro'), 'small hydro'); assert.equal(P.day('2026-12-16'), '16 December 2026');
// the figures come from the file: none of them stands in the page's code
const code = fs.readFileSync(path.join(__dirname, '../planned-answer.js'), 'utf8'); for (const typed of ['2,504', '2503', '809', '12.2', '8.3', '183', '279', 'Dogger', 'Nedre Driva', 'Hornsea']) assert.ok(!code.includes(typed), typed + ' is typed in');
console.log('PASS planned projects sentences');
