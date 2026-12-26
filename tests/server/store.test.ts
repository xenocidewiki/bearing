import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { Store } from '../../server/database/store.ts';

const initial = Date.parse('2026-12-22T12:00:00Z');
const open = { externalId: 'R-17', version: 1, lifecycle: 'open', title: 'Read this' };
const offer = {
  externalId: 'R-17',
  version: 1,
  intent: 'suggest',
  issuedAt: '2026-12-22T12:00:00Z',
  action: 'Compare rows',
};
function bytes(value: object) {
  return Buffer.from(JSON.stringify(value));
}

function temp(t: TestContext) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'bearing-'));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  return home;
}

test('retries survive restart, do not advance freshness, and cannot restore discarded fields', (t) => {
  const home = temp(t);
  const first = new Store(home, () => initial);
  const { sourceId, key } = first.pair('My list', { proposals: true });
  assert.equal(first.submit(sourceId, key, 'records', bytes(open)).code, 'recorded');
  assert.equal(first.submit(sourceId, key, 'proposals', bytes(offer)).code, 'received');
  const snapshot = first.inbox();
  first.close();
  assert.equal(readFileSync(join(home, 'intake.sqlite')).includes(key), false);
  const store = new Store(home, () => initial + 60000);
  t.after(() => store.close());
  const reordered = Buffer.from(
    '{"version":1.0, "title":"Read th\\u0069s","lifecycle":"open","externalId":"R-17"}',
  );
  assert.equal(store.submit(sourceId, key, 'records', reordered).code, 'recorded');
  assert.equal(store.submit(sourceId, key, 'proposals', bytes(offer)).code, 'received');
  assert.deepEqual(store.inbox(snapshot.etag), { etag: snapshot.etag });
  assert.deepEqual(store.inbox(), snapshot);
  const completed = { externalId: 'R-17', version: 4, lifecycle: 'completed' };
  assert.equal(store.submit(sourceId, key, 'records', bytes(completed)).code, 'recorded');
  assert.equal(store.submit(sourceId, key, 'records', bytes(open)).code, 'stale_version');
  assert.equal(store.submit(sourceId, key, 'records', bytes({ ...open, version: 4 })).code, 'version_conflict');
  assert.equal(store.submit(sourceId, key, 'proposals', bytes(offer)).code, 'stale_version');
  assert.equal(store.submit(sourceId, key, 'proposals', bytes({ ...offer, version: 4 })).code, 'record_closed');
  const [item] = store.inbox(snapshot.etag).items!;
  assert.deepEqual(item, {
    id: snapshot.items![0].id,
    source: 'My list',
    record: completed,
    received: '2026-12-22T12:01:00.000Z',
  });
  assert.equal(store.submit(sourceId, key, 'records', bytes({ ...open, version: 5 })).code, 'recorded');
  assert.equal(store.submit(sourceId, key, 'proposals', bytes({ ...offer, version: 5 })).code, 'received');
  assert.equal(store.inbox().items![0].id, item.id);
  assert.equal(store.submit(sourceId, key, 'records', bytes({ ...open, version: 6 })).code, 'recorded');
  assert.equal(store.inbox().items![0].closedVersion, 4);
});

test('expiry drops text and changes the read revision, not the spent slot or receipt', (t) => {
  let now = initial;
  const home = temp(t);
  const store = new Store(home, () => now);
  const { sourceId, key } = store.pair('Reader', { proposals: true });
  function propose(overrides: object) {
    return store.submit(sourceId, key, 'proposals', bytes({ ...offer, ...overrides })).code;
  }
  assert.equal(propose({}), 'record_required');
  store.submit(sourceId, key, 'records', bytes(open));
  assert.equal(propose({ version: 2 }), 'record_required');
  assert.equal(propose({ issuedAt: '2026-12-22T12:00:01Z' }), 'outside_window');
  assert.equal(propose({ issuedAt: '2026-12-22T11:45:00Z' }), 'outside_window');
  assert.equal(propose({}), 'received');
  now += 899999;
  const current = store.inbox();
  assert.deepEqual(current.items![0].proposal, offer);
  store.close();
  now++;
  const next = new Store(home, () => now);
  t.after(() => next.close());
  assert.equal(next.inbox(current.etag).items![0].proposal, undefined);
  assert.equal(next.submit(sourceId, key, 'proposals', bytes(offer)).code, 'received');
  assert.equal(
    next.submit(sourceId, key, 'proposals', bytes({ ...offer, intent: 'start' })).code,
    'proposal_conflict',
  );
  assert.equal(next.inbox().items![0].proposal, undefined);
});

