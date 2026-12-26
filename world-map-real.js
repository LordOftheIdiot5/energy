/* Real things on the Simulated map: "Show what's here" draws the real power plants, substations and lines in the view, and one of them
   can be added to the build as a copy (world-map-sim.js). The copy remembers its source, date and original values; the real data never changes.
   The Nordic countries come as one set, from the data world-map-find.js holds, with Norway's hydro plants under 20 MW from NVE in a small file of their own.
   Every other country is a set of its own (scripts/europe_real.py), fetched only when someone asks what is there in that country, or when a plan holds a copy from it. The upper part has no drawing in it, so it can be tested on its own.
   Our rows have no lasting numbers, so a thing is found again by its place, kind and voltage. What is not known is said as not known. */
(function (root) {
  'use strict';
  const F = root.NordlFind, YARD = .4, NEAR = .3, SHORT = .3, POINTS = 120;      // km: yards of one substation, a line end at a substation, the shortest line shown; corners kept in a build
  const KIND = { wind: 'turbine', solar: 'solar', hydro: 'hydro', nuclear: 'nuclear', gas: 'gas', coal: 'coal', bioenergy: 'bio', geothermal: 'geothermal' };
  const SMALL = 'data/world-map/norway-small-hydro-v1.json';
  const OF = { plant: 'Power plants', station: 'Substations', line: 'Lines' };
  const real = v => typeof v === 'number' && Number.isFinite(v), text = (s, n) => typeof s === 'string' ? s.trim().slice(0, n) : '';
  const long = p => p.slice(1).reduce((t, q, i) => t + F.km(p[i], q), 0);
  const LANDS = 'data/world-map/real-countries-v1.json', FILE = land => `data/world-map/real-${land.toLowerCase()}-v1.json`;
  // a set is known by its land: '' for the Nordic countries, else two letters. index: which countries there are; wanted: the lands that copies in a plan came from
  // absent: the lands that failed to load the last time they were asked for
  const sets = new Map(), wanted = new Set(), asked = new Map(), absent = new Set();
  let all = null, small = null, index = null, not = [];      // small: Norway's small hydro plants, null while they are not here

  // things kept in squares of about 3 km, so that the ones near a place are found quickly
  const cell = (x, y) => Math.floor(x * 20) + ',' + Math.floor(y * 40);
  function near(grid, p, d) {
    let best = null; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const s of grid.get(cell(p[0] + i / 20, p[1] + j / 40)) || []) { const k = F.km(p, [s.lon, s.lat]); if (k < d && (!best || k < best.k)) best = { s, k }; }
    return best && best.s;
  }
  const put = (grid, s) => { const k = cell(s.lon, s.lat); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); };
  // fewer corners, the same line: the points that stray least from it go first
  function thin(p, most) {
    for (let tol = .02; p.length > most; tol *= 1.6) {
      const keep = new Set([0, p.length - 1]), todo = [[0, p.length - 1]];
      while (todo.length) {
        const [a, b] = todo.pop(), kx = 111.32 * Math.cos(p[a][1] * Math.PI / 180), ky = 110.57, dx = (p[b][0] - p[a][0]) * kx, dy = (p[b][1] - p[a][1]) * ky, l = dx * dx + dy * dy; let far = tol, at = 0;
        for (let i = a + 1; i < b; i++) { const x = (p[i][0] - p[a][0]) * kx, y = (p[i][1] - p[a][1]) * ky, t = l ? Math.max(0, Math.min(1, (x * dx + y * dy) / l)) : 0, d = Math.hypot(x - t * dx, y - t * dy); if (d > far) { far = d; at = i; } }
        if (at) { keep.add(at); todo.push([a, at], [at, b]); }
      }
      p = p.filter((q, i) => keep.has(i));
    }
    return p;
  }

  /* The data as things: plants, substations (mapped yards within 400 m count as one) and lines (mapped pieces that continue each other, same voltage,
     kind and number of circuits, up to a substation or a place where any third piece has a point). Pieces under 300 m are mostly wiring at a substation and are left out. */
  function rows(d, land, small) {
    const day = s => (/\((\d{4}-\d\d(?:-\d\d)?)/.exec(s || '') || [])[1] || String(d.generated || '').slice(0, 10), plants = [], stations = [], lines = [], yards = new Map(), said = new Map((Array.isArray(d.plantNotes) ? d.plantNotes : []).map(x => [x[0], { size: x[1] === 'size', text: x[2], source: x[3] === 'NVE' ? d.sources.windInNorway || x[3] : x[3] }])),
      from = { gem: { source: d.sources.plants, date: day(d.sources.plants) }, grid: { source: d.sources.grid, date: day(d.sources.grid) } };      // each thing names its own source: a second plant list can join with its own credit and date
    if (!land) not = Array.isArray(d.plantsLeftOut) ? d.plantsLeftOut : [];      // wind farms of the source that NVE does not confirm, [name, MW, why]
    if (small) { from.nve = { source: small.source, date: day(small.source) }; for (const p of small.plants) plants.push({ of: 'plant', land, from: 'nve', lon: p[0], lat: p[1], kind: 'hydro', mw: real(p[2]) && p[2] > 0 ? p[2] : null, name: p[3] || '', gwh: real(p[4]) && p[4] > 0 ? p[4] : null }); }
    for (const p of d.plants) if (KIND[p[2]]) plants.push({ of: 'plant', land, from: 'gem', lon: p[0], lat: p[1], kind: KIND[p[2]], mw: real(p[3]) && p[3] > 0 ? p[3] : null, name: p[4] || '', said: said.get(p[4]) || null, ...(land ? { rough: !!(p[5] & 1), sea: !!(p[5] & 2) } : {}) });
    for (const s of d.stations) {
      const kvs = s[2].split('/').map(Number).filter(v => v > 0), one = near(yards, s, YARD);
      if (one) { one.kvs = [...new Set([...one.kvs, ...kvs])].sort((a, b) => b - a); one.name = one.name || s[3] || ''; one.operator = one.operator || s[4] || ''; continue; }
      const t = { of: 'station', land, from: 'grid', lon: s[0], lat: s[1], kvs, name: s[3] || '', operator: s[4] || '' }; stations.push(t); put(yards, t);
    }
    const L = d.lines, ends = new Map(), points = new Map(), used = new Set(), first = l => l.p[0].join(), last = l => l.p[l.p.length - 1].join();
    L.forEach((l, i) => { for (const k of [first(l), last(l)]) { if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); } for (const k of new Set(l.p.map(q => q.join()))) points.set(k, (points.get(k) || 0) + 1); });
    // for the record: how many joins were made, and how many of them turn sharply (over 60 degrees), where a mapped line may really end
    const joins = { made: 0, sharp: 0 }, turn = (a, b, c) => { const w = Math.cos(b[1] * Math.PI / 180), t = Math.abs(Math.atan2((b[0] - a[0]) * w, b[1] - a[1]) - Math.atan2((c[0] - b[0]) * w, c[1] - b[1])) * 180 / Math.PI; return Math.min(t, 360 - t); };
    const at = new Map(), yard = k => { if (!at.has(k)) at.set(k, near(yards, k.split(',').map(Number), NEAR)); return at.get(k); };
    L.forEach((l, i) => {
      if (used.has(i)) return; used.add(i); let path = l.p, pieces = 1; const mix = { kvs: new Set(), km: 0, known: true }, with_ = x => { if (x.shared) { x.shared.kvs.forEach(v => mix.kvs.add(v)); mix.km += long(x.p); mix.known = mix.known && x.shared.known; } }; with_(l);
      for (let side = 0; side < 2; side++) {      // on from the last point; then turned round, on from the other end
        for (let now = i; ;) {
          const k = path[path.length - 1].join(), meet = ends.get(k); if (yard(k) || meet.length !== 2 || points.get(k) !== 2) break;
          const n = meet[0] === now ? meet[1] : meet[0], m = L[n]; if (used.has(n) || m.kv !== l.kv || m.cable !== l.cable || m.circuits !== l.circuits) break;
          const more = first(m) === k ? m.p : [...m.p].reverse(); joins.made++; pieces++; if (turn(path[path.length - 2], path[path.length - 1], more[1]) > 60) joins.sharp++;
          used.add(n); with_(m); path = path.concat(more.slice(1)); now = n;
        }
        path = [...path].reverse();
      }
      const km = long(path); if (km < SHORT) return;
      const xs = path.map(q => q[0]), ys = path.map(q => q[1]);
      lines.push({ of: 'line', land, from: 'grid', pieces, type: l.cable ? 'cable' : 'line', kv: l.kv, circuits: Math.max(1, l.circuits || 1), ...(mix.kvs.size ? { shared: { kvs: [...mix.kvs].sort((a, b) => b - a), km: Math.min(km, mix.km), known: mix.known } } : {}), km, path, ends: [yard(path[0].join()), yard(path[path.length - 1].join())], box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    });
    return { data: d, small, from, plant: plants, station: stations, line: lines, joins };
  }
  // a set that comes later goes last, so that the numbers on the page stay what they were
  function read(d, land = '') {
    sets.set(land, rows(d, land, land ? null : small)); const list = [...sets.values()], every = of => list.flatMap(s => s[of]);
    all = { plant: every('plant'), station: every('station'), line: every('line'), joins: { made: list.reduce((t, s) => t + s.joins.made, 0), sharp: list.reduce((t, s) => t + s.joins.sharp, 0) } };
    for (const of of Object.keys(OF)) all[of].forEach((t, i) => { t.id = of + i; });      // for this visit only
    return true;
  }
  // the small plants may fail to load: then the rest is shown, the page says so, and the next press tries again
  const less = get => small || !get ? Promise.resolve() : Promise.resolve().then(() => get(SMALL)).then(d => { if (d && d.schemaVersion === 1 && Array.isArray(d.plants) && d.leftOut && Array.isArray(d.leftOut.maybeCounted)) small = d; }).catch(() => {});
  const north = get => Promise.all([F.load(get), less(get)]).then(([ok]) => { const s = sets.get(''); return ok ? !!s && s.data === F.all && s.small === small || read(F.all) : false; });
  // one country; a file that fails is asked for again at the next press
  function country(get, land) {
    if (sets.has(land)) return Promise.resolve(true);
    list(get); if (!asked.has(land)) asked.set(land, Promise.resolve().then(() => get(FILE(land))).then(d => !!d && d.schemaVersion === 1 && d.country === land && ['plants', 'stations', 'lines'].every(k => Array.isArray(d[k])) && read(F.unpack(d), land)).catch(() => false).then(ok => { asked.delete(land); return ok; }));
    return asked.get(land);
  }
  // without lands: those that the copies in the plan came from
  const load = (get, lands = wanted.size ? [...wanted] : ['']) => Promise.all(lands.map(l => (l ? country(get, l) : north(get)).then(ok => { ok ? absent.delete(l) : absent.add(l); return ok; }, e => { absent.add(l); throw e; }))).then(ok => ok.every(Boolean));
  let listing = null;      // asked for once, also when several parts of the page want it at the same time
  const list = get => index ? Promise.resolve(true) : listing || (listing = Promise.resolve().then(() => get(LANDS)).then(d => {
    if (!d || d.schemaVersion !== 1 || !Array.isArray(d.countries)) return false;
    index = d.countries.map(c => { const xs = c.rings.flatMap(r => r.map(q => q[0])), ys = c.rings.flatMap(r => r.map(q => q[1])); return { ...c, land: c.nordic ? '' : c.code, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; }); return true;
  }).catch(() => false).then(ok => { listing = null; return ok; }));
  // the land of a place, at sea the nearest one within 60 km; null where we have nothing. Without the list only the Nordic countries are known
  function where(x, y) {
    if (!index) return F.possible(x, y) ? '' : null; let best = null;
    for (const c of index) {
      if (x < c.box[0] - 2 || x > c.box[2] + 2 || y < c.box[1] - 1 || y > c.box[3] + 1) continue;
      if (c.rings.some(r => F.inside(r, x, y))) return c.land;
      const d = Math.min(...c.rings.map(r => F.off(r, x, y))); if (d < 60 && (!best || d < best.d)) best = { land: c.land, d };
    }
    return best && best.land;
  }
  const WHAT = { solar: 'solar', wind: 'wind', hydro: 'hydropower', bioenergy: 'bioenergy', nuclear: 'nuclear', coal: 'coal', gas: 'gas and oil power' };
  // how much of a country's power is on this map, in plain words; '' where we have not worked it out (the Nordic countries) or where nearly all is here
  function about(c) {
    const s = c && c.share; if (!s || s.all === null || s.all >= 90) return '';
    const how = [['all', 1], ['most', 40], ['about half of the', 60], ['some', 101]], groups = how.map(([word, top], n) => [word, s.missing.filter(m => m[1] < top && m[1] >= (n ? how[n - 1][1] : 0)).map(m => WHAT[m[0]])]).filter(g => g[1].length);      // each kind of power, so that a large missing group is always named
    const and = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0], gone = groups.map(([word, l]) => `${word} ${and(l)}`).join('; ');
    return `About ${s.all}% of ${c.name}’s installed power is on this map.${gone ? ` Missing: ${gone}.` : ''}${c.gone ? ` ${c.gone}` : ''}`;
  }
  const share = (x, y) => { const l = index && where(x, y); return l ? about(index.find(c => c.land === l)) : ''; };      // for the answer about a place, on the page and in the report
  const nameOf = land => land ? ((index || []).find(c => c.land === land) || { name: new Intl.DisplayNames(['en'], { type: 'region' }).of(land) }).name : 'the Nordic countries';
  const get = id => { const m = /^([a-z]+)(\d+)$/.exec(id || ''); return all && m && Object.hasOwn(OF, m[1]) ? all[m[1]][+m[2]] || null : null; };

  // the name a person sees; a line has none in our data, so it is named by where it ends
  function title(t) {
    if (t.of === 'plant') return t.name || 'Power plant without a name';
    if (t.of === 'station') return t.name || 'Substation without a name';
    const n = t.ends.map(s => s && (s.name || 'a substation')); return `${t.kv} kV ${t.type === 'cable' ? 'cable' : 'line'}${n[0] && n[1] ? ` ${n[0]} – ${n[1]}` : n[0] || n[1] ? ` from ${n[0] || n[1]}` : ''}`;
  }

  // ------------------------------------------------------------------ the copy in a build: { real: { of, source, date, was } }, closed
  const r6 = p => [+p[0].toFixed(6), +p[1].toFixed(6)], record = (t, was) => { const f = sets.get(t.land).from[t.from]; return { of: t.of, source: f.source + (t.said && t.said.size ? `. Size: ${t.said.source.split(': http')[0]}` : ''), date: f.date, ...(t.land ? { land: t.land } : {}), was }; };
  function copy(t) {      // as the build keeps it, without its number
    if (t.of === 'line') {
      const p = thin(t.path, POINTS).map(r6), end = (s, q) => s ? { at: r6([s.lon, s.lat]), name: (s.name || 'Substation without a name').slice(0, 60), kvs: s.kvs.slice(0, 4) } : { at: q, name: 'End of the mapped line', kvs: [] };
      const via = p.slice(t.ends[0] ? 0 : 1, t.ends[1] ? p.length : -1);
      return { type: t.type, a: end(t.ends[0], p[0]), b: end(t.ends[1], p[p.length - 1]), via, kv: t.kv, circuits: t.circuits, real: record(t, { pieces: t.pieces, type: t.type, kv: t.kv, circuits: t.circuits, km: +t.km.toFixed(2), ...(t.shared ? { shared: { ...t.shared, km: +t.shared.km.toFixed(2) } } : {}) }) };
    }
    const kind = t.of === 'station' ? 'substation' : t.kind === 'turbine' && sea(t) ? 'offshore' : t.kind, name = title(t).slice(0, 60).trim();
    return { kind, name, lon: +t.lon.toFixed(6), lat: +t.lat.toFixed(6), size: t.of === 'plant' ? t.mw : null, turn: 0, real: record(t, t.of === 'plant' ? { kind, name, mw: t.mw, ...(t.from === 'nve' ? { gwh: t.gwh } : {}), ...(t.rough ? { rough: true } : {}) } : { name, kvs: t.kvs.slice(0, 6), operator: t.operator.slice(0, 80).trim(), mva: null }) };
  }
  const sea = t => { if (t.land) return t.sea; const a = F.area(t.lon, t.lat); return !!a && a.sea; };
  // from a file or storage: nothing is trusted. Makes: the kinds that make power, given by the build
  function clean(r, makes) {
    if (!r || typeof r !== 'object' || !Object.hasOwn(OF, r.of) || !r.was || typeof r.was !== 'object') return null;
    const w = r.was, kvs = (Array.isArray(w.kvs) ? w.kvs : []).filter(v => real(v) && v >= 1 && v <= 1500).slice(0, 6), num = v => real(v) && v > 0 && v <= 1e9 ? v : null; let was;
    if (r.of === 'plant') { if (!makes.has(w.kind)) return null; was = { kind: w.kind, name: text(w.name, 60) || 'Power plant', mw: num(w.mw), ...('gwh' in w ? { gwh: num(w.gwh) } : {}), ...(w.rough === true ? { rough: true } : {}) }; }      // gwh: only where the source gives a normal year; rough: the source knows the place only roughly
    else if (r.of === 'station') was = { name: text(w.name, 60) || 'Substation', kvs, operator: text(w.operator, 80), mva: null };
    else { if ((w.type !== 'line' && w.type !== 'cable') || !(w.kv >= 1 && w.kv <= 1500) || !Number.isInteger(w.circuits) || w.circuits < 1 || w.circuits > 40) return null; was = { type: w.type, kv: w.kv, circuits: w.circuits, km: num(w.km) || 0, pieces: Number.isInteger(w.pieces) && w.pieces > 1 ? w.pieces : 1 };
      const m = w.shared, v = m && Array.isArray(m.kvs) ? m.kvs.filter(v => real(v) && v >= 1 && v <= 1500).slice(0, 6) : []; if (v.length) was.shared = { kvs: v, km: num(m.km) || 0, known: m.known === true }; }      // other voltages on the same masts
    const land = /^[A-Z]{2}$/.test(r.land) ? r.land : ''; wanted.add(land);
    return { of: r.of, source: text(r.source, 200) || 'Source not named', date: /^\d{4}-\d\d(-\d\d)?$/.test(r.date) ? r.date : '', ...(land ? { land } : {}), was };
  }
  // 'same' as in our data, 'changed' by the visitor or 'closed' by the visitor; '' for something new
  function state(x) {
    if (!x.real) return ''; if (x.closed) return 'closed'; const w = x.real.was;
    return (x.real.of === 'plant' ? x.kind !== w.kind || x.size !== w.mw : x.real.of === 'line' ? x.kv !== w.kv || x.circuits !== w.circuits : x.size !== null) ? 'changed' : 'same';
  }
  const words = x => ({ '': 'New', same: 'Real', changed: 'Real, changed by you', closed: x.real && x.real.of === 'plant' ? 'Real, closed by you' : 'Real, taken away by you' })[state(x)];
  /* The row of ours that a copy was made from, as a list: by place, kind and voltage, and only when one row fits. Two that fit count as not found (an
     empty list), never the nearest. Only lines mapped twice between the very same ends, as two circuits side by side, all stay in the list.
     A copy keeps its saved values in every case. null while the data is not here. */
  const only = l => l.length === 1 ? l : [], like = (a, b) => Math.abs(a - b) <= .03 * Math.max(a, b);
  function fits(x, path) {
    if (!x.real) return null; const w = x.real.was, all = sets.get(x.real.land || ''); if (!all) return null;      // each copy is looked for in the set it came from
    if (x.real.of === 'plant') {
      const nve = x.real.source.startsWith('NVE,'); if (nve && !small) return null;      // each copy is looked for in the source it came from
      const kind = all.plant.filter(p => (p.from === 'nve') === nve && (p.kind === w.kind || (p.kind === 'turbine' && w.kind === 'offshore')) && F.km([p.lon, p.lat], [x.lon, x.lat]) < (nve ? .5 : 20)), named = kind.filter(p => title(p).slice(0, 60).trim() === w.name); return named.length ? only(named) : only(kind.filter(p => F.km([p.lon, p.lat], [x.lon, x.lat]) < 1)); }
    if (x.real.of === 'station') return only(all.station.filter(s => Math.abs(s.lat - x.lat) < .004 && F.km([s.lon, s.lat], [x.lon, x.lat]) < YARD && (!w.kvs.length || s.kvs.some(a => w.kvs.some(b => like(a, b))))));
    const spots = [.25, .5, .75].map(f => along(path, f)), on = l => spots.every(q => q[0] >= l.box[0] - .01 && q[0] <= l.box[2] + .01 && q[1] >= l.box[1] - .01 && q[1] <= l.box[3] + .01 && F.off(l.path, q[0], q[1]) < .25);
    const fit = all.line.filter(l => l.type === w.type && like(l.kv, w.kv) && on(l)); if (fit.length < 2) return only(fit);
    // side by side: the very same line, or none. A copy that ends at a substation has the mapped end as its second point
    const ends = [path[0], path[1], path[path.length - 2], path[path.length - 1]], same = l => l.kv === w.kv && (l.circuits === w.circuits || !!l.shared) && Math.abs(l.km - w.km) < .02 && [l.path[0], l.path[l.path.length - 1]].every(q => ends.some(r => F.km(q, r) < .012));
    return fit.filter(same);
  }
  function along(p, f) { let left = long(p) * f; for (let i = 1; i < p.length; i++) { const d = F.km(p[i - 1], p[i]); if (d >= left && d > 0) return [p[i - 1][0] + left / d * (p[i][0] - p[i - 1][0]), p[i - 1][1] + left / d * (p[i][1] - p[i - 1][1])]; left -= d; } return p[p.length - 1]; }
  // a line saved in a plan before 24 December 2026 can have all the circuits on its masts counted at the highest voltage. The plan is never changed
  // by itself: the page says so, and the visitor can take the corrected number over. added: { id of the row: the copy }, from taken()
  const corrections = added => !all ? [] : [...added].map(([id, x]) => ({ t: get(id), x })).filter(({ t, x }) => t && t.of === 'line' && t.shared && !x.real.was.shared && t.circuits < x.real.was.circuits);
  // the plan with the corrected number in the copy's memory. A number the visitor typed stays; the old one from us is replaced
  function correct(plan, list) {
    const by = new Map(list.map(({ t, x }) => [x.id, t]));
    return { ...plan, links: plan.links.map(l => { const t = by.get(l.id); if (!t || !l.real) return l; const w = copy(t).real; return { ...l, circuits: l.circuits === l.real.was.circuits ? t.circuits : l.circuits, real: { ...l.real, source: w.source, date: w.date, was: { ...l.real.was, circuits: w.was.circuits, shared: w.was.shared } } }; }) };
  }
  // no longer in our data: true, false, or null while the data is not here
  const gone = (x, path) => { const m = fits(x, path); return m === null ? null : !m.length; };
  // which rows are in the build already: { id of the row: the copy }; of two lines mapped alike each copy takes its own
  function taken(copies, pathOf) { const out = new Map(); for (const x of copies) { const t = (fits(x, pathOf(x)) || []).find(t => !out.has(t.id)); if (t) out.set(t.id, x); } return out; }
  // one added real thing for "before and after": what it was, what it is now (null when closed), and where that comes from. note: what our data says about this one
  // plant beside its size, as that it does not feed the grid on land; it follows the copy into the report and the table. Looked up now, so an older plan has it too
  function entry(x, path) {
    const w = x.real.was, s = state(x), of = x.real.of, now = s === 'closed' ? null : of === 'plant' ? { kind: x.kind, name: x.name, mw: x.size } : of === 'line' ? { type: x.type, kv: x.kv, circuits: x.circuits, km: w.km } : { name: w.name, kvs: w.kvs, mva: x.size };
    const row = of === 'plant' ? (fits(x, path) || [])[0] : null, said = row && row.said && !row.said.size ? row.said : null;
    return { id: of === 'line' ? 'L' + x.id : x.id, of, state: s, gone: gone(x, path), ...(said ? { note: { text: said.text, source: said.source } } : {}), was: { ...w }, now, source: x.real.source, date: x.real.date };
  }

  // the real things in a box [west, south, east, north]; far out only the high voltages, and less says what is left out
  function within(b, zoom) {
    const min = zoom < 6.5 ? 200 : zoom < 8 ? 100 : 0, in_ = t => t.lon >= b[0] && t.lon <= b[2] && t.lat >= b[1] && t.lat <= b[3];
    return !all ? null : { min, plant: all.plant.filter(p => in_(p) && (p.from !== 'nve' || !min)), station: all.station.filter(s => in_(s) && s.kvs[0] >= min), line: all.line.filter(l => l.kv >= min && l.box[0] <= b[2] && l.box[2] >= b[0] && l.box[1] <= b[3] && l.box[3] >= b[1]) };
  }

  // ------------------------------------------------------------------ on the map and in the panel
  const NONE = { type: 'FeatureCollection', features: [] }, LIST = 12, opened = new Set(['plant']), fc = f => ({ type: 'FeatureCollection', features: f });
  let map, api, sim, on = false, busy = false, failed = false, view = null, shown = null, missed = '', coming = ''; const told = new Set();      // missed: the country that did not load; coming: the one on its way
  const pt = t => ({ type: 'Feature', properties: { id: t.id, of: t.of, small: t.from === 'nve', rough: !!t.rough, name: `Real: ${title(t)}${t.rough ? ' (place not exact)' : ''}` }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } });
  const ln = t => ({ type: 'Feature', properties: { id: t.id, of: 'line', kv: t.kv, cable: t.type === 'cable' }, geometry: { type: 'LineString', coordinates: t.path } });
  function look() {      // what is in view, without what is already in the build
    if (!on || !all) { view = null; return; }
    const b = map.getBounds(), mine = sim.added(); view = within([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getZoom());
    for (const of of Object.keys(OF)) view[of] = view[of].filter(t => !mine.has(t.id));
  }
  function draw() { const s = map && map.getSource('real-here'); if (s) s.setData(on && view && sim.on() ? fc([...view.line.map(ln), ...view.station.map(pt), ...view.plant.map(pt)]) : NONE); }
  function add() {      // called again after every change of map style, before the build's own layers
    if (!map || map.getSource('real-here')) return;
    const line = ['==', ['geometry-type'], 'LineString'], of = k => ['==', ['get', 'of'], k], amber = '#f2a541', label = (min, more) => ({ minzoom: min, layout: { 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-field': ['get', 'name'], 'text-anchor': 'top', 'text-offset': [0, .9] }, paint: { 'text-color': '#ffc877', 'text-halo-color': '#04101a', 'text-halo-width': 1.6 }, ...more });
    map.addSource('real-here', { type: 'geojson', data: NONE, attribution: '© OpenStreetMap contributors (ODbL), via Overture Maps; Global Energy Monitor (CC BY 4.0); NVE (NLOD 1.0)' });
    map.addLayer({ id: 'real-here-line', type: 'line', source: 'real-here', filter: line, layout: { 'line-join': 'round' }, paint: { 'line-color': amber, 'line-opacity': .7, 'line-width': ['step', ['get', 'kv'], 1.2, 100, 1.8, 200, 2.6, 380, 3.4] } });
    map.addLayer({ id: 'real-here-station', type: 'circle', source: 'real-here', filter: of('station'), paint: { 'circle-color': '#06101a', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 2.5, 10, 5], 'circle-stroke-color': amber, 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'real-here-plant', type: 'circle', source: 'real-here', filter: of('plant'), paint: { 'circle-color': amber, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4, 10, ['case', ['get', 'small'], 5.5, 8]], 'circle-opacity': ['case', ['get', 'rough'], .25, 1], 'circle-stroke-color': ['case', ['get', 'rough'], amber, '#06101a'], 'circle-stroke-width': 1.5 } });
    map.addLayer({ id: 'real-here-station-name', type: 'symbol', source: 'real-here', filter: of('station'), ...label(9.5) });
    map.addLayer({ id: 'real-here-plant-name', type: 'symbol', source: 'real-here', filter: of('plant'), ...label(7) });
    draw();
  }
  // while the map swaps its data for new data, MapLibre can throw "feature index out of bounds" for a moment. Moving the pointer: nothing found just then.
  // And when new data comes twice in a row, a thing can be gone from the map for a moment without an error, until the second is drawn.
  // A press is not lost: the same place is asked again on the next frames, for up to 300 ms after an error and until the real things are drawn (4 s at most),
  // and only then is it a press on empty map. The visitor's next press, key or turn of the wheel ends it: nothing opens behind them
  const PATIENCE = 4000; let lost = null, pressed = 0, sure = true, tries = 0, timer = 0;      // sure: the map has been quiet since its last news of the real things, and it finds them
  // the map can say "loaded" between two rounds of data, with the old answer in and the new one still under way (seen on slow machines): so it must have been quiet for a while too.
  // It can even stay like that on a still map: drawn, but not found by any press until the data is given again. So what is on screen is looked for once after each drawing
  const drawing = () => on && !!map.getSource('real-here') && (!sure || !map.isSourceLoaded('real-here'));
  const LAYERS = ['line', 'station', 'plant', 'station-name', 'plant-name'].map(k => 'real-here-' + k);
  // the build asks the names too, and when that fails it gives up after 300 ms without asking us: seen here, so that the press is kept
  const failing = q => { if (!on || !map.getSource('real-here')) return false; try { map.queryRenderedFeatures([[q.x - 12, q.y - 12], [q.x + 12, q.y + 12]], { layers: LAYERS.filter(l => map.getLayer(l)) }); return false; } catch (e) { if (!swapping(e)) throw e; return true; } };
  function news() { sure = false; clearTimeout(timer); timer = setTimeout(check, 400); }
  function check() {
    if (!on || !map.getSource('real-here')) { sure = true; return; }
    if (!map.isSourceLoaded('real-here')) { timer = setTimeout(check, 400); return; }
    if (found()) { sure = true; tries = 0; } else if (tries < 3) { tries++; news(); draw(); } else sure = true;      // given up until the next drawing
  }
  function found() {      // everything on screen, a little inside its edges; of the lines those with two corners there, not so close that nothing is drawn
    if (!view || !sim.on()) return true;
    const c = map.getCanvas(), w = c.clientWidth, h = c.clientHeight, at = p => { const q = map.project(p); return q.x > 20 && q.y > 20 && q.x < w - 20 && q.y < h - 20 ? q : null; };
    const crosses = path => { let a = null; return path.some(p => { const q = at(p); if (q && !a) a = q; return !!q && Math.hypot(q.x - a.x, q.y - a.y) > 6; }); };
    try { const ids = new Set(map.queryRenderedFeatures({ layers: LAYERS.filter(l => map.getLayer(l)) }).map(f => f.properties.id)); return [...view.station, ...view.plant].every(t => ids.has(t.id) || !at([t.lon, t.lat])) && view.line.every(t => ids.has(t.id) || !crosses(t.path)); }
    catch (e) { if (!swapping(e)) throw e; return false; }
  }
  const swapping = e => /feature index out of bounds/.test(e && e.message);
  // for a press while connecting: one of our substations stands here, but no press finds it until the drawing is done. Elsewhere an empty place is empty at once
  const due = q => !!view && sim.on() && drawing() && view.station.some(s => { const p = map.project([s.lon, s.lat]); return Math.abs(p.x - q.x) < 17 && Math.abs(p.y - q.y) < 17; });
  function hit(point) { lost = null; try { const t = under(point); if (!t && drawing()) lost = point; return t; } catch (e) { if (!swapping(e)) throw e; lost = point; return null; } }
  function press(e) {      // the build's own answer to the press comes first: it may be placing or connecting something
    const mine = ++pressed, start = performance.now(), early = lost === e.point, unasked = !early && failing(e.point), again = () => {
      if (mine !== pressed || !on || !sim.on() || !document.querySelector('#wmPlace').hidden) return;
      const ms = performance.now() - start; if (unasked && (ms < 320 || !document.querySelector('#wmInfo').hidden)) { if (ms < PATIENCE) requestAnimationFrame(again); return; }      // the build's answer first; if it opened something, that is the answer
      const more = drawing(); let t = null, failed = false; try { t = under(map.project(e.lngLat)); } catch (x) { if (!swapping(x)) throw x; failed = true; }      // the place that was pressed, also when the map has moved by itself since
      if (!t && (more ? ms < PATIENCE : failed && ms < 300)) requestAnimationFrame(again);
      if (t) { if (window.NordlWhere) NordlWhere.forget(); card(t); }
    };
    requestAnimationFrame(() => { if (early || unasked || lost === e.point) again(); });
  }
  function under(point) {
    if (!on || !view) return null;
    for (const [layers, d] of [[['real-here-plant', 'real-here-station'], 9], [['real-here-line'], 7]]) {
      const f = map.queryRenderedFeatures([[point.x - d, point.y - d], [point.x + d, point.y + d]], { layers: layers.filter(l => map.getLayer(l)) })[0]; if (f) return get(f.properties.id);
    }
    return null;
  }
  const refresh = () => { tries = 0; look(); draw(); panel(); sim.note(); };
  // the lands in view, the one in the middle first; far out by their outer limits, close by at 25 points of the view
  function seen() {
    const c = map.getCenter(), b = map.getBounds(), out = new Set([where(c.lng, c.lat)]);
    if (map.getZoom() < 6) { for (const l of index || []) if (l.box[0] < b.getEast() && l.box[2] > b.getWest() && l.box[1] < b.getNorth() && l.box[3] > b.getSouth()) out.add(l.land); }
    else for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) out.add(where(b.getWest() + (b.getEast() - b.getWest()) * (i + .5) / 5, b.getSouth() + (b.getNorth() - b.getSouth()) * (j + .5) / 5));
    out.delete(null); return [...out];
  }
  const middle = () => { const c = map.getCenter(); return where(c.lng, c.lat); };
  async function show(to) {
    on = to; failed = false; missed = ''; if (!to) { if (shown) api.closeInfo(); refresh(); return; }
    unhint(); busy = true; panel(); await list(api.get); const c = map.getCenter(), near = seen(), land = middle() !== null ? middle() : near.includes('') || F.possible(c.lng, c.lat) ? '' : near.length ? near[0] : null;      // with the whole world in view: the Nordic countries first
    if (land) { coming = land; panel(); } const ok = land === null ? !!index : await load(api.get, [land]).catch(() => false); busy = false; coming = ''; if (!ok) { on = false; failed = true; missed = land ? nameOf(land) : ''; }
    if (on && sim.on() && document.body.classList.contains('wm-open')) { document.body.classList.remove('wm-open'); api.panelState(); }      // on a phone the panel covers the map
    refresh();
  }
  // the message that names the button goes away once the button has been pressed, unless another message has taken its place
  let hint = ''; const unhint = () => { const s = document.querySelector('#wmStatus'); if (hint && s && s.textContent === hint) api.status(''); hint = ''; };
  // one more country, on its own button
  async function more(land) { if (busy) return; unhint(); busy = true; missed = ''; coming = land; panel(); const ok = await load(api.get, [land]); busy = false; coming = ''; if (!ok) missed = nameOf(land); refresh(); }
  const outside = () => middle() === null, and = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0], works = () => and(index ? index.map(c => c.name) : ['Norway', 'Sweden', 'Finland', 'Denmark']);
  const weight = land => { const c = (index || []).find(x => x.land === land); return land && c && c.kb ? ` (${c.kb < 100 ? c.kb + ' kB' : (c.kb / 1000).toFixed(1) + ' MB'})` : ''; };
  const newer = new WeakMap(), circuitWord = n => `${n} circuit${n === 1 ? '' : 's'}`; let noted = '';      // newer: the memory of a copy -> the row with the corrected number, for the copy's card
  function takeOver(list) {
    NordlSim.read(JSON.stringify(correct({ schemaVersion: 2, items: NordlSim.items, links: NordlSim.links }, list))); sim.see(list[0].t); api.status('The corrected number is in your plan. Undo brings the old one back.');
    const b = document.querySelector('[data-correct]') || document.querySelector('[data-real="show"]'); if (b) b.focus({ preventScroll: true });
  }
  function panel() {
    const box = document.querySelector('[data-here]'); if (!box) return;
    const unsure = busy || !absent.size ? [] : [...absent].filter(l => !sets.has(l) && [...NordlSim.items, ...NordlSim.links].some(x => x.real && (x.real.land || '') === l));
    // a fold somebody opened stays open, and one they closed stays closed, when the panel is drawn again: every move and zoom of the map does that
    const foldOf = d => d.dataset.realOf || 'left', folds = () => [...box.querySelectorAll('[data-real-of], [data-real-left]')], keep = d => { d.open ? opened.add(foldOf(d)) : opened.delete(foldOf(d)); };
    folds().forEach(keep); const heading = folds().find(d => d.querySelector('summary') === document.activeElement);
    const wrong = corrections(sim.added()); wrong.forEach(({ t, x }) => newer.set(x.real.was, t));
    const key = wrong.map(({ x }) => x.id).join(); if (key && key !== noted) queueMicrotask(() => api.status(`The map has a corrected number for ${wrong.length === 1 ? 'a line' : wrong.length + ' lines'} in your plan. See Build.`)); noted = key;      // after the plan is open: opening it clears the message
    const e = api.esc, held = box.contains(document.activeElement) ? document.activeElement.dataset : null, c = map.getCenter(), away = t => t.of === 'line' ? F.off(t.path, c.lng, c.lat) : F.km([c.lng, c.lat], [t.lon, t.lat]), count = view ? view.plant.length + view.station.length + view.line.length : 0;
    const lands = on && !busy ? seen() : [], rest = lands.filter(l => !sets.has(l)), here = lands.filter(l => l && sets.has(l)).map(l => (index || []).find(c => c.land === l)).filter(c => c && c.share), waits = on && !busy && rest.includes(middle()), nordic = sets.has('');
    const sub = t => t.of === 'plant' ? (t.mw === null ? 'size not known' : `${api.fmt(t.mw, Number.isInteger(t.mw) ? 0 : 1)} MW`) + (t.rough ? ' · place not exact' : '') : t.of === 'station' ? `${t.kvs.join('/')} kV` : `${t.km < 10 ? t.km.toFixed(1) : Math.round(t.km)} km`;
    box.innerHTML = `<button type="button" class="wm-btn wm-herebtn${on ? ' on' : ''}" data-real="show" aria-pressed="${on}" aria-busy="${busy}">${busy ? 'Loading…' : on ? 'Hide what’s here' : 'Show what’s here'}</button>
      ${wrong.map(({ t, x }) => `<div class="wm-note" data-corrected="${x.id}"><b>${e(title(t))}</b>, in your plan: the map has a corrected number for this line, ${t.circuits} instead of ${x.real.was.circuits}. The other circuits on the same masts run at ${t.shared.kvs.join(' and ')} kV.<div class="wm-acts"><button type="button" class="wm-btn" data-correct="${x.id}">Use ${circuitWord(t.circuits)}</button></div></div>`).join('')}${wrong.length > 1 ? `<button type="button" class="wm-btn" data-correct="all">Use the corrected number for all ${wrong.length}</button>` : ''}
      <p class="wm-note" role="status">${failed ? `${missed ? `The real data for ${e(missed)}` : 'The real data'} could not load. Press the button to try again.` : coming ? `Loading ${e(nameOf(coming))}${weight(coming)}. On a slow line this can take a while. You can go on using the map.` : !on || busy ? 'See the real plants, substations and lines, and add them to your plan.' : waits ? `What is in ${nameOf(middle())} is not loaded yet.` : count ? 'Press a real thing on the map, or pick one from a list below.' : outside() ? `We have no data here yet. This works in ${works()} so far. Move the map there.` : 'Nothing in our data in this view. That does not mean nothing is there.'}</p>
      ${unsure.map(l => `<div class="wm-note" role="status" data-real-absent="${l}">The real data for ${e(nameOf(l))} did not load, so we could not check the real things from there in your plan.<div class="wm-acts"><button type="button" class="wm-btn" data-real-more="${l}">Try again</button></div></div>`).join('')}${rest.filter(l => !unsure.includes(l)).map(l => `<button type="button" class="wm-btn wm-herebtn" data-real-more="${l}">Show ${e(nameOf(l))} too${weight(l)}</button>`).join('')}${missed && !failed && !unsure.some(l => nameOf(l) === missed) ? `<p class="wm-note" role="status">${e(missed[0].toUpperCase() + missed.slice(1))} did not load. Press the button to try again.</p>` : ''}
      ${here.filter(about).map(c => `<p class="wm-note" data-real-share="${c.code}">${e(about(c))} <em class="wm-kind-calculated">Calculated</em></p>`).join('')}
      ${on && view && count ? Object.entries(OF).map(([of, name]) => { const l = view[of]; if (!l.length) return ''; const top = opened.has(of) ? l.map(t => [away(t), t]).sort((p, q) => p[0] - q[0]).slice(0, LIST).map(x => x[1]) : [];
        return `<details data-real-of="${of}"${opened.has(of) ? ' open' : ''}><summary>${name}<span class="wm-n">${api.fmt(l.length)}</span></summary>${top.map(t => `<button type="button" class="wm-item" data-real="${t.id}"><span>${e(title(t))}<small>Real · ${e(sub(t))}</small></span></button>`).join('')}${l.length > LIST ? `<p class="wm-src">The ${LIST} nearest to the middle of the map. Zoom in or move the map for others.</p>` : ''}</details>`; }).join('') : ''}
      ${on && view ? `<details class="wm-src" data-real-left${opened.has('left') ? ' open' : ''}><summary>What is left out</summary><p>${view.min ? `Lines and substations under ${view.min} kV: zoom in to see them. ${nordic && small ? 'Zoom in for Norway’s hydro plants under 20 MW too. ' : ''}` : ''}${!nordic ? 'Power plants under 20 MW' : small ? `In Norway, ${small.leftOut.tooSmall} hydro units under 0.1 MW, and ${small.leftOut.maybeCounted.length} small ones that a large plant nearby may already include. In the other countries and for other kinds, plants under 20 MW` : '<b>Norway’s hydro plants under 20 MW did not load. Hide and show again to retry.</b> Other plants under 20 MW'}, lines and substations under 45 kV, HVDC links, railway power and wiring shorter than 300 m are not shown.${here.length ? ' The shares of installed power are without pumped storage.' : ''}</p>${nordic && not.length ? `<p>In Norway a wind farm is only shown when NVE, the energy directorate, lists it as running, or when its owner shows that it runs. ${not.length} in our other source ${not.length > 1 ? 'are' : 'is'} left out for that reason:</p><ul data-real-not>${not.map(x => `<li>${e(x[0])}, ${api.fmt(x[1])} MW. ${e(x[2])}</li>`).join('')}</ul>` : ''}${here.map(c => `<p>${e(c.name)}: we show about ${c.share.missing.map(m => `${m[1]}% of the ${WHAT[m[0]]}${/power$/.test(WHAT[m[0]]) ? '' : ' power'}`).concat(`${c.share.all}% of all installed power`).join(', ')}. We worked this out from Ember’s figures for ${c.share.year} (CC BY 4.0).</p>`).join('')}<p>${[...new Set([...sets.values()].flatMap(s => Object.values(s.from).map(f => f.source)))].map(e).join('; ')}.</p></details>` : ''}`;
    box.querySelector('[data-real="show"]').onclick = () => { if (!busy) show(!on); };
    box.querySelectorAll('[data-real-more]').forEach(b => { b.onclick = () => more(b.dataset.realMore); });
    box.querySelectorAll('[data-correct]').forEach(b => { b.onclick = () => takeOver(b.dataset.correct === 'all' ? wrong : wrong.filter(({ x }) => String(x.id) === b.dataset.correct)); });
    folds().forEach(d => { d.ontoggle = () => { if (!d.isConnected || d.open === opened.has(foldOf(d))) return; keep(d); if (d.dataset.realOf) panel(); }; });      // a list is filled when it is opened
    box.querySelectorAll('button[data-real]:not([data-real="show"])').forEach(b => { b.onclick = () => { const t = get(b.dataset.real); sim.see(t); card(t); }; });
    if (held) { const b = held.real ? box.querySelector(`[data-real="${held.real}"]`) : null, d = heading && folds().find(x => foldOf(x) === foldOf(heading)); if (b) b.focus({ preventScroll: true }); else if (d) d.querySelector('summary').focus({ preventScroll: true }); else if (held.real || 'realMore' in held) box.querySelector('[data-real="show"]').focus({ preventScroll: true }); }
  }
  // each value with how sure it is: From source (read there), Estimated (ours, or a rule of thumb), Not known
  const SURE = { source: 'From source', estimated: 'Estimated', unknown: 'Not known', yours: 'Yours' };
  const facts = (rows, e) => `<dl class="wm-facts">${rows.map(([n, v, k]) => `<dt>${e(n)}</dt><dd>${v ? e(v) + ' ' : ''}<em class="wm-kind-${k}">${SURE[k]}</em></dd>`).join('')}</dl>`;
  const mwText = v => api.fmt(v, Number.isInteger(+v.toFixed(1)) ? 0 : 1) + ' MW', circuitsText = n => n === 1 ? ['1, or the map does not say', 'estimated'] : [String(n), 'source'];
  // the original values of a thing, from a row of ours or from the copy's memory
  function original(of, w, kinds) {
    return of === 'plant' ? [['Kind', kinds(w.kind), 'source'], ['Size', w.mw === null ? '' : mwText(w.mw), w.mw === null ? 'unknown' : 'source'], ...('gwh' in w ? [['Makes in a normal year', w.gwh === null ? '' : `${api.fmt(w.gwh, w.gwh < 100 ? 1 : 0)} GWh, average of 1991–2020`, w.gwh === null ? 'unknown' : 'source']] : []), ...(w.rough ? [['Place', 'About right, not exact. Distances from it are not exact either', 'source']] : [])]
      : of === 'station' ? [['Voltage', w.kvs.length ? w.kvs.join('/') + ' kV' : '', w.kvs.length ? 'source' : 'unknown'], ['Size', '', 'unknown'], ...(w.operator ? [['Operator', w.operator.split(';').join(', '), 'source']] : [])]
        : [['Voltage', w.kv + ' kV', 'source'], ...(newer.has(w) ? [['Corrected on the map', `${circuitWord(newer.get(w).circuits)} at ${w.kv} kV instead of ${w.circuits}. You can take it over under Build`, 'source']] : []), ['Circuits', ...(!w.shared ? circuitsText(w.circuits) : w.shared.known ? [`${w.circuits} at ${w.kv} kV`, 'source'] : [`At least ${w.circuits} at ${w.kv} kV. The map does not say how many`, 'estimated'])], ...(w.shared ? [['On the same masts', `${w.shared.kvs.join(' and ')} kV${w.shared.km < w.km * .95 ? `, for ${w.shared.km < 10 ? w.shared.km.toFixed(1) : Math.round(w.shared.km)} km of the way` : ''}`, 'source']] : []), ['Length', `${w.km < 10 ? w.km.toFixed(1) : Math.round(w.km)} km`, 'source'], ['Load today', '', 'unknown']];
  }
  const pieced = n => n > 1 ? `Pieced together from ${n} pieces of map data. The real line may start or end elsewhere.` : 'One piece of map data. The real line may go on beyond it.';
  function card(t) {
    const box = document.querySelector('#wmInfo'), e = api.esc, c = copy(t), src = c.real; sim.clear(); shown = t;
    const what = t.of === 'plant' ? sim.kind(c.kind) : t.of === 'station' ? 'Substation' : t.type === 'cable' ? 'Power cable' : 'Power line';
    box.hidden = false; document.body.classList.add('wm-detail'); document.body.classList.remove('wm-open'); api.panelState();
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker wm-isreal">Real · ${e(what)}</p><h2 tabindex="-1">${e(title(t))}</h2>
      <button type="button" class="wm-btn wm-build" data-add>Add to my plan</button><p class="wm-src">You get a copy to change and build on. The real map stays as it is.</p>
      ${facts(original(t.of, src.was, sim.kind), e)}${t.said ? `<p class="wm-note" data-said>${e(t.said.text)}${!t.said.source || t.said.size && !/ https:/.test(t.said.source) ? '' : ` <span class="wm-src">Source: ${/ https:/.test(t.said.source) ? `<a href="${e(t.said.source.split(' ').pop())}" target="_blank" rel="noopener">${e(t.said.source.split(': http')[0])}</a>` : e(t.said.source)}</span>`}</p>` : ''}${t.of === 'line' ? `<p class="wm-src">${pieced(t.pieces)}</p>` : ''}${t.of === 'line' && !(t.ends[0] && t.ends[1]) ? '<p class="wm-src">It ends at a branch or where the mapping stops, not at a substation we hold.</p>' : ''}
      <p class="wm-src">Source: ${e(src.source)}${src.date ? `, data of ${e(src.date)}` : ''}. “From source” means we read it there. We did not measure it ourselves.</p>`;
    box.parentElement.scrollTop = 0; box.querySelector('h2').focus({ preventScroll: true });
    box.querySelector('.wm-x').onclick = () => api.closeInfo(); box.querySelector('[data-add]').onclick = () => sim.add(t);
  }
  function attach(m, o, s) { map = m; api = o; sim = s; map.on('moveend', () => {
    if (!on || !sim.on()) return; refresh(); const l = middle();      // over a country that is not loaded: said once, since the panel may be closed
    if (l !== null && !busy && !sets.has(l) && !told.has(l)) { told.add(l); hint = `To see what is in ${nameOf(l)}, press “Show ${nameOf(l)} too” under Build.`; api.status(hint); }
  }); map.on('click', press); for (const k of ['sourcedata', 'sourcedataloading']) map.on(k, e => { if (e.sourceId === 'real-here') news(); }); if (root.addEventListener) for (const k of ['pointerdown', 'wheel', 'keydown']) root.addEventListener(k, () => { pressed++; }, { capture: true, passive: true }); }

  root.NordlReal = { read, load, list, where, share, get, title, copy, clean, state, words, fits, taken, corrections, correct, gone, entry, within, thin, attach, add, hit, due, PATIENCE, card, panel, refresh, facts, original, pieced,
    off() { on = false; shown = null; failed = false; view = null; draw(); }, forget() { shown = null; }, get on() { return on; }, get all() { return all; }, get lands() { return [...sets.keys()]; }, get view() { return view; } };
})(typeof window === 'undefined' ? globalThis : window);
