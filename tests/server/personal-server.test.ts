import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { request, type IncomingMessage, type OutgoingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { target, type Library, type Result } from '../../common/models/library.ts';
import { cleaningRule } from '../../common/library/routines.ts';
import { start } from '../../server/main.ts';
import { Store } from '../../server/database/store.ts';

type Snapshot = { revision: number; sourceRevision: string; data: Library };
type Receipt = { commandId: string; revision: number; result: Result };
const day = { op: 'day.candidates' };
const week = { op: 'week.plan' };
const today = '2026-12-24';
const monday = '2026-12-21';

async function setup(t: TestContext) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'library-'));
  let now = new Date(`${today}T12:00:00`).getTime();
  const options = { home, port: 0, clock: () => now };
  const store = new Store(home, options.clock);
  let app = await start(options);
  t.after(async () => {
    await app.close();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });

  async function post(code: string, action: 'command' | 'query', body: object | string, headers?: OutgoingHttpHeaders) {
    const req = request(`${app.url}/local/library/v1/${action}`, {
      method: 'POST', agent: false, signal: AbortSignal.timeout(5000),
      headers: { Origin: app.url, Authorization: `Bearer ${code}`, 'Content-Type': 'application/json', ...headers },
    });
    req.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    const [res] = await once(req, 'response') as [IncomingMessage];
    const chunks: Buffer[] = [];
    for await (const chunk of res) chunks.push(chunk);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    assert.equal(res.headers['set-cookie'], undefined);
    return { status: res.statusCode, text: Buffer.concat(chunks).toString() };
  }
  async function query(roadmap = false) {
    const response = await post(roadmap ? app.roadmapCode : app.libraryCode, 'query', roadmap ? week : day);
    assert.equal(response.status, 200, response.text);
    return JSON.parse(response.text) as Snapshot;
  }
  async function command(body: object, roadmap = false) {
    const response = await post(roadmap ? app.roadmapCode : app.libraryCode, 'command', body);
    assert.equal(response.status, 200, response.text);
    return JSON.parse(response.text) as Receipt;
  }
  return {
    get app() { return app; },
    store, post, command, query, file: join(home, 'intake.sqlite'),
    advance(minutes: number) { now += minutes * 60000; },
    async restart() { await app.close(); app = await start(options); },
  };
}

test('grants have separate scopes, loopback origin and idle leases; a sender cannot read personal work', async (t) => {
  const { app, store, post, advance } = await setup(t);
  const { libraryCode, roadmapCode } = app;
  const sender = store.pair('Desk');
  for (const code of [app.webCode, sender.key, '']) assert.equal((await post(code, 'query', day)).status, 401);
  assert.equal((await post(roadmapCode, 'query', day)).status, 403);
  assert.equal((await post(libraryCode, 'query', week)).status, 403);
  for (const headers of [{ Origin: [] }, { Origin: 'null' }, { Origin: 'http://localhost:1234' }, { Host: 'example.invalid' },
    { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await post(libraryCode, 'query', day, headers)).status, 403);
  }
  for (const code of [libraryCode, roadmapCode]) {
    const res = await fetch(`${app.url}/local/inbox`, { headers: { Authorization: `Bearer ${code}` } });
    assert.equal(res.status, 401);
    await res.text();
  }
  for (const path of ['/preview/sample.json', '/preview/index.html', '/build/roadmap.js.map', '/roadmap?code=bad']) {
    const res = await fetch(app.url + path);
    assert.equal(res.status, 404, path);
    await res.text();
  }
  advance(20);
  assert.equal((await post(libraryCode, 'query', day)).status, 200);
  advance(10);
  assert.equal((await post(roadmapCode, 'query', week)).status, 401);
  assert.equal((await post(libraryCode, 'query', day)).status, 200);
});

