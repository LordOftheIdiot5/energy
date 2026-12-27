// Browser check: UK room shows Elexon fuel mix + NESO carbon intensity with labelled forecast/actual;
// Sweden keeps its price-now strip and never shows the GB panel. Serve the allowlisted build at ENERGY_TEST_URL.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.ENERGY_TEST_URL||'http://127.0.0.1:8783/',out=process.env.ENERGY_SHOT_DIR||'visual-audit/g07';
(async()=>{const b=await chromium.launch();try{fs.mkdirSync(out,{recursive:true});
 for(const width of [1440,390]){
  const p=await b.newPage({viewport:{width,height:900}}),errors=[];p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(base+'?old=1&scope=country:GBR#overview');
  const gb=p.locator('#roomGbSystem');await gb.locator('.gb-mix-bar').waitFor({timeout:30000});
  assert.ok(await gb.isVisible());
  const text=await gb.innerText();
  for(const s of ['generation by fuel','settlement period','Excludes embedded solar','Elexon Limited copyright and database right','Now · forecast','Now · actual','NESO','CC BY 4.0','forecast'])assert.ok(text.includes(s),s);
  assert.ok(/Not yet published|gCO2\/kWh/.test(text));
  assert.ok(await gb.locator('.gb-mix-bar i').count()>=3);
  const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);assert.ok(overflow<=1,'horizontal overflow '+overflow);
  await gb.scrollIntoViewIfNeeded();await p.screenshot({path:`${out}/uk-${width}.png`});
  await p.goto(base+'?old=1&scope=country:SWE#overview');await p.waitForTimeout(2500);
  assert.equal(await p.locator('#roomGbSystem').isVisible(),false,'GB panel hidden outside the UK');
  const price=p.locator('#roomPriceNow');if(await price.isVisible()){const t=await price.innerText();assert.ok(t.includes('SE3'),'SE3 in Sweden price strip');}
  await p.screenshot({path:`${out}/sweden-${width}.png`});
  assert.deepEqual(errors,[]);await p.close();
 }
 console.log('gb system browser ok');
}finally{await b.close();}})().catch(e=>{console.error(e);process.exit(1);});
