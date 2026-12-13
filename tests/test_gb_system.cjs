// GB control-room helpers: Elexon fuel mix and NESO carbon intensity projections.
const assert=require('assert');
const V=require('../visual-terminal.js');
const fuel={schemaVersion:1,provider:'Elexon Insights (BMRS)',scope:'GB_transmission_generation_outturn_by_fuel',units:'MW',intervalMinutes:30,
 attribution:'Contains BMRS data © Elexon Limited copyright and database right',sourceUrl:'https://bmrs.elexon.co.uk/generation-by-fuel-type',latestSourceTime:'2026-12-13T18:30:00Z',
 rows:[{startUtc:'2026-12-13T18:00:00Z',settlementPeriod:37,fuels:{WIND:1}},{startUtc:'2026-12-13T18:30:00Z',settlementPeriod:38,fuels:{WIND:13000,CCGT:11000,OCGT:500,NUCLEAR:4000,INTFR:400,INTNSL:-200,PS:-100,COAL:0}}]};
const m=V.gbFuelMix(fuel);
assert.ok(m);assert.strictEqual(m.settlementPeriod,38);
const g=Object.fromEntries(m.groups.map(x=>[x.key,x]));
assert.strictEqual(g.gas.mw,11500);assert.strictEqual(g.imports.mw,400,'exports are not counted as supply');assert.strictEqual(g.storage.mw,0);assert.strictEqual(g.coal.mw,0);
assert.ok(!('oil' in g),'unreported fuel is absent, not zero');
assert.strictEqual(m.total,13000+11500+4000+400);
assert.ok(Math.abs(m.groups.reduce((a,x)=>a+x.share,0)-100)<1e-9);
for(const bad of [{...fuel,provider:'x'},{...fuel,scope:'GB_total'},{...fuel,latestSourceTime:'2026-12-13T18:00:00Z'},{...fuel,rows:[]},{...fuel,rows:[{startUtc:'2026-12-13T18:30:00Z',settlementPeriod:38,fuels:{WIND:'1'}}]},null])
 assert.strictEqual(V.gbFuelMix(bad),null);
const half=1800000,base=Date.parse('2026-12-13T19:00:00Z'),iso=t=>new Date(t).toISOString().slice(0,16)+'Z';
const rows=[];for(let i=-4;i<10;i++)rows.push({fromUtc:iso(base+i*half),toUtc:iso(base+(i+1)*half),forecast:100+i*5,actual:i<-1?95+i:null,index:i>6?'high':'moderate',status:i<0?'past':i===0?'current':'forecast'});
const carbon={schemaVersion:1,provider:'NESO Carbon Intensity API',scope:'GB_national_carbon_intensity',units:'gCO2/kWh',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',attribution:'Carbon Intensity API, National Energy System Operator (NESO), CC BY 4.0',collectedAt:'2026-12-13T19:05:00+00:00',rows};
const now=base+5*60000,c=V.gbCarbon(carbon,now);
assert.ok(c);assert.strictEqual(c.current.forecast,100);assert.strictEqual(c.current.actual,null,'missing actual stays null');
assert.strictEqual(c.ahead.length,9);assert.strictEqual(c.low.forecast,105);assert.strictEqual(c.high.forecast,145);
assert.strictEqual(c.lastActual.actual,93);
assert.strictEqual(V.gbCarbon(carbon,base+20*half),null,'no current half-hour: unavailable, not the nearest');
for(const bad of [{...carbon,licenseUrl:'x'},{...carbon,rows:[{...rows[0],index:'extreme'}]},{...carbon,rows:[{...rows[0],forecast:-1}]},{...carbon,rows:[{...rows[0],toUtc:rows[2].toUtc}]}])
 assert.strictEqual(V.gbCarbon(bad,now),null);
console.log('gb system helpers ok');