test('invalid framing, duplicate JSON names, rounded numbers and extra fields cannot change a snapshot', async (t) => {
  const { app: { libraryCode }, post, query } = await setup(t);
  const { revision, sourceRevision } = await query();
  const valid = { commandId: 'a', op: 'inbox.capture', input: { title: 'Parcel' } };
  for (const body of [
    '{"op":"inbox.capture","commandId":"a","input":{"title":"not echoed","t\\u0069tle":"Parcel"}}',
    '{"op":"inbox.capture","op":"inbox.capture","commandId":"a","input":{"title":"Parcel"}}',
    Buffer.from([0xff, 0xfe]), '{',
  ]) {
    const res = await post(libraryCode, 'command', body);
    assert.equal(res.status, 400);
    assert.doesNotMatch(res.text, /not echoed/);
  }
  for (const body of [
    '{"op":"inbox.capture","commandId":"a","input":{"title":"Parcel","minutes":1.00000000000000001}}',
    { ...valid, revision: 1 }, { ...valid, commandId: '' }, { ...valid, input: { title: 'X', done: true } },
    { ...valid, op: 'tasks.patch' },
  ]) assert.equal((await post(libraryCode, 'command', body)).status, 422);
  for (const headers of [{ 'Content-Type': 'text/plain' }, { 'Content-Encoding': 'gzip' }])
    assert.equal((await post(libraryCode, 'command', valid, headers)).status, 415);
  assert.equal((await post(libraryCode, 'command', ' '.repeat(32769))).status, 413);
  assert.equal((await post(libraryCode, 'command', valid, { Cookie: 'ambient=1' })).status, 400);
  assert.deepEqual(await post(libraryCode, 'query', { ...day, revision, sourceRevision }), { status: 204, text: '' });
});

