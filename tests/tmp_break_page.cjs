// temporary: breaks one thing at a time in a copy of the public site and expects the browser test to notice
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process'), site = process.argv[2];
const B = [
  ['credit at the list', 'internet.js', 'coverage survey ${D.year}. ${p.county', '${p.county'],
  ['link from Norway', 'internet.js', "$('imNear').hidden = S.k !== 'NO';", ''],
  ['chosen place is shown', 'internet.js', 'const v = value(D, p, f), r = value(D, p, f,', 'const v = value(D, P[0], f), r = value(D, P[0], f,'],
  ['link keeps the place', 'internet.js', 'if (P.some(p => p.key === asked)) S.place = asked;', ''],
  ['one scale', 'internet.js', 'bars.slice(half)].map(a =>', 'N.rank(counties(D, F1).slice(half).map(c => [c.name, value(D, c, F1), ""])).match(/<li>.*?<[/]li>/g)].map(a =>'],
  ['sorting', 'internet.js', "towns(D, $('imTownSort').value,", "towns(D, 'name',"],
  ['search', 'internet.js', "$('imTownFind').value), K", "''), K"],
  ['credit in the download', 'internet.js', 'O.year, O.attribution]', "O.year, '']"],
  ['a lost file is said', 'internet.js', "S.norwayGone ? `The figures could not", "false ? `The figures could not"],
  ['list follows the button', 'internet.js', 'S.local = k; norway();', 'norway();'],
  ['nothing broken', 'internet.html', '<main>', '<main>']];
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const one = ([name, file, a, b]) => new Promise(done => {
  const was = fs.readFileSync(path.join(site, file), 'utf8'); if (was.split(a).length !== 2) { console.log('BAD', name, was.split(a).length - 1); return done(false); }
  const s = http.createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname.slice(1), f = path.join(site, p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); if (p === file) return r.end(was.replace(a, () => b)); fs.createReadStream(f).pipe(r); });
  s.listen(0, '127.0.0.1', () => { let out = ''; const c = spawn('node', ['tests/test_internet_page_browser.cjs'], { env: { ...process.env, SHOTS: '', ENERGY_TEST_URL: `http://127.0.0.1:${s.address().port}/` } }); c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    c.on('close', code => { s.close(); const right = (code !== 0) === (name !== 'nothing broken'); console.log(right ? 'RIGHT' : 'MISSED', '|', name, '|', (out.split('\n').find(l => /Error/.test(l)) || 'passed').slice(0, 150)); done(right); }); }); });
(async () => { const left = [...B]; let bad = 0; await Promise.all([1, 2, 3, 4].map(async () => { while (left.length) if (!await one(left.shift())) bad++; })); console.log(B.length - bad, 'of', B.length, 'as expected'); process.exit(bad ? 1 : 0); })();
