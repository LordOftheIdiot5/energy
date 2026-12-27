// temporary: breaks one thing at a time in a copy of the public site and expects the browser test to notice
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), site = process.argv[2];
const B = [
  ["a file that is gone", "data-page.js", "get(", "get("],
  ["how new is said", "data-page.js", "put('da-say', esc(freshSays(F)));", "put('da-say', 'All is new.');"],
  ["large files wait", "data-page.js", "addEventListener('hashchange', unfold); top();", "fetch('data/hydapi-v1.json'); top();"],
  ["subject", "data-page.js", "find($('da-find').value, $('da-topic').value)", "find($('da-find').value, '')"],
  ["find rows", "data-page.js", "const R = match(doc.rows, $('da-word').value), h = heads(R); $('da-rows-say')", "const R = doc.rows, h = heads(R); $('da-rows-say')"],
  ["credit in the download", "data-page.js", "doc.attribution || '', doc.license || ''", "'', ''"],
  ["one area", "data-page.js", "const R = levels(d, z);", "const R = levels(d, 'all');"],
  ["lost file is said", "data-page.js", "lost.energy ? `The figures could not", "false ? `The figures could not"],
  ["lost list", "data-page.js", "lost.index ? `The list", "false ? `The list"],
  ["old address", "data.html", "id=\"sources\"", "id=\"origin\""],
  ["dead link", "guide.html", "href=\"#water\"", "href=\"#waters\""],
  ["small text", "guide.html", "<p>We use public figures", "<p style=\"font-size:12px\">We use public figures"],
  ["too wide", "data.html", "<div id=\"da-files\">", "<div style=\"width:2100px\">x</div><div id=\"da-files\">"],
  ["nothing broken", "data.html", "<main>", "<main>"]];
B.shift();
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const one = ([name, file, a, b]) => new Promise(done => {
  const was = fs.readFileSync(path.join(site, file), 'utf8'); if (was.split(a).length !== 2) { console.log('BAD', name, was.split(a).length - 1); return done(false); }
  const s = http.createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname.slice(1), f = path.join(site, p.endsWith('/') || !p ? p + 'index.html' : p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); if (p === file) return r.end(was.replace(a, () => b)); fs.createReadStream(f).pipe(r); });
  s.listen(0, '127.0.0.1', () => { let out = ''; const c = spawn('node', ['tests/test_data_page_browser.cjs'], { env: { ...process.env, SHOTS: '', ENERGY_TEST_URL: `http://127.0.0.1:${s.address().port}/` } }); c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    c.on('close', code => { s.close(); const right = (code !== 0) === (name !== 'nothing broken'); console.log(right ? 'RIGHT' : 'MISSED', '|', name, '|', (out.split('\n').find(l => /Error/.test(l)) || 'passed').slice(0, 150)); done(right); }); }); });
(async () => { const left = [...B]; let bad = 0; await Promise.all([1, 2, 3, 4].map(async () => { while (left.length) if (!await one(left.shift())) bad++; })); console.log(B.length - bad, 'of', B.length, 'as expected'); process.exit(bad ? 1 : 0); })();
