/* Attacks and security (security.html): documented and suspected attacks on energy, sea cables and water, by country, and official warnings about
 * control equipment. The first part works on the two files alone and is tested in node (tests/test_security_page.cjs); the second part draws.
 * Rules: country level only, no place pointed out as weak, no risk score, blame only as what the source says, and a country without events is
 * "none in our sources", never zero and never safe. */
(function (g) {
  'use strict';
  const KINDS = { all: 'All', cyber: 'Cyberattacks', physical: 'Physical' };
  const STATUS = { documented: 'Documented', suspected: 'Suspected', open: 'Not settled' };
  const MEANS = { documented: 'Researchers have documented the attack.', suspected: 'The event is reported. Who did it, or why, is suspected and not proven.', open: 'Investigators or courts have not settled if it was done on purpose.' };
  const EFFECT = { disrupted: 'Something stopped working or was damaged', none: 'No damage to supply described', unknown: 'The source does not say what it led to' };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const month = s => { const [y, m] = String(s).split('-'); return `${MONTHS[+m - 1]} ${y}`; };
  const when = e => !e.until ? month(e.when) : e.until.slice(0, 4) === e.when.slice(0, 4) ? `${MONTHS[+e.when.slice(5) - 1]} to ${month(e.until)}` : `${month(e.when)} to ${month(e.until)}`;
  const day = s => { const [y, m, d] = String(s).slice(0, 10).split('-'); return `${+d} ${MONTHS[+m - 1]} ${y}`; };
  const many = (n, one, more) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`;
  const pick = (doc, kind, k) => doc.events.filter(e => (!kind || kind === 'all' || e.kind === kind) && (!k || e.where.includes(k)));
  // how many events a country has; null, not zero, when the sources have none
  const count = (doc, kind, k) => pick(doc, kind, k).length || null;
  const WORD = { all: ['event', 'events'], cyber: ['cyberattack', 'cyberattacks'], physical: ['physical event', 'physical events'] };

  function headline(doc, kind, k, name) {
    const E = pick(doc, kind, k), proven = E.filter(e => e.status === 'documented').length, rest = E.length - proven, years = E.map(e => +e.when.slice(0, 4));
    if (!E.length) return [`${name}: none in our sources`, 'That does not mean that nothing has happened there. The two sources are not full lists.'];
    const split = [proven ? `${proven} documented` : '', rest ? `${rest} suspected or not settled` : ''].filter(Boolean).join(', ');
    return [k ? `${name}: ${many(E.length, ...WORD[kind])}` : `${many(E.length, ...WORD[kind])} against energy, cables and water`, `${split[0].toUpperCase() + split.slice(1)}. ${Math.min(...years) === Math.max(...years) ? `In ${years[0]}` : `From ${Math.min(...years)} to ${Math.max(...years)}`}. Grey means that our sources have none, not that a country is safe.`];
  }
  // days: how far back; counted from the day the file was made, so that an old file does not pretend that it is quiet now
  function recent(doc, days) { const from = new Date(Date.parse(doc.generated) - days * 864e5).toISOString().slice(0, 10); return doc.rows.filter(r => r.date >= from); }
  function warningsSay(doc) {
    const used = doc.rows.filter(r => r.used.length).length, n = recent(doc, 30).length;
    return `CISA, the US cybersecurity agency, has sent out ${many(doc.rows.length, 'warning', 'warnings')} in a year about equipment used in the energy sector${n ? `, ${n} of them in the last 30 days of the file` : ''}. ${used ? `${many(used, 'warning is', 'warnings are')} about a weakness that is known to be used in attacks.` : 'None is about a weakness on the list of those known to be used in attacks.'}`;
  }
  const level = s => s == null ? 'No score' : s >= 9 ? 'Critical' : s >= 7 ? 'High' : s >= 4 ? 'Medium' : 'Low';
  function search(doc, q, only) { const w = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean); return doc.rows.filter(r => (only !== 'used' || r.used.length) && (only !== 'critical' || r.score >= 9) && w.every(x => `${r.product} ${r.id}`.toLowerCase().includes(x))); }
  const stale = (doc, now) => (now - Date.parse(doc.generated)) / 864e5 > 8;

  // the daily file counts only when it is whole and newer than the one we have
  const better = (d, have) => !!(d && d.schemaVersion === 1 && Array.isArray(d.rows) && d.rows.length > 50 && d.rows.every(r => r && typeof r.id === 'string' && typeof r.product === 'string' && /^\d{4}-\d\d-\d\d$/.test(r.date) && Array.isArray(r.used) && (r.score === null || typeof r.score === 'number') && /^https:\/\/www\.cisa\.gov\//.test(r.url)) && Date.parse(d.generated) > (have ? Date.parse(have.generated) : 0));

  const pure = { better, KINDS, STATUS, month, when, day, pick, count, headline, recent, warningsSay, level, search, stale };
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }

  /* ================================================ drawing ================================================ */
  const N = g.NordlParts, F = g.NordlMapFrame, $ = id => document.getElementById(id), esc = N.esc;
  const FILES = { events: 'data/infrastructure-attacks-v1.json', warnings: 'data/security-warnings-v1.json' };
  const LIVE = 'https://raw.githubusercontent.com/LordOftheIdiot5/energy/live-warnings/security-warnings-v1.json';   // made once a day
  const asked = new URLSearchParams(location.search), S = { k: '', kind: KINDS[asked.get('kind')] ? asked.get('kind') : 'all', events: undefined, warnings: undefined, find: '', only: 'all', more: false };
  const link = (url, text) => /^https:\/\//.test(url) ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text), put = (id, html) => { const e = $(id); if (e.innerHTML !== html) e.innerHTML = html; };
  const again = '<button type="button" class="np-btn" data-load-again>Try again</button>';
  function need(q) { if (S[q] !== undefined) return S[q]; S[q] = null; const got = d => { if (d) { if (q !== 'warnings' || !S[q] || better(d, S[q])) S[q] = d; S[q + 'Gone'] = false; } else if (!S[q]) S[q + 'Gone'] = true; all(); }; NordlData.load(FILES[q], got).then(got); return null; }

  const SCALE = { b: [0, 2, 3, 4, 5], c: ['#7a4b33', '#a65f35', '#cf7a3a', '#f09b4f', '#ffd08a'], a: '1', z: '5 or more', s: v => String(v), u: 'events in our sources' };
  const choices = { label: 'What the colours count', now: () => S.kind, items: Object.entries(KINDS), pick: k => { S.kind = k; address(); frame.update(); list(); } };
  const say = () => { const D = S.events; if (!D) return { title: 'Attacks and security', lead: S.eventsGone ? 'The file could not be loaded.' : 'Loading the map.' }; const [title, lead] = headline(D, S.kind, S.k, S.k ? F.nameOf(S.k) : ''); return { title, lead }; };
  const view = (name, more) => ({ name, scale: SCALE, layers: [], choices, value: k => S.events ? count(S.events, S.kind, k) : null, note: () => 'Sources: MITRE ATT&CK and Leiden University. Grey: none in our sources.', say, ...more });
  function address() { const u = new URL(location.href); if (S.kind === 'all') u.searchParams.delete('kind'); else u.searchParams.set('kind', S.kind); history.replaceState(null, '', u); }
  const frame = F.create($('top'), {
    label: 'Map of attacks on energy, cables and water', detail: false, start: 'europe',
    views: { europe: view('Europe', { area: 'europe' }), world: view('World', { area: 'world', at: [12, 30, 1] }) },
    country: k => { const D = S.events; if (!D) return { now: false, notes: ['Loading the figures.'] }; const E = pick(D, 'all', k); return !E.length ? { now: false, notes: ['None in our sources. That does not mean that nothing has happened.'] } : { now: false, figs: [[String(E.length), '', E.length === 1 ? 'event' : 'events'], ...['cyber', 'physical'].filter(t => count(D, t, k)).map(t => [String(count(D, t, k)), '', t])], notes: [`Latest: ${when(E[0])}. ${STATUS[E[0].status]}.`] }; },
    on: { country: k => { S.k = k || ''; frame.update(); list(); } },
    lost: () => ['events', 'warnings'].some(q => S[q + 'Gone']) ? `<p>Some figures could not be loaded. ${again}</p>` : ''
  });

  const where = e => e.where.length ? e.where.map(k => F.nameOf(k)).join(', ') : e.place;
  function list() {
    N.choose($('scKind'), 'Which events', Object.entries(KINDS), S.kind, k => { S.kind = k; address(); frame.update(); list(); });
    const D = S.events; if (!D) { put('scSay', S.eventsGone ? `The file could not be loaded. ${again}` : 'Loading the events.'); return; }
    const E = pick(D, S.kind, S.k); put('scSay', S.k ? `${esc(E.length ? many(E.length, ...WORD[S.kind]) : 'No events')} in our sources for ${esc(F.nameOf(S.k))}. <button type="button" class="np-btn" id="scEvery">Show every country</button>` : 'The newest first. Blame is what the source says, never our own claim.');
    put('scEvents', E.map(e => `<li class="sc-${e.kind}"><p class="sc-top"><b>${esc(when(e))}</b><span>${esc(where(e))}</span><span>${e.kind === 'cyber' ? 'Cyberattack' : 'Physical'}, ${esc(e.sector === 'several' ? 'several sectors' : e.sector)}</span></p><p>${esc(e.what)}</p>
      <p class="sc-end"><b class="sc-${e.status}">${STATUS[e.status]}</b><span>${EFFECT[e.effect]}</span>${link(e.url, 'Source: ' + D.sources[e.source].name)}</p>${e.later ? `<p class="sc-later">${esc(e.later.text)} ${e.later.url === e.url ? '' : link(e.later.url, 'Read more')}</p>` : ''}</li>`).join(''));
    put('scMeans', Object.keys(STATUS).map(s => `<div><dt>${STATUS[s]}</dt><dd>${MEANS[s]}</dd></div>`).join(''));
    put('scLeft', D.leftOut.map(([a, b, c]) => `<li><b>${esc(a)}.</b> ${esc(b)} ${link(c, 'Source')}</li>`).join(''));
    put('scRule', esc(D.rule)); $('scChecked').textContent = ` Checked by us on ${day(D.checked)}.`;
  }
  const ROWS = 12;
  function warnings() {
    const D = S.warnings; N.choose($('scOnly'), 'Which warnings', [['all', 'All'], ['used', 'Used in attacks'], ['critical', 'Critical']], S.only, k => { S.only = k; S.more = false; warnings(); });
    if (!D) { put('scWarnSay', S.warningsGone ? `The warnings could not be loaded. ${again}` : 'Loading the warnings.'); return; }
    put('scWarnSay', esc(warningsSay(D))); const R = search(D, S.find, S.only), shown = S.more ? R : R.slice(0, ROWS);
    put('scWarnings', shown.length ? N.table('Warnings about equipment used in the energy sector', ['Equipment', 'Date', 'Seriousness', 'Used in attacks', 'Advice'], shown.map(r => [esc(r.product), esc(day(r.date)), r.score == null ? 'No score' : `${level(r.score)}, ${r.score.toFixed(1)}`, r.used.length ? 'Yes' : 'Not on the list', link(r.url, r.id)])) : '<p class="np-note">No warning matches.</p>');
    $('scMore').hidden = R.length <= ROWS || S.more; $('scMore').textContent = `Show all ${R.length}`;
    $('scWarnDate').textContent = `The file was made on ${day(D.generated)}${stale(D, Date.now()) ? ', so newer warnings can be missing' : ''}. It goes back ${D.days} days.`;
  }
  function all() { frame.update(); list(); warnings(); }
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'scEvery') { S.k = ''; frame.country(''); frame.update(); list(); } else if (b.id === 'scMore') { S.more = true; warnings(); }
    else if (b.dataset.save === 'events' && S.events) N.csv('attacks-on-infrastructure.csv', ['From', 'To', 'Countries', 'Type', 'Sector', 'What', 'Status', 'Source', 'Address'], S.events.events.map(e => [e.when, e.until || '', where(e), e.kind, e.sector, e.what, STATUS[e.status], S.events.sources[e.source].name, e.url]));
    else if (b.dataset.save === 'warnings' && S.warnings) N.csv('security-warnings-energy.csv', ['Date', 'Number', 'Equipment', 'Score', 'Weaknesses', 'Known to be used', 'Address'], S.warnings.rows.map(r => [r.date, r.id, r.product, r.score == null ? '' : r.score, r.weaknesses, r.used.join(' '), r.url]));
  });
  $('scFind').addEventListener('input', e => { S.find = e.target.value; S.more = false; warnings(); });
  need('events'); need('warnings'); all();
  let daily = null; const take = () => { if (better(daily, S.warnings)) { S.warnings = daily; S.warningsGone = false; all(); } };
  fetch(LIVE, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(d => { daily = d; take(); }).catch(() => {});   // without it the copy of the site stands
})(typeof window === 'object' ? window : globalThis);
