import assert from 'node:assert/strict';
import test from 'node:test';
import { interrupt } from '../../bearing/interruptions/duty.ts';
import { beginRest, progress, startRound } from '../../bearing/focus/pomodoro.ts';
import { dayScore } from '../../bearing/planning/priorities.ts';
import { finished, moveTask, startSmall, type TaskStatus } from '../../bearing/projects/steps.ts';
import { taskDocument } from '../../bearing/projects/task-document.ts';
import { fresh, newProject, nextDay, sample } from '../../bearing/desk/workspace.ts';

const day = '2026-12-22';
const yesterday = '2026-12-21';
const lanes: TaskStatus[] = ['open', 'held', 'done'];

for (const from of lanes) {
  for (const to of lanes) {
    if (from === to) continue;
    test(`${from} to ${to} moves the same card without selecting it; undo restores its history`, () => {
      const state = sample(day);
      const project = state.projects[0];
      const cursor = project.steps[project.current];
      const item = project.steps[2];
      const target = { project, step: item };
      const source = (item.trace = { via: 'Desk', link: 'https://example.org/request' });
      item.text = 'Waiting on a second opinion';
      if (from === 'done') item.done = yesterday;
      else item.rank = 5;
      if (from === 'held') item.waiting = 'Until Friday';
      startRound(state, 550, 570);
      const before = structuredClone(state);
      const score = dayScore(state);
      assert.equal(moveTask(state, target, from, 552), undefined);
      assert.deepEqual(state, before);

      const change = moveTask(state, target, to, 553);
      assert.ok(change);
      const row = taskDocument(state).projects[0].tasks[2];
      assert.equal(row.status, to);
      assert.equal(row.completedOn, to === 'done' ? day : undefined);
      assert.equal(row.waitingFor, to === 'held' ? 'Set aside for later' : undefined);
      assert.equal(row.mainRank, before.projects[0].steps[2].rank);
      assert.equal(dayScore(state).steps, score.steps + Number(to === 'done'));
      assert.equal(state.projects[0], project);
      assert.equal(project.steps[2], item);
      assert.equal(item.trace, source);
      assert.equal(item.text, 'Waiting on a second opinion');
      assert.equal(project.steps[project.current], cursor);
      assert.deepEqual(state.plan, before.plan);
      assert.deepEqual(state.log, before.log);
      if (to === 'held') item.waiting = 'Waiting for Jo';
      assert.equal(change.undo(), true);
      assert.deepEqual(state, before);
      assert.equal(change.undo(), false);
    });
  }
}

test('holding active work clears its return point; undo keeps elapsed time and newer notes and rank', () => {
  const project = newProject('Rollout');
  const state = fresh(day, project, 540, 1020);
  const item = project.steps[0];
  const point = (state.savePoint = { project: project.id, step: item.id, at: 545, day });
  startRound(state, 550);
  const change = moveTask(state, { project, step: item }, 'held', 556);
  assert.ok(change);
  assert.equal(state.savePoint, undefined);
  assert.equal(state.log.entries[0].reason, 'blocked');
  assert.equal(progress(state, 556).phase, 'paused');
  item.waiting = 'Needs approval';
  item.text = 'Follow up with Jo';
  item.rank = 2;
  assert.equal(change.undo(), true);
  assert.equal(item.waiting, undefined);
  assert.equal(state.savePoint, point);
  assert.equal(item.text, 'Follow up with Jo');
  assert.equal(item.rank, 2);
  assert.equal(state.log.entries[0].minutes, 6);
  assert.equal(progress(state, 560).phase, 'paused');
  assert.equal(progress(state, 560).remaining, 19);
});

test('Done completes an active starter and its parent, wraps the path and keeps the round running', () => {
  const project = newProject('Review', 'review');
  const state = fresh(day, project, 540, 1020);
  project.current = 2;
  const item = project.steps[2];
  assert.ok(startSmall(project));
  const point = (state.savePoint = { project: project.id, step: item.id, at: 545, day });
  startRound(state, 550);
  const change = moveTask(state, { project, step: item }, 'done', 554);
  assert.ok(change);
  assert.equal(item.starter, 'done');
  assert.equal(item.done, day);
  assert.equal(state.savePoint, undefined);
  assert.equal(project.current, 0);
  assert.equal(progress(state, 555).phase, 'focus');
  assert.equal(change.undo(), true);
  assert.equal(project.steps[project.current], item);
  assert.equal(item.starter, 'active');
  assert.equal(item.done, undefined);
  assert.equal(state.savePoint, point);
  assert.equal(progress(state, 557).remaining, 18);
});

