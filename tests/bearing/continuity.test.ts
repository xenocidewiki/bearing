import assert from 'node:assert/strict';
import test from 'node:test';
import { interrupt, endDuty } from '../../bearing/interruptions/duty.ts';
import { handoffFor, restoreHandoffs, updateHandoff } from '../../bearing/desk/handoff.ts';
import { complete, reopen, startSmall, takeBranch } from '../../bearing/projects/steps.ts';
import { changeProject, fresh, newProject, nextDay, sample, step, type Workspace } from '../../bearing/desk/workspace.ts';
import { dayPosition } from '../../bearing/worlds/world.ts';
import { dayScore } from '../../bearing/planning/priorities.ts';

const day = '2026-12-22';

test('a new workday starts with the observation, not the intended result, even after days away', () => {
  const p = newProject('Model');
  const state = fresh(day, p, 540, 1020);
  p.steps[0].text = 'An unfinished line';
  p.steps[0].selection = [3, 7];
  updateHandoff(p, day, 'now', 'Questions grouped');
  updateHandoff(p, day, 'next', 'Agree owners');
  const back: Workspace = JSON.parse(JSON.stringify(state));
  nextDay(back, '2027-01-05');
  const project = back.projects[0];
  assert.deepEqual(handoffFor(project, back.day), {
    date: day,
    now: 'Questions grouped',
    next: 'Agree owners',
  });
  updateHandoff(project, back.day, 'now', 'Waiting on Jo');
  updateHandoff(project, back.day, 'next', '');
  assert.deepEqual(handoffFor(project, day), {
    date: day,
    now: 'Questions grouped',
    next: 'Agree owners',
  });
  assert.deepEqual(handoffFor(project, back.day), {
    date: back.day,
    now: 'Waiting on Jo',
    next: '',
  });
  assert.equal(handoffFor(project, '2027-01-06').next, '');
  assert.equal(project.steps[0].text, 'An unfinished line');
  assert.deepEqual(project.steps[0].selection, [3, 7]);
  assert.equal(dayScore(back).steps, 0);
});

test('an intention alone never becomes a fact or a completion; projects do not share state', () => {
  const a = newProject('Brief');
  const b = newProject('Brief');
  updateHandoff(a, day, 'next', 'Ready to review');
  assert.equal(handoffFor(a, '2026-12-23').now, '');
  assert.equal(handoffFor(b, day).next, '');
  updateHandoff(a, day, 'now', 'A draft');
  updateHandoff(a, '2026-12-23', 'next', 'Check with Jo');
  assert.equal(handoffFor(a, '2026-12-28').now, 'A draft');
  updateHandoff(a, '2026-12-28', 'now', '');
  assert.equal(handoffFor(a, '2026-12-29').now, '');
  assert.equal(handoffFor(a, '2026-12-29').next, 'Check with Jo');
  assert.equal(handoffFor(a, '2026-12-21').next, '');
});

test('restoring older tasks without project notes drops only blank private reminders', () => {
  const p = newProject('Release');
  p.steps = [step('', 'Review'), step('', 'Report'), step('', 'Ship')];
  const [empty, spaces, saved] = p.steps;
  empty.followUp = { kind: 'contact', detail: '' };
  spaces.followUp = { kind: 'check', detail: ' \t' };
  saved.followUp = { kind: 'contact', detail: 'Support' };
  restoreHandoffs([p]);
  assert.equal(empty.followUp, undefined);
  assert.equal(spaces.followUp, undefined);
  assert.deepEqual(saved.followUp, { kind: 'contact', detail: 'Support' });
});

test('older browser notes retain distinct observations, without reviving a cleared state on reload', () => {
  const project = newProject('Brief');
  project.handoffs = JSON.parse(
    JSON.stringify({
      [day]: { start: 'Two options', now: 'Only B fits', next: 'Decide' },
      '2026-12-23': { start: 'Sent to Jo', now: '', next: 'Follow up' },
    }),
  );
  restoreHandoffs([project]);
  assert.equal(project.handoffs?.[day].earlier, 'Two options');
  assert.equal(handoffFor(project, day).now, 'Only B fits');
  assert.equal(handoffFor(project, '2026-12-23').now, 'Sent to Jo');
  updateHandoff(project, '2026-12-23', 'now', '');
  restoreHandoffs([project]);
  assert.equal(handoffFor(project, '2026-12-24').now, '');
  assert.equal(handoffFor(project, '2026-12-24').next, 'Follow up');
});

test('the first interruption pins the exact step through escalation, reload, a detour and a project switch', () => {
  const state = sample(day);
  const p = state.projects[0];
  p.steps[p.current].text = 'unfinished';
  interrupt(state, 'queue', 573.5);
  interrupt(state, 'incident', 580);
  const restored: Workspace = JSON.parse(JSON.stringify(state));
  endDuty(restored);
  const parked = restored.projects[0];
  const original = parked.steps[parked.current];
  assert.equal(restored.savePoint?.at, 573.5);
  assert.equal(restored.savePoint?.project, p.id);
  delete restored.regroup;
  const other = restored.projects[1];
  changeProject(restored, other.id, 635);
  complete(restored, other, 640);
  changeProject(restored, parked.id, 641);
  takeBranch(parked, step('', 'Check the decision owner'));
  complete(restored, parked, 645);
  assert.equal(parked.steps.find((s) => s.id === restored.savePoint?.step)?.text, 'unfinished');
  startSmall(parked);
  complete(restored, parked, 646);
  assert.equal(restored.savePoint?.step, original.id);
  complete(restored, parked, 647);
  assert.equal(restored.savePoint, undefined);
  interrupt(restored, 'incident', 660);
  nextDay(restored, '2026-12-23');
  assert.equal(restored.savePoint, undefined);
  assert.equal(restored.duty?.kind, 'incident');
});

test('the day clock clamps to the work window without manufacturing wins, even at the last minute', () => {
  const state = sample(day);
  const p = state.projects[0];
  const current = p.steps[p.current];
  assert.equal(dayPosition(state.plan, 539), 0);
  assert.equal(dayPosition(state.plan, 780), 0.5);
  assert.equal(dayPosition(state.plan, 1021), 1);
  assert.equal(dayScore(state).steps, 2);
  startSmall(p);
  complete(state, p, 615);
  assert.equal(dayScore(state).steps, 2);
  complete(state, p, 616);
  changeProject(state, state.projects[2].id, 620);
  assert.equal(dayScore(state).steps, 3);
  reopen(p, current);
  assert.equal(dayScore(state).steps, 2);
  nextDay(state, '2026-12-23');
  assert.equal(dayScore(state).steps, 0);
  assert.equal(p.steps[0].done, day);
  state.plan.start = 720;
  state.plan.end = 735;
  assert.equal(dayPosition(state.plan, 727.5), 0.5);
  assert.equal(dayPosition(state.plan, 735), 1);
});
