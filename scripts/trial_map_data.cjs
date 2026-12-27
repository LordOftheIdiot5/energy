// Data for the trial page trial-map/ (not on the public site): node scripts/trial_map_data.cjs OUTLINES.js
// plants.json: the 10,000 largest plants of the WRI list (2021, CC BY 4.0) as [lon, lat, MW, fuel, name]
// flows.json: today's flows between countries from data/europe-grid-v1.json, read the way the power map reads them, with a point for each country.
// OUTLINES.js: the preview's globe.js (Natural Earth outlines by country code); it is only read to find the middle of each country.
const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..'), out = path.join(root, 'trial-map');
const read = f => JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
const FUELS = ['Wind', 'Solar', 'Hydro', 'Nuclear', 'Gas', 'Coal', 'Oil', 'Biomass', 'Other'];
const kind = f => { const i = FUELS.indexOf(f); return i < 0 ? 8 : i; }, round = v => Math.round(v * 1e4) / 1e4;
const rows = read('global-plants-wri-v130.json').rows.filter(r => r.capacity_mw > 0 && r.geometry).sort((a, b) => b.capacity_mw - a.capacity_mw).slice(0, 10000)
  .map(r => [round(r.geometry[0]), round(r.geometry[1]), Math.round(r.capacity_mw), kind(r.fuel), r.name]);
fs.writeFileSync(path.join(out, 'plants.json'), JSON.stringify({ fuels: FUELS, rows }));

const w = {}; new Function('window', fs.readFileSync(process.argv[2], 'utf8'))(w); const land = w.GW.K, at = {};
const area = r => { let s = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j] * r[i + 1] - r[i] * r[j + 1]; return s / 2; };
for (const [code, [, rings]] of Object.entries(land)) { const r = rings.slice().sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0]; let x = 0, y = 0; const s = area(r) * 6;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const k = r[j] * r[i + 1] - r[i] * r[j + 1]; x += (r[j] + r[i]) * k; y += (r[j + 1] + r[i + 1]) * k; } at[code] = [round(x / s), round(y / s)]; }
const mod = require('../generation-now.js'), G = (mod && mod.links && mod) || globalThis.NordlGeneration, grid = read('europe-grid-v1.json'), lost = new Set();
const links = Object.values(G.links(grid)).filter(f => f.mw > 0 && (at[f.from] || !lost.add(f.from)) && (at[f.to] || !lost.add(f.to)));
const codes = [...new Set(links.flatMap(f => [f.from, f.to]))];
fs.writeFileSync(path.join(out, 'flows.json'), JSON.stringify({ from: links.map(f => f.at).sort()[0], to: links.map(f => f.at).sort().pop(), at: Object.fromEntries(codes.map(c => [c, at[c]])), names: Object.fromEntries(codes.map(c => [c, land[c][0]])), links: links.map(f => [f.from, f.to, Math.round(f.mw)]) }));
console.log(rows.length + ' plants, smallest ' + rows[rows.length - 1][2] + ' MW; ' + links.length + ' flows; no place for: ' + ([...lost].join(', ') || 'none'));
