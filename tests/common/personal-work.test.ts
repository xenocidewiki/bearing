import assert from 'node:assert/strict';
import test from 'node:test';
import type { Envelope } from '../../common/models/record.ts';
import {
  DecisionError, emptyLibrary, target, type Context, type Decision, type Library, type Note, type WorkChange,
} from '../../common/models/library.ts';
import { activeCues, changeWork, cueDue, dateWaits, mergeSource, mergeSources, overdue, pendingNotes, reviewHint, taskEvidence } from '../../common/library/tasks.ts';
import { followUpAge, needsCheck, recommendation } from '../../common/priorities/triage.ts';

const ctx: Context = { date: '2026-12-24', minute: 600, now: new Date('2026-12-24T10:00:00Z'), client: 'bearing' };
const tomorrow = { ...ctx, date: '2026-12-25', now: new Date('2026-12-25T10:00:00Z') };

function rejected(lib: Library, change: unknown, context = ctx) {
  const before = structuredClone(lib);
  assert.throws(() => changeWork(lib, change as WorkChange, context), DecisionError);
  assert.deepEqual(lib, before);
}

function resolve(note: Note, decision: Decision): WorkChange {
  return { op: 'inbox.resolve', input: { ...target(note), source: note.source, decision } };
}

function envelope(id: string, version = 1): Envelope {
  return {
    id, source: 'Intake', received: ctx.now.toISOString(),
    record: {
      externalId: 'invoice-1', lifecycle: 'open', version, title: 'Invoice',
      description: `Revision ${version}`, link: `https://example.org/invoice/${version}`,
      deadline: tomorrow.date, scheduledDate: ctx.date, estimateMinutes: 5, importance: 'high',
    },
    proposal: { externalId: 'invoice-1', version, intent: 'start', issuedAt: ctx.now.toISOString() },
  };
}

test('a quick note can stay open, change and eventually become only a reminder', () => {
  const lib = emptyLibrary();
  const { captureId } = changeWork(lib, { op: 'inbox.capture', input: { title: 'Send receipt' } }, ctx);
  const note = pendingNotes(lib, ctx.date)[0];
  const prior = resolve(note, { kind: 'dismiss' });
  changeWork(lib, { op: 'inbox.edit', input: { ...target(note), capture: { title: 'Find receipt' } } }, ctx);
  rejected(lib, prior);
  changeWork(lib, resolve(note, { kind: 'defer', until: tomorrow.date }), ctx);
  assert.deepEqual(pendingNotes(lib, ctx.date), []);
  assert.equal(pendingNotes(lib, tomorrow.date)[0].title, 'Find receipt');
  const result = changeWork(lib, resolve(note, { kind: 'makeReminder', reminder: { title: note.title, when: tomorrow.date } }), tomorrow);
  assert.equal(result.captureId, captureId);
  assert.equal(result.reminderId, lib.reminders[0].id);
  assert.deepEqual(lib.tasks, []);
  assert.deepEqual(pendingNotes(lib, tomorrow.date), []);
  rejected(lib, resolve(note, { kind: 'createTask', task: { title: note.title } }));
});

test('two senders, one deliberate task; continuous edits change only the evidence', () => {
  const lib = emptyLibrary();
  const a = envelope('first');
  const b = envelope('second');
  mergeSources(lib, [a, b]);
  const [first, second] = pendingNotes(lib, ctx.date);
  assert.equal(lib.tasks.length, 0);
  const accept = resolve(first, { kind: 'createTask', task: { title: 'Pay invoice', due: first.due }, today: true });
  const { taskId } = changeWork(lib, accept, ctx);
  const task = lib.tasks[0];
  assert.equal(task.today, ctx.date);
  assert.equal(task.due, tomorrow.date);
  assert.equal(task.link, undefined);
  assert.equal(task.description, undefined);
  assert.equal(task.minutes, undefined);
  assert.equal(task.checkpoint, undefined);
  assert.deepEqual(lib.blocks, []);
  rejected(lib, accept);
  changeWork(lib, resolve(second, { kind: 'link', taskId: taskId! }), ctx);
  assert.deepEqual(taskEvidence(lib, task.id).map((n) => n.source?.envelopeId), ['first', 'second']);
  const before = structuredClone(task);
  const changed = envelope('first', 3);
  changed.record.deadline = '2027-01-04';
  mergeSources(lib, [changed, b]);
  mergeSources(lib, [changed, b]);
  const [review] = pendingNotes(lib, ctx.date);
  assert.equal(review.id, first.id);
  assert.equal(review.review, true);
  assert.equal(taskEvidence(lib, task.id)[0].link, changed.record.link);
  rejected(lib, resolve(review, { kind: 'createTask', task: { title: 'Pay again' } }));
  rejected(lib, resolve(review, { kind: 'makeReminder', reminder: { title: 'Again', when: tomorrow.date } }));
  changeWork(lib, resolve(review, { kind: 'defer', until: tomorrow.date }), ctx);
  assert.deepEqual(pendingNotes(lib, ctx.date), []);
  changeWork(lib, resolve(pendingNotes(lib, tomorrow.date)[0], { kind: 'dismiss' }), tomorrow);
  mergeSources(lib, [changed, b]);
  assert.deepEqual(pendingNotes(lib, tomorrow.date), []);
  assert.equal(taskEvidence(lib, task.id)[0].description, 'Revision 3');
  assert.deepEqual(lib.tasks, [before]);
});

