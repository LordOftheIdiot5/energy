import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {archiveRaw} from '../workers/nordl-market-data/intl-fuel-ingest.mjs';

const TOKEN = 'f'.repeat(48);
const bytes = new TextEncoder().encode('raw source file');
const digest = createHash('sha256').update(bytes).digest('hex');

function env({allowed = 1, store = new Map()} = {}) {
  return {
    FUEL_INGEST_TOKEN: TOKEN, ADMIN_TOKEN: 'a'.repeat(40), ENERGY_READ_TOKEN: 'r'.repeat(40),
    DB: {prepare: () => ({bind: () => ({first: async () => ({collection_allowed: allowed, retention_allowed: 1})})})},
    FUEL_ARCHIVE: {
      store,
      async put(key, value, opts) {
        if (store.has(key)) return null;
        store.set(key, {bytes: value, customMetadata: opts.customMetadata});
        return {key};
      },
      async get(key) {
        const o = store.get(key);
        return o && {size: o.bytes.length, customMetadata: o.customMetadata, arrayBuffer: async () => o.bytes.slice().buffer};
      }
    }
  };
}
const req = (body, {token = TOKEN, source = 'FR-GOV', method = 'POST'} = {}) =>
  new Request('https://x/import/fuel/archive?source=' + source, {method, body: method === 'POST' ? body : undefined,
    headers: {Authorization: 'Bearer ' + token}});

test('stores the raw file content-addressed with sha256 metadata, then reports already_present', async () => {
  const e = env();
  const r = await archiveRaw(req(bytes), e);
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.equal(out.key, 'energy/fuel/FR-GOV/' + digest);
  assert.equal(out.status, 'created');
  assert.equal(e.FUEL_ARCHIVE.store.get(out.key).customMetadata.sha256, digest);
  const again = await (await archiveRaw(req(bytes), e)).json();
  assert.equal(again.status, 'already_present');
});

test('rejects a wrong token, wrong method, unknown source, empty body and disabled source', async () => {
  assert.equal((await archiveRaw(req(bytes, {token: 'x'.repeat(48)}), env())).status, 401);
  assert.equal((await archiveRaw(req(null, {method: 'GET'}), env())).status, 405);
  assert.equal((await archiveRaw(req(bytes, {source: 'XX'}), env())).status, 400);
  assert.equal((await archiveRaw(req(new Uint8Array(0)), env())).status, 400);
  assert.equal((await archiveRaw(req(bytes), env({allowed: 0}))).status, 403);
});

test('different bytes already under the key fail closed', async () => {
  const store = new Map([['energy/fuel/FR-GOV/' + digest, {bytes: new TextEncoder().encode('other'), customMetadata: {sha256: digest}}]]);
  assert.equal((await archiveRaw(req(bytes), env({store}))).status, 409);
});
