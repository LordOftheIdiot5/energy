/* Layers that more than one page puts on the large map (map-frame.js, "extra"): internet cables in the sea, large power lines, mobile masts; and what
 * the front page's World and Internet buttons say about them. A file is asked for the first time its layer is on. Tested in node: tests/test_map_extras.cjs
 *   const X = NordlMapExtras.create(load, redraw);   X.extra -> for the page's extra;   X.doc('cables') -> the file, null while it is on its way;   X.gone('cables') */
(function (g) {
  'use strict';
  const FILES = { cables: 'data/internet/sea-cables-v1.json', lines: 'data/living-map-lines-v1.json', masts: 'data/internet/mast-density-v1.json', fibre: 'data/internet/broadband-coverage-v1.json' };
  const CABLE = '#5fe3ff', UNUSED = '#93a3b5', VOLTS = ['#ff8a3d', '#ff4d6d', '#d59bff'], MAST = '#ffc46b', OSM = '© OpenStreetMap contributors (ODbL)';
  const ok = v => typeof v === 'number' && isFinite(v), n0 = v => Math.round(v).toLocaleString('en-GB'), one = v => (Math.round(v * 10) / 10).toLocaleString('en-GB'), esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const inEurope = p => p[0] > -32 && p[0] < 62 && p[1] > 27 && p[1] < 82;

  /* ---------- from the files to marks ---------- */
  function cableMarks(doc, europe) {
    return doc.rows.filter(r => !europe || r.line.some(inEurope)).map(r => ({ kind: 'line', path: europe ? r.line.filter(p => p[0] > -100 && p[0] < 125 && p[1] > -20) : r.line, colour: r.disused ? UNUSED : CABLE, width: 1.4,
      html: `<b>${esc(r.name || 'Cable without a name on the map')}</b>${n0(r.km)} km mapped${r.from ? `, first year ${esc(r.from)}` : ''}${r.disused ? ', no longer in use' : ''}` })).filter(m => m.path.length > 1);
  }
  // the largest last, so that they lie on top
  function lineMarks(doc, europe) {
    const all = []; for (const r of doc.rows) { const path = []; for (let i = 1; i < r.length; i += 2) path.push([r[i], r[i + 1]]); if (!europe || path.every(inEurope)) all.push({ kind: 'line', path, colour: VOLTS[r[0]], width: .8 + r[0] * .35, html: `<b>Power line</b>${esc(doc.groups[r[0]][1])}` }); }
    return all;
  }
  const STEPS = [0, 1, 3, 10, 40], SIZES = [1.4, 2.2, 3.1, 4.2, 5.4], area = (south, size) => { const R = 6371.0088, d = Math.PI / 180; return R * R * size * d * (Math.sin((south + size) * d) - Math.sin(south * d)); };
  function mastMarks(doc, europe) {
    return doc.rows.filter(r => r[2] > 0 && (!europe || inEurope(r))).map(([w, s, n]) => { const d = n / area(s, .5) * 1000; let i = 0; STEPS.forEach((b, j) => { if (d >= b) i = j; });
      return { at: [w + .25, s + .25], kind: 'spot', size: SIZES[i], colour: MAST, html: `<b>${n0(n)} mast${n === 1 ? '' : 's'} mapped here</b>${d < 1 ? 'Under 1' : one(d)} per 1,000 km²` }; });
  }

  /* ---------- homes with fibre: Eurostat's share for the newest year in the file, or null ---------- */
  const last = doc => doc.years[doc.years.length - 1], row = (doc, k) => doc.rows.find(r => r.code === k) || null;
  function reach(doc, k, tech = 'fibre', where = 'total') { const r = row(doc, k), f = r && r.figures[tech], v = f && f[where] && f[where][doc.years.length - 1]; return ok(v) ? v : null; }
  const have = doc => doc.rows.filter(r => r.code !== 'EU' && reach(doc, r.code) != null).map(r => ({ code: r.code, name: r.name, v: reach(doc, r.code) })).sort((a, b) => b.v - a.v || a.name.localeCompare(b.name));
  function saysFibre(doc, the = n => n) {
    const A = have(doc), eu = reach(doc, 'EU'), pct = v => one(v) + '%'; if (A.length < 3) return { title: 'Fibre to homes in Europe', lead: 'There are too few figures to compare countries.', figs: [] };
    const a = A[0], z = A[A.length - 1], half = A.filter(r => r.v >= 50).length;
    return { title: `Fibre reaches ${pct(a.v)} of homes in ${the(a.name)} and ${pct(z.v)} in ${the(z.name)}`,
      lead: `The colours show how many homes can get fibre in ${last(doc)}, in the ${A.length} countries with figures. Lines in the sea are internet cables. Zoom in to see mobile masts.`,
      figs: [...(eu == null ? [] : [[one(eu), '%', `of homes in the EU, ${last(doc)}`]]), [half, `of ${A.length}`, 'countries where half the homes or more can get it']] };
  }

  /* ---------- what the World button says about each kind of light and line ---------- */
  // T: country -> [plants, MW], from the world file; name: code -> name
  function plantsSay(T, year, smallest, name) {
    const A = Object.entries(T).filter(([, v]) => v[0] > 0).sort((a, b) => b[1][1] - a[1][1]), mw = A.reduce((s, q) => s + q[1][1], 0), n = A.reduce((s, q) => s + q[1][0], 0), gw = v => n0(v / 1000);
    return { title: `The world’s power plants, in ${A.length} countries and areas`, lead: `Each light is a plant of ${smallest} MW or more; a larger light can make more power. The colour is the fuel. The list is from ${year}, so newer plants are missing, and some may have closed.`,
      figs: [[A.length, '', 'countries and areas with figures'], [n0(n), '', `plants in the ${year} list, small ones too`], [gw(mw), 'GW', 'what they can make at full power'], [gw(A[0][1][1]), 'GW', `of it in ${name(A[0][0])}`]], rank: A.slice(0, 10).map(([k, v]) => [name(k), `${gw(v[1])} GW`]) };
  }
  const cablesSay = d => ({ title: `${n0(d.km)} km of internet cables on the sea floor`, lead: `They carry almost all traffic between continents. Volunteers have mapped these ${n0(d.lines)} lines, and the map is not complete: of ${d.lookedFor} well-known cables we looked for, ${d.notFound.length} are missing.`, figs: [[n0(d.km), 'km', 'mapped'], [n0(d.named), '', 'lines with a name']] });
  function linesSay(d) {
    const km = d.groups.map(() => 0), R = 6371, r = Math.PI / 180; d.rows.forEach(q => { for (let i = 3; i < q.length; i += 2) { const a = Math.sin((q[i + 1] - q[i - 1]) * r / 2) ** 2 + Math.cos(q[i + 1] * r) * Math.cos(q[i - 1] * r) * Math.sin((q[i] - q[i - 2]) * r / 2) ** 2; km[q[0]] += 2 * R * Math.asin(Math.sqrt(a)); } });
    return { title: 'The largest power lines in the world', lead: 'Lines of 300 kilovolts (kV) or more. A higher voltage carries more power further. Volunteers have mapped them, so empty places can have lines too.', km };
  }

  function create(load, redraw) {
    const S = {}, kept = {};
    const need = k => { if (S[k] !== undefined) return S[k]; S[k] = null; const got = d => { if (d) { S[k] = d; S[k + 'Gone'] = false; } else if (!S[k]) S[k + 'Gone'] = true; redraw(); }; load(FILES[k], got).then(got); return null; };
    const marks = (k, make) => f => { const d = need(k), e = f.map.report().area === 'europe', q = k + e; return !d ? [] : kept[q] || (kept[q] = make(d, e)); };   // the same objects each time
    return { doc: need, gone: k => !!S[k + 'Gone'], extra: {
      cables: { name: 'Internet cables in the sea', marks: marks('cables', cableMarks), key: [[CABLE, 'Internet cable'], [UNUSED, 'No longer in use']], note: `Internet cables: not a full list. Simplified lines, not exact positions. ${OSM}.` },
      lines: { name: 'Large power lines', marks: marks('lines', lineMarks), key: [[VOLTS[0], '300 to 499 kV'], [VOLTS[1], '500 to 699 kV'], [VOLTS[2], '700 kV or more']], note: `Power lines: simplified routes, not a full list, and not how much power they carry. ${OSM}, via Overture Maps.` },
      masts: { name: 'Mobile masts (zoom in)', marks: f => f.deep ? marks('masts', mastMarks)(f) : [], key: [[MAST, 'Mobile masts, when you zoom in']], note: `Masts: a larger light for more masts in the same area. No light does not mean no masts. ${OSM}.` } } };
  }
  const api = { create, cableMarks, lineMarks, mastMarks, reach, have, last, saysFibre, plantsSay, cablesSay, linesSay, one };
  if (typeof module === 'object' && module.exports) module.exports = api; else g.NordlMapExtras = api;
})(typeof window === 'object' ? window : globalThis);
