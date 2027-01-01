// Power outages now: reads the file that scripts/power_outages.py makes every 15 minutes, for the overview map and the world map.
// The file says itself how long it is good (goodUntil). After that, or when it cannot be read, nothing is known:
// a page must then say so, and never show old power cuts or "no power cuts". The same goes for an area without a live source.
(function (root) {
  'use strict';
  const URL = 'https://raw.githubusercontent.com/LordOftheIdiot5/energy/live-outages/outages-live-v1.json', AREAS = 'data/world-map/uk-grid-areas-v1.json', NORWAY = 'data/world-map/no-live-outage-areas-v1.json', FINLAND = 'data/world-map/fi-live-outage-area-v1.json';
  const COLORS = { fault: '#ff3b30', planned: '#ffb703', live: '#3ddbb0', none: '#8fa3b5' };
  const KINDS = { fault: 'Fault', planned: 'Planned work' };
  const NOT = { none: 'No live source here', unknown: 'We don’t know right now' };
  const time = t => typeof t === 'string' ? Date.parse(t) : NaN;
  const fmt = n => n.toLocaleString('en-GB');
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join('; ') + '; and ' + a[a.length - 1];
  const when = t => { const s = new Date(time(t)); return isNaN(s) ? null : s.toUTCString().slice(5, 11) + ', ' + s.toUTCString().slice(17, 22) + ' UTC'; };
  const clock = d => new Date(time(d.generatedAt)).toISOString().slice(11, 16) + ' UTC';
  let areas = null, norge = null, suomi = null;   // the grid companies' areas, read once

  // still good? A file from the future means that this device's clock is wrong, so nothing can be said either.
  function usable(d, now = Date.now()) {
    if (!d || d.schemaVersion !== 1 || !Array.isArray(d.sources) || !Array.isArray(d.outages) || !Array.isArray(d.notRead)) return false;
    return now < time(d.goodUntil) && time(d.generatedAt) < now + 10 * 60e3 && d.sources.some(s => s.status === 'ok');
  }
  async function load(get) {
    const read = u => Promise.resolve().then(() => get(u)).catch(() => null);
    const [d, a, n, f] = await Promise.all([read(URL), areas || read(AREAS), norge || read(NORWAY), suomi || read(FINLAND)]);
    if (a && Array.isArray(a.features)) areas = a; if (n && Array.isArray(n.features)) norge = n; if (f && Array.isArray(f.features)) suomi = f;
    return d;
  }
  // Norway: the companies we read, by municipality only, so there is no point on the map. A company that is not ok is not known, which is not the same as no power cuts
  const NO = [['tensio', 'Tensio'], ['elvia', 'Elvia'], ['arva', 'Arva'], ['linja', 'Linja']];
  const fresh = (p, now) => !!p && p.status === 'ok' && now_(now) - time(p.readAt) < 2 * 3600e3;
  function norway(d, now) { return usable(d, now) ? [d.norway, ...(Array.isArray(d.norwayMore) ? d.norwayMore : [])].filter(n => fresh(n, now) && Array.isArray(n.now) && Array.isArray(n.planned)) : []; }
  const now_ = now => now == null ? Date.now() : now;
  const cutWords = (o, now) => `${o.municipality || 'Municipality not given'}: ${KINDS[o.kind].toLowerCase()}, ${when(o.start)} to ${when(o.expectedEnd) || 'an end not given'}${time(o.expectedEnd) < now_(now) ? ' (that time has passed)' : ''}. ${o.few ? 'Fewer than 5 customers' : o.customers > 0 ? `${fmt(o.customers)} customer${o.customers === 1 ? '' : 's'}` : 'Number of customers not given'}. ${o.cause ? 'Cause: ' + o.cause : 'Cause not given'}.`;
  const least = a => { const n = a.reduce((t, o) => t + (o.customers || 0), 0); return n ? `, ${a.every(o => o.customers > 0) ? '' : 'at least '}${fmt(n)} customer${n === 1 ? '' : 's'}` : ''; };
  // what can be said of Norway in words: { known, line, now, planned, silent, rest }
  function norwayWords(d, now) {
    const N = norway(d, now), rest = 'The rest of Norway: no source yet.', silent = NO.filter(([id]) => !N.some(n => n.id === id)).map(([, name]) => name);
    if (!N.length) return { known: false, line: 'Norway: we don’t know right now. There is no new reading.', now: [], planned: [], silent: '', rest };
    const all = k => N.flatMap(n => n[k].map(o => ({ ...o, company: n.name }))).sort((a, b) => k === 'now' ? (b.customers || 0) - (a.customers || 0) : time(a.start) - time(b.start)), cuts = all('now'), c = cuts.length, say = o => cutWords(o, now) + ` ${o.company}.`;
    return { known: true, line: `Norway: ${c ? `${fmt(c)} power cut${c === 1 ? '' : 's'}${least(cuts)}` : 'no power cuts reported'} in the area${N.length === 1 ? '' : 's'} of ${list(N.map(n => n.name)).replace(/;/g, ',').replace(', and', ' and')}, read ${when(N[0].readAt)}.`,
      now: cuts.map(say), planned: all('planned').map(say), silent: silent.length ? `Not known right now: ${list(silent)}. ` : '', rest };
  }
  // Finland: the customers without power in each municipality, from the grid companies' common map. Companies that did not answer that map are named
  function finland(d, now) { const f = usable(d, now) && d.finland; return fresh(f, now) && Array.isArray(f.areas) && Array.isArray(f.notAnswering) ? f : null; }
  const KIND_FI = { fault: 'fault', planned: 'planned work', both: 'faults and planned work' };
  function finlandWords(d, now) {
    const f = finland(d, now); if (!f) return { known: false, line: usable(d, now) && !d.finland ? 'Finland: we don’t know. No live source yet.' : 'Finland: we don’t know right now. There is no new reading.', first: [], later: [], silent: '' };
    const c = f.areas.length, words = f.areas.map(o => `${o.municipality || 'Municipality not given'}: ${o.few ? 'fewer than 5' : fmt(o.customers)} customers, ${KIND_FI[o.kind]}.`);
    return { known: true, line: `Finland: ${c ? `power cuts in ${fmt(c)} municipalit${c === 1 ? 'y' : 'ies'}${least(f.areas)}` : 'no power cuts reported'}, as of ${when(f.asOf)}.`, first: words.slice(0, 5), later: words.slice(5),
      silent: f.notAnswering.length ? `Not known, because these companies did not answer: ${f.notAnswering.join(', ')}.` : '' };
  }
  // Portugal: only the planned cuts of E-REDES, by municipality. The cuts happening now are not published, and that is always said
  const lisbon = t => new Date(time(t)).toLocaleString('en-GB', { timeZone: 'Europe/Lisbon', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function portugalWords(d, now) {
    const p = usable(d, now) && d.portugal, t = now_(now), rest = 'Portugal’s power cuts happening now: no source yet.';
    if (!p || p.status !== 'ok' || !Array.isArray(p.planned) || !(t - time(p.readAt) < 2 * 3600e3)) return { known: false, line: 'Portugal, mainland (E-REDES): we don’t know right now which power cuts are planned.', first: [], later: [], rest };
    const c = p.planned.filter(o => time(o.expectedEnd) > t), places = new Set(c.map(o => o.municipality)).size;
    const words = c.map(o => `${o.municipality || 'Municipality not given'}: ${lisbon(o.start)} to ${lisbon(o.expectedEnd)}${time(o.start) <= t ? ' (planned to be off now)' : ''}`);
    return { known: true, line: `Portugal, mainland (E-REDES): ${c.length ? `${fmt(c.length)} planned power cut${c.length === 1 ? '' : 's'} in ${fmt(places)} municipalit${places === 1 ? 'y' : 'ies'}` : 'no planned power cuts listed'}.`, first: words.slice(0, 5), later: words.slice(5), rest };
  }
  // the power cuts of the companies that answered, with a rough point on the map
  function rows(d, now) {
    if (!usable(d, now)) return [];
    const S = Object.fromEntries(d.sources.filter(s => s.status === 'ok').map(s => [s.id, s]));
    return d.outages.filter(o => S[o.source] && KINDS[o.kind]).map(o => ({ kind: o.kind, name: KINDS[o.kind], place: o.place, customers: o.customers > 0 ? o.customers : null, start: o.start, end: o.expectedEnd,
      rough: o.precision === 'region', source: o.source, company: S[o.source].name, credit: S[o.source].credit, asOf: S[o.source].asOf,
      at: Number.isFinite(o.lon) && Number.isFinite(o.lat) && Math.abs(o.lon) <= 180 && Math.abs(o.lat) <= 90 ? [o.lon, o.lat] : null }));
  }
  // each company's area: live (its feed answered), none (no live source) or unknown (it should answer, but did not)
  function covered(d, now) {
    const good = usable(d, now), S = good ? Object.fromEntries(d.sources.map(s => [s.id, s])) : {}, R = rows(d, now);
    const N = norway(d, now), no = ((norge || {}).features || []).map(f => { const p = f.properties, n = N.find(x => x.id === p.source);
      return { ...p, state: !p.source ? 'none' : n ? 'live' : 'unknown', asOf: n ? n.readAt : null, cuts: n ? n.now.length : null, list: n ? [...n.now, ...n.planned].map(o => cutWords(o, now)).join(' ') : '',
        credit: p.source ? `Source: ${p.company}. We found no licence text` : '', geometry: f.geometry }; });
    const F = finland(d, now), W = finlandWords(d, now), fi = ((suomi || {}).features || []).map(f => ({ ...f.properties, state: F ? 'live' : 'unknown', asOf: F ? F.asOf : null, cuts: F ? F.areas.length : null,
      said: F ? (F.areas.length ? `in ${fmt(F.areas.length)} municipalit${F.areas.length === 1 ? 'y' : 'ies'}` : 'none reported') : '', list: [...W.first, ...W.later].join(' '), why: W.silent, credit: 'Source: Energiateollisuus, Sähkökatkokartta. We found no licence text', geometry: f.geometry }));
    return ((areas || {}).features || []).map(f => { const p = f.properties, s = S[p.source], state = !p.source ? 'none' : s && s.status === 'ok' ? 'live' : 'unknown';
      return { ...p, state, asOf: state === 'live' ? s.asOf : null, cuts: state === 'live' ? R.filter(o => o.source === p.source).length : null, geometry: f.geometry }; }).concat(no, fi);
  }
  // what can be said in words: { known, line, more, gaps }
  function summary(d, now) {
    if (!usable(d, now)) return { known: false, line: 'Power outages: we don’t know right now. The live file is missing or too old.', more: '', gaps: '' };
    const all = rows(d, now), planned = all.filter(o => o.kind === 'planned').length, people = all.reduce((n, o) => n + (o.customers || 0), 0), silent = all.filter(o => o.customers == null).length, off = all.filter(o => !o.at).length;
    const line = all.length ? `${fmt(all.length)} power cut${all.length === 1 ? '' : 's'} in the UK areas we can read${people ? `, at least ${fmt(people)} customer${people === 1 ? '' : 's'}` : ''}, as of ${clock(d)}.` : `No power cuts reported in the UK areas we can read, as of ${clock(d)}.`;
    const more = [planned ? `${fmt(planned)} ${planned === 1 ? 'is' : 'are'} planned work.` : '', silent ? `${fmt(silent)} ${silent === 1 ? 'has' : 'have'} no number of customers yet.` : '', off ? `${fmt(off)} ${off === 1 ? 'has' : 'have'} no position, so ${off === 1 ? 'it is' : 'they are'} not on the map.` : ''].filter(Boolean).join(' ');
    const failed = d.sources.filter(s => s.status !== 'ok' && s.country === 'GB').map(s => s.area), none = d.notRead.filter(s => s.country === 'GB').map(s => s.area);
    return { known: true, line, more, gaps: (failed.length ? `Not known right now: ${list(failed)}. ` : '') + `No live source here: ${list([...none, `everywhere outside the UK${d.finland ? ', Norway and Finland' : ' and Norway'}`])}.` };
  }
  const credit = d => 'Power outages: ' + [...((d && d.sources) || []).map(s => s.credit), ...(d && d.norway ? ['Norway: ' + [d.norway, ...(d.norwayMore || [])].map(n => n.credit).join(', ') + ' (we found no licence text)'] : []), ...(d && d.finland ? ['Finland: ' + d.finland.credit + ' (we found no licence text)'] : []), ...(d && d.portugal ? ['Portugal: ' + d.portugal.credit] : []), ...(areas ? [areas.credit] : []), ...(norge ? [norge.credit] : []), ...(suomi ? [suomi.credit] : [])].join('; ');

  // ---------------------------------------------------------------- the world map's layer (world-map.js calls these)
  const LAYERS = ['outages-cover', 'outages-gap', 'outages-edge', 'outages-area', 'outages-round', 'outages'];
  function ring([lon, lat], km) {   // the points are rounded, so close up a circle shows how rough the place is
    const c = []; for (let i = 0; i <= 40; i++) { const a = i / 20 * Math.PI; c.push([lon + km / (111.32 * Math.cos(lat * Math.PI / 180)) * Math.cos(a), lat + km / 110.6 * Math.sin(a)]); }
    return { type: 'Polygon', coordinates: [c] };
  }
  function layer(d, now = Date.now()) {
    const R = rows(d, now), F = (geometry, properties) => ({ type: 'Feature', properties, geometry }), features = [];
    covered(d, now).forEach(({ geometry, ...p }) => features.push(F(geometry, { ...p, is: 'cover', name: p.company, asOf: when(p.asOf) })));
    R.filter(o => o.at).forEach(o => { const p = { is: 'cut', name: o.name, cut: o.kind, customers: o.customers, place: o.place, start: when(o.start), end: when(o.end), late: time(o.end) < now ? 1 : 0, rough: o.rough ? 1 : 0, company: o.company, credit: o.credit, asOf: when(o.asOf) };
      features.push(F(ring(o.at, o.rough ? 8 : 1), { ...p, is: 'round' }), F({ type: 'Point', coordinates: o.at }, p)); });
    return { data: { type: 'FeatureCollection', features }, count: R.length, cuts: d, attribution: credit(d) };
  }
  function image(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d')); return c.getContext('2d').getImageData(0, 0, size, size); }
  const mark = kind => image(48, x => { x.beginPath(); if (kind === 'planned') { x.moveTo(24, 3); x.lineTo(45, 24); x.lineTo(24, 45); x.lineTo(3, 24); x.closePath(); } else x.arc(24, 24, 18, 0, 7);
    x.fillStyle = COLORS[kind]; x.fill(); x.lineWidth = 4; x.strokeStyle = '#ffffff'; x.stroke(); });
  const hatch = () => image(16, x => { x.strokeStyle = 'rgba(170,190,208,.5)'; x.lineWidth = 2; [-16, 0, 16].forEach(o => { x.beginPath(); x.moveTo(o - 2, 18); x.lineTo(o + 18, -2); x.stroke(); }); });
  function addLayers(map, source) {
    [['cut-fault', () => mark('fault')], ['cut-planned', () => mark('planned')], ['cut-hatch', hatch]].forEach(([n, f]) => { if (!map.hasImage(n)) map.addImage(n, f(), { pixelRatio: 2 }); });
    const is = (k, ...more) => ['all', ['==', ['get', 'is'], k], ...more], live = ['==', ['get', 'state'], 'live'], color = ['match', ['get', 'cut'], 'planned', COLORS.planned, COLORS.fault];
    const size = ['+', 0.42, ['*', 0.011, ['min', 60, ['sqrt', ['coalesce', ['get', 'customers'], 1]]]]];   // 100 customers = 10, 3,600 and more = 60
    map.addLayer({ id: 'outages-cover', type: 'fill', source, filter: is('cover', live), paint: { 'fill-color': COLORS.live, 'fill-opacity': 0.13 } });
    map.addLayer({ id: 'outages-gap', type: 'fill', source, filter: is('cover', ['!', live]), paint: { 'fill-pattern': 'cut-hatch', 'fill-opacity': 0.8 } });
    map.addLayer({ id: 'outages-edge', type: 'line', source, filter: is('cover'), paint: { 'line-color': ['case', live, COLORS.live, COLORS.none], 'line-width': 1, 'line-opacity': 0.55 } });
    map.addLayer({ id: 'outages-area', type: 'fill', source, minzoom: 7, filter: is('round'), paint: { 'fill-color': color, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 9.5, 0.28] } });
    map.addLayer({ id: 'outages-round', type: 'line', source, minzoom: 7, filter: is('round'), paint: { 'line-color': color, 'line-width': 1.6, 'line-dasharray': [3, 2], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 9.5, 0.95] } });
    // the mark itself fades out close up: only the rough area stays
    map.addLayer({ id: 'outages', type: 'symbol', source, maxzoom: 11.5, filter: is('cut'), layout: { 'icon-image': ['match', ['get', 'cut'], 'planned', 'cut-planned', 'cut-fault'], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 1, ['*', 0.45, size], 5, size, 10, ['*', 1.5, size]] }, paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 9.5, 1, 11.5, 0] } });
  }
  const people = n => n != null ? fmt(n) : 'not counted yet';
  // the details of one power cut, or of a company's area
  function details(p) {
    if (p.is === 'cover') return [['Power outages', p.state === 'live' ? p.said || (p.cuts ? `${fmt(p.cuts)} reported by this company` : 'none reported by this company') : NOT[p.state]], ['Area', p.area], ...(p.list ? [['Now and planned', p.list]] : []), ...(p.why ? [[p.state === 'live' ? 'Gaps' : 'Why grey', p.why]] : []), [p.credit ? 'Read' : 'Company data from', p.asOf], ...(p.credit ? [['Place', 'by municipality only, to protect the homes affected'], ['Credit', p.credit]] : []), ['Border', 'simplified, small islands left out']];
    return [['Customers without power', people(p.customers)], ['Postcode', p.place], ['Since', p.start || 'not given'], [p.late ? 'Was expected back' : 'Expected back', p.end || 'not given'],
      ['Grid company', p.company], ['Company data from', p.asOf], ['Credit', p.credit], ['Position', p.rough ? 'very rough (within about 8 km), to protect the few homes affected' : 'rough (within about 1 km)']];
  }
  // the key: shape and words, not only colour
  const key = (none = 'grey = no live source, or not known') => `<span class="cut-key"><i class="cut-fault"></i>fault</span><span class="cut-key"><i class="cut-planned"></i>planned work</span><span class="cut-key"><i class="cut-live"></i>area we can read</span><span class="cut-key"><i class="cut-none"></i>${none}</span>`;
  if (typeof document !== 'undefined') { const s = document.createElement('style');
    s.textContent = `.cut-line{display:block;font-size:1.12em;color:inherit}.cut-keys{display:block;margin:3px 0}.cut-no{display:block;margin-top:10px}.cut-list{margin:2px 0 6px;padding-left:18px}.cut-onmap{clear:both;margin:0 0 6px 10px;padding:6px 9px;width:max-content;max-width:190px;border-radius:9px;background:rgba(9,20,31,.88);color:#dbe7f1;font:12px/1.55 system-ui,sans-serif;pointer-events:none}.cut-onmap b,.cut-onmap .cut-key{display:block;margin:0}@media (min-width:761px){.cut-onmap{position:fixed;top:66px;left:384px;margin:0}}.cut-key{display:inline-block;margin-right:12px;white-space:nowrap}.cut-key i{display:inline-block;width:10px;height:10px;margin-right:5px;vertical-align:-1px;box-sizing:border-box}.cut-fault{background:${COLORS.fault};border-radius:50%;border:1px solid #fff}.cut-planned{background:${COLORS.planned};transform:rotate(45deg) scale(.85);border:1px solid #fff}.cut-live{background:${COLORS.live}44;border:1px solid ${COLORS.live}}.cut-none{background:repeating-linear-gradient(135deg,${COLORS.none} 0 1.5px,transparent 1.5px 4px);border:1px solid ${COLORS.none}}`;
    document.head.append(s); }
  const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
  // the same words for both maps: the key, what is known, and what is not
  function html(d, now) { const s = summary(d, now); return `<b class="cut-line">${esc(s.line)}</b> ${s.known ? `<span class="cut-keys">${key()}</span>` : ''}${esc(s.more)} ${esc(s.gaps)}${norwayHtml(d, now)}${finlandHtml(d, now)}${portugalHtml(d, now)}`; }
  const ul = a => a.length ? `<ul class="cut-list">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '', fold = (words, a) => a.length ? `<details><summary>${words}</summary>${ul(a)}</details>` : '';
  const source = (url, name) => `<a href="${url}" rel="noopener">${name}</a>`;
  function norwayHtml(d, now) {
    const w = norwayWords(d, now);
    return `<span class="cut-no"><b class="cut-line">${esc(w.line)}</b>${ul(w.now.slice(0, 5))}${fold(`${fmt(w.now.length - 5)} more`, w.now.slice(5))}${fold(`${fmt(w.planned.length)} planned power cut${w.planned.length === 1 ? '' : 's'}`, w.planned)}${w.known && !w.planned.length ? ' No planned work is listed.' : ''} ${esc(w.silent)}${esc(w.rest)} Sources: ${source('https://www.tensio.no/no/kunde/strombruddskart', 'Tensio')}, ${source('https://www.elvia.no/strombrudd', 'Elvia')}, ${source('https://tromskraftnett.maps.arcgis.com/apps/dashboards/ae2f8bca1516412580d76b3939401e46', 'Arva')} and ${source('https://www.linja.no/straumbrot', 'Linja')}. We found no licence text.</span>`;
  }
  function finlandHtml(d, now) {
    const w = finlandWords(d, now); if (usable(d, now) && !d.finland) return `<span class="cut-no cut-fi"><b class="cut-line">${esc(w.line)}</b> Finland’s own map: ${source('https://sahkokatkokartta.fi/', 'Sähkökatkokartta')}.</span>`;
    return `<span class="cut-no cut-fi"><b class="cut-line">${esc(w.line)}</b>${ul(w.first)}${fold(`${fmt(w.later.length)} more`, w.later)}${w.silent ? fold('Companies that did not answer', [w.silent]) : ''} Source: ${source('https://sahkokatkokartta.fi/', 'Energiateollisuus, Sähkökatkokartta')}. We found no licence text.</span>`;
  }
  function portugalHtml(d, now) {
    const w = portugalWords(d, now);
    return `<span class="cut-no cut-pt"><b class="cut-line">${esc(w.line)}</b>${w.first.length ? '<span class="cut-keys">Next, in Portuguese time:</span>' : ''}${ul(w.first)}${w.later.length ? `<details><summary>${fmt(w.later.length)} more</summary>${ul(w.later)}</details>` : ''}${w.known ? 'The number of customers is not given. ' : ''}${esc(w.rest)} Source: <a href="https://e-redes.opendatasoft.com/explore/dataset/network-scheduling-work/" rel="noopener">E-REDES Open Data Portal</a>, <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener">CC BY 4.0</a>.</span>`;
  }
  // the short key that lies on the world map itself, so that grey areas are explained also when the list of layers is closed
  function mapKey(map, on, d, now) {
    const place = map && map.getContainer().querySelector('.maplibregl-ctrl-bottom-left'); if (!place) return;
    let box = place.querySelector('.cut-onmap'); if (!on) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.className = 'cut-onmap'; place.prepend(box); }
    const known = usable(d, now), n = rows(d, now).length, N = norway(d, now), c = N.reduce((t, x) => t + x.now.length, 0), F = finland(d, now);
    const more = (N.length ? `<span class="cut-key">Norway, ${N.length} compan${N.length === 1 ? 'y' : 'ies'}: ${c ? fmt(c) : 'none reported'}</span>` : '') + (F ? `<span class="cut-key">Finland: ${F.areas.length ? `in ${fmt(F.areas.length)} municipalit${F.areas.length === 1 ? 'y' : 'ies'}` : 'none reported'}</span>` : '');
    box.innerHTML = known ? `<b>UK: ${n ? `${fmt(n)} power cut${n === 1 ? '' : 's'}` : 'no power cuts reported'}, ${clock(d)}</b>${more}${key('grey = not known')}` : `<b>Power outages: we don’t know right now</b><span class="cut-key"><i class="cut-none"></i>grey = not known</span>`;
  }
  const api = { URL, norway, norwayWords, finlandWords, portugalWords, COLORS, KINDS, NOT, LAYERS, usable, load, rows, covered, summary, credit, layer, addLayers, details, people, when, key, html, mapKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NordlOutages = api;
})(typeof window === 'undefined' ? globalThis : window);
