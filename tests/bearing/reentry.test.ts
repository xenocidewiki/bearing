import assert from 'node:assert/strict';
import test from 'node:test';
import { Itinerary } from '../../bearing/planning/itinerary.ts';
import { draftExcerpt, returnPlan } from '../../bearing/interruptions/reentry.ts';
import { fresh, newProject } from '../../bearing/desk/workspace.ts';

const day = '2026-12-22';

test('a named switch belongs only to the current verified slot, not its padding or a later hold', () => {
  const parked = newProject('Brief');
  const review = newProject('Review');
  const state = fresh(day, parked, 540, 780);
  state.projects.push(review);
  state.plan.items.push(
    { id: 'review', kind: 'work', start: 625, end: 650, title: review.title, project: review.id },
    { id: 'hold', kind: 'break', start: 650, end: 665, title: 'Walk' },
  );
  const { blocks } = Itinerary.layout(state.plan, [
    { id: 'sync', kind: 'meeting', start: 600, end: 620, title: 'Sync' },
  ]);
  const plan = (minute: number, stale = false) => returnPlan(state, parked, blocks, minute, stale);
  assert.match(plan(624).now, /transition/i);
  assert.equal(plan(624).switchTo, undefined);
  assert.equal(plan(625).switchTo, review);
  assert.match(plan(649).next, /1 min left/);
  assert.match(plan(650).now, /hold/i);
  assert.equal(plan(650).switchTo, undefined);
  assert.equal(plan(625, true).switchTo, undefined);
  assert.match(plan(625, true).now, /unverified/i);
  assert.doesNotMatch(plan(700, true).now, /open/i);
  state.hidden = true;
  const hidden = plan(630);
  assert.equal(hidden.switchTo, review);
  assert.doesNotMatch(hidden.now + hidden.next, /\d|minutes?/i);
  assert.equal(state.active, parked.id);
  for (const step of review.steps) step.done = day;
  assert.equal(plan(630).switchTo, undefined);
});

test('before the workday and beyond the last window do not borrow the nearest work slot', () => {
  const parked = newProject('Brief');
  const scheduled = newProject('Review');
  const state = fresh(day, parked, 540, 600);
  state.projects.push(scheduled);
  const { blocks } = Itinerary.layout({
    start: 540,
    end: 600,
    pad: 0,
    items: [{ id: 'one', kind: 'work', start: 540, end: 600, title: scheduled.title, project: scheduled.id }],
  });
  assert.equal(returnPlan(state, parked, blocks, 539, false).switchTo, undefined);
  assert.equal(returnPlan(state, parked, blocks, 540, false).switchTo, scheduled);
  const after = returnPlan(state, parked, blocks, 600, false);
  assert.equal(after.switchTo, undefined);
  assert.match(after.now, /over/i);
});

test('a long draft returns to the exact selection or caret, not its first lines', () => {
  const prefix = 'Unrelated opening\n'.repeat(100) + 'Cost: ';
  const selection = 'a staged rollout';
  const text = prefix + selection + ' takes longer.\n' + 'Later\n'.repeat(100);
  const excerpt = draftExcerpt(text, prefix.length, prefix.length + selection.length);
  assert.equal(excerpt.selected, selection);
  assert.match(excerpt.before, /Cost: $/);
  assert.match(excerpt.after, /^ takes longer/);
  const caret = draftExcerpt(text, text.length, text.length);
  assert.match(caret.before, /Later\n$/);
  assert.doesNotMatch(caret.before, /Unrelated/);
  assert.equal(caret.selected, '');
  assert.equal(caret.after, '');
});
