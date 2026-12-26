import assert from 'node:assert/strict';
import test from 'node:test';
import { Itinerary } from '../../bearing/planning/itinerary.ts';
import { apply, isOpen, queue } from '../../common/library/commands.ts';
import { emptyLibrary, localContext, target, type Subject } from '../../common/models/library.ts';
import { noteFor, resolveLocal } from '../../bearing/planning/personal/receiving.ts';
import { blockPrefix, collision, running, showBookings } from '../../bearing/planning/personal/schedule.ts';
import { taskEvidence } from '../../common/library/tasks.ts';
import { reconcile } from '../../bearing/inbox/receipts.ts';
import { boundary, nextDay, sample } from '../../bearing/desk/workspace.ts';
import type { Envelope } from '../../common/models/record.ts';

const date = '2026-12-24';
const at = (m: number) => localContext(new Date(2026,11,24,10,m));
function fixture() {
  const lib = emptyLibrary();
  const items = ['Pay invoice', 'Send receipt', 'Return book'].map((title,i) => {
    const { taskId } = apply(lib, { op: 'tasks.create', input: { task: { title, minutes: i ? 5 : undefined, context: i === 2 ? undefined : 'Home' } } }, at(0));
    return { taskId: taskId! };
  });
  const place = (subjects: Subject[] = items, start = 600) => apply(lib, { op:'day.place', input: { items: subjects, date, start, minutes: 20 } }, at(0));
  return { lib, items, place };
}

test('one block budget, one item done, one linked cue dismissed: stopping never consumes the rest', () => {
  const { lib, place } = fixture();
  const [first, second, third] = lib.tasks;
  place();
  const block = lib.blocks[0];
  assert.equal(running(lib, at(1)), undefined);
  assert.equal(first.minutes, undefined);
  apply(lib, { op:'day.start', input: target(block) }, at(2));
  apply(lib, { op:'reminders.set', input: { title: 'Find the receipt', when: date, taskId: second.id } }, at(2));
  apply(lib, { op:'tasks.complete', input: target(first) }, at(6));
  assert.equal(queue(lib, block).ready[0].task, second);
  assert.equal(running(lib, at(7))?.start, 600);
  assert.equal(isOpen(block, at(20)), false);
  apply(lib, { op:'day.stop', input: target(block) }, at(8));
  apply(lib, { op:'reminders.dismiss', input: target(lib.reminders[0]) }, at(10));
  assert.equal(running(lib, at(10)), undefined);
  assert.equal(lib.blocks.length, 1);
  assert.deepEqual(lib.tasks.filter((t) => !t.done), [second, third]);
  assert.equal(first.done, date);
  assert.throws(() => apply(lib, { op:'day.start', input: target(block) }, at(12)));
});

test('a moved block stays one booking; stale edits, duplicate items, conflicts and incompatible contexts do not displace it', () => {
  const { lib, place, items } = fixture();
  const selection = items.slice(0, 2);
  place(selection);
  const replace = target(lib.blocks[0]);
  const move = { op: 'day.place' as const, input: { replace, date, start: 640, minutes: 18, items: selection.slice().reverse() } };
  apply(lib, move, at(1));
  const saved = structuredClone(lib);
  assert.throws(() => apply(lib, move, at(2)));
  assert.throws(() => place(selection, 680));
  assert.throws(() => place([items[2]], 635));
  assert.throws(() => place([items[2], items[2]]));
  assert.throws(() => apply(lib, { op:'day.start', input: target(lib.blocks[0]) }, at(38)));
  assert.deepEqual(lib, saved);
  assert.equal(lib.blocks.length, 1);
  assert.equal(queue(lib, lib.blocks[0]).ready[0].task?.title, 'Send receipt');
  apply(lib, { op:'day.remove', input: target(lib.blocks[0]) }, at(38));
  lib.tasks[2].context = 'Library';
  assert.throws(() => place(), /context/);
  assert.equal(lib.blocks.length, 0);
  assert.deepEqual(lib.tasks.map((t) => t.done), [undefined, undefined, undefined]);
});

test('waiting or deferred tasks cannot silently run; closing the last item never restarts the block on reopening', () => {
  const { lib, place, items } = fixture();
  const [one,two] = lib.tasks;
  place(items.slice(0,2));
  const block = lib.blocks[0];
  apply(lib, { op:'tasks.update', input: { ...target(one), task: { title: one.title, waiting: 'Confirmation' } } }, at(1));
  assert.equal(queue(lib, block).ready[0].task, two);
  apply(lib, { op:'tasks.defer', input: { ...target(two), until: '2026-12-26' } }, at(2));
  assert.throws(() => apply(lib, { op:'day.start', input: target(block) }, at(2)));
  apply(lib, { op:'tasks.update', input: { ...target(one), task: { title: one.title } } }, at(3));
  apply(lib, { op:'day.start', input: target(block) }, at(3));
  apply(lib, { op:'tasks.complete', input: target(one) }, at(4));
  apply(lib, { op:'tasks.reopen', input: target(one) }, at(5));
  assert.equal(running(lib, at(5)), undefined);
  assert.equal(two.later, '2026-12-26');
});

