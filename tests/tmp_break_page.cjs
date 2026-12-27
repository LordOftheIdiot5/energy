// temporary: breaks one thing at a time in a copy of the public site and expects the browser test to notice
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), site = process.argv[2];
const B = [
  ["price on the map", "company-page.js", "return w ? w.eur : null; }, means", "return w ? w.eur + 7 : null; }, means"],
  ["companies on the map", "company-page.js", "c.country === k).length) || null", "c.country !== k).length) || null"],
  ["link keeps the map", "company-page.js", "u.searchParams.set('map', v)", "u.searchParams.delete('map')"],
  ["company in the link", "company-page.js", "p[0] === 'c' ? 'company' : 'industry'", "'x'"],
  ["old link", "company-page.js", "|| q0.get('economics_company')", ""],
  ["unknown company", "company-page.js", "missed = linked ?", "missed = false ?"],
  ["power table", "company-page.js", "now: ok(eur) ? eur * a.value : null", "now: ok(eur) ? eur : null"],
  ["repaired file", "company-page.js", "else d = N.repair(d);", ""],
  ["own figure is said", "company-page.js", "e.target.nextElementSibling.textContent = 'your own figure';", ""],
  ["start again", "company-page.js", "tool(true); });", "tool(); });"],
  ["earlier day", "company-page.js", "e.value = +f[e.dataset.own].toFixed(4);", ""],
  ["not advice", "company-page.js", "not a forecast, and not advice to buy or sell.'", "not a forecast.'"],
  ["credit in the download", "company-page.js", "'Assumed by Nordl, typical plant'", "''"],
  ["lost file is said", "company-page.js", "gone[q] ? `The figures could not", "false ? `The figures could not"],
  ["small text", "company-economics.html", "<p>It starts with the newest", "<p style=\"font-size:12px\">It starts with the newest"],
  ["too wide", "company-economics.html", "<div id=\"cp-chart\">", "<div style=\"width:2100px\">x</div><div id=\"cp-chart\">"],
  ["nothing broken", "company-economics.html", "<main>", "<main>"]];
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const one = ([name, file, a, b]) => new Promise(done => {
  const was = fs.readFileSync(path.join(site, file), 'utf8'); if (was.split(a).length !== 2) { console.log('BAD', name, was.split(a).length - 1); return done(false); }
  const s = http.createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname.slice(1), f = path.join(site, p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); if (p === file) return r.end(was.replace(a, () => b)); fs.createReadStream(f).pipe(r); });
  s.listen(0, '127.0.0.1', () => { let out = ''; const c = spawn('node', ['tests/test_company_page_browser.cjs'], { env: { ...process.env, SHOTS: '', ENERGY_TEST_URL: `http://127.0.0.1:${s.address().port}/` } }); c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    c.on('close', code => { s.close(); const right = (code !== 0) === (name !== 'nothing broken'); console.log(right ? 'RIGHT' : 'MISSED', '|', name, '|', (out.split('\n').find(l => /Error/.test(l)) || 'passed').slice(0, 150)); done(right); }); }); });
(async () => { const left = [...B]; let bad = 0; await Promise.all([1, 2, 3, 4].map(async () => { while (left.length) if (!await one(left.shift())) bad++; })); console.log(B.length - bad, 'of', B.length, 'as expected'); process.exit(bad ? 1 : 0); })();
