import { Itinerary, type Block, type Item, type Plan } from './itinerary.ts';
import type { dayScore, Target } from './priorities.ts';
import type { Project, Workspace } from '../desk/workspace.ts';

// This is a scheduling floor, not a minimum focus round. Never turn a
// three-minute opening into a demand to start another project.
const minimum = 10;

interface Move {
  target: Target;
  id: string;
  from: number;
  minutes: number;
  left: number;
}

function ready(project: Project | undefined): Target | undefined {
  if (!project) return;
  const step = project.steps[project.current];
  if (!step.done && !step.waiting) return { project, step };
}

// Inspect the resolved day (including private busy overlays), not requested
// start times. Only the first ready booking can come forward; never jump a
// fixed start, a higher priority or the finish line for the day.
export function nextBooking(state: Workspace, blocks: Block[], minute: number, first?: Target, from = state.active) {
  for (const block of blocks) {
    if (block.end <= minute || block.kind !== 'work' || block.project === from) continue;
    const target =
      first && first.project.id === block.project
        ? first
        : ready(state.projects.find((p) => p.id === block.project));
    if (target) return { block, target };
  }
}

export function moveOnFinish(
  state: Workspace,
  blocks: Block[],
  minute: number,
  first: Target | undefined,
  uncertain: boolean,
  from = state.active,
): Move | undefined {
  if (uncertain || state.timer.rest || state.duty || state.regroup) return;
  const current = blocks.find((b) => b.start <= minute && minute < b.end);
  if (current?.kind !== 'work' || current.project !== from) return;
  const next = nextBooking(state, blocks, minute, first, from);
  if (!next || (first && first.project !== next.target.project)) return;
  const { block, target } = next;
  const id = block.ids[0];
  const item = state.plan.items.find((i) => i.id === id);
  if (!item?.flexible || item.anchored) return;
  const duration = block.end - block.start;
  // The old booking itself is also available when it abuts the opening.
  let until = minute;
  for (const b of blocks) {
    if (b.end <= minute) continue;
    if (b.kind !== 'gap' && b.project !== from && b !== block) break;
    until = b.end;
  }
  const room = until - minute;
  const minutes = room >= duration ? duration : Math.min(room, duration - minimum);
  if (minutes < minimum) return;
  return { target, id, from: block.start, minutes, left: duration - minutes };
}

// The Desk may already be on the next priority when the user chooses
// to finish the previous project. Plan against its bookings, not the cursor.
type Handoff =
  | { kind: 'ready'; target: Target; move?: Move }
  | { kind: 'later'; target: Target; at?: number }
  | { kind: 'held' | 'empty' | 'undecided' };

export function afterProject(
  state: Workspace,
  blocks: Block[],
  minute: number,
  score: ReturnType<typeof dayScore>,
  uncertain: boolean,
  from = state.active,
): Handoff {
  const booking = nextBooking(state, blocks, minute, score.first, from);
  const bookedNow = booking && booking.block.start <= minute;
  let target = bookedNow ? booking.target : score.first ?? booking?.target;
  if (!target) {
    // Cycle in project order, not back to the first project every time.
    // Prefer a project's current task to a later sibling of a held task.
    const start = state.projects.findIndex((p) => p.id === from);
    let held = false;
    let undecided = false;
    let sibling: Target | undefined;
    for (let i = 1; i < state.projects.length; i++) {
      const p = state.projects[(start + i) % state.projects.length];
      target = ready(p);
      if (target) break;
      if (p.awaitingNext) undecided = true;
      if (p.steps[p.current].waiting) {
        held = true;
        if (!sibling) {
          const step = p.steps.find((s) => !s.done && !s.waiting);
          if (step) sibling = { project: p, step };
        }
      }
    }
    target ??= sibling;
    if (!target) return { kind: held ? 'held' : undecided ? 'undecided' : 'empty' };
  }

  const reservation = booking?.target.project === target.project
    ? booking.block
    : blocks.find((b) => b.kind === 'work' && b.project === target.project.id && b.end > minute);
  const at = reservation && reservation.start > minute ? reservation.start : undefined;
  if (uncertain || state.timer.rest || state.duty || state.regroup)
    return { kind: 'later', target, at: uncertain ? undefined : at };
  let until = minute;
  for (const b of blocks) {
    if (b.end <= minute) continue;
    if (b.start > until) break;
    if (b.kind !== 'gap' && !(b.kind === 'work' && (b.project === from || b.project === target.project.id)))
      break;
    until = b.end;
  }
  if (until - minute < minimum) return { kind: 'later', target, at };
  if (at !== undefined && reservation) {
    const item = state.plan.items.find((i) => i.id === reservation.ids[0]);
    if (!item?.flexible || item.anchored) return { kind: 'later', target, at };
  }
  const move = score.won ? undefined : moveOnFinish(state, blocks, minute, score.first, false, from);
  return { kind: 'ready', target, move };
}

// Work bookings are opportunities. Only the focus log records actual effort.
// Release every remaining reservation for this project, but preserve elapsed
// portions at their real, possibly displaced, starts. Never persist busy data.
export function release(plan: Plan, blocks: Block[], id: string, minute: number, move?: Move): Plan {
  const placed = new Map(blocks.filter((b) => b.kind === 'work').map((b) => [b.ids[0], b]));
  const items: Item[] = [];
  for (const item of Itinerary.atEdit(blocks, plan, minute).items) {
    if (item.kind !== 'work') {
      items.push(item);
      continue;
    }
    const actual = placed.get(item.id);
    if (item.project === id) {
      if (item.start < minute && item.anchored)
        items.push({ ...item, end: Math.min(actual?.end ?? item.end, minute) });
    } else if (move && item.id === move.id) {
      if (move.left)
        items.push({ ...item, id: crypto.randomUUID(), start: move.from, end: move.from + move.left });
      items.push({ ...item, start: minute, end: minute + move.minutes, anchored: true });
    } else if (actual && actual.start >= minute && actual.start > item.start) {
      // Removing a reservation must not silently pull its displaced neighbors
      // into the opening, especially while a calendar is unverified.
      items.push({ ...item, start: actual.start, end: actual.end });
    } else items.push(item);
  }
  return { ...plan, items };
}
