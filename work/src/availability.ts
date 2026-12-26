import type { Plan, Meeting } from './itinerary.ts';

export interface Busy {
  start: number;
  end: number;
}

const minute = 60_000;

// Date.parse normalizes some impossible dates (e.g. February 30).
function midnight(day: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  const date = new Date(day);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day) ? date.getTime() : NaN;
}

// Treat the wall fields as UTC to probe offsets on either side of a local
// transition. Exactly one offset must map those fields back to themselves.
function uniqueOffset(wall: number): number | undefined {
  const reach = 36 * 60 * minute;
  const before = new Date(wall - reach).getTimezoneOffset();
  const after = new Date(wall + reach).getTimezoneOffset();
  if (before === after) return before;
  const first = new Date(wall + before * minute).getTimezoneOffset() === before;
  const second = new Date(wall + after * minute).getTimezoneOffset() === after;
  if (first === second) return undefined; // Both: repeated minute. Neither: skipped minute.
  return first ? before : after;
}

export function workWindow(
  day: string,
  { start, end, pad }: Pick<Plan, 'start' | 'end' | 'pad'>,
): { from: number; to: number; origin: number } | undefined {
  if (!Number.isInteger(start) || !Number.isInteger(end) || !Number.isInteger(pad)) return;
  if (start < 0 || start >= end || end > 1440 || pad < 0 || pad > 1440) return;
  const base = midnight(day);
  if (!Number.isFinite(base)) return;
  const first = (start - pad) * minute;
  const last = (end + pad) * minute;
  const offset = uniqueOffset(base + first);
  if (offset === undefined || offset !== uniqueOffset(base + last)) return;
  // The offset at actual midnight can differ from the one during work.
  const origin = base + offset * minute;
  return { from: origin + first, to: origin + last, origin };
}

function instant(value: unknown): number {
  if (typeof value !== 'string') return NaN;
  // Only accept explicit offsets and fractions exactly representable in milliseconds.
  const match =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3}0*)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(
      value,
    );
  return match && Number.isFinite(midnight(match[1])) ? Date.parse(value) : NaN;
}

function result(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !('error' in value) &&
    (!('errors' in value) || (Array.isArray(value.errors) && value.errors.length === 0))
  );
}

export function googleBusy(value: unknown, from: number, to: number): Busy[] | undefined {
  if (!result(value) || ('kind' in value && value.kind !== 'calendar#freeBusy')) return;
  if (from >= to || instant(value.timeMin) !== from || instant(value.timeMax) !== to) return;
  if ('groups' in value && (!result(value.groups) || Object.keys(value.groups).length)) return;
  if (!result(value.calendars)) return;
  // The query names only primary; the single response key may be its canonical ID.
  const ids = Object.keys(value.calendars);
  if (ids.length !== 1 || !ids[0].trim()) return;
  const calendar = value.calendars[ids[0]];
  if (!result(calendar) || !Array.isArray(calendar.busy)) return;

  const spans: Busy[] = [];
  for (const range of calendar.busy) {
    if (!result(range)) return;
    const start = instant(range.start);
    const end = instant(range.end);
    if (!(start < end)) return;
    if (start < to && end > from) spans.push({ start: Math.max(start, from), end: Math.min(end, to) });
  }
  spans.sort((a, b) => a.start - b.start);
  let count = 0;
  for (const span of spans) {
    const last = spans[count - 1];
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else spans[count++] = span;
  }
  spans.length = count;
  return spans;
}

export function busyItems(busy: Busy[], origin: number): Meeting[] {
  return busy.map(({ start, end }) => ({
    id: `gcal:${start}:${end}`,
    kind: 'meeting',
    title: 'Busy',
    start: Math.floor((start - origin) / minute),
    end: Math.ceil((end - origin) / minute),
  }));
}
