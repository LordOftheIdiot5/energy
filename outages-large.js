// Large outages in Europe: power plant units and main lines between countries, from ENTSO-E, for the world map.
// Reads data/outages-large-v1.json (made by scripts/large_outages.py; its "coverage" says what could be read).
// Rules: "no outages reported", never "no outages"; what was not read is grey; one unit can have several messages, so nothing
// is ever added up; lines have no position, so they stand in lists by border and are never drawn.
// The page follows the file: when every plant area reads "no source", all words, marks and keys about plants are gone and a country
// shows whether its borders could be read.
(function (root) {
  'use strict';
  const URL = 'data/outages-large-v1.json', OUTLINES = 'data/world-map/europe-countries-v1.json', PLANTS = 'data/europe-large-plants-v1.json';
  const COLORS = { fault: '#ff3b30', planned: '#ffb703', closed: '#aab7c4', live: '#4aa8ff', none: '#8fa3b5' };
  const KINDS = { fault: 'fault', planned: 'planned', 'closed or long-term': 'closed or long-term' }, SHAPE = { fault: 'fault', planned: 'planned', 'closed or long-term': 'closed' }, FIRST = Object.keys(KINDS);
  const MAX_AGE = 6 * 3600e3;   // the file is made every hour; after six hours without a new one nothing is known
  const WORDS = { ok: 'can be read', part: 'only partly read', old: 'older data', 'not read': 'not read: we don’t know', 'no source': 'no source: we don’t know' };
  const ZONES = { 'DE-LU': ['DE', 'LU'], 'IE-SEM': ['IE', 'NIR'] };
  const time = t => typeof t === 'string' ? Date.parse(t) : NaN;
  const fmt = n => n.toLocaleString('en-GB', { maximumFractionDigits: 1 });
  const when = t => { const s = new Date(time(t)); return isNaN(s) ? null : `${s.getUTCDate()} ${s.toUTCString().slice(8, 16)}, ${s.toUTCString().slice(17, 22)} UTC`; };
  const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
  const many = (n, one, more) => `${fmt(n)} ${n === 1 ? one : more}`;
  let outlines = null, plants = {};   // read once

  function usable(d, now = Date.now()) {
    if (!d || d.schemaVersion !== 1 || !Array.isArray(d.outages) || !Array.isArray(d.unplaced) || !d.coverage || !Array.isArray(d.coverage.plants) || !Array.isArray(d.coverage.lines)) return false;
    const made = time(d.generatedAt); return made > now - MAX_AGE && made < now + 10 * 60e3;
  }
  const withPlants = d => d.coverage.plants.some(z => z.status !== 'no source');
  // "no outages reported" is only true where something was read: null = nothing was read, else the words that say where
  const readIn = list => { const n = list.filter(z => z.status === 'ok' || z.status === 'old').length; return !n ? null : n < list.length ? ' in the areas we could read' : ''; };
  async function load(get) {
    const read = u => Promise.resolve().then(() => get(u)).catch(() => null);
    const file = read(URL), names = file.then(d => usable(d) && withPlants(d) && !Object.keys(plants).length ? read(PLANTS) : null);
    const [d, o, p] = await Promise.all([file, outlines || read(OUTLINES), names]);
    if (o && Array.isArray(o.features)) outlines = o;
    if (p && Array.isArray(p.rows)) plants = Object.fromEntries(p.rows.map(r => [r[0], r[1]]));
    return d;
  }
  const countryOf = zone => ZONES[zone] || [zone.replace(/[0-9]+$/, '')];
  const nameOf = c => { const f = outlines && outlines.features.find(x => x.properties.code === c); return f ? f.properties.name : c; };
  const zoneName = z => countryOf(z).map(nameOf).join('/') + (/[0-9]$/.test(z) ? ` (${z})` : '');
  // messages that have not ended: out now, or announced for later
  function rows(d, now = Date.now()) {
    if (!usable(d, now)) return [];
    const all = withPlants(d); return d.outages.filter(o => KINDS[o.kind] && (all || o.what === 'line') && time(o.start) && !(time(o.end) <= now)).map(o => ({ ...o, now: time(o.start) <= now }));
  }
  const order = (a, b) => b.now - a.now || FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind) || (a.now ? (b.mwOut || 0) - (a.mwOut || 0) : 0) || time(a.start) - time(b.start);
  function said(o) {
    const size = o.what === 'plant' && o.mwOut != null ? `, ${o.mwTotal ? `${fmt(o.mwOut)} of ${fmt(o.mwTotal)}` : fmt(o.mwOut)} MW out` : '';
    return `${KINDS[o.kind]}${size}, ${o.now ? 'since' : 'from'} ${when(o.start)}${o.kind === 'closed or long-term' ? '' : o.end ? `, until ${when(o.end)}` : ', end not given'}`;
  }
  // plants that we can place and that have a unit out now, one mark each
  function placed(d, now) {
    const by = new Map(); rows(d, now).filter(o => o.what === 'plant' && o.plantRef && Number.isFinite(o.lon) && Number.isFinite(o.lat)).forEach(o => by.set(o.plantRef, [...(by.get(o.plantRef) || []), o]));
    return [...by].map(([id, list]) => ({ id, name: plants[id] || list[0].name || 'Power plant', at: [list[0].lon, list[0].lat], country: list[0].country, list: list.sort(order) })).filter(p => p.list[0].now)
      .map(p => ({ ...p, kind: p.list[0].kind, big: Math.max(0, ...p.list.filter(o => o.now).map(o => o.mwOut || 0)) }));
  }
  // lines between two areas: one entry per border, whichever direction reported it
  function borders(d, now) {
    const by = new Map(); rows(d, now).filter(o => o.what === 'line').forEach(o => { const k = o.zone.split('>').sort().join('>'); by.set(k, [...(by.get(k) || []), o]); });
    return [...by].map(([k, list]) => { const [a, b] = k.split('>'), seen = new Set();   // both directions often carry the same message
      return { key: k, a, b, name: `${zoneName(a)} – ${zoneName(b)}`, list: list.sort(order).filter(o => { const s = [o.name, o.kind, o.start, o.end].join('|'); return !seen.has(s) && seen.add(s); }) }; }).sort((x, y) => x.name.localeCompare(y.name));
  }
  // a country is as good as what was read of its areas: ok, part, old, not read, no source
  function covered(d, now) {
    const good = usable(d, now), R = rows(d, now), B = borders(d, now), all = good && withPlants(d);
    const P = all ? d.coverage.plants : good ? d.coverage.lines.flatMap(l => [l.from, l.to].map(zone => ({ ...l, zone }))) : [];
    return ((outlines || {}).features || []).map(f => { const code = f.properties.code, zones = P.filter(z => countryOf(z.zone).includes(code)), kinds = new Set(zones.map(z => z.status));
      const state = !good ? 'not read' : !zones.length ? 'no source' : kinds.size === 1 ? [...kinds][0] : readIn(zones) == null ? 'not read' : kinds.has('not read') || kinds.has('no source') ? 'part' : 'old';
      const mine = [...new Set(zones.map(z => z.zone))], times = zones.map(z => z.readAt).filter(Boolean).sort();
      const shared = all ? d.unplaced.find(u => (u.country ? u.country === code : mine.includes(u.zone))) : null;
      return { code, name: f.properties.name, state, readAt: times[0] || null, geometry: f.geometry, unplaced: shared ? shared.units : 0, unplacedWith: shared && !shared.country ? countryOf(shared.zone).map(nameOf).join('/') : null,
        list: R.filter(o => o.what === 'plant' && !o.plantRef && mine.includes(o.zone)).sort(order), placed: R.filter(o => o.what === 'plant' && o.plantRef && o.now && mine.includes(o.zone)).length,
        borders: B.filter(b => mine.includes(b.a) || mine.includes(b.b)) }; });
  }
  function summary(d, now) {
    if (!usable(d, now)) return { known: false, line: 'Large outages: we don’t know right now. The file is missing or too old.', more: '', gaps: '' };
    const n = placed(d, now).length, b = borders(d, now).filter(x => x.list.some(o => o.now)).length, C = covered(d, now), names = s => C.filter(c => s.includes(c.state)).map(c => c.name);
    const grey = names(['not read', 'part']), none = names(['no source']), old = names(['old']), late = old.length ? ` Older data: ${old.join(', ')}.` : '';
    const gaps = `${grey.length ? `Not or only partly read: ${grey.join(', ')}. ` : ''}${none.length ? `No source: ${none.join(', ')}. ` : ''}Lines inside a country are not in the data.`;
    const inPlants = readIn(d.coverage.plants), inLines = readIn(d.coverage.lines), noLines = inLines == null ? 'Lines between countries: we don’t know right now' : `No outages reported for lines between countries${inLines}`;
    if (!withPlants(d)) return { known: true, line: b ? `Lines or transformers reported out on ${many(b, 'border', 'borders')} between countries or price areas, as of ${when(d.generatedAt)}.` : `${noLines}${inLines == null ? '' : `, as of ${when(d.generatedAt)}`}.`, more: `See the list, or press a country.${late}`, gaps };
    return { known: true, line: n ? `${many(n, 'large power plant', 'large power plants')} on the map with a unit out, as of ${when(d.generatedAt)}.` : inPlants == null ? 'Large plants: we don’t know right now.' : `No outages reported at the plants we can place${inPlants}, as of ${when(d.generatedAt)}.`,
      more: `${b ? `Lines or transformers reported out on ${many(b, 'border', 'borders')}; see the list.` : noLines + '.'}${inPlants == null ? '' : ' Units without a sure place are counted per country; see the list.'}${late}`, gaps };
  }
  const credit = (all = true) => 'Large outages: ENTSO-E Transparency Platform' + (all ? '; plant positions: Global Energy Monitor (CC BY 4.0)' : '') + (outlines ? '; ' + outlines.credit : '');

  // ---------------------------------------------------------------- the world map's layer (world-map.js calls these)
  const LAYERS = ['large-cover', 'large-gap', 'large-edge', 'large'];
  // the first n messages, each under its heading (a unit, or a border), and how many more there are
  function few(list, n, more = 'more messages') {
    const by = new Map(); list.slice(0, n).forEach(([h, text]) => by.set(h, [...(by.get(h) || []), text]));
    return [...by, ...(list.length > n ? [['And', `${fmt(list.length - n)} ${more}`]] : [])];
  }
  const named = o => (o.name || 'Name not given').replace(/_+$/, '').replace(/ +/g, ' '), told = o => [named(o), said(o)];
  function layer(d, now = Date.now()) {
    const F = (geometry, properties) => ({ type: 'Feature', properties, geometry }), P = placed(d, now), all = !usable(d, now) || withPlants(d), none = c => `no outages reported${c.state === 'part' ? ' in the part that was read' : ''}`;
    const features = covered(d, now).map(({ geometry, ...c }) => { const read = !['not read', 'no source'].includes(c.state), on = c.list.filter(o => o.now), later = c.list.filter(o => !o.now), lines = c.borders.flatMap(b => b.list.map((o, i) => ({ ...o, border: b.name, i }))).sort((a, b) => b.now - a.now || a.i - b.i || order(a, b)).map(o => [`Lines, ${o.border}`, `${named(o)}: ${said(o)}`]);
      const list = [all ? ['Power plants', !read ? WORDS[c.state] : !on.length && !c.placed ? none(c) : c.placed ? 'marks on the map' + (on.length ? ', and the units below' : '') : 'the units below'] : ['Lines to other areas', !read ? WORDS[c.state] : lines.length ? 'the lines below' : none(c)], ['Read', c.readAt ? when(c.readAt) + (c.state === 'part' || c.state === 'old' ? ` (${WORDS[c.state]})` : '') : null],
        ['Units without a sure place', all && read ? (c.unplaced ? `${fmt(c.unplaced)}, now or announced${c.unplacedWith ? `, for ${c.unplacedWith} together` : ''}` : 'none') : null], ...few(on.map(told), 8, 'more about units out now'), ...few(later.map(told), 3, 'more about announced work'), ...few(lines, 5, 'more about lines; see the list under Layers')];
      return F(geometry, { is: 'cover', state: c.state, read: read ? 1 : 0, name: c.name, list: JSON.stringify(list.filter(r => r[1] != null)) }); });
    P.forEach(p => { const on = p.list.filter(o => o.now), later = p.list.filter(o => !o.now);
      features.push(F({ type: 'Point', coordinates: p.at }, { is: 'plant', name: p.name, cut: SHAPE[p.kind], big: p.big, list: JSON.stringify([...few(on.map(told), 10, 'more about units out now'), ...few(later.map(told), 5, 'more about announced work')]) })); });
    return { data: { type: 'FeatureCollection', features }, count: all ? P.length : borders(d, now).filter(b => b.list.some(o => o.now)).length, cuts: d, attribution: credit(all) };
  }
  function image(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d')); return c.getContext('2d').getImageData(0, 0, size, size); }
  const mark = kind => image(48, x => { x.beginPath(); if (kind === 'planned') { x.moveTo(24, 3); x.lineTo(45, 24); x.lineTo(24, 45); x.lineTo(3, 24); x.closePath(); } else if (kind === 'closed') x.rect(9, 9, 30, 30); else x.arc(24, 24, 18, 0, 7);
    x.fillStyle = COLORS[kind]; x.fill(); x.lineWidth = 5; x.strokeStyle = '#06101a'; x.stroke(); });
  const hatch = () => image(16, x => { x.strokeStyle = 'rgba(170,190,208,.45)'; x.lineWidth = 2; [-16, 0, 16].forEach(o => { x.beginPath(); x.moveTo(o - 2, 18); x.lineTo(o + 18, -2); x.stroke(); }); });
  function addLayers(map, source) {
    [...['fault', 'planned', 'closed'].map(k => ['large-' + k, () => mark(k)]), ['large-hatch', hatch]].forEach(([n, f]) => { if (!map.hasImage(n)) map.addImage(n, f(), { pixelRatio: 2 }); });
    const is = (k, ...more) => ['all', ['==', ['get', 'is'], k], ...more], full = ['in', ['get', 'state'], ['literal', ['ok', 'old']]];
    const size = ['+', 0.55, ['*', 0.012, ['min', 40, ['sqrt', ['get', 'big']]]]];   // the largest single unit that is out, never a sum
    map.addLayer({ id: 'large-cover', type: 'fill', source, filter: is('cover', full), paint: { 'fill-color': COLORS.live, 'fill-opacity': 0.1 } });
    map.addLayer({ id: 'large-gap', type: 'fill', source, filter: is('cover', ['!', full]), paint: { 'fill-pattern': 'large-hatch', 'fill-opacity': 0.8 } });
    map.addLayer({ id: 'large-edge', type: 'line', source, filter: is('cover'), paint: { 'line-color': ['case', full, COLORS.live, COLORS.none], 'line-width': 0.8, 'line-opacity': 0.5 } });
    map.addLayer({ id: 'large', type: 'symbol', source, filter: is('plant'), layout: { 'icon-image': ['concat', 'large-', ['get', 'cut']], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['-', 0, ['get', 'big']],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 1, ['*', 0.4, size], 5, size, 10, ['*', 1.5, size]] } });
  }
  function details(p) {
    let list = []; try { list = JSON.parse(p.list); } catch { /* no list */ }
    return p.is === 'plant' ? [...list, ['Note', 'several messages can be about the same unit']] : list;
  }
  const key = (all, none = 'grey = no source, or not read') => (all ? ['fault', 'planned', 'closed'] : []).map((k, i) => `<span class="large-key"><i class="large-${k}"></i>${['fault', 'planned', 'closed or long-term'][i]}</span>`).join('') + `<span class="large-key"><i class="large-live"></i>area we can read</span><span class="large-key"><i class="large-none"></i>${none}</span>`;
  function html(d, now) { const s = summary(d, now); return `<b class="large-line">${esc(s.line)}</b> ${s.known ? `<span class="large-keys">${key(withPlants(d) && readIn(d.coverage.plants) != null)}</span>` : ''}${esc(s.more)} ${esc(s.gaps)}`; }
  // the lists that a map cannot show: lines by border, and units without a sure place by country
  const fold = d => d && d.coverage && !withPlants(d) ? 'Lines between countries' : 'Lines, and units without a place';
  function lists(d, now) {
    if (!usable(d, now)) return '';
    const B = borders(d, now), bad = d.coverage.lines.filter(l => l.status !== 'ok' && l.status !== 'old');
    return `<div class="wm-sub large-lists"><h3>Lines between countries</h3>${B.length ? `<ul>${B.map(b => `<li><b>${esc(b.name)}</b>${b.list.map(o => `<span>${esc(named(o))}: ${esc(said(o))}</span>`).join('')}</li>`).join('')}</ul>` : readIn(d.coverage.lines) == null ? '<p>We don’t know right now.</p>' : `<p>No outages reported${readIn(d.coverage.lines)}.</p>`}
      ${bad.length ? `<p>Not known: ${esc(bad.map(l => `${zoneName(l.from)} – ${zoneName(l.to)}`).join('; '))}.</p>` : ''}<p>The data does not say where a line runs, so lines are not drawn.${readIn(d.coverage.lines) == null ? '' : ' Borders that are not listed have no outages reported, or no source.'}</p>
      ${withPlants(d) ? `<h3>Units without a sure place, now or announced</h3>${d.unplaced.length ? `<ul>${[...d.unplaced].sort((a, b) => b.units - a.units).map(u => `<li>${esc(u.country ? nameOf(u.country) : zoneName(u.zone))}: ${fmt(u.units)}</li>`).join('')}</ul>` : readIn(d.coverage.plants) == null ? '<p>We don’t know right now.</p>' : '<p>None.</p>'}` : ''}</div>`;
  }
  // on a wide screen this key stands under the UK key, however tall that is in the visitor's font, or beside it (and beside the history's key) when there is no room below
  let watch = null;
  function stand(place) {
    const box = place.querySelector('.large-onmap'), cut = place.querySelector('.cut-onmap'), low = place.querySelector('.hist-onmap'); if (!box) return;
    // open credits in a low window can push the history's key up into the UK key: then the UK key stands beside it
    if (cut && getComputedStyle(cut).position === 'fixed') { cut.style.left = ''; const a = cut.getBoundingClientRect(), l = low && low.getBoundingClientRect();
      if (l && l.width && l.top < a.bottom + 4 && l.left < a.right && l.right > a.left) cut.style.left = `${Math.ceil(l.right + 8)}px`; }
    let top = '', left = '';
    if (cut && getComputedStyle(box).position === 'fixed') { const a = cut.getBoundingClientRect(), floor = low ? low.getBoundingClientRect().top : innerHeight - 100, under = box.closest('.nl-under'), from = under ? under.getBoundingClientRect().top : 0;   // it is placed from the edge of the box under the menu
      if (a.bottom + 8 + box.offsetHeight + 8 <= floor) top = `${Math.ceil(a.bottom + 8 - from)}px`; else { const l = low && low.getBoundingClientRect(), side = l && l.top < a.top + box.offsetHeight + 8 ? Math.max(a.right, l.right) : a.right; left = `${Math.ceil(side + 8)}px`; } }   // the history's key can reach as high as this one and be wider
    if (box.style.top !== top) box.style.top = top; if (box.style.left !== left) box.style.left = left;
    if (typeof ResizeObserver !== 'function') return;
    if (!watch) { watch = new ResizeObserver(() => stand(place)); watch.observe(place.parentElement);
      new MutationObserver(() => stand(place)).observe(place, { attributes: true, attributeFilter: ['style'] }); }   // open credits push the history's key up: it moves, but keeps its size
    [box, cut, low].forEach(e => e && watch.observe(e));
  }
  function mapKey(map, on, d, now) {
    const place = map && map.getContainer().querySelector('.maplibregl-ctrl-bottom-left'); if (!place) return;
    let box = place.querySelector('.large-onmap'); if (!on) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.className = 'large-onmap'; place.append(box); }
    const known = usable(d, now), all = known && withPlants(d), n = placed(d, now).length, b = borders(d, now).filter(x => x.list.some(o => o.now)).length;
    const where = known && readIn(all ? d.coverage.plants : d.coverage.lines), none = (all ? 'Large plants: ' : 'Lines between countries: ') + (where == null ? 'we don’t know right now' : 'no outages reported' + where);
    const title = all ? (n ? many(n, 'large plant', 'large plants') + ' with a unit out' : none) : b ? `Lines out on ${many(b, 'border', 'borders')}` : none;
    box.innerHTML = known ? `<b>${title}</b>${key(all && where != null, 'grey = not known')}` : '<b>Large outages: we don’t know right now</b><span class="large-key"><i class="large-none"></i>grey = not known</span>';
    stand(place); requestAnimationFrame(() => stand(place));      // again when the other keys have taken their place
  }
  if (typeof document !== 'undefined') { const s = document.createElement('style');
    s.textContent = `.large-key{display:inline-block;margin-right:12px;white-space:nowrap}.large-key i{display:inline-block;width:10px;height:10px;margin-right:5px;vertical-align:-1px;box-sizing:border-box;border:1px solid #06101a}.large-key .large-fault{background:${COLORS.fault};border-radius:50%}.large-key .large-planned{background:${COLORS.planned};transform:rotate(45deg) scale(.85)}.large-key .large-closed{background:${COLORS.closed}}.large-key .large-live{background:${COLORS.live}44;border-color:${COLORS.live}}.large-key .large-none{background:repeating-linear-gradient(135deg,${COLORS.none} 0 1.5px,transparent 1.5px 4px);border-color:${COLORS.none}}
.large-line{display:block;font-size:1.12em;color:#eaf3ff}.large-keys{display:block;margin:3px 0}.large-lists h3{margin:8px 0 4px;font-size:13px}.large-lists ul{margin:0;padding:0;list-style:none}.large-lists li{margin:0 0 6px}.large-lists li span{display:block}.large-lists p{margin:4px 0}
.wm-info dt.wm-wide,.wm-info dd.wm-wide{grid-column:1/-1}.wm-info dt.wm-wide{margin-top:7px;color:#eaf3ff;font-weight:600}.wm-info dd.wm-wide{overflow-wrap:break-word}
.large-onmap{clear:both;margin:6px 0 0 10px;padding:6px 9px;width:max-content;max-width:190px;border-radius:9px;background:rgba(9,20,31,.88);color:#dbe7f1;font:12px/1.55 system-ui,sans-serif;pointer-events:none}.large-onmap b,.large-onmap .large-key{display:block;margin:0}@media (min-width:761px){.large-onmap{position:fixed;top:66px;left:384px;margin:0}}`;
    document.head.append(s); }
  const api = { URL, COLORS, KINDS, LAYERS, MAX_AGE, usable, load, rows, placed, borders, covered, summary, credit, layer, addLayers, details, when, key, html, lists, fold, mapKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NordlLargeOutages = api;
})(typeof window === 'undefined' ? globalThis : window);
