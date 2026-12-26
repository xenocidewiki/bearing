import test from 'node:test';
import assert from 'node:assert/strict';
import { afterProject, moveOnFinish, release, nextBooking } from '../../bearing/planning/finish.ts';
import { Itinerary, type Item, type Meeting } from '../../bearing/planning/itinerary.ts';
import { dayScore } from '../../bearing/planning/priorities.ts';
import { complete } from '../../bearing/projects/steps.ts';
import { changeProject, sample, sampleMeetings } from '../../bearing/desk/workspace.ts';
import { startRound } from '../../bearing/focus/pomodoro.ts';

const day = '2026-12-22';
function example(
  t: number,
  adapt?: (state: ReturnType<typeof sample>) => void,
  busy: Meeting[] = [],
  stale = false,
) {
  const state = sample(day);
  const [brief, review] = state.projects;
  adapt?.(state);
  const before = state.plan;
  const calendar = [...sampleMeetings, ...busy];
  const resolved = (items: Item[]) => Itinerary.layout({ ...before, items }, calendar).blocks;
  const blocks = resolved(before.items);
  startRound(state, t - 4);
  complete(state, brief, t - 1);
  assert.equal(state.plan, before);
  assert.ok(state.log.running);
  complete(state, brief, t);
  assert.equal(brief.awaitingNext, true);
  const moved = moveOnFinish(state, blocks, t, dayScore(state).first, stale);
  const plan = release(before, blocks, brief.id, t, moved);
  const after = resolved(plan.items);
  const times = (project: string) => after.filter((b) => b.project === project).map((b) => [b.start, b.end]);
  return { state, brief, review, before, blocks, moved, plan, after, times };
}

test('finishing without a matching booking opens the highest priority draft without moving its neighbors', () => {
  const { state, blocks } = example(565, (s) => {
    const model = s.projects[3];
    model.steps[2].rank = 0;
    model.steps[2].text = 'The questions from yesterday';
  });
  const result = afterProject(state, blocks, 565, dayScore(state), false);
  assert.equal(result.kind, 'ready');
  assert.equal(result.target.step.text, 'The questions from yesterday');
  assert.equal(result.move, undefined);
  assert.equal(state.log.running, null);
});

test('a draft handoff leaves the earlier project in charge of its own time until explicit finish', () => {
  const { state, brief, review, blocks, before, moved } = example(565);
  changeProject(state, review.id, 565);
  const offered = afterProject(state, blocks, 565, dayScore(state), false, brief.id);
  assert.equal(offered.kind, 'ready');
  assert.equal(offered.target.project, review);
  assert.equal(offered.move?.from, 625);
  assert.deepEqual(offered.move, moved);
  assert.equal(state.plan, before);
  assert.equal(state.active, review.id);
  assert.equal(brief.awaitingNext, true);
  assert.equal(afterProject(state, blocks, 565, dayScore(state), true, brief.id).kind, 'later');
});

test('finishing Main pauses the clock before an optional task, and the next project stays optional', () => {
  const { state, brief, after, plan: booked, review } = example(565);
  delete brief.awaitingNext;
  state.plan = booked;
  changeProject(state, review.id, 568);
  startRound(state, 568);
  assert.equal(complete(state, review, 573), 'step');
  assert.equal(state.log.running, null);
  assert.equal(state.timer.left, 20);
  assert.equal(state.log.entries.at(-1)?.minutes, 5);
  assert.equal(review.current, 1);
  complete(state, review, 574);
  complete(state, review, 575);
  const plan = afterProject(state, after, 575, dayScore(state), false);
  assert.equal(plan.kind, 'ready');
  assert.equal(plan.target.project, state.projects[2]);
  assert.equal(plan.move, undefined);
  assert.equal(dayScore(state).won, true);
});

test('no plan: skip held projects, leave holds alone, then distinguish waiting from all done', () => {
  const { state } = example(565);
  const [brief, review, help] = state.projects;
  state.projects = [brief, review, help];
  state.plan.items = [];
  for (const step of review.steps) step.waiting = 'Waiting on a reply';
  const handoff = () => afterProject(state, Itinerary.layout(state.plan).blocks, 565, dayScore(state), false);
  const next = handoff();
  assert.equal(next.kind, 'ready');
  assert.equal(next.target.step, help.steps[0]);
  for (const step of help.steps) step.done = day;
  assert.equal(handoff().kind, 'held');
  delete review.steps[1].waiting;
  const alternate = handoff();
  assert.equal(alternate.kind, 'ready');
  assert.equal(alternate.target.step, review.steps[1]);
  assert.equal(review.steps[0].waiting, 'Waiting on a reply');
  state.projects = [brief, help];
  assert.equal(handoff().kind, 'empty');
  help.awaitingNext = true;
  assert.equal(handoff().kind, 'undecided');
});

