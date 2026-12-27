// Outlook (outlook.html): every figure has its words, and the shares are right. Run: node tests/test_outlook_page.cjs; with ENERGY_TEST_URL also in a browser.
const assert = require('assert'), fs = require('fs'), path = require('path'), T = require('../outlook.js'), { run, base } = require('./page_look.cjs');
const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'grid-supply-v1.json'), 'utf8')), row = Object.fromEntries(d.indicators.map(r => [r.id, r]));
for (const r of d.indicators) { const w = T.words(r); assert.ok(w, r.id + ' has words'); assert.doesNotMatch(Object.values(w).join(' '), /[{}]|undefined|NaN/, r.id); assert.ok(/^https:/.test(d.sources[r.source])); }
// what is added for each 100 today, by hand: 2,820 of 5,649; 119 of 38; 139,000 of 509,000; 867 of 1,478; 6,000 of 44,000
assert.deepEqual(['eu-transformers', 'eu-hvdc', 'india-grid-length', 'india-transform-capacity', 'au-lines'].map(k => T.share(row[k])), [50, 313, 27, 59, 14]); assert.equal(T.share(row['eu-cables']), null, 'nothing to compare with: no share');
assert.match(T.words(row['us-lead']).more, /not today/); assert.match(T.words(row['no-investment']).kind, /Older/); console.log('PASS words and shares');

if (base) run('outlook.html', {}, async (p, { width, tag, open }) => {
  const t = await p.locator('main').innerText(); assert.equal(await p.locator('#ouYears dt').count(), 6); assert.equal(await p.locator('#ouShare li').count(), 5); assert.match(t, /no forecast of our own/); assert.match(t, /20–30 billion kroner/); assert.doesNotMatch(t, /invest in|should buy|opportunit/i, tag);
  await open('#global-requirements'); await p.locator('.nl-card select, select').first().selectOption('NO'); await p.waitForFunction(() => /300 km/.test(document.querySelector('#overview').innerText)); await open('#demand'); assert.equal(await p.locator('#ouAll tbody tr').count(), d.indicators.length + 1);
  if (width === 1440) { const [f] = await Promise.all([p.waitForEvent('download'), p.locator('#ouSave').click()]); assert.equal(fs.readFileSync(await f.path(), 'utf8').trim().split('\r\n').length, d.indicators.length + 2); }
}).catch(e => { console.error(e); process.exit(1); });
