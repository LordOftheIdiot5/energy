// Shows the trial page to phones on the home network: node scripts/trial_map_serve.cjs ADDRESS PORT [MINUTES]
// Serves only the files named below, only on the address given, only to that address' own network (the first three numbers), and stops by itself.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const [, , address, port = '8950', minutes = '120'] = process.argv, dir = path.join(__dirname, '..', 'trial-map');
if (!/^192[.]168[.][0-9]+[.][0-9]+$/.test(address || '')) { console.error('Give this PC’s address on the home network, like 192.168.1.10'); process.exit(1); }
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/trial.js': ['trial.js', 'text/javascript; charset=utf-8'], '/plants.json': ['plants.json', 'application/json'],
  '/flows.json': ['flows.json', 'application/json'], '/still-wide.webp': ['still-wide.webp', 'image/webp'], '/still-tall.webp': ['still-tall.webp', 'image/webp'] };
const near = address.split('.').slice(0, 3).join('.') + '.';
const server = http.createServer((q, r) => {
  const who = String(q.socket.remoteAddress).replace('::ffff:', ''), file = FILES[q.url.split('?')[0]];
  if (!who.startsWith(near) || q.method !== 'GET' || !file || !fs.existsSync(path.join(dir, file[0]))) { r.writeHead(who.startsWith(near) ? 404 : 403); r.end(); return; }
  const raw = fs.readFileSync(path.join(dir, file[0])), zip = !file[1].startsWith('image') && /gzip/.test(q.headers['accept-encoding'] || ''), body = zip ? zlib.gzipSync(raw) : raw;
  r.writeHead(200, { 'Content-Type': file[1], 'Content-Length': body.length, 'Cache-Control': 'no-store', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) }); r.end(body);
  if (file[0] === 'index.html') console.log(new Date().toISOString().slice(11, 19) + ' opened from ' + (who === address ? 'this PC' : 'another device'));
});
server.on('error', e => { console.error(String(e.message)); process.exit(1); });
server.listen(+port, address, () => console.log(`http://${address}:${port}/ for ${minutes} minutes`));
setTimeout(() => { console.log('time is up, stopped'); process.exit(0); }, +minutes * 60000);
