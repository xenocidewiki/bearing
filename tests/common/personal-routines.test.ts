import assert from 'node:assert/strict';
import test from 'node:test';
import { apply } from '../../common/library/commands.ts';
import {
  DecisionError, emptyLibrary, localContext, target,
  type Change, type Library, type RoutineFields,
} from '../../common/models/library.ts';
import { cleaningRule, nextOccurrence, opportunity } from '../../common/library/routines.ts';

const friday = '2026-03-06';
const saturday = '2026-03-07';
const sunday = '2026-03-08';
const monday = '2026-03-09';
const nextFriday = '2026-03-13';
const allDays = Array.from({ length: 7 }, (_, day) => ({ day, start: 480, end: 1020 }));

function at(date: string, time = '10:00') {
  return localContext(new Date(`${date}T${time}:00`));
}

function setup(override: Partial<RoutineFields> = {}) {
  const lib = emptyLibrary();
  const rule = { ...cleaningRule(friday), ...override };
  apply(lib, { op: 'routines.save', input: { rule } }, at(friday));
  return lib;
}

function reject(lib: Library, change: Change, date = friday) {
  const before = structuredClone(lib);
  assert.throws(() => apply(lib, change, at(date)), DecisionError);
  assert.deepEqual(lib, before);
}

test('a weekend is one local opportunity through a clock change, with no booking or read-side writes', () => {
  const lib = setup();
  const [rule] = lib.routines;
  const saved = structuredClone(lib);
  const first = nextOccurrence(lib, rule, '2026-03-04')!;
  const id = first.occurrence.id;
  assert.deepEqual([first.date, first.start, first.end], [friday, 1080, 1260]);
  assert.equal(nextOccurrence(lib, rule, friday, 1259)?.date, friday);
  assert.equal(nextOccurrence(lib, rule, friday, 1260)?.date, saturday);
  for (const date of [saturday, sunday]) {
    const next = nextOccurrence(lib, rule, date)!;
    assert.deepEqual([next.occurrence.id, next.start, next.end], [id, 540, 1080]);
  }
  assert.equal(opportunity(lib, id, monday)?.eligible, false);
  assert.equal(nextOccurrence(lib, rule, sunday, 1080)?.date, nextFriday);
  assert.deepEqual(lib, saved);
  reject(lib, { op: 'day.place', input: { items: [{ occurrenceId: id }], date: friday, start: 720, minutes: 30 } });
  reject(lib, { op: 'day.place', input: { items: [{ occurrenceId: id }, { taskId: 'missing' }], date: friday, start: 1080, minutes: 30 } });
});

test('keeping an evening free survives a cancelled booking, then restore returns exactly that occasion', () => {
  const lib = setup();
  const [rule] = lib.routines;
  const { id } = nextOccurrence(lib, rule, friday)!.occurrence;
  const input = { items: [{ occurrenceId: id }], date: friday, start: 1080, minutes: 30 };
  apply(lib, { op: 'day.place', input }, at(friday));
  const planned = structuredClone(lib.blocks[0]);
  const hold = { date: friday, start: 1080, end: 1440 };
  apply(lib, { op: 'day.keepFree', input: hold }, at(friday));
  assert.deepEqual(lib.blocks[0], planned);
  reject(lib, { op: 'day.keepFree', input: hold });
  apply(lib, { op: 'day.remove', input: target(planned) }, at(friday));
  assert.equal(nextOccurrence(lib, rule, friday)?.date, saturday);
  assert.equal(opportunity(lib, id, friday)?.eligible, false);
  reject(lib, { op: 'day.place', input });
  const restore = target(lib.free[0]);
  apply(lib, { op: 'day.restore', input: restore }, at(friday));
  reject(lib, { op: 'day.restore', input: restore });
  assert.equal(nextOccurrence(lib, rule, friday)?.occurrence.id, id);
  assert.equal(opportunity(lib, id, friday)?.remaining, 60);
});

test('elapsed bookings are not progress; Saturday’s confirmed minutes carry to Sunday and skipping is not enough', () => {
  const lib = setup();
  const [rule] = lib.routines;
  const { id } = nextOccurrence(lib, rule, saturday)!.occurrence;
  const input = { items: [{ occurrenceId: id }], date: saturday, start: 600, minutes: 20 };
  apply(lib, { op: 'day.place', input }, at(saturday));
  assert.equal(opportunity(lib, id, sunday)?.remaining, 60);
  const progress = { op: 'occurrences.progress', input: { ...target(lib.occurrences[0]), minutes: 20 } } as const;
  apply(lib, progress, at(saturday, '10:20'));
  reject(lib, progress, saturday);
  assert.equal(nextOccurrence(lib, rule, sunday)?.occurrence.id, id);
  assert.equal(opportunity(lib, id, sunday)?.remaining, 40);
  reject(lib, { op: 'day.place', input: { ...input, date: sunday, minutes: 41 } }, sunday);
  apply(lib, { op: 'occurrences.skip', input: target(lib.occurrences[0]) }, at(sunday));
  assert.equal(lib.occurrences[0].minutes, 20);
  assert.equal(lib.occurrences[0].done, undefined);
  const next = nextOccurrence(lib, rule, monday)!;
  assert.equal(next.date, nextFriday);
  assert.equal(next.occurrence.minutes, 0);
  assert.notEqual(next.occurrence.id, id);
});

