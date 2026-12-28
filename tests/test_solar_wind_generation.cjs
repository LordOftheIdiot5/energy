const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');const {observations}=require('../renewable-generation.js');
const now=Date.parse('2026-12-04T12:00:00Z'),H=3600000,S=180000,iso=n=>new Date(n).toISOString();
function fi(){return {schema_version:1,provider:'fingrid',license:'https://creativecommons.org/licenses/by/4.0/',attribution:'Fingrid / data.fingrid.fi',generated:iso(now),rows:Array.from({length:480},(_,i)=>({id:'181',datasetId:181,name:'Wind power production',unit:'MW',time:iso(now-24*H+i*S),endTime:iso(now-24*H+(i+1)*S),value:100}))};}
test('Finnish complete hourly MW weighted into MWh, no partial extrapolation',()=>{let d=fi(),r=observations(d,'FI',now);assert.equal(r.rows.length,24);assert(r.rows.every(x=>x.vals[0]===100));d.rows.splice(10,1);r=observations(d,'FI',now);assert.equal(r.rows[0].vals[0],null);assert.equal(r.rows[1].vals[0],100);});
test('reject duplicate and bad unit',()=>{let d=fi();d.rows.push(d.rows[0]);assert.throws(()=>observations(d,'FI',now));d=fi();d.rows[0].unit='MWh';assert.throws(()=>observations(d,'FI',now));});
test('actual admitted source files',()=>{for(const [file,area] of [['energinet-v1.json','DK1'],['energinet-v1.json','DK2'],['fingrid-v1.json','FI']]){let d=JSON.parse(fs.readFileSync('data/'+file));const r=observations(d,area,Date.now());assert.equal(r.rows.length,24);assert(r.rows.some(x=>x.vals.some(Number.isFinite)));console.log(area,new Date(r.latest).toISOString(),r.rows.filter(x=>x.vals.every(Number.isFinite)).length);}});

test('FI rolling overlap keeps the first full hour without crediting the partial tail',()=>{
  const doc=fi();
  for(let i=0;i<19;i++)doc.rows.push({...doc.rows[0],time:iso(now+i*S),endTime:iso(now+(i+1)*S),value:999});
  doc.generated=iso(now+19*S);
  const project=()=>observations(doc,'FI',now+19*S);
  const full=project();
  assert.equal(full.latest,now);
  assert.equal(full.rows.length,24);
  assert.equal(full.rows[0].end,now-23*H);
  assert(full.rows.every(row=>row.vals[0]===100));
  doc.rows.splice(159,1);
  const gap=project();
  assert.equal(gap.rows[7].vals[0],null);
  assert.equal(gap.rows.filter(row=>Number.isFinite(row.vals[0])).length,23);
});
