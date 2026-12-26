import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addStep,
  complete,
  finished,
  move,
  nextIndex,
  reopen,
  startSmall,
  stepName,
  takeBranch,
} from '../../bearing/projects/steps.ts';
import { changeProject, fresh, newProject, sample, step, type Workspace } from '../../bearing/desk/workspace.ts';
import { beginRest, progress, startRound } from '../../bearing/focus/pomodoro.ts';

const day = '2026-12-22';

test('a starter survives interruption, keeps the same draft and never checks off a parent or times it twice', () => {
  const sampleDay = sample(day);
  const brief = sampleDay.projects[0];
  const parent = brief.steps[brief.current];
  startSmall(brief);
  parent.text = 'One more set of approvals';
  parent.selection = [5, 12];
  changeProject(sampleDay, sampleDay.projects[1].id, 552);
  changeProject(sampleDay, brief.id, 553);
  const state: Workspace = JSON.parse(JSON.stringify(sampleDay));
  const work = state.projects[0],
    current = work.steps[work.current];
  assert.equal(move(current), parent.hint);
  startRound(state, 555);
  assert.equal(complete(state, work, 557), 'starter');
  assert.equal(move(current), parent.action);
  assert.equal(work.steps[work.current], current);
  assert.equal(current.done, undefined);
  assert.equal(current.text, parent.text);
  assert.deepEqual(current.selection, [5, 12]);
  assert.equal(progress(state, 557).remaining, 23);
  assert.equal(complete(state, work, 558), 'step');
  assert.equal(work.current, 2);
  assert.equal(current.done, day);
  assert.equal(progress(state, 558).remaining, 22);
  assert.deepEqual(state.log.entries, []);
  work.steps[2].text = 'Notes on the next step';
  reopen(work, current);
  assert.equal(work.current, 1);
  assert.equal(current.done, undefined);
  assert.equal(current.text, parent.text);
  assert.equal(work.steps[2].text, 'Notes on the next step');
});

test('finishing the only known step with an empty draft pauses focus but leaves the project open to discovery', () => {
  const p = newProject('Untangle a deployment');
  const state = fresh(day, p, 540, 1020);
  assert.equal(stepName(p.steps[0]), p.title);
  startRound(state, 545);
  assert.equal(complete(state, p, 549), 'last');
  assert.equal(p.awaitingNext, true);
  assert.equal(finished(p), false);
  assert.equal(complete(state, p, 550), undefined);
  assert.deepEqual(
    state.log.entries.map((e) => e.minutes),
    [4],
  );
  assert.equal(progress(state, 551).remaining, 21);
  assert.equal(progress(state, 551).phase, 'paused');
  const next = step('', 'Ask Jo for the deployment date');
  addStep(p, next, false);
  assert.equal(p.steps[p.current], next);
  assert.equal(p.awaitingNext, undefined);
  assert.equal(finished(p), false);
  complete(state, p, 553);
  reopen(p, next);
  assert.equal(p.awaitingNext, undefined);
  assert.equal(next.done, undefined);
});

test('completing out of order wraps to the earliest unfinished step; a break is never cancelled', () => {
  const p = newProject('Code review', 'review');
  const state = fresh(day, p, 540, 1020);
  p.current = 2;
  beginRest(state, 556);
  complete(state, p, 557);
  assert.equal(p.current, 0);
  complete(state, p, 558);
  assert.equal(p.current, 1);
  complete(state, p, 559);
  assert.equal(progress(state, 559).phase, 'break');
  assert.equal(progress(state, 559).remaining, 2);
  assert.equal(p.awaitingNext, true);
});

test('a newly discovered action leads back to the unfinished draft, not past it', () => {
  const state = sample(day);
  const work = state.projects[0];
  const draft = work.steps[work.current];
  draft.text = 'In the first phase';
  startRound(state, 565);
  takeBranch(work, step('', 'Ask who can approve the plan.'));
  assert.equal(work.steps[nextIndex(work)], draft);
  assert.equal(complete(state, work, 568), 'step');
  assert.equal(work.steps[work.current], draft);
  assert.equal(draft.text, 'In the first phase');
  assert.equal(draft.done, undefined);
  assert.equal(progress(state, 568).remaining, 22);
  assert.equal(work.steps[nextIndex(work)].label, 'Ask for sign-off');
});

test('a newly identified next step comes before an existing approval, while ordinary Add still appends', () => {
  const state = sample(day);
  const work = state.projects[0];
  const approval = work.steps[2];
  const prerequisite = step('', 'Check the estimates');
  const followUp = step('', 'Send the decision');
  addStep(work, followUp, false);
  addStep(work, prerequisite, false, work.current + 1);
  assert.equal(work.steps[nextIndex(work)], prerequisite);
  complete(state, work, 570);
  assert.equal(work.steps[work.current], prerequisite);
  assert.equal(work.steps[nextIndex(work)], approval);
  assert.equal(work.steps.at(-1), followUp);
});

test('discovering a follow-up at the end extends the path without reopening completed work', () => {
  const p = newProject('Find the missing information');
  const state = fresh(day, p, 540, 1020);
  complete(state, p, 550);
  const followUp = step('', 'Ask Jo to confirm');
  takeBranch(p, followUp);
  assert.equal(p.steps[p.current], followUp);
  assert.equal(p.steps[0].done, day);
  assert.equal(p.awaitingNext, undefined);
  assert.equal(nextIndex(p), -1);
  reopen(p, p.steps[0]);
  p.current = 1;
  assert.equal(nextIndex(p), 0);
  assert.equal(complete(state, p, 551), 'step');
  assert.equal(p.current, 0);
});

test('a custom first move does not inherit an unrelated template hint or an obsolete path label', () => {
  const p = newProject('An investigation', 'writing', 'Call Jo');
  assert.equal(startSmall(p), false);
  assert.equal(move(p.steps[0]), 'Call Jo');
  p.trace = { link: 'https://example.org/issue' };
  assert.equal(stepName(p.steps[0]), 'Call Jo');
  startSmall(p);
  assert.match(move(p.steps[0]), /source/);
  assert.equal(p.steps[0].action, 'Call Jo');
});
