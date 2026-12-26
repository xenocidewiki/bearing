import test from 'node:test';
import assert from 'node:assert/strict';
import { Effort } from '../../bearing/focus/effort.ts';
const monday = '2026-12-28';
const sunday = '2027-01-03';

test('switch closes exactly one draft; neither drafts nor live timers count as minutes', () => {
  const log = Effort.empty();
  Effort.start(log, monday, 540, 'a', 20);
  Effort.start(log, monday, 550.5, 'b', 5);
  assert.deepEqual(log.running, { day: monday, t: 550.5, project: 'b', goal: 5 });
  assert.deepEqual(Effort.total(log, monday, sunday), {
    a: { minutes: 0, unreviewed: 1, unknown: 0 },
  });
  Effort.stop(log, monday, 550.9, 'done');
  Effort.stop(log, monday, 555, 'done');
  assert.equal(log.running, null);
  assert.deepEqual(log.entries, [
    { day: monday, project: 'a', since: 540, minutes: 11, reason: 'switch', confirmed: false },
  ]);
});

test('uncertain sessions remain pending on the original day, even before rounding', () => {
  const log = Effort.empty();
  for (const [day, end, reason] of [
    [monday, 610, 'recovered'],
    ['2026-12-29', 605, 'done'],
    [monday, 599.9, 'done'],
    [monday, 635.1, 'done'],
    [monday, 635, 'done'],
  ] as const) {
    Effort.start(log, monday, 600, 'a', 20);
    Effort.stop(log, day, end, reason);
  }
  assert.deepEqual(
    log.entries.map((e) => e.minutes),
    [null, null, null, null, 35],
  );
  assert.deepEqual(Effort.total(log, monday, monday), {
    a: { minutes: 0, unreviewed: 5, unknown: 0 },
  });
});

test('review, correction and deletion update inclusive week totals across years', () => {
  const log = Effort.empty();
  for (const day of ['2026-12-27', monday, sunday, '2027-01-04']) {
    Effort.start(log, day, 540, 'a', 10);
    Effort.stop(log, day, 550, 'done');
    Effort.check(log, log.entries.length - 1, 10);
  }
  const week = () => Effort.total(log, monday, sunday).a;
  assert.deepEqual(week(), { minutes: 20, unreviewed: 0, unknown: 0 });
  Effort.check(log, 1, null);
  Effort.check(log, 2, 7);
  assert.deepEqual(week(), { minutes: 7, unreviewed: 0, unknown: 1 });
  Effort.forget(log, 2);
  assert.deepEqual(week(), { minutes: 0, unreviewed: 0, unknown: 1 });
  Effort.check(log, 1, 0);
  assert.deepEqual(week(), { minutes: 0, unreviewed: 0, unknown: 0 });
});
