/* Tests world-map-hours.js on real past days, against "same hour yesterday" and "same hour last week".
   The days, the errors and the pass marks are those of docs/HOUR-SIM-PASS-MARKS.md, written before the first test.
   Usage: node scripts/hour_sim_test.cjs <hours.json from nordic_hours.py> [--days work|test] [--step 2] [--short] [--rules '{"drag":0.01}'] [--json out.json] */
const fs = require('node:fs'), path = require('node:path');
require(path.join(__dirname, '..', 'world-map-hours.js'));
const H = globalThis.NordlHours, data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const rules = { ...H.RULES, ...JSON.parse(arg('rules', '{}')) }, which = arg('days', 'work'), step = +arg('step', '1'), short = process.argv.includes('--short');
const t0 = Date.parse(data.startUtc), date = h => new Date(t0 + h * 36e5), mean = l => l.reduce((a, b) => a + b, 0) / l.length, day24 = Array.from({ length: 24 }, (_, k) => k);
const SEASON = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

const whole = h => day24.every(k => H.complete(data, h + k)), days = [], first = 30 * 24;      // from 1 December 2025
for (let h = first; h + 24 <= data.hours; h += 24) {
  const n = date(h).getUTCDate(), test = n >= 15 && n <= 21;
  if (test === (which === 'test') && [0, -24, -168].every(s => whole(h + s))) days.push(h);
}
// not a pass mark, but a fair question: how far does one simple rule get that is also told the German price? Yesterday's price plus
// a fixed part of the change in Germany, the part read from the four weeks before
const de = data.outside.DE;
function german(s, at) { let a = 0, b = 0; for (let h = Math.max(24, at - 24 * 28); h < at; h++) { const x = de[h] - de[h - 24], y = s[h] - s[h - 24]; if ([de[h], de[h - 24], s[h], s[h - 24]].every(Number.isFinite)) { a += x * y; b += x * x; } } return a / b; }
const used = days.filter((_, i) => i % step === 0), rows = {};
let off = 0; const began = Date.now();
for (const at of used) {
  // two forms: the engine's own level, and the change form: the real hour yesterday plus the change the engine works out
  const plants = H.learn(data, at, rules), now = H.day(data, at, plants, null, rules), was = H.day(data, at - 24, plants, null, rules);
  const part = H.AREAS.map(a => german(data.areas[a].price, at));
  for (const k of day24) {
    const h = at + k; off = Math.max(off, now[k].off);
    const add = (key, s, m, m0) => { if ([s[h], s[h - 24], s[h - 168]].every(Number.isFinite)) (rows[key] ||= []).push({ at, real: s[h], level: m, step: s[h - 24] + m - m0, y: s[h - 24], w: s[h - 168], dm: m - m0 }); };
    H.AREAS.forEach((a, i) => {
      const s = data.areas[a], bal = r => H.GIVEN.reduce((v, g) => v + s[g][r], 0) - s.use[r];
      add('price ' + a, s.price, now[k].price[i], was[k].price[i]); rows['price ' + a].at(-1).g = s.price[h - 24] + part[i] * (de[h] - de[h - 24]);
      H.FLEX.forEach((f, j) => add(f + ' ' + a, s[f], now[k].flex[i][j], was[k].flex[i][j]));
      const real = {}; for (const r of [h, h - 24, h - 168]) real[r] = bal(r) + s.hydro[r] + s.heat[r];
      add('balance ' + a, real, bal(h) + now[k].flex[i][0] + now[k].flex[i][1], bal(h - 24) + was[k].flex[i][0] + was[k].flex[i][1]);
    });
    data.borders.forEach((b, i) => { if (now[k].carried[i] !== null) add(`flow ${b.a}-${b.b}`, b.flow, now[k].carried[i], was[k].carried[i]); });
  }
}

