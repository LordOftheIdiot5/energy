/* V91-P0: real Chromium checks for failed, recovered and retained snapshots. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base='http://127.0.0.1:8765/';
const routePattern='**/data/energy.json?cb=*';

(async()=>{
  const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    for(const width of [1440,390]){
      const page=await browser.newPage({viewport:{width,height:900}});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      let asked=0,down=true;await page.route(routePattern,route=>{asked++;return down?route.fulfill({status:503,contentType:'text/plain',body:'Simulated snapshot outage'}):route.continue();});
      // A late script must still hear about an outage that happened before it loaded.
      await page.route('**/visual-terminal.js*',async route=>{await new Promise(r=>setTimeout(r,1500));await route.continue();});
      await page.goto(base+'?old=1',{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>document.querySelector('#staleBar')?.dataset.state==='unavailable');
      await page.waitForFunction(()=>document.querySelector('#visualPrice')?.textContent?.includes('No complete published delivery series'));
      await page.waitForFunction(()=>document.querySelector('#enKpis')?.textContent?.includes('Data unavailable'));
      assert.doesNotMatch(await page.locator('#enKpis').innerText(),/Loading published energy data/i);
      assert.equal(await page.locator('#enKpis [data-q03-retained]').count(),3);
      assert.match(await page.locator('#enKpis').innerText(),/62.78%/);
      assert.match(await page.locator('#enKpis').innerText(),/refresh unavailable/);
      assert.match(await page.locator('#staleBar').innerText(),/No current values can be verified/i);
      assert.equal(await page.locator('#staleBar button').innerText(),'Retry snapshot');
      const legacy=page.locator('#overviewLegacyResearch');assert.equal(await legacy.getAttribute('open'),null);await legacy.locator('summary').first().click();assert.ok(await page.locator('#visualStamp').isVisible());assert.match(await page.locator('#visualStamp').innerText(),/Data unavailable/i);
      assert.match(await page.locator('#monitorWindows').innerText(),/No complete source price series/i);
      assert.equal(await page.locator('#staleBar a').getAttribute('href'),'https://www.nordpoolgroup.com/');
      // The page also asks again by itself, after about 3, 10, 30 and 90 seconds. So press right after one of its own tries: the
      // next one is then at least 8 seconds away, and figures that come within 5 seconds can only come from the press.
      const seen=asked,own=Date.now()+45000;while(asked===seen&&Date.now()<own)await page.waitForTimeout(50);assert.ok(asked>seen,'the page asks again by itself');
      down=false;const before=asked;await page.waitForTimeout(1000);
      assert.equal(asked,before,'the page itself is waiting');assert.ok(await page.locator('#staleBar button').isVisible());assert.ok(await page.evaluate(()=>!DATA),'no figures before the press');
      await page.locator('#staleBar button').click({timeout:2000});
      await page.waitForFunction(()=>!!DATA?.generated,null,{timeout:4000}).catch(()=>assert.fail('the press brings the figures'));assert.equal(asked,before+1,'one press, one request');
      await page.waitForFunction(()=>typeof DATA!=='undefined'&&DATA?.generated&&document.querySelectorAll('#enKpis .en-kpi').length>=4,{timeout:30000});
      await page.waitForFunction(()=>document.querySelector('#visualStamp')?.textContent?.startsWith('Snapshot'),{timeout:30000});
      assert.doesNotMatch(await page.locator('#visualPrice').innerText(),/Awaiting published data/i);
      assert.doesNotMatch(await page.locator('#visualHydro').innerText(),/Awaiting reservoir data/i);
      assert.doesNotMatch(await page.locator('#enKpis').innerText(),/Loading published energy data/i);
      const no3=await page.evaluate(()=>DATA.zones.find(z=>z.zone==='NO3'));
      const first=await page.locator('#enKpis .en-kpi').first().innerText();
      assert.match(first,/NO3 day-ahead average/);
      if(no3?.today?.complete){
        assert.ok(first.includes(no3.today.date),'NO3 delivery date must be visible');
        assert.match(first,/EUR cents\/kWh/);
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+12),'Horizontal overflow at '+width);
      assert.deepEqual(errors,[]);
      await page.screenshot({path:'visitor-recovery-'+width+'.png'});
      if(width===1440){
        const before=await page.locator('#enKpis').innerText();
        // Leave the request pending: the page must abort it after 12 seconds.
        await page.route(routePattern,()=>{});
        await page.evaluate(()=>refreshPublished());
        await page.waitForFunction(
          ()=>document.querySelector('#staleBar')?.textContent?.includes('Refresh failed or timed out'),
          null,{timeout:20000}
        );
        assert.equal(await page.locator('#enKpis').innerText(),before,'Stalled refresh must retain validated data');
        assert.equal(await page.locator('#staleBar button').innerText(),'Retry snapshot');
        await page.unroute(routePattern);
      }
      console.log('V91-P0',width,'initial outage, retry, stalled refresh and layout passed');
      await page.close();
    }
    for(const width of [1440,390]){   // and without a press: the page recovers by itself when the outage is over
      const page=await browser.newPage({viewport:{width,height:900}});let down=true;
      await page.route(routePattern,route=>down?route.fulfill({status:503,contentType:'text/plain',body:'Simulated snapshot outage'}):route.continue());
      await page.goto(base+'?old=1',{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>document.querySelector('#staleBar')?.dataset.state==='unavailable');assert.ok(await page.locator('#staleBar button').isVisible());
      down=false;
      await page.waitForFunction(()=>!!DATA?.generated&&document.querySelector('#staleBar')?.dataset.state!=='unavailable',null,{timeout:20000}).catch(()=>assert.fail('the page recovers without a press'));
      assert.doesNotMatch(await page.locator('#stamp').innerText(),/could not load/);
      console.log('V91-P0',width,'recovery without a press passed');await page.close();
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
