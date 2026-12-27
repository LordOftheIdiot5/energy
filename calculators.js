/* Calculators (calculators.html): home, car, solar panels, heat pump and battery, with your own price or today's market price.
 * The sums are the ones the front page has had all along. Which hours and areas have a price is decided in prices-answer.js. Map: map-frame.js. Chart and lists: page-parts.js.
 * The functions at the top draw nothing, so node can test them. Nothing that is typed leaves the browser, and nothing is stored but the price area. */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports, R = node ? require('./prices-answer.js') : g.NordlPriceRules, Z = R.Z;
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), landOf = z => Z[z][1];
  /* ---------- the sums ---------- */
  const home = (kwh, rate, fixed) => kwh * rate + fixed;                                      // a month
  const car = (km, per100, eff) => km / 100 * per100 / (eff / 100);                            // kWh from the grid
  const solar = (kwp, yearly, self, rate, sold) => { const made = kwp * yearly; return { made, used: made * self / 100, benefit: made * self / 100 * rate + made * (1 - self / 100) * sold }; };
  const heat = (need, scop, rate) => ({ kwh: need / scop, saved: (need - need / scop) * rate });
  const battery = (kwh, eff, low, high, cycles) => kwh * (high - low / (eff / 100)) * cycles;
  const years = (cost, benefit) => (benefit > 0 ? cost / benefit : null);                      // null: it never pays for itself
  const path = (cost, benefit, n) => Array.from({ length: n + 1 }, (_, i) => i * benefit - cost);
  /* Today's average in one area, only when at least 20 of the day's hours are known: { eur, n, local, cur } per kWh. local only when every hour has it in the same currency */
  function today(hours, tz, now) {
    const d = R.dayOf(now, tz), a = hours.filter(h => R.dayOf(h.t, tz) === d); if (a.length < 20) return null; const cur = a[0].cur, own = cur && a.every(h => h.local != null && h.cur === cur);
    return { eur: mean(a.map(h => h.eur)) / 1000, n: a.length, local: own ? mean(a.map(h => h.local)) : null, cur: own ? cur : null, src: a[0].src, url: a[0].url };
  }
  // One country: the average of its areas that have a price, and how many they are
  function country(P, k) { const all = Object.keys(Z).filter(z => landOf(z) === (k === 'LU' ? 'DE' : k)), have = all.filter(z => P[z]); return have.length ? { eur: mean(have.map(z => P[z].eur)), n: have.length, of: all.length } : null; }
  const api = { home, car, solar, heat, battery, years, path, today, country };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, esc = N.esc, KEY = 'energy-price-zone', TOOLS = { home: 'Home', car: 'Electric car', solar: 'Solar panels', heat: 'Heat pump', battery: 'Battery' };
  const LAND = { NO: 'Norway', SE: 'Sweden', DK: 'Denmark', IT: 'Italy', DE: 'Germany', IE: 'Ireland', GB: 'Great Britain', LU: 'Luxembourg' }, land = k => LAND[k] || F.nameOf(k), of = k => Object.keys(Z).filter(z => landOf(z) === k), coded = z => /^[A-Z]{2}[0-9]$/.test(z), full = z => (coded(z) ? `${Z[z][0]} (${z})` : Z[z][0]);
  const S = { en: undefined, P: {}, tool: 'home', zone: 'NO1', price: 'mine' }, read = id => $(id).valueAsNumber, n0 = v => Math.round(v).toLocaleString('en-GB').replace('-', '−'), put = (id, html) => { const e = $(id); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } };
  const yrs = y => (y < 100 ? +y.toFixed(1) : n0(y)) + (+y.toFixed(1) === 1 ? ' year' : ' years');   // 2 years, 13.4 years, 140 years
  const cash = (v, cur) => { const r = Math.abs(v) >= 1000 ? 0 : 2; return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur, currencyDisplay: cur === 'EUR' || cur === 'GBP' ? 'symbol' : 'code', minimumFractionDigits: r, maximumFractionDigits: r }).format(Math.abs(v) < .005 ? 0 : v).replace('-', '−'); };
  const wait = 'Loading today’s prices.', lost = 'Today’s prices could not be loaded. The calculators work with your own price.';
  // the first field in a part that is empty or outside its limits, in words
  const wrong = box => { const e = [...box.querySelectorAll('input')].find(i => i.offsetParent && !i.checkValidity()); return e ? `Check “${e.closest('label').firstChild.textContent.trim()}”: type a number from ${(+e.min).toLocaleString('en-GB').replace('-', '−')} to ${(+e.max).toLocaleString('en-GB')}.` : ''; };
  // the price in use: { rate, cur } or { bad: text }
  function price() {
    if (S.price === 'mine') { const bad = wrong($('caMine')); return bad ? { bad } : { rate: read('rateIn'), cur: $('currencyIn').value }; }
    const p = S.P[S.zone], bad = wrong($('caMarket')); if (!p) return { bad: S.en === undefined ? wait : S.en === null ? lost : `We do not have enough of today’s prices for ${full(S.zone)}. Choose another area, or type your own price.` }; if (bad) return { bad };
    return { rate: (p.cur ? p.local : p.eur) + read('extraIn'), cur: p.cur || 'EUR', p };
  }
  // what the chosen tool gives: big figures, the kWh to compare between places, and for things you buy the cost and the yearly gain
  const TOOL = {
    home: ({ rate, cur }) => { const kwh = read('usageIn'), m = home(kwh, rate, read('fixedIn')); return { kwh, a: 'a month', figs: [[cash(m, cur), 'a month', `${n0(kwh)} kWh${read('fixedIn') ? ', with the fixed fees' : ''}.`], [cash(m * 12, cur), 'a year', 'Twelve months like this one.']] }; },
    car: ({ rate, cur }) => { const kwh = car(read('distanceIn'), read('efficiencyIn'), read('lossIn')), km = read('distanceIn'); return { kwh, a: 'a month', figs: [[cash(kwh * rate, cur), 'a month', 'Without fixed fees.'], [cash(kwh * rate * 12, cur), 'a year', 'Twelve months like this one.'], [n0(kwh) + ' kWh', 'from the grid a month', 'With the loss in charging.'], ...(km ? [[cash(kwh * rate / km * 100, cur), 'for 100 km', '']] : [])] }; },
    solar: ({ rate, cur }) => { const s = solar(read('solarKwp'), read('solarYield'), read('solarSelf'), rate, read('solarExport')); return { kwh: s.made, a: 'a year', cost: read('solarCost'), gain: s.benefit, figs: [[cash(s.benefit, cur), 'gain a year', `${n0(s.used)} kWh used at home, ${n0(s.made - s.used)} kWh sold.`], [n0(s.made) + ' kWh', 'made a year', '']] }; },
    heat: ({ rate, cur }) => { const h = heat(read('heatDemand'), read('heatScop'), rate); return { kwh: h.kwh, a: 'a year', cost: read('heatCost'), gain: h.saved, figs: [[cash(h.saved, cur), 'saved a year', 'Against panel heaters at the same price.'], [n0(h.kwh) + ' kWh', 'used a year', `Panel heaters: ${n0(read('heatDemand'))} kWh.`]] }; },
    battery: ({ cur }) => { const b = battery(read('batteryKwh'), read('batteryEff'), read('batteryLow'), read('batteryHigh'), read('batteryCycles')), kwh = read('batteryKwh') / (read('batteryEff') / 100); return { kwh: kwh * read('batteryCycles'), a: 'a year', cost: read('batteryCost'), gain: b, figs: [[cash(b, cur), 'gain a year', 'From charging when power is cheap.'], [n0(kwh * read('batteryCycles')) + ' kWh', 'charged a year', '']] }; }
  };
  function answer() {
    // a battery has two prices of its own, so only the currency counts for it
    const own = S.tool === 'battery', p = own ? { rate: 0, cur: S.price === 'mine' ? $('currencyIn').value : (S.P[S.zone] || {}).cur || 'EUR' } : price(), bad = p.bad || wrong($('caForm-' + S.tool)), r = bad ? null : TOOL[S.tool](p); S.kwh = r ? r.kwh : null; S.per = r ? r.a : '';
    document.querySelectorAll('[data-cur]').forEach(e => { e.textContent = p.cur || ''; }); $('caFigs').hidden = !r; $('caPay').hidden = !r || r.cost == null; put('caBad', esc(bad));
    if (r) { const y = r.cost == null ? 0 : years(r.cost, r.gain); if (r.cost != null) r.figs.push([y == null ? 'Never' : yrs(y), 'until it has paid for itself', y == null ? 'With these figures it gives no gain.' : `It costs ${cash(r.cost, p.cur)}.`]);
      put('caFigs', r.figs.map(([v, t, n]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span>${n ? `<small>${esc(n)}</small>` : ''}</div>`).join('')); if (r.cost != null) payback(r, y, p.cur); }
    const m = S.P[S.zone]; put('caRate', S.price === 'mine' || own ? '' : p.bad ? '' : `Your price: <b>${esc(cash(p.rate, p.cur))} per kWh</b>. ${esc(cash(p.cur === 'EUR' ? m.eur : m.local, p.cur))} is today’s average in ${esc(full(S.zone))}, from ${m.n} hours. Source: ${/^https:/.test(m.url || '') ? `<a href="${esc(m.url)}" rel="noopener noreferrer">${esc(m.src)}</a>` : esc(m.src)}.`);
  }
  function payback(r, y, cur) {
    const n = Math.max(10, Math.min(30, Math.ceil((y || 20) * 1.5))), v = path(r.cost, r.gain, n), top = Math.max(...v.map(Math.abs)), part = top >= 1e10 ? 1e9 : top >= 1e7 ? 1e6 : top >= 1e4 ? 1e3 : 1;
    $('caPayUnit').textContent = { 1: '', 1e3: 'thousand ', 1e6: 'million ', 1e9: 'billion ' }[part] + cur;
    put('caPaySay', y == null ? 'With these figures it never pays for itself.' : `It has paid for itself after <b>${yrs(y)}</b>${y > n ? `, which is beyond the ${n} years shown here` : ''}.`);
    N.plot($('caPayChart'), { n: n + 1, start: Math.min(n, y == null ? n : Math.ceil(y)), series: [{ v: v.map(x => x / part), c: '#0f8a5f', neg: '#b85f2c', bars: true }], ticks: v.map((_, i) => [i, i ? String(i) : 'Start']).filter((q, i) => i % (n > 15 ? 5 : 2) === 0), label: `Money back, year by year, ${cur}`,
      say: i => `<b>${i ? `After ${i} year${i === 1 ? '' : 's'}` : 'At the start'}</b>: ${Math.abs(v[i]) < .005 ? 'the cost is earned back' : v[i] < 0 ? `${esc(cash(-v[i], cur))} left to earn back` : `${esc(cash(v[i], cur))} earned`}.` });
  }

  /* ---------- the same use in other places ---------- */
  const many = () => (S.kwh != null && S.kwh > 0 ? S.kwh : 1000), eur = v => cash(v, 'EUR');
  function say() {
    const a = Object.entries(S.P).sort((x, y) => x[1].eur - y[1].eur); if (!a.length) return { title: 'The same power in other countries', lead: S.en === undefined ? wait : S.en === null ? 'Today’s prices could not be loaded.' : 'We have too few of today’s prices.' };
    const lo = a[0], hi = a[a.length - 1]; return { title: `${n0(many())} kWh costs from ${eur(many() * lo[1].eur)} to ${eur(many() * hi[1].eur)}`, lead: `Cheapest today is ${full(lo[0])}, dearest is ${full(hi[0])}. The power alone, at today’s average market price.`, fresh: 'Without tax, grid fees and the supplier’s markup.' };
  }
  function card(k) {
    if (k === 'GB') return { notes: ['We have no day-ahead price for Great Britain.'], noFlows: '' }; const c = country(S.P, k), other = k === landOf(S.zone) && of(k).length > 1 && S.P[S.zone];
    return c ? { figs: [[eur(many() * c.eur), '', `for ${n0(many())} kWh`], ['€' + (c.eur * 1000).toFixed(1).replace('-', '−'), '', 'per MWh, today']], notes: [...(c.of > 1 ? [`Average of ${c.n === c.of ? 'its' : c.n + ' of its ' + c.of} price areas.`] : []), ...(other ? [`In ${full(S.zone)}: ${eur(many() * other.eur)}.`] : [])], noFlows: '' } : { notes: [S.en === undefined ? wait : 'We have too few of today’s prices.'], noFlows: '' };
  }
  const frame = F.create($('caMap'), { label: 'Power prices in Europe today', small: true, load: (p, late) => NordlData.load(p, late), codes: () => [...new Set(Object.values(Z).map(z => z[1])), 'LU'], country: card, on: { country: k => { if (k) fromMap(k); } },
    views: { now: { name: 'Today’s average price', layers: [], say, scale: 'price', value: k => { const c = country(S.P, k); return c ? c.eur * 1000 : null; }, means: F.priceMeans('today, the average of the day'), note: 'Colour: today’s average, per MWh. Grey: no price.' } },
    lost: () => (S.en === null ? '<p>Today’s prices could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>' : '') });
  function places() {
    const q = $('caFind').value.trim().toLowerCase(), a = Object.entries(S.P).sort((x, y) => x[1].eur - y[1].eur), rows = a.filter(([z]) => `${z} ${Z[z][0]} ${land(landOf(z))}`.toLowerCase().includes(q)), kwh = many(), own = S.P[S.zone];
    put('caPlacesSay', !a.length ? (S.en === undefined ? wait : S.en === null ? 'Today’s prices could not be loaded.' : 'We have too few of today’s prices.') : own ? `${n0(kwh)} kWh${S.kwh ? ' ' + S.per : ''} is <b>${eur(kwh * own.eur)}</b> in ${esc(full(S.zone))} at today’s average market price.` : `We have too few of today’s prices for ${esc(full(S.zone))}.`);
    put('caPlaces', !a.length ? '' : rows.length ? N.table(`${rows.length} price areas, cheapest first`, ['Area', `${n0(kwh)} kWh`, 'EUR/kWh', ...(own ? ['Against yours'] : [])], rows.map(([z, p]) => [z === S.zone ? `${esc(full(z))} (chosen)` : `<button type="button" class="ca-link" data-zone="${esc(z)}">${esc(full(z))}</button>`, eur(kwh * p.eur), p.eur.toFixed(3).replace('-', '−'), ...(own ? [z === S.zone ? '' : Math.abs(p.eur - own.eur) * kwh < .005 ? 'the same' : `${eur(Math.abs(p.eur - own.eur) * kwh)} ${p.eur < own.eur ? 'less' : 'more'}`] : [])])) : '<p class="np-none">No area with that name has a price today.</p>');
  }

  /* ---------- together ---------- */
  function draw() { answer(); places(); frame.update(); }
  function pickTool(k, quiet) {
    if (!TOOLS[k]) return; S.tool = k; N.choose($('caTools'), 'Choose a calculator', Object.entries(TOOLS), k, t => pickTool(t)); document.querySelectorAll('[data-tool]').forEach(e => { e.hidden = e.dataset.tool !== k; }); $('caPrice').hidden = k === 'battery'; $('caBatteryCur').hidden = k !== 'battery';
    if (!quiet) history.replaceState(null, '', '#' + k); draw();
  }
  function pickPrice(k) { S.price = k; N.choose($('caPriceKind'), 'Which price to use', [['mine', 'My own price'], ['market', 'Today’s market price']], k, pickPrice); $('caMine').hidden = k !== 'mine'; $('caMarket').hidden = k !== 'market'; draw(); }
  function choose(z, quiet) { if (!Z[z]) return; S.zone = z; $('caZone').value = z; try { localStorage.setItem(KEY, z); } catch { /* private window */ } if (!quiet) frame.country(landOf(z)); draw(); }
  function fromMap(k) { const c = k === 'LU' ? 'DE' : k, a = of(c); if (a.length && landOf(S.zone) !== c) choose({ SE: 'SE3', NO: 'NO1' }[c] || a[0], true); }
  function data() { const now = Date.now(); S.P = S.en ? Object.fromEntries(Object.keys(Z).filter(z => z !== 'GB').map(z => [z, today(R.hoursOf(S.en, z), Z[z][2], now)]).filter(x => x[1])) : {}; draw(); }
  const multi = ['NO', 'SE', 'DK', 'IT'], group = (t, a) => `<optgroup label="${esc(t)}">${a.map(z => `<option value="${z}">${esc(coded(z) ? `${z} · ${Z[z][0]}` : Z[z][0])}</option>`).join('')}</optgroup>`;
  $('caZone').innerHTML = multi.map(k => group(land(k), of(k))).join('') + group('Other countries', Object.keys(Z).filter(z => z !== 'GB' && !multi.includes(landOf(z))).sort((a, b) => Z[a][0].localeCompare(Z[b][0])));
  { const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })(), guess = R.guess(Intl.DateTimeFormat().resolvedOptions().timeZone), good = z => Z[z] && z !== 'GB'; S.zone = good(saved) ? saved : good(guess) ? guess : 'NO1'; $('caZone').value = S.zone; }
  $('caZone').addEventListener('change', () => choose($('caZone').value)); $('caFind').addEventListener('input', places); $('calculators').addEventListener('input', e => { if (e.target.matches('#caTool input')) draw(); }); $('currencyIn').addEventListener('change', () => { $('caCur2').value = $('currencyIn').value; draw(); }); $('caCur2').addEventListener('change', () => { $('currencyIn').value = $('caCur2').value; if (S.price !== 'mine') pickPrice('mine'); else draw(); });
  document.querySelectorAll('#caTool form').forEach(f => f.addEventListener('submit', e => e.preventDefault()));
  document.addEventListener('click', e => { const b = e.target.closest('[data-zone],[data-again]'); if (!b) return; if (b.dataset.again != null) return ask(); choose(b.dataset.zone); $('caPlacesTitle').scrollIntoView({ behavior: 'instant', block: 'start' }); });
  function ask() { S.en = undefined; const got = d => { if (d || !S.en) S.en = d || null; data(); }; NordlData.load('data/energy.json', got).then(got); draw(); }
  addEventListener('hashchange', () => pickTool(location.hash.slice(1), true)); setInterval(() => { if (!document.hidden) data(); }, 300000);
  pickTool(TOOLS[location.hash.slice(1)] ? location.hash.slice(1) : 'home', true); pickPrice('mine'); frame.country(landOf(S.zone)); ask();
})(typeof window === 'undefined' ? globalThis : window);
