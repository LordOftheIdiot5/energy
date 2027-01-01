import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {ingest} from '../workers/nordl-market-data/intl-fuel-ingest.mjs';
const token='x'.repeat(40);
function setup(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('PRAGMA foreign_keys=ON');
 for(const f of ['fuel-international-pilot.sql','fuel-benchmarks-pilot.sql'])sql.exec(readFileSync(new URL('../workers/nordl-market-data/'+f,import.meta.url),'utf8'));
 sql.exec("UPDATE intl_fuel_sources SET collection_allowed=1,retention_allowed=1");
 const DB={prepare(q){return {bind(...args){return {first:async()=>sql.prepare(q).get(...args),run:()=>sql.prepare(q).run(...args)}}}},async batch(stmts){sql.exec('BEGIN');try{for(const s of stmts)s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 const b={source_id:'EU-WOB',sha256:createHash('sha256').update('archive-a').digest('hex'),retrieved_at:'2026-12-18T00:00:00Z',stations:[],observations:[{region:'FR',fuel:'diesel',date:'2026-12-17',tax_basis:'inclusive',currency:'EUR',unit:'litre',price:1.5}]};
 const send=(batch=b)=>ingest(new Request('https://example.test/import/fuel',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(batch)}),{DB,FUEL_INGEST_TOKEN:token,FUEL_ARCHIVE:{get:async()=>{const bytes=new TextEncoder().encode(batch.sha256===b.sha256?'archive-a':'archive-b');return {size:bytes.length,customMetadata:{sha256:batch.sha256},arrayBuffer:async()=>bytes.buffer}}}});
 const count=t=>sql.prepare('SELECT count(*) AS n FROM '+t).get().n;
 return {sql,b,send,count};
}
test('SQL persistence and idempotent replay',async()=>{const {sql,send,count}=setup();try{assert.equal((await send()).status,200);assert.equal((await send()).status,200);assert.equal(count('intl_fuel_benchmarks'),1);assert.equal(count('intl_fuel_archives'),1)}finally{sql.close()}});
const file=(b,name,retrieved_at,price,more={})=>({...b,sha256:createHash('sha256').update(name).digest('hex'),retrieved_at,observations:[{...b.observations[0],region:'DE'},{...b.observations[0],price,...more}]});
const stored=sql=>sql.prepare("SELECT price_microunits p,archive_sha256 a FROM intl_fuel_benchmarks WHERE region='FR'").get();
test('a correction from a later file replaces the price and says which file it came from',async()=>{const {sql,b,send,count}=setup();try{assert.equal((await send()).status,200);const c=file(b,'archive-b','2026-12-29T00:00:00+00:00',1.49);assert.equal((await send(c)).status,200);assert.deepEqual({...stored(sql)},{p:1490000,a:c.sha256});assert.equal(count('intl_fuel_benchmarks'),2);
 // the first file once more: the correction stands
 assert.equal((await send()).status,200);assert.deepEqual({...stored(sql)},{p:1490000,a:c.sha256});
 // an unchanged price keeps the file it came from
 assert.equal((await send(file(b,'archive-a','2026-12-30T00:00:00Z',1.49))).status,200);assert.equal(stored(sql).a,c.sha256)}finally{sql.close()}});
test('a price far from the stored one, or in another unit, rolls the whole batch back',async()=>{const {sql,b,send,count}=setup();try{assert.equal((await send()).status,200);for(const c of [file(b,'archive-b','2026-12-29T00:00:00Z',1.9),file(b,'archive-b','2026-12-29T00:00:00Z',1.1),file(b,'archive-b','2026-12-29T00:00:00Z',1.5,{unit:'tonne'})]){assert.equal((await send(c)).status,409);assert.equal(count('intl_fuel_benchmarks'),1);assert.equal(count('intl_fuel_archives'),1);assert.equal(stored(sql).p,1500000)}}finally{sql.close()}});
test('disabled source does not persist',async()=>{const {sql,send,count}=setup();try{sql.exec("UPDATE intl_fuel_sources SET collection_allowed=0");assert.equal((await send()).status,403);assert.equal(count('intl_fuel_archives'),0)}finally{sql.close()}});