test('the last ready card stops at a hold; the last held card asks for a next task, not project closure', () => {
  const project = newProject('Handoff', 'help');
  const state = fresh(day, project, 540, 1020);
  const [ready, held] = project.steps;
  held.waiting = 'After review';
  startRound(state, 550);
  moveTask(state, { project, step: ready }, 'done', 555);
  assert.equal(project.steps[project.current], held);
  assert.equal(project.awaitingNext, undefined);
  assert.equal(progress(state, 555).phase, 'paused');
  const change = moveTask(state, { project, step: held }, 'done', 556);
  assert.ok(change);
  assert.equal(project.awaitingNext, true);
  assert.equal(finished(project), false);
  assert.equal(change.undo(), true);
  assert.equal(project.awaitingNext, undefined);
  assert.equal(held.waiting, 'After review');
  assert.equal(state.log.entries[0].minutes, 5);
});

test('ending another project leaves focus alone unless its card is the last Main', () => {
  const active = newProject('Research');
  const project = newProject('Review');
  const state = fresh(day, active, 540, 1020);
  state.projects.push(project);
  const step = project.steps[0];
  const target = { project, step };
  const point = (state.savePoint = { project: active.id, step: active.steps[0].id, at: 545, day });
  startRound(state, 550);
  moveTask(state, target, 'held', 552);
  const extra = moveTask(state, target, 'done', 553);
  assert.ok(extra);
  assert.equal(project.awaitingNext, true);
  assert.equal(progress(state, 554).phase, 'focus');
  assert.equal(extra.undo(), true);
  step.rank = 1;
  const main = moveTask(state, target, 'done', 555);
  assert.ok(main);
  assert.equal(dayScore(state).won, true);
  assert.equal(state.log.entries[0].project, active.id);
  assert.equal(state.log.entries[0].minutes, 5);
  assert.equal(state.log.entries[0].reason, 'step');
  assert.equal(main.undo(), true);
  assert.equal(dayScore(state).won, false);
  assert.equal(step.rank, 1);
  assert.equal(progress(state, 557).phase, 'paused');
  assert.equal(state.active, active.id);
  assert.deepEqual(state.history, []);
  assert.equal(state.savePoint, point);
});

test('reopening an ended path selects the reopened card and undo restores the exact project decision', () => {
  for (const to of ['open', 'held'] as const) {
    const project = newProject('Handoff', 'help');
    const state = fresh(day, project, 540, 1020);
    const [first, last] = project.steps;
    first.done = yesterday;
    last.done = day;
    project.current = 1;
    if (to === 'open') project.awaitingNext = true;
    const before = structuredClone(project);
    const change = moveTask(state, { project, step: first }, to, 550);
    assert.ok(change);
    assert.equal(project.steps[project.current], first);
    assert.equal(project.awaitingNext, undefined);
    assert.equal(finished(project), false);
    assert.equal(change.undo(), true);
    assert.deepEqual(project, before);
  }
});

test('a closed day, duty, regroup or rest bars moves without advancing the clock', () => {
  for (const mode of ['closed', 'duty', 'regroup', 'rest']) {
    const project = newProject('Review');
    const state = fresh(day, project, 540, 1020);
    if (mode === 'duty') interrupt(state, 'incident', 545);
    else if (mode === 'rest') beginRest(state, 545);
    else if (mode === 'closed') state.closed = true;
    else state.regroup = true;
    const before = structuredClone(state);
    const target = { project, step: project.steps[0] };
    assert.equal(moveTask(state, target, 'held', 552), undefined);
    assert.equal(moveTask(state, target, 'done', 552), undefined);
    assert.deepEqual(state, before);
  }
});

test('targets must still belong to their actual project, even with matching saved IDs', () => {
  const state = sample(day);
  const [project, other] = state.projects;
  const step = project.steps[project.current];
  const before = structuredClone(state);
  const detached = structuredClone({ project, step });
  assert.equal(moveTask(state, detached, 'done', 555), undefined);
  assert.equal(moveTask(state, { project, step: detached.step }, 'held', 555), undefined);
  assert.equal(moveTask(state, { project: other, step }, 'done', 555), undefined);
  assert.deepEqual(state, before);
});

test('undo cannot overwrite a new day, removed task, changed status, new cursor or new return point', () => {
  for (const edit of ['day', 'remove', 'status', 'cursor', 'point']) {
    const project = newProject('Review', 'review');
    const state = fresh(day, project, 540, 1020);
    const [step, next] = project.steps;
    state.savePoint = { project: project.id, step: step.id, at: 545, day };
    const change = moveTask(state, { project, step }, 'done', 550);
    assert.ok(change);
    if (edit === 'day') nextDay(state, '2026-12-23');
    else if (edit === 'remove') project.steps.shift();
    else if (edit === 'status') step.done = yesterday;
    else if (edit === 'cursor') project.current = 2;
    else state.savePoint = { project: project.id, step: next.id, at: 555, day };
    const before = structuredClone(state);
    assert.equal(change.undo(), false);
    assert.deepEqual(state, before);
  }
});
