import assert from 'node:assert/strict';
import test from 'node:test';
import { DecisionError, emptyLibrary, localContext } from '../../common/models/library.ts';
import { recordReview, skippedPrompt, weeklySummary } from '../../common/library/weekly.ts';

const week = '2026-03-02';
const ctx = localContext(new Date(2026, 2, 16, 9));

test('a week reports action dates, not targets, plans, elapsed time or the current repeat title', () => {
  const lib = emptyLibrary();
  lib.tasks.push(
    { id: 'a', revision: 2, title: 'Return parcel', created: week, postponed: [week], later: '2026-03-10' },
    { id: 'b', revision: 2, title: 'Post letter', created: week, postponed: [], done: '2026-03-06' },
    { id: 'c', revision: 1, title: 'Call back', created: week, postponed: [], today: week, due: '2026-03-07' },
    { id: 'd', revision: 2, title: 'Next week', created: week, postponed: [], done: '2026-03-09' },
  );
  const rule = { title: 'Clear table', cadence: 'week' as const, count: 3, interval: 1, anchor: week,
    split: true, minutes: 30, windows: [{ day: 0, start: 600, end: 720 }] };
  lib.routines.push({ ...rule, id: 'r', revision: 2, title: 'Clean kitchen' });
  const occurrence = { routineId: 'r', period: week, revision: 1, minutes: 0, rule };
  lib.occurrences.push(
    { ...occurrence, id: 'one', slot: 1, done: '2026-03-08' },
    { ...occurrence, id: 'two', slot: 2, minutes: 15, moved: '2026-03-08' },
    { ...occurrence, id: 'three', slot: 3, skipped: '2026-03-08' },
  );
  assert.deepEqual(weeklySummary(lib, week, ctx.date).events, [
    { date: '2026-03-08', kind: 'occurrence', title: 'Clear table' },
    { date: '2026-03-06', kind: 'task', title: 'Post letter' },
    { date: week, kind: 'postponed', title: 'Return parcel' },
  ]);
  assert.deepEqual(weeklySummary(lib, week, '2026-03-05').events,
    [{ date: week, kind: 'postponed', title: 'Return parcel' }]);
});

test('only distinct accepted payment errands count across sources; a process decision never settles a bill', () => {
  const lib = emptyLibrary();
  const invoice = { title: 'Pay invoice', id: 'a', created: week, revision: 1, postponed: [] };
  lib.tasks.push(invoice, { ...invoice, title: 'Send invoice', id: 'b' },
    { ...invoice, id: 'old', created: '2025-08-18' }, { ...invoice, id: 'future', created: '2026-03-09' });
  for (const id of ['one', 'two']) {
    lib.captures.push({ id, revision: 1, received: week, title: 'Pay invoice',
      source: { envelopeId: id, generation: 0, version: 1 }, result: { kind: 'task', id: 'a' } });
  }
  lib.reminders.push({ id: 'cue', revision: 1, title: invoice.title, when: week, taskId: 'a' });
  assert.deepEqual(weeklySummary(lib, week, ctx.date).topics.map((t) => t.key), ['manual']);

  lib.tasks.push({ ...invoice, id: 'other', title: 'Pay power bill', created: '2026-02-01' });
  lib.captures.push({ id: 'three', revision: 1, received: '2026-02-01', title: 'Power bill',
    source: { envelopeId: 'three', generation: 0, version: 1 }, result: { kind: 'task', id: 'other' } });
  assert.deepEqual(weeklySummary(lib, week, ctx.date).topics.map((t) => t.key), ['invoices', 'manual']);
  lib.tasks[0].postponed = [week, '2026-03-04'];
  const before = structuredClone(lib);
  const summary = weeklySummary(lib, week, ctx.date);
  assert.deepEqual(summary.topics.map((t) => t.key), ['invoices', 'manual']);
  assert.deepEqual(summary.events.map((event) => event.kind), ['postponed', 'postponed']);
  recordReview(lib, { week, key: 'invoices', revision: 0, note: 'Check whether a saved payee helps' }, ctx);
  assert.deepEqual({ ...lib, reviews: [] }, before);
  assert.equal(weeklySummary(lib, week, ctx.date).topics[0].answer?.note, 'Check whether a saved payee helps');
  assert.deepEqual(weeklySummary(lib, '2026-03-09', ctx.date).topics.map((t) => t.key), ['manual']);
});

