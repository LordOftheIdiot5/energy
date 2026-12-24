/* What happens when something is built on the Simulated map: line types and transformers, the power that runs in each line,
   and the effect on cost, climate, nature, land and water. No drawing here, so it can be tested on its own.
   Every figure says what it is: from a source (read there), calculated (from sources, by the method given) or estimated (a rule of thumb).
   What we do not know is said as unknown, never as good. */
(function (root) {
  'use strict';
  const S3 = Math.sqrt(3), ROOM = .85;      // plan for 85% of what the wires can take
  /* Wires, per circuit: resistance and reactance in ohm per km, current in kA.
     Up to 150 kV from pandapower's standard types (University of Kassel and Fraunhofer IEE): 184-AL1/30, 490-AL1/64, NA2XS2Y 1x240, N2XS(FL)2Y 1x300.
     Overhead from 200 kV: the same 490-AL1/64, two wires per phase. Cables from 200 kV: our estimate. */
  const WIRES = {
    line: [[200, { r: .0295, x: .253, ka: 1.92 }], [45, { r: .059, x: .38, ka: .96 }], [1, { r: .1571, x: .33, ka: .535 }]],
    cable: [[200, { r: .02, x: .12, ka: 1, guess: true }], [45, { r: .06, x: .144, ka: .588 }], [1, { r: .122, x: .112, ka: .421 }]],
  };
  WIRES.sea = WIRES.cable;
  const DC = [[500, { mw: 1400, like: 'NordLink' }], [300, { mw: 700, like: 'COBRAcable' }], [1, { mw: 300, like: null }]], DC_R = .0073, CONVERTER = .01;
  const VOLTS = { line: [22, 33, 66, 110, 132, 220, 300, 420], cable: [22, 33, 66, 110, 132, 220, 300, 420], sea: [33, 66, 132, 220, 300, 420], dc: [320, 525] };
  const STRIP = [[200, 40], [100, 30], [45, 20], [1, 15]];      // width kept clear of trees under an overhead line, m: our estimate
  const pick = (t, kv) => (t.find(x => kv >= x[0]) || t[t.length - 1])[1];
  const isPower = t => t === 'line' || t === 'cable' || t === 'sea' || t === 'dc';
  const wire = (type, kv) => type === 'dc' ? pick(DC, kv) : pick(WIRES[type], kv);
  const cap = (type, kv) => type === 'dc' ? wire(type, kv).mw : ROOM * S3 * kv * wire(type, kv).ka;      // MW, one circuit
  // MW lost in a connection that carries mw
  function lost(type, kv, circuits, km, mw) {
    if (type === 'dc') { const one = mw / circuits; return circuits * one * one * DC_R * km / (2 * kv * kv) + 2 * CONVERTER * mw; }
    return mw * mw / (kv * kv) * wire(type, kv).r * km / circuits;
  }
  const strip = (type, kv) => type === 'line' ? pick(STRIP, kv) : 0;
  const same = (a, b) => Math.abs(a - b) <= .03 * Math.max(a, b);

  // ------------------------------------------------------------------ how the power divides itself between the lines
  const SITE = new Set(['make', 'use', 'store']), YARD = new Set(['substation', 'platform']);
  const key = e => e.at ? 'r' + e.at.join() : e.item;
  /* A direct-current load flow, the usual first check in grid planning: power divides by the reactance of the lines.
     Two hard hours: everything that uses power at full while nothing here makes any, and the other way round. A line must manage the worse one.
     b: { items, links, role(kind), length(link) } */
  function flows(b) {
    const power = b.links.filter(l => isPower(l.type)), near = new Map(), out = { link: new Map(), yard: new Map(), groups: [] };
    for (const l of power) for (const [a, c] of [[key(l.a), key(l.b)], [key(l.b), key(l.a)]]) { if (!near.has(a)) near.set(a, []); near.get(a).push([c, l]); }
    const seen = new Set(), byId = new Map(b.items.map(i => [i.id, i]));
    for (const start of near.keys()) {
      if (seen.has(start)) continue;
      const nodes = [], queue = [start]; seen.add(start);
      while (queue.length) { const n = queue.pop(); nodes.push(n); for (const [m] of near.get(n)) if (!seen.has(m)) { seen.add(m); queue.push(m); } }
      const mine = power.filter(l => nodes.includes(key(l.a))), items = nodes.map(n => byId.get(n)).filter(Boolean), real = nodes.filter(n => typeof n === 'string');
      const size = r => items.filter(i => b.role(i.kind) === r).reduce((t, i) => t + i.size, 0), makes = size('make'), uses = size('use'), stores = size('store');
      const group = { nodes, links: mine, items, real, makes, uses, stores }; out.groups.push(group);
      // on its own, without the real grid, the largest maker keeps the balance
      const fixed = real.length ? new Set(real) : new Set(items.filter(i => b.role(i.kind) !== 'use' && SITE.has(b.role(i.kind))).sort((p, q) => q.size - p.size).slice(0, 1).map(i => i.id));
      const free = nodes.filter(n => !fixed.has(n)), at = new Map(free.map((n, i) => [n, i]));
      for (const l of mine) out.link.set(l.id, 0);
      if (!fixed.size) continue;
      const give = l => { if (l.type === 'dc') return 1e4 * l.circuits; return l.kv * l.kv * l.circuits / (wire(l.type, l.kv).x * Math.max(.05, b.length(l))); };
      for (const draw of [true, false]) {
        const m = free.map(() => new Float64Array(free.length + 1));
        for (const l of mine) { const g = give(l), p = at.get(key(l.a)), q = at.get(key(l.b)); if (p !== undefined) m[p][p] += g; if (q !== undefined) m[q][q] += g; if (p !== undefined && q !== undefined) { m[p][q] -= g; m[q][p] -= g; } }
        free.forEach((n, i) => { const it = byId.get(n), r = it && b.role(it.kind); m[i][free.length] = !r ? 0 : r === 'store' ? (draw ? -it.size : it.size) : draw ? (r === 'use' ? -it.size : 0) : (r === 'make' ? it.size : 0); });
        const angle = solve(m), a = n => at.has(n) ? angle[at.get(n)] : 0;
        const run = new Map(mine.map(l => [l.id, give(l) * (a(key(l.a)) - a(key(l.b)))]));
        for (const l of mine) out.link.set(l.id, Math.max(out.link.get(l.id), Math.abs(run.get(l.id))));
        // through a yard: what comes in at one voltage and leaves at another
        for (const i of items) if (YARD.has(i.kind)) {
          const by = new Map(); for (const [, l] of near.get(i.id)) { const v = [...by.keys()].find(k => same(k, l.kv)) ?? l.kv; by.set(v, (by.get(v) || 0) + (key(l.a) === i.id ? 1 : -1) * run.get(l.id)); }
          const t = by.size > 1 ? [...by.values()].reduce((s, v) => s + Math.abs(v), 0) / 2 : 0; out.yard.set(i.id, Math.max(out.yard.get(i.id) || 0, t));
        }
      }
    }
    return out;
  }
  function solve(m) {      // Gauss with row swaps; m is the matrix with the right-hand side in its last column
    const n = m.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(m[k][i]) > Math.abs(m[p][i])) p = k;
      if (Math.abs(m[p][i]) < 1e-12) continue; [m[i], m[p]] = [m[p], m[i]];
      for (let k = i + 1; k < n; k++) { const f = m[k][i] / m[i][i]; if (f) for (let j = i; j <= n; j++) m[k][j] -= f * m[i][j]; }
    }
    const x = new Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = m[i][n]; for (let j = i + 1; j < n; j++) s -= m[i][j] * x[j]; x[i] = Math.abs(m[i][i]) < 1e-12 ? 0 : s / m[i][i]; }
    return x;
  }

  /* What is wrong with a build's grid: [{ link | item, bad, text }]. bad: it cannot work; otherwise something to look at. */
  function faults(b, f = flows(b)) {
    const out = [], n1 = v => v < 10 ? String(Math.round(v * 10) / 10) : String(Math.round(v)), byId = new Map(b.items.map(i => [i.id, i])), at = new Map();
    for (const l of b.links) {
      if (!isPower(l.type)) continue;
      const mw = f.link.get(l.id) || 0, can = cap(l.type, l.kv) * l.circuits, km = b.length(l);
      if (mw > can * 1.001) out.push({ link: l.id, bad: true, fix: 'more', mw, text: `${b.name(l)} is too small: ${n1(mw)} MW through a connection for about ${n1(can)} MW` });
      if (l.type === 'sea' && km > 100) out.push({ link: l.id, bad: false, text: `${b.name(l)} is ${n1(km)} km. Alternating current rarely goes that far under the sea; an HVDC cable does` });
      for (const e of [l.a, l.b]) {
        if (e.at) {
          if (l.type === 'dc') out.push({ link: l.id, bad: true, text: `${b.name(l)} ends straight in ${e.name}. An HVDC cable needs a converter there` });
          else if (e.kvs && e.kvs.length && !e.kvs.some(v => same(v, l.kv))) out.push({ link: l.id, bad: true, fix: 'kv', mw, to: [...e.kvs].sort((p, q) => p - q).find(v => cap(l.type, v) * l.circuits >= mw) || Math.max(...e.kvs), text: `${b.name(l)} is ${l.kv} kV, but ${e.name} has ${e.kvs.join(' and ')} kV. Change the voltage, or put a substation in between` });
        } else { if (!at.has(e.item)) at.set(e.item, []); at.get(e.item).push(l); }
      }
    }
    for (const [id, ls] of at) {
      const i = byId.get(id); if (!i) continue;
      const kvs = []; for (const l of ls) if (l.type !== 'dc' && !kvs.some(v => same(v, l.kv))) kvs.push(l.kv);
      const role = b.role(i.kind), dc = ls.some(l => l.type === 'dc');
      if (dc && i.kind !== 'converter') out.push({ item: id, bad: true, text: `${i.name} has an HVDC cable straight into it. It needs a converter there` });
      if (i.real) continue;      // a real plant has transformers of its own, which we do not know
      if (SITE.has(role) && kvs.some(v => v > 36)) out.push({ item: id, bad: true, fix: 'yard', text: `${Math.max(...kvs)} kV goes straight into ${i.name}. It needs a substation in between, to bring the voltage down` });
      if (YARD.has(i.kind)) {
        const set = [i.hi, i.lo].filter(Boolean), odd = set.length === 2 ? kvs.filter(v => !set.some(s => same(s, v))) : [];
        if (odd.length) out.push({ item: id, bad: true, fix: 'free', text: `${i.name} changes ${i.hi} kV to ${i.lo} kV, but a ${odd[0]} kV connection reaches it` });
        const mw = f.yard.get(id) || 0, can = i.kind === 'platform' ? i.size : i.size * .9, units = i.units || 1;
        if (mw > can * 1.001) out.push({ item: id, bad: true, fix: 'spare', mw, text: `${i.name} is too small: ${n1(mw)} MW through transformers for about ${n1(can)} MW` });
        else if (mw > 0 && mw > can * (units - 1) / units * 1.001) out.push({ item: id, bad: false, fix: 'spare', mw, text: units === 1 ? `${i.name} has one transformer. If it fails, everything behind it is dark` : `If one of the ${units} transformers in ${i.name} fails, the rest cannot carry ${n1(mw)} MW` });
      } else if (i.kind !== 'converter' && kvs.length > 1) out.push({ item: id, bad: true, text: `Connections of ${kvs.join(' and ')} kV meet in ${i.name}. Different voltages need a substation` });
      else if (i.kind === 'converter') { const mw = Math.max(0, ...ls.map(l => f.link.get(l.id) || 0)); if (mw > i.size * 1.001) out.push({ item: id, bad: true, text: `${i.name} is too small: ${n1(mw)} MW through a converter for ${n1(i.size)} MW` }); }
    }
    return out;
  }

  // ------------------------------------------------------------------ nature and land, asked at the European Environment Agency
  const EEA = 'https://bio.discomap.eea.europa.eu/arcgis/rest/services/ProtectedSites/', NATIONAL = EEA + 'CDDA_Dyna_WM/MapServer/4/query', NATURA = EEA + 'Natura2000Sites/MapServer/2/query',
    COVER = 'https://image.discomap.eea.europa.eu/arcgis/rest/services/Corine/CLC2018_WM/MapServer/0/query', NEAR = 1000, FAR = 150;
  const LAND = [['11', 'homes and town', 'town'], ['12', 'industry, roads or harbour', 'built'], ['13', 'quarry, dump or building site', 'built'], ['14', 'park or sports ground', 'town'], ['2', 'farmland', 'farm'], ['31', 'forest', 'forest'],
    ['32', 'heath, grass or bush', 'open'], ['33', 'bare rock, sand or snow', 'open'], ['4', 'bog or marsh', 'wet'], ['5', 'water', 'water']];
  const land = code => LAND.find(l => String(code).startsWith(l[0])) || null;
  const asked = new Map();
  function ask(url, body) {      // the same question is asked once; a failed one may be asked again
    const text = new URLSearchParams({ f: 'json', inSR: 4326, outSR: 4326, spatialRel: 'esriSpatialRelIntersects', geometryPrecision: 5, maxAllowableOffset: .0003, returnGeometry: true, ...body }).toString(), id = url + text;
    if (!asked.has(id)) asked.set(id, (async () => {
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
      try { const r = await fetch(url, { method: 'POST', body: new URLSearchParams(text), signal: stop.signal }), d = r.ok ? await r.json() : null; if (!d || !Array.isArray(d.features) || d.exceededTransferLimit) throw new Error('no answer'); return d.features; }
      catch { asked.delete(id); return null; } finally { clearTimeout(t); }
    })());
    if (asked.size > 200) asked.delete(asked.keys().next().value);
    return asked.get(id);
  }
  const cross = (rings, x, y) => { let on = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) on = !on; return on; };
  // km of a path inside an area, measured in steps of 25 m or, on long ones, a thousandth of the path
  function kmInside(path, rings, km) {
    let sum = 0; const total = path.slice(1).reduce((t, q, i) => t + km(path[i], q), 0), step = Math.max(.025, total / 1000);
    for (let i = 1; i < path.length; i++) { const d = km(path[i - 1], path[i]), n = Math.max(1, Math.ceil(d / step)); for (let k = 0; k < n; k++) { const t = (k + .5) / n; if (cross(rings, path[i - 1][0] + t * (path[i][0] - path[i - 1][0]), path[i - 1][1] + t * (path[i][1] - path[i - 1][1]))) sum += d / n; } }
    return sum;
  }
  // how far a place inside an area is from its edge, and which way: [km, words]
  function edge(rings, site) {
    const kx = 111.32 * Math.cos(site[1] * Math.PI / 180), ky = 110.57; let best = [Infinity, 0, 0];
    for (const r of rings) for (let i = 1; i < r.length; i++) {
      const ax = (r[i - 1][0] - site[0]) * kx, ay = (r[i - 1][1] - site[1]) * ky, dx = (r[i][0] - r[i - 1][0]) * kx, dy = (r[i][1] - r[i - 1][1]) * ky, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0, x = ax + t * dx, y = ay + t * dy, d = Math.hypot(x, y);
      if (d < best[0]) best = [d, x, y];
    }
    return [best[0], ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(Math.atan2(best[1], best[2]) / (Math.PI / 4) + 8) % 8]];
  }
  /* site [lon, lat]; lines [{ id, type, kv, path }] -> { areas: [{ name, kind, km, inside, lines, rings }], land, cover: [[words, group, km, clearedHa]], long } or null when a source did not answer */
  async function nature(site, lines, km) {
    const total = lines.reduce((t, l) => t + l.path.slice(1).reduce((s, q, i) => s + km(l.path[i], q), 0), 0), long = total > FAR, use = long ? [] : lines;
    const point = { geometry: site.join(), geometryType: 'esriGeometryPoint' }, way = use.length ? { geometry: JSON.stringify({ paths: use.map(l => l.path), spatialReference: { wkid: 4326 } }), geometryType: 'esriGeometryPolyline' } : null;
    const round = { ...point, distance: NEAR, units: 'esriSRUnit_Meter' }, N = { outFields: 'siteName,iucnCategory,natDAId' }, U = { outFields: 'SITENAME,SITECODE' }, none = Promise.resolve([]);
    const [a, b, c, d, e, f] = await Promise.all([ask(NATIONAL, { ...round, ...N }), way ? ask(NATIONAL, { ...way, ...N }) : none, ask(NATURA, { ...round, ...U }), way ? ask(NATURA, { ...way, ...U }) : none,
      ask(COVER, { ...point, outFields: 'Code_18', returnGeometry: false }), way ? ask(COVER, { ...way, outFields: 'Code_18' }) : none]);
    const areas = new Map();
    for (const [list, natura] of [[a, 0], [b, 0], [c, 1], [d, 1]]) for (const x of list || []) {
      const p = x.attributes, id = natura ? 'E' + p.SITECODE : 'N' + p.natDAId, rings = (x.geometry && x.geometry.rings) || []; if (areas.has(id)) continue;
      const over = use.map(l => ({ id: l.id, type: l.type, km: kmInside(l.path, rings, km) })).filter(l => l.km > 0);
      areas.set(id, { name: String((natura ? p.SITENAME : p.siteName) || 'Protected area without a name').trim(), kind: natura ? 'Natura 2000' : 'National protection', iucn: natura ? '' : String(p.iucnCategory || ''), inside: cross(rings, site[0], site[1]), edge: edge(rings, site), lines: over, rings });
    }
    const cover = new Map(); for (const x of f || []) { const l = land(x.attributes.Code_18), rings = (x.geometry && x.geometry.rings) || []; if (l) for (const w of use) { const k = kmInside(w.path, rings, km); if (k) { const o = cover.get(l[1]) || [l[1], l[2], 0, 0]; o[2] += k; o[3] += k * strip(w.type, w.kv) / 10; cover.set(l[1], o); } } }
    const here = e && e[0] ? land(e[0].attributes.Code_18) : null;
    return { areas: a && b && c && d ? [...areas.values()] : null, land: here && { words: here[1], group: here[2] }, landKnown: !!e, cover: f ? [...cover.values()].sort((p, q) => q[2] - p[2]) : null, long };
  }

  // ------------------------------------------------------------------ room on the grid, as the grid companies publish it
  const WIND = new Set(['turbine', 'offshore']), MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const lowest = (a, b) => !a || !b ? a || b || null : [Math.min(a[0], b[0]), a[1] === null ? b[1] : b[1] === null ? a[1] : Math.min(a[1], b[1])];
  // the published span that fits the site, [at least, at most]; some sources split it by type of plant. Without that split the lowest is used
  function published(e, kind, role) {
    if (role === 'use') return e.use || null;
    const make = e.make || (WIND.has(kind) ? e.wind : kind === 'solar' ? e.solar : lowest(e.wind, e.solar)) || null;
    return role === 'make' ? make : e.store || (e.use && make ? lowest(e.use, make) : null);
  }
  /* The row: the substation the site is connected to, or the nearest strong enough one. Never green: a published figure is an estimate, and only the grid company
     can promise room. No figure is said as such. c.room: NordlFind.room, c.now: the time */
  function roomRow(c, g) {
    const { item: i, role, fmt, far } = c, strong = (c.found && c.found.strong) || [], ask = c.room || (() => null), num = v => fmt(v, v % 1 ? 1 : 0);
    const amount = s => s[1] === null ? `${num(s[0])} MW or more` : s[0] === s[1] ? `${num(s[0])} MW` : `${num(s[0])} to ${num(s[1])} MW`;
    const month = d => `${MONTH[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`, more = { use: 'more use', make: 'more production', store: 'a battery' }[role];
    const row = { id: 'room', title: 'Room on the grid', dot: 'unknown', more: [], facts: [], links: [] };
    const ends = new Map(); if (g) for (const l of g.links) for (const e of [l.a, l.b]) if (e.at) ends.set(e.at.join(), { lon: e.at[0], lat: e.at[1], name: e.name });
    const all = (ends.size ? [...ends.values()] : strong).map(s => { const near = strong.find(x => Math.abs(x.lon - s.lon) < 1e-4 && Math.abs(x.lat - s.lat) < 1e-4), r = ask(s.lon, s.lat), e = r && r.e, mw = e && published(e, i.kind, role);
      return { ...s, name: (s.name !== 'Real substation' && s.name) || (e && e.name) || 'the nearest substation', km: near && near.km, operator: ((near && near.operator) || '').split(';')[0], e: mw ? e : null, mw, county: r && r.county, sources: r && r.sources }; });
    // everything of the same sort on the same connection needs the room together
    const need = Math.max(i.size, ends.size ? { use: g.uses, make: g.makes, store: g.stores }[role] || 0 : 0), first = all[0], hit = (ends.size ? all.find(s => s.e) : first && first.e ? first : null);
    if (need > i.size) row.more.push(`Together with what else is on this connection, it needs ${num(need)} MW.`);
    const who = s => s.e.by === 'the local grid company' && s.operator && !/^energinet/i.test(s.operator) ? s.operator : s.e.by, src = s => s.sources[s.e.source];
    const from = s => `${src(s).name.startsWith(who(s)) ? '' : `${who(s)}, in `}${src(s).name}, figure from ${month(s.e.date)}. Licence: ${src(s).licence}`;
    const tell = s => { const w = from(s); row.facts.push([`Published for ${more} at ${s.name}`, `${amount(s.mw)}`, E, w]);
      for (const [k, t] of role === 'make' ? [['reservedMake', 'Already reserved for production'], ['askedMake', 'Asked for, not reserved']] : [['reservedUse', 'Already reserved for use'], ['askedUse', 'Asked for, not reserved']]) if (s.e[k]) row.facts.push([`${t} at ${s.name}`, `${num(s.e[k])} MW`, E, w]); };
    const area = s => { const k = s && s.county; if (!k) return null; const v = role === 'store' ? lowest(k.use, k.make) : k[role], w = `${s.sources[k.source].name}, figure from ${month(k.date)}. Licence: ${s.sources[k.source].licence}`;
      row.facts.push([`National grid, all of ${k.name}`, amount(v), E, w]); const a = role === 'make' ? k.askedMake : k.askedUse; if (a) row.facts.push([`Asked for there, not yet studied`, `${num(a)} MW`, E, w]); return { v, name: k.name, link: ['Map of the national grid', s.sources[k.source].url] }; };
    if (hit) {
      const { e, mw } = hit, s = src(hit), queue = role !== 'make' && e.queue && need >= e.queue, shut = s.above && (s.above.kinds || []).includes(i.kind), old = c.now && (c.now - Date.parse(e.date)) / 864e5 > 365, when = `(${month(e.date)})`, at = `at ${hit.name}`;
      const enough = need <= mw[0], none = mw[1] === 0, open = mw[1] === null;
      row.line = enough ? `Published as having room: ${amount(mw)} for ${more} ${at} ${when}. ${queue ? `But there is a queue in the national grid from ${num(e.queue)} MW` : shut ? 'But the national grid is closed to new ones for now' : `Only ${who(hit)} can promise it`}`
        : none ? `Published as full for ${more} ${at} ${when}` : open ? `Published as having ${amount(mw)} ${at} ${when}. The map stops there, and this needs ${num(need)} MW`
          : need <= mw[1] ? `May be too little: ${amount(mw)} published for ${more} ${at} ${when}, and this needs ${num(need)} MW` : `Too little published: ${amount(mw)} for ${more} ${at} ${when}, and this needs ${num(need)} MW`;
      row.dot = enough && !queue && !shut ? '' : 'look';
      tell(hit); row.more.push(`This is an estimate, not a promise. Only ${who(hit)} can say for sure, and the grid above may still be full.`, s.says);
      if (old) row.more.push(`The figure is from ${month(e.date)}. Much can have changed since.`);
      if (queue) row.more.push(`${who(hit)} writes that the national grid has known limits, with a queue for customers of ${num(e.queue)} MW or more.`);
      const wait = enough && e.years && (e.years[{ use: 'use', store: 'store' }[role] || (WIND.has(i.kind) ? 'wind' : i.kind === 'solar' ? 'solar' : '')] || []).find(y => y[1] >= need);
      if (wait) row.more.push(`${who(hit)} counts on ${wait[0].replace('-', ' to ')} years before a connection of that size is ready.`);
      if (e.part) row.more.push(`The figure is for ${who(hit)}’s part of the substation. ${e.part} runs the national grid there.`);
      if (!enough) row.more.push('More room can come with new lines or transformers. Ask what is planned.');
      const land = area(hit); if (land && land.v[1] !== null && need > land.v[1]) { row.dot = 'look'; row.more.push(`The national grid in ${land.name} is published with only ${amount(land.v)}.`); }
      if (s.above && role !== 'make') row.more.push(s.above.text);
      row.links.push([e.url === s.url ? 'Open the capacity map' : `Ask ${who(hit)}`, e.url]); if (e.url !== s.url) row.links.push(['Open the capacity map', s.url]); if (land) row.links.push(land.link); if (s.above && role !== 'make') row.links.push([s.above.name, s.above.url]);
    } else {
      const company = first && first.operator, land = area(first), short = land && land.v[1] !== null && need > land.v[1];
      row.line = land ? `Not known ${first.name === 'the nearest substation' ? 'for the nearest substation' : `for ${first.name}`}. The national grid in ${land.name} is published with ${amount(land.v)}` : `Not known. Only the grid company can say${company ? `: ask ${company}` : ''}`;
      if (short) row.dot = 'look';
      row.more.push(ask(0, 0) ? 'Many grid companies publish estimates, but we have none for this substation.' : 'The published figures are not loaded.');
      if (land) { row.more.push('One figure for a whole county says little about one place. Only the grid company can say.'); row.links.push(land.link); }
    }
    // the other strong substations near a site that is not connected yet
    if (!ends.size) for (const s of all.filter(s => s.e && s !== hit)) { tell(s); if (!hit) row.more.push(`${s.name}, ${far(s.km)} away, is published with ${amount(s.mw)} for ${more} (${month(s.e.date)}).`); }
    return row;
  }

  // ------------------------------------------------------------------ the answer for one site
  const RUN = { datacentre: 100, factory: 70, charging: 15, hydrogen: 60, turbine: 33, offshore: 45, solar: 11, hydro: 45, nuclear: 90, smr: 90, gas: 50, coal: 50, bio: 60, geothermal: 85, tidal: 30 };
  const FLEET = { turbine: 'wind', solar: 'solar', hydro: 'hydro' }, FUEL = { turbine: 'wind', offshore: 'wind', solar: 'solar', hydro: 'hydro', nuclear: 'nuclear', smr: 'nuclear', gas: 'gas', coal: 'coal', bio: 'bioenergy' };
  function running(i, climate, country) {      // share of the year at full power, %, and where the number comes from
    if (i.load) return { share: i.load, own: true };
    const c = climate && climate.countries[country], real = c && c.fullPowerShare[FLEET[i.kind]];
    return real ? { share: real, year: c.year } : RUN[i.kind] ? { share: RUN[i.kind], example: true } : null;
  }
  const M = 'source', C = 'calculated', E = 'estimated';
  /* c: { item, role, build, flows, faults, found (NordlFind.near), area, price, supply, climate, nature, room (NordlFind.room), now, fmt, far }
     -> { verdict, dot, rows: [{ id, title, dot, line, more: [..], facts: [[what, value, kind, from]], links: [[words, address]] }], open: [..] }
     dot: good, look, bad, unknown, or '' for a plain fact that is neither good nor bad */
  function answer(c) {
    const { item: i, role, area, climate, fmt, far } = c, n = (v, d) => fmt(v, d === undefined ? (v < 10 ? 1 : 0) : d), rows = [], three = v => +v.toPrecision(3), big = v => v >= 1e6 ? n(v / 1e6, 1) + ' million' : n(three(v), v < 10 ? 1 : 0), country = area && area.country;
    const g = c.flows.groups.find(x => x.nodes.includes(i.id)), linked = !!g, real = g ? g.real.length : 0, mine = g ? c.faults.filter(f => f.link ? g.links.some(l => l.id === f.link) : g.nodes.includes(f.item)) : [], bad = mine.filter(f => f.bad), look = mine.filter(f => !f.bad);
    const grid = { id: 'grid', title: 'Power line', facts: [], more: [] };
    if (!linked) Object.assign(grid, { dot: 'look', line: c.found && c.found.strong.length ? `Not connected yet. Strong enough grid ${far(c.found.strong[0].km)} away` : 'Not connected yet' });
    else if (!real && g.items.some(x => x.real)) {      // a real plant is on the real grid, but by which lines, and with what to spare, we do not know
      const plant = g.items.find(x => x.real); Object.assign(grid, { dot: bad.length ? 'bad' : 'look', line: bad.length ? bad[0].text : `Connected to ${plant.name}, a real plant. How much it can spare is not known` });
      grid.more.push('How that plant is connected to the grid today is not in our data either.');
    }
    else if (!real) Object.assign(grid, { dot: g.makes + g.stores >= g.uses && g.uses ? 'look' : 'bad', line: g.makes >= g.uses && g.uses ? 'Not on the real grid. It can only run while your own plants do' : 'Connected, but not to the real grid' });
    else {
      const ends = [...new Set(g.links.flatMap(l => [l.a, l.b]).filter(e => e.at).map(e => e.name))], wrong = bad.length;
      grid.fix = mine.find(f => f.fix && (!wrong || f.bad)) || null;
      Object.assign(grid, { dot: wrong ? 'bad' : look.length ? 'look' : 'good', line: wrong ? bad[0].text : look.length ? look[0].text : `Connected to ${ends.join(' and ')}, and everything on the way is big enough` });
      if (wrong || look.length) grid.more.push(...[...bad, ...look].slice(1).map(f => f.text));
    }
    if (linked) {
      const loss = g.links.reduce((t, l) => t + lost(l.type, l.kv, l.circuits, c.build.length(l), c.flows.link.get(l.id) || 0), 0), top = Math.max(g.uses, g.makes) + g.stores;
      for (const l of g.links) grid.facts.push([c.build.name(l), `${n(c.flows.link.get(l.id) || 0)} of about ${n(cap(l.type, l.kv) * l.circuits)} MW`, l.type === 'dc' || wire(l.type, l.kv).guess ? E : C, 'DC load flow at the hardest hour; wires as in pandapower’s standard types, planned at 85%']);
      if (top) grid.facts.push(['Lost on the way at full power', `${n(loss, loss < 1 ? 2 : 1)} MW, ${n(loss / top * 100, 1)}%`, C, 'Resistance of the wires; transformers are not counted']);
    }
    // real things around the place: how much of the country is on the map, and plants whose place is only roughly known
    const part = root.NordlReal && NordlReal.share(i.lon, i.lat), rough = g ? g.items.filter(x => x.real && x.real.was.rough) : [];
    for (const x of rough) grid.more.push(`The place of ${x.name} is only roughly known, so the lengths of lines to it are not exact.`);
    if (part) grid.more.push(`${part} An empty place on the map does not mean that nothing is there.`);
    rows.push(grid);
    if (country) rows.push(roomRow(c, g));

    // a new hydro plant: the river decides what it makes in a year, and no source of ours knows this river. Only the visitor's own share gives a year
    const river = i.kind === 'hydro' && role === 'make', noYear = river && !i.load, run = noYear ? null : running(i, climate, country), gwh = run && role !== 'store' ? i.size * 8.76 * run.share / 100 : null, k = climate && climate.countries[country];
    if (gwh != null) {
      const from = run.own ? 'Your own number' : run.year ? `What ${country}’s plants really made in ${run.year}. ${climate.source}` : 'An example. Set your own';
      const facts = [['Runs at full power', `${n(run.share, run.share % 1 ? 1 : 0)}% of the year`, run.year ? C : run.own ? 'yours' : E, from], [role === 'make' ? 'Makes in a year' : 'Uses in a year', `${n(gwh)} GWh`, C, 'Size × hours in a year × share of the year']];
      const share = k && gwh / (k.demandTwh * 1000) * 100; if (k) facts.push([`All of ${country}, ${k.year}`, `${n(k.demandTwh, 1)} TWh`, M, climate.source]);
      rows.push({ id: 'energy', title: role === 'make' ? 'Power it makes' : 'Power it uses', dot: '', line: `${n(gwh)} GWh a year${k ? `, ${share < .1 ? n(share, 2) : n(share, 1)}% of ${country}’s use` : ''}${river ? ', if the river has the water' : ''}`, more: river ? ['This is your own number. We do not know how much water the river has here.'] : [], facts });
    } else if (noYear) rows.push({ id: 'energy', title: 'Power it makes', dot: 'unknown', line: 'What it makes in a year is not known. The water decides', facts: [],
      more: [`It can give up to ${n(i.size)} MW at a time, but only when there is enough water.`, 'A hydro plant needs a river with enough water and fall. Whether there is one here is not in our data.', 'If you have a figure from a study of the river, write it below as a share of the year at full power.'] });
    if (c.price && role !== 'store') rows.push({ id: 'money', title: role === 'make' ? 'What it earns' : 'What it costs', dot: '', line: `About €${n(three(c.price.mean * i.size), 0)} an hour at full power, at today’s price`, more: ['Without grid fees, taxes and the cost of building it. One day says little about a year.', ...(river ? ['It earns this only in hours with enough water.'] : [])],
      facts: [[`Price in ${area.zone}, average today`, `€${n(c.price.mean, 0)} per MWh`, M, c.price.source], ['Over the day', `€${n(c.price.min, 0)} to €${n(c.price.max, 0)}`, M, c.price.source]] });
    if (gwh != null && k) {
      if (role === 'use') rows.push({ id: 'climate', title: 'Climate', dot: '', line: `About ${big(gwh * k.gramsPerKwh)} tonnes of CO₂ a year from the power it uses`, more: [`Counted with the average of what ${country} makes. What really starts up to feed a new user can be cleaner or dirtier.`],
        facts: [[`Emissions per kWh made in ${country}, ${k.year}`, `${n(k.gramsPerKwh, 1)} g`, M, climate.source], ['In a year', `${big(gwh * k.gramsPerKwh)} tonnes`, C, 'GWh × grams per kWh']] });
      else { const x = climate.plants.gramsPerKwh[FUEL[i.kind]]; if (x) rows.push({ id: 'climate', title: 'Climate', dot: '', line: `About ${n(x)} g of CO₂ per kWh it makes. ${country}’s average is ${n(k.gramsPerKwh)} g`, more: ['Over the whole life of the plant: building it, fuel and running it.'],
        facts: [[`World average for ${FUEL[i.kind]}, ${climate.plants.year}`, `${n(x)} g per kWh`, M, climate.source], ['In a year', `${big(gwh * x)} tonnes`, C, 'GWh × grams per kWh']] }); }
    } else if (noYear) rows.push({ id: 'climate', title: 'Climate', dot: 'unknown', line: 'CO₂ in a year is not known, because what it makes in a year is not known', more: [], facts: [] });
    if (country) {
      const w = c.nature, src = 'European Environment Agency: nationally designated areas and Natura 2000 (2024)', cl = 'Corine Land Cover 2018, European Environment Agency and Copernicus';
      if (w === 'ask') rows.push({ id: 'nature', title: 'Nature and land', dot: 'unknown', ask: true, line: 'Not checked yet', more: [], facts: [] });
      else if (w === undefined) rows.push({ id: 'nature', title: 'Nature', dot: 'wait', line: 'Checking protected areas…', more: [], facts: [] });
      else if (!w || !w.areas) rows.push({ id: 'nature', title: 'Nature', dot: 'unknown', line: 'Not checked: the European nature data did not answer. Open this again to retry', more: [], facts: [] });
      else {
        const inside = w.areas.filter(a => a.inside), hit = w.areas.filter(a => a.lines.length), close = w.areas.filter(a => !a.inside && !a.lines.length), list = a => a.map(x => x.name).filter((x, j, all) => all.indexOf(x) === j), s = list(inside.length ? inside : hit.length ? hit : close), say = s.slice(0, 2).join(' and ') + (s.length > 2 ? ` and ${s.length - 2} more` : '');
        rows.push({ id: 'nature', title: 'Nature', dot: inside.length ? 'bad' : hit.length || close.length || w.long ? 'look' : 'good',
          line: inside.length ? `Stands inside a protected area: ${say}` : hit.length ? `A connection crosses a protected area: ${say}` : close.length ? `Protected area within 1 km: ${say}` : w.long ? 'No protected area within 1 km. The lines are too long to check here' : `No protected area within 1 km${linked ? ' or along the lines' : ''}`,
          more: [inside.length ? `The nearest edge is ${far(Math.max(...inside.map(a => a.edge[0])))} to the ${inside.slice().sort((p, q) => q.edge[0] - p.edge[0])[0].edge[1]}.` : '', 'The site is checked as one point, not its whole ground. Rare species, reindeer and migrating birds are not in this data.'].filter(Boolean),
          facts: w.areas.slice(0, 8).map(a => [a.name, a.inside ? `the site is inside, ${far(a.edge[0])} from the edge to the ${a.edge[1]}` : a.lines.length ? `${far(a.lines.reduce((t, l) => t + l.km, 0))} of your lines inside` : 'within 1 km', M, `${a.kind}${/^(I|V)/.test(a.iucn) ? ', IUCN category ' + a.iucn : ''}. ${src}`]) });
      }
      if (w && w !== 'ask' && (w.land || w.cover)) {
        const cut = w.cover ? w.cover.filter(x => x[1] === 'forest').reduce((t, x) => t + x[3], 0) : 0, wet = w.land && w.land.group === 'wet', sea = w.land && w.land.group === 'water', dry = i.kind !== 'offshore' && i.kind !== 'tidal' && i.kind !== 'hydro';
        rows.push({ id: 'land', title: 'Land', dot: wet || (sea && dry) ? 'look' : '', line: `${w.land ? `On ${w.land.words}` : 'The ground here is not mapped'}${cut >= .05 ? `. About ${n(cut)} hectares of forest cut for the lines` : ''}`,
          more: [wet ? 'Bogs hold a lot of carbon, and digging in them lets it out.' : '', 'The map of the ground is from 2018 and leaves out patches smaller than 25 hectares.'].filter(Boolean),
          facts: [...(w.land ? [['Ground at the site', w.land.words, M, cl]] : []), ...(w.cover || []).slice(0, 6).map(x => [`Lines over ${x[0]}`, far(x[2]), C, cl]), ...(cut >= .05 ? [['Forest cut', `${n(cut)} hectares`, E, 'Width kept clear under overhead lines: 15 to 40 m by voltage, our estimate']] : [])] });
      } else if (w !== undefined && w !== 'ask' && !(w && w.landKnown)) rows.push({ id: 'land', title: 'Land', dot: 'unknown', line: 'Not checked: the land data did not answer', more: [], facts: [] });
    }
    if (i.kind === 'datacentre' && gwh != null) {
      const eu = 'European Commission, first reporting of EU data centres for 2024 (Council document 13443/26)';
      rows.push({ id: 'water', title: 'Water and heat', dot: '', line: `Up to ${n(i.size)} MW of heat to use or cool away. Water: ${big(gwh * .07 * 1000)} to ${big(gwh * 1.28 * 1000)} m³ a year, by type of cooling`, more: ['Cool places need less water, and some ways of cooling need almost none. The heat can warm homes if there is a district heating network nearby.'],
        facts: [['Water per kWh, lowest and highest EU country', '0.07 to 1.28 litres', M, eu], ['Water in a year', `${big(gwh * 70)} to ${big(gwh * 1280)} m³`, E, 'GWh × litres per kWh, counting all power as computer power'], ['Heat', `up to ${n(i.size)} MW`, E, 'Nearly all power a data centre uses ends as heat']] });
    }
    const reds = rows.filter(r => r.dot === 'bad').length, ambers = rows.filter(r => r.dot === 'look').length, wait = rows.some(r => r.dot === 'wait');
    const nat = rows.find(r => r.id === 'nature'), blind = noYear ? 'The power line works. Whether the river has enough water is not known' : !country ? 'Connected. Cost, climate and nature are only checked in the Nordic countries so far' : nat && nat.dot === 'unknown' ? 'The power works. Nature is not checked' : '';
    const verdict = reds ? ['bad', reds === 1 ? 'One problem to solve' : `${reds} problems to solve`] : !linked ? ['look', 'Not connected yet'] : ambers ? ['look', ambers === 1 ? 'Could work, with one thing to look at' : `Could work, with ${ambers} things to look at`] : wait ? ['wait', 'Working it out…'] : blind ? ['unknown', blind] : ['good', 'Works, as far as we can check'];
    return { verdict: verdict[1], dot: verdict[0], share: run ? n(run.share, run.share % 1 ? 1 : 0) : "", rows, open: ['What happens when a line fails', 'Homes and noise nearby', 'Effect on power prices', 'Cost of building it', 'Permits'] };
  }

  root.NordlResult = { VOLTS, isPower, cap, lost, strip, flows, faults, nature, land, kmInside, running, answer, roomRow, RUN, YARD };
})(typeof window === 'undefined' ? globalThis : window);
