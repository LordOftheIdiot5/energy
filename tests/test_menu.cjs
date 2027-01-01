// The top menu: 30 entries under five headings, every one, and every older page that an entry joins, leads to a page and a place that exist, and the plain HTML in the pages is the list in energy-menu.js.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8'), { MENU, html } = require('../energy-menu.js');
assert.deepEqual(MENU.map(m => m[0]), ['Maps', 'Power', 'Fuels', 'What’s being built', 'Companies and tools']);
const shown = MENU.flatMap(m => m[1]), joined = shown.flatMap(x => x[3] || []), all = [...shown, ...joined]; assert.equal(shown.length, 30); assert.equal(new Set(shown.map(x => x[2])).size, 30, 'no address twice');
assert.equal(joined.length, 14); assert.equal(new Set(all.map(x => x[2])).size, 42, 'none of the 37 places from before is lost; Internet and mobile, the Simulated map, Attacks and security and the whole pages of fuel prices and of data are new');
for (const x of shown) if (x[3] && x[2] !== 'map.html') assert.ok(x[3].some(j => j[2] === x[2] || j[2].startsWith(x[2] + '#')), x[0] + ' leads to one of the pages it joins, or to a page of its own that holds them');
const site = [...read('scripts/build_public_site.py').matchAll(/^SITE.?=[^"]*"([^"]*)"/gm)].flatMap(m => m[1].split(' '));
for (const f of ['energy-look.css', 'energy-menu.js']) assert.ok(site.includes(f), f + ' is on the public site');
// the fonts come from our own site, with their licences beside them
const faces = [...read('energy-look.css').matchAll(/url[(]([^)]+)[)]/g)].map(m => m[1]); assert.equal(faces.length, 4);
for (const f of [...faces, 'fonts/SORA-LICENSE.txt', 'fonts/INTER-LICENSE.txt']) { assert.match(f, /^fonts[/]/); assert.ok(site.includes(f), f + ' is on the public site'); assert.ok(fs.existsSync(path.join(root, f)), f); if (f.endsWith('woff2')) assert.equal(fs.readFileSync(path.join(root, f)).toString('latin1', 0, 4), 'wOF2'); }
const regions = read('map-frame.js'), front = read('index.html'), groups = front.slice(front.indexOf('const groups={'), front.indexOf('function key()'));      // the front page's own addresses
for (const [title, says, to] of all) {
  const [address, hash] = to.split('#'), [file, query] = address.split('?'), page = file || 'index.html'; assert.ok(title && says, to); assert.ok(site.includes(page), `${title}: ${page} is on the public site`);
  if (hash) assert.ok(read(page).includes(`id="${hash}"`) || (page === 'index.html' && groups.includes(`${hash}:[`)), `${title}: ${page} has #${hash}`);
  if (query === 'map=simulated') assert.match(read('world-map-sim.js'), /get[(]'map'[)] === 'simulated'/); else if (query === 'old=1') assert.match(read('index.html'), /old=1/); else if (query) { const r = query.replace('region=', ''); assert.ok(regions.includes(`${r}: {`) || regions.includes(`'${r}': {`), `${title}: the map knows ${r}`); }
}
for (const p of ['map.html', 'index.html']) assert.ok(!html(p).includes('index.html#'), 'no part of the old front page in the menu of ' + p); assert.ok(html('map.html').includes('href="planned-projects.html"'));
// every entry has a page of its own; only the classic atlas, which Map joins, is still a part of the old front page
assert.deepEqual([...new Set(all.map(e => e[2]))].filter(to => to[0] === '#' || to.includes('old=1') || /^(grid-supply|solar-wind|power-map)[.]html/.test(to)), ['index.html?old=1#energyMap']); assert.ok(html('map.html').includes('href="hydro.html"'));
console.log(execFileSync(process.execPath, [path.join(root, 'scripts/energy_menu_html.cjs'), '--check'], { encoding: 'utf8' }).trim());
for (const page of fs.readdirSync(root).filter(f => f.endsWith('.html') && read(f).includes('<!-- energy-menu -->'))) for (const f of ['energy-look.css?v=', 'energy-menu.js?v=']) assert.ok(read(page).includes(f), `${page} loads ${f}`);
console.log('PASS the menu: 30 entries and the 14 pages they join, all lead somewhere');
