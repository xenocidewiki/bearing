import assert from 'node:assert/strict';
import test from 'node:test';
import { newProject, fresh, step } from '../../bearing/desk/workspace.ts';
import { complete, addStep, fileTask, finished, reorderTask } from '../../bearing/projects/steps.ts';
import { startRound } from '../../bearing/focus/pomodoro.ts';
import { projectTree } from '../../bearing/projects/tree.ts';
import { dayScore, prioritize } from '../../bearing/planning/priorities.ts';

const day = '2026-12-22';

test('bookings use the current path even when branches share names, without changing the saved title', () => {
  const a = newProject('Site A'),
    b = newProject('Site B');
  const x = newProject('Rollout'),
    y = newProject('Rollout');
  x.parentId = a.id;
  y.parentId = b.id;
  const tree = projectTree([x, a, y, b]);
  const booking = { project: y.id, title: 'Former name' };
  assert.equal(tree.label(booking), 'Site B › Rollout');
  assert.equal(booking.title, 'Former name');
  assert.equal(tree.label({ project: x.id, title: 'Rollout' }), 'Site A › Rollout');
  assert.equal(tree.label({ title: 'Lunch' }), 'Lunch');
});

test('a duplicate destination has a distinct path in selectors, child projects and bookings', () => {
  const first = newProject('Code review');
  const similar = newProject('Code review (2)');
  const second = newProject('Code review');
  const left = newProject('Notes'), right = newProject('Notes');
  left.parentId = first.id;
  right.parentId = second.id;
  const tree = projectTree([first, similar, second, left, right]);
  assert.equal(new Set(tree.ordered.map(tree.title)).size, 5);
  assert.equal(tree.label({ project: second.id, title: 'Code review' }), tree.name(second));
  assert.equal(tree.title(right), `${tree.title(second)} › Notes`);
  assert.equal(second.title, 'Code review');
});

test('correcting a misfile keeps the save point, evidence, priority and draft but not a running clock', () => {
  const parent = newProject('Index', 'review');
  const child = newProject('Follow-ups');
  child.parentId = parent.id;
  const state = fresh(day, parent, 540, 1020);
  state.projects.push(child);
  const task = parent.steps[0];
  task.id = 't';
  task.text = 'Keep the cursor here';
  task.trace = { via: 'Inbox' };
  task.rank = 1;
  state.savePoint = { project: parent.id, step: task.id, at: 542, day };
  startRound(state, 545);
  fileTask(state, parent, task, child, 552);
  assert.equal(state.active, parent.id);
  assert.equal(state.log.running, null);
  assert.deepEqual(
    state.log.entries.map((e) => [e.minutes, e.project]),
    [[7, parent.id]],
  );
  assert.equal(state.savePoint.project, child.id);
  assert.equal(dayScore(state).first?.project, child);
  assert.equal(child.steps.at(-1)?.trace?.via, 'Inbox');
  assert.equal(child.steps.at(-1)?.text, 'Keep the cursor here');
  assert.equal(
    parent.steps.some((s) => s.id === task.id),
    false,
  );
});

test('reordering keeps the active draft and the held task intact, even when the cursor crosses them', () => {
  const p = newProject('Cut over', 'writing');
  const [waiting, draft, last] = p.steps;
  waiting.waiting = 'Signed release';
  p.current = 1;
  draft.text = 'Still drafting';
  reorderTask(p, last, 0);
  assert.equal(p.steps[p.current].text, 'Still drafting');
  assert.deepEqual(p.steps, [last, waiting, draft]);
  reorderTask(p, draft, 0);
  assert.equal(p.current, 0);
  assert.equal(p.steps[2].waiting, 'Signed release');
  assert.equal(reorderTask(p, draft, -1), false);
  assert.deepEqual(p.steps, [draft, last, waiting]);
});

test('same-named branches remain distinguishable after moving a whole subtree, and cannot contain themselves', () => {
  const client = newProject('Client');
  const server = newProject('Server');
  const clientRollout = newProject('Rollout');
  const serverRollout = newProject('Rollout');
  const plan = newProject('Comms');
  clientRollout.parentId = client.id;
  serverRollout.parentId = server.id;
  plan.parentId = clientRollout.id;
  const all = [client, server, plan, clientRollout, serverRollout];
  const tree = projectTree(all);
  assert.deepEqual(tree.ordered, [client, clientRollout, plan, server, serverRollout]);
  assert.equal(tree.title(clientRollout), 'Client › Rollout');
  assert.equal(tree.title(serverRollout), 'Server › Rollout');
  assert.equal(tree.canParent(client, plan), false);
  assert.equal(tree.canParent(plan, plan), false);
  assert.ok(tree.canParent(client, serverRollout));
  client.parentId = serverRollout.id;
  const moved = projectTree(all);
  assert.equal(moved.title(plan), 'Server › Rollout › Client › Rollout › Comms');
  assert.deepEqual(moved.children(serverRollout), [client]);
});

test('adding and prioritizing a subproject task never switches work, borrows a draft, or checks off a parent', () => {
  const parent = newProject('Publish');
  const child = newProject('Sign-off');
  const state = fresh(day, parent, 540, 1020);
  child.parentId = parent.id;
  state.projects.push(child);
  parent.steps[0].text = 'Approach A';
  const extra = step('', 'Ask Jo for a date');
  addStep(child, extra, false);
  prioritize(state, extra, 'add');
  assert.equal(child.current, 0);
  assert.equal(state.active, parent.id);
  assert.equal(parent.steps[0].text, 'Approach A');
  assert.equal(dayScore(state).first?.step, extra);
  assert.equal(dayScore(state).main, 1);
  complete(state, parent, 550);
  delete parent.awaitingNext;
  assert.ok(finished(parent));
  assert.equal(finished(child), false);
  const restored = projectTree(JSON.parse(JSON.stringify(state.projects)));
  assert.equal(restored.title(restored.ordered[1]), 'Publish › Sign-off');
  assert.equal(restored.ordered[1].steps[1].action, 'Ask Jo for a date');
  assert.equal(dayScore(state).won, false);
});
