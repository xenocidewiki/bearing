import type { Checkpoint } from './task-update.ts';
import type { ReviewAction, Triage } from '../priorities/triage.ts';

export interface Entry {
  id: string;
  revision: number;
}

export interface Details {
  title: string;
  description?: string;
  link?: string;
  via?: string;
  due?: string; // local YYYY-MM-DD or an instant with offset
  minutes?: number;
  context?: string;
}

export interface SourceRef {
  envelopeId: string;
  generation: number;
  version: number;
}

export interface Note extends Entry, Details {
  received: string;
  source?: SourceRef;
  review?: boolean;
  result?: { kind: 'task' | 'reminder' | 'dismiss'; id?: string };
  deferred?: string;
}

export interface Errand extends Entry, Details {
  created: string;
  today?: string;
  done?: string;
  later?: string;
  postponed: string[];
  project?: string;
  week?: string; // Monday, local date
  waiting?: string;
  waitingSince?: string; // first day observed on hold, not the last edit
  triage?: Triage;
  archived?: string;
  checkpoint?: Checkpoint;
}

export interface Cue extends Entry {
  title: string;
  when: string; // floating local date or ISO instant
  zone?: string;
  taskId?: string;
  dismissed?: string;
}

export interface RoutineFields {
  title: string;
  first?: string;
  minutes: number;
  split: boolean;
  cadence: 'week' | 'day' | 'after';
  interval: number;
  count: number;
  anchor: string;
  windows: { day: number; start: number; end: number }[]; // local weekday, minute range, Sunday = 0
}
export interface Routine extends Entry, RoutineFields { paused?: boolean }
export interface Occurrence extends Entry {
  routineId: string;
  rule: RoutineFields;
  period: string;
  slot: number;
  minutes: number; // confirmed, not elapsed
  moved?: string;
  done?: string;
  skipped?: string;
  next?: string;
}
export type Subject = { taskId: string } | { occurrenceId: string };
export interface SmallBlock extends Entry {
  date: string;
  start: number;
  minutes: number;
  items: Subject[];
  started?: string;
  stopped?: string;
}
export interface FreeTime extends Entry { date: string; start: number; end: number }
export interface ReviewChoice extends Entry { week: string; key: string; note: string }

export interface Library {
  revision: number;
  captures: Note[];
  tasks: Errand[];
  reminders: Cue[];
  routines: Routine[];
  occurrences: Occurrence[];
  blocks: SmallBlock[];
  free: FreeTime[];
  reviews: ReviewChoice[];
}
export function emptyLibrary(): Library {
  return { revision: 0, captures: [], tasks: [], reminders: [], routines: [], occurrences: [], blocks: [], free: [], reviews: [] };
}
export type TaskFields = Details & {
  project?: string;
  week?: string;
  waiting?: string;
  update?: Pick<Checkpoint, 'current' | 'next' | 'priority'>;
};
export type ReminderFields = Pick<Cue, 'title' | 'when' | 'zone' | 'taskId'>;
export type Decision =
  | { kind: 'createTask'; task: TaskFields; today?: boolean }
  | { kind: 'link'; taskId: string }
  | { kind: 'makeReminder'; reminder: ReminderFields }
  | { kind: 'defer'; until: string }
  | { kind: 'dismiss' };
type Target = { id: string; revision: number };
export type WorkChange =
  | { op: 'inbox.capture'; input: Details }
  | { op: 'inbox.edit'; input: Target & { capture: Details } }
  | { op: 'inbox.resolve'; input: Target & { decision: Decision; source?: SourceRef } }
  | { op: 'tasks.create'; input: { task: TaskFields; today?: boolean } }
  | { op: 'tasks.update'; input: Target & { task: TaskFields; today?: boolean } }
  | { op: 'tasks.review'; input: Target & { decision: ReviewAction } }
  | { op: 'tasks.complete' | 'tasks.reopen'; input: Target }
  | { op: 'tasks.defer'; input: Target & { until: string } }
  | { op: 'reminders.set'; input: ReminderFields }
  | { op: 'reminders.snooze'; input: Target & Pick<Cue, 'when' | 'zone'> }
  | { op: 'reminders.dismiss'; input: Target };
export type RoutineChange =
  | { op: 'routines.save'; input: { rule: RoutineFields; target?: Target } }
  | { op: 'routines.pause'; input: Target & { paused: boolean } }
  | { op: 'occurrences.move'; input: Target & { date: string } }
  | { op: 'occurrences.skip'; input: Target & { next?: string } }
  | { op: 'occurrences.progress'; input: Target & { minutes: number } }
  | { op: 'occurrences.complete'; input: Target }
  | { op: 'day.keepFree'; input: { date: string; start: number; end: number } }
  | { op: 'day.restore'; input: Target };
export type Change = WorkChange | RoutineChange
  | { op: 'day.place'; input: { date: string; start: number; minutes: number; items: Subject[]; replace?: Target } }
  | { op: 'day.remove' | 'day.start' | 'day.stop'; input: Target }
  | { op: 'review.record'; input: { week: string; key: string; note: string; revision: number } };
export interface Result { taskId?: string; captureId?: string; reminderId?: string; blockId?: string; routineId?: string }
export interface Context {
  now: Date;
  date: string;
  minute: number;
  client: 'bearing' | 'roadmap';
}
export function target({ id, revision }: Entry) { return { id, revision }; }
export class DecisionError extends Error {
  readonly status: number;
  constructor(message: string, status = 422) { super(message); this.status = status; }
}
export function ensure(ok: unknown, message: string, status = 422): asserts ok {
  if (!ok) throw new DecisionError(message, status);
}
export function existing<T extends Entry>(entries: T[], ref: Target): T {
  const item = entries.find((e) => e.id === ref.id);
  ensure(item && item.revision === ref.revision, 'Changed elsewhere. Review the latest version first.', 409);
  return item;
}
export function dateOf(time: Date): string {
  return `${time.getFullYear()}-${String(time.getMonth() + 1).padStart(2, '0')}-${String(time.getDate()).padStart(2, '0')}`;
}
export function localContext(now: Date, client: Context['client'] = 'bearing'): Context {
  return { now, date: dateOf(now), minute: now.getHours() * 60 + now.getMinutes(), client };
}
export function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function weekday(date: string) { return new Date(`${date}T12:00:00Z`).getUTCDay(); }
export function monday(date: string) { return shiftDay(date, -((weekday(date) + 6) % 7)); }
export function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{3}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) && shiftDay(value, 0) === value;
}
export function safeLink(value: string): boolean {
  if (!URL.canParse(value) || value.length > 1024) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password;
}
export function fields(value: unknown, names: string): asserts value is Record<string, unknown> {
  const allowed = names.split(' ');
  ensure(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every((key) => allowed.includes(key)), 'Unexpected fields.');
}
export function numberIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
export function label(value: unknown, max = 240, multiline = false): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= max && !(multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/).test(value);
}