test('closure, disconnect and missed reissue remove all withdrawn material, not authored work', () => {
  const lib = emptyLibrary();
  const first = mergeSource(lib, envelope('first'))!;
  const second = mergeSource(lib, envelope('second'))!;
  changeWork(lib, resolve(first, { kind: 'createTask', task: { title: 'Check payment', link: 'https://example.org/local' } }), ctx);
  const task = lib.tasks[0];
  changeWork(lib, resolve(second, { kind: 'link', taskId: task.id }), ctx);
  const closed = envelope('first', 2);
  closed.record = { lifecycle: 'completed', version: 2, externalId: 'invoice-1' };
  mergeSource(lib, closed);
  assert.deepEqual(taskEvidence(lib, task.id), [second]);
  const reissued = { ...envelope('second', 4), closedVersion: 3 };
  mergeSources(lib, [closed, reissued]);
  const fresh = pendingNotes(lib, ctx.date)[0];
  assert.notEqual(fresh.id, second.id);
  assert.deepEqual(taskEvidence(lib, task.id), []);
  assert.equal(task.link, 'https://example.org/local');
  assert.equal(task.done, undefined);
  changeWork(lib, resolve(fresh, { kind: 'link', taskId: task.id }), ctx);
  lib.captures.push(second); // Simulate loading an older decision after the current one.
  mergeSources(lib, [reissued]);
  assert.equal(taskEvidence(lib, task.id)[0].id, fresh.id);
  assert.deepEqual(pendingNotes(lib, ctx.date), []);
  mergeSources(lib, []);
  assert.deepEqual(lib.captures, []);
  assert.equal(lib.tasks[0].title, 'Check payment');
});

test('the source precondition is independent of the local decision revision', () => {
  const lib = emptyLibrary();
  const old = mergeSource(lib, envelope('one'))!;
  const current = emptyLibrary();
  const fresh = mergeSource(current, envelope('one', 2))!;
  assert.deepEqual(target(fresh), target(old));
  const decision = { kind: 'dismiss' };
  for (const source of [undefined, old.source, { ...fresh.source, generation: 1 }, { ...fresh.source, envelopeId: 'two' },
    { ...fresh.source, author: true }, null]) {
    rejected(current, { op: 'inbox.resolve', input: { ...target(fresh), source, decision } });
  }
  rejected(current, { op: 'inbox.edit', input: { ...target(fresh), capture: { title: 'Overwrite' } } });
  changeWork(current, resolve(fresh, { kind: 'dismiss' }), ctx);
  const changed = mergeSource(current, envelope('one', 3))!;
  changeWork(current, resolve(changed, { kind: 'createTask', task: { title: 'Check status' } }), ctx);
  assert.equal(current.tasks[0].today, undefined);
  assert.equal(current.tasks[0].due, undefined);
});

