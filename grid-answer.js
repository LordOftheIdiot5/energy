/* The Generation & flows page, answer first: what a country makes its power from now, whether it sends out or takes in, and to or from
 * whom; then figures that belong to it; then the proof, folded. Same pattern as the Prices page (prices-answer.js).
 * What a country makes and uses follows the one rule of generation-now.js, like the Overview and the power map.
 * Data: data/energy.json (event "energy:snapshot"; Statnett: the Nordic and Baltic countries), data/europe-grid-v1.json (Energy-Charts, and
 * ENTSO-E for countries it is behind for) and data/gb-fuel-mix-v1.json (Elexon). Measured, estimated and not known stay apart and are
 * never added together. The functions at the top draw nothing, so node can test them. */
(function (g) {
  'use strict';
  const RULE = typeof module === 'object' && module.exports ? require('./generation-now.js') : g.NordlGeneration;
  const C = { AT: ['Austria', 'Vienna'], BE: ['Belgium', 'Brussels'], BA: ['Bosnia and Herzegovina', 'Sarajevo'], BG: ['Bulgaria', 'Sofia'], HR: ['Croatia', 'Zagreb'], CZ: ['Czechia', 'Prague'], DK: ['Denmark', 'Copenhagen'],
    EE: ['Estonia', 'Tallinn'], FI: ['Finland', 'Helsinki'], FR: ['France', 'Paris'], DE: ['Germany', 'Berlin'], GB: ['Great Britain', 'London'], GR: ['Greece', 'Athens'], HU: ['Hungary', 'Budapest'], IE: ['Ireland', 'Dublin'],
    IT: ['Italy', 'Rome'], LV: ['Latvia', 'Riga'], LT: ['Lithuania', 'Vilnius'], LU: ['Luxembourg', 'Luxembourg'], ME: ['Montenegro', 'Podgorica'], NL: ['Netherlands', 'Amsterdam'], MK: ['North Macedonia', 'Skopje'],
    NO: ['Norway', 'Oslo'], PL: ['Poland', 'Warsaw'], PT: ['Portugal', 'Lisbon'], RO: ['Romania', 'Bucharest'], RS: ['Serbia', 'Belgrade'], SK: ['Slovakia', 'Bratislava'], SI: ['Slovenia', 'Ljubljana'], ES: ['Spain', 'Madrid'],
    SE: ['Sweden', 'Stockholm'], CH: ['Switzerland', 'Zurich'] };
  const MORE = { AL: 'Albania', MA: 'Morocco', MD: 'Moldova', MT: 'Malta', RU: 'Russia', TR: 'Turkey', UA: 'Ukraine', XK: 'Kosovo' };   // neighbours we have no page for
  const nameOf = k => (C[k] || [MORE[k] || k])[0], the = k => (k === 'NL' ? 'the ' : '') + nameOf(k), tzOf = k => 'Europe/' + C[k][1];
  const FUEL = { hydro: 'water', wind: 'wind', solar: 'sun', nuclear: 'nuclear', gas: 'gas', coal: 'coal', oil: 'oil', biomass: 'biomass and waste', thermal: 'heat plants of unknown fuel', other: 'other sources' };
  /* How far "used minus made" lies from the net import Energy-Charts reports, in % of use: nine of ten hours are within this. Worked out from
     15 copies of our file, 20-24 December 2026, 65-94 hours each (Montenegro 18, North Macedonia 25). A gap smaller than this, or than 5 %, says
     nothing about the direction. Set on one half of the hours and tried on the other, the rule named a direction 765 times and was wrong 3 times.
     Norway is not here: its figures there miss a large part of the production. */
  const ERR = { DE: 9, FR: 5, ES: 11, IT: 24, RS: 17, BA: 23, LU: 6, PL: 8, NL: 11, BE: 21, AT: 13, CH: 19, CZ: 11, SE: 8, FI: 5, PT: 33, GR: 9, RO: 6, HU: 5, BG: 36, SK: 5, SI: 5, HR: 5, EE: 20, LV: 13, LT: 11, MK: 5, IE: 22, ME: 5 };
  const HOUR = 3600e3, FRESH = 2 * HOUR, REPORT = 7 * HOUR;   // the site's two limits: age notes and "now" at 2 hours, a country counts as reporting for 7
  const num = v => typeof v === 'number' && isFinite(v), sum = a => a.reduce((x, y) => x + y, 0), mean = a => (a.length ? sum(a) / a.length : null), time = t => (typeof t === 'string' ? Date.parse(t) : NaN);
  const STATNETT = 'https://driftsdata.statnett.no/', CHARTS = 'https://energy-charts.info/', ENTSOE = 'https://transparency.entsoe.eu/', ELEXON = 'https://bmrs.elexon.co.uk/generation-by-fuel-type';

  // sources by size: [{ g, mw, share }]; wind on land and at sea are one
  function parts(mix) {
    const m = {}; Object.entries(mix || {}).forEach(([k, v]) => { if (num(v) && v > 0) { const f = /^wind/.test(k) ? 'wind' : FUEL[k] ? k : 'other'; m[f] = (m[f] || 0) + v; } });
    const all = sum(Object.values(m)); return Object.entries(m).map(([k, mw]) => ({ g: k, mw, share: mw / all * 100 })).sort((a, b) => b.mw - a.mw);
  }
  // What a country makes and uses: { t, end, mix, made, used, src, url }. First the figure every page shows (generation-now.js); when that is older
  // than this page allows, Statnett's own reading of the Nordic and Baltic countries, which is newer while the others are hours behind.
  const LINK = { Statnett: STATNETT, Energinet: 'https://www.energidataservice.dk/tso-electricity/PowerSystemRightNow', 'Energy-Charts': CHARTS, 'ENTSO-E': ENTSOE, Elexon: ELEXON };
  function readings(d, eg, gb, k, now) {
    const out = [], add = (t, len, mix, used, name, src, kind, first) => { const p = parts(mix), made = sum(p.map(x => x.mw)); if (isFinite(t) && made > 0) out.push({ t, end: t + len, mix: p, made, used: num(used) && used > 0 ? used : null, usedKind: kind || 'measured', first: !!first, src, url: LINK[name] }); };
    const f = RULE.newest(eg, d, gb, now)[k], c = f && ((eg && eg.backup && eg.backup.countries || {})[k] || (eg && eg.countries || {})[k]);
    if (f) add(time(f.time), f.provider === 'Elexon' ? 1800e3 : /^(Energy-Charts|ENTSO-E)$/.test(f.provider) ? (c.intervalMinutes || 60) * 60e3 : 0, f.mix, f.loadMw, f.provider, f.src, f.loadKind, f.first);
    const s = d && d.grid, m = s && s.byCountry && s.byCountry[k], name = k === 'DK' ? 'Energinet' : 'Statnett';
    const u = RULE.use(s, k);
    if (m && (k !== 'DK' || s.denmark)) add(time((s.since || {})[k] || s.checkedAt), 0, Object.fromEntries(Object.entries(m).filter(([x]) => x !== 'consumption')), u.mw, name, name, u.kind);
    return out;
  }
  const CABLE = { INTFR: 'FR', INTIFA2: 'FR', INTELEC: 'FR', INTIRL: 'IE', INTEW: 'IE', INTGRNL: 'IE', INTNED: 'NL', INTNEM: 'BE', INTNSL: 'NO', INTVKL: 'DK' };
  /* The neighbours each country has a line or cable to. Statnett writes exactly 0 for the four Norwegian sea cables all the time (every reading of
     26-27 Dec 2026, while ENTSO-E measured 1.2 GW from Germany), and zeros are not in our file. So a neighbour that is not in Statnett's reading is
     not known, never zero, and the country gets no total from it. */
  const TO = { NO: ['SE', 'FI', 'DK', 'DE', 'NL', 'GB'], SE: ['NO', 'FI', 'DK', 'DE', 'PL', 'LT'], FI: ['SE', 'NO', 'EE'], DK: ['NO', 'SE', 'DE', 'NL', 'GB'], EE: ['FI', 'LV'], LV: ['EE', 'LT'], LT: ['LV', 'SE', 'PL'] };
  // Every reading of the borders: { t, end, net (positive = takes in; null = not known), nb: [{ k, mw }], unsure: [{ k, mw }], src, url }
  function borders(d, eg, gb, k) {
    const out = [], s = d && d.grid, land = z => (z === 'EN' ? 'GB' : String(z).replace(/\d+$/, '')), list = o => Object.entries(o).filter(([, mw]) => Math.abs(mw) >= .5).map(([c, mw]) => ({ k: c, mw })).sort((a, b) => Math.abs(b.mw) - Math.abs(a.mw));
    if (s && s.byCountry && s.byCountry[k] && Array.isArray(s.flows) && s.flows.length) {
      const by = {}; s.flows.forEach(f => { const a = land(f.from), b = land(f.to); if (a === b || !num(f.mw)) return; if (b === k) by[a] = (by[a] || 0) + f.mw; if (a === k) by[b] = (by[b] || 0) - f.mw; });
      const unsure = (s.flowsUnconfirmed || []).map(f => [(f.areas || []).map(land), f.mw]).filter(([a]) => a.includes(k) && a[0] !== a[1]).map(([a, mw]) => ({ k: a.find(x => x !== k), mw })), t = time(s.checkedAt), nb = list(by), gone = (TO[k] || []).filter(c => by[c] == null && !unsure.some(u => u.k === c));
      if (isFinite(t) && (nb.length || unsure.length)) out.push({ t, end: t, net: unsure.length || gone.length ? null : sum(nb.map(x => x.mw)), nb, unsure, gone, src: 'Statnett', url: STATNETT });
    }
    const f = RULE.flows(eg)[k], L = f && f.latest, gone = f && f.missing || [];   // gone: borders the source has no figure for; the net is then not known
    if (L && (num(L.netImportMw) || gone.length)) { const code = Object.fromEntries((f.neighbours || []).map(n => [n.id, n.code])), by = {}; Object.entries(L.byNeighbourMw || {}).forEach(([n, mw]) => { if (num(mw)) by[code[n] || n] = mw; });
      const t = time(L.timeUtc); out.push({ t, end: t + (f.intervalMinutes || 60) * 60e3, net: num(L.netImportMw) ? L.netImportMw : null, nb: list(by), unsure: [], gone, src: f.source ? f.source + (f.area ? ', ' + f.area : '') : 'Energy-Charts', url: f.source ? ENTSOE : CHARTS }); }
    const c = eg && eg.countries && eg.countries[k];
    if (c && c.latest && num(c.latest.netImportMw)) { const t = time(c.latest.timeUtc); out.push({ t, end: t + (c.intervalMinutes || 60) * 60e3, net: c.latest.netImportMw, nb: [], unsure: [], src: 'Energy-Charts', url: CHARTS }); }
    const row = k === 'GB' && gb && Array.isArray(gb.rows) ? gb.rows[gb.rows.length - 1] : null;   // only cables that bring power in are in the file: never a net figure
    if (row) { const by = {}; Object.entries(CABLE).forEach(([n, to]) => { if (row.fuels[n] > 0) by[to] = (by[to] || 0) + row.fuels[n]; }); const t = time(row.startUtc); out.push({ t, end: t + 1800e3, net: null, nb: list(by), unsure: [], part: true, src: 'Elexon', url: ELEXON }); }
    return out.filter(x => isFinite(x.t));
  }
  // made + taken in should be about what is used: within 10 % of use, or 200 MW in a small country. Only asked of figures from the same hour.
  const off = (r, b) => (!b || r.used == null || b.net == null || Math.abs(r.end - b.end) > HOUR ? 0 : r.used - r.made - b.net), fits = (r, b) => Math.abs(off(r, b)) <= Math.max(200, r.used == null ? 0 : r.used * .1);
  const newest = a => a.slice().sort((x, y) => y.end - x.end)[0] || null;
  // of the readings that are fresh enough: the newest with every border, or else the one with the fewest borders missing
  const fullest = a => newest(a.filter(x => x.net != null)) || a.slice().sort((x, y) => (x.gone || []).length + x.unsure.length - (y.gone || []).length - y.unsure.length || y.end - x.end)[0] || null;

  // The whole answer for one country. kind: measured | even | estimated | balance (hardly any gap) | unsure (a gap within the method's own error) | part (some borders only) | none
  function picture(d, eg, gb, k, now) {
    const ok = x => now - x.end <= REPORT && x.end - now <= HOUR, R = readings(d, eg, gb, k, now), B = borders(d, eg, gb, k), fresh = B.filter(ok), withNb = fresh.filter(x => x.nb.length || x.unsure.length);
    const b = fullest(withNb) || newest(fresh), P = { k, name: nameOf(k), tz: tzOf(k), make: null, kind: 'none', net: null, give: null, b, old: null, gap: null };
    P.make = R.find(ok) || null; P.lastMake = newest(R); if (!b) P.old = newest(B); if (P.make && !fits(P.make, b)) P.gap = off(P.make, b);
    const m = P.make;
    if (b && b.net != null) { P.net = b.net; P.kind = Math.abs(b.net) < Math.max(10, .01 * (m && m.used || m && m.made || 0)) ? 'even' : 'measured'; }
    else if (b && !(b.gone && b.gone.length && m && m.used != null && ERR[k])) P.kind = 'part';   // made and used still give an estimate when only a border is missing
    else if (m && m.used != null && ERR[k]) { const est = m.used - m.made, lim = Math.max(5, ERR[k]) / 100 * m.used; P.give = lim; if (Math.abs(est) > lim) { P.kind = 'estimated'; P.net = est; } else { P.kind = Math.abs(est) < .05 * m.used ? 'balance' : 'unsure'; P.net = null; P.est = est; } }
    return P;
  }
  // The country's newest whole hour against the mean of its whole hours in the 24 hours up to it
  function against(rows, now) {
    const whole = (rows || []).filter(r => !r.gap.length && Object.keys(r.mix).length).map(r => { const s = (...f) => sum(f.map(x => r.mix[x] || 0)); return { t: time(r.h + ':00:00Z'), wind: s('windOnshore', 'windOffshore', 'wind'), solar: s('solar'), load: num(r.load) ? r.load : null, made: sum(Object.values(r.mix).map(v => Math.max(0, v))), src: r.src }; });
    const last = whole[whole.length - 1]; if (!last || now - last.t > 24 * HOUR) return null; const past = whole.filter(r => r.t > last.t - 24 * HOUR);
    const avg = f => { const v = past.map(r => r[f]).filter(num); return v.length >= 12 ? mean(v) : null; }; return { last, n: past.length, past, avg: { wind: avg('wind'), solar: avg('solar'), load: avg('load') } };
  }
  const gw = mw => { const a = Math.abs(mw); return a < 995 ? Math.round(a) + ' MW' : (a / 1000).toFixed(1) + ' GW'; };
  function madeText(p) { const a = p.mix[0], b = p.mix[1], s = x => `${FUEL[x.g]} (${Math.round(x.share)} %)`; return a.share >= 50 ? `mostly from ${s(a)}` : `most of all from ${s(a)}${b ? `, then ${s(b)}` : ''}`; }
  function netText(P) {
    const side = n => (n > 0 ? 'Takes in' : 'Sends out'), top = P.net == null || !P.b ? null : P.b.nb.find(x => (x.mw > 0) === (P.net > 0));
    return P.kind === 'measured' ? `${side(P.net)} ${gw(P.net)}${top ? `, most ${P.net > 0 ? 'from' : 'to'} ${the(top.k)} (${gw(top.mw)})` : ''}.`
      : P.kind === 'even' ? 'About as much power comes in as goes out.'
      : P.kind === 'estimated' ? `Probably ${P.net > 0 ? 'takes in' : 'sends out'} power, about ${gw(P.net)}. ${P.b ? 'Not every border has a figure.' : `We do not know ${P.net > 0 ? 'from' : 'to'} whom.`}`
      : P.kind === 'balance' ? 'About in balance. We cannot tell which way the power goes.'
      : P.kind === 'unsure' ? `Used ${gw(P.est)} ${P.est > 0 ? 'more' : 'less'} than it made. The figures are too rough here to tell if it takes in or sends out power.`
      : P.kind === 'part' ? 'We only see some of the borders, so we do not know if it takes in or sends out more.'
      : 'We do not know if it takes in or sends out power.';
  }
  const api = { C, ERR, TO, parts, readings, borders, picture, against, madeText, netText, gw, fits };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  g.NordlGrid = api;   // power-flows.html has its own page and uses only what is above

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), box = $('grid'), sel = $('gaCountry'); if (!box || !sel) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (t, tz, o) => new Date(t).toLocaleString('en-GB', Object.assign({ timeZone: tz }, o)), clock = (t, tz) => fmt(t, tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const day = (t, tz) => fmt(t, tz, { day: 'numeric', month: 'short' }), at = (x, tz) => (x.end > x.t ? clock(x.t, tz) + '–' + clock(x.end, tz) : clock(x.t, tz)), age = ms => (ms < 48 * HOUR ? Math.floor(ms / HOUR) + ' h ago' : Math.floor(ms / 24 / HOUR) + ' days ago');
  const stamp = (x, tz, now) => `${now - x.end > 20 * HOUR || day(x.t, tz) !== day(now, tz) ? day(x.t, tz) + ', ' : ''}${at(x, tz)}${now - x.end > FRESH ? ` (${age(now - x.end)})` : ''}`, link = x => `<a href="${esc(x.url)}" rel="noopener noreferrer">${esc(x.src)}</a>`;
  const KEY = 'energy-grid-country', EG = 'data/europe-grid-v1.json', GB = 'data/gb-fuel-mix-v1.json', S = { d: null, gone: false, eg: undefined, gb: undefined, k: null, first: false, guessed: false };
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } }, LANDS = { 'DE-LU': 'DE', 'IE-SEM': 'IE' }, landOf = z => LANDS[z] || (/^IT-/.test(z || '') ? 'IT' : String(z || '').replace(/\d+$/, ''));
  { const saved = read(KEY), zone = landOf(read('energy-price-zone')), here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (C[saved]) S.k = saved; else if (C[zone]) S.k = zone; else { const z = Object.keys(C).find(k => tzOf(k) === here); S.k = z || 'NO'; S.guessed = !!z; S.first = true; } }
  sel.innerHTML = Object.keys(C).sort((a, b) => C[a][0].localeCompare(C[b][0])).map(k => `<option value="${k}">${esc(C[k][0])}</option>`).join(''); sel.value = S.k;
  const mark = (kind, text) => `<em class="ga-mark ga-${kind}">${text}</em>`, MEASURED = mark('measured', 'Measured'), ESTIMATED = mark('estimated', 'Estimated'), UNKNOWN = mark('unknown', 'Not known');
  const list = rows => `<ol>${rows.map(([a, b]) => `<li><span>${a}</span><b>${b}</b></li>`).join('')}</ol>`, inOut = mw => (mw > 0 ? 'in ' : 'out ') + gw(mw), cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  function answer(P, now) {
    const m = P.make, b = P.b, waiting = S.d == null && !S.gone || S.eg === undefined || S.eg === false || P.k === 'GB' && !S.gb && S.gb !== null, isNow = m && now - m.end <= FRESH, head = t => `<h2 id="gaTitle">${esc(t)}</h2>`;
    if (waiting) return head(`Power in ${the(P.k)}`) + '<p class="sub">Loading the newest figures…</p>';   // "not known" is only said when every file has come or failed
    if (!m) {
      const lost = S.eg === null || S.gone;
      return head(`Power in ${the(P.k)}`) + (lost ? '<p class="pa-miss"><b>The figures could not be loaded.</b> They exist, but did not reach this page.</p><button type="button" class="pa-again" data-ga-again>Try again</button>'
        : `<p class="pa-miss"><b>We have no figures from the last 7 hours.</b> ${P.lastMake ? `The newest we have is from ${stamp(P.lastMake, P.tz, now)}.` : 'None have reached us.'}</p>`);
    }
    const when = isNow ? `Now: ${stamp(m, P.tz, now)} local time` : `The newest figures are from ${stamp(m, P.tz, now)}, local time`, o = [head(isNow ? `Power now: ${P.name}` : `Power in ${the(P.k)}`)];
    o.push(`<p class="pa-when">${when}</p><p class="ga-say">${isNow ? 'Makes' : 'Made'} <b>${gw(m.made)}</b>, ${madeText(m)}.</p>${m.first ? `<p class="pa-small ga-first">${RULE.FIRST}</p>` : ''}<p class="ga-say">${netText(P).replace(/^(Takes in|Sends out) ([\d.]+ [GM]W)/, '$1 <b>$2</b>')}${b && P.net != null && Math.abs(b.end - m.end) > HOUR ? ` <small>Borders: ${stamp(b, P.tz, now)}.</small>` : ''}</p>`);
    const net = { measured: () => [`${P.net > 0 ? 'Takes in' : 'Sends out'}`, gw(P.net), MEASURED, stamp(b, P.tz, now)], even: () => ['In and out', 'About even', MEASURED, stamp(b, P.tz, now)],
      estimated: () => [`Probably ${P.net > 0 ? 'takes in' : 'sends out'}`, 'About ' + gw(P.net), ESTIMATED, `Used minus made. Give or take ${gw(P.give)}.`], balance: () => ['In or out', 'About even', ESTIMATED, `Used minus made. Give or take ${gw(P.give)}.`], unsure: () => ['In or out', 'Not known', UNKNOWN, `Used minus made is ${gw(P.est)}, but can be off by ${gw(P.give)}.`],
      part: () => ['In or out', 'Not known', UNKNOWN, b.part ? 'The source only shows cables that bring power in.' : b.gone && b.gone.length ? `No figure for the border with ${b.gone.map(x => the(nameOf(x))).join(', ')}.` : 'The direction on one border is not certain.'], none: () => ['In or out', 'Not known', UNKNOWN, 'We have no border figures from the last 7 hours.'] }[P.kind]();
    const card = (h, v, k, note) => `<div class="pa-card ga-num"><h3>${h}</h3><b>${v}</b>${k}<small>${note}</small></div>`;
    o.push(`<div class="pa-cards">${card('Made', gw(m.made), MEASURED, stamp(m, P.tz, now))}${m.used == null ? card('Used', 'Not known', UNKNOWN, 'The source gives no figure we can use.') : m.usedKind === 'estimated' ? card('Used', 'About ' + gw(m.used), ESTIMATED, 'Made, plus taken in, minus sent out. Statnett’s own figure does not fit.') : card('Used', gw(m.used), MEASURED, stamp(m, P.tz, now))}${card(...net)}</div>`);
    const nb = b ? [...b.nb.map(x => [esc(nameOf(x.k)), inOut(x.mw)]), ...b.unsure.map(x => [esc(nameOf(x.k)), gw(x.mw) + ', way not sure'])] : [];
    o.push(`<div class="pa-cards ga-two"><div class="pa-card"><h3>Largest sources</h3>${list(m.mix.slice(0, 5).map(x => [cap(FUEL[x.g]), `${gw(x.mw)} · ${x.share < 1 ? 'under 1' : Math.round(x.share)} %`]))}</div><div class="pa-card"><h3>To and from the neighbours</h3>${nb.length ? list(nb.slice(0, 6)) + (nb.length > 6 ? `<p>${nb.length - 6} more in the full list below.</p>` : '') : `<p>Not known now.${P.old && P.old.nb.length ? ` The newest border figures are from ${stamp(P.old, P.tz, now)}; they are in the proof below.` : ''}</p>`}${b && b.gone && b.gone.length ? `<p>No figure: ${esc(b.gone.map(nameOf).join(', '))}.</p>` : ''}</div></div>`);
    if (P.gap != null) o.push(`<p class="pa-level">These figures do not add up: made and the borders together are ${gw(P.gap)} ${P.gap > 0 ? 'less' : 'more'} than what is used. A figure can be from another time, or something is not counted, such as pumping water up into a reservoir. We do not know which.</p>`);
    const src = [...new Map([m, ...(b ? [b] : [])].map(x => [x.src, x])).values()].map(link).join(', ');
    o.push(`<p class="pa-small pa-src">Measured: reported by the grid companies. Estimated: worked out by us. Source: ${src}.${P.k === 'GB' ? ' Small solar and wind plants in Great Britain are not in the figure.' : ''}</p>`); return o.join('');
  }
  const zones = k => (k === 'NO' ? ['NO1', 'NO2', 'NO3', 'NO4', 'NO5'] : k === 'SE' ? ['SE1', 'SE2', 'SE3', 'SE4'] : k === 'DK' ? ['DK1', 'DK2'] : k === 'IT' ? ['IT-North', 'IT-Centre-North', 'IT-Centre-South', 'IT-South', 'IT-Calabria', 'IT-Sicily', 'IT-Sardinia'] : k === 'DE' || k === 'LU' ? ['DE-LU'] : k === 'IE' ? ['IE-SEM'] : k === 'GB' ? [] : [k]);
  function price(k, now) {   // the zones' prices this hour, lowest and highest
    if (!S.d || !g.NordlPrices) return null; const v = zones(k).filter(z => NordlPrices.has(z)).map(z => { const c = NordlPrices.forChart(S.d, z), i = c ? c.today.hourStartsUtc.findIndex(t => time(t) <= now && now < time(t) + HOUR) : -1; return i < 0 ? null : c.today.local[i] * 10; });
    if (!v.length || v.some(x => x == null)) return null; const n = x => (Math.abs(x) < 100 ? x.toFixed(1) : x.toFixed(0)).replace('-', '\u2212'), lo = n(Math.min(...v)), hi = n(Math.max(...v)); return lo === hi ? lo : `${lo} to ${hi}`;
  }
  const rowsOf = k => (S.eg && g.OvInsights ? OvInsights.hourRows(S.eg)[k] : null);
  function why(P, now) {
    const L = [], G = against(rowsOf(P.k), now);
    if (G) { const say = (f, word) => { const a = G.avg[f], v = G.last[f]; if (a == null || v == null || Math.max(a, v) < 50) return ''; const q = v / a; return `${word} ${gw(v)}, ${q > 1.1 ? 'above' : q < .9 ? 'below' : 'close to'} its average of ${gw(a)}.`; };
      const x = [say('wind', 'Wind'), say('solar', 'Sun'), say('load', 'Demand')].filter(Boolean), slot = { t: G.last.t, end: G.last.t + HOUR };
      if (x.length) L.push([`Wind, sun and demand, ${stamp(slot, P.tz, now)}`, x.join(' '), `Averages over ${G.n} hours. Source: ${esc(G.last.src)}.`]); }
    const own = price(P.k, now), near = (P.b || P.old || { nb: [] }).nb.slice(0, 5).map(x => [x.k, price(x.k, now)]).filter(x => x[1]);
    if (own && near.length) L.push(['Price this hour', `${esc(P.name)} ${own} EUR/MWh. ${near.map(([k, p]) => `${esc(nameOf(k))} ${p}`).join(', ')}.`, 'Power often goes towards the higher price, but these figures do not prove why it moved. <a href="#prices">See the prices</a>.']);
    return L.length ? `<h3 id="gaWhyTitle">What we can see behind it</h3><p class="pa-small">Figures that belong to the answer. They do not prove what caused it.</p><dl>${L.map(([k, t, note]) => `<div><dt>${k}</dt><dd>${t}<small>${note}</small></dd></div>`).join('')}</dl>` : '';
  }
  const table = (cap, head, rows) => `<div class="ga-table" tabindex="0" role="region" aria-label="${cap}"><table><caption>${cap}</caption><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`, mw = v => Math.round(v).toLocaleString('en-GB');
  function proof(P, now) {
    const m = P.make || P.lastMake, b = P.b || P.old, o = [];
    o.push(m ? table(`What ${esc(the(P.k))} made, ${stamp(m, P.tz, now)}. ${esc(m.src)}`, ['Source', 'MW', 'Share'], m.mix.map(x => [cap(FUEL[x.g]), mw(x.mw), x.share.toFixed(1) + ' %'])) : '<p class="pa-small">No generation figures have reached us.</p>');
    o.push(b && (b.nb.length || b.unsure.length) ? table(`Across the borders, ${stamp(b, P.tz, now)}. ${esc(b.src)}${P.b ? '' : '. Old figures, not the situation now'}`, ['Neighbour', 'Way', 'MW'], [...b.nb.map(x => [esc(nameOf(x.k)), x.mw > 0 ? 'in' : 'out', mw(Math.abs(x.mw))]), ...b.unsure.map(x => [esc(nameOf(x.k)), 'not sure', mw(x.mw)])]) : '<p class="pa-small">No figures per border have reached us.</p>');
    return o.join('');
  }
  function hours(P, now) {
    const G = against(rowsOf(P.k), now); if (!G) return '<p class="pa-small">We have no complete hours from the last day for this country.</p>';
    return table(`${esc(P.name)}, whole hours, local time, MW`, ['Hour', 'Made', 'Used', 'Wind', 'Sun', 'Source'], G.past.slice().reverse().map(r => [`${day(r.t, P.tz)}, ${clock(r.t, P.tz)}`, mw(r.made), r.load == null ? 'not given' : mw(r.load), mw(r.wind), mw(r.solar), esc(r.src)])) + `<p class="pa-small">Hours with a source missing are left out.${RULE.marked(S.eg, P.k) && G.past.some(r => r.src === 'Energy-Charts') ? ' ' + RULE.FIRST : ''}</p>`;
  }
  function put(id, html) {   // changed parts only, and the keyboard keeps its place
    const e = $(id); if (!e || e.dataset.was === html) return; const a = document.activeElement, i = e.contains(a) ? [...e.querySelectorAll('a,button,[tabindex]')].indexOf(a) : -1;
    e.innerHTML = html; e.dataset.was = html; if (i >= 0) { const b = e.querySelectorAll('a,button,[tabindex]')[i]; if (b) b.focus({ preventScroll: true }); }
  }
  function draw() {
    if (box.hidden) return; const now = Date.now();
    [['eg', EG], ['gb', GB]].forEach(([key, path]) => { if (S[key] === undefined && g.NordlData && NordlData.load) { S[key] = false; const got = doc => { S[key] = doc; draw(); }; NordlData.load(path, got).then(got); } });
    const P = picture(S.d, S.eg || null, S.gb || null, S.k, now);
    $('gaGuess').textContent = S.first ? (S.guessed ? `We guessed ${the(S.k)} from your time zone. Change it here; the page remembers your choice.` : 'We do not know your country, so this is only an example. Choose yours here; the page remembers it.') : '';
    put('gaAnswer', answer(P, now)); put('gaWhy', why(P, now)); if ($('gridMix').open) put('gaProof', proof(P, now)); if ($('gridDay').open) put('gaHours', hours(P, now));
    $('gaMixName').textContent = P.name; $('gaDayName').textContent = P.name;
  }
  // #gridFinland and the like open their fold; portal.js shows the page
  function unfold() { const e = document.getElementById(location.hash.slice(1)); if (e && e.matches('#grid details')) { e.open = true; requestAnimationFrame(() => e.scrollIntoView({ behavior: 'instant' })); } }
  sel.addEventListener('change', () => { S.k = sel.value; S.first = false; try { localStorage.setItem(KEY, S.k); } catch { /* private window: not remembered */ } draw(); });
  box.addEventListener('toggle', draw, true);
  box.addEventListener('click', e => { if (!e.target.closest('[data-ga-again]')) return; if (S.eg === null) S.eg = undefined; if (S.gb === null) S.gb = undefined; if (g.refreshPublished) refreshPublished(); draw(); });
  const together = d => { const at = document.getElementById('nordicUse'); if (at) at.textContent = RULE.useTogether(d && d.grid); };   // index.html draws the rest of that line
  addEventListener('energy:snapshot', e => { S.d = e.detail; S.gone = false; draw(); together(S.d); });
  addEventListener('energy:unavailable', () => { if (!S.d) { S.gone = true; draw(); } });
  addEventListener('nordl:load', e => { if ([EG, GB].includes(e.detail.path)) draw(); });
  addEventListener('hashchange', () => requestAnimationFrame(() => { draw(); unfold(); }));
  setInterval(() => { if (!document.hidden) draw(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  if (typeof DATA !== 'undefined' && DATA) { S.d = DATA; together(S.d); }   // the figures can be here before this script
  else if ($('stamp')?.textContent === 'could not load data') S.gone = true;
  requestAnimationFrame(() => { draw(); unfold(); });
})(typeof window === 'undefined' ? globalThis : window);
