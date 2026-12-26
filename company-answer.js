/* Company economics, the answer first: what is left of a price when the main cost is taken off, for the industries or one company.
 * Figures from data/economics-v1.json (Market Data Worker). Never a company's result: public prices and typical plants only.
 * The details below the answer are drawn by economics-overview.js. The functions at the top draw nothing. */
(function (g) {
  'use strict';
  const MONTH = 'January February March April May June July August September October November December'.split(' ');
  const num = v => typeof v === 'number' && isFinite(v), minus = s => String(s).replace(/^-/, '\u2212');
  const show = (v, d) => minus(v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d })).replace(/^\u2212(0(\.0+)?)$/, '$1');
  const join = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  function when(p) {   // 2026-12-22, 2026-11, 2026-S1, 2025
    p = String(p || ''); const y = p.slice(0, 4), m = MONTH[+p.slice(5, 7) - 1];
    return /^\d{4}-\d\d-\d\d$/.test(p) ? `${+p.slice(8)} ${m} ${y}` : /^\d{4}-\d\d$/.test(p) ? `${m} ${y}` : /^\d{4}-S[12]$/.test(p) ? `the ${p[6] === '1' ? 'first' : 'second'} half of ${y}` : p;
  }
  // Prices with something taken off: x = inputs, a = assumptions. price and costs must add up to the file's own value, or the sentence is not used.
  const LEFT = {
    'refining.crack321': { title: 'Refinery', per: 'a barrel', cur: 'USD', d: 2, price: x => (2 * x.gasoline + x.distillate) / 3, costs: x => [['the crude oil', x.crude]], text: (p, c) => `A barrel of crude oil cost ${c[0]} USD. The petrol and heating oil made from it were priced at ${p}.`, not: 'the refinery\u2019s own energy, freight and running costs. The fuel prices are American.' },
    'power.clean_spark': { title: 'Gas power plant, western Denmark', per: 'per MWh', cur: 'EUR', d: 1, price: x => x.power, costs: (x, a) => [['gas', x.gas / a.efficiency], ['carbon', x.carbon * a.emission_factor / a.efficiency]], text: (p, c) => `Power was priced at ${p} EUR per MWh on average. The gas for it cost ${c[0]} and the carbon permits ${c[1]}.`, note: 'This is for a plant that runs every hour of the month at the average price. A real plant runs mostly in the dear hours.', not: 'starting, repairs and staff.' },
    'power.spark_spread': { title: 'Gas power plant, western Denmark, before carbon', per: 'per MWh', cur: 'EUR', d: 1, price: x => x.power, costs: (x, a) => [['gas', x.gas / a.efficiency]], text: (p, c) => `Power was priced at ${p} EUR per MWh on average. The gas for it cost ${c[0]}.`, note: 'This is for a plant that runs every hour of the month at the average price. A real plant runs mostly in the dear hours.', not: 'carbon permits, starting, repairs and staff.' },
    'fertiliser.urea_gas': { title: 'Fertiliser (urea)', per: 'a tonne', cur: 'USD', d: 0, price: x => x.urea, costs: (x, a) => [['the gas', x.gas * a.gas_per_t]], text: (p, c) => `A tonne of urea was priced at ${p} USD. The gas for it cost ${c[0]} at European prices.`, not: 'other energy, freight, carbon and running costs. Plants outside Europe often pay less for gas.' },
    'aluminium.power_contribution': { title: 'Aluminium', per: 'a tonne', cur: 'USD', d: 0, price: x => x.aluminium, costs: (x, a) => [['the power', x.power * a.mwh_per_t * x.fx]], text: (p, c) => `A tonne of aluminium was priced at ${p} USD. The power for it cost ${c[0]} at Norwegian industry prices.`, not: 'alumina (the raw material), anodes, carbon and wages. They take a large part of it.' },
    'aluminium.smelter_contribution': { title: 'Aluminium, with the raw material', per: 'a tonne', cur: 'USD', d: 0, price: x => x.aluminium, costs: (x, a) => [['the raw material', x.alumina * a.alumina_per_t], ['the power', x.power * a.mwh_per_t * x.fx]], text: (p, c) => `A tonne of aluminium was priced at ${p} USD. The alumina for it cost ${c[0]} and the power ${c[1]}.`, not: 'anodes, carbon and wages.' },
    'silicon.metal_power': { title: 'Silicon metal', per: 'a tonne', cur: 'USD', d: 0, price: x => x.silicon, costs: (x, a) => [['the power', x.power * a.mwh_per_t * x.fx]], text: (p, c) => `A tonne of silicon was priced at ${p} USD in the United States. The power for it cost ${c[0]} at Norwegian industry prices.`, not: 'quartz, coal and coke, electrodes and carbon.' },
    'silicon.ferrosilicon_power': { title: 'Ferrosilicon', per: 'a tonne', cur: 'USD', d: 0, price: (x, a) => x.fesi * a.si_share, costs: (x, a) => [['the power', x.power * a.mwh_per_t * x.fx]], text: (p, c) => `A tonne of ferrosilicon was priced at ${p} USD in the United States. The power for it cost ${c[0]} at Norwegian industry prices.`, not: 'quartz, iron, coal and coke, and carbon.' }
  };
  // Costs and prices: nothing is sold or taken off here, so nothing is left
  const PLAIN = {
    'upstream.benchmark_revenue': { title: 'Oil and gas production', text: v => `A barrel of oil equivalent was worth <b>${show(v, 1)} USD</b> at public prices, when half of it is oil and half gas.`, note: 'A price, before any cost or tax. A company\u2019s own mix is another.' },
    'steel.input_cost': { title: 'Steel from ore', text: v => `The iron ore and coal for a tonne of steel cost <b>${show(v, 0)} USD</b>.`, note: 'A cost. We have no steel price to set against it, and use ordinary coal in place of coking coal.' },
    'steel.eaf_input_cost': { title: 'Steel from scrap', text: v => `The scrap and power for a tonne of steel cost <b>${show(v, 0)} USD</b>.`, note: 'A cost. We have no steel price to set against it.' },
    'mining.metal_basket': { title: 'Mining', text: (v, m) => `Copper, zinc, lead and nickel together stood at <b>${show(v, 1)}</b>, with ${when(m.base_period) || 'the first period'} as 100.`, note: 'A price index with the four metals equally heavy. A company\u2019s own metals are others.' },
    'datacentre.power_cost': { title: 'Data centre', text: v => `The power for one MWh of computing cost <b>${show(v, 1)} EUR</b> at Norwegian industry prices.`, note: 'A cost, with cooling counted in.' },
    'power.capture_price': { title: 'Wind power, western Denmark only', text: v => `Wind power was worth <b>${show(v, 1)} EUR per MWh</b> on average, weighted by when the wind blew.`, note: 'A price, without support and fixed contracts. Measured wind power comes about ten days late.' },
    'airlines.jet_fuel': { title: 'Airlines', text: v => `A barrel of jet fuel cost <b>${show(v, 1)} USD</b> on the American Gulf Coast.`, note: 'A cost. We have no ticket price to set against it.' }
  };
  const FIRST = ['power.clean_spark', 'refining.crack321', 'fertiliser.urea_gas', 'aluminium.power_contribution'];   // the list when nothing is chosen
  const INDUSTRY = { refining: 'Refineries', oil_gas: 'Oil and gas production', fertiliser: 'Fertiliser', aluminium: 'Aluminium', steel: 'Steel', mining: 'Mining', data_centres: 'Data centres', power_generation: 'Power plants', shipping: 'Shipping', airlines: 'Airlines', silicon: 'Silicon' };
  const read = m => [Object.fromEntries((m.latest.inputs || []).map(i => [i.key, i.value])), Object.fromEntries((m.assumptions || []).map(a => [a.key, a.value]))];

  // One model in words: { title, period, text, left, note, not }; left is null for a cost or a price. Null when there is no figure.
  function say(m) {
    if (!m || !m.latest || !num(m.latest.value)) return null;
    const v = m.latest.value, period = when(m.latest.period), L = LEFT[m.model_id], P = PLAIN[m.model_id];
    if (P) return { title: P.title, period, text: P.text(v, m), left: null, note: P.note, not: '' };
    if (L) {
      const [x, a] = read(m), price = L.price(x, a), costs = L.costs(x, a), sum = costs.reduce((s, c) => s - c[1], price);
      if (num(sum) && Math.abs(sum - v) <= Math.max(.02, Math.abs(v) * .001)) {
        const s = w => show(Math.abs(w), L.d), after = 'after ' + join(costs.map(c => c[0])), prev = m.previous && num(m.previous.value) ? `${when(m.previous.period).replace(/^./, c => c.toUpperCase())}: ${s(m.previous.value)} ${m.previous.value < 0 ? 'short' : 'left'}.` : '';
        return { title: L.title, period, text: L.text(show(price, L.d), costs.map(c => show(c[1], L.d))), left: { text: `${s(v)} ${L.cur} ${L.per}`, after: (v < 0 ? 'short ' : 'left ') + after, short: v < 0 }, prev, note: L.note || '', not: L.not };
      }
    }
    return { title: m.label, period, text: `<b>${show(v, Math.abs(v) < 1000 ? 1 : 0)} ${m.unit}</b>`, left: null, note: '', not: '' };   // a model we have no words for
  }
  // Why one aluminium figure is much lower than the other
  function aluminium(a, b) {
    if (!a || !b || !a.latest || !b.latest) return '';
    const [x, k] = read(b), c = x.alumina * k.alumina_per_t; if (!num(c)) return '';
    return `Why the two aluminium figures differ: the one for ${when(b.latest.period)} also takes off the alumina, ${show(c, 0)} USD a tonne, and metal and power had other prices then than in ${when(a.latest.period)}.`;
  }

  /* ---- corrections of the Worker's file; each can go when the Worker is repaired ---- */
  const NAME = { fx: 'the dollar rate', distillate: 'heating oil', gasoline: 'petrol', crude: 'crude oil', wind: 'the wind power price', jet: 'jet fuel', iron_ore: 'iron ore', silicon: 'silicon', fesi: 'ferrosilicon' };
  // WORKER CORRECTION (economics-engine.mjs, explainChange): it names the largest part as the cause even when that part pulled the other way.
  function cause(m) {
    const e = m.explanation, p = m.previous; if (!e || !p || !num(p.value) || !m.latest) return '';
    const by = m.latest.value - p.value, d = Math.abs(m.latest.value) >= 1000 ? 0 : 2, tiny = Math.max(Math.abs(by) * .01, .005), parts = (e.parts || []).filter(x => num(x.contribution) && Math.abs(x.contribution) >= tiny);
    const list = up => parts.filter(x => (x.contribution > 0) === up).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)).map(x => `${NAME[x.key] || x.key} (${x.contribution > 0 ? '+' : ''}${show(x.contribution, d)})`);
    const up = list(true), down = list(false), U = up.length ? `${join(up)} lifted it` : '', D = down.length ? `${join(down)} pulled it down` : '', why = (by < 0 ? [D, U] : [U, D]).filter(Boolean).join('; ');
    const head = Math.abs(by) < .005 ? `stayed at ${show(m.latest.value, d)}` : `${by > 0 ? 'rose' : 'fell'} from ${show(p.value, d)} to ${show(m.latest.value, d)}`;
    return `${head} ${m.unit}, from ${when(p.period)} to ${when(m.latest.period)}.${why && parts.length > 1 ? ' ' + why.replace(/^./, c => c.toUpperCase()) + '.' : ''}`;
  }
  // WORKER CORRECTION (models/economics/companies.json): the price of Danish wind power stands as the figure for these two parts.
  const WRONG = [['NHY.OL', 'Hydropower'], ['ref:XHEL:FORTUM', 'Power generation']];
  function repair(data) {
    const d = JSON.parse(JSON.stringify(data)), bad = (id, segment, model) => model === 'power.capture_price' && WRONG.some(w => w[0] === id && w[1] === segment);
    const fix = c => { const out = (c.exposures || []).filter(x => bad(c.id, x.segment, x.model)); c.exposures = (c.exposures || []).filter(x => !out.includes(x)); c.gaps = [...(c.gaps || []), ...out.map(x => `${x.segment}: we have no fitting figure.`)]; };
    (d.overview.companies || []).forEach(fix);
    Object.entries(d.companies || {}).forEach(([id, c]) => { fix(c.company); c.panels = c.panels.filter(p => !bad(id, p.segment, p.model_id)); });
    return d;
  }
  // WORKER CORRECTION (economics.mjs, change_pct): it compares two averages, but the file gives it beside the newest single day.
  function change(b, made) {
    const s = b.spark || [], a = s[s.length - 2], z = s[s.length - 1]; if (!num(b.change_pct) || !a || !z) return '';
    return `${minus((b.change_pct > 0 ? '+' : '') + b.change_pct.toFixed(1))} %: average of ${when(z[0])}${String(made || '').startsWith(z[0] + '-') ? ' so far' : ''} against ${when(a[0])}`;
  }
  const api = { say, cause, repair, change, aluminium, when, show, FIRST, LEFT, PLAIN, INDUSTRY };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  g.NordlCompany = api;

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), sel = $('coPick'), box = $('coAnswer'); if (!sel || !box) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FILE = 'data/economics-v1.json', KEY = 'energy-economics-pick', S = { data: null, bad: false };
  const RULE = 'Worked out from public prices and typical plants. Not the profit of any company, and not a forecast.';
  // Stockwatch links here with ?economics_company=<its id>#market
  const linked = new URLSearchParams(location.search).get('economics_company') || ''; let pick = linked ? 'c:' + linked : '';
  if (!pick) try { pick = localStorage.getItem(KEY) || ''; } catch { /* private window: not remembered */ }

  function row(m, title) {
    const s = say(m); if (!s) return `<li class="co-row"><h3>${esc(title || m.label)}</h3><p>We have no figure yet. ${m.missing && m.missing.length ? `Missing: ${esc(join(m.missing))}.` : ''}</p></li>`;
    return `<li class="co-row" data-model="${esc(m.model_id)}"><h3>${esc(s.title)} <small>${esc(s.period)}</small></h3><p>${s.text}</p>
${s.left ? `<p class="co-left${s.left.short ? ' co-short' : ''}"><b>${esc(s.left.text)}</b> ${esc(s.left.after)}</p>` : ''}${[s.prev, s.note, s.not ? `Not counted: ${s.not}` : ''].filter(Boolean).map(t => `<p class="pa-small">${esc(t)}</p>`).join('')}</li>`;
  }
  function answer() {
    const o = S.data.overview, by = id => o.models.find(m => m.model_id === id), [kind, id] = [pick.slice(0, 2), pick.slice(2)];
    const why = ms => { const a = ms.find(m => m.model_id === 'aluminium.power_contribution'), b = ms.find(m => m.model_id === 'aluminium.smelter_contribution'), t = aluminium(a, b); return t ? `<p>${esc(t)}</p>` : ''; };
    if (kind === 'c:') {
      const c = o.companies.find(x => x.id === id), ms = c.exposures.map(x => [by(x.model), x.segment]).filter(x => x[0]);
      return `<h2>${esc(c.name)}: public prices for what it makes</h2><p class="sub">${RULE} We do not use ${esc(c.name)}\u2019s own volumes, contracts or costs.</p><ul class="co-list">${ms.map(([m, s]) => row(m, s)).join('')}</ul>${why(ms.map(x => x[0]))}${c.gaps.map(t => `<p class="pa-miss">${esc(t)}</p>`).join('')}<p class="pa-more"><a href="https://stocks.nordl.dev/company-preview.html?id=${encodeURIComponent(id)}">${esc(c.name)} on Stockwatch</a></p>`;
    }
    if (kind === 'i:') { const ms = o.industries.find(x => x.id === id).models.map(by).filter(Boolean); return `<h2>${esc(INDUSTRY[id] || id)}: prices and main costs</h2><p class="sub">${RULE}</p><ul class="co-list">${ms.map(m => row(m)).join('')}</ul>${why(ms)}`; }
    return `<h2>What is left when the main cost is paid</h2><p class="sub">${RULE}</p><ul class="co-list">${FIRST.map(by).filter(Boolean).map(m => row(m)).join('')}</ul><p class="pa-small">Each line has its own time and its own product. Do not rank them or add them together.</p>`;
  }
  const known = () => (pick.startsWith('c:') ? S.data.overview.companies.some(c => 'c:' + c.id === pick) : pick.startsWith('i:') ? S.data.overview.industries.some(i => 'i:' + i.id === pick) : !pick);
  function draw() {
    if (!S.data) {
      const gone = S.bad || (g.NordlData && NordlData.lost(FILE)), html = `<h2>What is left when the main cost is paid</h2>${gone ? '<p class="pa-miss"><b>The figures could not be loaded.</b> They exist, but did not reach this page.</p><button type="button" class="pa-again" data-load-again>Try again</button>' : '<p class="sub">Loading the newest figures\u2026</p>'}`;
      if (box.dataset.was !== html) { box.innerHTML = html; box.dataset.was = html; } return;
    }
    const miss = linked && pick === 'c:' + linked && !known(); if (!known()) pick = '';
    if (!sel.options.length) {
      const o = S.data.overview, opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`, az = (a, b) => a[1].localeCompare(b[1]);
      sel.innerHTML = opt('', 'All: the short list') + `<optgroup label="Companies">${o.companies.map(c => ['c:' + c.id, c.name]).sort(az).map(x => opt(...x)).join('')}</optgroup><optgroup label="Industries">${o.industries.map(i => ['i:' + i.id, INDUSTRY[i.id] || i.id]).sort(az).map(x => opt(...x)).join('')}</optgroup>`;
      sel.disabled = false;
    }
    sel.value = pick; box.innerHTML = (miss ? '<p class="pa-miss">The company you came for is not among those we have figures for.</p>' : '') + answer(); box.dataset.was = '';
    if (g.NordlEconomics) g.NordlEconomics.company(pick.startsWith('c:') ? pick.slice(2) : '');
  }
  sel.addEventListener('change', () => { pick = sel.value; try { localStorage.setItem(KEY, pick); } catch { /* private window */ } draw(); });
  function got(d) {
    if (!d) { draw(); return; }
    if (d.schema !== 'nordl.economics.export.v1' || !d.overview || !d.overview.models || !d.overview.models.length) { S.bad = true; draw(); return; }
    S.data = repair(d); if (g.NordlEconomics) g.NordlEconomics.render(S.data); draw();
  }
  addEventListener('nordl:load', e => { if (e.detail.path === FILE) draw(); });
  draw(); NordlData.when(['market'], () => NordlData.load(FILE, got).then(got));
})(typeof window === 'object' ? window : globalThis);
