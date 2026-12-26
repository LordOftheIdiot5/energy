/* Before and after: what a visitor's change to a real thing on the Simulated map leads to. Nothing here touches the page, so it can be tested on its own;
   html() gives the text for the details panel of world-map-sim.js; report(), versus() and csv() the same figures for the report, for two plans side by side and as a table.
   The answer comes first in one sentence, then why, then the proof. The methods are those of world-map-result.js, which must be loaded first.
   Every figure is measured (from a source), calculated, estimated (a rule of thumb) or not known; the visitor's own numbers are 'yours'.
   An unknown size gives an unknown answer, never 0. No effect on price is claimed, nor whether the grid holds: the load on real lines is
   not known. No station or line is named, so no list of weak points can come out of this.

   in:  changes [{ id, of: 'plant'|'station'|'line', state: 'same'|'changed'|'closed', gone, was, now, source, date }], from NordlSim.changes()
          plant { kind, name, mw } · station { name, kvs, mva } · line { type, kv, circuits, km, pieces }; now is null when closed; null in a field = not known.
          A real line with 1 circuit has 1, or the map does not say
          gone: the real thing is no longer in its source, so "before" may be out of date
          key: the same for the same real thing in two plans; only versus() needs it
        c { climate, country(change) -> name as in the climate file, energy(change) -> { gwh, year, source } or null, fmt(value, decimals) }; all but fmt may be left out
   out: { answer, why: [..], open: [..], total: [row], changes: [{ id, key, of, title, today, plan, source, date, calculated, answer, why: [..], rows: [row], facts: [[what, value, kind, from]] }] }
          total: only the plants whose figures are known on both sides; left names the others, of counts them all
          calculated: false when no difference could be worked out
          row { id, title, unit, line, before: { v, kind, text, num }, after: { .. }, diff: { .., signed }, from, quiet }; quiet: for the report, not for the panel; v is null and kind 'not known' when it is not known
        A row that does not belong to a thing (the yearly energy of a line) is not there. That is not the same as not known. */
