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
test('conflict rolls back archive and earlier observation',async()=>{const {sql,b,send,count}=setup();try{assert.equal((await send()).status,200);const changed={...b,sha256:createHash('sha256').update('archive-b').digest('hex'),observations:[{...b.observations[0],region:'DE'},{...b.observations[0],price:1.6}]};assert.equal((await send(changed)).status,409);assert.equal(count('intl_fuel_benchmarks'),1);assert.equal(count('intl_fuel_archives'),1);assert.equal(sql.prepare('SELECT price_microunits FROM intl_fuel_benchmarks').get().price_microunits,1500000)}finally{sql.close()}});
test('disabled source does not persist',async()=>{const {sql,send,count}=setup();try{sql.exec("UPDATE intl_fuel_sources SET collection_allowed=0");assert.equal((await send()).status,403);assert.equal(count('intl_fuel_archives'),0)}finally{sql.close()}});