const mae = (r, k) => mean(r.map(x => Math.abs(x[k] - x.real)));
let seed = 7; const chance = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;      // the same draw every time
function range(r, form, base) {      // 95% range of error / baseline error, whole days drawn again and again
  const by = {}; for (const x of r) { const d = by[x.at] ||= [0, 0]; d[0] += Math.abs(x[form] - x.real); d[1] += Math.abs(x[base] - x.real); }
  const l = Object.values(by), out = [];
  for (let n = 0; n < 1000; n++) { let a = 0, b = 0; for (let i = 0; i < l.length; i++) { const d = l[Math.floor(chance() * l.length)]; a += d[0]; b += d[1]; } out.push(a / b); }
  out.sort((x, y) => x - y); return [out[25], out[974]];
}
function judge(key, r, form) {
  const [kind, name] = key.split(' '), base = mae(r, 'y') <= mae(r, 'w') ? 'y' : 'w', best = mae(r, base), err = mae(r, form), size = mean(r.map(x => Math.abs(x.real)));
  const dr = r.map(x => x.real - x.y), dm = r.map(x => x.dm), a = mean(dr), b = mean(dm), c = mean(dr.map((v, i) => (v - a) * (dm[i] - b))), vm = mean(dm.map(x => (x - b) ** 2)), vr = mean(dr.map(x => (x - a) ** 2));
  const seasons = {}; for (const s of new Set(SEASON)) { const q = r.filter(x => SEASON[date(x.at).getUTCMonth()] === s); if (q.length) seasons[s] = mae(q, form) / Math.min(mae(q, 'y'), mae(q, 'w')); }
  const use = kind === 'balance' ? mean(r.map(x => data.areas[name].use[x.at])) : 0, top = r.map(x => Math.abs(x.real)).sort((x, y) => x - y)[Math.floor(.95 * r.length)];
  const strong = r.filter(x => Math.abs(x.real) > .1 * top), way = kind === 'flow' ? mean(strong.map(x => +(Math.sign(x[form]) === Math.sign(x.real)))) : null;
  const out = { key, hours: r.length, size, yesterday: mae(r, 'y'), week: mae(r, 'w'), ...(kind === 'price' && { german: mae(r, 'g') }), error: err, ratio: err / best, range: short ? [0, 0] : range(r, form, base), slope: c / vm, r: c / Math.sqrt(vm * vr), seasons, way, ofSize: err / (kind === 'balance' ? use : kind === 'flow' ? top : size) };
  const fails = out.fails = [];
  if (out.ratio > .8) fails.push('baseline');
  if (out.ofSize > (kind === 'price' || kind === 'flow' ? .15 : .1)) fails.push('size of error');
  if (kind === 'price' && !(out.slope >= .7 && out.slope <= 1.3 && out.r >= .7)) fails.push('change');
  if (kind === 'flow' && way < .9) fails.push('direction');
  if (Object.values(seasons).some(s => s > 1)) fails.push('a season');
  if (out.range[1] >= 1) fails.push('certainty');
  return out;
}
console.log(`${used.length} ${which} days, ${Date.now() - began} ms, worst imbalance ${off.toFixed(3)} MW, rules ${JSON.stringify(rules)}`);
const all = {};
for (const form of ['level', 'step']) {
  const res = all[form] = Object.entries(rows).map(([k, r]) => judge(k, r, form)).filter(o => !/^(hydro|heat) /.test(o.key) || o.size >= 200), kinds = [...new Set(res.map(o => o.key.split(' ')[0]))].sort();
  console.log(form.padEnd(6), kinds.map(k => { const l = res.filter(o => o.key.startsWith(k + ' ')); return `${k} ${mean(l.map(o => o.ratio)).toFixed(3)} (${l.filter(o => !o.fails.length).length}/${l.length})`; }).join(' | '));
  if (!short) for (const k of kinds) for (const o of res.filter(x => x.key.startsWith(k + ' '))) console.log(' ', o.key.padEnd(13), `size ${o.size.toFixed(0).padStart(5)} yday ${o.yesterday.toFixed(1).padStart(6)} week ${o.week.toFixed(1).padStart(6)} ${o.german ? 'german ' + o.german.toFixed(1) + ' ' : ''}err ${o.error.toFixed(1).padStart(6)} ratio ${o.ratio.toFixed(2)} [${o.range.map(v => v.toFixed(2))}] of size ${(100 * o.ofSize).toFixed(0)}% slope ${o.slope.toFixed(2)} r ${o.r.toFixed(2)}${o.way === null ? '' : ' way ' + (100 * o.way).toFixed(0) + '%'} seasons ${Object.values(o.seasons).map(v => v.toFixed(2)).join('/')} ${o.fails.length ? 'NO: ' + o.fails.join(', ') : 'PASS'}`);
}
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ days: used.map(h => date(h).toISOString().slice(0, 10)), rules, results: all }, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v, 1) + '\n');