test('the suggested draft waits for a short gap, fixed booking, meeting or uncertain calendar', () => {
  for (const time of [586, 592, 597, 601, 624]) {
    const { state, review, blocks } = example(time);
    const later = afterProject(state, blocks, time, dayScore(state), false);
    assert.equal(later.kind, 'later');
    assert.equal(later.target.project, review);
    assert.equal(later.at, 625);
    assert.equal(afterProject(state, blocks, 625, dayScore(state), false).kind, 'ready');
  }
  const { state, blocks } = example(565);
  assert.equal(afterProject(state, blocks, 565, dayScore(state), true).kind, 'later');
  delete state.plan.items.find((i) => i.id === 'review')!.flexible;
  assert.equal(afterProject(state, blocks, 565, dayScore(state), false).kind, 'later');
});

test('a full block crosses a meeting without duplicating it, moving buffers or fabricating effort', () => {
  const { state, brief, review, before, blocks, moved, after, times } = example(565, (s) => {
    s.plan.items.push({ id: 'more', kind: 'work', title: 'Write', project: s.active, start: 710, end: 725 });
  });
  assert.equal(moved?.target.step, review.steps[0]);
  assert.deepEqual(times(brief.id), [[555, 565]]);
  assert.deepEqual(times(review.id), [[565, 590]]);
  assert.deepEqual(
    after.filter((b) => !['work', 'gap'].includes(b.kind)),
    blocks.filter((b) => !['work', 'gap'].includes(b.kind)),
  );
  assert.equal(before.items.find((i) => i.id === 'review')?.start, 625);
  assert.equal(before.items.find((i) => i.id === 'write')?.end, 595);
  assert.deepEqual(
    state.log.entries.map((e) => e.minutes),
    [4],
  );
  assert.equal(state.log.running, null);
});

test('a partial block keeps the remainder after the meeting and avoids a useless tail', () => {
  for (const [time, now, later] of [
    [575, 15, 10],
    [582, 13, 12],
    [585, 10, 15],
  ]) {
    const { review, times, moved } = example(time);
    assert.equal(moved?.left, later);
    assert.deepEqual(times(review.id), [
      [time, time + now],
      [625, 625 + later],
    ]);
  }
});

test('three minutes before the meeting, a buffer, and a meeting itself stay free of new work', () => {
  for (const t of [586, 592, 597, 601, 624]) {
    const { state, review, times, after, moved } = example(t);
    assert.equal(moved, undefined);
    assert.deepEqual(times(review.id), [[625, 650]]);
    assert.equal(nextBooking(state, after, 625)?.target.project, review);
  }
});

test('a late read-only meeting shortens the opening, never leaks into saved work', () => {
  const hold: Meeting = { id: 'gcal:1', kind: 'meeting', start: 573, end: 580, title: 'Busy' };
  const { plan, moved, after } = example(
    565,
    (s) => {
      s.plan.items.find((i) => i.id === 'write')!.anchored = true;
    },
    [hold],
  );
  assert.equal(moved, undefined);
  assert.equal(
    plan.items.some((i) => i.id === hold.id),
    false,
  );
  assert.deepEqual(
    after.filter((b) => b.kind === 'meeting').map((b) => b.start),
    [573, 600, 840],
  );
});

test('no early start for locked or stale time, a different top priority, a hold or a break', () => {
  const locked = example(565, (s) => {
    delete s.plan.items.find((i) => i.id === 'review')!.flexible;
  });
  const priority = example(565, (s) => {
    s.projects[3].steps[1].rank = 0;
  });
  const stale = example(565, undefined, [], true);
  const rest = example(565, (s) =>
    s.plan.items.push({ id: 'rest', kind: 'break', start: 570, end: 585, title: 'Pause' }),
  );
  for (const { moved, review, times } of [locked, priority, stale, rest]) {
    assert.equal(moved, undefined);
    assert.deepEqual(times(review.id), [[625, 650]]);
  }
  const held = example(565, (s) => {
    s.projects[1].steps[0].waiting = 'Waiting for author';
  });
  assert.notEqual(held.moved?.target.project, held.review);
  assert.deepEqual(held.times(held.review.id), [[625, 650]]);
});

test('elapsed work keeps the actual start when a meeting displaced the request', () => {
  // The 25 min before the walk cannot hold the original 40 min request.
  const { times, brief, blocks } = example(673, undefined, [
    { id: 'late', kind: 'meeting', title: 'Busy', start: 550, end: 585 },
  ]);
  assert.equal(blocks.find((b) => b.project === brief.id)?.start, 665);
  assert.deepEqual(times(brief.id), [[665, 673]]);
});
