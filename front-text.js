/* Nordl Energy front page: the headline, the short text and the words around "Why it's like this".
 * Fixed templates, no AI model. Every sentence says only what the figures it is made from can carry:
 *  - "Europe" in the headline needs figures from at least half of the countries; else the headline is neutral
 *  - a source "leads" only when it makes clearly most; two that are close are named together; "other" is never named
 *  - a comparison with the last hours is between the same countries, and says how many
 *  - the word "why" stands only over a text that gives a reason (overview-insights.js explain() decides that)
 *  - figures more than 2 hours old are in the past tense, with their time
 * It makes no figures of its own: totals, shares, ages and prices come from overview-v2.js and overview-insights.js.
 * Works in the browser (window.NordlFrontText) and in node, so that the sentences are tested. */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.NordlFrontText = api; })(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const num = v => v != null && isFinite(v), n0 = v => Math.round(v).toLocaleString('en-GB'), gw = mw => (Math.abs(mw) >= 9950 ? n0(mw / 1000) : (Math.round(mw / 100) / 10).toLocaleString('en-GB')) + ' GW';
  const eur = v => { const r = Math.round(v); return (r < 0 ? '−€' : '€') + n0(Math.abs(r)); };
  const list = a => a.length < 2 ? a[0] || '' : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const mean = a => { const v = a.filter(num); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  const SOURCE = { wind: 'Wind', nuclear: 'Nuclear power', hydro: 'Hydropower', solar: 'Solar power', gas: 'Gas', coal: 'Coal', biomass: 'Biomass' };
  const MANY = 5, CLOSE = 0.02, NOTABLE = 0.25, HOURS = 6;
  // the two largest sources, or null when one that has no name of its own ("other") is among them or first
  function leaders(groups) {
    const g = Object.entries(groups || {}).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]), all = g.reduce((t, x) => t + x[1], 0);
    if (g.length < 2 || !SOURCE[g[0][0]]) return null;
    const near = (g[0][1] - g[1][1]) / all < CLOSE;
    return near && !SOURCE[g[1][0]] ? null : near ? [g[0][0], g[1][0]] : [g[0][0]];
  }
  /* f: { n, of            countries in the total, countries on the map
   *      late             true when some of the n are more than 7 hours old
   *      ren, groups      Europe now: % and MW per group
   *      old              null, or { at: '21:00 UTC', ago: '5 h ago' }
   *      zones, allZones  [{ name, eur }] with a price this hour, cheapest first; how many zones there are
   *      line             null, or { n, whole, hours: [{ ren, groups }], ren, groups }: the same countries in every hour, and those countries now } */
  function headline(f) {
    const Z = f.zones || [], below = Z.filter(z => z.eur < 0), top = f.n >= f.of / 2 && num(f.ren) ? leaders(f.groups) : null;
    if (below.length >= MANY) return `Power costs less than nothing in ${below.length} price zones this hour`;
    if (!top) return f.old ? 'Europe’s power in the latest figures' : num(f.ren) || Z.length ? 'Europe’s power right now' : 'Europe’s power';
    const when = f.old ? 'in the latest figures' : 'right now';   // their time stands in the text just below
    if (top.length > 1) { const [a, b] = top.map(k => SOURCE[k]); return `${a} and ${b.charAt(0).toLowerCase() + b.slice(1)} ${f.old ? 'made' : 'make'} the most power in Europe ${when}`; }
    return `${SOURCE[top[0]]} ${f.old ? 'led' : 'leads'} Europe’s power ${when}`;
  }
  // wind now against its average over the hours of the line, for the same countries; null when there is nothing to compare
  function wind(f) {
    const L = f.line; if (!L || L.hours.length < HOURS || !num((L.groups || {}).wind)) return null;
    const avg = mean(L.hours.map(h => (h.groups || {}).wind)); return avg > 1000 ? { now: L.groups.wind, avg, q: L.groups.wind / avg } : null;
  }
  const same = L => L.whole ? '' : ` in the ${L.n} countries with figures for every hour`;
  function lead(f) {
    const out = [], Z = f.zones || [], w = wind(f);
    if (num(f.ren)) out.push(f.old ? `Renewables made ${n0(f.ren)} % of the power in ${f.n} countries. Most of these figures are from ${f.old.at} or earlier (${f.old.ago}).` : `Renewables make ${n0(f.ren)} % of the power in ${f.n} ${f.late ? '' : 'reporting '}countries.`);
    else out.push(f.lost ? 'Figures for most of Europe could not be loaded, so there is no European total now.' : 'Figures on what Europe makes are still on their way.');
    if (num(f.ren) && w && Math.abs(w.q - 1) > NOTABLE) out.push(`Wind ${f.old ? 'was' : 'is'} at ${gw(w.now)}${same(f.line)}, against ${gw(w.avg)} on average over ${f.line.hours.length} hours.`);
    const below = Z.filter(z => z.eur < 0), cheap = Z[0], dear = Z[Z.length - 1];
    if (below.length >= MANY) out.push(`The lowest price is ${eur(cheap.eur)} per MWh, in ${cheap.name}.`);
    else if (below.length) out.push(`In ${list(below.map(z => z.name))}, power costs less than nothing this hour.`);
    else if (cheap && dear !== cheap) out.push(`${Z.length < f.allZones ? `Among the ${Z.length} of ${f.allZones} price zones with a price this hour, power` : 'This hour, power'} is cheapest in ${cheap.name} (${eur(cheap.eur)} per MWh) and dearest in ${dear.name} (${eur(dear.eur)}).`);
    return out.join(' ');
  }
  // explain() gives one sentence that compares, and a second one only when the figures give a reason
  const reason = text => /\. (Wind|Solar) is /.test(text || '');
  const whyTitle = text => reason(text) ? 'Why it’s like this' : 'Compared with the last hours';
  const past = (text, f) => f.old ? text.replace(/(Wind|Solar) is /, '$1 was ') : text;
  const whyText = (text, f) => !text ? 'There are too few figures now to compare with the hours before.' : past(text, f) + (reason(text) || !f.line || f.line.hours.length < HOURS ? '' : ' Neither wind nor sun stands out enough to explain it.');
  // the two pairs of bars beside it: [title, unit, now, average, size of a full bar]
  function bars(f) {
    const L = f.line; if (!L || L.hours.length < HOURS || !num(L.ren)) return [];
    const w = wind(f), r = mean(L.hours.map(h => h.ren)), out = [];
    if (w) out.push({ title: 'Wind power', now: w.now, avg: w.avg, full: Math.max(w.now, w.avg), text: gw });
    if (num(r)) out.push({ title: 'Renewable share', now: L.ren, avg: r, full: 100, text: v => n0(v) + ' %' });
    return out;
  }
  const month = p => new Date(p + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const WHAT = { ws: 'wind and sun', wind: 'wind', solar: 'sun' };
  // rows: [{ name, period, ws, wind, solar }], one per country with its newest month. Only countries with the same month are compared:
  // the newest month that at least half of them have reached.
  function world(rows, layer) {
    const R = rows.filter(r => num(r[layer]) && r.period), P = [...new Set(R.map(r => r.period))].sort().reverse().find(p => R.filter(r => r.period >= p).length >= R.length / 2);
    const S = R.filter(r => r.period === P).sort((a, b) => b[layer] - a[layer]);
    if (S.length < 3) return { title: 'Power from wind and sun, country by country', lead: 'There are too few monthly figures now to compare countries.', rows: S, period: P || null };
    const [a, b, c] = S, v = r => n0(r[layer]) + ' %', tie = v(a) === v(b);
    return { title: tie ? `${a.name} and ${b.name} get the largest share of their power from ${WHAT[layer]}` : a[layer] > 50.5 ? `${a.name} makes most of its power from ${WHAT[layer]}` : `${a.name} gets the largest share of its power from ${WHAT[layer]}`,
      lead: `Share of each country’s own power production in ${month(P)}, for the ${S.length} countries on the map with figures for that month. ${a.name} has ${v(a)}, then ${b.name} with ${v(b)} and ${c.name} with ${v(c)}.`, rows: S, period: P };
  }
  // the flows of one hour in words: how many borders have a figure, and that the rest is not known
  function flows(count, most, hour) {
    if (!count) return hour ? 'No flow figures for this hour, so no lines are drawn.' : 'We have no flow figures from the last 7 hours, so no lines are drawn.';
    return count < 0.9 * most ? `Lines: power between countries. Only ${count} of ${most} borders have a figure ${hour ? 'for this hour' : 'now'}.` : 'Lines: power between countries, thicker for more.';
  }
  return { headline, lead, leaders, wind, whyTitle, whyText, reason, bars, world, flows, month, eur, gw, list };
});
