const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox']}),base=process.env.ENERGY_TEST_URL||'http://127.0.0.1:8779/';
fs.mkdirSync('visual-audit/n58',{recursive:true});
try{for(const width of [1920,1440,390]){
 const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base,{waitUntil:'domcontentloaded'});
 for(const id of ['grid','fuels']){
  const p=page.locator('#preview-'+id);
  await page.waitForFunction(id=>['available','degraded'].includes(document.getElementById('preview-'+id)?.dataset.previewStatus),id,{timeout:30000});
  assert.ok(await p.isVisible(),id+' homepage preview must remain directly visible');assert.ok(await p.locator('.en-preview-row').count()>0,id+' blank despite published approved source');
  assert.match(await p.innerText(),/EIA/);
 }
 assert.match(await page.locator('#preview-grid').innerText(),/peak demand.*GW/i);
 assert.match(await page.locator('#preview-fuels').innerText(),/USD\/barrel/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3));assert.deepEqual(errors,[]);
 await page.locator('#preview-grid').scrollIntoViewIfNeeded();
 await page.screenshot({path:'visual-audit/n58/energy-'+width+'.png'});
 await page.route('**/data/us-grid-v1.json',r=>r.fulfill({status:503,body:'Unavailable'}));
 await page.route('**/data/economic-reference-v1.json',r=>r.fulfill({status:503,body:'Unavailable'}));
 // Hold the Norwegian zones until the warnings show: they redraw the homepage maps and must not wipe the warnings.
 let release;const held=new Promise(r=>{release=r;});
 await page.route('**/data/norway-zones-v1.json',async r=>{await held;await r.continue();});
 await page.reload({waitUntil:'domcontentloaded'});
 for(const id of ['grid','fuels']){
  await page.waitForFunction(id=>document.getElementById('preview-'+id)?.textContent.includes('Warning:')&&document.getElementById('preview-'+id)?.dataset.previewStatus==='degraded',id,{timeout:30000});
  assert.equal(await page.locator('#preview-'+id+' .en-preview-row').count(),0);
 }
 const zones=page.waitForResponse('**/data/norway-zones-v1.json');release();await (await zones).finished();await page.waitForTimeout(500);
 for(const id of ['grid','fuels'])assert.match(await page.locator('#preview-'+id).innerText(),/Warning:/,id+' warning must survive the late map redraw');
 console.log('PASS N58 energy populated previews and failed-source warnings '+width);await page.close();
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
