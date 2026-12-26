import type { Project } from './workspace.ts';

export interface Handoff {
  now: string;
  next: string;
}

// Keep a distinct old starting note in history, never in an editable field.
// Migrate once so clearing Current state cannot resurrect an earlier note.
export function restoreHandoffs(projects: Project[]) {
  for (const project of projects) {
    // Earlier builds saved a blank reminder just by opening the editor.
    for (const task of project.steps) {
      if (task.followUp && !task.followUp.detail.trim()) delete task.followUp;
    }
    if (!project.handoffs) continue;
    for (const entry of Object.values(project.handoffs)) {
      if (!('start' in entry) || typeof entry.start !== 'string') continue;
      if (!entry.now.trim()) entry.now = entry.start;
      else if (entry.start.trim() && entry.start !== entry.now) entry.earlier = entry.start;
      delete entry.start;
    }
  }
}

// Carry a real observation forward, never a desired outcome. An unedited day
// doesn't create history, and editing a carried value can't rewrite yesterday.
export function handoffFor(p: Project, day: string): Handoff & { date?: string } {
  const log = p.handoffs;
  let date: string | undefined;
  if (log?.[day]) date = day;
  else if (log) {
    for (const key in log) if (key < day && (!date || key > date)) date = key;
  }
  const entry = date && log ? log[date] : undefined;
  return { date, now: entry?.now.trim() ?? '', next: entry?.next.trim() ?? '' };
}

export function updateHandoff(p: Project, day: string, field: keyof Handoff, value: string) {
  const log = (p.handoffs ??= {});
  if (!log[day]) {
    const { now, next } = handoffFor(p, day);
    log[day] = { now, next };
  }
  log[day][field] = value;
}