(function (root) {
  'use strict';
  const R = root.NordlResult, M = 'source', C = 'calculated', E = 'estimated', U = 'not known', Y = 'yours', NONE = { v: null, kind: U };
  // plants that make power, their fuel in the climate file (the same as in world-map-result.js) and their name in a sentence
  const PLANT = { turbine: ['wind', 'wind farm'], offshore: ['wind', 'offshore wind farm'], solar: ['solar', 'solar park'], hydro: ['hydro', 'hydro plant'], nuclear: ['nuclear', 'nuclear plant'], smr: ['nuclear', 'plant with small reactors'],
    gas: ['gas', 'gas plant'], coal: ['coal', 'coal plant'], bio: ['bioenergy', 'bioenergy plant'], geothermal: [null, 'geothermal plant'], tidal: [null, 'tidal power plant'] };
  const WIRE = { line: 'power line', cable: 'power cable', sea: 'sea cable', dc: 'HVDC cable' }, ROWS = ['power', 'energy', 'climate', 'carry', 'yard', 'lose', 'land', 'ground'];
  const TITLE = { power: ['The most it can give at a time', 'MW'], energy: ['Power it makes', 'GWh a year'], climate: ['CO₂ over its whole life', 'tonnes a year'], carry: ['What ordinary wires of that kind can carry', 'MW'], yard: ['Transformers', 'MVA'], lose: ['Lost in the wires', 'MW'], land: ['Kept clear of forest under overhead wires', 'hectares'], ground: ['Land it takes', 'hectares'] };
  const has = v => typeof v === 'number' && Number.isFinite(v) && v > 0, val = (v, kind) => v == null || !Number.isFinite(v) ? NONE : { v, kind }, known = x => x.v !== null;
  const RANK = [M, C, E], weaker = (...k) => RANK[Math.max(...k.map(x => RANK.indexOf(x === Y ? C : x)))];      // a sum is no surer than its least sure part
  const zero = { v: 0, kind: C };      // only for a thing the visitor has closed
  function row(id, before, after, from) {
    const diff = known(before) && known(after) ? { v: after.v - before.v, kind: weaker(C, before.kind, after.kind) } : NONE;
    return { id, title: TITLE[id][0], unit: TITLE[id][1], before, after, diff, from };
  }

  // a line that shares its masts with other voltages, where the map does not say how many circuits run at the highest: that number is an estimate
  const guessed = l => !!l.shared && !l.shared.known;
  // what a thing is, in a few words
  const SHORT = {
    plant: (p, say) => `${PLANT[p.kind] ? PLANT[p.kind][1] : 'plant of unknown kind'}, ${has(p.mw) ? `${say(p.mw)} MW` : 'size not known'}`,
    line: (l, say) => `${has(l.circuits) ? `${guessed(l) ? 'at least ' : ''}${l.circuits} × ` : ''}${has(l.kv) ? `${l.kv} kV ` : 'voltage not known, '}${WIRE[l.type] || 'connection'}, ${has(l.km) ? `${say(l.km)} km` : 'length not known'}${guessed(l) ? ' (number of circuits estimated)' : ''}`,
    station: (s, say) => `${(s.kvs || []).filter(has).length ? `${s.kvs.filter(has).join('/')} kV` : 'voltage not known'}, ${has(s.mva) ? `${say(s.mva)} MVA of transformers` : 'size not known'}`,
  };

  // ------------------------------------------------------------------ one plant
  function plant(x, c, say) {
    const land = c.country ? c.country(x) : null, { was, now } = x, held = c.energy ? c.energy(x) : null, real = held && Number.isFinite(held.gwh) && held.gwh >= 0 ? held : null, facts = [], why = [];
    // more MW in a hydro plant does not bring more water, and a plant made into one may have none: its year after a change is not known
    const water = !!now && now.kind === 'hydro', bigger = has(was.mw) && now && has(now.mw) ? Math.sign(now.mw - was.mw) : null;
    // a real figure belongs to the plant as it was. After a change of size it follows the size; after a change of kind it says nothing
    const make = (p, old) => {
      if (!p || !PLANT[p.kind]) return NONE;
      if (real) { if (old) return val(real.gwh, M); if (p.kind === was.kind && has(p.mw) && has(was.mw)) return val(real.gwh * p.mw / was.mw, E); }
      const run = has(p.mw) ? R.running(p, c.climate, land) : null; return run ? val(p.mw * 8.76 * run.share / 100, E) : NONE;
    };
    const grams = p => c.climate && PLANT[p.kind] && c.climate.plants.gramsPerKwh[PLANT[p.kind][0]], burn = (p, e) => known(e) && has(grams(p)) ? val(e.v * grams(p), E) : NONE;
    const e0 = make(was, true), e1 = water ? NONE : now ? make(now, false) : zero, g0 = burn(was, e0), g1 = now ? burn(now, e1) : zero;
    const told = (p, when, kind) => facts.push([`${when}: ${PLANT[p.kind] ? PLANT[p.kind][1] : 'kind not known'}`, has(p.mw) ? `${say(p.mw)} MW` : U, has(p.mw) ? kind : U, kind === Y ? 'Your own number' : x.source || 'Source not given']);
    told(was, 'Before', M); if (now) told(now, 'After', has(now.mw) && now.mw === was.mw ? M : Y);
    if (real) facts.push([`Made in ${real.year}`, `${say(real.gwh)} GWh`, M, real.source]);
    for (const p of [was, now]) if (p && PLANT[p.kind] && !(p === now && (water || p.kind === was.kind))) {
      const run = R.running(p, c.climate, land), g = grams(p);
      if (run && !(real && p === was)) facts.push([`A ${PLANT[p.kind][1]} runs at full power`, `${say(run.share)}% of the year`, E, run.own ? 'Your own number' : run.year ? `What ${land}’s plants of this kind really made in ${run.year}. ${c.climate.source}` : 'An ordinary figure for this kind of plant, not for this one']);
      if (has(g)) facts.push([`World average for ${PLANT[p.kind][0]}, ${c.climate.plants.year}`, `${say(g)} g of CO₂ per kWh`, M, `Building, fuel and running. ${c.climate.source}`]);
    }
    facts.push(['Land', U, U, 'We hold no figure for the ground a plant stands on']);
    if (water) {
      why.push(was.kind === 'hydro' ? 'What a hydro plant makes in a year depends on the water, and we do not have that here.' : 'A hydro plant needs a river with enough water and fall. Whether there is one here is not in our data.');
      if (was.kind === 'hydro' && bigger > 0) why.push('The river gets no more water from a larger plant. More MW mostly gives more power at the same time, not as much more in the year.');
      if (was.kind === 'hydro' && bigger < 0) why.push('With the same water, a smaller plant cannot make more than today. How much less depends on how often there is more water than it can use.');
      why.push('The CO₂ is counted from the yearly power, so that is not known either.');
    }
    if (water && has(was.mw) && has(now.mw)) { /* said above */ } else if (!known(e0) || !known(e1)) why.push(!has(was.mw) || (now && !has(now.mw)) ? 'The size is not in our source, so what it makes in a year is not known.' : 'We have no figure for how much this kind of plant makes in a year.');
    else why.push(real ? `It made ${say(real.gwh)} GWh in ${real.year}.${now ? ' The figure after the change follows the size.' : ''}` : 'What it makes in a year is worked out from its size and kind, not from its own meter.');
    if (known(e0) && known(e1) && !(known(g0) && known(g1))) why.push('We have no CO₂ figure for this kind of plant.');
    const k = c.climate && c.climate.countries[land], d = known(e0) && known(e1) ? e1.v - e0.v : null;
    if (k && d) why.push(`That is ${say(Math.abs(d) / (k.demandTwh * 1000) * 100)}% of the power ${land} used in ${k.year}.`);
    if (d < 0) why.push('What would make the power instead is not known. The CO₂ here is only this plant’s own.');
    if (d < 0 && known(g0)) why.push('A part of that CO₂ came from building the plant, and closing it does not undo that.');
    const power = [{ ...row('power', val(has(was.mw) ? was.mw : null, M), now ? val(has(now.mw) ? now.mw : null, now.mw === was.mw ? M : Y) : zero, 'The size of the plant'), quiet: !water }];
    return { rows: [...power, row('energy', e0, e1, 'Size × 8,760 hours × share of the year at full power'), row('climate', g0, g1, 'GWh × grams per kWh, over the whole life of the plant'), row('ground', NONE, NONE, 'Not in our data')], facts, why };
  }

  // ------------------------------------------------------------------ one line
  function line(x, c, say) {
    const { was, now } = x, facts = [], why = [], fits = l => l && WIRE[l.type] && has(l.kv);
    // which wires a real line has is not in our data, so all of this is an estimate from ordinary ones
    const carry = l => fits(l) && has(l.circuits) ? val(R.cap(l.type, l.kv) * l.circuits, E) : NONE, c0 = carry(was), c1 = now ? carry(now) : zero;
    // the real load is not known. Both are compared with the same power: as much as the smaller of the two can carry
    const at = now ? known(c0) && known(c1) ? Math.min(c0.v, c1.v) : null : known(c0) ? c0.v : null;
    const lose = l => at !== null && has(l.km) ? val(R.lost(l.type, l.kv, l.circuits, l.km, at), E) : NONE;
    const l0 = lose(was), l1 = now ? lose(now) : zero, clear = l => WIRE[l.type] && has(l.km) && (l.type !== 'line' || has(l.kv)) ? val(R.strip(l.type, l.kv) * l.km / 10, E) : NONE;
    const words = l => SHORT.line(l, say), whole = l => fits(l) && has(l.circuits) && has(l.km);
    facts.push(['Before', words(was), !whole(was) ? U : was.shared ? was.shared.known ? M : E : was.circuits === 1 ? E : M, x.source || 'Source not given']); if (now) facts.push(['After', words(now), Y, 'Your own choice']);
    if (at !== null) facts.push(['Losses are compared at', `${say(at)} MW`, E, 'As much as the smaller of the two can carry. The real load is not known']);
    facts.push(['Wires', 'ordinary for the voltage', E, 'pandapower’s standard types, planned at 85%. The real wires can be thicker or thinner']);
    if (!known(c0) || !known(c1)) why.push('The voltage or the number of circuits is not in our source, so what it can carry is not known.');
    else why.push('This is what ordinary wires of that voltage can carry, not a measured limit of this line.');
    if (was.shared && has(was.circuits)) { const n = `${was.circuits} circuit${was.circuits > 1 ? 's' : ''}`, also = `The same masts also carry ${was.shared.kvs.join(' and ')} kV, which is not counted here.`;
      why.push(was.shared.known ? `The map says ${n} at ${was.kv} kV. ${also}` : `The map does not say how many circuits run at ${was.kv} kV. We count at least ${was.circuits}, an estimate. With more circuits the line carries more than this. ${also}`); }
    if (was.circuits === 1 && !was.shared) why.push('The map says 1 circuit, and it also says 1 when it does not know. With more circuits the line carries more than this.');
    if (was.pieces > 1) why.push(`The line is pieced together from ${was.pieces} pieces of map data, so its length can be longer or shorter than this.`);
    if (at !== null && !(known(l0) && known(l1))) why.push('The length is not known, so neither is the loss.');
    if (!now) why.push('Which way the power would go instead, and what is lost there, is not known.');
    else if (known(l0) && known(l1) && l0.v !== l1.v) why.push(`Carrying the same ${say(at)} MW, it would lose ${say(l1.v)} MW instead of ${say(l0.v)} MW.`);
    if ([was, now].some(l => l && l.type === 'cable')) why.push('Digging a cable down takes ground too. That is not counted.');
    return { rows: [row('carry', c0, c1, '0.85 × √3 × kV × kA × circuits'), row('lose', l0, l1, 'Resistance of the wires at the same power'), row('land', clear(was), now ? clear(now) : zero, 'Length × width kept clear of trees, 15 to 40 m by voltage, our estimate')], facts, why };
  }

  // ------------------------------------------------------------------ one station
  function station(x, c, say) {
    const { was, now } = x, volts = s => (s.kvs || []).filter(has), list = s => volts(s).length ? volts(s).join('/') + ' kV' : U, mva = (s, kind) => has(s.mva) ? val(s.mva, kind) : NONE;
    const facts = [['Voltages before', list(was), volts(was).length ? M : U, x.source || 'Source not given']]; if (now) facts.push(['Voltages after', list(now), volts(now).length ? volts(now).join() === volts(was).join() ? M : Y : U, 'Your own choice']);
    const m0 = mva(was, Y), m1 = now ? mva(now, Y) : zero, why = [];
    facts.push(['Land', U, U, 'We hold no figure for the ground a substation stands on']);
    if (has(was.mva) || (now && has(now.mva))) facts.push(['Size of the transformers', 'your own number', Y, 'We hold no figure for real substations']);
    if (!known(m0) || !known(m1)) why.push('How large the transformers in a real substation are is not in our source, so the difference is not known.');
    if (!now) why.push('Which lines and customers depend on it, and where the power would go instead, is not known.');
    return { rows: [row('yard', m0, m1, 'Your own numbers'), row('ground', NONE, NONE, 'Not in our data')], facts, why };
  }

  // ------------------------------------------------------------------ in words
  const co2 = (v, say) => Math.abs(v) >= 1e6 ? `${say(v / 1e6)} million` : say(v), get = (rows, id) => rows.find(r => r.id === id);
  function sentence(x, rows, say) {
    const { was, now } = x, d = id => { const r = get(rows, id); return r && r.diff.v; };
    if (x.of === 'plant') {
      const who = was.name || `This ${PLANT[was.kind] ? PLANT[was.kind][1] : 'plant'}`, e = d('energy'), g = d('climate');
      const p = rows.find(r => r.id === 'power' && !r.quiet), name = was.name || 'this plant', old = was.kind === 'hydro';
      if (p && known(p.diff)) return `${old ? who : `As a hydro plant, ${name}`} could ${p.diff.v ? '' : 'still '}give up to ${say(p.after.v)} MW at a time${p.diff.v ? ` instead of ${say(p.before.v)} MW` : ''}. ${!old ? 'What it would make in a year is not known' : p.diff.v > 0 ? 'How much more it would make in a year is not known' : 'It would not make more in a year than today, and how much less is not known'}.`;
      if (e === null) return now ? `What the change at ${was.name || 'this plant'} leads to is not known.` : `Without ${was.name || 'this plant'}, what it makes today is gone. How much that is, is not known.`;
      const air = g ? `, and its CO₂ would ${g > 0 ? 'rise' : 'fall'} by about ${co2(Math.abs(g), say)} tonnes a year` : '';
      return e === 0 ? `${who} would make as much as before${air}.` : now ? `${who} would make about ${say(Math.abs(e))} GWh ${e > 0 ? 'more' : 'less'} a year${air}.` : `Without ${was.name || 'this plant'}, about ${say(-e)} GWh a year is no longer made${air}.`;
    }
    if (x.of === 'line') {
      const r = get(rows, 'carry'), kind = WIRE[was.type] || 'connection';
      if (!known(r.before) || !known(r.after)) return now ? `What the change to this ${kind} leads to is not known.` : `This ${kind} no longer carries power. How much it could carry is not known.`;
      if (!now) return `This ${kind} no longer carries power. Ordinary wires of its kind can carry about ${say(r.before.v)} MW.`;
      return Math.abs(r.diff.v) < 1e-9 ? `This ${kind} could carry as much as before, about ${say(r.after.v)} MW.` : `This ${kind} could carry about ${say(r.after.v)} MW instead of ${say(r.before.v)} MW.`;
    }
    const r = get(rows, 'yard'), a = (was.kvs || []).join('/'), b = now && (now.kvs || []).join('/');
    if (!now) return 'This substation is closed. What that leads to is not known.';
    const size = r.diff.v ? `its transformers would be ${say(Math.abs(r.diff.v))} MVA ${r.diff.v > 0 ? 'larger' : 'smaller'}` : known(r.after) && !known(r.before) ? `it would have ${say(r.after.v)} MVA of transformers. How much it has today is not known` : '';
    return a !== b ? `This substation would have ${b || 'no known voltage'}${b ? ' kV' : ''} instead of ${a || 'an unknown voltage'}${a ? ' kV' : ''}${size ? `, and ${size}` : ''}.` : size ? `This substation stays at the same voltage, and ${size}.` : 'What the change to this substation leads to is not known.';
  }
  const TITLES = { plant: x => x.was.name || 'Plant', station: () => 'Substation', line: x => (WIRE[x.was.type] || 'connection').replace(/^./, s => s.toUpperCase()) }, HOW = { plant, station, line };
  const OPEN = ['The price of power', 'Whether the grid holds: the load on real lines is not known', 'What it costs to build or take down', 'Permits, noise and wildlife'];

  // each figure of a row in words, and the row in one line
  function put(r, say) {
    const n = v => r.id === 'climate' ? co2(v, say) : say(Math.abs(v)), tell = x => ({ ...x, text: known(x) ? `${n(x.v)} ${r.unit}` : 'Not known', num: known(x) ? n(x.v) : 'Not known' }), d = r.diff.v, more = d > 0 ? 'more' : 'less', same = d !== null && Math.abs(d) < 1e-9;
    const [b, a] = [r.before, r.after], line = !known(b) && !known(a) ? 'Not known' : same ? `No change: ${n(a.v)} ${r.unit}` : known(b) && known(a) ? `From ${n(b.v)} to ${n(a.v)} ${r.unit}` : known(a) ? a.v === 0 ? 'How much is gone is not known' : `Not known before, then ${n(a.v)} ${r.unit}` : `${n(b.v)} ${r.unit} before, then not known`;
    return { ...r, line, before: tell(b), after: tell(a), diff: { ...r.diff, text: d === null ? 'Not known' : same ? 'None' : `${n(d)} ${r.unit} ${more}`, signed: d === null ? 'Not known' : same ? 'No change' : `${d > 0 ? '+' : '−'}${n(Math.abs(d))}` } };
  }

  const names = l => l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] || '';
  function explain(changes, c = {}) {
    // three figures at most: more would look surer than it is
    const say = v => { const r = +v.toPrecision(3), a = Math.abs(r), n = a >= 100 || Number.isInteger(r) ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : Math.min(6, 2 - Math.floor(Math.log10(a))); return c.fmt ? c.fmt(r, n) : r.toLocaleString('en-GB', { maximumFractionDigits: n }); };
    const list = (Array.isArray(changes) ? changes : []).filter(x => x && HOW[x.of] && x.was && (x.state === 'closed' || (x.state === 'changed' && x.now))).map(x => {
      const y = { ...x, now: x.state === 'closed' ? null : x.now }, r = HOW[x.of](y, c, say);
      if (x.gone) r.why.push('It is no longer in the newest version of its source, so the figures before may be out of date.');
      if (x.gone === null) r.why.push('The map data did not load. So we could not look for a note about it, or check that it is still in its source.');
      if (x.date) r.facts.push(['Data from', x.date, M, x.source || 'Source not given']);
      return { id: x.id, key: x.key, of: x.of, title: TITLES[x.of](y), note: x.note && x.note.text ? { text: x.note.text, source: x.note.source || 'Source not given' } : null, today: SHORT[x.of](y.was, say), plan: y.now ? SHORT[x.of](y.now, say) : x.of === 'plant' ? 'closed' : 'taken away', source: x.source || 'Source not given', date: x.date || '', calculated: r.rows.some(z => !z.quiet && known(z.diff)), answer: sentence(y, r.rows, say), why: r.why, rows: r.rows.map(z => put(z, say)), facts: r.facts };
    });
    // lines and substations have no name here, so a number tells them apart
    for (const x of list) { const like = x.of === 'plant' ? [] : list.filter(y => y.of === x.of && y.title.replace(/ [0-9]+$/, '') === x.title); if (like.length > 1) like.forEach((y, n) => { y.title += ` ${n + 1}`; }); }
    // together: only what can be added. A part that is not known is left out and named, never counted as 0. Capacities and losses of lines in different places are not added
    const total = ['energy', 'climate'].map(id => {
      const all = list.filter(x => get(x.rows, id)); if (!all.length) return null;
      const left = all.filter(x => !known(get(x.rows, id).diff)).map(x => x.title), rows = all.map(x => get(x.rows, id)).filter(r => known(r.diff));
      const add = k => rows.length ? { v: rows.reduce((t, r) => t + r[k].v, 0), kind: weaker(C, ...rows.map(r => r[k].kind)) } : NONE;
      return { ...row(id, add('before'), add('after'), 'The sum of the plants'), title: id === 'energy' ? 'Power they make' : 'CO₂ over their whole life', of: all.length, unknown: left.length, left };
    }).filter(Boolean).map(r => put(r, say));
    if (!list.length) return { answer: 'Nothing real is changed yet.', why: [], open: [], total: [], changes: [] };
    if (list.length === 1) return { answer: list[0].answer, why: list[0].why, open: OPEN, total: [], changes: list };
    const [e, g] = [total.find(t => t.id === 'energy'), total.find(t => t.id === 'climate')], rest = list.filter(x => x.of !== 'plant').length, why = [];
    const some = e && known(e.diff), alike = some && g && g.left.join() === e.left.join(), sum = some ? e.of - e.unknown : 0, air = alike && g.diff.v ? `, and ${sum > 1 ? 'their' : 'its'} CO₂ would ${g.diff.v > 0 ? 'rise' : 'fall'} by about ${co2(Math.abs(g.diff.v), say)} tonnes a year` : '';
    const answer = !e ? `You have changed ${list.length} parts of the grid. See each of them below.` : some ? `${e.unknown ? `${sum} of the ${e.of} plants you changed` : e.of === 1 ? 'The plant you changed' : 'Together, the plants you changed'} would make ${Math.abs(e.diff.v) < 1e-9 ? 'as much as before' : `about ${say(Math.abs(e.diff.v))} GWh ${e.diff.v > 0 ? 'more' : 'less'} a year`}${air}.${e.unknown ? ` Not counted, because the yearly figure is not known: ${names(e.left)}.` : ''}`
      : `What your changes lead to together is not known: ${e.unknown === 1 ? 'one plant has' : `${e.unknown} plants have`} no known figure.`;
    if (some && g && !alike) why.push(known(g.diff) ? `The CO₂ sum leaves out ${names(g.left)}, because it is not known there.` : 'The CO₂ of these plants is not known.');
    if (some && e.diff.v < 0) why.push('What would make the power instead is not known. The CO₂ here is only the plants’ own.');
    if (e && rest) why.push(`${rest === 1 ? 'One change is' : `${rest} changes are`} to the grid. What wires in different places can carry is not added together.`);
    return { answer, why, open: OPEN, total, changes: list };
  }

  // ------------------------------------------------------------------ the text for the details panel
  // r: from explain() with the one change; all: from explain() with every change in the plan; e: escapes text; opened: the ids that are unfolded
  const WORD = { [M]: 'From source', [C]: 'Calculated', [E]: 'Estimated', [Y]: 'Yours', [U]: 'Not known' }, mark = k => `<em class="wm-kind-${k === U ? 'unknown' : k}">${WORD[k]}</em>`;
  function html(r, all, e, opened = new Set()) {
    const one = r.changes[0]; if (!one) return ''; const x = { ...one, rows: one.rows.filter(w => !w.quiet) };
    const together = all && all.changes.length > 1 && all.total.some(t => t.of > 1) ? `<p class="wm-src"><b>All your changes to real plants:</b> ${e(all.answer)}${known(all.total[0].diff) ? ' Estimated.' : ''}${e(notes(all))}</p>` : '';
    if (!x.calculated) return `<p class="wm-src">The effect of this change is not calculated yet. ${x.why.map(e).join(' ')}</p>${together}`;
    const fold = (id, head, body) => `<details class="wm-res" data-row="${id}"${opened.has(id) ? ' open' : ''}><summary>${head}</summary>${body}</details>`, cell = (n, f) => `<dt>${n}</dt><dd>${known(f) ? e(f.text) + ' ' : ''}${mark(f.kind)}</dd>`;
    return `<h3>Before and after</h3><p class="wm-verdict" role="status"><span><b>${e(x.answer)}</b> ${mark((x.rows.find(w => known(w.diff)) || x.rows[0]).diff.kind)}</span></p>
      ${x.rows.map(w => fold('change-' + w.id, `<span><b>${e(w.title)}</b>${e(w.line)}${known(w.diff) ? ' ' + mark(w.diff.kind) : ''}</span>`, `<dl>${cell('Before', w.before)}${cell('After', w.after)}${cell('Difference', w.diff)}</dl><p>${e(w.from)}.</p>`)).join('')}
      ${fold('change-why', '<span><b>Why, and what we do not know</b></span>', x.why.map(t => `<p>${e(t)}</p>`).join('') + `<p><b>Not worked out here:</b> ${r.open.map(e).join('; ')}.</p>`)}
      ${fold('change-proof', '<span><b>Where the numbers come from</b></span>', `<dl>${x.facts.map(f => `<dt>${e(f[0])}</dt><dd>${f[1] === U ? '' : e(f[1]) + ' '}${mark(f[2])}</dd>`).join('')}</dl><ul>${[...new Set(x.facts.map(f => f[3]))].map(t => `<li>${e(t)}</li>`).join('')}</ul>`)}${together}`;
  }

  // ------------------------------------------------------------------ the whole plan: for the report, beside another plan, and as a table for a spreadsheet
  const KIND_OF = { plant: ['power plant', 'power plants'], station: ['substation', 'substations'], line: ['line or cable', 'lines or cables'] };
  // the short answer: how much is changed, then what it leads to together
  // a note about a plant stands beside every sum it is in: its MW are not to be read without it
  const noted = r => r.changes.filter(x => x.note), notes = r => noted(r).map(x => ` ${r.changes.length > 1 ? `${x.title}: ` : ''}${x.note.text}`).join('');
  function summary(r) {
    if (!r.changes.length) return r.answer;
    const n = r.changes.length, parts = ['plant', 'station', 'line'].map(of => [r.changes.filter(x => x.of === of).length, KIND_OF[of]]).filter(p => p[0]).map(([k, w]) => `${k} ${w[k > 1 ? 1 : 0]}`);
    return `This plan changes ${n} real thing${n > 1 ? 's' : ''}: ${names(parts)}. ${r.total.length || n === 1 ? r.answer : 'What they lead to together is not worked out, because lines and substations in different places cannot be added.'}${notes(r)}`;
  }
  const amount = (f, e, text) => known(f) ? `${e(text)} ${mark(f.kind)}` : mark(U), figure = (r, e) => `<th scope="row">${e(r.title)}<small>${e(r.unit)}</small></th>`;
  const left = (t, e) => t.unknown ? `<p>${e(t.title)}: counts ${t.of - t.unknown} of ${t.of} plants. Left out, because it is not known: ${e(t.left.join(', '))}.</p>` : '';
  const grid = (rows, e) => `<table class="ba"><thead><tr><th scope="col">Figure</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Difference</th></tr></thead><tbody>${rows.map(r => `<tr>${figure(r, e)}<td>${amount(r.before, e, r.before.num)}</td><td>${amount(r.after, e, r.after.num)}</td><td>${amount(r.diff, e, r.diff.signed)}</td></tr>`).join('')}</tbody></table>`;
  // what each source was used for, with the figure taken from it
  const sources = x => [`${x.source}${x.date ? `, data of ${x.date}` : ''}`, ...(x.note ? [`Note on ${x.title}: ${x.note.source}`] : []), ...x.facts.filter(f => f[3] !== x.source && !/^Your own/.test(f[3])).map(f => `${f[0]}: ${f[2] === U ? 'not known' : `${f[1]} (${WORD[f[2]].toLowerCase()})`}. ${f[3]}`)];
  // the changes for a page that prints; everything here is about real things, so new things of the visitor stay out of it
  function report(r, e) {
    if (!r.changes.length) return '';
    return `<p class="v">${e(summary(r))}</p>${r.why.length && r.changes.length > 1 ? `<ul>${r.why.map(t => `<li>${e(t)}</li>`).join('')}</ul>` : ''}
      ${r.total.length ? `<section class="thing"><h3>All changed plants together</h3>${grid(r.total, e)}${r.total.map(t => left(t, e)).join('')}</section>` : ''}
      ${r.changes.map(x => `<section class="thing"><h3>${e(x.title)}</h3><p>Today: ${e(x.today)}. In this plan: ${e(x.plan)}.</p>${x.note ? `<p data-note><b>Note:</b> ${e(x.note.text)}</p>` : ''}<p><b>${e(x.answer)}</b></p>${grid(x.rows, e)}<ul>${x.why.map(t => `<li>${e(t)}</li>`).join('')}</ul></section>`).join('')}
      <h3>Not worked out</h3><p>${r.open.map(e).join('. ')}.</p>
      ${[['How it was worked out', x => x.rows.filter(w => known(w.before) || known(w.after)).map(w => `${w.title}: ${w.from}`)], ['Sources', sources]].map(([h, f]) => `<h3>${h}</h3><ul>${[...new Set(r.changes.flatMap(f))].map(t => `<li>${e(t)}</li>`).join('')}</ul>`).join('')}`;
  }

  // two plans, each from explain(): the same rows for both. A thing only one of them changes stays as today in the other
  function versus(a, b) {
    const twice = l => { const n = new Map(); return l.map(x => { const k = x.key ?? x.id, i = n.get(k) || 0; n.set(k, i + 1); return [`${k}#${i}`, x]; }); }, A = new Map(twice(a.changes)), B = new Map(twice(b.changes));
    return [...new Set([...A.keys(), ...B.keys()])].map(k => {
      const x = A.get(k), y = B.get(k), one = x || y, side = (z, id) => { if (z) return get(z.rows, id); const r = get(one.rows, id); return { ...r, after: { ...r.before }, diff: known(r.before) ? { v: 0, kind: r.before.kind, text: 'None', signed: 'No change' } : { ...NONE, text: 'Not known', signed: 'Not known' }, as: true }; };
      return { of: one.of, title: one.title.replace(one.of === 'plant' ? /$^/ : / [0-9]+$/, ''), today: one.today, plans: [x, y].map(z => z ? z.plan : 'as today'), rows: one.rows.map(r => ({ id: r.id, title: r.title, unit: r.unit, before: [side(x, r.id).before, side(y, r.id).before], sides: [side(x, r.id), side(y, r.id)] })) };
    });
  }
  function versusHtml(a, b, name, e) {
    const all = versus(a, b), no = {}, many = of => all.filter(x => x.of === of).length > 1, cell = s => `<td>${amount(s.after, e, s.after.num)}${s.as ? '<small>As today</small>' : known(s.diff) ? `<small>${e(s.diff.signed)}</small>` : ''}</td>`;
    if (!all.length) return '<p>Neither plan changes a real thing. There is nothing to compare here.</p>';
    const head = first => `<thead><tr><th scope="col">Figure</th>${first}${name.map(n => `<th scope="col">${e(n)}</th>`).join('')}</tr></thead>`, sum = id => [a, b].map(r => r.total.find(t => t.id === id) || (r.changes.length === 1 && r.changes[0].of === 'plant' ? { ...get(r.changes[0].rows, id), unknown: 0 } : null)), sums = ['energy', 'climate'].map(id => [id, sum(id)]).filter(s => s[1].some(Boolean));
    const today = r => known(r.before[0]) && known(r.before[1]) && r.before[0].num !== r.before[1].num ? r.before.map(f => amount(f, e, f.num)).join('<br>') : amount(r.before[0], e, r.before[0].num), odd = all.some(x => x.rows.some(r => r.before[0].num !== r.before[1].num));
    return `<div class="wm-two wm-two-top">${[a, b].map((r, n) => `<div><b>${e(name[n])}</b><p>${e(r.changes.length ? summary(r) : 'This plan changes nothing real.')}</p></div>`).join('')}</div>
      ${sums.length ? `<h3>All changed plants together, against today</h3><table class="ba">${head('')}<tbody>${sums.map(([id, s]) => { const r = s.find(Boolean); return `<tr>${figure({ title: id === 'energy' ? 'Power they make' : 'CO₂ over their whole life', unit: r.unit }, e)}${s.map(t => `<td>${t ? amount(t.diff, e, t.diff.signed) : 'No plant changed'}${t && t.unknown ? `<small>Without ${e(t.left.join(', '))}: not known</small>` : ''}</td>`).join('')}</tr>`; }).join('')}</tbody></table>` : ''}
      ${all.map(x => { no[x.of] = (no[x.of] || 0) + 1; return `<h3>${e(x.title)}${x.of !== 'plant' && many(x.of) ? ` ${no[x.of]}` : ''}</h3><p class="wm-src">Today: ${e(x.today)}</p><table class="ba">${head('<th scope="col">Today</th>')}<tbody><tr><th scope="row">In the plan</th><td></td>${x.plans.map(t => `<td>${e(t)}</td>`).join('')}</tr>${x.rows.map(r => `<tr>${figure(r, e)}<td>${today(r)}</td>${r.sides.map(cell).join('')}</tr>`).join('')}</tbody></table>`; }).join('')}
      ${odd ? '<p class="wm-src">The two plans were saved with different figures for today. Each is compared with its own.</p>' : ''}<p class="wm-src">The same method for both plans. Not worked out: the price of power, and whether the grid holds.</p>`;
  }

  // one row per figure, for a spreadsheet: numbers without spaces or commas, an empty cell and "Not known" where we do not know. Commas between, as the standard says
  const HEAD = ['Status', 'Real thing', 'Type', 'Today', 'In this plan', 'Figure', 'Unit', 'Before', 'Before: how sure', 'After', 'After: how sure', 'Difference', 'Difference: how sure', 'Method', 'Sources', 'Source data from', 'Note'];
  function csv(r) {
    // a spreadsheet runs a text that starts like this as a formula, and names come from files
    const text = t => { const s = /^[=+@\t\r-]/.test(t) ? `'${t}` : t; return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }, num = f => !known(f) ? '' : String(f.kind === M || f.kind === Y ? f.v : +f.v.toPrecision(3)), three = w => ['before', 'after', 'diff'].flatMap(k => [num(w[k]), WORD[w[k].kind]]);
    const lines = r.changes.flatMap(x => x.rows.map(w => [text('A plan on a simulated map, not reality'), text(x.title), text(KIND_OF[x.of][0]), text(x.today), text(x.plan), text(w.title), text(w.unit), ...three(w), text(w.from), text([...new Set(sources(x))].join(' | ')), x.date, text(x.note ? x.note.text : '')]));
    for (const t of r.total) lines.push([text('A plan on a simulated map, not reality'), 'All changed plants together', 'sum', '', '', text(t.title), text(t.unit), ...three(t), text(t.from), 'The rows above', '', text((t.unknown ? `Counts ${t.of - t.unknown} of ${t.of} plants. Left out, because it is not known: ${t.left.join(', ')}` : `Counts all ${t.of} plants`) + noted(r).map(x => `. ${x.title}: ${x.note.text}`).join(''))]);
    return '\ufeff' + [HEAD.map(text), ...lines].map(l => l.join(',')).join('\r\n') + '\r\n';
  }

  root.NordlChange = { explain, html, summary, report, versus, versusHtml, csv, HEAD, PLANT, ROWS };
})(typeof window === 'undefined' ? globalThis : window);