test('weekly filing, holds, Today and deferral preserve the last checkpoint and real deadline', () => {
  const lib = emptyLibrary();
  const fields = { title: 'Check status', due: ctx.date, project: 'Bills', week: '2026-12-21' };
  changeWork(lib, { op: 'tasks.create', input: { task: { ...fields, update: { current: 'Sent', next: 'Check', priority: 'low' } } } }, ctx);
  const task = lib.tasks[0];
  assert.equal(task.today, undefined);
  const point = structuredClone(task.checkpoint);
  const roadmap = { ...ctx, client: 'roadmap' as const };
  changeWork(lib, { op: 'tasks.update', input: { ...target(task), task: { ...fields, waiting: 'Confirmation' } } }, roadmap);
  rejected(lib, { op: 'tasks.complete', input: target(task) });
  rejected(lib, { op: 'tasks.update', input: { ...target(task), task: fields, today: true } }, roadmap);
  changeWork(lib, { op: 'tasks.update', input: { ...target(task), task: fields, today: true } }, ctx);
  assert.equal(task.today, ctx.date);
  assert.equal(overdue(task, ctx), false);
  rejected(lib, { op: 'tasks.defer', input: { ...target(task), until: ctx.date } });
  for (const until of [tomorrow.date, '2026-12-26']) changeWork(lib, { op: 'tasks.defer', input: { ...target(task), until } }, ctx);
  assert.equal(task.today, undefined);
  assert.equal(overdue(task, tomorrow), true);
  changeWork(lib, { op: 'tasks.defer', input: { ...target(task), until: '2026-12-27' } }, tomorrow);
  assert.deepEqual(task.postponed, [ctx.date, tomorrow.date]);
  changeWork(lib, { op: 'tasks.update', input: { ...target(task), task: fields, today: true } }, tomorrow);
  assert.equal(task.later, undefined);
  assert.equal(task.today, tomorrow.date);
  assert.deepEqual(task.checkpoint, point);
  changeWork(lib, { op: 'tasks.update', input: { ...target(task), task: { ...fields, update: { current: '', next: '' } }, today: false } }, tomorrow);
  assert.equal(task.today, undefined);
  assert.equal(task.checkpoint, undefined);
  assert.equal(task.due, ctx.date);
  assert.deepEqual(lib.blocks, []);
});

test('an explicit check restarts only the follow-up clock; editing and classifying do not', () => {
  const lib = emptyLibrary();
  const details = { title: 'Trace return', waiting: 'Receipt', week: '2026-12-21' };
  changeWork(lib, { op: 'tasks.create', input: { task: details, today: true } }, ctx);
  const task = lib.tasks[0];
  const early = { op: 'tasks.review', input: { ...target(task), decision: { kind: 'check' } } };
  rejected(lib, early);
  const edited = { ...details, title: 'Trace parcel', waiting: 'Receipt number',
    update: { current: 'Sent', next: 'Call', priority: 'low' as const } };
  changeWork(lib, { op: 'tasks.update', input: { ...target(task), task: edited } }, { ...tomorrow, client: 'roadmap' });
  assert.equal(task.waitingSince, ctx.date);
  assert.equal(needsCheck(task, '2026-12-26'), false);
  const sunday = { ...ctx, date: '2026-12-27', now: new Date('2026-12-27T10:00:00Z') };
  const prior = target(task);
  changeWork(lib, { op: 'tasks.review', input: { ...prior, decision: { kind: 'classify', period: 'week', quadrant: 'drop' } } }, sunday);
  rejected(lib, { op: 'tasks.review', input: { ...prior, decision: { kind: 'archive' } } }, sunday);
  assert.equal(followUpAge(task, sunday.date), 3);
  assert.equal(recommendation(task, sunday.date), 'delegate');
  assert.match(reviewHint(task, sunday.date), /overdue.*3 days.*Suggested: Delegate/);
  changeWork(lib, { op: 'tasks.review', input: { ...target(task), decision: { kind: 'check' } } }, sunday);
  rejected(lib, { op: 'tasks.complete', input: target(task) }, sunday);
  assert.equal(task.waitingSince, ctx.date);
  assert.equal(task.waiting, edited.waiting);
  assert.equal(task.checkpoint?.priority, 'low');
  assert.equal(task.today, ctx.date);
  assert.equal(needsCheck(task, '2026-12-29'), false);
  assert.equal(needsCheck(task, '2026-12-30'), true);
  changeWork(lib, { op: 'tasks.review', input: { ...target(task), decision: { kind: 'classify', period: 'month', quadrant: 'plan' } } }, sunday);
  assert.deepEqual(task.triage, { quadrant: 'plan', week: '2026-12-21', month: '2026-12-01', checkedOn: sunday.date });
  changeWork(lib, { op: 'tasks.update', input: { ...target(task), task: { title: edited.title } } }, sunday);
  assert.equal(task.waitingSince, undefined);
  assert.equal(task.triage?.checkedOn, undefined);
  changeWork(lib, { op: 'tasks.update', input: { ...target(task), task: details } }, sunday);
  assert.equal(task.waitingSince, sunday.date);
  assert.equal(needsCheck(task, sunday.date), false);
});

