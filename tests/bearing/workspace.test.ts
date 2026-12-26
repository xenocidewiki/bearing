import test from 'node:test';
import assert from 'node:assert/strict';
import { Effort } from '../../bearing/focus/effort.ts';
import { dailyWorld, worldNames } from '../../bearing/worlds/catalog.ts';
import { Itinerary, type Plan } from '../../bearing/planning/itinerary.ts';
import { boundary, changeProject, fresh, newProject, nextDay } from '../../bearing/desk/workspace.ts';

test('worlds rotate on local dates across DST and month boundaries, unless pinned', () => {
  const state = fresh('2026-03-28', newProject('Brief'), 540, 1020);
  const first = state.world;
  const choices = new Set([first]);
  const date = (offset: number) => new Date(Date.UTC(2026, 2, 28 + offset)).toISOString().slice(0, 10);
  for (let i = 1; i < worldNames.length; i++) {
    const day = date(i);
    nextDay(state, day);
    choices.add(state.world);
    assert.equal(state.world, fresh(day, state.projects[0], 540, 1020).world);
  }
  assert.deepEqual(choices, new Set(worldNames));
  state.world = worldNames.find((name) => name !== first)!;
  nextDay(state, date(worldNames.length));
  assert.equal(state.world, first);
  assert.equal(dailyWorld('1969-12-31'), worldNames.at(-1));
  state.fixedWorld = 'maze';
  nextDay(state, date(worldNames.length + 1));
  assert.equal(state.world, 'maze');
  nextDay(state, date(worldNames.length + 2));
  assert.equal(state.world, 'maze');
});

test('meeting time and usable work time are different, including tiny gaps', () => {
  const plan: Plan = {
    start: 540,
    end: 750,
    pad: 5,
    items: [],
  };
  const { blocks } = Itinerary.layout(plan, [
    { id: 'meeting', kind: 'meeting', title: 'Team sync', start: 600, end: 615 },
  ]);
  assert.deepEqual(boundary(blocks, 578), {
    until: 595,
    label: '17 min open',
    detail: '5 min to switch · Team sync at 10:00',
  });
  assert.equal(boundary(blocks, 597).until, 597);
  assert.equal(boundary(blocks, 610).label, 'Team sync');
  assert.equal(boundary(blocks, 616).label, 'Transition');
  assert.equal(boundary(blocks, 620).until, 750);
  assert.equal(boundary(blocks, 750).until, 750);
});

test('a review ends the current focus window even when no meeting intervenes', () => {
  const { blocks } = Itinerary.layout({
    start: 510,
    end: 1020,
    pad: 5,
    items: [{ id: 'review', title: 'Review', kind: 'work', start: 600, end: 625 }],
  });
  assert.deepEqual(boundary(blocks, 575), { until: 600, label: '25 min open', detail: 'Review at 10:00' });
});

test('a switch preserves the actual unfinished passage, not the most recently viewed project', () => {
  const a = newProject('Brief', 'writing'),
    b = newProject('Help', 'help'),
    c = newProject('Review', 'review');
  const state = fresh('2026-12-21', a, 540, 1020);
  state.projects.push(b, c);
  a.current = 1;
  a.steps[1].text = 'One reason to phase this is';
  a.steps[1].selection = [4, 10];
  Effort.start(state.log, state.day, 541, a.id, 25);
  changeProject(state, b.id, 552);
  changeProject(state, c.id, 559);
  changeProject(state, a.id, 580);
  assert.deepEqual(state.history, [c.id, b.id]);
  assert.equal(state.log.running, null);
  assert.deepEqual(
    state.log.entries.map((e) => [e.project, e.minutes, e.confirmed]),
    [[a.id, 11, false]],
  );
  const back = state.projects.find((p) => p.id === state.active)!;
  assert.equal(back.steps[back.current].text, 'One reason to phase this is');
  assert.deepEqual(back.steps[back.current].selection, [4, 10]);
  assert.equal(back.steps[back.current].done, undefined);
});

test('a week away cannot turn into elapsed effort or a repeated booking', () => {
  const work = newProject('Design');
  const state = fresh('2026-12-21', work, 540, 1020);
  state.inbox.push({ id: 'a', shelf: 'inbox', text: 'Can you help on Friday?' });
  state.plan.items.push({ id: 'draft', kind: 'work', title: 'Draft', start: 630, end: 680 });
  Effort.start(state.log, state.day, 585, work.id, 20);
  nextDay(state, '2026-12-28');
  assert.equal(state.log.entries[0].minutes, null);
  assert.equal(state.log.running, null);
  assert.equal(state.inbox[0].text, 'Can you help on Friday?');
  assert.deepEqual(
    state.plan.items.map((i) => i.kind),
    ['close'],
  );
});