test('archive releases only its own place in a running queue and restore never rejoins it', () => {
  const { lib, items, place } = fixture();
  const [first, second, third] = lib.tasks;
  place();
  const [block] = lib.blocks;
  apply(lib, { op: 'day.start', input: target(block) }, at(0));
  const stale = target(block);
  apply(lib, { op: 'tasks.review', input: { ...target(second), decision: { kind: 'archive' } } }, at(1));
  assert.throws(() => apply(lib, { op: 'day.stop', input: stale }, at(2)), { status: 409 });
  assert.throws(() => place([items[1]], 640), { status: 409 });
  assert.deepEqual(block.items, [items[0], items[2]]);
  assert.equal(running(lib, at(2)), block);
  apply(lib, { op: 'tasks.review', input: { ...target(second), decision: { kind: 'restore' } } }, at(3));
  assert.deepEqual(queue(lib, block).ready.map(item => item.task), [first, third]);
  apply(lib, { op: 'tasks.complete', input: target(first) }, at(4));
  apply(lib, { op: 'tasks.review', input: { ...target(third), decision: { kind: 'archive' } } }, at(5));
  assert.equal(isOpen(block, at(5)), false);
  apply(lib, { op: 'tasks.review', input: { ...target(third), decision: { kind: 'restore' } } }, at(6));
  assert.equal(running(lib, at(6)), undefined);
  assert.equal(third.done, undefined);
  place([items[2]], 607);
});

test('lifting a hold cannot start or resume that task inside a live booking', () => {
  const { lib, place, items } = fixture();
  const [one, two] = lib.tasks;
  place(items.slice(0, 2));
  const [block] = lib.blocks;
  apply(lib, { op: 'tasks.update', input: { ...target(one), task: { title: one.title, waiting: 'Reply' } } }, at(0));
  apply(lib, { op: 'day.start', input: target(block) }, at(1));
  apply(lib, { op: 'tasks.update', input: { ...target(one), task: { title: one.title } } }, at(2));
  assert.deepEqual(queue(lib, block).ready.map(item => item.task), [two]);
  apply(lib, { op: 'tasks.update', input: { ...target(two), task: { title: two.title, waiting: 'Reply' } } }, at(3));
  apply(lib, { op: 'tasks.update', input: { ...target(two), task: { title: two.title } } }, at(4));
  assert.equal(running(lib, at(4)), undefined);
  assert.equal(one.done, undefined);
  assert.equal(two.done, undefined);
});

test('an arriving meeting wins on the time map and never moves a personal booking or writes back a busy interval', () => {
  const { lib, place } = fixture();
  place();
  const plan = { start: 540, end: 800, pad: 5, items: [] };
  const booked = showBookings(Itinerary.layout(plan), lib, date);
  assert.deepEqual(booked.blocks.map((b) => [b.kind, b.start, b.end]), [['gap',540,600], ['work',600,620], ['gap',620,800]]);
  assert.equal(booked.blocks[1].ids[0], blockPrefix + lib.blocks[0].id);
  assert.equal(boundary(booked.blocks, 595).until, 600);
  assert.equal(boundary(booked.blocks, 601).until, 601);
  assert.equal(boundary(Itinerary.layout(plan).blocks, 595).until, 800);
  const changed = showBookings(Itinerary.layout(plan, [{ id: '1', kind: 'meeting', title: 'Private', start: 596, end: 630 }]), lib, date);
  assert.equal(changed.blocks.some((b) => b.kind === 'work'), false);
  assert.equal(collision(changed.blocks, lib, at(0), date,600,20, lib.blocks[0].id), 'Calendar busy');
  assert.equal(lib.blocks[0].start, 600);
  assert.deepEqual(plan.items, []);
  assert.equal(JSON.stringify(lib).includes('Private'), false);
});

test('a local sender invoice is filed once; changed evidence requires review, withdrawal drops its text, and a reissue is undecided', () => {
  const state = sample(date);
  const source: Envelope = { id: 'invoice', source: 'Receipts', received: at(0).now.toISOString(), record: {
    externalId: 'R-1', lifecycle: 'open', title: 'Pay invoice', version: 1, deadline: '2026-12-31', link: 'https://example.org/receipt' } };
  reconcile(state, [source]);
  const capture = state.inbox[0];
  const lib = state.personal = emptyLibrary();
  const note = noteFor(lib, capture);
  const create = { kind:'createTask' as const, task: { title: note.title, due: note.due }, today: true };
  const { taskId } = resolveLocal(state, capture, note, create, at(1));
  assert.equal(reconcile(state, [source]), 0);
  assert.equal(taskEvidence(lib, taskId!)[0].link, source.record.link);
  const revision = { ...source, record: { ...source.record, version:2, deadline:'2027-01-01' } };
  reconcile(state, [revision]);
  const changed = state.inbox[0];
  const updated = noteFor(lib, changed);
  assert.ok(updated.review);
  assert.throws(() => resolveLocal(state, changed, updated, create, at(2)));
  resolveLocal(state, changed, updated, { kind:'dismiss' }, at(2));
  assert.equal(reconcile(state, [revision]),0);
  reconcile(state, []);
  assert.equal(taskEvidence(lib, taskId!).length,0);
  assert.equal(lib.tasks[0].due, '2026-12-31');
  nextDay(state,'2026-12-25');
  assert.equal(state.personal?.tasks[0].id, taskId);
  assert.equal(reconcile(state, [{...source,closedVersion:3,record:{...source.record,version:4}}]),1);
  assert.equal(lib.tasks.length,1);
});
