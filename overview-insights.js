/* Nordl Energy overview: plain-language insights computed from the collected data only (no AI model).
 * explain()     one or two sentences on why the renewable share is where it is now
 * markers()     notable hours of the last 24 (solar and wind peaks, most and least renewable hour, flow reversals,
 *               the largest single flow, price highs and lows, negative prices) for the playback bar
 * freshness()   "Data 14:45 UTC · 27 of 31 countries from the last 7 hours" (age shown only when older than 2 hours)
 * picture()     the time most of the generation shown is from, and whether that is too old to be called "right now"
 * frequency()   grid frequency summary (Hz, deviation in mHz, last 30 minutes, one-line meaning)
 * utilisation() output now / installed capacity per fuel, for Europe and per country
 * plantsNow()   large plants with an ESTIMATED output: installed MW x that fuel's utilisation in that country now
 * Works in the browser (window.OvInsights) and in node (module.exports) so the templates are unit-tested. */
(function (g) {
  'use strict';
  // Two limits. 2 hours: age notes, LIVE and "right now". 7 hours: a country counts as reporting (ENTSO-E data arrives 2-6 h late)
  const FRESH_HOURS = 2, REPORT_HOURS = 7, AGE_NOTE_MS = FRESH_HOURS * 3600e3;
  const hk = t => { const d = new Date(t); return isNaN(d) ? '' : d.toISOString().slice(0, 13); };
  const hl = k => k.slice(11, 13) + ':00';
  const num = v => v != null && isFinite(v);
  const r0 = v => Math.round(v).toLocaleString('en-GB');
  const gw = mw => { const v = mw / 1000; return (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('en-GB'); };
  const mean = a => { const v = a.filter(num); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const eur = v => (v < 0 ? '−€' : '€') + r0(Math.abs(v));

  /* ---------- 0. Hourly generation: hours with a hole, and the same countries in every hour ---------- */
  // c: a country of europe-grid-v1.json; fields: its hourlyFields. One entry per hour: { h, mix (MW per group), load, gap }.
  // gap names the groups that are missing in that hour although the country reports them and they are normally over 5 % of
  // its generation (the newest reading or the middle hour, whichever is higher). With a gap the rest is not the country's mix:
  // no share, CO2 or total may be made from it. A group the country never reports is no gap; a small one is left out.
  const MAIN_GROUP = 0.05, HALF = 0.5;
  function hourMix(c, fields) {
    const rows = (c && c.hourly) || [], now = (c && c.latest && c.latest.mixMw) || {}, at = {};
    fields.forEach((f, i) => { if (f.endsWith('Mw') && f !== 'loadMw' && f !== 'netImportMw') at[f.slice(0, -2)] = i + 1; });
    const load = fields.indexOf('loadMw') + 1, size = {};
    ((c && c.groupsReported) || Object.keys(now)).filter(g => at[g]).forEach(g => {
      const v = rows.map(r => r[at[g]]).filter(num).sort((a, b) => a - b);
      size[g] = Math.max(0, num(now[g]) ? now[g] : 0, v.length ? v[Math.floor(v.length / 2)] : 0);
    });
    const all = Object.values(size).reduce((a, b) => a + b, 0), main = Object.keys(size).filter(g => size[g] > MAIN_GROUP * all);
    return rows.map(r => {
      const mix = {}; Object.keys(at).forEach(g => { if (num(r[at[g]])) mix[g] = r[at[g]]; });
      return { h: hk(r[0]), mix, load: num(r[load]) ? r[load] : null, gap: main.filter(g => mix[g] == null) };
    });
  }
  // Two sources hold hours: Energy-Charts (eg.countries) and ENTSO-E for countries shown from it (eg.backup). They are joined hour by
  // hour, one source per country and hour, never an average. The source of the country's newest figure wins an hour that both have
  // whole, so the line ends where the headline is and changes source once at most, far back; the other fills what it lacks.
  // JOIN: the countries where the two were compared (20-24 Dec 2026, 12-90 shared hours each) and 9 of 10 shared hours are within
  // 3 points of renewable share and 5 % of generation and demand. Slovenia is not (demand 7 %). The rest have no ENTSO-E hours here.
  // Germany: ENTSO-E's area includes Luxembourg, which is within the limit (generation 1.4 % less, demand 1.0 % more).
  const JOIN = 'AT BA BE CZ DE ES FI FR HR HU IT LT LV MK NO PL PT RO SE SK'.split(' '), JOIN_SHARE = 3, JOIN_PCT = 5;
  const RENEW = ['hydro', 'windOnshore', 'windOffshore', 'wind', 'solar', 'biomass'], plus = v => (v > 0 ? v : 0);
  const genOf = m => Object.values(m).reduce((a, v) => a + plus(v), 0), renOf = m => Object.keys(m).reduce((a, g) => a + (RENEW.includes(g) ? plus(m[g]) : 0), 0) / genOf(m) * 100;
  const wholeHour = r => !!r && !r.gap.length && genOf(r.mix) > 0;
  // the hours both have whole in this file must agree too (from 3 hours on, by the middle one): figures can go wrong later
  function agree(a, b) {
    const d = [[], [], []];
    Object.keys(a).forEach(h => { const x = a[h], y = b[h]; if (!wholeHour(x) || !wholeHour(y)) return;
      d[0].push(Math.abs(renOf(x.mix) - renOf(y.mix))); d[1].push(Math.abs(genOf(x.mix) / genOf(y.mix) - 1) * 100);
      if (x.load > 0 && y.load > 0) d[2].push(Math.abs(x.load / y.load - 1) * 100); });
    const mid = v => v.sort((p, q) => p - q)[Math.floor(v.length / 2)];
    return d[0].length < 3 || (mid(d[0]) <= JOIN_SHARE && mid(d[1]) <= JOIN_PCT && !(mid(d[2]) > JOIN_PCT));
  }
  // code -> hours in order: { h, mix, load, gap, src }
  function hourRows(eg) {
    const F = eg && eg.hourlyFields, main = (eg && eg.countries) || {}, back = (eg && eg.backup && eg.backup.countries) || {}, out = {}; if (!F) return out;
    new Set(Object.keys(main).concat(Object.keys(back))).forEach(k => {
      const read = (c, src) => Object.fromEntries(hourMix(c, F).map(r => [r.h, Object.assign(r, { src })]));
      const a = read(main[k], 'Energy-Charts'), b = read(back[k], 'ENTSO-E'), lead = back[k] ? b : a, rest = back[k] && JOIN.includes(k) && agree(a, b) ? a : {};
      out[k] = [...new Set(Object.keys(lead).concat(Object.keys(rest)))].sort().map(h => (!wholeHour(lead[h]) && wholeHour(rest[h]) ? rest[h] : lead[h] || rest[h]));
    });
    return out;
  }
  // The hours the European lines cover: at most 24 in a row. Countries start and end at different hours and the line holds only those
  // with every hour, so more hours cost countries. Taken is the run with the most hours x generation; of the runs within 2 % of
  // that, the newest. Runs under 6 hours, or with under half of the generation, count only when there is no other.
  // now: hours that began more than 36 hours before it are left out, whatever their source.
  const LINE_HOURS = 36;
  function lineHours(C, most, now) {
    const all = Object.values(C).filter(c => c.genMw > 0 && !c.first), sum = a => a.reduce((x, c) => x + c.genMw, 0), whole = (c, h) => !!c.byHour[h] && num(c.byHour[h].gen);
    const seen = [...new Set(all.flatMap(c => Object.keys(c.byHour).filter(h => whole(c, h))))].filter(h => now == null || now - Date.parse(h + ':00:00Z') <= LINE_HOURS * 3600e3).sort(); if (!seen.length) return [];
    const t = h => Date.parse(h + ':00:00Z'), axis = []; for (let x = t(seen[0]); x <= t(seen[seen.length - 1]); x += 3600e3) axis.push(hk(x));
    const runs = [], half = HALF * sum(all);
    axis.forEach((h, e) => { let left = all; for (let n = 1; n <= (most || 24) && n <= e + 1 && left.length; n++) { left = left.filter(c => whole(c, axis[e - n + 1])); const mw = sum(left); if (mw) runs.push({ e, n, mw, score: mw * n }); } });
    const good = runs.filter(r => r.mw >= half && r.n >= 6), ok = good.length ? good : runs, best = Math.max(...ok.map(r => r.score));
    const r = ok.filter(x => x.score >= 0.98 * best).sort((a, b) => b.e - a.e || b.score - a.score)[0];
    return axis.slice(r.e - r.n + 1, r.e + 1);
  }
  // The countries with a whole mix in every one of these hours. C: code -> { name, genMw (now), byHour: { h: { gen } } }.
  // share: their part of the generation of all countries with a figure now. Under half of it, no European line or average.
  // first: figures that are often corrected later (generation-now.js) are in no European line
  function sameCountries(C, hours) {
    const all = Object.keys(C).filter(k => C[k].genMw > 0 && !C[k].first), total = k => k.reduce((a, x) => a + C[x].genMw, 0);
    const codes = hours.length ? all.filter(k => hours.every(h => C[k].byHour[h] && num(C[k].byHour[h].gen) && !C[k].byHour[h].first)) : [];
    const share = all.length ? total(codes) / total(all) : 0;
    return { codes, n: codes.length, of: all.length, share, enough: share >= HALF, whole: codes.length === all.length,
      missing: all.filter(k => !codes.includes(k)).sort((a, b) => C[b].genMw - C[a].genMw).map(k => C[k].name || k) };
  }

  /* ---------- 1. Why it's like this ---------- */
  // now: { ren (% of generation), groups: { wind, solar, ... } in MW }; series: hourly [{ h, ren, groups }]; when: "at 01:45 UTC" when the figures are old
  // same: set when the series does not hold every country: { n, enough, ren, groups } of its own countries now. The comparison is then
  // between those countries and themselves, and says so; with under half of the generation there is none.
  function explain(now, series, when, same) {
    if (!now || !num(now.ren) || !Array.isArray(series)) return '';
    const S = same && !same.enough ? [] : series.filter(s => s && num(s.ren)), ref = same || now;
    const avg = mean(S.map(s => s.ren));
    const d = avg == null || !num(ref.ren) ? 0 : ref.ren - avg, dir = avg == null || Math.abs(d) < 3 ? 0 : d > 0 ? 1 : -1;
    let first = when ? `Renewables supplied ${r0(now.ren)} % of the power generated ${when}` : `Renewables supply ${r0(now.ren)} % of the power generated right now`;
    if (same && !same.enough) return first + '.';
    if (avg != null && S.length >= 6) {
      if (same && num(same.ren)) first += `; in the ${same.n} countries with figures for every hour it ${when ? 'was' : 'is'} ${r0(same.ren)} %`;
      first += `, ${dir === 0 ? 'close to' : dir > 0 ? 'above' : 'below'} ${same ? 'their' : 'the'} ${S.length}-hour average of ${r0(avg)} %`;
    }
    first += '.';
    const G = ref.groups || {}, reasons = [];
    // wind against its own average over the same hours
    const wAvg = mean(S.map(s => (s.groups || {}).wind)), w = G.wind;
    if (num(w) && wAvg > 1000) {
      const q = w / wAvg;
      if (q < 0.75 && dir <= 0) reasons.push({ k: Math.abs(1 - q), t: `wind is light at ${gw(w)} GW, against ${gw(wAvg)} GW on average over the period` });
      if (q > 1.25 && dir >= 0) reasons.push({ k: Math.abs(1 - q), t: `wind is strong at ${gw(w)} GW, against ${gw(wAvg)} GW on average over the period` });
    }
    // solar against its peak in the same hours
    let pk = null; S.forEach(s => { const v = (s.groups || {}).solar; if (num(v) && (!pk || v > pk.v)) pk = { v, h: s.h }; });
    const so = G.solar;
    if (num(so) && pk && pk.v >= 1000) {
      if (so < pk.v * 0.1 && dir <= 0) reasons.push({ k: 1 - so / pk.v, t: `solar is down to ${gw(so)} GW after its ${gw(pk.v)} GW peak at ${hl(pk.h)} UTC` });
      if (so >= pk.v * 0.8 && dir >= 0) reasons.push({ k: so / pk.v, t: `solar is near its daily high at ${gw(so)} GW` });
    }
    reasons.sort((a, b) => b.k - a.k);
    const top = reasons.slice(0, 2).map(r => r.t);
    return top.length ? first + ' ' + cap(top.join(', and ')) + '.' : first;
  }

  /* ---------- 2. Notable hours ---------- */
  // inp: { hours: ['2026-12-22T05', ...], series, flows (europe-grid flows section), zh: { zone: { hourKey: eur } },
  //        zoneName: zone -> label, names: code -> country name, scope: ' in 24 countries' when the series is not all of Europe }
  const RANK = { negative: 100, flowMax: 80, solarPeak: 70, windPeak: 65, renMax: 60, renMin: 55, reversal: 50, priceHigh: 45, priceLow: 40 };
  function markers(inp) {
    const H = (inp && inp.hours) || [], idx = {}; H.forEach((h, i) => { idx[h] = i; });
    const S = inp.series || [], names = inp.names || {}, of = inp.scope || '', nm = c => names[c] || c, out = [];
    // details name the day when the hour is not today, or without inp.now not on the newest hour's day ("at 20:00 UTC yesterday")
    const today = inp.now != null ? new Date(inp.now).toISOString().slice(0, 10) : (H[H.length - 1] || '').slice(0, 10), before = today && new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10);
    const at = h => { const d = h.slice(0, 10); return `at ${hl(h)} UTC${d >= today ? '' : d === before ? ' yesterday' : ' on ' + new Date(d).toUTCString().slice(5, 11).replace(/^0/, '')}`; };
    const add = (kind, h, chip, detail) => { if (idx[h] == null) return; out.push({ kind, i: idx[h], h, chip, detail, rank: RANK[kind] }); };
    const argmax = f => { let b = null; S.forEach(s => { const v = f(s); if (num(v) && (!b || v > b.v)) b = { v, h: s.h }; }); return b; };
    const sp = argmax(s => (s.groups || {}).solar);
    if (sp && sp.v >= 500) add('solarPeak', sp.h, `Solar peak ${hl(sp.h)}`, `Solar output${of} peaked at ${gw(sp.v)} GW ${at(sp.h)}`);
    const wp = argmax(s => (s.groups || {}).wind);
    if (wp && wp.v >= 500) add('windPeak', wp.h, `Wind peak ${hl(wp.h)}`, `Wind output${of} peaked at ${gw(wp.v)} GW ${at(wp.h)}`);
    const rx = argmax(s => s.ren), rn = argmax(s => num(s.ren) ? -s.ren : null);
    if (rx && rn && rx.v + rn.v >= 2) {
      add('renMax', rx.h, `Most renewable ${hl(rx.h)}`, `The greenest hour${of}: ${r0(rx.v)} % renewable ${at(rx.h)}`);
      add('renMin', rn.h, `Least renewable ${hl(rn.h)}`, `The least renewable hour${of}: ${r0(-rn.v)} % ${at(rn.h)}`);
    }
    // cross-border flows: Energy-Charts sign, positive = import into the reporting country
    let big = null; const rev = {};
    Object.entries(inp.flows || {}).forEach(([k, f]) => {
      const N = (f && f.neighbours) || [], rows = ((f && f.hourly) || []).map(r => [hk(r[0]), r]).filter(x => idx[x[0]] != null);
      N.forEach((n, j) => {
        if (!n.code) return; let prev = null;
        rows.forEach(([h, r]) => {
          const v = r[j + 1]; if (!num(v)) { prev = null; return; }
          if (!big || Math.abs(v) > big.mw) big = { mw: Math.abs(v), h, from: v > 0 ? n.code : k, to: v > 0 ? k : n.code };
          if (prev && idx[h] === idx[prev.h] + 1 && Math.sign(v) !== Math.sign(prev.v) && Math.abs(v) >= 200 && Math.abs(prev.v) >= 200) {
            const key = [k, n.code].sort().join('-'), swing = Math.abs(v) + Math.abs(prev.v);
            if (!rev[key] || swing > rev[key].swing) rev[key] = { swing, h, from: v > 0 ? n.code : k, to: v > 0 ? k : n.code, mw: Math.abs(v) };
          }
          prev = { h, v };
        });
      });
    });
    if (big && big.mw >= 500) add('flowMax', big.h, `Largest flow ${hl(big.h)}`, `Largest single flow: ${gw(big.mw)} GW from ${nm(big.from)} to ${nm(big.to)} ${at(big.h)}`);
    const rv = Object.values(rev).sort((a, b) => b.swing - a.swing)[0];
    if (rv) add('reversal', rv.h, `Flow turned ${hl(rv.h)}`, `The flow between ${nm(rv.from)} and ${nm(rv.to)} reversed ${at(rv.h)}: ${nm(rv.from)} now sends ${gw(rv.mw)} GW to ${nm(rv.to)}`);
    // prices: the lowest and highest zone-hour, and how many zones went below zero
    let lo = null, hi = null; const neg = {};
    Object.entries(inp.zh || {}).forEach(([z, byH]) => Object.entries(byH || {}).forEach(([h, v]) => {
      if (idx[h] == null || !num(v)) return;
      if (!lo || v < lo.v) lo = { v, h, z }; if (!hi || v > hi.v) hi = { v, h, z };
      if (v < 0) (neg[h] = neg[h] || new Set()).add(z);
    }));
    const zn = z => (inp.zoneName && inp.zoneName(z)) || z;
    if (lo && lo.v < 0) {
      const zones = new Set(); Object.values(neg).forEach(s => s.forEach(z => zones.add(z)));
      add('negative', lo.h, `Negative price ${hl(lo.h)}`, `Prices fell below zero in ${zones.size} zone${zones.size === 1 ? '' : 's'}; lowest ${eur(lo.v)}/MWh in ${zn(lo.z)} ${at(lo.h)}`);
    } else if (lo) add('priceLow', lo.h, `Cheapest ${hl(lo.h)}`, `Cheapest hour: ${eur(lo.v)}/MWh in ${zn(lo.z)} ${at(lo.h)}`);
    if (hi && (!lo || hi.v - lo.v >= 5)) add('priceHigh', hi.h, `Dearest ${hl(hi.h)}`, `Dearest hour: ${eur(hi.v)}/MWh in ${zn(hi.z)} ${at(hi.h)}`);
    return out.sort((a, b) => a.i - b.i || b.rank - a.rank);
  }
  // the n most notable, shown in time order
  function pickChips(list, n) {
    return list.slice().sort((a, b) => b.rank - a.rank).slice(0, n || 6).sort((a, b) => a.i - b.i || b.rank - a.rank);
  }

  /* ---------- 5. Freshness ---------- */
  // times: { code: iso time of that country's newest value }, of: countries in scope
  function freshness(times, of, now) {
    now = now == null ? Date.now() : now;
    const t = Object.values(times || {}).map(x => Date.parse(x)).filter(isFinite);
    if (!t.length) return null;
    const newest = Math.max(...t), up = t.filter(x => now - x <= REPORT_HOURS * 3600e3).length, age = now - newest;
    const hm = new Date(newest).toISOString().slice(11, 16);
    const ago = age > AGE_NOTE_MS ? ` (${age < 48 * 3600e3 ? Math.round(age / 3600e3) + ' h' : Math.round(age / 864e5) + ' days'} ago)` : '';
    return { newest, upToDate: up, of, text: `Data ${hm} UTC${ago} · ${up} of ${of} countries from the last ${REPORT_HOURS} hours` };
  }

  // rows: [{ t: iso time of a country's figures, mw: its generation }]. The time is that of the data, never of the file:
  // half of the generation shown is from this time or older. Past the 2-hour age rule it is not "right now" any more.
  function picture(rows, now) {
    now = now == null ? Date.now() : now;
    const R = (rows || []).map(r => [Date.parse(r.t), r.mw]).filter(r => isFinite(r[0]) && r[1] > 0).sort((a, b) => b[0] - a[0]);
    if (!R.length) return null;
    const half = R.reduce((a, r) => a + r[1], 0) / 2; let sum = 0;
    const t = R.find(r => (sum += r[1]) >= half)[0], d = new Date(t), age = now - t;
    const day = d.toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10) ? '' : d.toUTCString().slice(5, 11).replace(/^0/, '') + ', ';
    return { t, old: age > AGE_NOTE_MS, at: day + d.toISOString().slice(11, 16) + ' UTC', ago: age < 48 * 3600e3 ? Math.round(age / 3600e3) + ' h ago' : Math.round(age / 864e5) + ' days ago' };
  }

  /* ---------- 3. Grid frequency ---------- */
  function frequency(f, now) {
    now = now == null ? Date.now() : now;
    if (!f || !f.latest || !num(f.latest.hz)) return null;
    const t = Date.parse(f.latest.timeUtc); if (!isFinite(t) || now - t > 24 * 3600e3) return null;
    const hz = f.latest.hz, mhz = Math.round((hz - 50) * 1000), a = Math.abs(mhz);
    const rows = (f.minutes || []).filter(r => Array.isArray(r) && num(r[1]) && t - Date.parse(r[0]) <= 30 * 60e3 + 30e3);
    const level = a <= 20 ? 'normal' : a <= 50 ? 'watch' : a <= 200 ? 'alert' : 'emergency';
    const side = mhz < 0 ? 'demand is running ahead of supply, so reserves are raising output' : 'supply is running ahead of demand, so reserves are cutting output';
    const meaning = level === 'normal' ? 'Within 20 mHz of 50 Hz: supply and demand across Continental Europe are closely matched.'
      : level === 'watch' ? `Slightly ${mhz < 0 ? 'below' : 'above'} 50 Hz: ${side}.`
      : level === 'alert' ? `Clearly ${mhz < 0 ? 'below' : 'above'} 50 Hz: ${side} hard.`
      : `More than 200 mHz off 50 Hz: a large imbalance; all primary reserves are in use.`;
    const ms = now - t;
    return { hz, mhz, level, meaning, time: f.latest.timeUtc, spark: rows.map(r => r[1]), lo: rows.length ? Math.min(...rows.map(r => r[2] != null ? r[2] : r[1])) : null,
      hi: rows.length ? Math.max(...rows.map(r => r[3] != null ? r[3] : r[1])) : null, ageNote: ms > AGE_NOTE_MS ? Math.round(ms / 3600e3) + ' h ago' : '' };
  }

  /* ---------- 4. Utilisation and plants running now ---------- */
  const FUELS = [['nuclear', 'Nuclear'], ['hydro', 'Hydro'], ['windOnshore', 'Wind onshore'], ['windOffshore', 'Wind offshore'], ['solar', 'Solar'],
    ['gas', 'Gas'], ['coal', 'Coal & lignite'], ['biomass', 'Biomass'], ['oil', 'Oil']];
  // installed: { code: { gw: { group: GW } } }; mix: { code: { group: MW now } } (Energy-Charts groups)
  function utilisation(installed, mix) {
    const u = {}, acc = {};
    Object.entries(installed || {}).forEach(([k, row]) => {
      const m = (mix || {})[k], G = row && row.gw; if (!m || !G) return;
      FUELS.forEach(([f]) => {
        const inst = G[f], out = m[f]; if (!num(inst) || inst <= 0 || !num(out) || out < 0) return;
        (u[k] = u[k] || {})[f] = Math.min(1, out / (inst * 1000));
        const a = acc[f] = acc[f] || { out: 0, inst: 0, n: 0 }; a.out += out; a.inst += inst * 1000; a.n++;
      });
    });
    const byFuel = FUELS.filter(([f]) => acc[f]).map(([f, name]) => ({ fuel: f, name, nowGw: acc[f].out / 1000, installedGw: acc[f].inst / 1000, pct: Math.min(100, acc[f].out / acc[f].inst * 100), n: acc[f].n }));
    return { u, byFuel };
  }
  function plantsNow(doc, u, n) {
    if (!doc || !Array.isArray(doc.rows) || !Array.isArray(doc.fields)) return [];
    const F = {}; doc.fields.forEach((f, i) => { F[f] = i; });
    return doc.rows.map(r => {
      const c = r[F.country], f = r[F.group], q = u && u[c] && u[c][f];
      return num(q) ? { id: r[F.id], name: r[F.name], country: c, fuel: f, mw: r[F.mw], est: r[F.mw] * q, util: q, wiki: r[F.wiki] } : null;
    }).filter(Boolean).sort((a, b) => b.est - a.est || b.mw - a.mw)
      // at most 2 per country and fuel: every plant of one country-fuel shares the same estimated utilisation
      .filter(function (p) { const k = p.country + p.fuel; this[k] = (this[k] || 0) + 1; return this[k] <= 2; }, {}).slice(0, n || 8);
  }

  const api = { FRESH_HOURS, REPORT_HOURS, LINE_HOURS, hourMix, hourRows, lineHours, sameCountries, explain, markers, pickChips, freshness, picture, frequency, utilisation, plantsNow, FUELS };
  if (typeof module === 'object' && module.exports) module.exports = api; else g.OvInsights = api;
})(typeof window !== 'undefined' ? window : this);
