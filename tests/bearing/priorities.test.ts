import test from 'node:test';
import assert from 'node:assert/strict';
import { appendMain, dayScore, openTargets, prioritize } from '../../bearing/planning/priorities.ts';
import { complete, nextAfterHold, park, reopen, startSmall, takeBranch } from '../../bearing/projects/steps.ts';
import { fresh, newProject, nextDay, sample, step } from '../../bearing/desk/workspace.ts';
import { advance, startRound } from '../../bearing/focus/pomodoro.ts';
import { endDuty, interrupt } from '../../bearing/interruptions/duty.ts';

const day = '2026-12-22';

test('a pasted list follows held main work in its original order without extending an earned finish', () => {
  const p = newProject('Hand off');
  const state = fresh(day, p, 540, 1020);
  const held = p.steps[0];
  prioritize(state, held, 'add');
  park(state, p, 541, 'Until after lunch');
  const list = [step('', 'Check notes'), step('', 'Send summary')];
  p.steps.push(...list);
  appendMain(state, list);
  delete held.waiting;
  assert.deepEqual(
    openTargets(state).main.map((t) => t.step.action),
    ['Hand off', 'Check notes', 'Send summary'],
  );
  for (const task of p.steps) task.done = day;
  const extra = step('', 'Optional recap');
  p.steps.push(extra);
  appendMain(state, [extra]);
  assert.equal(dayScore(state).won, true);
  assert.equal(extra.rank, undefined);
});

test('a starter, a detour and a full timer do not clear the goal; a real step does', () => {
  const project = newProject('Send the brief', 'writing');
  const state = fresh(day, project, 540, 1020);
  const goal = project.steps[0];
  prioritize(state, goal, 'add');
  startRound(state, 540);
  advance(state, 571);
  assert.equal(dayScore(state).steps, 0);
  assert.equal(startSmall(project), true);
  assert.equal(complete(state, project, 572), 'starter');
  assert.equal(dayScore(state).won, false);
  takeBranch(project, step('', 'Check the date'));
  complete(state, project, 573);
  assert.equal(dayScore(state).first?.step, goal);
  assert.equal(dayScore(state).extras, 1);
  assert.equal(project.steps[project.current], goal);
  complete(state, project, 574);
  assert.deepEqual(dayScore(state), { done: 1, main: 1, steps: 2, extras: 1, won: true, first: undefined });
  const extra = project.steps[project.current];
  prioritize(state, extra, 'add');
  assert.equal(dayScore(state).main, 1);
  complete(state, project, 575);
  assert.equal(dayScore(state).extras, 2);
  assert.equal(dayScore(state).won, true);
  reopen(project, goal);
  assert.equal(dayScore(state).won, false);
  assert.equal(dayScore(state).first?.step, goal);
  complete(state, project, 576);
  assert.equal(dayScore(state).won, true);
});

test('incident reordering preserves the save point, time blocks, current step and calendar hold', () => {
  const state = sample(day);
  const p = state.projects[0];
  const item = p.steps[p.current];
  item.text = 'Context I need further down the page';
  item.selection = [4, 18];
  const plan = structuredClone(state.plan);
  startRound(state, 550);
  interrupt(state, 'incident', 560);
  endDuty(state, 579);
  const point = structuredClone(state.savePoint);
  const alt = state.projects[1].steps[0];
  prioritize(state, alt, 'up');
  assert.equal(dayScore(state).first?.step, alt);
  prioritize(state, alt, 'down');
  assert.equal(dayScore(state).first?.step, item);
  prioritize(state, item, 'drop');
  assert.equal(dayScore(state).first?.step, alt);
  assert.equal(openTargets(state).other[0].step, item);
  const task = newProject('Send handover');
  state.projects.push(task);
  prioritize(state, task.steps[0], 'first');
  assert.equal(dayScore(state).first?.project, task);
  prioritize(state, item, 'add');
  prioritize(state, item, 0);
  assert.deepEqual(
    openTargets(state).main.map((t) => t.step),
    [item, task.steps[0], alt],
  );
  prioritize(state, item, 2);
  assert.deepEqual(
    openTargets(state).main.map((t) => t.step),
    [task.steps[0], alt, item],
  );
  assert.equal(state.active, p.id);
  assert.equal(p.steps[p.current], item);
  assert.equal(item.text, 'Context I need further down the page');
  assert.deepEqual(item.selection, [4, 18]);
  assert.deepEqual(state.plan, plan);
  assert.deepEqual(state.savePoint, point);
  assert.equal(state.timer.left, 15);
  assert.equal(state.log.running, null);
});

