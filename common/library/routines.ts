import {
  ensure, existing, fields, label, monday, numberIn, shiftDay, validDate, weekday,
  type Context, type Entry, type Library, type Occurrence, type Result, type Routine, type RoutineChange, type RoutineFields,
} from '../models/library.ts';

export function cleaningRule(anchor: string): RoutineFields {
  return {
    title: 'Clean the house', first: 'Clear the kitchen counter', minutes: 60, split: true,
    cadence: 'week', interval: 1, count: 1, anchor,
    windows: [{ day: 5, start: 1080, end: 1260 }, { day: 6, start: 540, end: 1080 }, { day: 0, start: 540, end: 1080 }],
  };
}

function checkRule(rule: RoutineFields) {
  fields(rule, 'title first minutes split cadence interval count anchor windows');
  ensure(label(rule.title), 'Give the repeat a name (up to 240 characters).');
  ensure(rule.first === undefined || label(rule.first), 'Keep the first move to 240 characters.');
  ensure(numberIn(rule.minutes, 1, 1440) && typeof rule.split === 'boolean', 'Choose 1–1440 minutes and whether to split the work.');
  ensure(rule.cadence === 'week' || rule.cadence === 'day' || rule.cadence === 'after', 'Choose a repeat pattern.');
  ensure(validDate(rule.anchor) && numberIn(rule.interval, 1, 365), 'Choose a start date and an interval from 1 to 365.');
  ensure(numberIn(rule.count, 1, rule.cadence === 'week' ? 7 : 1), 'Choose 1–7 occasions per week, or one for a daily interval.');
  ensure(Array.isArray(rule.windows) && numberIn(rule.windows.length, 1, 7), 'Choose at least one local day and time.');
  const days = new Set<number>();
  for (const window of rule.windows) {
    fields(window, 'day start end');
    const { day, start, end } = window;
    ensure(numberIn(day, 0, 6) && !days.has(day), 'Choose one window per weekday.');
    ensure(numberIn(start, 0, 1439) && numberIn(end, start + 1, 1440), 'Each window must end later on the same day.');
    ensure(rule.split || end - start >= rule.minutes, 'Choose longer windows or allow splitting.');
    days.add(day);
  }
  ensure(rule.cadence !== 'day' || rule.interval % 7 !== 0 || days.has(weekday(rule.anchor)), 'Include the start weekday or change the interval.');
}

// Calendar ordinals, not elapsed hours between local midnights.
function distance(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86400000;
}

function afterPeriod(lib: Library, id: string) {
  // This chain has one open link. A retry refers to the chosen return date,
  // never to a fictitious completion. Fixed repeats don't advance the chain.
  let latest = '';
  let period = 'initial';
  for (const entry of lib.occurrences) {
    if (entry.routineId !== id || entry.rule.cadence !== 'after') continue;
    // Someone can finish and skip a future occasion in the same sitting.
    // Chosen return dates advance the chain, even when decision dates tie.
    const boundary = entry.done ?? entry.next;
    if (!boundary || boundary < latest || (boundary === latest && !entry.done)) continue;
    latest = boundary;
    period = entry.done ? `done-${entry.done}` : `retry-${entry.next}`;
  }
  return period;
}

function make(rule: Routine, period: string, slot: number): Occurrence {
  // Rule edits replace the entire record, including its windows. Capture the
  // terms once so an individual move or a placement survives a series edit.
  const { id, revision, paused: _, ...snapshot } = rule;
  return { id: `${id}:${period}:${slot}`, revision, routineId: id, period, slot, rule: snapshot, minutes: 0 };
}

function resolve(lib: Library, id: string) {
  const saved = lib.occurrences.find((o) => o.id === id);
  const [owner, period, index] = id.split(':');
  const rule = lib.routines.find((r) => r.id === owner);
  if (!rule) return;
  if (saved) return { rule, entry: saved, saved: true };
  const slot = Number(index);
  if (!numberIn(slot, 1, rule.count) || `${owner}:${period}:${slot}` !== id) return;
  if (rule.cadence === 'after') {
    if (period !== afterPeriod(lib, owner)) return;
  } else {
    const weekly = rule.cadence === 'week';
    const date = period.slice(1);
    if (period[0] !== (weekly ? 'w' : 'd') || !validDate(date)) return;
    const days = distance(weekly ? monday(rule.anchor) : rule.anchor, date);
    if (days < 0 || days % (rule.interval * (weekly ? 7 : 1))) return;
    if (!weekly && !windowOn(rule, date)) return;
    if (weekly && !rule.windows.some((w) => shiftDay(date, (w.day + 6) % 7) >= rule.anchor)) return;
  }
  return { rule, entry: make(rule, period, slot), saved: false };
}

function windowOn(rule: RoutineFields, date: string) {
  const day = weekday(date);
  return rule.windows.find((w) => w.day === day);
}

