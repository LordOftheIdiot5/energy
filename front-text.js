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
  // the zones that share the lowest or the highest price (as it is written): by name when they are few, else by number
  const tied = (Z, z) => { const a = Z.filter(q => eur(q.eur) === eur(z.eur)).map(q => q.name); return a.length > 3 ? `${a.length} price zones` : list(a); };
  // a price that rounds to zero is seldom exactly zero, and may be just below it: say "about"
  const about = (Z, z) => (Math.round(z.eur) === 0 && Z.some(q => Math.round(q.eur) === 0 && Math.abs(q.eur) >= .005) ? 'about ' : '') + eur(z.eur);
  function ends(Z, all) {
    const a = Z[0], b = Z[Z.length - 1]; if (!a || eur(a.eur) === eur(b.eur)) return '';
    return `${Z.length < all ? `Among the ${Z.length} of ${all} price zones with a price this hour, power` : 'This hour, power'} is cheapest in ${tied(Z, a)} (${about(Z, a)} per MWh) and dearest in ${tied(Z, b)} (${eur(b.eur)}).`;
  }
  function lead(f) {
    const out = [], Z = f.zones || [];
    if (num(f.ren)) out.push(f.old ? `Renewables made ${n0(f.ren)} % of the power in ${f.n} countries. Most of these figures are from ${f.old.at} or earlier, ${f.old.ago}.` : `Renewables make ${n0(f.ren)} % of the power in ${f.n} ${f.late ? '' : 'reporting '}countries.`);
    else out.push(f.lost ? 'Figures for most of Europe could not be loaded, so there is no European total now.' : 'Figures on what Europe makes are still on their way.');
    const below = Z.filter(z => z.eur < 0), cheap = Z[0];
    if (below.length >= MANY) out.push(`The lowest price is ${eur(cheap.eur)} per MWh, in ${cheap.name}.`);
    else if (below.length) out.push(`In ${list(below.map(z => z.name))}, power costs less than nothing this hour.`);
    else if (cheap) out.push(ends(Z, f.allZones));
    return out.filter(Boolean).join(' ');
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
      lead: `${R.length} countries have figures, ${S.length} of them for ${month(P)}. It is the share of the power each country makes itself. ${a.name} has ${v(a)}, then ${b.name} with ${v(b)} and ${c.name} with ${v(c)}.`, rows: S, period: P };
  }
  // the flows of one hour in words: how many borders have a figure, and that the rest is not known
  function flows(count, most, hour) {
    if (!count) return hour ? 'No flow figures for this hour, so no lines are drawn.' : 'We have no flow figures from the last 7 hours, so no lines are drawn.';
    return count < 0.9 * most ? `Lines: power between countries. Only ${count} of ${most} borders have a figure ${hour ? 'for this hour' : 'now'}.` : 'Lines: power between countries, thicker for more.';
  }

  /* ---------- the other map buttons: { title, lead } each ----------
   * rows: [{ name, v, least }], one per country with a figure; least: the real share may be higher (small solar is not counted) */
  const THE = ['Netherlands', 'United Kingdom', 'United States', 'Czech Republic'], the = (n, start) => THE.includes(n) ? (start ? 'The ' : 'the ') + n : n;
  const pct = v => n0(v) + ' %', some = r => (r.least ? 'at least ' : '') + pct(r.v), byMost = rows => rows.filter(r => num(r.v)).sort((a, b) => b.v - a.v);
  function renewables(rows) {
    const R = byMost(rows), neutral = 'How much of the power is renewable?'; if (R.length < 3) return { title: neutral, lead: 'There are too few figures now to compare countries.' };
    // first for certain: no tie as written, and no other country whose real share could be higher
    const sure = pct(R[0].v) !== pct(R[1].v) && !R.slice(1).some(r => r.least);
    return { title: sure ? `${the(R[0].name, true)} has the highest renewable share` : neutral, lead: `Share of each country’s own production, in the latest figures. ${sure ? '' : 'Among the highest: '}${sure ? list(R.slice(0, 3).map(r => `${the(r.name, r === R[0])} ${some(r)}`)) : list(R.slice(0, 3).map(r => `${the(r.name)} with ${some(r)}`))}.` };
  }
  function demand(rows, of) {
    const R = byMost(rows); if (R.length < 3) return { title: 'How much power is used?', lead: 'There are too few figures now to compare countries.' };
    const tie = gw(R[0].v) === gw(R[1].v);
    return { title: tie ? 'How much power is used?' : `${the(R[0].name, true)} uses the most power`, lead: `Power used in each country, in the latest figures. ${R.length < of ? `We have figures for ${R.length} of ${of} countries.` : ''}`.trim() };
  }
  function co2(rows) {
    const R = byMost(rows), title = 'How clean is the power?', what = 'CO₂ for each kWh made, our estimate from the fuels in use.'; if (R.length < 3) return { title, lead: what };
    const a = R[R.length - 1], b = R[0]; return { title, lead: `${what} Lowest in ${the(a.name)} (${n0(a.v)} g), highest in ${the(b.name)} (${n0(b.v)} g).` };
  }
  // index: true when Great Britain's index of short-term trades is on the same map; it is not a day-ahead price, so it is never ranked with the zones
  function prices(Z, all, index) {
    if (!Z.length) return { title: 'What does power cost?', lead: 'We have no prices for this hour.' };
    const a = tied(Z, Z[0]), one = Z.filter(z => eur(z.eur) === eur(Z[0].eur)).length === 1;
    return { title: one && Z.length > 1 ? `Power is cheapest in ${a}` : 'What does power cost?', lead: (ends(Z, all) || `The price is ${eur(Z[0].eur)} per MWh in ${tied(Z, Z[0])}.`) + (index ? ' Great Britain is not compared here: its figure is an index of short-term trades.' : '') };
  }
  // F: the lines drawn, [{ from, to, mw }] with names; most: how many borders there could be
  function moving(F, most) {
    const S = F.slice().sort((a, b) => b.mw - a.mw), f = S[0]; if (!f) return { title: 'Power between countries', lead: flows(0, most, false) };
    const tie = S[1] && gw(S[1].mw) === gw(f.mw);
    return { title: tie ? 'Power between countries' : `The largest flow goes from ${the(f.from)} to ${the(f.to)}`, lead: `More dots mean more power, and the arrows show the direction.${F.length < .9 * most ? ` Only ${F.length} of ${most} borders have a figure from the last 7 hours.` : ''}` };
  }
  const plants = year => ({ title: 'Every light is a power plant', lead: `The larger the light, the more the plant can produce. The colour shows the fuel. The list is from ${year}: newer plants are missing, and some that have closed are still in it.` });
  const gas = year => ({ title: 'Gas moves across borders and seas', lead: `The lines are gas pipelines reported as in operation. The orange lights are power plants that run on gas, from a list from ${year}.` });
  const centres = () => ({ title: 'Where the internet uses power', lead: 'Data centres mapped by volunteers. The list is not complete, and some countries are mapped better than others. How much power each one uses is not known.' });
  // line and more: the words of outages-large.js, which knows what could be read
  const outages = s => ({ title: s && s.known ? 'What is reported out of service now' : 'Outages: we don’t know right now', lead: !s ? 'Loading the outages…' : s.line + (s.known ? ' One plant can have several units out, so nothing is added up.' : '') });
  return { renewables, demand, co2, prices, moving, plants, gas, centres, outages, ends, the, headline, lead, leaders, wind, whyTitle, whyText, reason, bars, world, flows, month, eur, gw, list };
});