test('a later hold supersedes an incident return without clearing the draft or offering a shortcut around the hold', () => {
  const state = sample(day);
  const p = state.projects[0];
  const item = p.steps[p.current];
  item.text = 'Pending sign-off';
  interrupt(state, 'incident', 560);
  endDuty(state, 570);
  delete state.regroup;
  assert.equal(state.savePoint?.step, item.id);
  park(state, p, 575, 'Approval Friday');
  assert.equal(state.savePoint, undefined);
  interrupt(state, 'queue', 580);
  endDuty(state, 585);
  assert.equal(state.savePoint, undefined);
  assert.equal(item.waiting, 'Approval Friday');
  assert.equal(item.text, 'Pending sign-off');
  assert.notEqual(dayScore(state).first?.step, item);
});

test('a hold follows Main from the selected position, wraps, then falls back to the path and other work', () => {
  const a = newProject('Intake');
  const b = newProject('Review');
  const state = fresh(day, a, 540, 1020);
  state.projects.push(b);
  a.steps.push(step('', 'Waiting'), step('', 'Done'), step('', 'Local follow-up'));
  b.steps.push(step('', 'Later review'));
  b.steps[0].rank = 1;
  a.steps[0].rank = 2;
  a.steps[1].rank = 3;
  a.steps[1].waiting = 'Approval';
  a.steps[2].rank = 4;
  a.steps[2].done = day;
  b.steps[1].rank = 5;
  assert.equal(nextAfterHold(state, a)?.step, b.steps[1]);
  b.steps[1].waiting = 'Review postponed';
  assert.equal(nextAfterHold(state, a)?.step, b.steps[0]);
  delete b.steps[0].rank;
  assert.equal(nextAfterHold(state, a)?.step, a.steps[3]);
  a.steps[3].waiting = 'Blocked';
  assert.equal(nextAfterHold(state, a)?.step, b.steps[0]);
  b.steps[0].done = day;
  assert.equal(nextAfterHold(state, a), undefined);
  delete a.steps[0].rank;
  assert.equal(nextAfterHold(state, a), undefined);
});

test('a hold skips only the blocked action, not the commitment, and survives rollover with the draft', () => {
  const state = sample(day);
  const p = state.projects[0];
  const action = p.steps[p.current];
  action.text = 'I left the comparison here.';
  const before = dayScore(state);
  startRound(state, 550);
  park(state, p, 558, '  vendor has not replied  ');
  assert.equal(state.log.running, null);
  assert.equal(state.timer.left, 17);
  assert.equal(state.log.entries.at(-1)?.minutes, 8);
  assert.equal(dayScore(state).first?.project, state.projects[1]);
  assert.equal(openTargets(state).held[0].step, action);
  assert.ok(openTargets(state).other.some((row) => row.step === p.steps[2]));
  assert.equal(dayScore(state).main, before.main);
  assert.equal(complete(state, p, 560), undefined);
  assert.equal(startSmall(p), false);
  assert.equal(action.done, undefined);
  assert.equal(dayScore(state).steps, before.steps);
  nextDay(state, '2026-12-23');
  assert.equal(action.waiting, 'vendor has not replied');
  assert.equal(p.steps[p.current].text, 'I left the comparison here.');
  assert.deepEqual(dayScore(state), { done: 0, main: 0, steps: 0, extras: 0, won: false, first: undefined });
  assert.equal(openTargets(state).held[0].step, action);
});

test('finishing an independent sibling stops at a hold without finishing the project or resuming the blocker', () => {
  const state = sample(day);
  const p = state.projects[0];
  const waiting = p.steps[p.current];
  park(state, p, 550, 'Waiting for Jo');
  p.current = 2;
  startRound(state, 560);
  assert.equal(complete(state, p, 565), 'last');
  assert.equal(state.log.running, null);
  assert.equal(p.awaitingNext, undefined);
  assert.equal(p.steps[p.current], waiting);
  assert.equal(waiting.waiting, 'Waiting for Jo');
  assert.equal(waiting.done, undefined);
  assert.equal(dayScore(state).first?.project, state.projects[1]);
});

test('previously completed work is not a new goal, and only an explicit extension changes an earned ending', () => {
  const state = sample(day);
  const [a, b] = openTargets(state).main;
  const extra = state.projects[2].steps[0];
  complete(state, a.project, 580);
  prioritize(state, b.step, 'drop');
  assert.equal(dayScore(state).won, true);
  assert.equal(dayScore(state).done, 3);
  prioritize(state, extra, 'first');
  assert.equal(dayScore(state).won, true);
  prioritize(state, extra, 'extend');
  assert.equal(dayScore(state).won, false);
  assert.equal(dayScore(state).first?.step, extra);
  nextDay(state, '2026-12-23');
  prioritize(state, a.step, 'add');
  assert.equal(dayScore(state).main, 0);
  assert.equal(dayScore(state).won, false);
});