test('repeat delays need fresh evidence; skipping one week differs from settling the process', () => {
  const lib = emptyLibrary();
  lib.tasks.push({ id: 'a', revision: 4, created: week, title: 'Return parcel',
    postponed: [week, '2026-03-09', '2026-03-16'] });
  const key = 'task:a';
  assert.deepEqual(weeklySummary(lib, week, ctx.date).topics.map((t) => t.key), ['manual']);
  const next = '2026-03-09';
  assert.deepEqual(weeklySummary(lib, next, ctx.date).topics.map((t) => t.key), [key, 'manual']);
  recordReview(lib, { week: next, key, revision: 0, note: skippedPrompt }, ctx);
  assert.equal(weeklySummary(lib, next, ctx.date).topics[0].answer?.note, skippedPrompt);
  assert.deepEqual(weeklySummary(lib, ctx.date, ctx.date).topics.map((t) => t.key), [key, 'manual']);
  recordReview(lib, { week: next, key, revision: 1, note: 'No change' }, ctx);
  assert.deepEqual(weeklySummary(lib, ctx.date, ctx.date).topics.map((t) => t.key), ['manual']);
});

test('archived work keeps historical actions but cannot prompt or accept a weekly decision', () => {
  const lib = emptyLibrary();
  const invoice = { id: 'a', title: 'Pay invoice', created: week, revision: 2, postponed: [] };
  lib.tasks.push(invoice, { ...invoice, id: 'b', archived: ctx.date, postponed: [week, '2026-03-04'] },
    { ...invoice, id: 'c', title: 'Return parcel', archived: ctx.date, postponed: [week, '2026-03-05'] });
  const { events, topics } = weeklySummary(lib, week, ctx.date);
  assert.deepEqual(topics.map(t => t.key), ['manual']);
  assert.deepEqual(events.map(e => e.kind), ['postponed', 'postponed', 'postponed', 'postponed']);
  assert.throws(() => recordReview(lib, { week, key: 'task:c', note: 'Change collection', revision: 0 }, ctx), DecisionError);
});

test('a quiet week accepts a private note; conflicting edits are scoped to the same week and topic', () => {
  const lib = emptyLibrary();
  const first = { week, key: 'manual', note: '  Keep supplies together  ', revision: 0 };
  recordReview(lib, first, ctx);
  recordReview(lib, { ...first, week: ctx.date, note: 'Shorter route' }, ctx);
  assert.equal(weeklySummary(lib, week, ctx.date).topics[0].answer?.note, 'Keep supplies together');
  const edit = { ...first, revision: 1, note: 'Keep supplies at the door' };
  recordReview(lib, edit, ctx);
  const saved = structuredClone(lib);
  for (const stale of [first, edit]) {
    assert.throws(() => recordReview(lib, { ...stale, note: 'Overwrite' }, ctx), { status: 409 });
  }
  assert.deepEqual(lib, saved);
  assert.equal(lib.reviews[0].revision, 2);
  assert.equal(lib.reviews[1].note, 'Shorter route');
});

test('untrusted review writes fail before creating or editing private data', () => {
  const lib = emptyLibrary();
  const input = { week, key: 'manual', note: 'Consider a shorter route', revision: 0 };
  assert.throws(() => recordReview(lib, input, { ...ctx, client: 'roadmap' }), { status: 403 });
  for (const invalid of [
    { ...input, key: 'task:missing' }, { ...input, key: '' }, { ...input, key: 'manual\u0000' },
    { ...input, week: '2026-03-03' }, { ...input, week: '2026-02-30' }, { ...input, week: '2026-03-23' },
    { ...input, note: '   ' }, { ...input, note: 'a\u0000b' }, { ...input, note: 'a'.repeat(241) },
    { ...input, revision: -1 }, { ...input, revision: 0.5 }, { ...input, taskId: 'unrelated' },
  ]) assert.throws(() => recordReview(lib, invalid, ctx), DecisionError);
  assert.deepEqual(lib, emptyLibrary());
});
