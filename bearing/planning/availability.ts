import { midnight, type Busy } from '../../common/models/calendar.ts';
import type { Plan, Meeting } from './itinerary.ts';

const minute = 60_000;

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

export function busyItems(busy: Busy[], origin: number): Meeting[] {
  return busy.map(({ start, end }) => ({
    id: `gcal:${start}:${end}`,
    kind: 'meeting',
    title: 'Busy',
    start: Math.floor((start - origin) / minute),
    end: Math.ceil((end - origin) / minute),
  }));
}
