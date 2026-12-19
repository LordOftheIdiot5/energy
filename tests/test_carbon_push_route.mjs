// CE20: POST /import/carbon/push stores EEX auction batches with the ingest token and approves only rows that pass
// the strict automatic check; the admin route /import/carbon still approves nothing. The economics loader reads
// approved T3PA rows only, behind the source's gates.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import worker, {carbonAutoApprovable} from '../workers/nordl-market-data/worker.js';
import {loadSeries} from '../workers/nordl-market-data/economics.mjs';

const TOKEN = 'ingest-token', ADMIN = 'admin-token';
const WB = 'a'.repeat(64), WB2 = 'b'.repeat(64);
function setup({enabled = 1} = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('./fixtures/economics-schema.sql', import.meta.url), 'utf8'));
  sql.prepare("INSERT INTO market_sources (source_id,name,collection_allowed,retention_allowed,publication_allowed,enabled) VALUES ('eex-carbon-review','EEX',?,?,?,?)")
    .run(enabled, enabled, enabled, enabled);
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    first: async () => sql.prepare(q).get(...args) ?? null,
    all: async () => ({results: sql.prepare(q).all(...args)}),
    run: async () => { const r = sql.prepare(q).run(...args); return {meta: {changes: Number(r.changes)}, success: true}; }
  });
  return {sql, env: {DB: {prepare: q => stmt(q), batch: async l => { for (const s of l) await s.run(); }}, EIA_INGEST_TOKEN: TOKEN, ADMIN_TOKEN: ADMIN}};
}
const row = (date, contract, status, price, extra = {}) => {
  const auction = 'Auction 4. Period CAP3 EU';
  return {id: `${date}|${contract}|${auction}`, sha256: WB, date, auction, contract, time_raw: date + 'T11:00:00', status, price,
    volume: 2845500, revenue: 1e8, bids: 3.5e6, cover_ratio: 1.24, source: 'emission-spot-primary-market-auction-report-2026-data.xlsx', row: 6, ...extra};
};
function send(env, rows, {path = '/import/carbon/push', token = TOKEN, kind = 'auctions'} = {}) {
  const raw = JSON.stringify(rows);
  return worker.fetch(new Request('https://x' + path, {method: 'POST', body: raw, headers: {Authorization: 'Bearer ' + token,
    'X-Batch-Kind': kind, 'X-Batch-SHA256': createHash('sha256').update(raw).digest('hex')}}), env);
}
const approved = sql => sql.prepare('SELECT auction_date,price FROM carbon_reviewed_auction ORDER BY auction_date').all().map(x => ({...x}));

test('push stores every row and approves only successful T3PA auctions with a sane price', async () => {
  const {sql, env} = setup();
  const rows = [row('2026-12-14', 'T3PA', 'successful', 80.86), row('2026-12-10', 'EAA3', 'successful', 80),
    row('2026-12-11', 'T3PA', 'cancelled', null), row('2026-12-12', 'T3PA', 'successful', 5000)];
  const r = await send(env, rows);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {status: 'imported', count: 4, approved: 1});
  assert.equal(sql.prepare('SELECT count(*) n FROM carbon_auction_revision').get().n, 4);
  assert.deepEqual(approved(sql), [{auction_date: '2026-12-14', price: 80.86}]);
  // The same batch again is a no-op; an overlapping batch from the same workbook is accepted.
  assert.equal((await (await send(env, rows)).json()).status, 'already_imported');
  const more = await (await send(env, [rows[0], row('2026-12-15', 'T3PA', 'successful', 81.5)])).json();
  assert.deepEqual(more, {status: 'imported', count: 2, approved: 2});
  // A newer workbook revision of the same auction becomes the approved one.
  await send(env, [row('2026-12-14', 'T3PA', 'successful', 80.9, {sha256: WB2})]);
  assert.deepEqual(approved(sql), [{auction_date: '2026-12-14', price: 80.9}, {auction_date: '2026-12-15', price: 81.5}]);
});

test('the admin route stores rows but approves nothing (manual review unchanged)', async () => {
  const {sql, env} = setup();
  const r = await send(env, [row('2026-12-14', 'T3PA', 'successful', 80.86)], {path: '/import/carbon', token: ADMIN});
  assert.deepEqual(await r.json(), {status: 'imported', count: 1});
  assert.equal(approved(sql).length, 0);
});

test('push auth, kind and source gates', async () => {
  const {sql, env} = setup();
  const rows = [row('2026-12-14', 'T3PA', 'successful', 80.86)];
  assert.equal((await send(env, rows, {token: 'wrong'})).status, 401);
  assert.equal((await send(env, rows, {token: ADMIN})).status, 401);
  assert.equal((await send(env, rows, {kind: 'allocations'})).status, 400);
  assert.equal((await send({...env, EIA_INGEST_TOKEN: ADMIN}, rows, {token: ADMIN})).status, 401);
  const off = setup({enabled: 0});
  assert.equal((await send(off.env, rows)).status, 403);
  assert.equal(sql.prepare('SELECT count(*) n FROM carbon_auction_revision').get().n, 0);
});

test('automatic check rejects anything outside the strict rule', () => {
  const ok = row('2026-12-14', 'T3PA', 'successful', 80.86);
  assert.equal(carbonAutoApprovable(ok, '2026-12-19'), true);
  for (const bad of [{date: '2026-12-20'}, {price: 0.5}, {price: NaN}, {volume: 0}, {volume: 1.5}, {id: 'x'}, {auction: 'Test'}, {sha256: 'x'}, {contract: 'EAA3'}])
    assert.equal(carbonAutoApprovable({...ok, ...bad}, '2026-12-19'), false, JSON.stringify(bad));
});

test('economics loader reads approved T3PA prices only, behind the source gates', async () => {
  const {sql, env} = setup();
  await send(env, [row('2026-12-14', 'T3PA', 'successful', 80.86), row('2026-12-10', 'EAA3', 'successful', 70)]);
  const s = await loadSeries(env.DB, ['eua_auction'], '2026-01-01');
  assert.deepEqual(s.eua_auction.rows.map(r => [r.date, r.value]), [['2026-12-14', 80.86]]);
  sql.prepare("UPDATE market_sources SET publication_allowed=0 WHERE source_id='eex-carbon-review'").run();
  assert.deepEqual(await loadSeries(env.DB, ['eua_auction'], '2026-01-01'), {});
});
