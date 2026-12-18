import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const {Miniflare,convertV4MiniflareOptions}=await import(process.env.FUEL_MINIFLARE_ENTRY?pathToFileURL(process.env.FUEL_MINIFLARE_ENTRY).href:'miniflare');
const token='f'.repeat(40);
test('workerd D1 and R2 ingestion, replay, rollback and tamper rejection',async()=>{
 const modules=['worker.js','intl-fuel-ingest.mjs','intl-fuel-validation.mjs'].map(f=>{const path=fileURLToPath(new URL('../workers/nordl-market-data/'+f,import.meta.url));return {type:'ESModule',path,contents:readFileSync(path,'utf8')}});
 const mf=new Miniflare(convertV4MiniflareOptions({modules,compatibilityDate:'2026-12-08',cf:false,bindings:{FUEL_INGEST_TOKEN:token},d1Databases:{DB:'fuel-test'},r2Buckets:{FUEL_ARCHIVE:'fuel-test'}}));
 try{
 const db=await mf.getD1Database('DB'),bucket=await mf.getR2Bucket('FUEL_ARCHIVE');
 for(const f of ['fuel-international-pilot.sql','fuel-benchmarks-pilot.sql'])for(const s of readFileSync(new URL('../workers/nordl-market-data/'+f,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(x=>x.trim()).filter(Boolean))await db.prepare(s).run();
 await db.prepare('UPDATE intl_fuel_sources SET collection_allowed=1,retention_allowed=1').run();
 const archive=async(raw,actual=raw)=>{const sha=createHash('sha256').update(raw).digest('hex');await bucket.put('energy/fuel/EU-WOB/'+sha,actual,{customMetadata:{sha256:sha}});return sha};
 const b={source_id:'EU-WOB',sha256:await archive('first'),retrieved_at:'2026-12-18T00:00:00Z',stations:[],observations:[{region:'FR',fuel:'diesel',date:'2026-12-17',tax_basis:'inclusive',currency:'EUR',unit:'litre',price:1.5}]};
 const send=x=>mf.dispatchFetch('http://localhost/import/fuel',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(x)});
 const count=async t=>(await db.prepare('SELECT count(*) AS n FROM '+t).first()).n;
 assert.equal((await send(b)).status,200);assert.equal((await send(b)).status,200);
 assert.equal((await send({...b,sha256:await archive('second'),observations:[{...b.observations[0],region:'DE'},{...b.observations[0],price:1.6}]})).status,409);
 assert.equal((await send({...b,sha256:await archive('third','tampered')})).status,409);
 assert.equal(await count('intl_fuel_archives'),1);assert.equal(await count('intl_fuel_benchmarks'),1);
 }finally{await mf.dispose()}
});
