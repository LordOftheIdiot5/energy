import {test} from 'node:test';import assert from 'node:assert/strict';import {authorized,ingest} from '../workers/nordl-market-data/intl-fuel-ingest.mjs';
const token='x'.repeat(40);const req=(t,method='POST')=>new Request('https://example.test/import/fuel',{method,headers:{Authorization:'Bearer '+t}});
test('dedicated token only',()=>{assert.equal(authorized(req(token),{FUEL_INGEST_TOKEN:token}),true);assert.equal(authorized(req(token),{FUEL_INGEST_TOKEN:token,ADMIN_TOKEN:token}),false);assert.equal(authorized(req(token),{FUEL_INGEST_TOKEN:token,ENERGY_READ_TOKEN:token}),false);});
test('reject unauthenticated',async()=>assert.equal((await ingest(req('wrong'),{FUEL_INGEST_TOKEN:token})).status,401));
test('reject wrong method',async()=>assert.equal((await ingest(req(token,'GET'),{FUEL_INGEST_TOKEN:token})).status,405));
test('fail closed without storage',async()=>assert.equal((await ingest(req(token),{FUEL_INGEST_TOKEN:token})).status,503));
