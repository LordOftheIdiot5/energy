// temporary: breaks one thing at a time in a copy of the public site and expects the browser test to notice
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), site = process.argv[2];
const B = [
  ["note on Hormuz", "oil.js", "$('pw-note').hidden = !note;", "$('pw-note').hidden = true;"],
  ["note in the headline", "oil.js", "note ? ' Few are counted in Hormuz", "false ? ' Few are counted in Hormuz"],
  ["page follows the map", "oil.js", "if (k) choose(k, true);", ""],
  ["map follows the page", "oil.js", "if (!fromMap) frame.country(k);", ""],
  ["link keeps the map", "oil.js", "u.searchParams.set('map', v)", "u.searchParams.delete('map')"],
  ["driver choice", "oil.js", "o = two.find(d => d.key === S.drv);", "o = two[0];"],
  ["large numbers", "oil.js", "most < 5e3 ?", "true ?"],
  ["refineries at once", "oil.js", "all(); let seen = false;", "all(); NordlData.load(PLANTS); let seen = false;"],
  ["credit in the download", "oil.js", "quality(p[2]), J.attribution]", "quality(p[2]), '']"],
  ["lost file", "oil.js", "gone ? `The figures could not", "false ? `The figures could not"],
  ["old link", "oil.html", "id=\"ranking\"", "id=\"ranking2\""],
  ["whole list", "oil.js", "rows.map((r, i) => [esc(", "rows.slice(0, 20).map((r, i) => [esc("],
  ["small text", "oil.html", "<p class=\"np-guess\">The price", "<p class=\"np-guess\" style=\"font-size:12px\">The price"],
  ["nothing broken", "oil.html", "<main>", "<main>"]];
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const one = ([name, file, a, b]) => new Promise(done => {
  const was = fs.readFileSync(path.join(site, file), 'utf8'); if (was.split(a).length !== 2) { console.log('BAD', name, was.split(a).length - 1); return done(false); }
  const s = http.createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname.slice(1), f = path.join(site, p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); if (p === file) return r.end(was.replace(a, () => b)); fs.createReadStream(f).pipe(r); });
  s.listen(0, '127.0.0.1', () => { let out = ''; const c = spawn('node', ['tests/test_oil_page_browser.cjs'], { env: { ...process.env, SHOTS: '', ENERGY_TEST_URL: `http://127.0.0.1:${s.address().port}/` } }); c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    c.on('close', code => { s.close(); const right = (code !== 0) === (name !== 'nothing broken'); console.log(right ? 'RIGHT' : 'MISSED', '|', name, '|', (out.split('\n').find(l => /Error/.test(l)) || 'passed').slice(0, 150)); done(right); }); }); });
(async () => { const left = [...B]; let bad = 0; await Promise.all([1, 2, 3, 4].map(async () => { while (left.length) if (!await one(left.shift())) bad++; })); console.log(B.length - bad, 'of', B.length, 'as expected'); process.exit(bad ? 1 : 0); })();
