/* The Solar & Wind page, answer first: how much power wind and sun made in the last twelve months, for one place at a time.
 * Every figure comes from data/solar-wind-answer-v1.json, which scripts/wind_sun_summary.py counts from the sources at each site
 * build; no figure stands in this file. Norway is Statistics Norway, every other place is Ember, and the two are never compared.
 * The older parts of the page stand folded below. Their scripts and data load when a fold is opened, and an old address such as
 * solar-wind.html#ember-world opens its fold. The functions at the top draw nothing, so node can test them. */
(function (g) {
  'use strict';
  const MONTH = 'January February March April May June July August September October November December'.split(' ');
  const num = v => typeof v === 'number' && isFinite(v), cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const fix = (v, d) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  const month = p => `${MONTH[+p.slice(5, 7) - 1]} ${p.slice(0, 4)}`, day = iso => `${+iso.slice(8, 10)} ${month(iso)}`;
  // An amount in TWh, with GWh for small ones: "15.3 TWh", "4.0 GWh", "none"
  function twh(v) {
    if (!num(v)) return ''; if (v === 0) return 'none';
    const G = v * 1000; return v >= 100 ? `${fix(v, 0)} TWh` : v >= 10 ? `${fix(v, 1)} TWh` : v >= 0.095 ? `${fix(v, 2)} TWh` : G >= 10 ? `${fix(G, 0)} GWh` : G >= 0.1 ? `${fix(G, 1)} GWh` : 'less than 0.1 GWh';
  }
  const share = (v, all) => { if (!num(v) || !num(all) || all <= 0) return ''; const p = 100 * v / all; return p === 0 ? '0 %' : p < 0.1 ? 'less than 0.1 %' : p < 1 ? `${fix(p, 1)} %` : `${fix(p, 0)} %`; };
  // "10 % more than", "3 % less than", "about as much as"; from a very small start in times instead
  function change(now, before) {
    if (!num(now) || !num(before) || before <= 0) return '';
    const p = 100 * (now / before - 1); if (Math.abs(p) < 0.5) return 'about as much as'; if (p > 150) return `${fix(now / before, 1)} times as much as`;
    return p <= -99.5 ? 'almost nothing against' : `${fix(Math.abs(p), 0)} % ${p > 0 ? 'more' : 'less'} than`;
  }
  // The share of wind and sun rose although, or also because, all power made changed: said only when the total fell and the share rose
  function fell(d) {
    const A = d.all; if (!A || !num(A.now) || !num(A.before) || A.now >= A.before * 0.995) return '';
    const up = ['wind', 'solar'].filter(f => num(d[f].now) && num(d[f].before) && d[f].before > 0 && d[f].now / A.now > d[f].before / A.before * 1.005); if (!up.length) return '';
    const W = f => (f === 'solar' ? 'sun' : f), seen = up.map(f => [W(f), share(d[f].before, A.before), share(d[f].now, A.now)]).filter(r => r[1] !== r[2]);
    const who = seen.length ? seen.map(r => `${r[0]} rose from ${r[1]} to ${r[2]}`).join(' and that of ') : `${up.map(W).join(' and ')} rose a little`;
    return `The share of ${who}. Part of the reason is that all power made fell by ${fix(100 * (1 - A.now / A.before), 1)} %.`;
  }
  // Ember's names as people write them; a name that is not here loses only a "(the ...)" at its end
  const LONG = { World: 'The world', AU: 'African Union', EU: 'European Union', MENA: 'Middle East and North Africa', 'Bosnia Herzegovina': 'Bosnia and Herzegovina', 'Brunei Darussalam': 'Brunei', Congo: 'Republic of the Congo', 'Congo (DRC)': 'DR Congo', "Cote d'Ivoire": 'C\u00f4te d\u2019Ivoire', 'Falkland Islands (Malvinas)': 'Falkland Islands', 'Hong Kong (SAR of China)': 'Hong Kong', 'Lao PDR': 'Laos', 'Latin America and Caribbean': 'Latin America and the Caribbean', 'Macao (SAR of China)': 'Macao', 'Palestine (State of)': 'Palestine', Reunion: 'R\u00e9union', 'Sao Tome and Principe': 'S\u00e3o Tom\u00e9 and Pr\u00edncipe', 'Taiwan (China)': 'Taiwan', 'The Philippines': 'Philippines', 'Viet Nam': 'Vietnam', 'Virgin Islands (British)': 'British Virgin Islands', 'Virgin Islands (U.S.)': 'US Virgin Islands' };
  const label = n => LONG[n] || n.replace(/ \(the\b[^)]*\)$/, '');
  const api = { twh, share, change, fell, month, label };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  g.NordlWindSunRules = api;   // wind-solar.html has its own page and uses only what is above

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), sel = $('swPlace'); if (!sel) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FILE = 'data/solar-wind-answer-v1.json', LIVE = 'data/gb-renewable-mix-v1.json', KEY = 'energy-wind-sun-place', S = { doc: undefined, gb: undefined, at: 'NO' };
  try { S.at = localStorage.getItem(KEY) || 'NO'; } catch { /* private window: not remembered */ }
  const WORD = { wind: 'Wind', solar: 'Sun' };
  const card = (h, big, text) => `<div class="pa-card"><h3>${h}</h3><p class="sw-n"><b>${big}</b></p>${text ? `<p>${text}</p>` : ''}</div>`;

  const order = d => ['wind', 'solar'].sort((a, b) => (num(d[b].now) ? d[b].now : -1) - (num(d[a].now) ? d[a].now : -1));   // the larger one first
  function fuels(d, where, norway) {
    return order(d).map(f => {
      const q = d[f]; if (!num(q.now)) return card(WORD[f], 'No figure', `Ember has no complete figures for ${f === 'solar' ? 'the sun' : 'wind'} here.`);
      const c = change(q.now, q.before), p = share(q.now, d.all && d.all.now);
      return card(norway && f === 'solar' ? 'Sun, sent to the grid' : WORD[f], twh(q.now), [q.now > 0 && c ? `${cap(c)} in the twelve months before.` : '', q.now > 0 && p ? `${cap(p)} of all power made ${where}.` : ''].filter(Boolean).join(' '));
    }).join('');
  }
  function last(d, end) {
    const L = order(d).filter(f => num(d.month[f].now)).map(f => { const c = change(d.month[f].now, d.month[f].before); return `${f === 'solar' ? 'sun' : 'wind'} <b>${twh(d.month[f].now)}</b>${c ? `, ${c} a year earlier` : ''}`; });
    return L.length ? `<p class="sw-month"><b>${month(end)}:</b> ${L.join('; ')}.</p>` : '';
  }
  function norway(N) {
    const A = N.areas.filter(a => num(a.wind)).sort((a, b) => b.wind - a.wind), low = A.filter(a => a.wind < 0.01), f = fell(N);
    const s = a => `${esc(a.name)} (${esc(a.code)})`;
    return `<h2 id="swTitle">Power from wind and sun in Norway</h2><p class="pa-when">${month(N.from)} to ${month(N.to)}, Statistics Norway</p>
<div class="pa-cards sw-two">${fuels(N, 'in Norway', true)}</div>${last(N, N.to)}
${A.length > 1 ? `<p class="pa-level"><b>Most wind power comes from ${s(A[0])}</b>, ${twh(A[0].wind)}, and ${s(A[1])}, ${twh(A[1].wind)}.${low.length ? ` ${low.map(s).join(' and ')} ${low.length > 1 ? 'have' : 'has'} almost none.` : ''}</p>` : ''}
${f ? `<p class="pa-small">${f}</p>` : ''}
<p class="pa-small">Statistics Norway counts only the solar power that reaches the grid. What owners use themselves is not in the figure, so the sun makes more than this.</p>`;
  }
  function year(p) {   // no twelve months: the last whole year, with its name
    const y = p.year, why = p.to ? `Ember\u2019s monthly figures for this place end in ${month(p.to)}, too long ago for a \u201clast twelve months\u201d.` : 'Ember has no monthly figures for this place.';
    const two = ['wind', 'solar'].sort((a, b) => (y[b].twh || 0) - (y[a].twh || 0)).map(f => { const q = y[f]; if (!num(q.twh)) return card(WORD[f], 'No figure', ''); const c = change(q.twh, q.before), s = share(q.share, 100); return card(WORD[f], twh(q.twh), [q.twh > 0 && c ? `${cap(c)} in ${y.period - 1}.` : '', q.twh > 0 && s ? `${cap(s)} of all power made there.` : ''].filter(Boolean).join(' ')); }).join('');
    return `<h2 id="swTitle">Power from wind and sun: ${esc(label(p.name))}</h2><p class="pa-when">The whole year ${esc(y.period)}, Ember</p>
<div class="pa-cards sw-two">${two}</div><p class="pa-level"><b>These are the figures for ${esc(y.period)}, not for now.</b> ${why}</p><p class="pa-small">Ember\u2019s figures can contain estimates${p.region ? '. A region is not added to its countries' : ''}.</p>`;
  }
  function other(p, E) {
    if (!p.from) return year(p);
    const F = p.name === 'World' && E.first, f = fell(p), world = p.name === 'World';
    return `<h2 id="swTitle">Power from wind and sun: ${esc(world ? 'the world' : label(p.name))}</h2><p class="pa-when">${month(p.from)} to ${month(p.to)}, Ember${p.region ? ', <b>partly estimated</b>' : ''}</p>
<div class="pa-cards sw-two">${fuels(p, world ? 'in the world' : 'there')}</div>${last(p, p.to)}
${F ? `<p class="pa-level"><b>${esc(F.year)} was the first year with more power from the sun than from wind:</b> ${twh(F.solar.twh)} (${fix(F.solar.share, 1)} % of all power) against ${twh(F.wind.twh)} (${fix(F.wind.share, 1)} %). Our figures begin in ${esc(F.since)}.</p>` : ''}
${f ? `<p class="pa-small">${f}</p>` : ''}
<p class="pa-small">${p.region ? 'Not every country has reported yet, so Ember estimates what is missing. A region is not added to its countries.' : 'Ember\u2019s figures can contain estimates.'} The shares are worked out from Ember\u2019s monthly figures.</p>`;
  }
  const list = L => `<ol>${L.map(r => `<li><span>${esc(label(r.name))}</span><b>${r.twh != null ? twh(r.twh) : fix(r.share, 0) + ' %'}</b></li>`).join('')}</ol>`;
  function now() {
    const d = S.gb, r = d && Array.isArray(d.rows) && d.rows[d.rows.length - 1], t = r ? Date.parse(r.timeUtc) : NaN;
    if (d === undefined || d === false) return 'Loading\u2026';
    if (!r || !isFinite(t) || !num(r.WIND) || !num(r.WIND_EMB)) return 'The newest British figures have not reached this page. It tries again by itself.';
    const old = Math.floor((Date.now() - t) / 36e5), gw = v => fix(v / 1000, 1) + ' GW';
    return `Great Britain at ${r.timeUtc.slice(11, 16)} UTC on ${day(r.timeUtc.slice(0, 10))}: <b>${gw(r.WIND)}</b> of wind on the main grid and <b>${gw(r.WIND_EMB)}</b> on local grids${num(r.SOLAR) ? `, <b>${gw(r.SOLAR)}</b> of sun` : ''}.<small>${old > 3 ? `This is ${old < 48 ? `${old} hours` : `${Math.floor(old / 24)} days`} old. ` : ''}Corrected and partly estimated by NESO, the grid operator. <a href="#gb-generation">Great Britain by half hour</a>, <a href="#renew-generation">Denmark, Finland and US grid areas by hour</a>. The rest of Europe is under <a href="/#grid">Generation &amp; flows</a>.</small>`;
  }
  function why(D) {
    const T = D.ember && D.ember.top, B = D.gb, N = D.norway, p = f => `${fix(B[f].building, 1)} GW`;
    const e = D.ember && D.ember.places.find(x => x.name === 'Norway'), y = S.at === 'NO' && N && N.year && e && e.year.period === N.year.period && num(e.year.solar.twh) && num(e.year.wind.twh);
    return `<h3>What belongs to it</h3>${T ? `<div class="pa-cards">${[['Most sun in ' + T.year, T.solar], ['Most wind in ' + T.year, T.wind], [`Highest share in ${T.year}, wind and sun`, T.share]].map(([h, L]) => `<div class="pa-card"><h3>${esc(h)}</h3>${list(L)}</div>`).join('')}</div>
<p class="pa-small">Ember, among the ${T.countries} countries that have figures for ${esc(T.year)}.</p>` : ''}
<dl><div><dt>Right now</dt><dd id="swNow">${now()}</dd></div>
<div><dt>What is planned</dt><dd>In Great Britain <b>${p('wind')}</b> of wind and <b>${p('solar')}</b> of sun are reported as being built.<small>The planning register of ${month(B.release + '-01')}, without repeats and old entries. Planned does not mean built. <a href="/#news">Planned projects</a></small></dd></div>
${y ? `<div><dt>Why another figure can be right too</dt><dd>For ${esc(N.year.period)} Statistics Norway has ${twh(N.year.solar)} from the sun and ${twh(N.year.wind)} from wind; Ember has ${twh(e.year.solar.twh)} and ${twh(e.year.wind.twh)}.<small>For the sun, Statistics Norway leaves out what owners use themselves. Ember takes its yearly figures for Norway from Eurostat. This page uses Statistics Norway for Norway and never mixes the two.</small></dd></div>` : ''}
<div><dt>Where they stand</dt><dd><a href="map.html">See wind and solar plants on the world map</a><small><a href="#renew-places">Lists of plants, with search</a>. What the grid needs for them is under <a href="grid-supply.html">Infrastructure &amp; Expansion</a>, companies on <a href="https://stocks.nordl.dev/investment-themes.html">Stockwatch</a>.</small></dd></div></dl>`;
  }
  const WHO = { units: ['Generating units in operation', 'EIA, every unit it has placed on a map'], states: ['Total of the power industry', 'EIA, yearly state tables'], ember: ['Ember\u2019s yearly figure', 'Ember, from IRENA'] };
  function american(D) {
    const when = w => (w.length > 4 ? month(w) : `end of ${w}`);
    return `<p><b>Three figures for what stands in the United States.</b> They come from different lists and different dates. The sources do not say what makes up the whole difference, so none of them is \u201cthe\u201d figure. A GW is what a plant can give at most, not what it makes.</p><div class="wa-scroll" tabindex="0" role="region" aria-label="Capacity in the United States, three sources"><table><thead><tr><th scope="col">Figure</th><th scope="col">Date</th><th scope="col">Sun, GW</th><th scope="col">Wind, GW</th></tr></thead><tbody>${D.us.map(r => `<tr><th scope="row">${esc(WHO[r.who][0])}<br><small>${esc(WHO[r.who][1])}</small></th><td>${esc(when(r.when))}</td><td>${num(r.solar) ? fix(r.solar, 1) : '\u2013'}</td><td>${num(r.wind) ? fix(r.wind, 1) : '\u2013'}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function method(D) {
    const N = D.norway, E = D.ember;
    return `<ul><li>The figures are counted from the sources each time this site is built.</li><li>Twelve months are the last twelve in the source, against the twelve before. If one month is missing, there is no sum.</li><li>A country whose monthly figures end more than three months before the newest in Ember\u2019s file gets its last whole year instead.</li><li>Ember gives an amount and a share for each month. All power made is worked out from the two. Where rounding would change the share too much, no share is shown.</li><li>Norway is Statistics Norway and every other place is Ember. They are never added together or mixed in one answer.</li><li>1 TWh is a billion kilowatt hours, or 1,000 GWh.</li></ul>
<p class="sub">${N ? `Norway: Statistics Norway, <a href="${esc(N.source)}">table 14093</a>, updated ${day(N.updated)}. ` : ''}${E ? `Other places: Ember, <a href="https://ember-energy.org/data/yearly-electricity-data/">yearly</a> (${day(E.released.yearly)}) and <a href="https://ember-energy.org/data/monthly-electricity-data/">monthly</a> (${day(E.released.monthly)}) electricity data, adapted by Nordl. ` : ''}Both <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. United States: U.S. Energy Information Administration. Great Britain: supported by National Energy SO Open Data; planning register from DESNZ.</p>
<p class="sub">Download: <a href="${FILE}" download>the figures on this page</a> \u00b7 <a href="data/ssb-14093-v1.json" download>Norway</a> \u00b7 <a href="data/ember-renewables-v1.json" download>Ember</a> \u00b7 <a href="data/eia-state-renewables-v1.json" download>US states</a> \u00b7 <a href="data/solar-wind-v1.json" download>lists of plants, by region</a></p>`;
  }

  function put(e, html) {   // changed parts only, and the keyboard keeps its place
    if (!e || e.dataset.was === html) return; const a = document.activeElement, i = e.contains(a) ? [...e.querySelectorAll('a,button')].indexOf(a) : -1;
    e.innerHTML = html; e.dataset.was = html; if (i >= 0) { const b = e.querySelectorAll('a,button')[i]; if (b) b.focus({ preventScroll: true }); }
  }
  function places(D) {   // Norway is Statistics Norway, so Ember's Norway is not offered here
    if (sel.dataset.full || !D.ember) return; sel.dataset.full = '1';
    const L = D.ember.places.filter(p => p.name !== 'Norway' && p.name !== 'World').sort((a, b) => label(a.name).localeCompare(label(b.name), 'en')), o = p => `<option value="${esc(p.name)}">${esc(label(p.name))}</option>`;
    sel.insertAdjacentHTML('beforeend', `<optgroup label="Countries">${L.filter(p => !p.region).map(o).join('')}</optgroup><optgroup label="Regions">${L.filter(p => p.region).map(o).join('')}</optgroup>`);
  }
  function draw() {
    const D = S.doc;
    if (D) { places(D); if (![...sel.options].some(o => o.value === S.at)) S.at = 'NO'; sel.value = S.at; }
    const p = D && S.at !== 'NO' && D.ember && D.ember.places.find(x => x.name === S.at), none = '<h2 id="swTitle">Power from wind and sun</h2>';
    put($('swAnswer'), D ? (S.at === 'NO' ? (D.norway ? norway(D.norway) : none + '<p class="pa-miss">Statistics Norway\u2019s figures are missing right now.</p>') : p ? other(p, D.ember) : none + '<p class="pa-miss">Ember\u2019s figures are missing right now.</p>')
      : none + (D === null ? '<p class="pa-miss"><b>The figures could not be loaded.</b> They exist, but did not reach this page.</p><button type="button" class="pa-again" data-load-again>Try again</button>' : '<p class="sub">Loading the figures\u2026</p>'));
    put($('swWhy'), D ? why(D) : ''); if (D) { put($('swUS'), american(D)); put($('swMethodText'), method(D)); }
  }
  sel.addEventListener('change', () => { S.at = sel.value; try { localStorage.setItem(KEY, S.at); } catch { /* private window */ } draw(); });
  const got = d => { S.doc = d && d.schema_version === 1 && d.gb && d.us ? d : null; draw(); }, live = d => { S.gb = d || null; draw(); };
  draw(); NordlData.load(FILE, got).then(got); NordlData.load(LIVE, live).then(live);

  /* ---------- the folds: a script loads once, when its fold is opened; an old address opens its fold ---------- */
  function start(d) {
    if (!d.open || !d.dataset.script) return; const src = d.dataset.script; delete d.dataset.script;
    const s = document.createElement('script'); s.src = src; document.body.append(s);
    s.onerror = () => { s.remove(); d.dataset.script = src; const e = d.querySelector('[role=status]'); if (e) e.textContent = 'This part could not be loaded. Close it and open it again to try once more.'; };
  }
  document.querySelectorAll('details[data-script]').forEach(d => { d.addEventListener('toggle', () => start(d)); start(d); });
  // The visitor is kept at the top of what they asked for while the parts around it still arrive, until they do something themselves.
  let held = null;
  const see = () => { if (held) held.scrollIntoView({ behavior: 'instant', block: 'start' }); }, free = () => { held = null; };
  const watch = new ResizeObserver(see); watch.observe($('swMain')); watch.observe($('swFolds'));
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'mousedown', 'keydown']) addEventListener(type, free, { capture: true, passive: true });
  function go() {
    const id = location.hash.slice(1), e = id && $(id); if (!e || !e.closest('#swFolds')) { free(); return; }
    for (let d = e.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    held = e; requestAnimationFrame(see);
  }
  addEventListener('hashchange', go); go();
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href^="#"]'); if (a && a.hash === location.hash) go(); });   // the same link once more
})(typeof window === 'object' ? window : globalThis);
