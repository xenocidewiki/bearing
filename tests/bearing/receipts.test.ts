import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptCapture, acceptTask, reconcile, restoreCapture, suggestedAction } from '../../bearing/inbox/receipts.ts';
import type { Envelope } from '../../common/models/record.ts';
import { sample } from '../../bearing/desk/workspace.ts';
import { startRound } from '../../bearing/focus/pomodoro.ts';
const today = '2026-12-21';
const submission: Envelope = {
  id: 'abc',
  source: 'Editorial assistant',
  received: '2026-12-21T09:00:00Z',
  record: {
    externalId: 'R-8',
    version: 1,
    lifecycle: 'open',
    title: 'Review brief',
    description: 'Compare the two options',
    link: 'https://example.org/8',
  },
  proposal: {
    externalId: 'R-8',
    version: 1,
    issuedAt: '2026-12-21T09:00:00Z',
    intent: 'suggest',
    action: 'Check line 7',
  },
};
test('delivery updates evidence only; repeat, changed and closed snapshots cannot steer active work', () => {
  const state = sample(today);
  startRound(state, 540);
  const initial = state.active,
    start = state.log.running;
  const booked = structuredClone(state.plan);
  assert.equal(reconcile(state, [submission]), 1);
  const item = state.inbox[0];
  assert.equal(reconcile(state, [submission]), 0);
  assert.equal(state.inbox[0], item);
  assert.equal(item.trace?.link, submission.record.link);
  const project = acceptCapture(state, item);
  project.title = 'My own title';
  project.steps[0].text = 'Personal draft.';
  assert.equal(
    reconcile(state, [
      {
        ...submission,
        record: { ...submission.record, version: 2, title: 'New title', description: 'New details' },
      },
    ]),
    0,
  );
  assert.equal(project.trace?.description, 'New details');
  assert.equal(project.title, 'My own title');
  reconcile(state, [{ ...submission, record: { externalId: 'R-8', version: 3, lifecycle: 'deleted' } }]);
  assert.equal(project.trace, undefined);
  assert.equal(project.steps[0].text, 'Personal draft.');
  restoreCapture(state, item);
  assert.equal(
    state.inbox.some((c) => c.trace?.remote?.id === 'abc'),
    false,
  );
  assert.equal(state.active, initial);
  assert.equal(state.log.running, start);
  assert.deepEqual(state.plan, booked);
});
test('a later snapshot invalidates a preview, keeps the shelf, and does not merge by title', () => {
  const state = sample(today);
  const other = { ...submission, id: 'other', source: 'Other tool' };
  reconcile(state, [submission, other]);
  const old = state.inbox[0];
  old.shelf = 'later';
  reconcile(state, [
    { ...submission, record: { ...submission.record, version: 2, title: 'Corrected' } },
    other,
  ]);
  assert.equal(state.inbox.includes(old), false);
  assert.equal(state.inbox[0].shelf, 'later');
  assert.equal(state.inbox[0].text, 'Corrected');
  assert.equal(state.inbox[1].text, 'Review brief');
  reconcile(state, []);
  assert.deepEqual(
    state.inbox.map((i) => i.id),
    ['ask', 'idea'],
  );
});
test('a terminal transition between reads sends reopened work back to the inbox once', () => {
  const state = sample(today);
  reconcile(state, [submission]);
  const old = state.inbox[0];
  const original = acceptCapture(state, old);
  const reopened = {
    ...submission,
    closedVersion: 2,
    record: { ...submission.record, version: 4, title: 'Reopened' },
  };
  assert.equal(reconcile(state, [reopened]), 1);
  assert.equal(original.trace, undefined);
  restoreCapture(state, old);
  assert.deepEqual(
    state.inbox.filter((c) => c.trace?.remote).map((c) => c.text),
    ['Reopened'],
  );
  const resumed = acceptCapture(state, state.inbox[0]);
  assert.notEqual(original.id, resumed.id);
  assert.equal(reconcile(state, [reopened]), 0);
  assert.equal(resumed.trace?.remote?.record.version, 4);
});

test('filing a local capture appends to the chosen subproject without taking over a round', () => {
  const state = sample(today);
  const [active, child] = state.projects;
  child.parentId = active.id;
  const capture = state.inbox[0];
  capture.origin = active.id;
  const current = child.steps[child.current];
  current.text = 'Unfinished notes';
  const draft = structuredClone(current);
  startRound(state, 540);
  const running = state.log.running;
  const plan = structuredClone(state.plan);
  const task = acceptTask(state, capture, child, 'Send the handover');
  assert.ok(task);
  assert.equal(child.steps.at(-1), task);
  assert.equal(task.action, 'Send the handover');
  assert.deepEqual(task.trace, capture.trace);
  assert.equal(child.trace, undefined);
  assert.equal(task.rank, undefined);
  assert.deepEqual(child.steps[child.current], draft);
  assert.equal(state.active, active.id);
  assert.equal(state.log.running, running);
  assert.deepEqual(state.plan, plan);
  assert.equal(acceptTask(state, capture, active, 'Duplicate'), undefined);
  restoreCapture(state, capture);
  assert.deepEqual(
    state.inbox.map((item) => item.id),
    ['idea'],
  );
});

