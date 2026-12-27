/* The Prices page, answer first: the price this hour in the visitor's zone, cheap or dear against today's own hours, the cheapest and
 * dearest hours left today and tomorrow, then figures from the same time that belong to it. The full charts and tables stand below.
 * Data: data/energy.json (event "energy:snapshot"; day-ahead prices) and data/europe-grid-v1.json (generation, only when the page is open).
 * A missing price is said in words, never shown as zero. The functions at the top draw nothing, so node can test them. */
(function (g) {
  'use strict';
  // code: [name, country, time zone]. Hours are shown in the zone's own time.
  const Z = {
    NO1: ['Oslo & the south-east', 'NO', 'Europe/Oslo'], NO2: ['Kristiansand & the south', 'NO', 'Europe/Oslo'], NO3: ['Trondheim & the middle', 'NO', 'Europe/Oslo'],
    NO4: ['Tromsø & the north', 'NO', 'Europe/Oslo'], NO5: ['Bergen & the west', 'NO', 'Europe/Oslo'],
    SE1: ['Luleå & the north', 'SE', 'Europe/Stockholm'], SE2: ['Sundsvall & mid-north', 'SE', 'Europe/Stockholm'], SE3: ['Stockholm & central Sweden', 'SE', 'Europe/Stockholm'],
    SE4: ['Malmö & the south', 'SE', 'Europe/Stockholm'],
    DK1: ['Denmark west', 'DK', 'Europe/Copenhagen'], DK2: ['Denmark east', 'DK', 'Europe/Copenhagen'], FI: ['Finland', 'FI', 'Europe/Helsinki'],
    AL: ['Albania', 'AL', 'Europe/Tirane'], AT: ['Austria', 'AT', 'Europe/Vienna'], BE: ['Belgium', 'BE', 'Europe/Brussels'], BG: ['Bulgaria', 'BG', 'Europe/Sofia'],
    HR: ['Croatia', 'HR', 'Europe/Zagreb'], CZ: ['Czechia', 'CZ', 'Europe/Prague'], EE: ['Estonia', 'EE', 'Europe/Tallinn'], FR: ['France', 'FR', 'Europe/Paris'],
    'DE-LU': ['Germany and Luxembourg', 'DE', 'Europe/Berlin'], GB: ['Great Britain', 'GB', 'Europe/London'], GR: ['Greece', 'GR', 'Europe/Athens'], HU: ['Hungary', 'HU', 'Europe/Budapest'],
    'IE-SEM': ['Ireland (whole island)', 'IE', 'Europe/Dublin'], 'IT-North': ['Italy north', 'IT', 'Europe/Rome'], 'IT-Centre-North': ['Italy centre-north', 'IT', 'Europe/Rome'],
    'IT-Centre-South': ['Italy centre-south', 'IT', 'Europe/Rome'], 'IT-South': ['Italy south', 'IT', 'Europe/Rome'], 'IT-Calabria': ['Calabria', 'IT', 'Europe/Rome'],
    'IT-Sicily': ['Sicily', 'IT', 'Europe/Rome'], 'IT-Sardinia': ['Sardinia', 'IT', 'Europe/Rome'],
    LV: ['Latvia', 'LV', 'Europe/Riga'], LT: ['Lithuania', 'LT', 'Europe/Vilnius'], ME: ['Montenegro', 'ME', 'Europe/Podgorica'], NL: ['Netherlands', 'NL', 'Europe/Amsterdam'],
    MK: ['North Macedonia', 'MK', 'Europe/Skopje'], PL: ['Poland', 'PL', 'Europe/Warsaw'], PT: ['Portugal', 'PT', 'Europe/Lisbon'], RO: ['Romania', 'RO', 'Europe/Bucharest'],
    RS: ['Serbia', 'RS', 'Europe/Belgrade'], SK: ['Slovakia', 'SK', 'Europe/Bratislava'], SI: ['Slovenia', 'SI', 'Europe/Ljubljana'], ES: ['Spain', 'ES', 'Europe/Madrid'], CH: ['Switzerland', 'CH', 'Europe/Zurich'],
    XK: ['Kosovo', 'XK', 'Europe/Belgrade'], CY: ['Cyprus', 'CY', 'Asia/Nicosia']
  };
  // Countries we show no hourly price for, and why (looked up 27 Dec 2026). For the country cards; Great Britain has a price index of its own.
  const NONE = {
    UA: 'The market operator shows prices, but reserves all rights.',
    MD: 'The market operator shows prices, but does not allow others to publish them without written consent.',
    TR: 'Turkey\u2019s power exchange gives hourly prices only to registered users.',
    IS: 'Iceland\u2019s power exchange does not allow others to show its prices without written permission.',
    BA: 'We have found no hourly market price for Bosnia and Herzegovina.', BY: 'We have found no hourly market price for Belarus.', MT: 'We have found no hourly market price for Malta.'
  };
  const LAND = { NO: 'Norway', SE: 'Sweden', DK: 'Denmark', IT: 'Italy', DE: 'Germany', IE: 'Ireland' }, land = c => LAND[c] || (Z[c] || [c])[0];
  // Zones with a power line between them, each pair once
  const LINES = ('NO1-NO2 NO1-NO3 NO1-NO5 NO1-SE3 NO2-NO5 NO2-DK1 NO2-DE-LU NO2-NL NO3-NO4 NO3-NO5 NO3-SE2 NO4-SE1 NO4-SE2 SE1-SE2 SE1-FI SE2-SE3 SE3-SE4 SE3-DK1 SE3-FI ' +
    'SE4-DK2 SE4-DE-LU SE4-PL SE4-LT DK1-DK2 DK1-DE-LU DK1-NL DK2-DE-LU FI-EE EE-LV LV-LT LT-PL PL-DE-LU PL-CZ PL-SK DE-LU-NL DE-LU-BE DE-LU-FR DE-LU-CH DE-LU-AT DE-LU-CZ ' +
    'NL-BE BE-FR FR-CH FR-IT-North FR-ES ES-PT AT-CH AT-CZ AT-HU AT-SI AT-IT-North CH-IT-North CZ-SK SK-HU HU-SI HU-HR HU-RO HU-RS SI-HR SI-IT-North HR-RS RO-BG RO-RS ' +
    'BG-GR BG-RS BG-MK GR-MK GR-AL GR-IT-South RS-ME RS-MK RS-AL XK-AL XK-ME XK-MK XK-RS ME-AL ME-IT-Centre-South IT-North-IT-Centre-North IT-Centre-North-IT-Centre-South IT-Centre-South-IT-South ' +
    'IT-South-IT-Calabria IT-Calabria-IT-Sicily IT-Sardinia-IT-Centre-South IT-Sardinia-IT-Centre-North').split(' ')
    .map(p => { const a = Object.keys(Z).find(k => p.startsWith(k + '-') && Z[p.slice(k.length + 1)]); return [a, p.slice(a.length + 1)]; });
  const nextTo = z => LINES.filter(p => p.includes(z)).map(p => (p[0] === z ? p[1] : p[0]));

  const HOUR = 3600e3, OLD = 2 * HOUR, num = v => typeof v === 'number' && isFinite(v), mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const fmts = {}, fmtOf = (tz, key, opt) => fmts[tz + key] || (fmts[tz + key] = new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: tz }, opt)));
  const clock = (t, tz) => fmtOf(tz, 'c', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
  const span = (t, tz, len) => clock(t, tz) + '–' + clock(t + (len || HOUR), tz);
  const dayOf = (t, tz) => { const p = Object.fromEntries(fmtOf(tz, 'd', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(t).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
  const nextDay = key => new Date(Date.parse(key + 'T12:00:00Z') + 24 * HOUR).toISOString().slice(0, 10);
  const ago = ms => (ms < 60e3 ? 'just now' : ms < HOUR ? Math.round(ms / 60e3) + ' min ago' : ms < 48 * HOUR ? Math.floor(ms / HOUR) + ' h ago' : Math.floor(ms / (24 * HOUR)) + ' days ago');

  // The zone's hours in order: { t, eur (EUR/MWh), local (per kWh, NOK or SEK), cur, q (quarter-hours or null), src, url, at }.
  // Only whole hours. Norway's and Sweden's own feeds first (they have the krone price), the European feed for hours those lack.
  function hoursOf(d, zone) {
    const H = {};
    const put = (starts, vals, scale, step, more) => {
      const by = {}; (starts || []).forEach((s, i) => { const t = Date.parse(s); if (!isFinite(t) || !num(vals && vals[i])) return; const h = Math.floor(t / HOUR) * HOUR; (by[h] = by[h] || []).push([t, vals[i] * scale, i]); });
      Object.entries(by).forEach(([h, a]) => { if (H[h] || a.length !== Math.round(HOUR / step)) return; a.sort((x, y) => x[0] - y[0]);
        H[h] = Object.assign({ t: +h, eur: mean(a.map(x => x[1])), q: a.length > 1 ? a.map(x => x[1]) : null }, more(a[0][2])); });
    };
    (d && d.zones || []).filter(z => z.zone === zone).forEach(z => [z.today, z.tomorrow, z.yesterday].forEach(p => { if (p) put(p.hourStartsUtc, p.eur, 1000, HOUR,
      i => ({ local: num(p.local && p.local[i]) ? p.local[i] : null, cur: z.currency, src: z.displaySource || 'the zone\u2019s price feed', url: p.sourceUrl, at: p.retrievedAt })); }));
    (d && d.europe || []).filter(z => z.zone === zone && z.marketType !== 'market_index').forEach(z => [z, z.nextDay, z.previousDay].forEach(p => { if (p) put(p.startsUtc, p.cents, 10, (p.intervalSeconds || 3600) * 1000,
      () => ({ local: null, cur: null, src: p.priceSource || z.priceSource || 'the European price feed', url: p.sourceUrl, at: p.retrievedAt })); }));
    return Object.values(H).sort((a, b) => a.t - b.t);
  }
  // Cheap or dear only against the same day's own hours: the lowest and highest third. A day that hardly moves has neither,
  // and an hour within 5 % of the day's average is called just that: being the dearest by a little is not dear.
  function level(hour, day) {
    if (!hour || day.length < 20) return null;
    const v = day.map(x => x.eur), avg = mean(v), lower = v.filter(x => x < hour.eur - 1e-9).length, higher = v.filter(x => x > hour.eur + 1e-9).length, n = v.length;
    const flat = Math.max(...v) - Math.min(...v) < Math.max(5, Math.abs(avg) * .1), cheap = lower < n / 3, dear = higher < n / 3;
    return { eur: hour.eur, lo: Math.min(...v), hi: Math.max(...v), avg, n, lower, higher, kind: flat ? 'flat' : Math.abs(hour.eur - avg) < Math.max(2.5, Math.abs(avg) * .05) ? 'near' : cheap && !dear ? 'cheap' : dear && !cheap ? 'dear' : 'middle' };
  }
  function ends(hours) {   // up to three cheapest and three dearest, never the same hour in both
    const k = Math.min(3, Math.floor(hours.length / 2)), s = hours.slice().sort((a, b) => a.eur - b.eur || a.t - b.t);
    return { cheap: s.slice(0, k), dear: s.slice().reverse().slice(0, k) };
  }
  function view(d, zone, now) {
    const tz = (Z[zone] || [0, 0, 'Europe/Oslo'])[2], H = hoursOf(d, zone), key = dayOf(now, tz), on = k => H.filter(h => dayOf(h.t, tz) === k), today = on(key), tomorrow = on(nextDay(key));
    const yesterday = on(new Date(Date.parse(key + 'T12:00:00Z') - 24 * HOUR).toISOString().slice(0, 10)), hour = H.find(h => h.t <= now && now < h.t + HOUR) || null;
    const left = today.filter(h => h.t + HOUR > now), qi = hour && hour.q ? Math.floor((now - hour.t) / (HOUR / hour.q.length)) : -1;
    return { zone, tz, hours: H, hour, today, left, yesterday, tomorrow: tomorrow.length >= 20 ? tomorrow : [], level: level(hour, today), ends: ends(left), ends2: ends(tomorrow.length >= 20 ? tomorrow : []),
      quarter: qi < 0 ? null : { t: hour.t + qi * HOUR / hour.q.length, len: HOUR / hour.q.length, eur: hour.q[qi] } };
  }
  // The neighbours' prices in the same hour. Within 0.5 EUR/MWh counts as the same price.
  function neighbours(d, zone, hour) {
    const out = { same: [], cheaper: [], dearer: [] }; if (!hour) return out;
    nextTo(zone).forEach(z => { const h = hoursOf(d, z).find(x => x.t === hour.t); if (!h) return; const by = h.eur - hour.eur; out[Math.abs(by) < .5 ? 'same' : by < 0 ? 'cheaper' : 'dearer'].push({ zone: z, eur: h.eur }); });
    out.cheaper.sort((a, b) => a.eur - b.eur); out.dearer.sort((a, b) => b.eur - a.eur); return out;
  }
  // The country's newest whole hour of generation against the mean of its whole hours in the 24 hours up to it
  function generation(rows, now) {
    const whole = (rows || []).filter(r => !r.gap.length && Object.keys(r.mix).length).map(r => { const s = (...k) => k.reduce((a, x) => a + (r.mix[x] || 0), 0);
      return { t: Date.parse(r.h + ':00:00Z'), wind: s('windOnshore', 'windOffshore', 'wind'), solar: s('solar'), load: num(r.load) ? r.load : null, src: r.src }; });
    const last = whole[whole.length - 1]; if (!last || now - last.t > 24 * HOUR) return null;
    const past = whole.filter(r => r.t > last.t - 24 * HOUR), avg = k => { const v = past.map(r => r[k]).filter(num); return v.length >= 12 ? mean(v) : null; };
    return { last, n: past.length, avg: { wind: avg('wind'), solar: avg('solar'), load: avg('load') } };
  }
  function guess(tz) { return Object.keys(Z).find(k => Z[k][2] === tz && !['DK1', 'NO2', 'SE1', 'SE2'].includes(k) && (tz !== 'Europe/Stockholm' || k === 'SE3')) || (tz === 'Europe/Luxembourg' ? 'DE-LU' : null); }
  // The hour chart takes any zone: the same shape as the Nordic feed, in euro cents and the zone's own time
  function forChart(d, zone, now) {
    const V = view(d, zone, now), part = list => list.length ? { date: dayOf(list[0].t, V.tz), hours: list.map(h => +clock(h.t, V.tz).slice(0, 2)), hourLabels: list.map(h => clock(h.t, V.tz)), hourStartsUtc: list.map(h => new Date(h.t).toISOString()),
      local: list.map(h => h.eur / 10), max: Math.max(...list.map(h => h.eur / 10)) } : null;
    return V.today.length ? { zone, currency: 'euro cents', today: part(V.today), tomorrow: part(V.tomorrow) } : null;
  }
  const n1 = v => { const a = Math.abs(v), d = a < 100 ? 1 : 0; return v.toFixed(d).replace(/^-/, '\u2212').replace(/^\u2212(0(\.0)?)$/, '$1'); };
  const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  // One sentence, one answer: a price near the average is never also called "the dearest"
  function levelText(L) {
    if (!L) return '<p class="pa-level">Too few of today\u2019s hours are known to call it cheap or dear.</p>';
    const d = L.eur - L.avg, small = Math.abs(L.avg) < 20, pct = small ? 0 : Math.round(Math.abs(d / L.avg) * 100), by = small ? n1(Math.abs(d)) + ' EUR/MWh' : pct + ' %', at = small ? Math.abs(d) < .05 : !pct, side = d > 0 ? 'over' : 'under';
    const place = L.lower < L.higher ? (L.lower ? `the ${nth(L.lower + 1)} cheapest` : 'the cheapest') : L.higher ? `the ${nth(L.higher + 1)} dearest` : 'the dearest', lo = n1(L.lo), hi = n1(L.hi);
    const text = L.kind === 'flat' ? `<b>About the same all day:</b> ${lo === hi ? lo : `${lo} to ${hi}`} EUR/MWh. ${at ? 'This hour is at the average' : `This ${!L.higher ? 'is the highest hour,' : !L.lower ? 'is the lowest hour,' : 'hour is'} ${by} ${side} the average`}.`
      : L.kind === 'near' ? `<b>Close to today\u2019s average:</b> ${at ? 'the same as' : `${by} ${side}`} the ${n1(L.avg)} EUR/MWh. Today goes from ${lo} to ${hi}.`
      : `<b>${{ cheap: 'Cheap for today', dear: 'Dear for today', middle: 'In the middle for today' }[L.kind]}</b> It is ${place} of today\u2019s ${L.n} hours. Today\u2019s average is ${n1(L.avg)} EUR/MWh.`;
    return `<p class="pa-level pa-${L.kind}">${text}</p>`;
  }
  const api = { Z, NONE, levelText, LINES, nextTo, hoursOf, level, ends, view, neighbours, generation, guess, forChart, clock, dayOf, ago };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  g.NordlPriceRules = api;   // power-prices.html and power-flows.html have their own pages and use only what is above

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), box = $('priceNow'); if (!box || !$('paAnswer')) return;   // power-prices.html has a part with the same name
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const gw = v => (v / 1000).toFixed(1) + ' GW';
  const KEY = 'energy-price-zone', EG = 'data/europe-grid-v1.json', sel = $('paZone');
  const S = { d: null, gone: false, eg: undefined, zone: null, guessed: false, sig: '' };
  let saved = null; try { saved = localStorage.getItem(KEY); } catch { /* private window: not remembered */ }
  if (saved && Z[saved]) S.zone = saved;
  else { const z = guess(Intl.DateTimeFormat().resolvedOptions().timeZone); S.zone = z || 'NO1'; S.guessed = !!z; S.first = true; }
  const group = (label, codes) => `<optgroup label="${label}">${codes.map(k => `<option value="${k}">${esc(k.startsWith('IT-') || !/^[A-Z]{2}\d$/.test(k) ? Z[k][0] : k + ' · ' + Z[k][0])}</option>`).join('')}</optgroup>`;
  const of = c => Object.keys(Z).filter(k => Z[k][1] === c), multi = ['NO', 'SE', 'DK', 'IT'];
  sel.innerHTML = multi.slice(0, 3).map(c => group(LAND[c], of(c))).join('') + group('Italy', of('IT')) + group('Other countries', Object.keys(Z).filter(k => !multi.includes(Z[k][1])).sort((a, b) => Z[a][0].localeCompare(Z[b][0])));
  sel.value = S.zone;
  const open = () => !box.hidden, code = z => (/^[A-Z]{2}\d$/.test(z) ? z : Z[z][0]), title = z => (/^[A-Z]{2}\d$/.test(z) ? `${z}, ${Z[z][0]}` : Z[z][0]);
  const li = (hours, V) => `<ol>${hours.map(h => `<li><span>${h === V.hour ? `<em>Now</em>, to ${clock(h.t + HOUR, V.tz)}` : span(h.t, V.tz)}</span><b>${n1(h.eur)}</b></li>`).join('')}</ol>`;

  function answer(V, now) {
    const z = V.zone, where = `<h2 id="paTitle">Power price now: ${esc(title(z))}</h2>`;
    if (S.gone && !S.d) return where + '<p class="pa-miss"><b>The prices could not be loaded.</b> The figures exist, but did not reach this page.</p><button type="button" class="pa-again" data-pa-again>Try again</button>';
    if (!S.d) return where + '<p class="sub">Loading today\u2019s prices…</p>';
    if (z === 'GB') return where + '<p class="pa-miss"><b>We have no day-ahead price for Great Britain.</b> The Elexon market index stands further down when it is published.</p>';
    const h = V.hour, tz = V.tz, src = h || V.today[V.today.length - 1], file = now - Date.parse(S.d.generated), got = src ? now - Date.parse(src.at) : NaN, parts = [], part = h && h.q && h.q.length === 2 ? 'half' : 'quarter';
    if (h) parts.push(`<p class="pa-when">Now, ${span(h.t, tz)} local time</p><p class="pa-big"><b>${n1(h.eur)}</b> <span>EUR/MWh</span></p>
<p class="pa-kwh"><b>${(h.eur / 10).toFixed(2).replace(/^-/, '\u2212')}</b> euro cents per kWh${h.local != null ? ` · <b>${h.local.toFixed(2).replace(/^-/, '\u2212')}</b> ${esc(h.cur)} per kWh` : ''}<small>The market price, without tax, grid fee and support. Not what your bill says.</small></p>${levelText(V.level)}
${V.quarter ? `<p class="pa-small">This ${part}-hour, ${span(V.quarter.t, tz, V.quarter.len)}: ${n1(V.quarter.eur)} EUR/MWh. The hour is the average of its ${h.q.length} ${part}-hours.</p>` : ''}`);
    else parts.push(`<p class="pa-miss"><b>We have no price for this hour.</b> ${V.hours.length ? `The newest we have is for ${esc(new Date(V.hours[V.hours.length - 1].t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: tz }))}, ${span(V.hours[V.hours.length - 1].t, tz)}.` : 'No prices for this zone have reached us.'}</p>`);
    const cards = [], E = V.ends, F = V.ends2;
    if (E.cheap.length) cards.push(`<div class="pa-card"><h3>Cheapest left today</h3>${li(E.cheap, V)}</div><div class="pa-card"><h3>Dearest left today</h3>${li(E.dear, V)}</div>`);
    else if (V.left.length) cards.push('<div class="pa-card"><h3>Left today</h3><p>This is the last hour of today.</p></div>');
    if (F.cheap.length) { const a = mean(V.tomorrow.map(x => x.eur)), b = V.today.length >= 20 ? mean(V.today.map(x => x.eur)) : null;
      cards.push(`<div class="pa-card"><h3>Cheapest tomorrow</h3>${li(F.cheap, V)}</div><div class="pa-card"><h3>Dearest tomorrow</h3>${li(F.dear, V)}</div>`);
      parts.push('@'); parts.push(`<p class="pa-small">Tomorrow\u2019s average is ${n1(a)} EUR/MWh${b == null ? '' : Math.abs(a - b) < 1 ? ', about the same as today\u2019s' : `, ${n1(Math.abs(a - b))} ${a < b ? 'lower' : 'higher'} than today\u2019s`}.</p>`); }
    else { const cet = +clock(now, 'Europe/Oslo').slice(0, 2); parts.push('@'); parts.push(`<p class="pa-small">${cet < 14 ? 'Tomorrow\u2019s prices usually come around 13:00 Central European Time.' : 'Tomorrow\u2019s prices have not reached us yet.'}</p>`); }
    const link = src && /^https:\/\//.test(src.url || '') ? `<a href="${esc(src.url)}" rel="noopener noreferrer">${esc(src.src)}</a>` : esc(src ? src.src : '');
    parts.push(`<p class="pa-small pa-src">All prices in EUR/MWh: the wholesale day-ahead price. Your supplier\u2019s markup comes on top.${src ? ` Source: ${link}.${got > OLD ? ` Fetched ${ago(got)}; day-ahead prices are set the day before.` : ''}` : ''}${file > OLD ? ` <b>The page\u2019s data file is from ${ago(file)}.</b>` : ''}</p>`);
    return where + parts.join('').replace('@', cards.length ? `<div class="pa-cards">${cards.join('')}</div>` : '');
  }
  function why(V, now) {
    if (!S.d || !V.hour) return '';
    const L = [], N = neighbours(S.d, V.zone, V.hour), list = a => a.map(x => `${esc(code(x.zone))} (${n1(x.eur)})`).join(', '), c = Z[V.zone][1];
    if (N.same.length + N.cheaper.length + N.dearer.length) L.push(['Next to you this hour', [N.same.length && `Same price: ${N.same.map(x => esc(code(x.zone))).join(', ')}.`, N.cheaper.length && `Cheaper: ${list(N.cheaper)}.`, N.dearer.length && `Dearer: ${list(N.dearer)}.`].filter(Boolean).join(' '),
      'Zones joined by a line usually share one price while the line has room, and part when it is full.']);
    if (V.today.length >= 20 && V.yesterday.length >= 20) { const a = mean(V.today.map(x => x.eur)), b = mean(V.yesterday.map(x => x.eur)), by = Math.abs(a - b);
      L.push(['Today and yesterday', `Today\u2019s average is ${n1(a)} EUR/MWh, ${by < 1 ? 'about the same as' : `${n1(by)} ${a < b ? 'lower' : 'higher'} than`} yesterday\u2019s ${n1(b)}.`, '']); }
    const rows = S.eg && g.OvInsights ? OvInsights.hourRows(S.eg)[c] : null, G = generation(rows, now), name = land(c);
    if (S.eg === null) L.push(['Power being made', NordlData.lost(EG) ? 'The generation figures could not be loaded.' : '', '']);
    else if (G) { const one = (k, t) => G.avg[k] == null || G.last[k] == null || (k !== 'load' && Math.max(G.avg[k], G.last[k]) < 50) ? null : `${t} ${gw(G.last[k])} (average ${gw(G.avg[k])})`, x = [one('wind', 'wind'), one('solar', 'solar'), one('load', 'demand')].filter(Boolean), age = now - G.last.t - HOUR;
      if (x.length) L.push([`${name}, ${span(G.last.t, V.tz)}${age > OLD ? ' (' + ago(age) + ')' : ''}`, `${x.join(', ').replace(/^./, m => m.toUpperCase())}.`, `Averages over ${G.n} hours. For the whole country. Source: ${esc(G.last.src)}.`]); }
    else if (S.eg) L.push([`Power being made in ${name}`, 'We have no complete generation figures from the last day.', '']);
    const R = S.d.reservoirs, r = R && R.zones && R.zones[V.zone];
    if (r && num(r.fill)) L.push([`Reservoirs in ${V.zone}`, `${Math.round(r.fill * 100)} % full${num(r.normal) ? `; the median for this week of the year is ${Math.round(r.normal * 100)} %` : ''}.`, `Week ${R.week}, ${R.year}. Source: NVE.${R.stale ? ' Older figure kept, the newest could not be fetched.' : ''}`]);
    const ok = L.filter(x => x[1]);
    return ok.length ? `<h3 id="paWhyTitle">What we can see behind it</h3><p class="pa-small">Figures that belong to the price. They do not prove what set it.</p><dl>${ok.map(([k, t, note]) => `<div><dt>${esc(k)}</dt><dd>${t}${note ? `<small>${note}</small>` : ''}</dd></div>`).join('')}</dl>` : '';
  }
  function table(V) {
    const t = $('paTable'); if (!t || !$('paTableFold').open) return;
    const rows = [...V.today, ...V.tomorrow], loc = rows.some(h => h.local != null) ? rows.find(h => h.cur).cur : null, q = rows.some(h => h.q);
    t.innerHTML = rows.length ? `<table><caption>${esc(title(V.zone))}, local time. ${[...new Set(rows.map(h => h.src))].map(esc).join('; ')}.</caption><thead><tr><th scope="col">Day</th><th scope="col">Hour</th><th scope="col">EUR/MWh</th><th scope="col">Cents/kWh</th>${loc ? `<th scope="col">${esc(loc)}/kWh</th>` : ''}${q ? '<th scope="col">Quarter-hours, EUR/MWh</th>' : ''}</tr></thead><tbody>${rows.map(h => `<tr><td>${dayOf(h.t, V.tz)}</td><th scope="row">${span(h.t, V.tz)}</th><td>${h.eur.toFixed(2)}</td><td>${(h.eur / 10).toFixed(3)}</td>${loc ? `<td>${h.local != null ? h.local.toFixed(3) : 'not given'}</td>` : ''}${q ? `<td>${h.q ? h.q.map(x => x.toFixed(2)).join(' · ') : 'not given'}</td>` : ''}</tr>`).join('')}</tbody></table>` : '<p class="sub">No hourly prices for this zone today.</p>';
  }
  function put(id, html) {   // changed parts only, and the keyboard keeps its place
    const e = $(id); if (e.dataset.was === html) return; const a = document.activeElement, i = e.contains(a) ? [...e.querySelectorAll('a,button')].indexOf(a) : -1;
    e.innerHTML = html; e.dataset.was = html; if (i >= 0) { const b = e.querySelectorAll('a,button')[i]; if (b) b.focus({ preventScroll: true }); }
  }
  function draw() {
    if (!open()) return; const now = Date.now(), V = view(S.d, S.zone, now);
    if (S.eg === undefined && g.NordlData && NordlData.load) { S.eg = false; const got = doc => { S.eg = doc; draw(); }; NordlData.load(EG, got).then(got); }
    $('paGuess').textContent = S.first ? (S.guessed ? `We guessed ${title(S.zone)} from your time zone${of(Z[S.zone][1]).length > 1 ? `, which cannot tell the zones in ${land(Z[S.zone][1])} apart` : ''}. Change it here; the page remembers your choice.` : 'We do not know your zone, so this is only an example. Choose yours here; the page remembers it.') : '';
    put('paAnswer', answer(V, now)); put('paWhy', why(V, now)); table(V);
    const sig = S.zone + '|' + (V.hour ? V.hour.t : 0) + '|' + (S.d ? S.d.generated : ''); if (sig !== S.sig) { S.sig = sig; chart(); }
  }
  function chart() { if (!S.d || typeof renderCurves !== 'function') return; activeZone = S.zone; renderPills(S.d); renderCurves(S.d); }
  function set(z) { if (!Z[z]) return; S.zone = z; S.first = false; sel.value = z; try { localStorage.setItem(KEY, z); } catch { /* private window */ } draw(); dispatchEvent(new Event('nordl:price-zone')); }
  sel.addEventListener('change', () => set(sel.value));
  $('paTableFold')?.addEventListener('toggle', draw);
  box.addEventListener('click', e => { if (e.target.closest('[data-pa-again]') && g.refreshPublished) refreshPublished(); });
  addEventListener('energy:snapshot', e => { S.d = e.detail; S.gone = false; draw(); });
  addEventListener('energy:unavailable', () => { if (!S.d) { S.gone = true; draw(); } });
  addEventListener('nordl:load', e => { if (e.detail.path === EG) draw(); });
  addEventListener('hashchange', () => requestAnimationFrame(draw));
  setInterval(() => { if (!document.hidden) draw(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  if (typeof DATA !== 'undefined' && DATA) S.d = DATA; else if ($('stamp')?.textContent === 'could not load data') S.gone = true;
  g.NordlPrices = { set, has: z => !!Z[z], forChart: (d, z) => forChart(d, z, Date.now()) };
  requestAnimationFrame(draw);
})(typeof window === 'undefined' ? globalThis : window);
