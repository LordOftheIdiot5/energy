// The note about the ship count in Hormuz follows from the figures (ship-count.js).
const assert = require('node:assert/strict');
const S = require('../ship-count.js');
const days = (m, n, v) => Array.from({ length: n }, (_, i) => [`${m}-${String(i + 1).padStart(2, '0')}`, v, 0, 100]);
const doc = (ships, exports) => ({ portwatch: { chokepoint_fields: ['date', 'tanker transits', 'x', 'all transits'], chokepoints: [{ name: 'Strait of Hormuz', days: ships }] }, jodi: { countries: [{ area: 'KW', series: { crude_exports_kbd: exports } }] } });
const low = [...days('2026-02', 28, 43.5), ...days('2026-10', 31, .7), ...days('2026-11', 30, .6), ...days('2026-12', 20, .9)];
let h = S.hormuz(doc(low, [['2026-02', 1213, '3'], ['2026-10', 1260, '3'], ['2026-11', null, '3']]));
assert.deepEqual([h.now, h.last, h.busy, h.disagree], ['2026-12', '2026-10', '2026-02', true]);
const text = S.say(h); assert.match(text, /^Few tankers counted in Hormuz does not mean no traffic\. About 0\.9 a day were counted in December, against 43\.5 in February/); assert.match(text, /1\.26 million barrels a day in October, against 1\.21 million in February/); assert.match(text, /disagree/);
// both low: they agree, no note. Traffic back: no note. The other year is named.
assert.equal(S.say(S.hormuz(doc(low, [['2026-02', 1213], ['2026-10', 24]]))), '');
assert.equal(S.say(S.hormuz(doc([...low, ...days('2027-01', 31, 40)], [['2026-02', 1213], ['2026-10', 1260]]))), '');
assert.match(S.say(S.hormuz(doc([...low, ...days('2027-01', 31, 1)], [['2026-02', 1213], ['2026-10', 1260]]))), /counted in January, against 43\.5 in February 2026/);
// a few days are no month; nothing to compare is no sentence
assert.equal(S.hormuz(doc([...low, ...days('2027-01', 5, 40)], [['2026-02', 1213], ['2026-10', 1260]])).now, '2026-12');
for (const d of [null, {}, { portwatch: { chokepoints: [] } }, { portwatch: doc(low, []).portwatch }, doc(low, [])]) assert.equal(S.say(S.hormuz(d)), '');
console.log('ship count note ok');
