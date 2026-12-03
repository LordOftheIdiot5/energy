const {chromium}=require("playwright");
const assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 for(const width of [1440,390])for(const theme of ["dark","light"]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  await page.addInitScript(t=>localStorage.setItem("energy-theme",t),theme);
  page.on("pageerror",e=>errors.push(String(e)));
  const base=process.env.ENERGY_TEST_URL||"http://127.0.0.1:8766/";
  await page.goto(base+"us-grid.html");
  await page.waitForFunction(()=>!document.querySelector("#authority").disabled,{timeout:20000});
  assert.match(await page.locator("#status").textContent(),/Latest complete common UTC day:/);
  assert.match(await page.locator("#status").textContent(),/Latest hour in source file:.*Retrieved.*hours ago/);
  assert.equal(await page.locator("body").getAttribute("data-theme"),theme);
  assert.equal(await page.locator("#enNav a[href=\"us-grid.html\"][aria-current=\"page\"]").count(),1);
  if(width===1440){assert(await page.locator("#enNav").isVisible());assert(await page.locator(".us-grid-page").evaluate(e=>e.getBoundingClientRect().width>1000));}else{await page.locator("#enMenu").click();await page.locator("#enNav").waitFor({state:"visible"});assert.equal(await page.locator("#enMenu").getAttribute("aria-expanded"),"true");await page.keyboard.press("Escape");assert.equal(await page.locator("#enMenu").getAttribute("aria-expanded"),"false");}
  await page.locator("#enTheme").click();assert.notEqual(await page.locator("body").getAttribute("data-theme"),theme);
  assert.ok(await page.locator("#grid-rows tr").count()>=7);
  assert.equal(await page.locator("#authority").inputValue(),"PJM");
  assert.equal(await page.locator("svg.chart").count(),2);
  await page.locator("#authority").selectOption("ERCO");
  assert.match(await page.locator("#metrics").textContent(),/Demand minus forecast/);
  await page.locator("details summary").click();
  assert.equal(await page.locator("#profile table tr").count(),25);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  assert.deepEqual(errors,[]);
  console.log("US_GRID_BROWSER "+JSON.stringify({width,authorities:await page.locator("#grid-rows tr").count(),charts:2,errors}));
  await page.screenshot({path:process.env.RUNNER_TEMP+"/n48a/us-grid-"+width+"-"+theme+".png",fullPage:true});
  const snapshot=await (await page.request.get(base+"data/us-grid-v1.json")).json();
  await page.route("**/data/us-grid-v1.json",route=>route.fulfill({json:{...snapshot,retrievedAt:new Date(Date.now()-48*3600000).toISOString()}}));
  await page.reload();await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("Collection overdue"));
  assert.equal(await page.locator("svg.chart").count(),2);
  await page.unroute("**/data/us-grid-v1.json");
  await page.route("**/data/us-grid-v1.json",route=>route.fulfill({json:{...snapshot,sourceLastHourEndingUtc:"invalid"}}));
  await page.reload();await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("No validated"));
  assert.equal(await page.locator("svg.chart").count(),0);
  await page.unroute("**/data/us-grid-v1.json");
  await page.route("**/data/us-grid-v1.json",route=>route.fulfill({status:503,body:"Unavailable"}));
  await page.reload();await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("No validated"));
  assert.equal(await page.locator("svg.chart").count(),0);
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
