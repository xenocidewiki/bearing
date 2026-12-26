import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, newProject, nextDay, changeProject } from '../../bearing/desk/workspace.ts';
import { advance, beginRest, endRest, pauseRound, progress, setRhythm, startRound } from '../../bearing/focus/pomodoro.ts';

function morning() {
  return fresh('2026-12-22', newProject('Write a brief'), 540, 1020);
}
test('breaks follow completed focus, including a longer fourth rest, and never start more work', () => {
  const state = morning();
  for (let i = 0; i < 4; i++) {
    const t = 540 + i * 40;
    startRound(state, t);
    assert.equal(advance(state, t + 24), undefined);
    assert.equal(advance(state, t + 25), i === 3 ? 'long' : 'short');
    assert.equal(progress(state, t + 26).remaining, i === 3 ? 14 : 4);
    assert.equal(advance(state, t + 40), 'ready');
    assert.equal(state.log.running, null);
  }
  assert.deepEqual(
    state.log.entries.map((e) => e.minutes),
    [25, 25, 25, 25],
  );
  assert.ok(state.log.entries.every((e) => !e.confirmed));
  assert.equal(state.projects[0].steps[0].done, undefined);
});
test('manual pause and a new calendar hold both preserve unspent focus without awarding a round', () => {
  const state = morning();
  startRound(state, 540, 560);
  pauseRound(state, 545);
  assert.equal(progress(state, 548).remaining, 20);
  startRound(state, 550, 560);
  assert.equal(advance(state, 590), 'interrupted');
  assert.equal(state.timer.rounds, 0);
  assert.equal(progress(state, 590).remaining, 10);
  startRound(state, 600);
  assert.equal(advance(state, 610), 'short');
  assert.deepEqual(
    state.log.entries.map((e) => e.minutes),
    [5, 10, 10],
  );
});
test('editing current focus and rest lengths retains elapsed time; a late callback does not invent extra rounds', () => {
  const state = morning();
  startRound(state, 540);
  setRhythm(state, 542, 8, { short: 2, long: 7, every: 2 });
  assert.equal(progress(state, 542).remaining, 6);
  assert.equal(advance(state, 548), 'short');
  setRhythm(state, 549, 8, { short: 3, long: 7, every: 2 });
  assert.equal(progress(state, 549).remaining, 2);
  endRest(state);
  startRound(state, 550);
  assert.equal(advance(state, 700), 'ready');
  assert.equal(state.timer.rounds, 2);
  assert.deepEqual(
    state.log.entries.map((e) => e.minutes),
    [8, 8],
  );
});
test('manual rest and project switches never transfer a partial focus timer to another project', () => {
  const state = morning();
  startRound(state, 540);
  beginRest(state, 547);
  assert.equal(advance(state, 552), 'ready');
  assert.equal(progress(state, 552).remaining, 18);
  const second = newProject('Help');
  state.projects.push(second);
  changeProject(state, second.id, 553);
  assert.equal(progress(state, 554).remaining, 25);
  startRound(state, 570);
  advance(state, 595);
  nextDay(state, '2026-12-23');
  assert.equal(state.timer.rounds, 0);
  assert.equal(progress(state, 580).phase, 'idle');
});
