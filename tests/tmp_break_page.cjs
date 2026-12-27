// temporary: breaks one thing at a time in a copy of the public site and expects the browser test to notice
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), site = process.argv[2];
const B = [
  ["figure on the map", "fuel-prices.js", "m: 'What a litre costs at the pump, with tax, as an average for the country.' }, value: k => { const r = P.rows.find(x => x.k === k); return r ? r.pay : null; }", "m: 'What a litre costs at the pump, with tax, as an average for the country.' }, value: k => { const r = P.rows.find(x => x.k === k); return r ? r.pay * 1.3 : null; }"],
  ["page follows the map", "fuel-prices.js", "if (k) choose(k, true);", ""],
  ["map follows the page", "fuel-prices.js", "if (!fromMap) frame.country(k === EU ? '' : k);", ""],
  ["link keeps the map", "fuel-prices.js", "u.searchParams.set('map', v)", "u.searchParams.delete('map')"],
  ["fuel in the link", "fuel-prices.js", "u.searchParams.set('fuel', f)", "u.searchParams.delete('fuel')"],
  ["own figures for each fuel", "fuel-prices.js", "e.value = (inputs[key] || [])[i] || '';", ""],
  ["calculated is said", "fuel-prices.js", "'Calculated for that month'", "'Price for that month'"],
  ["how far back", "fuel-prices.js", "S.days = +k; world();", "world();"],
  ["ranges for monthly prices", "fuel-prices.js", "$('fp-range').hidden = !s.daily;", ""],
  ["credit in the download", "fuel-prices.js", "i.month, 'Statistics Norway, table 09654'", "i.month, ''"],
  ["lost file is said", "fuel-prices.js", "gone[q] ? `The figures could not", "false ? `The figures could not"],
  ["lost monthly prices", "fuel-prices.js", "gone.eco ? `European gas", "false ? `European gas"],
  ["old address", "fuel-prices.html", "id=\"fuels\"", "id=\"fuel-market\""],
  ["small text", "fuel-prices.html", "<p id=\"fp-no-move\">", "<p id=\"fp-no-move\" style=\"font-size:12px\">"],
  ["too wide", "fuel-prices.html", "<div class=\"np-figs\" id=\"fp-figs\">", "<div style=\"width:2100px\">x</div><div class=\"np-figs\" id=\"fp-figs\">"],
  ["nothing broken", "fuel-prices.html", "<main>", "<main>"]];
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const one = ([name, file, a, b]) => new Promise(done => {
  const was = fs.readFileSync(path.join(site, file), 'utf8'); if (was.split(a).length !== 2) { console.log('BAD', name, was.split(a).length - 1); return done(false); }
  const s = http.createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname.slice(1), f = path.join(site, p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); if (p === file) return r.end(was.replace(a, () => b)); fs.createReadStream(f).pipe(r); });
  s.listen(0, '127.0.0.1', () => { let out = ''; const c = spawn('node', ['tests/test_fuel_page_browser.cjs'], { env: { ...process.env, SHOTS: '', ENERGY_TEST_URL: `http://127.0.0.1:${s.address().port}/` } }); c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    c.on('close', code => { s.close(); const right = (code !== 0) === (name !== 'nothing broken'); console.log(right ? 'RIGHT' : 'MISSED', '|', name, '|', (out.split('\n').find(l => /Error/.test(l)) || 'passed').slice(0, 150)); done(right); }); }); });
(async () => { const left = [...B]; let bad = 0; await Promise.all([1, 2, 3, 4].map(async () => { while (left.length) if (!await one(left.shift())) bad++; })); console.log(B.length - bad, 'of', B.length, 'as expected'); process.exit(bad ? 1 : 0); })();