test('task evidence follows the specific task across edits and reordering, independently of project evidence', () => {
  const state = sample(today);
  const parent = { ...submission, id: 'project', source: 'Other tool' };
  reconcile(state, [parent, submission]);
  const project = acceptCapture(state, state.inbox[0]);
  const stale = state.inbox[0];
  const update = {
    ...submission,
    record: { ...submission.record, version: 2, title: 'Revised brief' },
  };
  reconcile(state, [parent, update]);
  assert.equal(acceptTask(state, stale, project, stale.text), undefined);
  const capture = state.inbox[0];
  const task = acceptTask(state, capture, project, 'My wording');
  assert.ok(task);
  task.text = 'Local work';
  task.done = today;
  project.steps.reverse();
  const changed = {
    ...update,
    record: { ...update.record, version: 3, description: 'Latest instructions' },
  };
  assert.equal(reconcile(state, [changed, parent]), 0);
  assert.equal(task.trace?.description, 'Latest instructions');
  assert.equal(task.trace?.remote?.record.title, 'Revised brief');
  assert.equal(project.trace?.remote?.id, 'project');
  assert.equal(project.steps[1].trace, undefined);
  assert.equal(task.action, 'My wording');
  assert.equal(task.done, today);
  assert.equal(reconcile(state, [parent]), 0);
  assert.equal(task.trace, undefined);
  assert.equal(task.text, 'Local work');
  assert.equal(project.trace?.remote?.id, 'project');
  restoreCapture(state, capture);
  assert.equal(
    state.inbox.some((item) => item.trace?.remote),
    false,
  );
});

test('a closed and reissued task becomes one new capture, never a revision of the old task', () => {
  const state = sample(today);
  const project = state.projects[0];
  reconcile(state, [submission]);
  const old = state.inbox[0];
  const task = acceptTask(state, old, project, 'Keep this action');
  assert.ok(task);
  const reopened = {
    ...submission,
    closedVersion: 2,
    record: { ...submission.record, version: 3, title: 'Do it again' },
  };
  assert.equal(reconcile(state, [reopened]), 1);
  assert.equal(task.trace, undefined);
  assert.equal(task.action, 'Keep this action');
  restoreCapture(state, old);
  assert.equal(reconcile(state, [reopened]), 0);
  assert.deepEqual(
    state.inbox.filter((c) => c.trace?.remote).map((c) => c.text),
    ['Do it again'],
  );
  const next = acceptTask(state, state.inbox[0], project, 'Another pass');
  assert.ok(next);
  assert.equal(reconcile(state, [reopened]), 0);
  assert.equal(next.trace?.remote?.record.version, 3);
  assert.equal(task.trace, undefined);
  reconcile(state, [{ ...reopened, record: { externalId: 'R-8', version: 4, lifecycle: 'completed' } }]);
  assert.equal(next.trace, undefined);
  assert.equal(next.action, 'Another pass');
});

test('undoing a booking restores one receipt for the existing project, not a new task', () => {
  const state = sample(today);
  reconcile(state, [submission]);
  const booked = state.inbox[0];
  const project = acceptCapture(state, booked);
  project.title = 'Local project name';
  const revised = {
    ...submission,
    record: { ...submission.record, version: 2, title: 'Updated brief' },
  };
  reconcile(state, [revised]);
  restoreCapture(state, booked);
  restoreCapture(state, booked);
  assert.deepEqual(
    state.inbox.filter((c) => c.trace?.remote).map((c) => c.text),
    ['Updated brief'],
  );
  reconcile(state, [revised]);
  const receipt = state.inbox[0];
  assert.equal(acceptTask(state, receipt, state.projects[0], 'Duplicate'), undefined);
  assert.equal(acceptCapture(state, receipt), project);
  assert.equal(project.title, 'Local project name');
  assert.equal(reconcile(state, [revised]), 0);
  assert.equal(
    state.inbox.some((item) => item.trace?.remote),
    false,
  );
});

test('an offered first move is optional, timely and distinct from the title', () => {
  const state = sample(today);
  reconcile(state, [submission]);
  const item = state.inbox[0];
  const t = Date.parse(submission.received);
  assert.equal(suggestedAction(item, t + 900000), undefined);
  const project = acceptCapture(state, item, suggestedAction(item, t + 1)?.action);
  assert.equal(project.steps[0].action, 'Check line 7');
  assert.equal(project.title, 'Review brief');
  assert.notEqual(project.id, state.active);
});
