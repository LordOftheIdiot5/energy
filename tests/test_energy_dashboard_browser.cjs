// Run against the allowlisted site with ENERGY_TEST_URL. Use current source data.
// Tests the fallback overview (Norway control room); the live overview is covered by test_overview_v2_browser.cjs.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base=process.env.ENERGY_TEST_URL||'http://127.0.0.1:8782/';
(async()=>{
 const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
 try{
  for(const width of [390,768,1440]){
   const p=await browser.newPage({viewport:{width,height:900},timezoneId:'Europe/Oslo',reducedMotion:'reduce',hasTouch:width<900});
   const errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   // The Norway control-room panel is the fallback page now (shown when overview-v2.js cannot load); block it to test that page.
   await p.route('**/overview-v2.js*',r=>r.abort());
   await p.goto(base+'?old=1&scope=country%3ANOR#overview',{waitUntil:'domcontentloaded'});
   const cards=p.locator('#roomHeadlineCards');
   await cards.locator('[data-count]').waitFor();
   assert.match(await cards.innerText(),/Production subtotal/i);
   assert.match(await cards.innerText(),/Reservoir fill/i);
   assert.match(await cards.innerText(),/WRI 2021/);
   const prices=p.locator('#roomPriceNow');
   await p.waitForFunction(()=>document.querySelector('#enTape').textContent.includes('snapshot'));
   await prices.waitFor();
   if(await prices.locator('li').count()){
    assert.match(await prices.innerText(),/NOK\/kWh/);
    assert.match(await prices.innerText(),/Oslo|Bergen|Trondheim|Tromsø|Kristiansand/);
    const next=prices.getByRole('button',{name:'Next interval'});
    if(await next.count()){
     const interval=prices.locator('.price-delivery'),now=await interval.innerText();
     await next.click();
     assert.notEqual(await interval.innerText(),now);
     assert.equal(await next.getAttribute('aria-pressed'),'true');
     await prices.getByRole('button',{name:'Now'}).click();
     assert.equal(await interval.innerText(),now);
    }
   }else assert.match(await prices.innerText(),/No comparable prices/);
   const fits=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
    [...document.querySelectorAll('#roomHeadlineCards > *,#roomPriceNow li,#roomGuide a')].every(e=>e.scrollWidth<=e.clientWidth+1));
   assert.ok(await fits(),'Norway '+width);
   await p.locator('#enTheme').click();
   await cards.getByRole('link',{name:/Infrastructure/i}).click();
   await p.waitForURL('**#energyMap');
   await p.locator('#energyMap').waitFor();
   await p.goBack();
   await cards.locator('[data-count]').waitFor();
   await p.locator('#overviewScope').selectOption('region:World');
   await p.locator('#roomGuide [data-count]').waitFor();
   assert.equal(await cards.isVisible(),false);
   assert.equal(await prices.isVisible(),false);
   assert.ok(await fits(),'World '+width);
   await p.locator('#overviewScope').selectOption('country:CHN');
   assert.doesNotMatch(await p.locator('#roomGuide').innerText(),/Statnett|NOK\/kWh|NO[1-5]/);
   await p.locator('.room-norway').click();
   await cards.getByRole('link',{name:/Reservoir fill/i}).click();
   await p.waitForURL('**#hydro');
   assert.ok(await p.locator('#hydro').isVisible());
   assert.deepEqual(errors,[]);
   console.log('PASS Energy overview, scope, links and layout',width);
   await p.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
