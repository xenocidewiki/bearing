import { midnight, type Busy } from '../../../common/models/calendar.ts';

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