function dates({ moved, rule, period }: Occurrence) {
  if (moved) return { first: moved, last: rule.cadence === 'after' ? undefined : moved };
  if (rule.cadence === 'after') {
    if (period === 'initial') return { first: rule.anchor };
    const next = period.startsWith('done-') ? shiftDay(period.slice(5), rule.interval) : period.slice(6);
    return { first: next > rule.anchor ? next : rule.anchor };
  }
  const start = period.slice(1);
  return { first: start > rule.anchor ? start : rule.anchor, last: rule.cadence === 'week' ? shiftDay(start, 6) : start };
}

// Find one uninterrupted suggestion. The plan may still use any other part
// of the chosen window; the writer checks the exact requested range again.
function available(lib: Library, date: string, start: number, end: number, needed: number) {
  while (start < end) {
    let stop = end;
    let resume = start;
    for (const free of lib.free) {
      if (free.date !== date || free.end <= start || free.start >= stop) continue;
      stop = free.start;
      resume = free.end;
    }
    if (stop - start >= needed) return { start, end: stop };
    if (stop === end) break;
    start = resume;
  }
}

export function opportunity(lib: Library, id: string, date: string) {
  const match = resolve(lib, id);
  if (!match) return;
  const { rule: series, entry } = match;
  const { rule, revision, minutes, moved } = entry;
  const { first, last } = dates(entry);
  const window = date >= first && (!last || date <= last) ? windowOn(rule, date) : undefined;
  const remaining = Math.max(0, rule.minutes - minutes);
  const finished = !!(entry.done || entry.skipped);
  return {
    title: rule.title, first: rule.first, remaining, revision, finished, moved, split: rule.split, occurrence: entry,
    start: window?.start ?? 0, end: window?.end ?? 0,
    eligible: !!window && !finished && !series.paused && remaining > 0 &&
      !!available(lib, date, window.start, window.end, rule.split ? 1 : remaining),
  };
}

/** Only called after the whole placement has been validated. */
export function materialize(lib: Library, id: string, date: string): void {
  if (lib.occurrences.some((o) => o.id === id)) return;
  const projected = opportunity(lib, id, date);
  ensure(projected?.eligible, 'This occasion has changed.', 409);
  projected.occurrence.revision++;
  lib.occurrences.push(projected.occurrence);
}

export interface Suggestion { occurrence: Occurrence; date: string; start: number; end: number }

/** One next occasion, never a backlog. Jump directly to the relevant period. */
export function nextOccurrence(lib: Library, rule: Routine, from: string, minute = 0, another = false): Suggestion | undefined {
  if (rule.paused) return;
  const entries = new Map<string, Occurrence>();
  const used = new Set<string>();
  const booked = new Set<string>();
  for (const entry of lib.occurrences) {
    if (entry.routineId !== rule.id) continue;
    entries.set(entry.id, entry);
    const decision = entry.done ?? entry.skipped;
    if (decision && decision >= from) {
      // A late click belongs to its original period, not today's fresh slot.
      const { first, last } = dates(entry);
      if (first <= decision && (!last || decision <= last)) used.add(decision);
    }
  }
  for (const block of lib.blocks) {
    if (block.stopped || block.date < from || (block.date === from && block.start + block.minutes <= minute)) continue;
    for (const item of block.items) {
      if (!('occurrenceId' in item)) continue;
      const entry = entries.get(item.occurrenceId);
      if (!entry || entry.done || entry.skipped) continue;
      const { first, last } = dates(entry);
      if (block.date < first || (last && block.date > last)) continue;
      used.add(block.date);
      booked.add(entry.id);
    }
  }
  let best: Suggestion | undefined;
  function consider(occurrence: Occurrence) {
    const { first, last } = dates(occurrence);
    const remaining = occurrence.rule.minutes - occurrence.minutes;
    const needed = occurrence.rule.split ? 1 : remaining;
    for (let date = first > from ? first : from; date[0] !== '+' && (!last || date <= last); date = shiftDay(date, 1)) {
      if (best && (date > best.date || (date === best.date && (!occurrence.moved || best.occurrence.moved)))) return;
      if (used.has(date) && !(another && date === from)) continue;
      const window = windowOn(occurrence.rule, date);
      if (!window) continue;
      const start = date === from ? Math.max(minute, window.start) : window.start;
      const range = available(lib, date, start, window.end, needed);
      if (!range) continue;
      best = { occurrence, date, ...range };
      return;
    }
  }
  for (const entry of entries.values()) {
    if (!entry.done && !entry.skipped && !booked.has(entry.id)) consider(entry);
  }
  if (rule.cadence === 'after') {
    const open = make(rule, afterPeriod(lib, rule.id), 1);
    if (!entries.has(open.id)) consider(open);
    return best;
  }
  const weekly = rule.cadence === 'week';
  const anchor = weekly ? monday(rule.anchor) : rule.anchor;
  const stride = rule.interval * (weekly ? 7 : 1);
  const offset = Math.max(0, Math.floor(distance(anchor, from) / stride) * stride);
  for (let date = shiftDay(anchor, offset); date[0] !== '+' && (!best || date < best.date); date = shiftDay(date, stride)) {
    if (!weekly && !windowOn(rule, date)) continue;
    const period = (weekly ? 'w' : 'd') + date;
    for (let slot = 1; slot <= rule.count; slot++) {
      if (entries.has(`${rule.id}:${period}:${slot}`)) continue;
      consider(make(rule, period, slot));
      break; // The other unused slots share this window.
    }
  }
  return best;
}