test('a separate pickup stream survives restart but never revocation, key rotation or grant expiry', (t) => {
  const home = temp(t);
  let now = initial;
  const first = new Store(home, () => now);
  assert.throws(() => first.pair('Invalid', { proposals: true, pickups: true }));
  const { sourceId, key } = first.pair('Queue', { pickups: true });
  const claim = { version: 1, issuedAt: offer.issuedAt, event: 'self-claim' };
  assert.equal(first.submit(sourceId, key, 'pickups', bytes(claim)).code, 'received');
  const old = first.pickups()!.offers[0];
  first.close();
  const store = new Store(home, () => now);
  t.after(() => store.close());
  assert.deepEqual(store.pickups()!.offers, [old]);
  assert.throws(() => store.rotate(sourceId, { proposals: true }));
  const limited = store.rotate(sourceId, { expires: now + 1000 });
  assert.equal(store.pickups(old.id), undefined);
  assert.equal(store.submit(sourceId, key, 'pickups', bytes(claim)).code, 'unauthorized');
  assert.equal(store.submit(sourceId, limited.key, 'pickups', bytes(claim)).code, 'received');
  assert.deepEqual(store.pickups()!.offers, []);
  assert.equal(store.submit(sourceId, limited.key, 'pickups', bytes({...claim,version:2})).code, 'received');
  const ticket = store.pickups()!.offers[0];
  now += 1000;
  assert.equal(store.pickups(ticket.id), undefined);
  const next = store.rotate(sourceId);
  const latest = {...claim,version:3};
  assert.equal(store.submit(sourceId, next.key, 'pickups', bytes(latest)).code, 'received');
  store.withdraw(sourceId, 'revoke');
  assert.equal(store.submit(sourceId, next.key, 'pickups', bytes(latest)).code, 'unauthorized');
  assert.deepEqual(store.pickups()!.offers, []);
});

test('rotation, scope withdrawal, expiry, revocation and purge affect just one namespace', (t) => {
  let now = initial;
  const store = new Store(temp(t), () => now);
  t.after(() => store.close());
  const old = store.pair('Tool', { proposals: true });
  const other = store.pair('Other');
  const id = old.sourceId;
  assert.equal(store.submit(other.sourceId, old.key, 'records', bytes(open)).code, 'forbidden');
  assert.equal(store.submit(other.sourceId, other.key, 'records', bytes(open)).code, 'recorded');
  assert.equal(store.submit(id, old.key, 'records', bytes(open)).code, 'recorded');
  assert.equal(store.submit(id, old.key, 'proposals', bytes(offer)).code, 'received');
  store.withdraw(id, 'disable-proposals');
  assert.equal(
    store.inbox().items!.some((item) => item.proposal),
    false,
  );
  assert.equal(store.submit(id, old.key, 'proposals', bytes(offer)).code, 'forbidden');
  const rotated = store.rotate(id);
  assert.equal(store.submit(id, old.key, 'records', bytes(open)).code, 'unauthorized');
  assert.equal(store.submit(id, rotated.key, 'proposals', bytes(offer)).code, 'forbidden');
  assert.equal(
    store.submit(id, rotated.key, 'records', bytes({ ...open, title: 'Change' })).code,
    'version_conflict',
  );
  const limited = store.rotate(id, { proposals: true, expires: now + 10000 });
  assert.equal(store.submit(id, limited.key, 'proposals', bytes(offer)).code, 'received');
  assert.equal(
    store.inbox().items!.some((item) => item.proposal),
    false,
  );
  store.submit(id, limited.key, 'records', bytes({ ...open, version: 2 }));
  assert.equal(store.submit(id, limited.key, 'proposals', bytes({ ...offer, version: 2 })).code, 'received');
  now += 10000;
  assert.equal(store.submit(id, limited.key, 'records', bytes(open)).code, 'unauthorized');
  assert.equal(
    store.inbox().items!.some((item) => item.proposal),
    false,
  );
  const active = store.rotate(id);
  store.withdraw(id, 'revoke');
  assert.equal(store.submit(id, active.key, 'records', bytes(open)).code, 'unauthorized');
  assert.equal(store.inbox().items!.length, 2);
  store.withdraw(id, 'purge');
  assert.throws(() => store.rotate(id));
  assert.deepEqual(
    store.inbox().items!.map((item) => item.source),
    ['Other'],
  );
  assert.equal(store.submit(other.sourceId, other.key, 'records', bytes(open)).code, 'recorded');
});

test('new identities stop at 10,000 including terminal guards; existing IDs can still advance', (t) => {
  const home = temp(t);
  const store = new Store(home);
  t.after(() => store.close());
  const { sourceId, key } = store.pair('Large list');
  const terminal = { externalId: 'R-17', lifecycle: 'deleted', version: 1 };
  assert.equal(store.submit(sourceId, key, 'records', bytes(terminal)).code, 'recorded');
  const db = new DatabaseSync(join(home, 'intake.sqlite'));
  try {
    db.prepare(
      `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i < 9999)
      INSERT INTO records (source, external, id, received, version, lifecycle, snapshot, digest)
      SELECT ?, 'gone-' || i, 'id-' || i, '2026-12-22T12:00:00Z', 1, 'deleted',
        json_object('externalId','gone-' || i,'lifecycle','deleted','version',1), hex(randomblob(32)) FROM n`,
    ).run(sourceId);
  } finally {
    db.close();
  }
  assert.equal(
    store.submit(sourceId, key, 'records', bytes({ ...open, externalId: 'r-17' })).code,
    'source_full',
  );
  assert.equal(store.submit(sourceId, key, 'records', bytes({ ...open, version: 2 })).code, 'recorded');
});

test('unsafe paths and lost guard keys fail closed, never silently reset', (t) => {
  const home = temp(t);
  const actual = join(home, 'actual');
  const alias = join(home, 'alias');
  const store = new Store(actual);
  store.close();
  symlinkSync(actual, alias);
  assert.throws(() => new Store(alias));
  assert.throws(() => new Store(join(alias, 'child')));
  chmodSync(actual, 0o755);
  assert.throws(() => new Store(actual));
  chmodSync(actual, 0o700);
  const key = join(actual, 'guard.key');
  unlinkSync(key);
  assert.throws(() => new Store(actual));
  writeFileSync(key, Buffer.alloc(32), { mode: 0o600 });
  assert.throws(() => new Store(actual));
});
