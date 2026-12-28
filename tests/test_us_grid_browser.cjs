// US grid (us-grid.html): only approved figures are shown, and the page itself. Run: node tests/test_us_grid_browser.cjs; with ENERGY_TEST_URL also in a browser.
const assert = require('assert'), fs = require('fs'), path = require('path'), T = require('../us-grid.js'), { run, base } = require('./page_look.cjs');
const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'us-grid-v1.json'), 'utf8')), copy = () => JSON.parse(JSON.stringify(d));
assert.equal(T.validate(d), d); for (const spoil of [x => { x.sourceLastHourEndingUtc = 'invalid'; }, x => { x.authorities[0].hourly.pop(); }, x => { x.authorities[0].hourly[3].demandMW = 0; }, x => { x.authorities = x.authorities.filter(r => r.code !== 'PJM'); x.authorityCount--; }, x => { x.source = 'Other'; }]) { const x = copy(); spoil(x); assert.throws(() => T.validate(x)); }
assert.deepEqual([T.gw(101030), T.gw(870), T.gwh(2235702), T.gwh(1851)], ['101 GW', '0.9 GW', '2,236 GWh', '1.9 GWh']);
assert.equal(T.miss({ demandMWh: 98000, forecastMWh: 100000, forecastErrorMWh: -2000 }).text, '2.0 % less than'); assert.equal(T.miss({ demandMWh: 1, forecastMWh: null, forecastErrorMWh: null }), null);
assert.ok(d.authorities.every(r => T.REGION[r.region]), 'every region has a name'); console.log('PASS checks and words');

if (base) run('us-grid.html', { back: async (p, tag) => { assert.match(await p.locator('#authority').inputValue(), /ERCO|PJM/, tag); assert.equal(await p.locator('#authority option').count(), d.authorities.length, tag); } }, async (p, { width, tag }) => {
  // the file on the server can be newer than the one beside this test, so the counts come from it
  const L = await (await fetch(base + 'data/us-grid-v1.json')).json(), n = L.authorities.length;
  assert.equal(await p.locator('#authority').inputValue(), 'PJM'); assert.match(await p.locator('#status').innerText(), /The newest day with all 24 hours is/); const t = await p.locator('main').innerText(); assert.match(t, /no total for the country/); assert.equal(await p.locator('#usHours svg').count(), 1); assert.equal(await p.locator('#usDays svg').count(), 1); assert.equal(await p.locator('#usTop li').count(), 10);
  await p.waitForFunction(() => /being built/.test(document.querySelector('#usNew').innerText)); await p.locator('#authority').selectOption('ERCO'); assert.match(await p.locator('#usAnswer').innerText(), /Texas/); assert.match(p.url(), /operator=ERCO/); assert.match(await p.locator('.nl-m-lead').innerText(), /Texas/);
  await p.locator('#usHoursFold > summary').click(); assert.equal(await p.locator('#usTable tbody tr').count(), 24); await p.locator('#usAllFold > summary').click(); assert.equal(await p.locator('#usAll tbody tr').count(), n);
  if (width !== 1440) return;
  const [f] = await Promise.all([p.waitForEvent('download'), p.locator('#usSave').click()]); assert.equal(fs.readFileSync(await f.path(), 'utf8').trim().split('\r\n').length, 25);
  const wait = re => p.waitForFunction(s => new RegExp(s).test(document.querySelector('#status').textContent), re.source, { timeout: 45000 }), file = '**/data/us-grid-v1.json', url = p.url();
  await p.route(file, r => r.fulfill({ json: { ...copy(), retrievedAt: new Date(Date.now() - 48 * 36e5).toISOString() } })); await p.goto(url); await wait(/new fetch is overdue/); assert.equal(await p.locator('#usHours svg').count(), 1); await p.unroute(file);
  for (const how of [r => r.fulfill({ json: { ...copy(), sourceLastHourEndingUtc: 'invalid' } }), r => r.fulfill({ status: 404, body: '' })]) { await p.route(file, how); await p.goto(url); await wait(/No approved figures/); assert.equal(await p.locator('main svg').count(), 0, tag); await p.unroute(file); }
  await p.goto(url); await wait(/newest day/);
}).catch(e => { console.error(e); process.exit(1); });