function checkTarget(ref: Entry) {
  ensure(label(ref.id, 100) && numberIn(ref.revision, 1, Number.MAX_SAFE_INTEGER), 'Choose a current record.');
}

export function changeRoutine(lib: Library, change: RoutineChange, ctx: Context): Result {
  const { input } = change;
  switch (change.op) {
    case 'routines.save': {
      fields(input, 'rule target');
      const { rule, target } = change.input;
      checkRule(rule);
      if (target !== undefined) {
        fields(target, 'id revision');
        checkTarget(target);
      }
      const prior = target && existing(lib.routines, target);
      const saved: Routine = {
        ...rule, title: rule.title.trim(), windows: rule.windows.map((w) => ({ ...w })),
        id: prior?.id ?? crypto.randomUUID(), revision: (prior?.revision ?? 0) + 1,
      };
      if (rule.first) saved.first = rule.first.trim();
      if (prior?.paused) saved.paused = true;
      if (prior) lib.routines[lib.routines.indexOf(prior)] = saved;
      else lib.routines.push(saved);
      return { routineId: saved.id };
    }
    case 'routines.pause': {
      fields(input, 'id revision paused');
      checkTarget(change.input);
      const rule = existing(lib.routines, change.input);
      ensure(typeof change.input.paused === 'boolean' && !!rule.paused !== change.input.paused, 'Choose pause or resume.');
      rule.paused = change.input.paused;
      rule.revision++;
      return { routineId: rule.id };
    }
    case 'day.keepFree': {
      fields(input, 'date start end');
      const { date, start, end } = change.input;
      ensure(validDate(date) && date >= ctx.date && numberIn(start, 0, 1439) && numberIn(end, start + 1, 1440), 'Choose a local time range today or later.');
      ensure(date !== ctx.date || end > ctx.minute, 'This time has already passed.');
      ensure(!lib.free.some((f) => f.date === date && start < f.end && f.start < end), 'Some of this time is already kept free.', 409);
      lib.free.push({ id: crypto.randomUUID(), revision: 1, date, start, end });
      return {};
    }
    case 'day.restore': {
      fields(input, 'id revision');
      checkTarget(change.input);
      const free = existing(lib.free, change.input);
      lib.free.splice(lib.free.indexOf(free), 1);
      return {};
    }
    case 'occurrences.move':
    case 'occurrences.skip':
    case 'occurrences.progress':
    case 'occurrences.complete': {
      const extra = { 'occurrences.move': 'date', 'occurrences.skip': 'next', 'occurrences.progress': 'minutes', 'occurrences.complete': '' }[change.op];
      fields(input, `id revision ${extra}`.trim());
      checkTarget(change.input);
      const match = resolve(lib, change.input.id);
      ensure(match && match.entry.revision === change.input.revision, 'This occasion has changed. Review it first.', 409);
      const { entry, rule, saved } = match;
      ensure(!entry.done && !entry.skipped, 'This occasion is already closed.', 409);
      ensure(!rule.paused, 'Resume this repeat first.', 409);
      const { first } = dates(entry);
      switch (change.op) {
        case 'occurrences.move': {
          const { date } = change.input;
          ensure(validDate(date) && date >= ctx.date && windowOn(entry.rule, date), 'Choose today or a later day with a window for this occasion.');
          ensure(entry.rule.cadence !== 'after' || date >= first, 'Choose a date at or after the start of this interval.');
          entry.moved = date;
          break;
        }
        case 'occurrences.skip': {
          const { next } = change.input;
          if (entry.rule.cadence === 'after') {
            ensure(validDate(next) && next > ctx.date && next > first && windowOn(entry.rule, next), 'Choose a later return date on an allowed weekday.');
            entry.next = next;
          } else ensure(next === undefined, 'The next occasion follows the fixed pattern.');
          entry.skipped = ctx.date;
          break;
        }
        case 'occurrences.progress': {
          ensure(first <= ctx.date, 'This occasion has not started yet.');
          ensure(entry.rule.split, 'This repeat is not split into parts.');
          const { minutes } = change.input;
          ensure(numberIn(minutes, 1, entry.rule.minutes - entry.minutes), 'Enter confirmed minutes up to the remaining estimate.');
          entry.minutes += minutes;
          break;
        }
        case 'occurrences.complete':
          ensure(first <= ctx.date, 'This occasion has not started yet.');
          entry.done = ctx.date;
          break;
      }
      entry.revision++;
      if (!saved) lib.occurrences.push(entry);
      return { routineId: rule.id };
    }
    default:
      ensure(false, 'Unknown repeat action.');
  }
}
