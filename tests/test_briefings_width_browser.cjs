// Past briefings on a phone: the row of days scrolls by itself however many days there are, the page does not, and the chosen day is in view.
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] }), wrong = [];
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
      // twelve days in December and twelve in November before them: the day asked for is in the middle of the row
      const days = [12, 11].flatMap(m => Array.from({ length: 12 }, (_, n) => ({ date: `2026-${m}-${25 - n}`, lead: 'A lead of the day that is long enough to take two lines in the list' })));
      await p.route('**/data/briefings/index.json*', r => r.fulfill({ json: { schemaVersion: 1, briefings: days } }));
      const look = () => p.evaluate(() => { const row = document.querySelector('#days').getBoundingClientRect(), a = document.querySelector('#days a[aria-current=true]').getBoundingClientRect();
        return { page: document.documentElement.scrollWidth, inner: innerWidth, down: scrollY, inRow: a.left >= row.left - 1 && a.right <= row.right + 1 && a.left >= 0 && a.right <= innerWidth, scrolls: document.querySelector('#days').scrollWidth > row.width + 1 }; });
      for (const day of ['2026-12-25', '2026-12-22', '2026-12-14']) {
        await p.route(`**/data/briefings/${day}.json*`, r => r.fulfill({ json: { date: day, stories: [{ topic: 'power', title: 'A story', detail: 'Its text.', source: 'Test' }] } }));
        await p.goto(base + 'briefings.html?d=' + day, { waitUntil: 'domcontentloaded' }); await p.locator('.story').first().waitFor({ timeout: 30000 });
        const s = await look(); if (s.page > s.inner) wrong.push(`${width} ${day}: the page is ${s.page - s.inner} px too wide`); if (!s.inRow) wrong.push(`${width} ${day}: the chosen day is out of view`);
        assert.equal(s.down, 0, 'the page itself does not jump'); if (width === 390 && s.page <= s.inner) assert.ok(s.scrolls, 'more days than fit');
      }
      if (shots) await p.screenshot({ path: `${shots}/days-${width}.png` }); await p.close();
    }
    assert.deepEqual(wrong, []); console.log('Past briefings: the page fits, the row of days scrolls and shows the chosen day');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