test('legacy holds start tracking on first observation, not creation or every reload', () => {
  const lib = emptyLibrary();
  lib.tasks.push({ id: 'old', title: 'Call back', waiting: 'Reply', created: '2025-01-15', revision: 3, postponed: [] });
  const [task] = lib.tasks;
  assert.equal(followUpAge(task, ctx.date), undefined);
  dateWaits(lib, ctx.date);
  dateWaits(lib, '2026-12-27');
  assert.equal(followUpAge(task, '2026-12-27'), 3);
});

test('review rejects forged decisions and archive preserves source ownership and private cues', () => {
  const lib = emptyLibrary();
  const first = mergeSource(lib, envelope('one'))!;
  const other = mergeSource(lib, envelope('two'))!;
  changeWork(lib, resolve(first, { kind: 'createTask', task: { title: 'Trace parcel', due: ctx.date }, today: true }), ctx);
  const task = lib.tasks[0];
  const cue = { title: 'Check status', when: ctx.date, taskId: task.id };
  changeWork(lib, { op: 'reminders.set', input: cue }, ctx);
  const saved = structuredClone(task);
  for (const decision of [undefined, null, [], {}, { kind: 'restore' }, { kind: 'check' }, { kind: 'close' },
    { kind: 'archive', done: ctx.date }, { kind: 'check', checkedOn: ctx.date },
    { kind: 'classify', period: 'week', quadrant: 'constructor' }, { kind: 'classify', period: 'week', quadrant: ['do'] },
    { kind: 'classify', period: 'year', quadrant: 'do' }, { kind: 'classify', period: 'week', quadrant: 'do', week: ctx.date }])
    rejected(lib, { op: 'tasks.review', input: { ...target(task), decision } });
  for (const forged of [{ waitingSince: ctx.date }, { archived: ctx.date }, { triage: { quadrant: 'do' } }])
    rejected(lib, { op: 'tasks.update', input: { ...target(task), task: { title: task.title, ...forged } } });
  rejected(lib, { op: 'tasks.review', input: { ...target(task), decision: { kind: 'archive' }, today: false } });
  changeWork(lib, { op: 'tasks.review', input: { ...target(task), decision: { kind: 'archive' } } }, ctx);
  assert.equal(task.archived, ctx.date);
  assert.equal(task.done, undefined);
  assert.equal(overdue(task, tomorrow), false);
  assert.deepEqual(activeCues(lib, ctx, true), []);
  assert.deepEqual(activeCues(lib, ctx, false), []);
  assert.deepEqual(taskEvidence(lib, task.id), [first]);
  rejected(lib, resolve(other, { kind: 'link', taskId: task.id }));
  for (const change of [
    { op: 'tasks.review', input: { ...target(task), decision: { kind: 'archive' } } },
    { op: 'tasks.review', input: { ...target(task), decision: { kind: 'classify', period: 'week', quadrant: 'do' } } },
    { op: 'tasks.complete', input: target(task) }, { op: 'tasks.defer', input: { ...target(task), until: tomorrow.date } },
    { op: 'tasks.update', input: { ...target(task), task: { title: 'Changed' } } },
    { op: 'reminders.set', input: cue }, { op: 'reminders.dismiss', input: target(lib.reminders[0]) },
    { op: 'reminders.snooze', input: { ...target(lib.reminders[0]), when: tomorrow.date } },
  ]) rejected(lib, change);
  const updated = mergeSource(lib, envelope('one', 2))!;
  changeWork(lib, resolve(updated, { kind: 'dismiss' }), ctx);
  changeWork(lib, { op: 'tasks.review', input: { ...target(task), decision: { kind: 'restore' } } }, tomorrow);
  assert.deepEqual(task, { ...saved, revision: saved.revision + 2 });
  assert.deepEqual(activeCues(lib, tomorrow, true), lib.reminders);
  assert.equal(taskEvidence(lib, task.id)[0].description, 'Revision 2');
  changeWork(lib, { op: 'tasks.complete', input: target(task) }, tomorrow);
  rejected(lib, { op: 'tasks.review', input: { ...target(task), decision: { kind: 'archive' } } }, tomorrow);
});

