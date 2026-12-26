import { ensure, fields, label, numberIn, shiftDay, validDate, weekday } from '../models/library.ts';
import type { Change, Context, Library, Result, ReviewChoice } from '../models/library.ts';

type ReviewInput = Extract<Change, { op: 'review.record' }>['input'];
export const noteLimit = 240;
export const skippedPrompt = 'Skipped this week';

export function recordReview(lib: Library, input: ReviewInput, ctx: Context): Result {
  ensure(ctx.client === 'bearing', 'Weekly review is private to Bearing.', 403);
  fields(input, 'week key note revision');
  const { week, key, note, revision } = input;
  ensure(validDate(week) && weekday(week) === 1 && week <= ctx.date, 'Choose a Monday this week or earlier.');
  ensure(key === 'manual' || key === 'invoices' ||
    (label(key) && key.startsWith('task:') && lib.tasks.some((task) => !task.archived && `task:${task.id}` === key)),
    'Choose a review topic.');
  ensure(label(note, noteLimit), `Write a note of up to ${noteLimit} characters.`);
  ensure(numberIn(revision, 0, Number.MAX_SAFE_INTEGER - 1), 'Invalid note revision.');
  const saved = lib.reviews.find((choice) => choice.week === week && choice.key === key);
  ensure(revision === (saved?.revision ?? 0), 'This note changed elsewhere. Review the latest version first.', 409);
  if (saved) {
    saved.note = note.trim();
    saved.revision++;
  } else {
    lib.reviews.push({ id: `review:${week}:${key}`, week, key, revision: 1, note: note.trim() });
  }
  return {};
}

export interface WeeklyEvent {
  date: string;
  kind: 'task' | 'occurrence' | 'postponed';
  title: string;
}

export interface ReviewTopic {
  key: string;
  title: string;
  evidence?: string;
  answer?: ReviewChoice;
}

// Only explicit payment actions, not reminders, received messages or dates on a calendar.
const payment = /^pay\s+(?:[\p{L}\p{N}'’.&-]+\s+){0,4}(?:invoice|bill)s?\b/iu;

export function weeklySummary(lib: Library, week: string, today: string) {
  const sunday = shiftDay(week, 6);
  const through = sunday < today ? sunday : today;
  const inWeek = (date: string) => date >= week && date <= through;
  // Include prior weeks to see monthly errands, but never prompt on old evidence alone.
  const since = shiftDay(week, -11 * 7);
  const events: WeeklyEvent[] = [];
  const topics: ReviewTopic[] = [];
  const answers = new Map<string, ReviewChoice>();
  const settled = new Set<string>();
  for (const answer of lib.reviews) {
    if (answer.week === week) answers.set(answer.key, answer);
    else if (answer.week < week && answer.note !== skippedPrompt) settled.add(answer.key);
  }
  function topic(key: string, title: string, evidence?: string) {
    const answer = answers.get(key);
    if (answer || key === 'manual' || (evidence && !settled.has(key))) {
      topics.push({ key, title, evidence: answer ? undefined : evidence, answer });
    }
  }

  let paymentTasks = 0;
  let paymentThisWeek = false;
  let repeatedDelay: string | undefined;
  for (const task of lib.tasks) {
    if (task.done && inWeek(task.done)) events.push({ date: task.done, kind: 'task', title: task.title });
    let delays = 0;
    let delayedThisWeek = false;
    for (const date of task.postponed) {
      if (date < since || date > through) continue;
      delays++;
      if (inWeek(date)) {
        delayedThisWeek = true;
        events.push({ date, kind: 'postponed', title: task.title });
      }
    }
    // Keep past events factual without turning archived work into a new prompt.
    if (task.archived) continue;
    const delay = delayedThisWeek && delays >= 2 ? `Postponed on ${delays} days since ${since}.` : undefined;
    const key = `task:${task.id}`;
    // A rename must not hide an existing note. Multiple invoice tasks or delays
    // invite at most one question, never a change to the tasks themselves.
    if (!payment.test(task.title) || answers.has(key)) {
      topic(key, task.title, delay);
      continue;
    }
    if (delays || (task.created >= since && task.created <= through) ||
      (task.done && task.done >= since && task.done <= through)) paymentTasks++;
    if (delayedThisWeek || inWeek(task.created) || (task.done && inWeek(task.done))) paymentThisWeek = true;
    if (delay) repeatedDelay = delay;
  }
  topic('invoices', 'Invoice payments', paymentThisWeek && paymentTasks >= 2
    ? `${paymentTasks} payment tasks added, postponed or finished since ${since}.`
    : repeatedDelay);
  topic('manual', 'Your note');

  for (const occurrence of lib.occurrences) {
    if (!occurrence.done || !inWeek(occurrence.done)) continue;
    events.push({ date: occurrence.done, kind: 'occurrence', title: occurrence.rule.title });
  }
  events.sort((a, b) => b.date.localeCompare(a.date));
  return { events, topics };
}
