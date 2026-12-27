/* The newest generation figure of each European country, with its source and hour. One rule for every page: the Overview and the power map
 * both read it here, so they cannot show different figures. A page only decides how old a figure may be (its own limit, by "time").
 *  1. Energy-Charts; a country in eg.backup comes whole from ENTSO-E while Energy-Charts is hours behind (scripts/grid_backup.py).
 *  2. Statnett, and Energinet for Denmark, where there is none of these within 72 hours. Their time is when the production last changed: Statnett's
 *     own stamp is fresh even when a country stands still. Thermal power is not split by fuel there, so the renewable share is a lower limit.
 *     Norway alone also goes before the ENTSO-E backup while Statnett's reading is newer than the backup's hour and has not stood still for 2 hours:
 *     the two agree within 1 point (96 hours, 20-24 Dec 2026). Not Sweden (production incomplete) or Finland (bioenergy not split out).
 *  3. Great Britain from Elexon (transmission-metered).
 * Net import is null when the source has none: not known, never zero.
 * Some countries' newest figures from Energy-Charts are often corrected a lot later. The collector measures which ("corrections" in the file,
 * scripts/grid_corrections.py). They are shown with FIRST, and are in no total, line or list of highest and lowest: the pages leave them out. */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.NordlGeneration = api; })(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const LIMIT_MS = 72 * 3600e3, STILL_MS = 2 * 3600e3, RENEW = ['hydro', 'windOnshore', 'windOffshore', 'wind', 'solar', 'biomass'];
  // MW made and the renewable part of it in per cent; pumping and other negative figures are not generation
  function share(mix) {
    let gen = 0, ren = 0; Object.entries(mix || {}).forEach(([t, v]) => { if (!(v > 0)) return; gen += v; if (RENEW.includes(t)) ren += v; });
    return gen > 0 ? { genMw: gen, ren: ren / gen * 100 } : null;
  }
  const gbMix = F => ({ wind: F.WIND || 0, hydro: F.NPSHYD || 0, biomass: F.BIOMASS || 0, nuclear: F.NUCLEAR || 0, gas: (F.CCGT || 0) + (F.OCGT || 0), coal: F.COAL || 0, oil: F.OIL || 0, other: F.OTHER || 0 });
  /* What a country uses in Statnett's reading: { mw, kind: measured | estimated | unknown, give }. The Swedish figure is wrong (most often about 4,100 MW above
   * the load ENTSO-E reports: 77 hours, 20-24 Dec 2026; too high in every week since October) and is never used. Instead: made + taken in - sent out, an
   * estimate, within USE_OFF MW in nine of ten hours; unknown when a border is missing or its direction is not certain. world-map-find.js has the same rule. */
  const USE_OFF = { SE: 900 };
  function use(g, k) {
    if (!g) return { mw: null, kind: 'unknown' };   // the file is still on its way, or lost
    const m = (g.byCountry || {})[k] || {}; if (!USE_OFF[k]) return m.consumption > 0 ? { mw: m.consumption, kind: 'measured' } : { mw: null, kind: 'unknown' };
    const home = a => String(a).slice(0, 2) === k, flows = (g.flows || []).filter(f => home(f.from) !== home(f.to)), made = Object.entries(m).reduce((t, [x, v]) => t + (x !== 'consumption' && v > 0 ? v : 0), 0);
    if (!made || !flows.length || !flows.every(f => Number.isFinite(f.mw)) || (g.flowsUnconfirmed || []).some(u => (u.areas || []).some(home))) return { mw: null, kind: 'unknown' };
    const mw = made + flows.reduce((t, f) => t + (home(f.to) ? f.mw : -f.mw), 0); return mw > 0 ? { mw, kind: 'estimated', give: USE_OFF[k] } : { mw: null, kind: 'unknown' };
  }
  // the countries of that reading together, in words
  function useTogether(g) {
    const all = Object.keys(g && g.byCountry || {}).map(k => use(g, k)); if (!all.length || all.some(u => u.mw == null)) return 'use not known now';
    const mw = all.reduce((t, u) => t + u.mw, 0); return all.some(u => u.kind === 'estimated') ? `about ${(Math.round(mw / 100) * 100).toLocaleString('en-US')} MW used (Sweden estimated)` : `${Math.round(mw).toLocaleString('en-US')} MW used`;
  }
  const FIRST = 'First figures. They are often corrected later.';
  const early = (eg, k) => { const c = eg && eg.corrections && eg.corrections[k]; return !!c && c.early === true; };
  // shown only where the page's figures are Energy-Charts' own: a country that comes from the backup keeps its mark in the file, unseen
  const marked = (eg, k) => early(eg, k) && !(eg.backup && eg.backup.countries && eg.backup.countries[k]);
  // eg: europe-grid-v1.json, en: energy.json, gb: gb-fuel-mix-v1.json; any may be missing. code -> { mix, genMw, ren, loadMw, netImportMw, time, src, ... }
  function newest(eg, en, gb, now) {
    const C = {}, held = t => now - Date.parse(t) < LIMIT_MS, g = en && en.grid;
    Object.entries(Object.assign({}, eg && eg.countries, eg && eg.backup && eg.backup.countries)).forEach(([k, c]) => {
      const L = c.latest; if (!L || !L.mixMw || !held(L.timeUtc)) return;
      C[k] = { mix: L.mixMw, loadMw: L.loadMw, netImportMw: L.netImportMw, time: L.timeUtc, provider: c.source || 'Energy-Charts', src: c.source ? c.source + (c.area ? ', ' + c.area : '') : 'Energy-Charts', area: c.area, backup: !!c.source, first: marked(eg, k) };
    });
    const newer = (k, m) => { const c = C[k], t = Date.parse((g.since || {})[k]);
      return k === 'NO' && c && c.backup && m.hydro > 0 && m.consumption > 0 && t > Date.parse(c.time) + 3600e3 && Date.parse(g.checkedAt) - t <= STILL_MS; };
    Object.entries((g && g.byCountry) || {}).forEach(([k, m]) => {
      const time = (g.since || {})[k] || g.checkedAt, dk = k === 'DK', over = newer(k, m), src = dk ? 'Energinet' : 'Statnett';
      if (C[k] && !over || (dk && !g.denmark) || !held(time)) return;
      C[k] = { mix: { hydro: m.hydro, wind: m.wind, solar: m.solar, nuclear: m.nuclear, thermal: m.thermal, other: m.other }, loadMw: use(g, k).mw, loadKind: use(g, k).kind, time, provider: src, src, atLeast: m.thermal > 0, backup: false, backupHours: over,
        ...(C[k] ? { netImportMw: C[k].netImportMw, area: C[k].area } : {}) };
    });
    const r = gb && Array.isArray(gb.rows) && gb.rows[gb.rows.length - 1];
    if (r && held(r.startUtc)) C.GB = { mix: gbMix(r.fuels || {}), time: r.startUtc, provider: 'Elexon', src: 'Elexon', gbNote: true };
    Object.values(C).forEach(c => Object.assign(c, share(c.mix)));
    return C;
  }
  /* The borders of each country (MW, positive = import), Energy-Charts first; a country in eg.backup.flows comes from ENTSO-E (its border with
   * Great Britain from Elexon) while
   * Energy-Charts is hours behind. A country left far behind the newest one is not shown next to it: flows of two days are no picture of one hour. */
  function flows(eg) {
    const all = Object.assign({}, eg && eg.flows, eg && eg.backup && eg.backup.flows), at = f => (f && f.latest ? Date.parse(f.latest.timeUtc) : NaN);
    const top = Math.max(...Object.values(all).map(at).filter(isFinite)); return Object.fromEntries(Object.entries(all).filter(([, f]) => top - at(f) <= 7 * 3600e3));
  }
  // every border once: { from, to, mw, at, src }, from the first country that has it; rows older than the page's own limit are not used
  function links(eg, limitMs) {
    const out = {}; Object.entries(flows(eg)).forEach(([k, f]) => { if (limitMs && Date.now() - Date.parse(f.latest.timeUtc) > limitMs) return; const code = Object.fromEntries((f.neighbours || []).map(n => [n.id, n.code])), of = Object.fromEntries((f.neighbours || []).map(n => [n.id, n.source]));
      Object.entries(f.latest.byNeighbourMw || {}).forEach(([id, mw]) => { const o = code[id]; if (!o || mw == null) return; const key = [k, o].sort().join('-');
        if (!out[key]) out[key] = { from: mw > 0 ? o : k, to: mw > 0 ? k : o, mw: Math.abs(mw), at: f.latest.timeUtc, src: of[id] || f.source || 'Energy-Charts' }; }); });
    return out;
  }
  return { flows, links, newest, early, marked, FIRST, share, gbMix, use, useTogether, LIMIT_MS };
});
