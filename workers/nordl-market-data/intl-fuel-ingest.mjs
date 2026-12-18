export async function verifyArchive(bucket,key,digest){
 const obj=await bucket.get(key);
 const limit=64*1024*1024;
 if(!obj||obj.customMetadata?.sha256!==digest||!Number.isSafeInteger(obj.size)||obj.size<1||obj.size>limit)return false;
 const bytes=await obj.arrayBuffer();
 if(bytes.byteLength!==obj.size)return false;
 const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 return actual===digest;
}

import {validateBatch} from './intl-fuel-validation.mjs';
export function authorized(request,env){const t=env.FUEL_INGEST_TOKEN;return typeof t==='string'&&t.length>=32&&t!==env.ADMIN_TOKEN&&t!==env.ENERGY_READ_TOKEN&&request.headers.get('Authorization')==='Bearer '+t;}
export async function ingest(request,env){
 const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(!authorized(request,env))return reply(401,{error:'Unauthorized'});
 if(request.method!=='POST')return reply(405,{error:'Method not allowed'});
 if(!env.FUEL_ARCHIVE||!env.DB)return reply(503,{error:'Storage unavailable'});
 let b;try{const reader=request.body.getReader();const chunks=[];let n=0;while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>262144){await reader.cancel();return reply(413,{error:'Batch too large'});}chunks.push(value);}const raw=new Uint8Array(n);let i=0;for(const c of chunks){raw.set(c,i);i+=c.length;}b=validateBatch(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)));}catch{return reply(400,{error:'Invalid batch'});}
 const db=env.DB;const key='energy/fuel/'+b.source_id+'/'+b.sha256;try{
 const p=await db.prepare('SELECT collection_allowed,retention_allowed FROM intl_fuel_sources WHERE source_id=?').bind(b.source_id).first();if(p?.collection_allowed!==1||p?.retention_allowed!==1)return reply(403,{error:'Source disabled'});
 if(!await verifyArchive(env.FUEL_ARCHIVE,key,b.sha256))return reply(409,{error:'Verified archive required'});
 const stm=[db.prepare('INSERT OR IGNORE INTO intl_fuel_archives VALUES (?,?,?,?)').bind(b.source_id,b.sha256,b.retrieved_at,key)];
 for(const s of b.stations)stm.push(db.prepare('INSERT OR IGNORE INTO intl_fuel_stations VALUES (?,?,?,?,?,?,?,?)').bind(b.source_id,s.station_id,s.country,s.latitude??null,s.longitude??null,s.city??null,s.postal_code??null,s.address??null));
 for(const r of b.observations){const fr=b.source_id==='FR-GOV';const table=fr?'intl_fuel_observations':'intl_fuel_benchmarks';const cols=fr?'source_id,station_id,fuel,reported_at':'source_id,region,fuel,observed_date,tax_basis';const keys=fr?[b.source_id,r.station_id,r.fuel,r.reported_at]:[b.source_id,r.region,r.fuel,r.date,r.tax_basis];const values=fr?['EUR',Math.round(r.price_eur_litre*1e6),b.sha256]:['EUR',r.unit,Math.round(r.price*1e6),b.sha256];const all=[...keys,...values];const check=fr?'currency=excluded.currency AND price_microunits=excluded.price_microunits':'currency=excluded.currency AND unit=excluded.unit AND price_microunits=excluded.price_microunits';stm.push(db.prepare(`INSERT INTO ${table} VALUES (${all.map(()=>'?').join(',')}) ON CONFLICT(${cols}) DO UPDATE SET price_microunits=CASE WHEN ${check} THEN ${table}.price_microunits ELSE -1 END`).bind(...all));}
 await db.batch(stm);return reply(200,{accepted:b.observations.length,sha256:b.sha256});
 }catch{return reply(409,{error:'Ingestion failed'});}
}

// F09: the recurring collector stores each raw source file here first (same token), so no separate R2
// credential is needed outside Cloudflare. Create-only; an existing key must already hold identical bytes.
export const RAW_LIMIT=64*1024*1024;
export async function archiveRaw(request,env){
 const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(!authorized(request,env))return reply(401,{error:'Unauthorized'});
 if(request.method!=='POST')return reply(405,{error:'Method not allowed'});
 if(!env.FUEL_ARCHIVE||!env.DB)return reply(503,{error:'Storage unavailable'});
 const source=new URL(request.url).searchParams.get('source');
 if(!['FR-GOV','EU-WOB'].includes(source))return reply(400,{error:'Unknown source'});
 const declared=Number(request.headers.get('Content-Length'));
 if(Number.isFinite(declared)&&declared>RAW_LIMIT)return reply(413,{error:'File too large'});
 const chunks=[];let n=0;const reader=request.body?.getReader();if(!reader)return reply(400,{error:'Empty file'});
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>RAW_LIMIT){await reader.cancel();return reply(413,{error:'File too large'});}chunks.push(value);}
 if(n<1)return reply(400,{error:'Empty file'});
 const bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.length;}
 try{
  const p=await env.DB.prepare('SELECT collection_allowed,retention_allowed FROM intl_fuel_sources WHERE source_id=?').bind(source).first();
  if(p?.collection_allowed!==1||p?.retention_allowed!==1)return reply(403,{error:'Source disabled'});
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  const key='energy/fuel/'+source+'/'+sha256;
  const put=await env.FUEL_ARCHIVE.put(key,bytes,{onlyIf:new Headers({'If-None-Match':'*'}),customMetadata:{sha256,source},httpMetadata:{contentType:'application/octet-stream'}});
  if(!await verifyArchive(env.FUEL_ARCHIVE,key,sha256))return reply(409,{error:'Archive readback failed'});
  return reply(200,{key,sha256,bytes:n,status:put===null?'already_present':'created'});
 }catch{return reply(409,{error:'Archive failed'});}
}
