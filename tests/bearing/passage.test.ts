import test from 'node:test';
import assert from 'node:assert/strict';
import { Itinerary } from '../../bearing/planning/itinerary.ts';
import { distance, passage } from '../../bearing/worlds/passage.ts';
import { advance, beginRest, startRound } from '../../bearing/focus/pomodoro.ts';
import { sample, sampleMeetings } from '../../bearing/desk/workspace.ts';

test('the day scrolls without a running timer; the instant a meeting moves its transition moves too', () => {
  const state = sample('2026-12-22');
  let calendar = sampleMeetings;
  const route = () => Itinerary.layout(state.plan, calendar).blocks;
  const first = passage(route(), 565);
  assert.equal(route()[first.next].title, 'Team sync');
  assert.equal(first.target, 'pad');
  assert.equal(first.end, 595);
  assert.equal(distance(first, 565), 0.25);
  assert.equal(distance(first, 575), 0.5);
  calendar = calendar.map((item) => (item.id === 'meet' ? { ...item, start: 580 } : item));
  const blocks = route();
  assert.equal(passage(blocks, 565).end, 575);
  assert.equal(passage(blocks, 575).target, 'meeting');
  assert.equal(passage(blocks, 580).kind, 'meeting');
  assert.equal(passage(blocks, 650).kind, 'break');
  assert.equal(passage(blocks, 539).end, 540);
  assert.equal(passage(blocks, 1020).kind, 'off');
  assert.equal(blocks[passage(blocks, 1020).next], undefined);
  assert.equal(state.projects[0].steps[1].done, undefined);
});

test('focus, rest and resume share one uninterrupted work block, including its original destination', () => {
  const state = sample('2026-12-22');
  const { blocks } = Itinerary.layout(state.plan, sampleMeetings);
  const crossing = passage(blocks, 565);
  state.pace = 10;
  startRound(state, 565, crossing.end);
  assert.deepEqual(passage(blocks, 568), crossing);
  assert.equal(advance(state, 575), 'short');
  assert.deepEqual(passage(blocks, 577), crossing);
  assert.equal(distance(crossing, 577), 22 / 40);
  assert.equal(advance(state, 580), 'ready');
  startRound(state, 580, crossing.end);
  assert.equal(distance(passage(blocks, 580), 580), 25 / 40);
  assert.equal(state.log.entries[0].minutes, 10);
  assert.equal(state.projects[0].current, 1);
  assert.equal(state.projects[0].steps[1].done, undefined);
});

test('a rest can overlap a transition or meeting without erasing the next appointment', () => {
  const state = sample('2026-12-22');
  const { blocks } = Itinerary.layout(state.plan, sampleMeetings);
  startRound(state, 585, 595);
  assert.equal(advance(state, 595), 'interrupted');
  assert.equal(state.timer.rest, undefined);
  beginRest(state, 598);
  const pad = passage(blocks, 599);
  assert.equal(pad.kind, 'pad');
  assert.equal(blocks[pad.next].title, 'Team sync');
  const meeting = passage(blocks, 600);
  assert.equal(meeting.kind, 'meeting');
  assert.equal(blocks[meeting.next].title, 'Code review');
  assert.equal(advance(state, 603), 'ready');
  assert.equal(state.timer.left, 15);
  assert.equal(state.log.running, null);
});
