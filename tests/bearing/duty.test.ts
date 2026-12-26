import assert from 'node:assert/strict';
import test from 'node:test';
import { endDuty, interrupt, toggleCoverage } from '../../bearing/interruptions/duty.ts';
import { Effort } from '../../bearing/focus/effort.ts';
import { advance, beginRest, progress, startRound } from '../../bearing/focus/pomodoro.ts';
import { complete, move, startSmall } from '../../bearing/projects/steps.ts';
import { changeProject, nextDay, sample } from '../../bearing/desk/workspace.ts';

const day = '2026-12-22';

test('shared SOC cover leaves project focus alone; a response parks the exact draft and remaining time', () => {
  const state = sample(day);
  const p = state.projects[0];
  const draft = p.steps[p.current];
  draft.text = 'Continue the rollout at';
  draft.selection = [7, 11];
  startSmall(p);
  startRound(state, 565, 595);
  toggleCoverage(state);
  assert.equal(progress(state, 568).phase, 'focus');
  assert.equal(state.log.entries.length, 0);
  interrupt(state, 'queue', 570);
  interrupt(state, 'queue', 575);
  complete(state, p, 580);
  endDuty(state, 585);
  assert.equal(state.active, p.id);
  assert.equal(state.onQueue, true);
  assert.equal(state.regroup, undefined);
  assert.equal(progress(state, 585).phase, 'paused');
  assert.equal(progress(state, 585).remaining, 20);
  assert.equal(move(p.steps[p.current]), draft.hint);
  assert.deepEqual(p.steps[p.current].selection, [7, 11]);
  assert.equal(p.steps[p.current].text, 'Continue the rollout at');
  assert.deepEqual(
    state.log.entries.map((e) => [e.project, e.minutes]),
    [
      [p.id, 5],
      ['queue', 15],
    ],
  );
  assert.equal(Effort.total(state.log, day, day).queue.minutes, 0);
  Effort.check(state.log, 1, 12);
  assert.equal(Effort.total(state.log, day, day).queue.minutes, 12);
  toggleCoverage(state);
  assert.equal(state.covered, true);
  assert.equal(state.log.entries.length, 2);
});

test('escalating a request splits the time once; an incident cannot be replaced or silently resume work', () => {
  const state = sample(day);
  const p = state.projects[0];
  const originalPlan = structuredClone(state.plan);
  startRound(state, 565, 595);
  interrupt(state, 'queue', 570);
  interrupt(state, 'incident', 576);
  interrupt(state, 'queue', 580);
  interrupt(state, 'incident', 600);
  advance(state, 630);
  endDuty(state, 631);
  endDuty(state, 632);
  assert.deepEqual(
    state.log.entries.map((e) => [e.project, e.minutes]),
    [
      [p.id, 5],
      ['queue', 6],
      ['incident', 55],
    ],
  );
  assert.deepEqual(
    state.log.entries.map((e) => e.since),
    [565, 570, 576],
  );
  assert.equal(state.regroup, true);
  complete(state, p, 633);
  assert.equal(p.current, 1);
  assert.equal(p.steps[1].done, undefined);
  assert.deepEqual(state.plan, originalPlan);
  assert.equal(state.timer.rounds, 0);
  assert.equal(progress(state, 634).phase, 'paused');
  delete state.regroup;
  changeProject(state, state.projects[1].id, 635);
  assert.equal(progress(state, 635).phase, 'idle');
  assert.equal(progress(state, 635).remaining, 25);
});

test('an incident crossing a calendar cutoff or a manual rest cannot claim a focus round', () => {
  const state = sample(day);
  startRound(state, 582, 595);
  interrupt(state, 'incident', 596);
  assert.equal(state.timer.left, 12);
  assert.equal(state.log.entries[0].minutes, 13);
  assert.equal(state.timer.rounds, 0);
  const second = sample(day);
  startRound(second, 565, 595);
  beginRest(second, 570);
  interrupt(second, 'incident', 572);
  assert.equal(second.timer.rest, undefined);
  assert.equal(second.timer.left, 20);
  assert.equal(second.log.running, null);
});

test('multiple short pickups remain separate from genuinely unknown time', () => {
  const state = sample(day);
  for (let n = 0; n < 3; n++) {
    interrupt(state, 'queue', 540 + n / 3);
    endDuty(state, 540 + (n + 1) / 3);
  }
  interrupt(state, 'queue', 541);
  endDuty(state);
  assert.deepEqual(state.log.entries.map(e => e.minutes), [1 / 3, 1 / 3, 1 / 3, null]);
  for (const [index, entry] of state.log.entries.entries()) Effort.check(state.log, index, entry.minutes);
  assert.deepEqual(Effort.total(state.log, day, day).queue, { minutes: 1, unreviewed: 0, unknown: 1 });
});

test('reload and midnight keep unresolved response time unknown, not a phantom shift', () => {
  const state = sample(day);
  toggleCoverage(state);
  interrupt(state, 'incident', 1000);
  const saved = structuredClone(state);
  endDuty(saved);
  assert.equal(saved.log.entries[0].minutes, null);
  assert.equal(saved.regroup, true);
  assert.equal(saved.duty, undefined);
  nextDay(state, '2026-12-23');
  endDuty(state, 540);
  assert.equal(state.log.entries[0].day, day);
  assert.equal(state.log.entries[0].minutes, null);
  assert.equal(state.regroup, true);
  assert.equal(state.covered, false);
  assert.equal(state.onQueue, false);
  assert.equal(state.log.running, null);
});