test('racing decisions have one winner; unrelated edits do not invalidate the task or an exact retry', async (t) => {
  const { app, command, post, query } = await setup(t);
  const invoice = { title: 'Pay invoice', due: '2027-01-02', link: 'https://example.invalid/invoice' };
  await command({ op: 'inbox.capture', commandId: 'receive', input: invoice });
  const [capture] = (await query(true)).data.captures;
  const input = { ...target(capture), decision: { kind: 'createTask', task: invoice } };
  const a = { op: 'inbox.resolve', commandId: 'a', input };
  const b = { ...a, commandId: 'b' };
  const results = await Promise.all([post(app.libraryCode, 'command', a), post(app.roadmapCode, 'command', b)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual(JSON.parse(results.find((r) => r.status === 409)!.text).ids, [capture.id]);
  const receipt = JSON.parse(results.find((r) => r.status === 200)!.text) as Receipt;
  const { tasks, captures } = (await query()).data;
  assert.deepEqual(tasks.map((task) => task.id), [receipt.result.taskId]);
  assert.deepEqual(captures[0].result, { kind: 'task', id: tasks[0].id });
  assert.equal(tasks[0].link, invoice.link);
  assert.equal(tasks[0].due, invoice.due);
  assert.equal(tasks[0].today, undefined);
  await command({ op: 'inbox.capture', commandId: 'other', input: { title: 'Parcel' } }, true);
  await command({ op: 'tasks.update', commandId: 'file', input: { ...target(tasks[0]), task: { ...invoice, project: 'Home' } } }, true);
  assert.equal((await post(app.libraryCode, 'command', {
    op: 'tasks.complete', commandId: 'stale', input: target(tasks[0]),
  })).status, 409);
  const replay = await command({ ...a, commandId: receipt.commandId, input: {
    ...input, decision: { task: { link: invoice.link, due: invoice.due, title: invoice.title }, kind: 'createTask' },
  } }, receipt.commandId === 'b');
  assert.deepEqual(replay, receipt);
  assert.equal((await post(app.libraryCode, 'command', { ...a, commandId: receipt.commandId,
    input: { ...input, decision: { kind: 'dismiss' } } })).status, 409);
  assert.equal((await query()).data.tasks[0].project, 'Home');
});

test('editing a deferred local capture retains the decision and replaces the original fields after restart', async (t) => {
  const f = await setup(t);
  await f.command({ op: 'inbox.capture', commandId: 'new', input: { title: 'Receipt', link: 'https://example.invalid/old' } });
  const [note] = (await f.query()).data.captures;
  await f.command({ op: 'inbox.resolve', commandId: 'defer', input: {
    ...target(note), decision: { kind: 'defer', until: '2026-12-26' },
  } });
  const [deferred] = (await f.query(true)).data.captures;
  await f.command({ op: 'inbox.edit', commandId: 'edit', input: {
    ...target(deferred), capture: { title: 'Find receipt' },
  } }, true);
  await f.restart();
  const [edited] = (await f.query()).data.captures;
  assert.equal(edited.title, 'Find receipt');
  assert.equal(edited.deferred, '2026-12-26');
  assert.equal(edited.link, undefined);
  assert.equal(edited.id, note.id);
});

test('fresh evidence guards decisions across missed closures, restarts and purge without keeping source text', async (t) => {
  const f = await setup(t);
  const first = f.store.pair('Desk'), second = f.store.pair('Desk');
  const publish = (grant: typeof first, version: number, title?: string) => {
    const snapshot = { externalId: 'same', lifecycle: title ? 'open' : 'deleted', version, title };
    assert.equal(f.store.submit(grant.sourceId, grant.key, 'records', Buffer.from(JSON.stringify(snapshot))).code, 'recorded');
  };
  publish(first, 1, 'evidence-only-1');
  publish(first, 1, 'evidence-only-1');
  publish(second, 1, 'Other source');
  const before = await f.query();
  const { revision, sourceRevision } = before;
  assert.equal(before.data.captures.length, 2);
  const note = before.data.captures.find((n) => n.title === 'evidence-only-1')!;
  publish(first, 2, 'evidence-only-2');
  const refreshed = await f.post(f.app.libraryCode, 'query', { ...day, revision, sourceRevision });
  assert.equal(refreshed.status, 200);
  const changed = JSON.parse(refreshed.text) as Snapshot;
  assert.equal(changed.revision, revision);
  assert.notEqual(changed.sourceRevision, sourceRevision);
  const create = { commandId: 'opaque-retry-marker', op: 'inbox.resolve', input: {
    ...target(note), source: note.source, decision: { kind: 'createTask', task: { title: 'Pay invoice' } },
  } };
  assert.equal((await f.post(f.app.libraryCode, 'command', create)).status, 409);
  const current = changed.data.captures.find((n) => n.id === note.id)!;
  const file = { ...create, input: { ...create.input, ...target(current), source: current.source } };
  const receipt = await f.command(file);
  publish(first, 3, 'evidence-only-3');
  const oldCode = f.app.libraryCode;
  await f.restart();
  assert.equal((await f.post(oldCode, 'query', day)).status, 401);
  assert.deepEqual(await f.command(file), receipt);
  const review = (await f.query(true)).data.captures.find((n) => n.id === note.id)!;
  assert.equal(review.title, 'evidence-only-3');
  assert.equal(review.review, true);
  assert.equal(review.result?.id, receipt.result.taskId);
  await f.command({ op: 'inbox.resolve', commandId: 'ack', input: {
    ...target(review), source: review.source, decision: { kind: 'dismiss' },
  } }, true);
  assert.ok(!(await f.query()).data.captures.find((n) => n.id === note.id)?.review);
  publish(first, 4);
  publish(first, 5, 'evidence-only-5');
  const reissued = (await f.query()).data.captures.find((n) => n.source?.envelopeId === note.source!.envelopeId)!;
  assert.notEqual(reissued.id, note.id);
  assert.equal(reissued.source?.generation, 4);
  assert.equal(reissued.result, undefined);
  await f.command({ op: 'inbox.resolve', commandId: 'dismiss-new', input: {
    ...target(reissued), source: reissued.source, decision: { kind: 'dismiss' },
  } });
  assert.equal((await f.query()).data.captures.find((n) => n.id === reissued.id)?.result?.kind, 'dismiss');
  publish(first, 6);
  assert.deepEqual((await f.query()).data.captures.map((n) => n.title), ['Other source']);
  f.store.withdraw(first.sourceId, 'purge');
  assert.deepEqual(await f.command(file), receipt);
  assert.deepEqual((await f.query()).data.tasks.map((task) => task.id), [receipt.result.taskId]);
  const bytes = readFileSync(f.file);
  assert.equal(bytes.includes('evidence-only-'), false);
  assert.equal(bytes.includes('opaque-retry-marker'), false);
});

test('Roadmap shares task status without private cues, reflection, daily scheduling or deferral history', async (t) => {
  const { app, query, command, post } = await setup(t);
  const task = { title: 'Pay invoice', week: monday };
  const { taskId } = (await command({ op: 'tasks.create', commandId: 'task', input: { task, today: true } })).result;
  const { captureId } = (await command({ op: 'inbox.capture', commandId: 'capture', input: { title: 'Private original' } })).result;
  const cue = { title: 'Private cue', when: today, taskId };
  const makeCue = { op: 'inbox.resolve', commandId: 'cue', input: {
    id: captureId, revision: 1, decision: { kind: 'makeReminder', reminder: cue },
  } };
  const privateActions = [
    makeCue,
    { op: 'review.record', commandId: 'review', input: { key: 'manual', week: monday, revision: 0, note: 'Private review' } },
    { op: 'routines.save', commandId: 'routine', input: { rule: cleaningRule(monday) } },
    { op: 'day.keepFree', commandId: 'free', input: { date: today, start: 1000, end: 1100 } },
    { op: 'day.place', commandId: 'block', input: { date: today, start: 800, minutes: 20, items: [{ taskId }] } },
  ];
  for (const action of privateActions) {
    await command(action);
    assert.equal((await post(app.roadmapCode, 'command', action)).status, 403);
  }
  const other = await command({ op: 'tasks.create', commandId: 'other', input: { task: { title: 'Parcel' } } }, true);
  const defer = { op: 'tasks.defer', commandId: 'postpone', input: { id: other.result.taskId, revision: 1, until: '2027-01-01' } };
  await command(defer);
  const privateDay = (await query()).data;
  assert.equal(privateDay.tasks[0].today, today);
  assert.deepEqual(privateDay.tasks[1].postponed, [today]);
  assert.equal(privateDay.reminders[0].title, cue.title);
  assert.equal(privateDay.reviews[0].note, 'Private review');
  assert.equal(privateDay.occurrences.length, 0);
  assert.equal(privateDay.blocks[0].started, undefined);
  const plan = (await query(true)).data;
  assert.doesNotMatch(JSON.stringify(plan), /Private|Clean the house|2027-01-01/);
  assert.deepEqual(plan.captures, []);
  for (const list of [plan.reminders, plan.reviews, plan.free, plan.blocks, plan.routines, plan.occurrences])
    assert.deepEqual(list, []);
  assert.equal(plan.tasks[0].today, undefined);
  assert.deepEqual(plan.tasks[1].postponed, []);
  const ref = target(plan.tasks[0]);
  for (const action of [defer,
    { op: 'tasks.update', commandId: 'move', input: { ...ref, task, today: false } },
    { op: 'tasks.create', commandId: 'add', input: { task, today: true } },
    { op: 'inbox.resolve', commandId: 'resolve', input: { id: captureId, revision: 1, decision: { kind: 'createTask', task, today: true } } },
    { op: 'reminders.set', commandId: 'remind', input: cue },
  ]) assert.equal((await post(app.roadmapCode, 'command', action)).status, 403);
  await command({ op: 'tasks.complete', commandId: 'done', input: ref }, true);
  const after = (await query()).data;
  assert.equal(after.tasks[0].done, today);
  assert.ok(after.reminders[0].dismissed);
  assert.ok(after.blocks[0].stopped);
  assert.deepEqual(after.occurrences, []);
  await command({ op: 'day.restore', commandId: 'restore', input: target(after.free[0]) });
  assert.deepEqual((await query()).data.free, []);
});

test('Roadmap review is revisioned, atomic with private bookings and never returns daily commitments', async (t) => {
  const f = await setup(t);
  const task = { title: 'Track parcel', week: monday };
  const { taskId } = (await f.command({ op: 'tasks.create', commandId: 'new', input: { task } })).result;
  const later = '2027-01-06';
  await f.command({ op: 'tasks.defer', commandId: 'later', input: { id: taskId, revision: 1, until: later } });
  await f.command({ op: 'day.place', commandId: 'book', input: { date: later, start: 600, minutes: 15, items: [{ taskId }] } });
  await f.command({ op: 'reminders.set', commandId: 'cue', input: { taskId, title: 'Private cue', when: later } });
  await f.command({ op: 'tasks.update', commandId: 'hold', input: {
    id: taskId, revision: 2, task: { ...task, waiting: 'Confirmation' },
  } }, true);
  // Simulate an older store which saved the hold, but no trustworthy start.
  const db = new DatabaseSync(f.file);
  try {
    db.exec(`UPDATE library_tasks SET data = json_remove(data, '$.waitingSince')`);
  } finally {
    db.close();
  }
  f.advance(24 * 60);
  await f.restart();
  const first = (await f.query(true)).data.tasks[0];
  assert.equal(first.waitingSince, '2026-12-25');
  f.advance(3 * 24 * 60);
  await f.restart();
  const check = { op: 'tasks.review', commandId: 'check', input: { ...target(first), decision: { kind: 'check' } } };
  const checked = await f.command(check, true);
  assert.deepEqual(checked.result, { taskId });
  assert.deepEqual(await f.command(check, true), checked);
  const stale = await f.post(f.app.roadmapCode, 'command', { ...check, commandId: 'stale' });
  assert.equal(stale.status, 409);
  assert.deepEqual(JSON.parse(stale.text).ids, [taskId]);
  const current = (await f.query(true)).data.tasks[0];
  assert.equal(current.triage?.checkedOn, '2026-12-28');
  const archive = { op: 'tasks.review', commandId: 'archive', input: { ...target(current), decision: { kind: 'archive' } } };
  const invalid = { ...archive, input: { ...archive.input, decision: { kind: 'archive', later: today } } };
  assert.equal((await f.post(f.app.roadmapCode, 'command', invalid)).status, 422);
  const receipt = await f.command(archive, true);
  const plan = (await f.query(true)).data;
  const [archived] = plan.tasks;
  assert.equal(archived.archived, '2026-12-28');
  assert.equal(archived.done, undefined);
  assert.equal(archived.waitingSince, first.waitingSince);
  assert.deepEqual(archived.postponed, []);
  assert.doesNotMatch(JSON.stringify([plan, receipt, stale]), /2027-01-06|Private cue/);
  assert.deepEqual(plan.blocks, []);
  const { data } = await f.query();
  assert.ok(data.blocks[0].stopped);
  assert.equal(data.tasks[0].later, later);
  assert.deepEqual(data.tasks[0].postponed, [today]);
  assert.equal(data.reminders[0].dismissed, undefined);
  await f.command({ op: 'tasks.review', commandId: 'restore', input: { ...target(archived), decision: { kind: 'restore' } } }, true);
  await f.restart();
  const restored = (await f.query()).data;
  assert.equal(restored.tasks[0].archived, undefined);
  assert.equal(restored.tasks[0].week, monday);
  assert.equal(restored.tasks[0].later, later);
  assert.deepEqual(restored.blocks, data.blocks);
  assert.deepEqual(restored.reminders, data.reminders);
});

test('a receipt write failure rolls back both the decision and its task, permitting a clean retry', async (t) => {
  const { app, command, query, post, file } = await setup(t);
  await command({ op: 'inbox.capture', commandId: 'note', input: { title: 'Parcel' } });
  const before = await query();
  const fileTask = { op: 'inbox.resolve', commandId: 'file', input: {
    ...target(before.data.captures[0]), decision: { kind: 'createTask', task: { title: 'Return parcel' } },
  } };
  const db = new DatabaseSync(file);
  try {
    db.exec(`CREATE TRIGGER interrupt BEFORE INSERT ON library_receipts BEGIN SELECT RAISE(ABORT, 'private detail'); END`);
    const failed = await post(app.libraryCode, 'command', fileTask);
    assert.equal(failed.status, 503);
    assert.doesNotMatch(failed.text, /private detail/);
    assert.deepEqual(await query(), before);
    db.exec('DROP TRIGGER interrupt');
  } finally {
    db.close();
  }
  const receipt = await command(fileTask);
  assert.deepEqual((await query()).data.tasks.map((task) => task.id), [receipt.result.taskId]);
});
