import test from 'node:test';
import assert from 'node:assert/strict';
import { Itinerary, restoreBookings, type Kind } from '../../bearing/planning/itinerary.ts';
const { layout, room } = Itinerary;

function item<K extends Kind>(id: string, kind: K, start: number, end: number) {
  return { id, kind, start, end, title: id };
}

test('a legacy local meeting cannot reserve time or survive a calendar disconnect', () => {
  const work = item('report', 'work', 555, 585);
  const wrap = item('wrap', 'close', 670, 680);
  const old = item('old', 'meeting', 555, 610);
  const plan = { start: 540, end: 680, pad: 5, items: restoreBookings([old, work, wrap]) };
  const busy = item('busy', 'meeting', 565, 590);
  const when = (events: (typeof busy)[]) => layout(plan, events).blocks.find((b) => b.kind === 'work')?.start;
  assert.equal(when([]), 555);
  assert.equal(when([busy]), 595);
  assert.equal(when([]), 555);
  assert.deepEqual(plan.items, [work, wrap]);
});

test('late cancellation cannot place upcoming work in a gap that already passed', () => {
  const draft = item('draft', 'work', 570, 595);
  const plan = { start: 540, end: 690, pad: 5, items: [draft] };
  const before = layout(plan, [item('sync', 'meeting', 580, 610)]).blocks;
  assert.equal(before.find((b) => b.kind === 'work')?.start, 615);
  const next = Itinerary.atEdit(before, plan, 600);
  const placed = layout(next).blocks.find((b) => b.kind === 'work');
  assert.deepEqual([placed?.start, placed?.end], [600, 625]);
});

test('a new meeting clips an active window without replaying it or moving the next review', () => {
  const plan = {
    start: 540,
    end: 720,
    pad: 5,
    items: [item('draft', 'work', 555, 595), item('review', 'work', 625, 650)],
  };
  const next = Itinerary.atEdit(layout(plan).blocks, plan, 570);
  const work = layout(next, [item('new', 'meeting', 582, 600)]).blocks.filter((b) => b.kind === 'work');
  assert.deepEqual(
    work.map((b) => [b.ids[0], b.start, b.end]),
    [
      ['draft', 555, 577],
      ['review', 625, 650],
    ],
  );
  const cancelled = Itinerary.atEdit(work, plan, 571);
  assert.equal(layout(cancelled).blocks.find((b) => b.kind === 'work')?.end, 595);
});

test('a previously shifted work block stays at its actual start on a later edit', () => {
  const draft = item('draft', 'work', 570, 595);
  const plan = { start: 540, end: 690, pad: 5, items: [draft] };
  const next = Itinerary.atEdit(layout(plan, [item('sync', 'meeting', 580, 610)]).blocks, plan, 645);
  const work = layout(next).blocks.filter((b) => b.kind === 'work');
  assert.deepEqual(
    work.map((b) => [b.start, b.end]),
    [[615, 640]],
  );
});

test('a late conflict cannot turn already-started work into another full round on the next update', () => {
  const request = item('draft', 'work', 555, 595);
  const plan = { start: 540, end: 930, pad: 5, items: [request] };
  const conflict = item('late', 'meeting', 540, 605);
  const clipped = Itinerary.atEdit(layout(plan).blocks, plan, 570);
  const hidden = layout(clipped, [conflict]);
  assert.deepEqual(hidden.unplaced, ['draft']);
  const revised = Itinerary.atEdit(hidden.blocks, clipped, 571);
  const calendar = [conflict, item('other', 'meeting', 720, 760)];
  assert.deepEqual(layout(revised, calendar).unplaced, ['draft']);
  const resized = Itinerary.atEdit(hidden.blocks, { ...plan, items: [{ ...request, end: 580 }] }, 575, revised.items[0]);
  assert.deepEqual(layout(resized, calendar).unplaced, ['draft']);
  const requested = Itinerary.atEdit(
    hidden.blocks,
    { ...revised, items: [{ ...revised.items[0], start: 580, end: 620 }] },
    575,
    revised.items[0],
  );
  const moved = layout(requested, calendar).blocks.find((b) => b.kind === 'work');
  assert.deepEqual([moved?.start, moved?.end], [610, 650]);
});

test('saving and resizing a started booking keep its effective start; only moving requests a fresh slot', () => {
  const draft = item('draft', 'work', 555, 595);
  const plan = { start: 540, end: 780, pad: 5, items: [draft, item('review', 'work', 625, 650)] };
  const busy = [item('sync', 'meeting', 600, 620)];
  const original = layout(plan, busy).blocks;
  function save(start: number, end: number) {
    const next = { ...plan, items: [{ ...draft, start, end }, plan.items[1]] };
    return layout(Itinerary.atEdit(original, next, 565, draft), busy).blocks;
  }
  assert.deepEqual(save(555, 595), original);
  const work = (start: number, end: number) =>
    save(start, end).filter((b) => b.kind === 'work').map((b) => [b.ids[0], b.start, b.end]);
  assert.deepEqual(work(555, 580), [['draft', 555, 580], ['review', 625, 650]]);
  assert.deepEqual(work(555, 615), [['draft', 555, 595], ['review', 625, 650]]);
  assert.deepEqual(work(570, 610), [['draft', 625, 665], ['review', 665, 690]]);
});

