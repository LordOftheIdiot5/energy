/* Demand scenarios (demand-scenarios.html): the power a home needs for heating in the next 48 hours, the same home in other places, and a country's use if it changed.
 * The heating sum is the one the front page has had all along. Everything here is a calculation and says so; reported use stays in a chart of its own.
 * Data: energy.json (MET Norway's forecast per place) and europe-grid-v1.json (reported use per hour). Charts and lists: page-parts.js.
 * The functions at the top draw nothing, so node can test them. */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports, num = v => typeof v === 'number' && isFinite(v), HOUR = 36e5, FEW = 4;
  // Degree hours below 15 °C, kW lost per degree, heat per kWh of power: { heat, power } in kWh
  const home = (degrees, loss, cop) => (num(degrees) && degrees >= 0 && num(loss) && loss >= 0 && num(cop) && cop >= 1 ? { heat: degrees * loss, power: degrees * loss / cop } : null);
  // Use hour by hour if all of it changed, a steady use came, and a part of the busiest hours moved to the quietest. The sum stays the same when use is only moved
  function country(use, pct, steady, shift) {
    const v = use.map(x => (num(x) ? x * (1 + pct / 100) + steady : null)), at = v.map((x, i) => [x, i]).filter(x => x[0] != null).sort((a, b) => b[0] - a[0]); if (!shift || at.length < 2 * FEW) return v;
    let moved = 0; at.slice(0, FEW).forEach(([x, i]) => { moved += x * shift / 100; v[i] = x * (1 - shift / 100); }); at.slice(-FEW).forEach(([, i]) => { v[i] += moved / FEW; }); return v;
  }
  // The reported hours of one country on a whole time axis; an hour that is missing is an empty place.
  // A country in eg.backup comes whole from ENTSO-E while Energy-Charts is hours behind (scripts/grid_backup.py), as on the other pages; by says who reported it
  function hours(eg, k) {
    const own = eg && eg.countries && eg.countries[k], back = eg && eg.backup && eg.backup.countries && eg.backup.countries[k], c = own && back ? { ...own, hourly: back.hourly || [] } : own, by = back ? eg.backup : eg, H = c ? (c.hourly || []).map(r => [Date.parse(r[0]), num(r[1]) && r[1] > 0 ? r[1] : null]).filter(r => isFinite(r[0])) : []; if (!H.some(r => r[1] != null)) return null; const t0 = Math.min(...H.map(r => r[0])), n = (Math.max(...H.map(r => r[0])) - t0) / HOUR + 1, v = new Array(n).fill(null); H.forEach(([t, x]) => { v[(t - t0) / HOUR] = x; }); return { t0, n, v, name: c.name, tz: c.timezone || 'UTC', by: by.attribution || by.provider || '' };
  }
  const api = { home, country, hours };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, esc = N.esc, S = { en: undefined, eg: undefined, zone: 'NO1', land: 'NO' }, put = (id, html) => { const e = $(id); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } }, read = id => $(id).valueAsNumber;
  const n0 = v => Math.round(v).toLocaleString('en-GB').replace('-', '−'), n1 = v => v.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace('-', '−'), kwh = v => (v < 100 ? n1(v) : n0(v)) + ' kWh', again = what => `${what} could not be loaded. <button type="button" class="np-btn" data-again>Try again</button>`, fig = a => a.map(([b, t, s]) => `<div><b>${b}</b><span>${t}</span><small>${s}</small></div>`).join('');
  // A list always shows what the page uses: the browser can empty it or put back an old choice when a visitor returns
  const list = (id, items, now) => { const e = $(id), html = items.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join(''); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } if (e.value !== now) e.value = now; };
  // The first field in a form that is empty or outside its limits, in words
  const wrong = form => { const e = [...$(form).querySelectorAll('input')].find(i => !i.checkValidity()); return e ? `Check “${e.closest('label').firstChild.textContent.trim()}”: type a number from ${(+e.min).toLocaleString('en-GB').replace('-', '−')} to ${(+e.max).toLocaleString('en-GB')}.` : ''; };
  const clock = (t, tz) => new Date(t).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }), when = (t, tz) => `${new Date(t).toLocaleDateString('en-GB', { timeZone: tz, day: 'numeric', month: 'long' })}, ${clock(t, tz)}`;

  function heating() {
    const W = (S.en && S.en.weather) || {}, places = Object.keys(W).filter(z => num(W[z].heatingDegreeHours) && W[z].heatingDegreeHours >= 0).sort(), name = z => `${W[z].place || z} (${z})`, none = html => { put('dsSay', html); ['demandResult', 'dsPlacesSay', 'dsPlaces'].forEach(i => put(i, '')); };
    if (!places.length) return none(S.en === undefined ? 'Loading the weather forecast.' : S.en === null ? again('The weather forecast') : 'We have no weather forecast now.'); if (!places.includes(S.zone)) S.zone = places[0]; list('demandZone', places.map(z => [z, name(z)]), S.zone);
    const bad = wrong('dsHome'); if (bad) return none(esc(bad)); const loss = read('heatLoss'), cop = read('scenarioCop'), w = W[S.zone], r = home(w.heatingDegreeHours, loss, cop), all = places.map(z => [z, home(W[z].heatingDegreeHours, loss, cop).power]).sort((a, b) => b[1] - a[1]), h = w.hours || 48;
    put('dsSay', `This home in ${esc(w.place || S.zone)} would need about <b>${kwh(r.power)}</b> of power for heating in the next ${h} hours, if the forecast is right.`);
    put('demandResult', fig([[kwh(r.heat), 'heat', 'the home loses in the cold hours'], [kwh(r.power), 'power', `with ${+cop.toFixed(2)} kWh of heat from each kWh`], [n1(w.heatingDegreeHours), 'degree hours', 'below 15 °C, added up'], [num(w.windMean) ? n1(w.windMean) + ' m/s' : 'Not known', 'wind, on average', 'for information, not in the sum']]));
    const hi = all[0], lo = all[all.length - 1]; put('dsPlacesSay', all.length < 2 ? '' : hi[1] - lo[1] < .05 ? 'The same home needs about as much power in all the places.' : `The same home needs the most power in ${esc(name(hi[0]))} and the least in ${esc(name(lo[0]))}.`); put('dsPlaces', N.rank(all.map(([z, v]) => [name(z), v, kwh(v), z === S.zone ? 'var(--nl-acc)' : '', z === S.zone ? 'Chosen' : ''])));
  }

  const shape = (v, colour, label, H, word) => ({ n: H.n, series: [{ v: v.map(x => (x == null ? null : x / 1000)), c: colour, bars: true }], ticks: v.map((_, i) => [i, clock(H.t0 + i * HOUR, H.tz)]).filter((_, i) => i % 6 === 0), label, say: i => `<b>${when(H.t0 + i * HOUR, H.tz)}</b>: ${v[i] == null ? 'no figure' : `${n0(v[i])} MW${word}`}.` });
  function land() {
    const C = (S.eg && S.eg.countries) || {}, all = Object.keys(C).map(k => [k, hours(S.eg, k)]).filter(x => x[1] && x[1].v.filter(num).length >= 12).sort((a, b) => a[1].name.localeCompare(b[1].name)), clear = ids => ids.forEach(i => { $(i).replaceChildren(); delete $(i).dataset.is; });
    if (!all.length) { put('dsRealSay', S.eg === undefined ? 'Loading the reported use.' : S.eg === null ? again('The reported use') : 'We have no reported use now.'); clear(['dsReal', 'dsRealSrc', 'dsLandSay', 'dsFigs', 'dsCalc']); $('dsCsv').hidden = true; return; }
    if (!all.some(x => x[0] === S.land)) S.land = all[0][0]; list('dsLand', all.map(([k, h]) => [k, h.name]), S.land); const H = all.find(x => x[0] === S.land)[1], have = H.v.filter(num), sum = a => a.filter(num).reduce((x, y) => x + y, 0), top = v => v.reduce((a, x, i) => (num(x) && (a < 0 || x > v[a]) ? i : a), -1), at = v => clock(H.t0 + top(v) * HOUR, H.tz), a = top(H.v);
    put('dsRealSay', `${esc(H.name)} used <b>${n0(H.v[a])} MW</b> in its busiest hour, from ${when(H.t0 + a * HOUR, H.tz)}. We have ${have.length} hours${have.length < H.n ? `; ${H.n - have.length} between them ${H.n - have.length === 1 ? 'is' : 'are'} missing` : ''}.`);
    N.plot($('dsReal'), { ...shape(H.v, '#2f86c9', `Reported use in ${H.name}, GW, hour by hour`, H, ''), start: a }); put('dsRealSrc', `The scale is in GW (1,000 MW). Hours are the average, in the country’s own time. ${esc(H.by)}`);
    const bad = wrong('dsForm'); $('dsCsv').hidden = !!bad; if (bad) { put('dsLandSay', esc(bad)); clear(['dsFigs', 'dsCalc']); return; }
    const v = country(H.v, read('dsPct'), read('dsSteady'), read('dsShift')), b = top(v), by = v[b] - H.v[a], more = (sum(v) - sum(H.v)) / 1000, sign = x => (x > 0 ? '+' : ''), flat = Math.abs(by) < .5;
    put('dsLandSay', flat && Math.abs(more) < .05 ? 'With these figures the use is the same as reported.' : `The busiest hour would be <b>${n0(v[b])} MW</b>, ${flat ? 'as reported' : `${n0(Math.abs(by))} MW ${by > 0 ? 'more' : 'less'} than reported`}. Over the ${have.length} hours the country would use ${Math.abs(more) < .05 ? 'as much as reported' : `${n1(Math.abs(more))} GWh ${more > 0 ? 'more' : 'less'}`}.`);
    put('dsFigs', fig([[n0(v[b]) + ' MW', 'busiest hour', `from ${at(v)}, calculated`], [sign(by) + n0(by) + ' MW', 'against the reported peak', `${sign(by)}${n1(by / H.v[a] * 100)}%`], [n1(sum(v) / 1000) + ' GWh', 'used in all', `${have.length} hours, calculated`], [n0(Math.min(...v.filter(num))) + ' MW', 'quietest hour', 'calculated']]));
    N.plot($('dsCalc'), { ...shape(v, '#8a63d2', `Calculated use in ${H.name}, GW, hour by hour`, H, ', calculated'), start: b }); S.csv = { H, v };
  }

  /* ---------- together ---------- */
  const ask = () => { [['en', 'data/energy.json', heating], ['eg', 'data/europe-grid-v1.json', land]].forEach(([q, path, draw]) => { if (S[q]) return; S[q] = undefined; const got = d => { if (d || !S[q]) S[q] = d || null; draw(); }; g.NordlData.load(path, got).then(got); draw(); }); };
  try { const z = localStorage.getItem('energy-weather-area'); if (z) S.zone = z; } catch { /* private window */ }
  $('demandZone').addEventListener('change', e => { S.zone = e.target.value; heating(); }); $('dsLand').addEventListener('change', e => { S.land = e.target.value; land(); }); $('dsHome').addEventListener('input', heating); $('dsForm').addEventListener('input', land); ['dsHome', 'dsForm'].forEach(i => $(i).addEventListener('submit', e => e.preventDefault()));
  $('dsCsv').addEventListener('click', () => { const { H, v } = S.csv; N.csv(`nordl-calculation-${S.land}.csv`, ['hour_utc', 'country', 'calculated_use_mw', 'change_pct', 'new_steady_mw', 'moved_pct', 'kind', 'based_on'], v.map((x, i) => [new Date(H.t0 + i * HOUR).toISOString(), H.name, x == null ? null : Math.round(x * 10) / 10, read('dsPct'), read('dsSteady'), read('dsShift'), 'calculation, not a measurement', H.by])); });
  document.addEventListener('click', e => { if (e.target.closest('[data-again]')) ask(); }); addEventListener('pageshow', () => { heating(); land(); }); ask();
})(typeof window === 'undefined' ? globalThis : window);
