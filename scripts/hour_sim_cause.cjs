/* Where does the miss of world-map-hours.js come from? Working days only, never the test days (15th to 21st).
   Each run gives the engine the truth about one part. Usage: node scripts/hour_sim_cause.cjs <hours.json> [every nth day] */
const fs = require('node:fs');
require('../world-map-hours.js');
const H = globalThis.NordlHours, data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), R = H.RULES;
const step = +(process.argv[3] || 5), t0 = Date.parse(data.startUtc), date = h => new Date(t0 + h * 36e5), K = [...Array(24).keys()], ok = Number.isFinite;
const days = []; for (let h = 720; h + 24 <= data.hours; h += 24) { const n = date(h).getUTCDate(); if ((n < 15 || n > 21) && [0, -24].every(s => K.every(k => H.complete(data, h + s + k)))) days.push(h); }
const used = days.filter((_, i) => i % step === 0), mean = l => l.reduce((a, b) => a + b, 0) / l.length;
// truth 1: the level of water and heat for that very day (mean price and output of the day); the slope stays the learned one
function level(plants, at) {
  return plants.map((fs2, i) => fs2.map((f, j) => { if (!f) return f; const s = data.areas[H.AREAS[i]], q = s[H.FLEX[j]]; return { ...f, p: mean(K.map(k => s.price[at + k])), q: mean(K.map(k => q[at + k])) }; }));
}
// truth 2: what the plants really made each hour; only the borders are left to the engine
const fixed = (at, k) => H.AREAS.map(a => H.FLEX.map(f => { const v = data.areas[a][f][at + k]; return { p: 0, q: v, slope: 0, min: v, max: v }; }));
function dayFixed(at) { return K.map(k => H.day(oneHour(at + k), 0, fixed(at, k), null, R)[0]); }
function oneHour(h) {   // a one-hour data file; hour 0 is hour h, "yesterday" is filled by the start price only
  const pick = s => ({ 0: s[h], [-24]: s[h - 24], slice: () => [] });
  const areas = {}; for (const a of H.AREAS) { areas[a] = {}; for (const [k, s] of Object.entries(data.areas[a])) areas[a][k] = Array.isArray(s) ? pick(s) : s; }
  return { hours: 1, areas, outside: Object.fromEntries(Object.entries(data.outside).map(([k, s]) => [k, pick(s)])), borders: data.borders.map(b => ({ ...b, there: pick(b.there), back: pick(b.back) })), split: data.split };
}
const runs = { base: (at, p) => H.day(data, at, p, null, R), 'true day level': (at, p) => H.day(data, at, level(p, at), null, R), 'true plant output': at => dayFixed(at) };
const miss = {}, add = (r, key, v) => ((miss[key] ||= {})[r] ||= []).push(Math.abs(v)), apart = {};
const t = Date.now();
for (const at of used) {
  const plants = H.learn(data, at, R);
  for (const [name, f] of Object.entries(runs)) {
    const now = f(at, plants);
    for (const k of K) {
      const h = at + k; if (!now[k]) continue;
      H.AREAS.forEach((a, i) => { const s = data.areas[a]; add(name, 'price ' + a, now[k].price[i] - s.price[h]); add(name, 'hydro ' + a, now[k].flex[i][0] - s.hydro[h]); });
      data.borders.forEach((b, j) => { if (ok(b.flow[h]) && now[k].carried[j] !== null) add(name, `flow ${b.a}-${b.b}`, now[k].carried[j] - b.flow[h]); });
      if (name === 'base') for (const [a, b] of [['NO1', 'NO2'], ['NO1', 'NO5'], ['NO1', 'SE3'], ['NO1', 'NO3'], ['NO3', 'SE2'], ['NO4', 'SE1'], ['NO3', 'NO4'], ['NO2', 'NO5']]) {
        const x = apart[a + '-' + b] ||= [0, 0, 0], i = H.AREAS.indexOf(a), j = H.AREAS.indexOf(b), real = Math.abs(data.areas[a].price[h] - data.areas[b].price[h]) > 5, eng = Math.abs(now[k].price[i] - now[k].price[j]) > 5;
        x[0]++; x[1] += real; x[2] += eng;
      }
    }
  }
  // the learned curve alone, with the real price of the hour put in: no grid at all
  H.AREAS.forEach((a, i) => { const f = plants[i][0], g = level(plants, at)[i][0]; if (!f) return; for (const k of K) { const s = data.areas[a], c = x => Math.min(x.max, Math.max(x.min, x.q + x.slope * (s.price[at + k] - x.p))); add('curve+real price', 'hydro ' + a, c(f) - s.hydro[at + k]); add('curve+real price+true level', 'hydro ' + a, c(g) - s.hydro[at + k]); } });
}
console.log(used.length, 'working days', Date.now() - t, 'ms');
for (const kind of ['price', 'hydro', 'flow']) {
  const names = [...new Set(Object.entries(miss).filter(([k]) => k.startsWith(kind)).flatMap(([, v]) => Object.keys(v)))]; console.log(kind.padEnd(14), names.join(' | '));
  for (const [k, v] of Object.entries(miss)) if (k.startsWith(kind + ' ') && mean(v.base) > 0.5) console.log(' ', k.padEnd(13), names.map(n => mean(v[n]).toFixed(kind === 'price' ? 1 : 0).padStart(6)).join(' '));
}
console.log('hours with more than 5 euro between two areas: real, engine'); for (const [k, x] of Object.entries(apart)) console.log(' ', k, Math.round(100 * x[1] / x[0]) + '%', Math.round(100 * x[2] / x[0]) + '%');
