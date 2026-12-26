import { dateOf, monday, shiftDay } from '../models/library.ts';
import type { Priority } from '../models/task-update.ts';

export type Period = 'week' | 'month';
export type Quadrant = 'do' | 'plan' | 'delegate' | 'drop';
export type ReviewAction =
  | { kind: 'archive' }
  | { kind: 'restore' }
  | { kind: 'check' }
  | { kind: 'classify'; period: Period; quadrant: Quadrant };
export interface Triage {
  quadrant?: Quadrant;
  week?: string;
  month?: string;
  checkedOn?: string;
}
export interface Reviewable {
  triage?: Triage;
  waiting?: string;
  waitingSince?: string;
  followUp?: { detail: string; since?: string };
  checkpoint?: { priority?: Priority };
  due?: string;
  week?: string;
  done?: string;
  later?: string;
  archived?: string;
}

export const quadrants = {
  do: 'Do first', plan: 'Schedule', delegate: 'Delegate', drop: 'Let go',
} as const;
export function periodStart(period: Period, date: string) {
  return period === 'week' ? monday(date) : date.slice(0, 7) + '-01';
}

// A hold and a reminder can age independently. An explicit check resets the
// review clock, not the underlying wait. No assumed activity for old records.
export function followUpAge(task: Reviewable, today: string) {
  if (task.archived || (task.later && task.later > today)) return;
  const waiting = task.waiting && !task.done ? task.waitingSince : undefined;
  const cue = task.followUp?.since;
  const since = waiting && cue ? (waiting < cue ? waiting : cue) : waiting ?? cue;
  if (!since) return;
  const checked = task.triage?.checkedOn;
  const from = checked && checked > since ? checked : since;
  return Math.max(0, (Date.parse(today) - Date.parse(from)) / 86400000);
}

export function needsCheck(task: Reviewable, today: string) {
  return (followUpAge(task, today) ?? 0) >= 3;
}

export function recommendation(task: Reviewable, today: string): Quadrant {
  const choice = task.triage?.quadrant;
  const important = choice ? choice === 'do' || choice === 'plan' : task.checkpoint?.priority !== 'low';
  const due = task.due && (task.due.length === 10 ? task.due : dateOf(new Date(task.due)));
  const urgent = needsCheck(task, today) || (due && due <= today) || choice === 'do' || choice === 'delegate';
  return important ? (urgent ? 'do' : 'plan') : urgent ? 'delegate' : 'drop';
}

// Compare suggestions only. Never change the user's Main order, bookings or
// saved priority; an overdue wait elevates the check, not the blocked work.
export function reviewRank(task: Reviewable, today: string) {
  const quadrant = recommendation(task, today);
  const order = quadrant === 'do' ? 0 : quadrant === 'plan' ? 2 : quadrant === 'delegate' ? 4 : 6;
  return order + (task.checkpoint?.priority === 'high' ? 0 : 1) - (needsCheck(task, today) ? 1 : 0);
}

export function closingPeriod(today: string): Period | undefined {
  if (shiftDay(today, 3).slice(0, 7) !== today.slice(0, 7)) return 'month';
  if (shiftDay(monday(today), 4) <= today) return 'week';
}
