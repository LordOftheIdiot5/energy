// Gas use and gas supply per country, from ENTSOG's daily flows (data/entsog-gas-flows-v1.json), for the overview page.
// Hourly flows are not used: in many countries only some operators report by the hour, so a sum of them is far too low.
// Which figure a country gets was decided against official statistics (scripts/gas_use_check.py, data/gas-use-check-v1.json):
// reported use, or the balance of flows (calculated), or none. A day counts only when it is complete:
//   - the file was collected at least SETTLE_H hours after the gas day ended (before that the day is still filling up),
//   - every operator that normally reports is there (`incomplete` in the file), and every usual field has a value,
//   - it is not under LOW of the middle of the week before: a large operator is missing then, or we cannot tell.
// Without a complete day in the last MAX_AGE_D days the country has no figure. Nothing is filled in or scaled up.
// A country without a daily figure may still be known to use no gas, or very little: only from Eurostat's yearly figures
// (scripts/gas_use_yearly.py, data/gas-use-yearly-v1.json), never because a feed is empty, missing or old. Yearly amounts are
// only told in words; they never enter `value`, the totals or the list of highest and lowest.
// Between the two stands `monthly`: the average per day over one of the newest finished months (scripts/gas_use_monthly.py,
// data/gas-use-monthly-v1.json). Also kept out of `value`, the totals and the lists. The order for a country is: daily, known to use
// no gas or very little, monthly, not known. (No gas comes before monthly: a month of a country that uses 2 % says less.)
(function (root) {
  'use strict';
  const SETTLE_H = 12, MAX_AGE_D = 5, LOW = .5, USUAL = .8;
  const USE = ['finalConsumers', 'distribution'], IN = ['production', 'lng', 'storageWithdrawal', 'imports', 'otherEntry'], OUT = ['storageInjection', 'exports', 'otherExit'];
  const SUPPLY = ['production', 'lng', 'storageWithdrawal'], DAY = 86400e3, num = v => typeof v === 'number' && isFinite(v);
  const code = k => k === 'UK' ? 'GB' : k, sum = a => a.reduce((x, y) => x + y, 0);
  const middle = a => { const s = a.slice().sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
  const ended = day => Date.parse(day + 'T05:00:00Z') + DAY;   // a gas day runs from 06:00 to 06:00 Brussels time
  const nice = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

  // The complete days of one country for some fields: [{day, value}], where value(row) gives the figure
  function complete(country, days, fields, at, value, swings) {
    const F = ['day', ...at.fields], rows = (country.rows || []).filter(r => days.includes(r[0])).map(r => Object.fromEntries(F.map((f, i) => [f, r[i]])));
    const usual = fields.filter(f => rows.filter(r => num(r[f])).length >= USUAL * rows.length), bad = country.incomplete || {}, out = [];
    if (!usual.length) return { usual, days: out };
    const all = rows.map(r => usual.every(f => num(r[f])) ? value(r) : null);
    rows.forEach((r, i) => {
      if (all[i] == null || (bad[r.day] || []).some(f => fields.includes(f))) return;
      const week = all.slice(Math.max(0, i - 7), i).filter(num);
      if (!swings && week.length >= 3 && all[i] < LOW * middle(week)) return;
      out.push({ day: r.day, value: all[i] });
    });
    return { usual, days: out };
  }

  function model(flows, check, now, yearly, monthly) {
    if (!flows || !flows.countries || !Array.isArray(flows.rowFields) || !check || !check.countries) return null;
    now = now || Date.now();
    const at = { fields: flows.rowFields.slice(1) }, got = Date.parse(flows.collectedAt), C = {};
    const days = (flows.days || []).filter(d => ended(d) + SETTLE_H * 3600e3 <= got), recent = d => now - ended(d) <= MAX_AGE_D * DAY;
    const t = (r, L) => sum(L.map(f => r[f] || 0));
    Object.keys(Object.assign({}, check.countries, flows.countries)).forEach(k0 => {
      const c = flows.countries[k0], rule = check.countries[k0], k = code(k0), name = k === 'GB' ? 'Great Britain' : (rule || c).name;
      const o = C[k] = { code: k, name, day: null, value: null, calculated: false, why: null, byDay: {}, share: null };
      if (!rule) { o.why = `${name}'s figures have not been checked against official statistics yet.`; return; }
      if (!rule.method) { o.why = rule.why; o.never = true; return; }
      o.calculated = rule.method === 'balance'; o.share = rule[rule.method].share; o.note = rule.note || '';
      const L = !c ? [] : (o.calculated ? complete(c, days, [...IN, ...OUT], at, r => t(r, IN) - t(r, OUT)) : complete(c, days, USE, at, r => t(r, USE))).days.filter(x => x.value > 0);
      L.forEach(x => { o.byDay[x.day] = x.value; });
      const last = L[L.length - 1];
      if (last && recent(last.day)) { o.day = last.day; o.value = last.value; } else o.why = `No complete gas day from ${name} in the last ${MAX_AGE_D} days.`;
    });
    // Yearly: is it known that a country uses no gas, or very little?
    const year = new Date(now).getUTCFullYear(), Y = yearly && yearly.countries || {};
    Object.entries(Y).forEach(([k, y]) => {
      const o = C[k] || (C[k] = { code: k, name: y.name, day: null, value: null, calculated: false, byDay: {}, share: null, why: `ENTSOG\u2019s daily figures have no gas use for ${y.name}.` });
      if (o.value != null) return;
      if (!(year - y.year <= yearly.maxYears)) { o.why += ` The newest yearly figure is from ${y.year}, too old to use.`; return; }
      const amount = y.gwh >= 9950 ? Math.round(y.gwh / 1000) + ' TWh' : (y.gwh / 1000).toFixed(1) + ' TWh', own = y.energyIndustryPct > 50 ? ` ${y.energyIndustryPct} % of it was used by the energy industry itself, for example to produce oil and gas.` : '';
      const share = `${y.sharePct} % of all the energy ${o.name} used`, note = y.note ? ' ' + y.note : '';
      if (!o.share && (y.state === 'none' || y.state === 'little')) {
        o.little = y.state; o.year = y.year;
        o.why = (y.state === 'none' ? `None used, imported or produced in ${y.year}.` : `${amount} in the whole of ${y.year}, ${share}.${own}`) + ` Yearly figure from Eurostat.${note}`;
      } else if (y.gwh > 0) o.why += ` In the whole of ${y.year} it was ${amount}, ${share} (Eurostat, yearly).${own}${note}`;
    });
    // Monthly: only a country whose months add up to its official year, and only a month that is still recent
    Object.entries(monthly && monthly.countries || {}).forEach(([k, m]) => {
      const o = C[k] || (C[k] = { code: k, name: m.name, day: null, value: null, calculated: false, byDay: {}, share: null, why: `ENTSOG\u2019s daily figures have no gas use for ${m.name}.` });
      if (o.value != null || o.little) return;
      const S = monthly.sources[m.source], [y, q] = m.month.split('-').map(Number), n = new Date(now), age = n.getUTCFullYear() * 12 + n.getUTCMonth() - (y * 12 + q - 1);
      if (!m.trusted) { o.why += ` There are monthly figures, but they do not fit the official yearly figure${Object.keys(m.yearCheck).length ? ` (${Object.entries(m.yearCheck).sort().reverse().slice(0, 2).map(([a, r]) => `${Math.round(r * 100)} % in ${a}`).join(', ')})` : ''}, so we do not show them.`; return; }
      if (age < 1 || age > monthly.maxMonths) { o.why += ` The newest monthly figure is from ${month(m.month)}, too old to show as current.`; return; }
      o.monthly = { value: m.gwhPerDay, month: m.month, source: S.short, estimated: m.estimated, text: `average per day in ${month(m.month)}, ${S.short}${m.estimated ? ' (estimated)' : ''}` };
    });
    // LNG and storage may truly drop from one day to the next, so there `incomplete` decides alone when the file has it.
    // Supply for Europe: only days on which every country that normally reports supply is complete
    const per = Object.entries(flows.countries).map(([k, c]) => {
      const pipe = {}; ((c.neighbours || {}).unspecified || []).forEach(x => { pipe[x[0]] = x[1]; });
      const own = complete(c, days, SUPPLY, at, r => t(r, SUPPLY), !!c.incomplete), pipes = Object.values(pipe).filter(num).length >= USUAL * days.length;
      const ok = new Set(own.days.map(x => x.day)), rows = Object.fromEntries((c.rows || []).map(r => [r[0], Object.fromEntries(at.fields.map((f, i) => [f, r[i + 1]]))]));
      return { k: code(k), name: code(k) === 'GB' ? 'Great Britain' : c.name, on: own.usual.length > 0 || pipes, row: d => rows[d] || {}, out: d => pipe[d] || 0,
        ok: d => (!own.usual.length || ok.has(d)) && (!pipes || num(pipe[d]) && !((c.incomplete || {})[d] || []).includes('imports')) };
    }).filter(c => c.on);
    const series = days.map(d => ({ d, missing: per.filter(c => !c.ok(d)).map(c => c.name), lng: sum(per.map(c => c.row(d).lng || 0)), storage: sum(per.map(c => c.row(d).storageWithdrawal || 0)),
      production: sum(per.map(c => c.row(d).production || 0)), outside: sum(per.map(c => c.out(d))) })), good = series.filter(s => !s.missing.length), last = good[good.length - 1];
    const supply = last && recent(last.d) ? Object.assign({}, last, { n: per.length, top: per.map(c => ({ name: c.name, lng: c.row(last.d).lng || 0 })).filter(x => x.lng > 0).sort((a, b) => b.lng - a.lng).slice(0, 4) }) : null;
    const shown = Object.values(C).filter(c => c.value != null), D = shown.map(c => c.day).sort(), trusted = Object.values(C).filter(c => !c.never && c.share != null);
    return { C, supply, series, days, total: sum(shown.map(c => c.value)), n: shown.length, of: Object.keys(C).length, first: D[0] || null, last: D[D.length - 1] || null,
      grey: Object.values(C).filter(c => c.value == null && !c.little && !c.monthly).map(c => c.code), monthly: Object.values(C).filter(c => c.monthly).map(c => c.code), little: Object.values(C).filter(c => c.little).map(c => c.code), checkedAt: check.checkedAt, attribution: flows.attribution,
      usedOn: d => trusted.length && trusted.every(c => c.byDay[d] != null) ? sum(trusted.map(c => c.byDay[d])) : null, trusted: trusted.length, never: Object.values(C).filter(c => c.never).map(c => c.name) };
  }
  const month = m => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const LITTLE = { none: 'Uses no gas', little: 'Uses very little gas' };
  const range = m => !m || !m.first ? '' : m.first === m.last ? `Gas day ${nice(m.last)}` : `Gas days ${nice(m.first)} to ${nice(m.last)}`;
  const api = { SETTLE_H, MAX_AGE_D, LITTLE, YEARLY: 'data/gas-use-yearly-v1.json', MONTHLY: 'data/gas-use-monthly-v1.json', model, range, nice, CHECK: 'data/gas-use-check-v1.json', FLOWS: 'data/entsog-gas-flows-v1.json' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NordlGasUse = api;
})(typeof window === 'undefined' ? globalThis : window);
