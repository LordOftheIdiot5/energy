/* World map (map.html): reads the map's own data files away from the page, so that a file with tens of thousands of sites never
   freezes it. The same file runs in two places, both background threads:
   - as the page's own worker: reads a file, turns it into GeoJSON, keeps the names for the search box, and gives the page only a
     count, the credit and the address of the result;
   - inside MapLibre's workers (importScriptInWorkers): fetches that address there. Without this MapLibre asks the page to read it. */
(function () {
  'use strict';
  const PROTOCOL = 'nordl-data';      // nordl-data://<address>, the same word in world-map.js
  if (self.addProtocol) {
    self.addProtocol(PROTOCOL, async (request, abort) => {
      const r = await fetch(request.url.slice(PROTOCOL.length + 3), { signal: abort.signal }); if (!r.ok) throw Error('Map data ' + r.status);
      return { data: await r.json() };
    });
    return;
  }

  const fmt = (n, d = 0) => n == null || !isFinite(n) ? '–' : Number(n).toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d });
  const get = async u => {      // as in world-map.js
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
    try { const r = await fetch(u, { cache: 'no-cache', signal: stop.signal }); clearTimeout(timer); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(timer); }
  };
  let hydro = null;                   // hydro-atlas.js checks and joins the NVE outlines; it is written for a page, hence the two stand-ins
  const shapes = () => { if (!hydro) { self.window = self; self.document = { getElementById: () => null }; importScripts('hydro-atlas.js?v=904c'); hydro = self.NordlHydroShapes; } return hydro; };

  // ------------------------------------------------------------------ JSON adapters: file -> {data, attribution}
  const pt = (c, p) => Array.isArray(c) && c.length === 2 && c.every(isFinite) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90 ? { type: 'Feature', properties: p, geometry: { type: 'Point', coordinates: c } } : null;
  const fc = fs => ({ type: 'FeatureCollection', features: fs.filter(Boolean) });
  const waterSites = async d => ({ data: fc((d.rows || []).map(r => pt([r[0], r[1]], { name: r[3] || null, operator: r[4] || null, area: r[2] || 0 }))), attribution: d.attribution || '\u00a9 OpenStreetMap contributors (ODbL)' });
  const ADAPT = {
    pipes: async d => ({ data: { type: 'FeatureCollection', features: (d.features || []).map(f => ({ ...f, properties: { name: (f.properties || {}).pipeline_id, id: (f.properties || {}).pipeline_id } })) },
      attribution: d.attribution || 'Global Energy Monitor, Global Gas Infrastructure Tracker (CC BY 4.0)' }),
    refineries: async d => ({ data: fc((d.rows || []).map(r => pt([r[0], r[1]], { name: r[2], kind: r[3], owner: r[4], country: r[5], bpd: r[6] }))), attribution: d.attribution || 'Climate TRACE (CC BY 4.0)' }),
    hydrowaste: async d => ({ data: fc((d.rows || []).map(r => pt([r[0], r[1]], { name: r[2], country: d.countries[r[3]], people: r[4], peopleQ: r[5], flow: r[6], flowQ: r[7],
      level: d.levels[r[8]], levelQ: r[9], status: d.statuses[r[10]], posQ: r[11] }))), attribution: d.attribution }),
    pumping: async d => ({ data: fc((d.rows || []).map(r => pt([r[0], r[1]], { name: r[3] || null, operator: r[4] || null, area: r[2] || 0, pumps: r[5] || null }))), attribution: d.attribution }),
    waterworks: waterSites, wastewater: waterSites, desalination: waterSites,
    // its 2017 refineries are left out: the worldwide layer above covers them with newer data
    nacei: async d => ({ data: fc(Object.entries(d.rows || {}).filter(e => e[0] !== 'refineries').flatMap(e => e[1]).map(r => pt(r.geometry, { name: r.facility, kind: r.type || r.kind, owner: r.owner, country: r.country,
      cap: r.reported_capacity != null ? r.reported_capacity + ' ' + (r.capacity_unit || '') : null }))), attribution: d.attribution || 'NACEI 2017' }),
    dams: async d => ({ data: fc((d.rows || []).map(r => pt(r.geometry, { name: r.dam_name || r.reservoir_name || 'Barrier', kind: r.barrier_type, river: r.river, country: r.country, reservoir: r.reservoir_name }))),
      attribution: d.attribution || 'Global Dam Watch v1.0 (CC BY 4.0)' }),
    us: async d => ({ data: fc((d.rows || []).map(r => pt(r.coordinates, { name: r.plant, kind: r.technology, mw: r.nameplate_mw, owner: r.entity, state: r.state }))),
      attribution: 'U.S. EIA, Preliminary Monthly Electric Generator Inventory (EIA-860M)' }),
    uk: async d => ({ data: fc((d.rows || []).map(r => pt(r.geometry, { name: r.name, kind: r.technology, mw: r.reported_mw, status: r.status_short || r.status, region: r.region }))),
      attribution: d.attribution || 'DESNZ REPD (Open Government Licence)' }),
    nve: async d => ({ data: fc((d.rows || []).flatMap(r => (r.points || []).slice(0, 1).map(p => pt(p, { name: r.name, kind: r.type, status: r.status, place: r.location })))),
      attribution: d.attribution || 'NVE (NLOD)' }),
    dc: async d => { const names = Object.fromEntries((d.countries || []).map(c => [c[0], c[1]]));
      return { data: fc((d.rows || []).map(r => pt([r[0], r[1]], { name: r[2] || (r[3] ? r[3] + ' data centre' : 'Unnamed data centre'), operator: r[3], kind: 'Data centre', country: names[r[4]], area: r[5] }))),
        attribution: d.attribution || '\u00a9 OpenStreetMap contributors (ODbL)' }; },
    nvestations: async d => ({ data: fc((d.rows || []).map(r => pt(r.geometry, { name: r.vannkraftStasjonNavn || 'NVE station ' + r.id, mw: r.maksYtelse_MW, head: r.bruttoFallhoyde_m, energy: r.energiEkvivalent_kWh_m3, owner: r.vannkraftverkEier, year: r.idriftsattAar || null }))),
      attribution: 'Hydro power: NVE (NLOD)' }),
    magasin: async (d, ask) => ({ data: await nveAreas(d, 'reservoirs', ask), attribution: 'Hydro power: NVE (NLOD)' }),
    catchments: async (d, ask) => ({ data: await nveAreas(d, 'catchments', ask), attribution: 'Hydro power: NVE (NLOD)' }),
    // the atlas joins each transfer to its two catchments by exact id; one that does not match is left out
    transfers: async (d, ask) => { const c = await ask('data/nve-catchments-v1.json'); if (!c) throw Error('catchments');
      const data = shapes().links(d, shapes().areas(c, 'catchments'));
      data.features.forEach(f => { f.properties.name = f.properties.fromName + ' → ' + f.properties.toName; });
      return { data, attribution: 'Hydro power: NVE (NLOD)' }; },
    hydrology: async (d, ask) => { const o = await ask('data/hydapi-v1.json'), last = {}, now = Date.now();
      ((o && o.rows) || []).forEach(r => { if (r.value == null) return; const s = last[r.stationId] = last[r.stationId] || {}, k = HYDRO_PARAM[r.parameter]; if (k && (!s[k] || s[k].time < r.time)) s[k] = r; });
      return { data: fc((d.rows || []).map(r => { const s = last[r.stationId] || {}, ok = [], p = { name: r.name, station: r.stationId, river: r.river, place: [r.council, r.county].filter(Boolean).join(', ') };
        Object.entries(s).forEach(([k, v]) => { const R = HYDRO_RANGE[k]; if (!(v.value >= R[0] && v.value <= R[1])) { p[k] = 'the gauge sent an impossible value'; return; } ok.push(v); p[k] = fmt(Math.abs(v.value) < 0.005 ? 0 : v.value, k === 'stage' ? 2 : 1) + ' ' + v.unit + ' (' + new Date(v.time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ')'; });
        p.fresh = ok.some(v => now - Date.parse(v.time) < 7 * 864e5) ? 1 : 0; return pt(r.geometry, p); })), partial: !o,
        attribution: 'River and lake stations: NVE HydAPI (NLOD)' }; },
  };
  const HYDRO_PARAM = { 1000: 'stage', 1001: 'discharge', 1003: 'watertemp' };
  // A broken gauge can send values no river can have (water at -1310 °C, 3.8 million m³/s). They are named as faulty, not shown as readings.
  const HYDRO_RANGE = { stage: [-100, 3000], discharge: [-1000, 10000], watertemp: [-2, 40] };
  async function nveAreas(d, kind, ask) {   // hydro-atlas.js validates the outlines; the volumes are added by record id
    const by = new Map(d.rows.map(r => [r.id, r])), st = await ask('data/nve-stations-v1.json'), plants = {};
    ((st && st.rows) || []).forEach(r => { (plants[r.vannkraftverkNr] = plants[r.vannkraftverkNr] || new Set()).add(r.vannkraftStasjonNavn); });
    const data = shapes().areas(d, kind);
    data.features.forEach(f => { const p = f.properties, r = by.get(p.id); p.volume = r.regulertOppdemt_Mm3; p.inflow = r.QNormalDelfelt9120_Mm3Aar; p.plant = plants[p.plantId] ? [...plants[p.plantId]].join(', ') : null; });
    return data;
  }

  // ------------------------------------------------------------------ what the page can ask for
  // Drawing order, first at the bottom. Large circles lie under small ones, except where a small mapped area is the less interesting.
  const bySize = p => p.area, ORDER = { refineries: p => -(p.bpd || 0), hydrowaste: p => -(p.people || 0), waterworks: bySize, wastewater: bySize, desalination: bySize, pumping: bySize };
  const names = {}, old = {};
  let plants = null;                  // every power plant by name, read at the first search
  const ASK = {
    async load({ id, url, keep }) {      // keep: the address the map is using now
      const d = await get(url); if (!d) return { error: 'load' };
      let lost = false; const ask = u => get(u).then(x => { if (!x) lost = true; return x; });      // a second file that the layer needs
      let j; try { j = await ADAPT[id](d, ask); } catch { return { error: lost ? 'load' : 'read' }; }
      const fs = j.data.features, key = ORDER[id]; if (key) fs.sort((a, b) => key(a.properties) - key(b.properties));
      if (fs.length) names[id] = fs.filter(f => f.geometry.type === 'Point' && f.properties && f.properties.name).map(f => [f.properties.name, String(f.properties.name).toLowerCase(), f.geometry.coordinates]);
      const href = URL.createObjectURL(new Blob([JSON.stringify(j.data)], { type: 'application/json' }));
      // a live layer is read again and again: let go of every earlier result except the one still on the map
      const [stay, gone] = [true, false].map(k => (old[id] || []).filter(h => (PROTOCOL + '://' + h === keep) === k)); gone.forEach(h => URL.revokeObjectURL(h)); old[id] = [...stay, href];
      return { count: fs.length, attribution: j.attribution, partial: !!j.partial, lost, data: PROTOCOL + '://' + href };
    },
    // up to 8 power plants, and up to 4 sites of each layer asked for
    async find({ q, url, ids }) {
      if (url && !plants) plants = get(url).then(d => { if (d && d.rows) return d.rows.map(r => [r, (r[1] + ' ' + r[2]).toLowerCase()]); plants = null; return []; });
      const some = (list, test, n) => { const out = []; for (const x of list || []) if (test(x)) { out.push(x); if (out.length === n) break; } return out; };
      const list = await plants; return { lost: !!url && !plants, plants: some(list, x => x[1].includes(q), 8).map(x => x[0]),
        sites: Object.fromEntries(ids.map(id => [id, some(names[id], x => x[1].includes(q), 4).map(x => ({ name: x[0], ll: x[2] }))])) };
    }
  };
  self.onmessage = async e => {
    const { n, ask, ...what } = e.data; let answer;
    try { answer = await ASK[ask](what); } catch { answer = { error: 'read' }; }
    self.postMessage({ n, answer });
  };
})();
