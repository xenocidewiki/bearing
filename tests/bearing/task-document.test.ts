import assert from 'node:assert/strict';
import test from 'node:test';
import { restoreTaskIds, taskDocument, type TaskDocument } from '../../bearing/projects/task-document.ts';
import { taskUpdate } from '../../common/models/task-update.ts';
import { endDuty, interrupt } from '../../bearing/interruptions/duty.ts';
import { complete, fileTask, park, reorderTask, reopen, startSmall } from '../../bearing/projects/steps.ts';
import { prioritize } from '../../bearing/planning/priorities.ts';
import { fresh, newProject, nextDay, sample, step } from '../../bearing/desk/workspace.ts';

const day = '2026-12-22';

test('a pre-ID save keeps its interruption and assigns distinct durable IDs even for identical tasks', () => {
  const p = newProject('Printer');
  p.steps.push(step('', 'Printer'), step('', 'Printer'));
  const state = fresh(day, p, 540, 1020);
  state.savePoint = { project: p.id, step: p.steps[1].id, at: 575, day };
  const legacy = JSON.parse(JSON.stringify(state));
  delete legacy.projects[0].steps[0].id;
  delete legacy.projects[0].steps[2].id;
  restoreTaskIds(legacy.projects);
  const before = taskDocument(legacy);
  const ids = before.projects[0].tasks.map((item) => item.id);
  assert.equal(new Set(ids).size, 3);
  assert.ok(ids.every(Boolean));
  assert.equal(ids[1], state.savePoint.step);
  const restored = JSON.parse(JSON.stringify(legacy));
  restoreTaskIds(restored.projects);
  assert.deepEqual(taskDocument(restored), before);
});

test('the board follows the same task through reordering, subproject filing, hold, starter and completion', () => {
  const parent = newProject('Index', 'review');
  const child = newProject('Follow-ups');
  child.parentId = parent.id;
  const state = fresh(day, parent, 540, 1020);
  state.projects.push(child);
  const task = parent.steps[0];
  const original = taskDocument(state).projects[0].currentTaskId;
  prioritize(state, task, 'first');
  reorderTask(parent, task, 2);
  assert.equal(taskDocument(state).projects[0].tasks[2].id, original);
  fileTask(state, parent, task, child, 550);
  task.action = 'Ask for feedback';
  child.current = 1;
  state.active = child.id;
  park(state, child, 551, 'Waiting for a reviewer');
  const doc = taskDocument(state);
  assert.equal(doc.activeProjectId, child.id);
  assert.equal(doc.projects[1].parentId, parent.id);
  assert.equal(doc.projects[1].currentTaskId, original);
  assert.ok(!doc.projects[0].tasks.some((item) => item.id === original));
  const row = () => taskDocument(state).projects[1].tasks[1];
  assert.equal(row().status, 'held');
  assert.equal(row().waitingFor, 'Waiting for a reviewer');
  assert.equal(row().mainRank, -1);
  nextDay(state, '2026-12-23');
  assert.equal(row().status, 'held');
  assert.equal(row().mainRank, undefined);
  delete task.waiting;
  startSmall(child);
  complete(state, child, 555);
  assert.equal(row().firstStep?.status, 'done');
  assert.equal(row().status, 'open');
  complete(state, child, 560);
  assert.equal(row().completedOn, '2026-12-23');
  reopen(child, task);
  assert.equal(row().id, original);
  assert.equal(row().completedOn, undefined);
  assert.equal(row().action, 'Ask for feedback');
});

test('an update follows one task through interruption, filing, a new day and reload without refreshing its age', () => {
  const parent = newProject('Rollout');
  const other = newProject('Decisions');
  const task = parent.steps[0];
  const sibling = step('', task.action);
  parent.steps.push(sibling);
  parent.handoffs = { [day]: { now: 'Review in progress', next: 'Publish' } };
  const state = fresh(day, parent, 540, 1020);
  state.projects.push(other);
  const at = '2026-12-22T09:10:00.000Z';
  const update = { current: 'Staging ready', next: 'Check latency', priority: 'high' as const };
  task.checkpoint = taskUpdate(undefined, update, 'bearing', new Date(at));
  sibling.checkpoint = taskUpdate(undefined, { current: '', next: '', priority: 'low' }, 'bearing', new Date(at));
  prioritize(state, task, 'first');
  interrupt(state, 'incident', 555);
  endDuty(state, 565);
  delete state.regroup;
  task.action = 'Verify rollout';
  fileTask(state, parent, task, other, 570);
  nextDay(state, '2026-12-23');

  const saved = JSON.parse(JSON.stringify(state));
  restoreTaskIds(saved.projects);
  const [before, after] = taskDocument(saved).projects;
  assert.equal(before.context?.current, 'Review in progress');
  assert.equal(before.tasks[0].checkpoint?.priority, 'low');
  assert.equal(after.context, undefined);
  assert.equal(after.tasks[1].mainRank, undefined);
  assert.deepEqual(after.tasks[1].checkpoint, { ...update, at, source: 'bearing' });
  assert.equal(after.tasks[1].id, task.id);
  assert.equal(after.tasks[1].action, 'Verify rollout');
  task.checkpoint = taskUpdate(task.checkpoint, { current: '', next: '' }, 'bearing');
  const [remaining, moved] = taskDocument(state).projects;
  assert.equal(moved.tasks[1].checkpoint, undefined);
  assert.deepEqual(remaining.tasks[0].checkpoint, before.tasks[0].checkpoint);
  assert.deepEqual(remaining.context, before.context);
});

test('the last task and the decision to finish its project remain distinct', () => {
  const p = newProject('Follow up');
  const state = fresh(day, p, 540, 1020);
  complete(state, p, 600);
  assert.equal(taskDocument(state).projects[0].status, 'needs-decision');
  delete p.awaitingNext;
  assert.equal(taskDocument(state).projects[0].status, 'finished');
  reopen(p, p.steps[0]);
  assert.equal(taskDocument(state).projects[0].status, 'open');
});

test('local export carries structured context and provenance but never the private workspace or envelopes', () => {
  const state = sample(day);
  const p = state.projects[0];
  p.handoffs![day].earlier = 'private history';
  const task = p.steps[p.current];
  task.text = 'private scratch';
  task.followUp = { kind: 'contact', detail: 'private contact' };
  task.checkpoint = Object.assign(
    { current: 'Draft ready', next: 'Check assumptions', at: '2026-12-22T09:30:00Z' },
    { history: 'private prior update' },
  );
  task.trace = {
    via: 'Desk',
    link: 'https://example.org/private',
    remote: {
      id: 'private receipt',
      source: 'Desk',
      received: '2026-12-22T09:00:00Z',
      record: {
        externalId: 'R-22',
        lifecycle: 'open',
        version: 8,
        title: 'private original',
        description: 'private message',
        deadline: day,
      },
    },
  };
  state.inbox.push({ id: 'tmp', text: 'private idea', shelf: 'inbox' });
  const wire = JSON.stringify(taskDocument(state));
  assert.doesNotMatch(wire, /private|"(selection|scroll|timer|log|reflection|inbox)":/);
  const doc: TaskDocument = JSON.parse(wire);
  assert.equal(doc.projects[0].context?.current, p.handoffs![day].now);
  assert.deepEqual(doc.projects[0].tasks[p.current].checkpoint, {
    current: 'Draft ready', next: 'Check assumptions', at: '2026-12-22T09:30:00Z',
  });
  assert.deepEqual(doc.projects[0].tasks[p.current].source, {
    name: 'Desk',
    externalId: 'R-22',
    revision: 8,
    deadline: day,
  });
});
