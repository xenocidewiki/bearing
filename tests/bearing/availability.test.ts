import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { busyItems, workWindow } from '../../bearing/planning/availability.ts';
import { googleBusy } from '../../server/integrations/calendar/freebusy.ts';
import { Itinerary } from '../../bearing/planning/itinerary.ts';

const plan = { start: 540, end: 1020, pad: 5 };

test('rejects invalid local dates, non-minute values and windows outside a single day', () => {
  for (const day of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-1-01', '2026-01-01Z']) {
    assert.equal(workWindow(day, plan), undefined);
  }
  for (const change of [
    { start: -1 },
    { start: 540.5 },
    { end: NaN },
    { end: 1441 },
    { end: 540 },
    { end: 500 },
    { pad: -1 },
    { pad: Infinity },
    { pad: 0.5 },
    { pad: 1441 },
  ]) {
    assert.equal(workWindow('2026-12-21', { ...plan, ...change }), undefined);
  }
});

// Keep the runner's zone unchanged, even when tests share a process.
function windows(zone: string, cases: [string, number, number, number][]) {
  const url = new URL('../../bearing/planning/availability.ts', import.meta.url);
  const script = `
    import { workWindow } from ${JSON.stringify(url.href)};
    const windows = ${JSON.stringify(cases)}.map(([day, start, end, pad]) => workWindow(day, { start, end, pad }));
    console.log(JSON.stringify(windows));`;
  return JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '--eval', script], {
      env: { ...process.env, TZ: zone },
      encoding: 'utf8',
    }),
  );
}

test('derives the origin from the work offset, not midnight, on both DST change dates', () => {
  const [spring, fall, ...invalid] = windows('America/New_York', [
    ['2026-03-08', 540, 1020, 5],
    ['2026-11-01', 540, 1020, 5],
    ['2026-03-08', 150, 240, 0], // skipped start
    ['2026-03-08', 60, 240, 0], // valid endpoints but a gap inside
    ['2026-03-08', 180, 300, 5], // padding begins inside the gap
    ['2026-11-01', 0, 90, 0], // repeated end, first occurrence would appear linear
    ['2026-11-01', 90, 180, 0], // repeated start
    ['2026-11-01', 0, 55, 5], // padding reaches the repeated hour
    ['2026-11-01', 0, 180, 0], // spans rollback
  ]);
  assert.deepEqual(spring, {
    origin: Date.UTC(2026, 2, 8, 4),
    from: Date.UTC(2026, 2, 8, 12, 55),
    to: Date.UTC(2026, 2, 8, 21, 5),
  });
  assert.deepEqual(fall, {
    origin: Date.UTC(2026, 10, 1, 5),
    from: Date.UTC(2026, 10, 1, 13, 55),
    to: Date.UTC(2026, 10, 1, 22, 5),
  });
  for (const window of invalid) assert.equal(window, null);
});

test('padding can extend across both midnights in a fractional-offset zone', () => {
  const [window] = windows('Asia/Kathmandu', [['2028-02-29', 0, 1440, 5]]);
  assert.deepEqual(window, {
    origin: Date.UTC(2028, 1, 28, 18, 15),
    from: Date.UTC(2028, 1, 28, 18, 10),
    to: Date.UTC(2028, 1, 29, 18, 20),
  });
});

const timeMin = '2026-12-21T09:00:00.123+05:30';
const timeMax = '2026-12-21T06:00:00.5-02:00';
const from = Date.UTC(2026, 11, 21, 3, 30, 0, 123);
const to = Date.UTC(2026, 11, 21, 8, 0, 0, 500);
const empty = { timeMin, timeMax, calendars: { primary: { busy: [] } } };

test('one complete result replaces the prior union, including when explicitly empty', () => {
  const busy = [
    { start: '2026-12-21T07:00:00Z', end: '2026-12-21T09:00:00Z' },
    { start: '2026-12-21T04:00:00.001Z', end: '2026-12-21T05:00:00Z' },
    { start: '2026-12-21T03:00:00Z', end: '2026-12-21T04:00:00.001Z' },
    { start: '2026-12-21T04:30:00Z', end: '2026-12-21T06:00:00Z' },
    { start: '2026-12-21T01:30:00Z', end: timeMin },
    { start: timeMax, end: '2026-12-21T10:00:00Z' },
  ];
  const response = { timeMin, timeMax, groups: {}, calendars: { 'work@example.org': { busy, errors: [] } } };
  const first = googleBusy(response, from, to);
  assert.deepEqual(first, [
    { start: from, end: Date.UTC(2026, 11, 21, 6) },
    { start: Date.UTC(2026, 11, 21, 7), end: to },
  ]);
  assert.deepEqual(googleBusy(empty, from, to), []);
  assert.deepEqual(googleBusy(response, from, to), first);
});

test('missing, partial, expanded or erroneous results never count as free', () => {
  const primary = { busy: [] };
  for (const reply of [
    null,
    {},
    { timeMin, timeMax },
    { ...empty, timeMin: undefined },
    { ...empty, kind: 'calendar#events' },
    { ...empty, error: {} },
    { ...empty, groups: { team: { calendars: ['primary'] } } },
    { ...empty, groups: [] },
    { ...empty, calendars: {} },
    { ...empty, calendars: [primary] },
    { ...empty, calendars: { '': primary } },
    { ...empty, calendars: { primary, extra: primary } },
    ...[
      null,
      {},
      { busy: null },
      { ...primary, errors: {} },
      { ...primary, errors: [{ reason: 'notFound' }] },
    ].map((calendar) => ({ ...empty, calendars: { primary: calendar } })),
  ]) {
    assert.equal(googleBusy(reply, from, to), undefined);
  }
  for (const delta of [-1, 1]) {
    assert.equal(googleBusy(empty, from + delta, to), undefined);
    assert.equal(googleBusy(empty, from, to + delta), undefined);
  }
});

test('one invalid span invalidates the entire result, even outside coverage', () => {
  const valid = { start: timeMin, end: timeMax };
  for (const start of [
    '2026-02-30T00:00:00Z',
    '2026-12-21T03:30:00',
    '2026-12-20T24:00:00Z',
    '2026-12-21T03:30:00+05:60',
    '2026-12-21T03:30:00.0001Z',
    timeMax,
    '2026-12-21T09:00:00Z',
    null,
  ]) {
    const calendars = { primary: { busy: [valid, { start, end: timeMax }] } };
    assert.equal(googleBusy({ timeMin, timeMax, calendars }, from, to), undefined);
  }
});

test('rounds outward and leaves transition margins and workday clipping to Itinerary', () => {
  const origin = Date.UTC(2026, 11, 21);
  const ranges = [
    { start: origin + 535 * 60_000, end: origin + 538 * 60_000 + 1 },
    { start: origin + 1024 * 60_000 - 1, end: origin + 1025 * 60_000 },
  ];
  const items = busyItems(ranges, origin);
  assert.deepEqual(items[0], {
    id: `gcal:${ranges[0].start}:${ranges[0].end}`,
    title: 'Busy',
    kind: 'meeting',
    start: 535,
    end: 539,
  });
  const { blocks } = Itinerary.layout({ ...plan, items: [] }, items);
  assert.deepEqual(
    blocks.map(({ kind, start, end }) => [kind, start, end]),
    [
      ['pad', 540, 544],
      ['gap', 544, 1018],
      ['pad', 1018, 1020],
    ],
  );
  assert.equal(busyItems([{ start: origin - 1, end: origin }], origin)[0].start, -1);
});