test('a late enough click closes its original weekend once, never the next slot or the whole series', () => {
  const lib = setup();
  const [rule] = lib.routines;
  const original = target(nextOccurrence(lib, rule, sunday)!.occurrence);
  const next = target(nextOccurrence(lib, rule, monday)!.occurrence);
  apply(lib, { op: 'occurrences.complete', input: original }, at(monday, '00:01'));
  assert.equal(lib.occurrences[0].id, original.id);
  assert.equal(lib.occurrences[0].minutes, 0);
  assert.equal(lib.occurrences[0].done, monday);
  reject(lib, { op: 'occurrences.complete', input: original }, monday);
  reject(lib, { op: 'occurrences.skip', input: target(lib.occurrences[0]) }, monday);
  assert.deepEqual(target(nextOccurrence(lib, rule, monday)!.occurrence), next);
});

test('a daily decision submitted after midnight leaves the new day available', () => {
  const lib = setup({ cadence: 'day', windows: allDays });
  const [rule] = lib.routines;
  const day = nextOccurrence(lib, rule, sunday)!.occurrence;
  apply(lib, { op: 'occurrences.complete', input: target(day) }, at(monday, '00:01'));
  const next = nextOccurrence(lib, rule, monday)!;
  assert.equal(next.date, monday);
  assert.notEqual(next.occurrence.id, day.id);
});

test('a whole job cannot use fragments across kept-free time or claim partial progress', () => {
  const lib = setup({ split: false, windows: [{ day: 5, start: 1080, end: 1200 }] });
  const [rule] = lib.routines;
  const slot = nextOccurrence(lib, rule, friday)!.occurrence;
  reject(lib, { op: 'occurrences.progress', input: { ...target(slot), minutes: 10 } });
  apply(lib, { op: 'day.keepFree', input: { date: friday, start: 1130, end: 1150 } }, at(friday));
  assert.equal(opportunity(lib, slot.id, friday)?.eligible, false);
  assert.equal(nextOccurrence(lib, rule, friday)?.date, nextFriday);
});

test('moving an occasion and editing the series keeps the original exception and its terms across pause/resume', () => {
  const lib = setup();
  const original = target(nextOccurrence(lib, lib.routines[0], friday)!.occurrence);
  reject(lib, { op: 'occurrences.move', input: { ...original, date: monday } });
  apply(lib, { op: 'occurrences.move', input: { ...original, date: sunday } }, at(friday));
  assert.equal(opportunity(lib, original.id, friday)?.eligible, false);
  const updated = { ...cleaningRule(friday), title: 'New rule', minutes: 15, windows: [{ day: 5, start: 1140, end: 1260 }] };
  apply(lib, { op: 'routines.save', input: { target: target(lib.routines[0]), rule: updated } }, at(friday));
  const [series] = lib.routines;
  assert.equal(nextOccurrence(lib, series, friday)?.date, sunday);
  assert.equal(opportunity(lib, original.id, sunday)?.remaining, 60);
  assert.equal(opportunity(lib, original.id, sunday)?.title, 'Clean the house');
  apply(lib, { op: 'routines.pause', input: { ...target(series), paused: true } }, at(friday));
  assert.equal(nextOccurrence(lib, series, saturday), undefined);
  assert.equal(opportunity(lib, original.id, sunday)?.eligible, false);
  reject(lib, { op: 'occurrences.complete', input: target(lib.occurrences[0]) }, sunday);
  apply(lib, { op: 'routines.pause', input: { ...target(series), paused: false } }, at(saturday));
  assert.equal(nextOccurrence(lib, series, saturday)?.occurrence.id, original.id);
  const future = nextOccurrence(lib, series, monday)!;
  assert.deepEqual([future.date, future.start, future.occurrence.rule.title], [nextFriday, 1140, 'New rule']);
});

test('weekly counts use separate slots and require a deliberate second occasion today', () => {
  const lib = setup({ count: 2, interval: 2 });
  const [rule] = lib.routines;
  const first = nextOccurrence(lib, rule, friday)!.occurrence;
  apply(lib, { op: 'occurrences.complete', input: target(first) }, at(friday, '19:00'));
  const later = nextOccurrence(lib, rule, friday)!;
  const explicit = nextOccurrence(lib, rule, friday, 1140, true)!;
  assert.notEqual(first.id, explicit.occurrence.id);
  assert.equal(explicit.date, friday);
  assert.equal(later.date, saturday);
  assert.equal(later.occurrence.id, explicit.occurrence.id);
  apply(lib, { op: 'occurrences.complete', input: target(explicit.occurrence) }, at(friday, '20:00'));
  assert.equal(nextOccurrence(lib, rule, sunday)?.date, '2026-03-20');
});

