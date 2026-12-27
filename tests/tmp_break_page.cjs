// temporary: breaks one thing at a time in a copy of the public site and expects the browser test to notice
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), site = process.argv[2];
const B = [
  ["label on the map", "gas.js", "label: 'Map of gas in Europe',", "label: 'x', written: () => 'Map of gas',"],
  ["fullest first in the table", "gas.js", "rows($('gpSort').value || 'name')", "rows('name')"],
  ["missing store level as zero", "gas.js", "fig(r && one(r.pct) + '%'", "fig(one(r ? r.pct : 0) + '%'"],
  ["page follows the map", "gas.js", "if (k) choose(k, true);", ""],
  ["map follows the page", "gas.js", "if (!fromMap) frame.country(k === EU ? '' : k);", ""],
  ["link keeps the map", "gas.js", "u.searchParams.set('map', v)", "u.searchParams.delete('map')"],
  ["one scale", "gas.js", "const both = [...R.map(c => bar(c, c.value,", "const both = [...R.map(c => bar(c, c.value * 2,"],
  ["lost stores are said", "gas.js", "gone[q] ? `The figures could not", "false ? `The figures could not"],
  ["credit in the download", "gas.js", "q => [x.name, x.k, ...q, x.r.day, 'GIE AGSI']", "q => [x.name, x.k, ...q, x.r.day, '']"],
  ["small text", "gas.html", "<p class=\"np-guess\">Stores fill", "<p class=\"np-guess\" style=\"font-size:12px\">Stores fill"],
  ["too wide", "gas.html", "<div class=\"np-figs\" id=\"gpFigs\">", "<div style=\"width:2100px\">x</div><div class=\"np-figs\" id=\"gpFigs\">"],
  ["nothing broken", "gas.html", "<main>", "<main>"]];
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const one = ([name, file, a, b]) => new Promise(done => {
  const was = fs.readFileSync(path.join(site, file), 'utf8'); if (was.split(a).length !== 2) { console.log('BAD', name, was.split(a).length - 1); return done(false); }
  const s = http.createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname.slice(1), f = path.join(site, p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); if (p === file) return r.end(was.replace(a, () => b)); fs.createReadStream(f).pipe(r); });
  s.listen(0, '127.0.0.1', () => { let out = ''; const c = spawn('node', ['tests/test_gas_page_browser.cjs'], { env: { ...process.env, SHOTS: '', ENERGY_TEST_URL: `http://127.0.0.1:${s.address().port}/` } }); c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    c.on('close', code => { s.close(); const right = (code !== 0) === (name !== 'nothing broken'); console.log(right ? 'RIGHT' : 'MISSED', '|', name, '|', (out.split('\n').find(l => /Error/.test(l)) || 'passed').slice(0, 150)); done(right); }); }); });
(async () => { const left = [...B]; let bad = 0; await Promise.all([1, 2, 3, 4].map(async () => { while (left.length) if (!await one(left.shift())) bad++; })); console.log(B.length - bad, 'of', B.length, 'as expected'); process.exit(bad ? 1 : 0); })();
