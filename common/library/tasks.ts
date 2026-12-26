import type { Envelope } from '../models/record.ts';
import { taskUpdate } from '../models/task-update.ts';
import { followUpAge, needsCheck, periodStart, quadrants, recommendation, type ReviewAction } from '../priorities/triage.ts';
import {
  DecisionError, ensure, existing, fields, label, numberIn, safeLink, validDate, weekday,
  type Context, type Cue, type Decision, type Details, type Entry, type Errand, type Library,
  type Note, type ReminderFields, type Result, type SourceRef, type TaskFields, type WorkChange,
} from '../models/library.ts';

// The store supplies one current, validated envelope per sender record. Only the
// decision survives in the library; never overlay old text on a new snapshot.
function fromEnvelope(item: Envelope, previous?: Note): Note {
  const { id: envelopeId, record, closedVersion: generation = 0 } = item;
  const prior = previous?.source?.generation === generation ? previous : undefined;
  const changed = prior && prior.source!.version !== record.version;
  return {
    id: prior?.id ?? `source:${envelopeId}:${generation}`,
    revision: prior ? prior.revision + (changed ? 1 : 0) : 1,
    source: { envelopeId, generation, version: record.version },
    received: item.received, via: item.source, title: record.title!,
    description: record.description, link: record.link, minutes: record.estimateMinutes,
    due: record.deadline ?? record.dueAt, context: record.context,
    result: prior?.result, review: changed || prior?.review,
    deferred: changed ? undefined : prior?.deferred,
  };
}

/** Attach a single local receipt without withdrawing any unrelated envelopes. */
export function mergeSource(lib: Library, envelope: Envelope): Note | undefined {
  const index = lib.captures.findIndex((n) => n.source?.envelopeId === envelope.id);
  if (envelope.record.lifecycle !== 'open') {
    if (index !== -1) lib.captures.splice(index, 1);
    return;
  }
  const note = fromEnvelope(envelope, lib.captures[index]);
  if (index === -1) lib.captures.push(note);
  else lib.captures[index] = note;
  return note;
}

/** Rehydrate against the full inbox. Missing, withdrawn and superseded sources detach. */
export function mergeSources(lib: Library, envelopes: Envelope[]): void {
  const previous = new Map<string, Note>();
  const captures: Note[] = [];
  for (const note of lib.captures) {
    if (!note.source) {
      captures.push(note);
      continue;
    }
    // The store can retain decisions for more than one generation in either order.
    const { envelopeId, generation } = note.source;
    const latest = previous.get(envelopeId);
    if (!latest || generation > latest.source!.generation) previous.set(envelopeId, note);
  }
  for (const envelope of envelopes) {
    if (envelope.record.lifecycle === 'open') captures.push(fromEnvelope(envelope, previous.get(envelope.id)));
  }
  lib.captures = captures;
}

export function taskEvidence(lib: Library, id: string): Note[] {
  return lib.captures.filter(({ result }) => result?.kind === 'task' && result.id === id);
}

export function pendingNotes(lib: Library, date: string): Note[] {
  return lib.captures.filter((n) => (!n.result || n.review) && (!n.deferred || n.deferred <= date));
}

export function cueDue(cue: Cue, ctx: Context): boolean {
  if (cue.dismissed) return false;
  return cue.when.length === 10 ? cue.when <= ctx.date : Date.parse(cue.when) <= ctx.now.getTime();
}

// Archiving pauses the display of private cues, not their dates or disposition.
export function activeCues(lib: Library, ctx: Context, due: boolean) {
  if (!lib.reminders.length) return [];
  const archived = new Set<string>();
  for (const task of lib.tasks) if (task.archived) archived.add(task.id);
  return lib.reminders.filter((cue) => !cue.dismissed && (!cue.taskId || !archived.has(cue.taskId)) && cueDue(cue, ctx) === due);
}

// A legacy hold has no reliable start. Begin tracking on first observation.
export function dateWaits(lib: Library, today: string) {
  for (const task of lib.tasks) if (task.waiting && !task.waitingSince) task.waitingSince = today;
}