test('after-completion waits from the real local finish, and skip requires a chosen return without credit', () => {
  const lib = setup({ cadence: 'after', interval: 3, windows: allDays });
  const [rule] = lib.routines;
  const original = nextOccurrence(lib, rule, friday)!.occurrence;
  assert.equal(nextOccurrence(lib, rule, sunday)?.occurrence.id, original.id);
  apply(lib, { op: 'occurrences.complete', input: target(original) }, at(sunday, '23:55'));
  const second = nextOccurrence(lib, rule, monday)!;
  assert.equal(second.date, '2026-03-11');
  assert.equal(opportunity(lib, second.occurrence.id, '2026-03-10')?.eligible, false);
  reject(lib, { op: 'occurrences.skip', input: target(second.occurrence) }, monday);
  reject(lib, { op: 'occurrences.skip', input: { ...target(second.occurrence), next: monday } }, monday);
  apply(lib, { op: 'occurrences.skip', input: { ...target(second.occurrence), next: nextFriday } }, at(second.date));
  assert.equal(lib.occurrences[1].done, undefined);
  const retry = nextOccurrence(lib, rule, second.date)!;
  assert.notEqual(retry.occurrence.id, second.occurrence.id);
  assert.equal(retry.date, nextFriday);
  apply(lib, { op: 'occurrences.complete', input: target(retry.occurrence) }, at('2026-03-14'));
  assert.equal(nextOccurrence(lib, rule, nextFriday)?.date, '2026-03-17');
});

test('skipping the next interval immediately after finishing keeps the chosen date across reload and reorder', () => {
  const lib = setup({ cadence: 'after', interval: 1, windows: allDays });
  const [rule] = lib.routines;
  const first = nextOccurrence(lib, rule, friday)!.occurrence;
  apply(lib, { op: 'occurrences.complete', input: target(first) }, at(friday));
  const next = nextOccurrence(lib, rule, friday)!.occurrence;
  apply(lib, { op: 'occurrences.skip', input: { ...target(next), next: monday } }, at(friday));
  assert.equal(nextOccurrence(lib, rule, saturday)?.date, monday);
  lib.occurrences.reverse();
  const retry = nextOccurrence(lib, rule, saturday)!.occurrence;
  apply(lib, { op: 'occurrences.complete', input: target(retry) }, at(monday));
  assert.equal(nextOccurrence(lib, rule, monday)?.date, '2026-03-10');
});

test('logging all estimated minutes never silently finishes an occurrence or books more time', () => {
  const lib = setup();
  const first = nextOccurrence(lib, lib.routines[0], friday)!.occurrence;
  apply(lib, { op: 'occurrences.progress', input: { ...target(first), minutes: 60 } }, at(friday, '19:00'));
  const entry = lib.occurrences[0];
  assert.equal(opportunity(lib, entry.id, saturday)?.finished, false);
  assert.equal(opportunity(lib, entry.id, saturday)?.remaining, 0);
  reject(lib, { op: 'occurrences.progress', input: { ...target(entry), minutes: 1 } }, saturday);
  reject(lib, { op: 'day.place', input: { date: saturday, start: 600, minutes: 1, items: [{ occurrenceId: entry.id }] } }, saturday);
  apply(lib, { op: 'occurrences.complete', input: target(entry) }, at(saturday));
  assert.equal(entry.done, saturday);
});

test('daily intervals respect selected weekdays; invalid patterns, duplicate windows and stale projections cannot write', () => {
  const lib = setup({ cadence: 'day', interval: 2 });
  const [rule] = lib.routines;
  const original = nextOccurrence(lib, rule, friday)!.occurrence;
  assert.equal(nextOccurrence(lib, rule, saturday)?.date, sunday);
  assert.equal(nextOccurrence(lib, rule, monday)?.date, '2026-03-14');
  const daily: RoutineFields = { ...cleaningRule(friday), cadence: 'day', windows: allDays };
  for (const invalid of [
    { interval: 0 }, { count: 2 }, { windows: [] }, { windows: [allDays[0], allDays[0]] },
    { interval: 7, windows: [allDays[1]] }, { windows: [{ day: 0, start: 800, end: 799 }] },
    { anchor: '2026-02-29' }, { windows: [{ day: 0, start: 0, end: 1441 }] },
  ]) reject(lib, { op: 'routines.save', input: { target: target(rule), rule: { ...daily, ...invalid } } });
  apply(lib, { op: 'routines.save', input: { target: target(rule), rule: daily } }, at(friday));
  assert.equal(nextOccurrence(lib, lib.routines[0], friday)?.occurrence.id, original.id);
  reject(lib, { op: 'occurrences.complete', input: target(original) });
  reject(lib, { op: 'occurrences.complete', input: { ...target(original), id: `${original.id}:extra` } });
});
