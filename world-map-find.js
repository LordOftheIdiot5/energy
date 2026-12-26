/* Finds real power for a place on the Simulated map: the price area, the nearest substations and lines that are strong enough,
   the price, the supply and the big power plants around. Nordic countries only so far.
   Data: data/world-map/nordic-power-v1.json (scripts/nordic_power.py) and the live data/energy.json. No drawing here, so it can be tested on its own.
   What a line can carry is a rule of thumb. Spare capacity is only what the grid companies have published themselves,
   data/world-map/nordic-grid-capacity-v1.json (scripts/nordic_grid_capacity.py); a substation without a figure stays unknown. */
(function (root) {
  'use strict';
  const BOX = [3, 54, 32, 72], REACH = 150;      // km searched around a place
  // about what one ordinary alternating-current circuit carries, MW, from its voltage up
  const CARRY = [[380, 1000], [200, 400], [100, 150], [45, 60], [20, 15], [1, 5]];
  const CLASS = { 380: '380–420 kV', 200: '220–300 kV', 100: '110–150 kV', 45: '45–66 kV' };
  let data = null, loading = null, spare = null, asking = null;

  const rad = Math.PI / 180;
  function km(a, b) { const u = Math.sin((b[1] - a[1]) * rad / 2), v = Math.sin((b[0] - a[0]) * rad / 2); return 12742 * Math.asin(Math.min(1, Math.sqrt(u * u + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * v * v))); }
  const carry = kv => (CARRY.find(c => kv >= c[0]) || CARRY[CARRY.length - 1])[1];
  // the lowest voltage step whose single circuit carries the power; above that several circuits at the top step
  function need(mw) { const c = [...CARRY].reverse().find(x => x[0] >= 45 && x[1] >= mw) || CARRY[0]; return { kv: c[0], name: CLASS[c[0]], circuits: Math.max(1, Math.ceil(mw / c[1])), small: mw <= 10 }; }

  // the lines of a file, steps back to degrees, with a box around each line so that far ones are skipped quickly
  const unpack = d => { const out = { ...d, lines: d.lines.map(l => {
    let x = l[3], y = l[4]; const p = [[x / 1e4, y / 1e4]]; for (let i = 5; i < l.length; i += 2) { x += l[i]; y += l[i + 1]; p.push([x / 1e4, y / 1e4]); }
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]); return { kv: l[0], cable: !!l[1], circuits: l[2], p, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  }) };
    // lines that share their masts with other voltages: others is '132/66'; known: the map says how many circuits run at the highest
    for (const [i, others, known] of Array.isArray(d.shared) ? d.shared : []) if (out.lines[i]) out.lines[i].shared = { kvs: others.split('/').map(Number), known: !!known };
    return out; };
  function load(get) {
    return loading || (loading = get('data/world-map/nordic-power-v1.json').then(d => {
      if (!d || d.schemaVersion !== 1 || !Array.isArray(d.lines)) { loading = null; return false; }
      data = unpack(d);
      return true;
    }));
  }

  function loadRoom(get) {
    return asking || (asking = get('data/world-map/nordic-grid-capacity-v1.json').then(d => {
      if (!d || d.schemaVersion !== 1 || !d.stations) { asking = null; return false; }
      spare = { ...d, list: Object.entries(d.stations).map(([k, e]) => ({ at: k.split(',').map(Number), e })) }; return true;
    }));
  }
  // what is published for a substation: { e: the figure or null, county: the national grid in that county or null, sources }; null when the file is not here
  function room(lon, lat) {
    if (!spare) return null;
    const k = `${+(+lon).toFixed(4)},${+(+lat).toFixed(4)}`, c = spare.countyOf[k];
    // several mapped yards of one substation count once in near(), so a figure on the yard next door is the same substation's
    const hit = spare.stations[k] ? { e: spare.stations[k] } : spare.list.filter(s => Math.abs(s.at[1] - lat) < .004 && km(s.at, [lon, lat]) < .4).sort((p, q) => km(p.at, [lon, lat]) - km(q.at, [lon, lat]))[0];
    return { e: hit ? hit.e : null, county: c === undefined ? null : spare.counties[c], sources: spare.sources };
  }

  function inside(ring, x, y) { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) on = !on; } return on; }
  // nearest point of a line of points, km (flat earth around the place: fine for tens of kilometres)
  function nearest(p, x, y) {
    const kx = 111.32 * Math.cos(y * rad), ky = 110.57; let best = { km: Infinity };
    for (let i = 1; i < p.length; i++) {
      const ax = (p[i - 1][0] - x) * kx, ay = (p[i - 1][1] - y) * ky, dx = (p[i][0] - p[i - 1][0]) * kx, dy = (p[i][1] - p[i - 1][1]) * ky, l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best.km) best = { km: d, at: [p[i - 1][0] + t * (p[i][0] - p[i - 1][0]), p[i - 1][1] + t * (p[i][1] - p[i - 1][1])] };
    }
    return best;
  }
  const possible = (x, y) => x >= BOX[0] && x <= BOX[2] && y >= BOX[1] && y <= BOX[3];
  /* The price area of a place. Outside the outlines but not on a neighbour's land it is taken as sea: the nearest area within 100 km.
     The outlines are simplified, so a place within 3 km of another area says so. */
  function area(x, y) {
    if (!data || !possible(x, y)) return null;
    const dist = a => Math.min(...a.rings.map(r => nearest(r, x, y).km));
    const home = data.areas.find(a => a.rings.some(r => inside(r, x, y)));
    if (home) { const other = data.areas.find(a => a !== home && dist(a) < 3); return { zone: home.zone, country: home.country, sea: false, border: other ? other.zone : null }; }
    if (data.outside.some(r => inside(r, x, y))) return null;
    const best = data.areas.map(a => ({ a, d: dist(a) })).sort((p, q) => p.d - q.d)[0];
    return best.d <= 100 ? { zone: best.a.zone, country: best.a.country, sea: best.d > 1.5, border: null } : null;
  }

  const wide = (x, y, d) => { const h = d / 110.57, w = d / (111.32 * Math.cos(y * rad)); return [x - w, y - h, x + w, y + h]; };
  const meets = (b, c) => b[0] <= c[2] && b[2] >= c[0] && b[1] <= c[3] && b[3] >= c[1];
  // a new site connects to the grid of its own country, so a station or line across a border is passed over
  function near(x, y, mw) {
    const home = area(x, y); if (!home) return null;
    const same = (lon, lat) => { const a = area(lon, lat); return !!a && a.country === home.country; };
    const n = need(mw), box = wide(x, y, REACH), here = [x, y], stations = [];
    const all = data.stations.filter(s => s[0] >= box[0] && s[0] <= box[2] && s[1] >= box[1] && s[1] <= box[3])
      .map(s => { const kvs = s[2].split('/').map(Number); return { lon: s[0], lat: s[1], kvs, name: s[3], operator: s[4], plant: !!s[5], km: km(here, s), enough: kvs[0] >= n.kv }; }).filter(s => s.km <= REACH).sort((a, b) => a.km - b.km);
    // several mapped yards of one substation count once: the strongest speaks for them
    for (const s of all) { const twin = stations.find(o => km([o.lon, o.lat], [s.lon, s.lat]) < 0.4); if (!twin) stations.push(s); else if (s.kvs[0] > twin.kvs[0]) Object.assign(twin, { kvs: s.kvs, enough: s.enough, name: s.name || twin.name, operator: s.operator || twin.operator, lon: s.lon, lat: s.lat, km: s.km }); }
    stations.sort((a, b) => a.km - b.km);
    const strong = []; for (const s of stations) { if (strong.length === 3) break; if (s.enough && same(s.lon, s.lat)) strong.push(s); }
    const weak = stations.find(s => !s.enough && (!strong[0] || s.km < strong[0].km * .7) && same(s.lon, s.lat)) || null;
    if (weak) weak.circuits = Math.ceil(mw / carry(weak.kvs[0]));
    let line = null;
    for (const l of data.lines) {
      if (l.kv < n.kv || !meets(l.box, box)) continue;
      const q = nearest(l.p, x, y); if (q.km <= REACH && (!line || q.km < line.km) && same(q.at[0], q.at[1])) line = { ...q, kv: l.kv, cable: l.cable, circuits: l.circuits };
    }
    const plants = data.plants.map(p => ({ lon: p[0], lat: p[1], type: p[2], mw: p[3], name: p[4], km: km(here, p) })).filter(p => p.km <= 50).sort((a, b) => b.mw - a.mw);
    return { need: n, strong, weak, line, plants: plants.slice(0, 3), plantCount: plants.length, plantMw: plants.reduce((t, p) => t + p.mw, 0) };
  }
  // the real lines around a place, for drawing
  function lines(x, y, d) { const box = wide(x, y, d); return data ? data.lines.filter(l => meets(l.box, box)) : []; }

  // the price this hour and over the day, EUR per MWh; null where the file holds none for this moment
  function price(energy, zone, now = Date.now()) {
    const a = (energy && energy.zones || []).find(z => z.zone === zone && !z.stale), b = (energy && energy.europe || []).find(z => z.zone === zone && !z.stale);
    const from = a && a.today && Array.isArray(a.today.hourStartsUtc) ? [a.today.hourStartsUtc, (a.today.eur || []).map(v => v == null ? null : v * 1000), 3600e3, a.displaySource]
      : b && Array.isArray(b.startsUtc) ? [b.startsUtc, (b.cents || []).map(v => v == null ? null : v * 10), (b.intervalSeconds || 3600) * 1000, b.priceSource] : null;
    if (!from) return null;
    const [starts, vals, step, source] = from, real = vals.filter(v => v != null); if (!real.length) return null;
    const i = starts.findIndex(s => now >= Date.parse(s) && now < Date.parse(s) + step); if (i < 0) return null;
    return { now: vals[i], mean: real.reduce((t, v) => t + v, 0) / real.length, min: Math.min(...real), max: Math.max(...real), source };
  }
  const CODE = { Norway: 'NO', Sweden: 'SE', Finland: 'FI', Denmark: 'DK' };
  /* What a country uses. Statnett's figure for Sweden is wrong: most often about 4,100 MW above the load ENTSO-E reports (77 hours, 20-24 Dec 2026) and too high in
   * every week since October, but at times far below. It is never shown. Instead: made + taken in - sent out, called an estimate; within USE_OFF MW of that load in nine of ten hours.
   * Not known when a border of the country is missing or its direction is not certain. The other countries' figures agree with that load and are shown. */
  const USE_OFF = { Sweden: 900 };
  function use(g, country, c, makes) {
    if (!USE_OFF[country]) return { uses: c.consumption, usesKind: 'measured' };
    const k = CODE[country], home = a => String(a).slice(0, 2) === k, flows = (g.flows || []).filter(f => home(f.from) !== home(f.to));
    if (!flows.length || !flows.every(f => Number.isFinite(f.mw)) || (g.flowsUnconfirmed || []).some(u => (u.areas || []).some(home))) return { uses: null, usesKind: 'unknown' };
    const uses = makes + flows.reduce((t, f) => t + (home(f.to) ? f.mw : -f.mw), 0);
    return uses > 0 ? { uses, usesKind: 'estimated', usesGive: USE_OFF[country] } : { uses: null, usesKind: 'unknown' };
  }
  function supply(energy, country, now = Date.now()) {
    const g = energy && energy.grid, c = g && g.byCountry && g.byCountry[CODE[country]]; if (!c || !(c.consumption > 0) || (country === 'Denmark' && !g.denmark)) return null;   // Statnett's Danish production stands still
    const mix = Object.entries(c).filter(([k, v]) => k !== 'consumption' && v > 0).sort((a, b) => b[1] - a[1]), makes = mix.reduce((t, m) => t + m[1], 0); if (!makes) return null;
    const at = g.since && g.since[CODE[country]] || g.checkedAt;
    return { makes, ...use(g, country, c, makes), top: mix.slice(0, 2).map(([k, v]) => [k, v / makes]), hours: (now - Date.parse(at)) / 3600e3, source: country === 'Denmark' && g.denmark ? g.denmark.source : g.source };
  }
  const water = (energy, zone) => { const r = energy && energy.reservoirs, z = r && r.zones && r.zones[zone]; return z && z.fill > 0 ? { fill: z.fill * 100, normal: z.normal > 0 ? z.normal * 100 : null, week: r.week } : null; };

  root.NordlFind = { load, loadRoom, room, area, near, lines, need, carry, km, price, supply, water, possible, unpack, inside, use(d, r) { loading = asking = spare = null; if (r) loadRoom(() => Promise.resolve(r)); return load(() => Promise.resolve(d)); }, off: (p, x, y) => nearest(p, x, y).km, get all() { return data; }, get sources() { return data && data.sources; } };
})(typeof window === 'undefined' ? globalThis : window);
