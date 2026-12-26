import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter, once } from 'node:events';
import { calendarFeed } from '../../server/integrations/calendar/feed.ts';

const from = Date.parse('2026-12-21T08:55Z'),
  to = Date.parse('2026-12-21T17:05Z');
const now = from + 3600000;
const range = `${from},${to}`;
const event = { start: '2026-12-21T10:00:00-01:00', end: '2026-12-21T10:30:00-01:00' };
function payload(busy: (typeof event)[]) {
  return Response.json({
    timeMin: new Date(from).toISOString(),
    timeMax: new Date(to).toISOString(),
    calendars: { 'private@example.org': { busy } },
  });
}

async function session(send: (from: number, to: number) => Promise<Response>) {
  let time = now;
  let linked = false;
  const google = {
    get status() {
      return linked ? ('connected' as const) : ('off' as const);
    },
    async begin() {
      linked = true;
      return undefined;
    },
    async disconnect() {
      linked = false;
      return true;
    },
    freebusy: send,
  };
  const run = calendarFeed(google, () => time);
  const { slot } = await run('connect');
  assert.ok(slot);
  return {
    run,
    slot,
    poll: () => run('busy', slot, range),
    advance: (ms: number) => {
      time += ms;
    },
  };
}

test('simultaneous readers share one query; a later cancellation replaces the whole union', async () => {
  let calls = 0;
  const { run, slot, poll } = await session(async (start, end) => {
    assert.deepEqual([start, end], [from, to]);
    return payload(++calls === 1 ? [event, event] : []);
  });
  for (const bad of [
    undefined,
    `${to},${from}`,
    `${from + 1},${to}`,
    `${from - 3 * 86400000},${to}`,
    `${now + 60000},${to}`,
  ])
    assert.equal((await run('busy', slot, bad)).status, 'invalid');
  assert.equal((await run('busy', 'a different tab', range)).status, 'off');
  assert.equal(calls, 0);
  const [one, two] = await Promise.all([poll(), poll()]);
  assert.equal(calls, 1);
  assert.deepEqual(one, {
    status: 'connected',
    checked: now,
    busy: [{ start: Date.parse(event.start), end: Date.parse(event.end) }],
  });
  assert.deepEqual(one, two);
  assert.deepEqual((await poll()).busy, []);
  assert.equal(calls, 2);
});

test('a late response after disconnect cannot supply the new session or schedule its cooldown', async () => {
  const provider = new EventEmitter();
  let calls = 0;
  const { run, slot, poll } = await session(async () => {
    if (++calls > 1) return payload([]);
    await once(provider, 'finish');
    return payload([event]);
  });
  const late = poll();
  assert.equal((await run('disconnect', slot)).revoked, true);
  const second = await run('connect');
  assert.notEqual(second.slot, slot);
  provider.emit('finish');
  assert.deepEqual(await late, { status: 'off' });
  assert.equal((await run('busy', slot, range)).status, 'off');
  assert.deepEqual((await run('busy', second.slot, range)).busy, []);
});

test('incomplete and quota responses never report open time; manual refresh respects Retry-After', async () => {
  const bad = Response.json({
    timeMin: new Date(from),
    timeMax: new Date(to),
    calendars: { primary: { errors: [{ reason: 'internalError' }], busy: [] } },
  });
  const responses = [
    bad,
    Response.json(
      { error: { errors: [{ reason: 'rateLimitExceeded' }] } },
      { status: 403, headers: { 'Retry-After': '75' } },
    ),
    payload([]),
  ];
  const { poll, advance } = await session(async () => responses.shift()!);
  const first = await poll();
  assert.equal(first.status, 'retry');
  assert.equal(first.busy, undefined);
  assert.equal((await poll()).next, first.next);
  advance(20000);
  const second = await poll();
  assert.equal(second.next, now + 95000);
  advance(74000);
  assert.deepEqual(await poll(), second);
  advance(1000);
  assert.deepEqual((await poll()).busy, []);
});

test('cancelling a sign-in that just succeeded cannot revoke a Google grant', async () => {
  const { run, slot, poll } = await session(async () => payload([event]));
  assert.deepEqual(await run('cancel', slot), { status: 'connected' });
  assert.deepEqual((await poll()).busy, [{ start: Date.parse(event.start), end: Date.parse(event.end) }]);
});

test('permission denial halts polling until a new consent', async () => {
  let calls = 0;
  const { poll, run, slot, advance } = await session(async () =>
    ++calls === 1 ? new Response(null, { status: 403 }) : payload([]),
  );
  assert.equal((await poll()).status, 'blocked');
  advance(900000);
  assert.equal((await poll()).status, 'blocked');
  assert.equal(calls, 1);
  await run('disconnect', slot);
  const account = await run('connect');
  assert.deepEqual((await run('busy', account.slot, range)).busy, []);
});