test('date-only and timed cues surface on return; only completion retires every pending linked cue', () => {
  const lib = emptyLibrary();
  const due = '2026-12-24T10:59:59+01:00';
  const { taskId } = changeWork(lib, { op: 'tasks.create', input: { task: { title: 'Pay invoice', due } } }, ctx);
  const task = lib.tasks[0];
  assert.equal(overdue(task, ctx), true);
  const title = 'Check payment';
  for (const input of [{ title, taskId, when: ctx.date }, { title, taskId, when: due, zone: 'Europe/Paris' },
    { title, taskId, when: tomorrow.date }, { title, when: ctx.date }]) {
    changeWork(lib, { op: 'reminders.set', input }, ctx);
  }
  const [today, timed, later, standalone] = lib.reminders;
  assert.deepEqual(lib.reminders.map((cue) => cueDue(cue, ctx)), [true, true, false, true]);
  changeWork(lib, { op: 'reminders.dismiss', input: target(today) }, ctx);
  changeWork(lib, { op: 'reminders.snooze', input: { ...target(timed), when: tomorrow.date } }, ctx);
  assert.equal(timed.zone, undefined);
  assert.equal(task.done, undefined);
  assert.equal(task.due, due);
  assert.equal(cueDue(timed, ctx), false);
  assert.equal(cueDue(timed, tomorrow), true);
  changeWork(lib, { op: 'tasks.complete', input: target(task) }, tomorrow);
  assert.equal(task.done, tomorrow.date);
  assert.equal(overdue(task, tomorrow), false);
  assert.deepEqual([today.revision, timed.revision, later.revision, standalone.revision], [2, 3, 2, 1]);
  rejected(lib, { op: 'reminders.set', input: { title, taskId, when: tomorrow.date } });
  changeWork(lib, { op: 'tasks.reopen', input: target(task) }, tomorrow);
  assert.equal(overdue(task, tomorrow), true);
  assert.deepEqual(lib.reminders.filter((cue) => cueDue(cue, tomorrow)), [standalone]);
  rejected(lib, { op: 'reminders.snooze', input: { ...target(timed), when: '2026-12-27' } });
});

test('invalid or over-specified commands leave even nested decisions untouched', () => {
  const lib = emptyLibrary();
  const title = 'Pay invoice';
  changeWork(lib, { op: 'inbox.capture', input: { title } }, ctx);
  const note = lib.captures[0];
  for (const change of [null, {}, { op: 'tasks.create' }, { op: 'tasks.autofill', input: {} },
    { op: 'inbox.capture', input: { title }, extra: 1 }, { op: 'inbox.edit', input: { ...target(note), capture: null } },
    { op: 'tasks.create', input: { task: { title }, today: 'true' } }, { op: 'tasks.create', input: { task: { title }, done: true } }]) {
    rejected(lib, change);
  }
  for (const task of [null, {}, { title: ' ' }, { title, due: '2026-02-29' }, { title, due: '2026-12-24T24:00:00Z' },
    { title, due: '2026-12-24T12:00' }, { title, week: ctx.date }, { title, minutes: 1.5 }, { title, postponed: [] },
    { title, link: 'javascript:alert(1)' }, { title, link: 'https://name@example.org' }, { title, link: 'https:example.org' },
    { title, update: { current: '', next: 5 } }, { title, update: { current: '', next: '', source: 'roadmap' } }]) {
    rejected(lib, { op: 'inbox.resolve', input: { ...target(note), decision: { kind: 'createTask', task } } });
  }
  for (const decision of [null, {}, { kind: 'do' }, { kind: 'dismiss', taskId: 'fake' }, { kind: 'defer', until: ctx.date },
    { kind: 'link', taskId: 'missing' }, { kind: 'makeReminder', reminder: { title, when: ctx.date, taskId: 'missing' } }]) {
    rejected(lib, { op: 'inbox.resolve', input: { ...target(note), decision } });
  }
  const when = ctx.now.toISOString();
  for (const input of [{ title }, { title, when }, { title, when, zone: 'Imaginary/Place' }, { title, when, zone: '+05:00' },
    { title, when: '2026-13-01' }, { title, when: ctx.date, zone: 'UTC' }, { title, when, zone: 'UTC', notify: true }]) {
    rejected(lib, { op: 'reminders.set', input });
  }
});
