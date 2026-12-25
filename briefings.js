// Past briefings: lists data/briefings/index.json and shows one day's briefing (?d=YYYY-MM-DD, default newest).
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TOPIC = { power: 'Power', gas: 'Gas', oil: 'Oil', world: 'World', tomorrow: 'Tomorrow' };
  // data-cache.js asks again for a file that does not come, and says so where it is missing
  const get = (u, part, what) => NordlData.json(u, { part, what }).catch(() => null);
  let shown = '';
  const days = document.getElementById('days'), box = document.getElementById('brief');
  const label = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  // A text that was wrong stays as it was published; what is right stands under it.
  const correction = c => !c || !c.right ? '' : `<div class="fix"><p><b>Corrected ${esc(label(c.corrected))}</b></p><p>It said: ${esc(c.said)}</p><p>Right: ${esc(c.right)}</p></div>`;
  const valid = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

  function show(date, list) {
    days.querySelectorAll('a').forEach(a => a.setAttribute('aria-current', String(a.dataset.d === date)));
    // on a phone the days are a row that scrolls: bring the chosen one into view, without moving the page
    const a = days.querySelector('a[aria-current=true]'), row = days.getBoundingClientRect(), at = a && a.getBoundingClientRect();
    if (at && (at.left < row.left || at.right > row.right)) days.scrollLeft += at.left - row.left - (row.width - at.width) / 2;
    shown = date; box.innerHTML = '<p class="meta">Loading…</p>';
    get('data/briefings/' + date + '.json', 'brief', 'this briefing').then(b => {
      if (shown !== date) return;   // another day was chosen while this one was on its way
      if (!b || !Array.isArray(b.stories)) { box.innerHTML = '<p class="meta">This briefing could not be loaded.</p>'; return; }
      const gen = b.generated ? new Date(b.generated) : null;
      box.innerHTML = `<p class="meta">${esc(label(b.date))}${gen && !isNaN(gen) ? ' · written ' + esc(gen.toISOString().slice(11, 16)) + ' UTC' : ''}</p>` +
        b.stories.map(s => `<article class="story"><p class="tag">${esc(TOPIC[s.topic] || s.topic)}</p><h2>${esc(s.title)}</h2><p class="detail">${esc(s.detail)}</p>${correction(s.correction)}` +
          `<p class="src">${s.sourceUrl && /^https:\/\//.test(s.sourceUrl) ? `<a href="${esc(s.sourceUrl)}" rel="noopener">${esc(s.source)}</a>` : esc(s.source)}` +
          `${s.ageNote ? ' · ' + esc(s.ageNote) : ''}${s.estimate ? ' · <span class="est">estimate</span>' : ''}</p></article>`).join('');
    });
  }

  get('data/briefings/index.json', 'days', 'the list of briefings').then(idx => {
    if (!idx) { days.innerHTML = '<li class="meta">The list of briefings could not be loaded.</li>'; return; }
    const list = (idx && Array.isArray(idx.briefings) ? idx.briefings : []).filter(e => valid(e.date));
    if (!list.length) { days.innerHTML = '<li class="meta">No briefings yet.</li>'; return; }
    days.innerHTML = list.map(e => `<li><a href="?d=${esc(e.date)}" data-d="${esc(e.date)}">${esc(label(e.date))}<small>${esc(e.lead || '')}</small></a></li>`).join('');
    days.querySelectorAll('a').forEach(a => a.onclick = ev => { ev.preventDefault(); history.replaceState(null, '', '?d=' + a.dataset.d); show(a.dataset.d, list); });
    const want = new URLSearchParams(location.search).get('d');
    show(valid(want) && list.some(e => e.date === want) ? want : list[0].date, list);
  });
})();
