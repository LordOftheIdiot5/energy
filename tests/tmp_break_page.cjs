// temporary: breaks one thing at a time in a copy of the public site and expects the browser test to notice
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), site = process.argv[2];
const B = [
  ['files wait until asked for', 'internet.js', "need('doc'); all();", "need('doc'); need('masts'); all();"],
  ['country kept', 'internet.js', "if (v === 'cover' && S.k !== EU) frame.country(S.k);", ''],
  ['one scale', 'internet.js', '${list(bars.slice(8))}', '${N.rank(low.map(item))}'],
  ['cables drawn', 'living-map.js', 'b.lineWidth = w * Math.max(.7, size()); b.stroke(p);', ''],
  ['squares drawn', 'living-map.js', 'b.fillStyle = c; b.fill(p);', ''],
  ['pointing at a cable', 'living-map.js', 'd = e; best = o.html; } } }', 'd = e; } } }'],
  ['pointing at a square', 'living-map.js', 'if (inside) return o.html;', ''],
  ['outages in words', 'internet.html', 'We have no source for internet outages that we may use.', '0 outages now.'],
  ['no sideways scroll', 'internet.html', '<main>', '<main style="min-width:1460px">'],
  ['missing is not zero', 'internet.js', "v == null ? '–' : pct(v)}</b>", 'pct(v || 0)}</b>'],
  ['try again', 'internet.js', "class=\"np-btn\" data-load-again>", "class=\"np-btn\">"],
  ['links to a part', 'internet.js', 'e.open = true; requestAnimationFrame', 'requestAnimationFrame'],
  ['small text', 'internet.html', '<h2 id="imGapTitle">', '<h2 id="imGapTitle" style="font-size:12px">'],
  ['nothing broken', 'internet.html', '<main>', '<main>']];
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const one = ([name, file, a, b]) => new Promise(done => {
  const was = fs.readFileSync(path.join(site, file), 'utf8'); if (was.split(a).length !== 2) { console.log('BAD', name, was.split(a).length - 1); return done(false); }
  const s = http.createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname.slice(1), f = path.join(site, p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); if (p === file) return r.end(was.replace(a, () => b)); fs.createReadStream(f).pipe(r); });
  s.listen(0, '127.0.0.1', () => { let out = ''; const c = spawn('node', ['tests/test_internet_page_browser.cjs'], { env: { ...process.env, SHOTS: '', ENERGY_TEST_URL: `http://127.0.0.1:${s.address().port}/` } }); c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    c.on('close', code => { s.close(); const right = (code !== 0) === (name !== 'nothing broken'); console.log(right ? 'RIGHT' : 'MISSED', '|', name, '|', out.split('\n').filter(l => !/^ok - (1440|768|390|360)/.test(l)).slice(0, 24).join(' / ').slice(0, 900)); done(right); }); }); });
(async () => { B.splice(0, B.length, ...B.filter(b => ['pointing at a square', 'outages in words', 'missing is not zero', 'try again'].includes(b[0]))); const left = [...B]; let bad = 0; await Promise.all([1].map(async () => { while (left.length) if (!await one(left.shift())) bad++; })); console.log(B.length - bad, 'of', B.length, 'as expected'); process.exit(bad ? 1 : 0); })();
