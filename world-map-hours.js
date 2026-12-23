/* The Nordic power system hour by hour, for the Simulated map: "if I add this here, what changes?"
   No drawing and no network here, so it can be tested on its own (tests/test_world_hours.cjs, docs/HOUR-SIM-TEST.md).

   How it works, in five rules:
   1. Each price area is one point. What it uses, and what wind, sun and nuclear plants make, is given for the hour.
   2. Hydro and heat plants run more when the price is higher. How much more is read from the four weeks before the day.
   3. Water has a price: the level at which an area's hydro ran as it did in the days before. Above it more water is used, below it water is kept.
      Below zero, wind and solar plants stop; far above normal, users cut back a little.
   4. Power goes from the cheaper area to the dearer one until the prices meet, the border is full, or the area can send or take no more
      in all (the real limits that hour).
      Countries around the Nordics buy and sell at their own real price.
   5. The price in an area is the one that makes supply, use and exchange add up.

   6. Trade picks the cheapest way, but in the shared grid the power itself takes every way at once. So the flow shown on those borders is
      worked out from what each area sends, with shares read from measured hours. Sea cables with converters carry what is traded.

   Units: MW (one hour, so also MWh) and euro per MWh. Results are calculated, never measured. */
(function (root) {
  'use strict';
  const AREAS = ['NO1', 'NO2', 'NO3', 'NO4', 'NO5', 'SE1', 'SE2', 'SE3', 'SE4', 'FI', 'DK1', 'DK2'], N = AREAS.length, AT = Object.fromEntries(AREAS.map((a, i) => [a, i]));
  const RULES = { days: 28, near: 3, gap: 15, room: .7, total: 1, soft: 1, spill: 10, dear: 300, cut: .001 };
  const ZERO = AREAS.map(() => 0), NONE = { p: 0, q: 0, slope: 0, min: 0, max: 0 }, GIVEN = ['wind', 'solar', 'nuclear', 'other'], FLEX = ['hydro', 'heat'], NO_LIMIT = 1400;      // the two British cables have no published hourly limit: their size
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, real = v => typeof v === 'number' && Number.isFinite(v), sum = l => l.reduce((a, b) => a + b, 0);

  /* One hour. areas: [{ net, flex: [{ p, q, slope, min, max }] }]: net is what is made less what is used before hydro and heat plants;
     a flexible plant makes q at price p and slope MW more for each euro more, between min and max.
     borders: [{ a, b, there, back, price }]: area numbers; b is null for a country outside, whose price is given.
     Finds the prices where every area adds up, by Newton's method on a smooth, one-valley problem. */
  const makes = (f, p) => clamp(f.q + f.slope * (p - f.p), f.min, f.max);
  function solve(areas, borders, start, rules = RULES) {
    const n = areas.length, p = Float64Array.from(start || areas.map(() => 50)), { gap, soft } = rules;
    // a border fills little by little: it is full when the prices are `gap` euro apart, whatever its size
    const drag = borders.map(b => gap / Math.max(1, b.there, b.back));
    const runs = (b, q, j) => { const x = ((b.b === null ? b.price : q[b.b]) - q[b.a]) / drag[j]; return clamp(x, -b.back, b.there); };
    // what each area has too much of at prices q
    const over = q => {
      const g = new Float64Array(n);
      for (let i = 0; i < n; i++) { g[i] = areas[i].net + (areas[i].knot ? 1e-4 : soft) * (q[i] - 50); for (const f of areas[i].flex) g[i] += makes(f, q[i]); }
      for (let j = 0; j < borders.length; j++) { const b = borders[j], x = runs(b, q, j); g[b.a] -= x; if (b.b !== null) g[b.b] += x; }
      return g;
    };
    let g = over(p), rounds = 0;
    for (; rounds < 200; rounds++) {
      if (Math.max(...g.map(Math.abs)) < .01) break;
      const J = Array.from({ length: n }, () => new Float64Array(n + 1));
      for (let i = 0; i < n; i++) {
        J[i][i] = areas[i].knot ? 1e-4 : soft; J[i][n] = -g[i];
        for (const f of areas[i].flex) { const x = f.q + f.slope * (p[i] - f.p); if (x > f.min && x < f.max) J[i][i] += f.slope; }
      }
      for (let j = 0; j < borders.length; j++) {
        const b = borders[j], x = ((b.b === null ? b.price : p[b.b]) - p[b.a]) / drag[j], w = 1 / drag[j]; if (x <= -b.back || x >= b.there) continue;
        J[b.a][b.a] += w; if (b.b !== null) { J[b.b][b.b] += w; J[b.a][b.b] -= w; J[b.b][b.a] -= w; }
      }
      for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) { const m = J[k][i] / J[i][i]; if (m) for (let c = i; c <= n; c++) J[k][c] -= m * J[i][c]; }
      const d = new Float64Array(n);
      for (let i = n - 1; i >= 0; i--) { let s = J[i][n]; for (let c = i + 1; c < n; c++) s -= J[i][c] * d[c]; d[i] = s / J[i][i]; }
      // step back while the step goes past the bottom of the valley
      const down = v => { let s = 0; for (let i = 0; i < n; i++) s += v[i] * d[i]; return s; }, first = Math.abs(down(g));
      let t = 1, q, h;
      for (let k = 0; k < 40; k++, t /= 2) { q = p.map((v, i) => v + t * d[i]); h = over(q); if (down(h) <= .5 * first) break; }
      p.set(q); g = h;
    }
    return { price: Array.from(p), flex: areas.map((a, i) => a.flex.map(f => makes(f, p[i]))), flow: borders.map((b, j) => runs(b, p, j)), rounds, off: Math.max(...g.map(Math.abs)) };
  }

  // ------------------------------------------------------------------ reading the data file (scripts/nordic_hours.py)
  const complete = (data, h) => h >= 0 && h < data.hours && AREAS.every(a => { const s = data.areas[a]; return real(s.price[h]) && real(s.use[h]) && [...FLEX, ...GIVEN].every(k => real(s[k][h])); });
  // the limits and outside prices that hour; a border without them is left out, and said
  function borders(data, h) {
    return data.borders.map(b => {
      const there = b.there[h], back = b.back[h], out = !(b.b in AT), price = out ? (data.outside[b.b] || [])[h] : null, gb = b.b === 'GB';
      const known = (gb || real(there) && real(back)) && (!out || real(price));
      return { a: AT[b.a], b: out ? null : AT[b.b], there: known ? (gb ? NO_LIMIT : there) : 0, back: known ? (gb ? NO_LIMIT : back) : 0, price: known && out ? price : 0, known };
    });
  }
  /* The shared grid of Norway, Sweden, Finland and east Denmark: an area's limit in all sits between the area and its borders there.
     In the sums it is a second point per area, a knot, with nothing made or used in it. Sea cables with converters go straight to the area. */
  const KNOTS = AREAS.filter(a => a !== 'DK1'), KNOT = Object.fromEntries(KNOTS.map((a, i) => [a, N + i])), CABLE = new Set(['NO2-DK1', 'SE3-DK1', 'SE3-FI', 'DK1-DK2']);
  function wires(data, h, rules) {
    const list = borders(data, h), all = list.map((l, i) => { const b = data.borders[i]; return l.b === null || CABLE.has(b.a + '-' + b.b) ? l : { ...l, a: KNOT[b.a], b: KNOT[b.b], there: rules.room * l.there, back: rules.room * l.back }; });
    for (const a of KNOTS) { const { low, high } = data.areas[a], ok = real(low[h]) && real(high[h]); all.push({ a: AT[a], b: KNOT[a], there: ok ? rules.total * high[h] : 1e5, back: ok ? -rules.total * low[h] : 1e5, price: 0, known: ok }); }
    return all;
  }
  // rule 6: MW on each border, from the engine's trade (r) and what each area then sends into the shared grid; null where the shares are not known
  function carried(data, h, r, more) {
    const send = {}; AREAS.forEach((a, i) => { send[a] = net(data, a, h) + more[i] + sum(r.flex[i]); });
    data.borders.forEach((b, j) => { if (b.b in AT && !CABLE.has(b.a + '-' + b.b)) return; send[b.a] -= r.flow[j]; if (b.b in AT) send[b.b] += r.flow[j]; });
    return data.borders.map((b, j) => {
      if (!(b.b in AT) || CABLE.has(b.a + '-' + b.b)) return r.flow[j];
      const s = data.split && data.split[b.a + '-' + b.b]; return s ? sum(Object.entries(s.share).map(([a, v]) => v * send[a])) : null;
    });
  }
  const net = (data, a, h) => sum(GIVEN.map(k => data.areas[a][k][h])) - data.areas[a].use[h];

  /* Rule 2 and 3: how hydro and heat plants answer to price, from the days before hour `at`.
     The slope compares hours within the same day, so a change in the value of water from day to day does not blur it. */
  function learn(data, at, rules = RULES) {
    const from = at - 24 * rules.days;
    return AREAS.map(a => FLEX.map(kind => {
      const s = data.areas[a], q = s[kind], p = s.price, all = []; let top = 0, low = 0, np = 0, nq = 0, m = 0;
      for (let d = from; d < at; d += 24) {
        const hs = []; for (let h = Math.max(0, d); h < d + 24; h++) if (real(q[h]) && real(p[h])) hs.push(h);
        if (!hs.length) continue;
        const mp = sum(hs.map(h => p[h])) / hs.length, mq = sum(hs.map(h => q[h])) / hs.length;
        for (const h of hs) { top += (p[h] - mp) * (q[h] - mq); low += (p[h] - mp) ** 2; all.push(q[h]); }
        if (d >= at - 24 * rules.near) { np += mp; nq += mq; m++; }
      }
      if (!m) return null;
      all.sort((x, y) => x - y);
      return { p: np / m, q: nq / m, slope: low > 0 ? Math.max(0, top / low) : 0, min: all[0], max: all[all.length - 1] };
    }));
  }

  // the ends of the price scale: plants without fuel cost stop between zero and minus `spill`; above `dear`, users cut `cut` of their use per euro, a tenth at most
  function ends(data, a, h, rules) {
    const s = data.areas[a], free = s.wind[h] + s.solar[h];
    return [{ p: 0, q: 0, slope: free / rules.spill, min: -free, max: 0 }, { p: rules.dear, q: 0, slope: rules.cut * s.use[h], min: 0, max: .1 * s.use[h] }];
  }

  // the engine's own picture of the 24 hours from hour `at`; more[area][hour] is extra power made (plus) or used (minus)
  function day(data, at, plants, more, rules = RULES) {
    const out = []; let start = null;
    for (let h = at; h < at + 24; h++) {
      if (!complete(data, h)) { out.push(null); continue; }
      const areas = AREAS.map((a, i) => ({ net: net(data, a, h) + (more ? more[i][h - at] : 0), flex: [...plants[i].map(f => f || NONE), ...ends(data, a, h, rules)] }));
      for (const a of KNOTS) areas.push({ net: 0, flex: [], knot: true });
      const r = solve(areas, wires(data, h, rules), start || [...AREAS, ...KNOTS].map(a => clamp(data.areas[a].price[h - 24] ?? 50, 0, 200)), rules); start = r.price;
      r.carried = carried(data, h, r, more ? more.map(m => m[h - at]) : ZERO); out.push(r);
    }
    return out;
  }

  // ------------------------------------------------------------------ "if I add this here, what changes?"
  /* What each site adds (plus) or takes (minus) in its area, hour by hour. sites: [{ area, type, mw, load, hours }]
     use: a steady user, load = share of full power in percent; steady: a plant at a steady load; wind, solar: follow what wind and sun really made
     in that area that hour, as a share of the most they made in the weeks before; battery: fills in the cheapest hours and empties in the dearest,
     `hours` of storage, 85% comes back. */
  const BACK = .85;
  function extra(data, at, sites, rules = RULES) {
    const out = AREAS.map(() => new Float64Array(24)), notes = [];
    for (const s of sites) {
      const i = AT[s.area]; if (i === undefined || !real(s.mw) || s.mw <= 0) { notes.push(`${s.area || 'A site'}: left out, its area or size is not known`); continue; }
      const share = real(s.load) ? clamp(s.load, 0, 100) / 100 : 1, d = data.areas[s.area];
      if (s.type === 'use' || s.type === 'steady') for (let k = 0; k < 24; k++) out[i][k] += (s.type === 'use' ? -1 : 1) * share * s.mw;
      else if (s.type === 'wind' || s.type === 'solar') {
        const top = Math.max(0, ...d[s.type].slice(Math.max(0, at - 24 * rules.days), at + 24).filter(real));
        if (top < 20) { notes.push(`${s.area}: too little ${s.type} power there to know how it runs`); continue; }
        for (let k = 0; k < 24; k++) out[i][k] += s.mw * (d[s.type][at + k] || 0) / top;
      } else if (s.type === 'battery') {
        const n = clamp(Math.round(s.hours || 2), 1, 10), order = [...Array(24).keys()].filter(k => real(d.price[at + k])).sort((a, b) => d.price[at + a] - d.price[at + b]);
        for (const k of order.slice(0, n)) out[i][k] -= s.mw;
        for (const k of order.slice(-n)) out[i][k] += s.mw * BACK;
      } else notes.push(`${s.area}: left out, "${s.type}" is not a kind of site this can work out`);
    }
    return { mw: out, notes };
  }

  /* The day with and without the sites. water: 'use' (the reservoirs give what the price asks for) or 'keep' (every area must end the day with
     as much water as it would have had, so the power has to come from somewhere else). The truth lies between: water used today is missing later.
     Everything returned under `change` is calculated: with less without. `real` is measured. Null hours lack data. */
  /* What passed the test against 84 real days (docs/HOUR-SIM-TEST.md). Price, flows and which plants run did not, so whatIf leaves them out
     unless it is asked for research. The balance passed in six areas; miss is how far off it was in an average hour, MW: always show it alongside. */
  const SHOW = { price: false, flows: false, plants: false, balance: { NO1: 118, SE3: 146, SE4: 67, FI: 231, DK1: 93, DK2: 87 } };
  function whatIf(data, at, sites, { water = 'use', rules = RULES, research = false } = {}) {
    const plants = learn(data, at, rules), { mw, notes } = extra(data, at, sites, rules), before = day(data, at, plants, null, rules);
    let after = day(data, at, plants, mw, rules);
    const used = (r, i) => sum(r.filter(Boolean).map(x => x.flex[i][0]));
    if (water === 'keep') {
      const now = plants.map(f => f.slice());
      for (let round = 0; round < 60; round++) {
        let far = 0;
        for (let i = 0; i < N; i++) {
          const f = now[i][0]; if (!f || f.max - f.min < 1) continue;
          const gap = used(after, i) - used(before, i); far = Math.max(far, Math.abs(gap));
          now[i][0] = { ...f, p: f.p + clamp(gap / (24 * (f.slope + 5)), -20, 20) };
        }
        if (far < 1) break;
        after = day(data, at, now, mw, rules);
      }
    }
    const per = f => before.map((b, k) => b && after[k] ? f(b, after[k], k) : null), change = {};
    AREAS.forEach((a, i) => {
      change[a] = { added: per((b, c, k) => mw[i][k]), hydro: per((b, c) => c.flex[i][0] - b.flex[i][0]), heat: per((b, c) => c.flex[i][1] - b.flex[i][1]), price: per((b, c) => c.price[i] - b.price[i]) };
      change[a].balance = per((b, c, k) => mw[i][k] + change[a].hydro[k] + change[a].heat[k]);
      change[a].water = sum(change[a].hydro.filter(real));      // MWh taken from (plus) or kept in (minus) the reservoirs that day
    });
    if (!research) for (const a of AREAS) {
      const c = change[a], miss = SHOW.balance[a];
      change[a] = { added: c.added, balance: miss ? c.balance : null, miss: miss || null };
    }
    return { startUtc: new Date(Date.parse(data.startUtc) + at * 36e5).toISOString(), water, notes, change,
      flows: data.borders.map((b, j) => ({ a: b.a, b: b.b, measured: b.flow.slice(at, at + 24), is: b.flowIs, change: research ? per((x, y) => x.carried[j] === null ? null : y.carried[j] - x.carried[j]) : null })),
      real: Object.fromEntries(AREAS.map(a => [a, Object.fromEntries(['price', 'use', ...FLEX, ...GIVEN].map(k => [k, data.areas[a][k].slice(at, at + 24)]))])) };
  }

  root.NordlHours = { AREAS, RULES, SHOW, FLEX, GIVEN, solve, learn, day, complete, borders, wires, extra, whatIf };
})(typeof window === 'undefined' ? globalThis : window);
