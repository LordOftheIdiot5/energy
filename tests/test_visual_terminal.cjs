const assert=require('node:assert/strict');const {priceSeries,reservoirRows}=require('../visual-terminal.js');const z={currency:'NOK',today:{date:'2026-11-16',local:Array(24).fill(-.2),hours:Array.from({length:24},(_,i)=>i)}};assert.equal(priceSeries(z).values[0],-.2);assert.equal(priceSeries({...z,today:{...z.today,local:[1]}}),null);assert.equal(priceSeries({...z,today:{...z.today,hours:Array(24).fill(1)}}),null);assert.deepEqual(reservoirRows({reservoirs:{zones:{NO3:{fill:.5,normal:.6},NO4:{fill:null},NO5:{fill:1.1}}}}),[{zone:'NO3',fill:50,normal:60}]);console.log('Visual chart data validation passed');
const {europeanPriceSeries,availablePrices}=require('../visual-terminal.js');const sample={zone:'DE-LU',marketType:'day_ahead',complete:true,unit:'eurocent/kWh',date:'2026-11-17',intervalSeconds:900,cents:Array(96).fill(0),startsUtc:Array.from({length:96},(_,i)=>new Date(Date.UTC(2026,10,16,23)+i*900000).toISOString())};assert.equal(europeanPriceSeries(sample).values.length,96);assert.equal(europeanPriceSeries({...sample,startsUtc:sample.startsUtc.slice(1)}),null);assert.equal(europeanPriceSeries({...sample,complete:false}),null);assert.equal(availablePrices({zones:[],europe:[sample]})[0].zone,'DE-LU');

const {worldRenewableSummary}=require('../visual-terminal.js');
const world={schemaVersion:1,scope:'source_reported_annual_monthly_not_live',license:'https://creativecommons.org/licenses/by/4.0/',attribution:'Ember, Yearly and Monthly Electricity Data, adapted by Nordl',collectedAt:'2026-12-01T12:00:00Z',yearly:{source:'https://ember-energy.org/data/yearly-electricity-data/',sourceModified:'2026-12-01T00:00:00Z',geographies:[{type:'Country or economy',name:'Norway',rows:[{period:'2025',solar:{twh:99,share:99}}]},{type:'Region',name:'World',rows:[{period:'2024',solar:{twh:100,share:5},wind:{twh:200,share:10}},{period:'2025',solar:{twh:0,share:0},wind:{twh:null,share:null}}]}]}};
assert.deepEqual(worldRenewableSummary(world),{period:'2025',sourceModified:world.yearly.sourceModified,collectedAt:world.collectedAt,solar:{twh:0,share:0},wind:{twh:null,share:null}});
assert.equal(worldRenewableSummary({...world,scope:'live'}),null);
assert.equal(worldRenewableSummary({...world,yearly:{...world.yearly,geographies:[world.yearly.geographies[0]]}}),null);
assert.equal(worldRenewableSummary({...world,yearly:{...world.yearly,geographies:[...world.yearly.geographies,world.yearly.geographies[1]]}}),null);
console.log('World aggregate validation passed');

const {geographyOptions,scopedHistory,operationalSummary}=require('../visual-terminal.js');
assert.ok(geographyOptions(world).some(x=>x.key==='region:South America'));assert.equal(worldRenewableSummary(world,'region:South America'),null);assert.equal(scopedHistory(world,'region:World').at(-1).wind,null);assert.equal(operationalSummary('country:CHN',{}),null);

// G02 calendar alignment and retained source contracts (no network).
const fs=require('node:fs'),path=require('node:path'),load=name=>JSON.parse(fs.readFileSync(path.join(__dirname,'..','data',name),'utf8'));
const ember=load('ember-renewables-v1.json');assert.ok(geographyOptions(ember).some(x=>x.key==='country:CHN'));assert.equal(worldRenewableSummary(ember,'country:CHN').solar.twh,ember.yearly.geographies.find(g=>g.code==='CHN'&&g.type==='Country or economy').rows.at(-1).solar.twh);
const gaps=JSON.parse(JSON.stringify(world));gaps.yearly.geographies[1].rows[0].period='2023';assert.equal(scopedHistory(gaps,'region:World')[1].period,'2024');assert.equal(scopedHistory(gaps,'region:World')[1].solar,null);
const fi=load('fingrid-v1.json'),dk=load('energinet-v1.json'),gb=load('gb-renewable-mix-v1.json'),us=load('us-grid-v1.json');
assert.equal(operationalSummary('country:FIN',fi).cards.length,4);assert.equal(operationalSummary('country:DNK',dk).cards.length,4);assert.equal(operationalSummary('country:GBR',gb).cards.length,3);assert.equal(operationalSummary('country:USA',us).cards.length,7);
assert.equal(operationalSummary('country:CHN',fi),null);assert.equal(operationalSummary('country:FIN',dk),null);assert.equal(operationalSummary('country:FIN',{...fi,license:'unknown'}),null);
const zero=JSON.parse(JSON.stringify(gb));zero.rows=zero.rows.slice(-1).map(r=>({...r,SOLAR:0}));assert.equal(operationalSummary('country:GBR',zero).cards[2].value,0);zero.rows[0].SOLAR=null;assert.equal(operationalSummary('country:GBR',zero).cards[2].value,null);
console.log('Scoped overview data contracts passed');

const {operationalHistory}=require('../visual-terminal.js');
for(const [key,doc,units] of [['country:FIN',fi,['MW']],['country:DNK',dk,['MWh','g/kWh']],['country:GBR',gb,['MW']]]){const h=operationalHistory(key,doc);assert.deepEqual([...new Set(h.map(x=>x.unit))].sort(),units.sort());assert.ok(h.every(x=>x.rows.every((r,i)=>!i||r.t>x.rows[i-1].t)));}
assert.deepEqual(operationalHistory('country:CHN',fi),[]);assert.deepEqual(operationalHistory('country:USA',us),[]);assert.deepEqual(operationalHistory('country:FIN',{...fi,license:'unknown'}),[]);
console.log('Operational history source boundaries passed');

const {operationalRevision}=require('../visual-terminal.js');assert.equal(operationalRevision('country:FIN',fi,fi).changed,false);assert.equal(operationalRevision('country:FIN',fi,{...fi,license:'unknown'}),null);assert.equal(operationalRevision('country:FIN',fi,dk),null);const oldGB={...gb,rows:gb.rows.slice(0,-1)};assert.equal(operationalRevision('country:GBR',gb,oldGB),null);assert.equal(operationalRevision('country:GBR',oldGB,gb).changed,true);console.log('Operational refresh revision checks passed');