test('duration edits and undo use the displaced start, even after removal, without restoring busy time', () => {
  const draft = item('draft', 'work', 570, 595);
  const plan = { start: 540, end: 780, pad: 5, items: [draft] };
  const original = layout(plan, [item('old', 'meeting', 580, 610)]).blocks;
  const resized = Itinerary.atEdit(original, { ...plan, items: [{ ...draft, end: 605 }] }, 625, draft);
  const times = (blocks: typeof original) => blocks.filter((b) => b.kind === 'work').map((b) => [b.start, b.end]);
  assert.deepEqual(times(layout(resized).blocks), [[615, 650]]);
  const undo = Itinerary.undoPoint(original, plan, 625);
  const removed = layout({ ...plan, items: [] }).blocks;
  const restored = undo(removed, 630);
  assert.deepEqual(times(layout(restored).blocks), [[615, 640]]);
  const busy = Object.freeze(item('new', 'meeting', 639, 670));
  assert.deepEqual(times(layout(restored, [busy]).blocks), [[615, 634]]);
  assert.deepEqual(layout(restored, [item('new', 'meeting', 610, 670)]).unplaced, ['draft']);
  assert.deepEqual(times(layout(undo(layout(resized).blocks, 645)).blocks), [[615, 640]]);
});

test('undo preserves unrelated work that began after an edit rather than replaying it from now', () => {
  const plan = { start: 540, end: 720, pad: 0, items: [
    item('write', 'work', 555, 595), item('review', 'work', 610, 635),
  ] };
  const undo = Itinerary.undoPoint(layout(plan).blocks, plan, 565);
  const moved = layout({ ...plan, items: [item('write', 'work', 580, 600), plan.items[1]] }).blocks;
  assert.deepEqual(layout(undo(moved, 620)).blocks, layout(plan).blocks);
});

test('touching and overlapping meetings merge; real events outrank shared padding', () => {
  const { blocks } = layout(
    {
      start: 10,
      end: 130,
      pad: 8,
      items: [
        item('rest', 'break', 16, 25),
        item('lunch', 'break', 65, 75),
        item('finish', 'close', 115, 140),
      ],
    },
    [
      item('c', 'meeting', 50, 70),
      item('a', 'meeting', 20, 40),
      item('b', 'meeting', 40, 60),
      item('call', 'meeting', 85, 110),
    ],
  );
  assert.deepEqual(
    blocks.map((b) => [b.kind, b.start, b.end, ...b.ids]),
    [
      ['gap', 10, 12],
      ['pad', 12, 16],
      ['break', 16, 20, 'rest'],
      ['meeting', 20, 70, 'a', 'b', 'c'],
      ['break', 70, 75, 'lunch'],
      ['pad', 75, 85],
      ['meeting', 85, 110, 'call'],
      ['pad', 110, 115],
      ['close', 115, 130, 'finish'],
    ],
  );
  assert.equal(blocks[3].title, 'Meeting');
  assert.equal(blocks[6].title, 'call');
});

test('moving or cancelling a meeting restores the original private request', () => {
  const work = { ...item('draft', 'work', 20, 45), project: 'book' };
  const plan = { start: 0, end: 100, pad: 5, items: [work] };
  const calendar = [item('call', 'meeting', 30, 40)];
  const placement = () => layout(plan, calendar).blocks.find((b) => b.kind === 'work');
  const requested = { kind: 'work', start: 20, end: 45, ids: ['draft'], title: 'draft', project: 'book' };
  assert.deepEqual(placement(), { ...requested, start: 45, end: 70 });
  calendar[0] = item('call', 'meeting', 70, 80);
  assert.deepEqual(placement(), requested);
  calendar.shift();
  assert.deepEqual(placement(), requested);
});

test('room crosses work and gaps but never borrows time beyond protection or day edges', () => {
  const { blocks } = layout(
    {
      start: 10,
      end: 100,
      pad: 5,
      items: [item('draft', 'work', 13, 27), item('read', 'work', 30, 40), item('walk', 'break', 75, 80)],
    },
    [item('early', 'meeting', 2, 8), item('call', 'meeting', 50, 60)],
  );
  for (const t of [9.5, 10, 12.9, 45, 51.5, 60, 75, 100, 101]) {
    assert.equal(room(blocks, t), t);
  }
  assert.equal(room(blocks, 13), 45);
  assert.equal(room(blocks, 28.5), 45);
  assert.equal(room(blocks, 65), 75);
  assert.equal(room(blocks, 80), 100);
});

test('no full window leaves work unplaced, not split, shortened or pulled earlier', () => {
  const { blocks, unplaced } = layout(
    {
      start: 0,
      end: 90,
      pad: 0,
      items: [
        item('later', 'work', 21, 39),
        item('first', 'work', 20, 38),
        item('second', 'work', 20, 40),
        item('small', 'work', 22, 37),
        item('rest', 'break', 30, 40),
        item('finish', 'close', 80, 90),
      ],
    },
    [item('call', 'meeting', 55, 60)],
  );
  assert.deepEqual(unplaced, ['second', 'later']);
  assert.deepEqual(
    blocks.filter((b) => b.kind === 'work').map((b) => [b.ids[0], b.start, b.end]),
    [
      ['small', 40, 55],
      ['first', 60, 78],
    ],
  );
});