export function reviewHint(task: Errand, today: string): string {
  if (task.done || task.archived) return '';
  const choice = task.triage?.quadrant;
  const matrix = choice ? `Matrix: ${quadrants[choice]}` : '';
  if (!task.waiting) return matrix;
  const checked = task.triage?.checkedOn;
  const wait = needsCheck(task, today)
    ? `Follow-up overdue · ${followUpAge(task, today)} days ${checked ? 'since check' : 'tracked'} · Suggested: ${quadrants[recommendation(task, today)]}`
    : checked ? `Checked ${checked}` : task.waitingSince ? `Tracking since ${task.waitingSince}` : 'Wait start unknown';
  return matrix ? `${wait} · ${matrix}` : wait;
}

export function overdue(task: Errand, ctx: Context): boolean {
  if (!task.due || task.done || task.archived) return false;
  return task.due.length === 10 ? task.due < ctx.date : Date.parse(task.due) < ctx.now.getTime();
}

function instant(value: unknown): value is string {
  return typeof value === 'string' && validDate(value.slice(0, 10)) && !value.endsWith('-00:00') &&
    /^.{10}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value);
}

function zoneName(zone: unknown): boolean {
  if (!label(zone, 100) || !/^[a-z]/i.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function timing({ when, zone }: Pick<Cue, 'when' | 'zone'>) {
  if (validDate(when)) ensure(zone === undefined, 'A date-only reminder does not need a time zone.');
  else ensure(instant(when) && zoneName(zone), 'Choose a real date or a time with a time zone.');
}

function details(input: Details, task = false): Details {
  const names = 'title description link via due minutes context';
  fields(input, task ? `${names} project week waiting update` : names);
  const { title, description, link, via, due, minutes, context } = input;
  ensure(label(title), 'Enter a title of up to 240 characters.');
  ensure(description === undefined || label(description, 2000, true), 'Use up to 2,000 characters for the description.');
  ensure(link === undefined || (label(link, 1024) && /^https:\/\/[^/\s\\][^\s\\]*$/i.test(link) && safeLink(link)),
    'Use a complete HTTPS link without a username or password.');
  ensure(via === undefined || label(via, 120), 'Use a short source name.');
  ensure(context === undefined || label(context, 120), 'Use a context of up to 120 characters.');
  ensure(due === undefined || validDate(due) || instant(due), 'Enter a real due date or a time with an offset.');
  ensure(minutes === undefined || numberIn(minutes, 1, 10080), 'Enter a whole number of minutes from 1 to 10,080.');
  return { title: title.trim(), description: description?.trim(), link, via: via?.trim(), due, minutes, context: context?.trim() };
}

function taskValues(input: TaskFields, ctx: Context, prior?: Errand) {
  const data = details(input, true);
  const { project, week, waiting, update } = input;
  ensure(project === undefined || label(project), 'Use a project name of up to 240 characters.');
  ensure(week === undefined || (validDate(week) && weekday(week) === 1), 'Choose a week starting on Monday.');
  ensure(waiting === undefined || label(waiting), 'Use a short reason for waiting.');
  let checkpoint = prior?.checkpoint;
  if (update !== undefined) {
    fields(update, 'current next priority');
    const { current, next, priority } = update;
    ensure((current === '' || label(current, 2000, true)) && (next === '' || label(next, 2000, true)),
      'Use up to 2,000 characters each for current and next.');
    ensure(priority === undefined || priority === 'high' || priority === 'normal' || priority === 'low', 'Unknown priority.');
    checkpoint = taskUpdate(checkpoint, update, ctx.client, ctx.now);
  }
  const waitingSince = waiting ? prior?.waitingSince ?? ctx.date : undefined;
  return { ...data, project: project?.trim(), week, waiting: waiting?.trim(), waitingSince, checkpoint };
}

function checkToday(today: boolean | undefined, ctx: Context, editing = false) {
  if (today === undefined) return;
  ensure(typeof today === 'boolean', 'Choose whether to put this on Today.');
  ensure(ctx.client === 'bearing' || (!today && !editing), 'Choose Today in Bearing.', 403);
}

function createTask(lib: Library, input: TaskFields, today: boolean | undefined, ctx: Context): string {
  checkToday(today, ctx);
  const values = taskValues(input, ctx);
  const id = crypto.randomUUID();
  lib.tasks.push({ id, revision: 1, ...values, created: ctx.date, postponed: [], today: today ? ctx.date : undefined });
  return id;
}

function active(task: Errand) {
  ensure(!task.archived, 'Restore this task before making changes.', 409);
  return task;
}

function review(task: Errand, decision: ReviewAction, ctx: Context): Result {
  fields(decision, decision?.kind === 'classify' ? 'kind period quadrant' : 'kind');
  if (decision.kind === 'restore') {
    ensure(task.archived, 'This task is not archived.', 409);
    delete task.archived;
  } else {
    active(task);
    ensure(!task.done, 'Only open tasks can be reviewed.', 409);
    switch (decision.kind) {
      case 'archive':
        task.archived = ctx.date;
        break;
      case 'check': {
        // A private deferral must not be discoverable through a Roadmap write.
        const { waiting, waitingSince, triage } = task;
        ensure(needsCheck(ctx.client === 'roadmap' ? { waiting, waitingSince, triage } : task, ctx.date),
          'No follow-up is due for this task.', 409);
        task.triage ??= {};
        task.triage.checkedOn = ctx.date;
        break;
      }
      case 'classify': {
        const { period, quadrant } = decision;
        ensure(period === 'week' || period === 'month', 'Choose a week or month.');
        ensure(typeof quadrant === 'string' && Object.hasOwn(quadrants, quadrant), 'Choose a matrix quadrant.');
        task.triage ??= {};
        task.triage.quadrant = quadrant;
        task.triage[period] = periodStart(period, ctx.date);
        break;
      }
      default: throw new DecisionError('Unknown review action.');
    }
  }
  task.revision++;
  return { taskId: task.id };
}

function linkedTask(lib: Library, id: string): Errand {
  ensure(label(id), 'Choose a task.');
  const task = lib.tasks.find((t) => t.id === id);
  ensure(task, 'That task is no longer available.', 409);
  return active(task);
}

function setReminder(lib: Library, input: ReminderFields): string {
  fields(input, 'title when zone taskId');
  ensure(label(input.title), 'Enter a reminder of up to 240 characters.');
  timing(input);
  if (input.taskId !== undefined) ensure(!linkedTask(lib, input.taskId).done, 'That task is already finished.', 409);
  const id = crypto.randomUUID();
  lib.reminders.push({ id, revision: 1, ...input, title: input.title.trim() });
  return id;
}

function retire(cue: Cue, ctx: Context) {
  cue.dismissed = ctx.now.toISOString();
  cue.revision++;
}

function checked<T extends Entry>(entries: T[], input: Entry, names = ''): T {
  fields(input, `id revision${names ? ` ${names}` : ''}`);
  ensure(label(input.id) && numberIn(input.revision, 1, Number.MAX_SAFE_INTEGER), 'Choose a current item.');
  return existing(entries, input);
}

function checkSource(note: Note, ref?: SourceRef) {
  if (ref !== undefined) {
    fields(ref, 'envelopeId generation version');
    ensure(label(ref.envelopeId) && numberIn(ref.generation, 0, Number.MAX_SAFE_INTEGER) &&
      numberIn(ref.version, 1, Number.MAX_SAFE_INTEGER), 'Invalid source reference.');
  }
  const current = note.source;
  ensure(current ? ref && ref.envelopeId === current.envelopeId && ref.generation === current.generation &&
    ref.version === current.version : ref === undefined, 'The source changed. Review it first.', 409);
}

function resolve(lib: Library, note: Note, decision: Decision, ctx: Context): Result {
  ensure(!note.result || note.review, 'Already decided. Review the latest version first.', 409);
  ensure(decision && typeof decision === 'object', 'Choose an inbox action.');
  const result: Result = { captureId: note.id };
  const filed = note.result && note.result.kind !== 'dismiss';
  switch (decision.kind) {
    case 'createTask':
      fields(decision, 'kind task today');
      ensure(!filed, 'Already filed. Review the existing decision instead.', 409);
      // Only explicit task fields become personal work. Source links stay on the note.
      result.taskId = createTask(lib, decision.task, decision.today, ctx);
      note.result = { kind: 'task', id: result.taskId };
      break;
    case 'link':
      fields(decision, 'kind taskId');
      ensure(!filed || (note.result?.kind === 'task' && note.result.id === decision.taskId), 'Already linked elsewhere.', 409);
      result.taskId = linkedTask(lib, decision.taskId).id;
      note.result = { kind: 'task', id: result.taskId };
      break;
    case 'makeReminder':
      fields(decision, 'kind reminder');
      ensure(!filed, 'Already filed. Review the existing decision instead.', 409);
      result.reminderId = setReminder(lib, decision.reminder);
      note.result = { kind: 'reminder', id: result.reminderId };
      break;
    case 'defer':
      fields(decision, 'kind until');
      ensure(validDate(decision.until) && decision.until > ctx.date, 'Choose tomorrow or a later date.');
      note.deferred = decision.until;
      note.revision++;
      return result;
    case 'dismiss':
      fields(decision, 'kind');
      // Dismissing a change acknowledges it; it never undoes the original work.
      note.result ??= { kind: 'dismiss' };
      break;
    default: throw new DecisionError('Unknown inbox action.');
  }
  delete note.deferred;
  delete note.review;
  note.revision++;
  return result;
}

export function changeWork(lib: Library, change: WorkChange, ctx: Context): Result {
  fields(change, 'op input');
  switch (change.op) {
    case 'inbox.capture': {
      const values = details(change.input);
      const id = crypto.randomUUID();
      lib.captures.unshift({ id, revision: 1, received: ctx.now.toISOString(), ...values });
      return { captureId: id };
    }
    case 'inbox.edit': {
      const note = checked(lib.captures, change.input, 'capture');
      ensure(!note.source && !note.result, 'Only an undecided local note can be edited.', 409);
      Object.assign(note, details(change.input.capture));
      note.revision++;
      return { captureId: note.id };
    }
    case 'inbox.resolve': {
      const note = checked(lib.captures, change.input, 'decision source');
      checkSource(note, change.input.source);
      return resolve(lib, note, change.input.decision, ctx);
    }
    case 'tasks.create': {
      fields(change.input, 'task today');
      return { taskId: createTask(lib, change.input.task, change.input.today, ctx) };
    }
    case 'tasks.review':
      return review(checked(lib.tasks, change.input, 'decision'), change.input.decision, ctx);
    case 'tasks.update': {
      const task = active(checked(lib.tasks, change.input, 'task today'));
      const { today } = change.input;
      checkToday(today, ctx, true);
      Object.assign(task, taskValues(change.input.task, ctx, task));
      if (!task.waiting && task.triage?.checkedOn) {
        if (task.triage.quadrant) delete task.triage.checkedOn;
        else delete task.triage;
      }
      if (today) {
        task.today = ctx.date;
        delete task.later;
      } else if (today === false) delete task.today;
      task.revision++;
      return { taskId: task.id };
    }
    case 'tasks.complete':
    case 'tasks.reopen': {
      const task = active(checked(lib.tasks, change.input));
      if (change.op === 'tasks.complete') {
        ensure(!task.done && !task.waiting, 'Finish only open work that is no longer waiting.', 409);
        task.done = ctx.date;
        delete task.later;
        for (const cue of lib.reminders) if (cue.taskId === task.id && !cue.dismissed) retire(cue, ctx);
      } else {
        ensure(task.done, 'That task is already open.', 409);
        delete task.done;
      }
      task.revision++;
      return { taskId: task.id };
    }
    case 'tasks.defer': {
      ensure(ctx.client === 'bearing', 'Choose a later day in Bearing.', 403);
      const task = active(checked(lib.tasks, change.input, 'until'));
      const { until } = change.input;
      ensure(!task.done, 'That task is already finished.', 409);
      ensure(validDate(until) && until > ctx.date, 'Choose tomorrow or a later date.');
      ensure(until !== task.later, 'Already put aside until that date.', 409);
      task.later = until;
      delete task.today;
      if (!task.postponed.includes(ctx.date)) task.postponed.push(ctx.date);
      task.revision++;
      return { taskId: task.id };
    }
    case 'reminders.set': return { reminderId: setReminder(lib, change.input) };
    case 'reminders.dismiss':
    case 'reminders.snooze': {
      const cue = checked(lib.reminders, change.input, change.op === 'reminders.snooze' ? 'when zone' : '');
      ensure(!cue.dismissed, 'That reminder is no longer active.', 409);
      if (cue.taskId) linkedTask(lib, cue.taskId);
      if (change.op === 'reminders.dismiss') retire(cue, ctx);
      else {
        timing(change.input);
        const { when, zone } = change.input;
        ensure(when.length === 10 ? when > ctx.date : Date.parse(when) > ctx.now.getTime(), 'Choose a future date or time.');
        cue.when = when;
        cue.zone = zone;
        cue.revision++;
      }
      return { reminderId: cue.id };
    }
    default: throw new DecisionError('Unknown personal action.');
  }
}
