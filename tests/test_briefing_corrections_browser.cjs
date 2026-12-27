// A briefing text that was wrong stays as it was published, and the correction stands under it: on Past briefings and on the Overview's card.
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const base = process.env.ENERGY_TEST_URL || 'http://127.0.0.1:8782/', shots = process.env.SHOTS;
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (const width of [1200, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' }), errors = []; p.on('pageerror', e => errors.push(String(e)));
      const story = title => p.locator('.story', { hasText: title });
      await p.goto(base + 'briefings.html?d=2026-12-22', { waitUntil: 'domcontentloaded' }); await p.locator('.story').first().waitFor({ timeout: 30000 });
      assert.equal(await p.locator('.fix').count(), 2, 'two corrected stories on 22 December');
      const says = await story('Brent at $83.33, 12% below its 30-day average').locator('.fix').innerText();
      for (const w of ['Corrected', '2026', 'It said: Brent at $83.33', 'Right: $83.33 was the price on 15 Dec', '$93.05 on 22 Dec']) assert.ok(says.includes(w), w + ' / ' + says);
      assert.ok((await story('59.8% full, 13.6 points below normal').locator('.fix').innerText()).includes('59.5% full'));
      assert.equal(await story('Hormuz').locator('.fix').count(), 0);
      if (shots) await p.screenshot({ path: `${shots}/fix-past-${width}.png`, fullPage: true });
      const leads = await p.locator('.days small').allTextContents();
      assert.ok(leads.length >= 4 && !leads.some(t => ['83.33', '59.8%', '58.2%', '13.8 points'].some(w => t.includes(w))), leads.join(' | '));
      // the Overview: a corrected lead story and a corrected card, also on a phone, where the other cards are only titles
      const day = await (await p.request.get(base + 'data/briefings/2026-12-24.json')).json(), of = t => day.stories.find(s => s.type === t);
      await p.route('**/data/briefings/latest.json*', r => r.fulfill({ json: { ...day, date: new Date().toISOString().slice(0, 10), stories: ['reservoirs', 'price_low', 'gas_storage', 'tomorrow'].map(of) } }));
      await p.goto(base + '?old=1', { waitUntil: 'domcontentloaded' }); await p.locator('#ov2 .ov2-brief').waitFor({ timeout: 60000 });
      assert.equal(await p.locator('.ov2-brief-fix').count(), 2);
      const lead = await p.locator('.ov2-brief-lead .ov2-brief-fix').innerText();
      for (const w of ['Corrected ', 'It said: Normal 71.7%', 'Right: NVE', '12.2 points below normal']) assert.ok(lead.includes(w), lead);
      assert.ok(await p.locator('.ov2-brief-card .ov2-brief-fix').isVisible(), 'the card says it too');
      assert.ok(await p.evaluate(() => [...document.querySelectorAll('.ov2-brief-fix')].every(e => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth)), 'inside the page');
      if (shots) await p.locator('#ov2 .ov2-brief').screenshot({ path: `${shots}/fix-overview-${width}.png` });
      assert.deepEqual(errors, []); await p.close();
    }
    console.log('Briefing corrections: the old text stays and what is right stands under it, on Past briefings and on the Overview');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
