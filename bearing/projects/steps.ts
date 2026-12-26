import { advance, pauseRound } from '../focus/pomodoro.ts';
import { dayScore, openTargets, type Target } from '../planning/priorities.ts';
import type { Project, Step, Workspace } from '../desk/workspace.ts';

export type TaskStatus = 'open' | 'held' | 'done';

export function stepName(item: Step) {
  return item.label && item.label !== 'Next move' ? item.label : item.action;
}

export function move(item: Step) {
  return item.starter === 'active' ? item.hint : item.action;
}

export function finished(p: Project) {
  return !p.awaitingNext && p.steps.every((s) => s.done);
}

export function startSmall(p: Project) {
  const item = p.steps[p.current];
  if (item.done || item.waiting) return false;
  if (!item.hint && (item.trace?.link || p.trace?.link)) item.hint = 'Open the source and find the request.';
  if (!item.hint) return false;
  item.starter = 'active';
  return true;
}

export function addStep(p: Project, item: Step, select: boolean, index = p.steps.length) {
  const replace = select || !!p.steps[p.current].done;
  p.steps.splice(index, 0, item);
  if (replace) p.current = index;
  else if (index <= p.current) p.current++;
  delete p.awaitingNext;
}

export function reorderTask(p: Project, item: Step, position: number) {
  const from = p.steps.indexOf(item);
  if (from === position || position < 0 || position >= p.steps.length) return false;
  const active = p.steps[p.current];
  p.steps.splice(from, 1);
  p.steps.splice(position, 0, item);
  p.current = p.steps.indexOf(active);
  return true;
}

// Filing and archiving can both remove a step from a path with siblings.
// Leaving only completed steps still requires an explicit project decision.
export function detachStep(from: Project, task: Step) {
  const current = from.steps[from.current];
  const next = current === task ? from.steps[nextIndex(from)] : current;
  const index = from.steps.indexOf(task);
  from.steps.splice(index, 1);
  const replacement = next ?? from.steps.find((s) => s.waiting);
  from.current = replacement ? from.steps.indexOf(replacement) : from.steps.length - 1;
  if (!replacement) from.awaitingNext = true;
  return index;
}

// Correcting a filing moves the actual task, not its text. It keeps its rank,
// source, hold, draft and save point. Earlier time stays on the original job.
export function fileTask(state: Workspace, from: Project, task: Step, to: Project, t: number) {
  if (from === to || from.steps.length === 1 || task.done) return;
  if (from.steps[from.current] === task && state.active === from.id) {
    advance(state, t);
    pauseRound(state, t, 'switch');
  }
  detachStep(from, task);
  if (state.savePoint?.step === task.id) state.savePoint.project = to.id;
  addStep(to, task, false);
}

export function reopen(p: Project, item: Step) {
  delete p.awaitingNext;
  p.current = p.steps.indexOf(item);
  delete item.done;
}

// The preview and the actual completion must agree, including when the
// user jumps ahead and the remaining work wraps back to the beginning.
export function nextIndex(p: Project) {
  for (let offset = 1; offset < p.steps.length; offset++) {
    const i = (p.current + offset) % p.steps.length;
    if (!p.steps[i].done && !p.steps[i].waiting) return i;
  }
  return -1;
}

// Preview the same handoff that Q commits. Main can span projects and the
// current task may be in the middle of it, not necessarily at the front.
export function nextAfterHold(state: Workspace, project: Project): Target | undefined {
  const current = project.steps[project.current];
  const { main, other } = openTargets(state);
  const index = main.findIndex(({ step }) => step === current);
  const next = main[index + 1] ?? main[0];
  if (next && next.step !== current) return next;
  const sibling = nextIndex(project);
  return sibling < 0 ? other.find(({ step }) => step !== current) : { project, step: project.steps[sibling] };
}

export function takeBranch(p: Project, item: Step) {
  if (p.steps[p.current].done) addStep(p, item, true);
  else p.steps.splice(p.current, 0, item);
}

function clearSavePoint(state: Workspace, item: Step) {
  if (state.savePoint?.step === item.id) delete state.savePoint;
}

export const deferred = 'Set aside for later';

function hold(state: Workspace, item: Step, reason: string) {
  if (!item.waiting || !item.waitingSince) item.waitingSince = state.day;
  item.waiting = reason.trim() || deferred;
  clearSavePoint(state, item);
}

export function clearHold(item: Step) {
  delete item.waiting;
  delete item.waitingSince;
}

export function park(state: Workspace, p: Project, t: number, reason: string) {
  advance(state, t);
  pauseRound(state, t, 'blocked');
  hold(state, p.steps[p.current], reason);
}

function advancePath(p: Project): 'step' | 'last' {
  if (!p.steps[p.current].done) return 'step';
  const next = nextIndex(p);
  if (next >= 0) {
    p.current = next;
    return 'step';
  }
  // No ready work is not the same as finishing the path. Show the hold,
  // with its draft intact and focus stopped, until the user resumes it.
  const waiting = p.steps.findIndex((s) => s.waiting);
  if (waiting >= 0) p.current = waiting;
  else p.awaitingNext = true;
  return 'last';
}

function finishStep(state: Workspace, p: Project, item: Step, t: number, pauseAtEnd: boolean) {
  item.done = state.day;
  clearSavePoint(state, item);
  const result = advancePath(p);
  // A round belongs to the project, not each step. But optional work never
  // extends a round past today's last commitment, wherever it was completed.
  if ((pauseAtEnd && result === 'last') || (item.rank !== undefined && dayScore(state).won)) {
    advance(state, t);
    pauseRound(state, t, 'step');
  }
  return result;
}

function canChange(state: Workspace, p: Project, item: Step, source: 'desk' | 'board') {
  if (state.closed || state.duty || state.regroup) return false;
  if (source === 'desk') return !item.waiting && !item.done;
  return !state.timer.rest && state.projects.includes(p) && p.steps.includes(item);
}

// A starter uses its parent's draft. It never advances the path or the timer.
export function complete(state: Workspace, p: Project, t: number) {
  const item = p.steps[p.current];
  if (!canChange(state, p, item, 'desk')) return;
  if (item.starter === 'active') {
    item.starter = 'done';
    return 'starter';
  }
  return finishStep(state, p, item, t, true);
}

// Moving a card changes its status, not which work the user chose to do.
export function moveTask(
  state: Workspace,
  target: Target,
  to: TaskStatus,
  t: number,
): { undo: () => boolean } | undefined {
  const { project: p, step: item } = target;
  if (!canChange(state, p, item, 'board')) return;
  const { done, waiting, waitingSince, starter } = item;
  if (to === (done ? 'done' : waiting ? 'held' : 'open')) return;

  const { day, savePoint } = state;
  const { current, awaitingNext } = p;
  const cursor = p.steps[current];
  const active = p.id === state.active && cursor === item;
  if (to === 'done') {
    clearHold(item);
    if (starter === 'active') item.starter = 'done';
    finishStep(state, p, item, t, active);
  } else {
    if (cursor.done) reopen(p, item);
    else delete item.done;
    if (to === 'open') clearHold(item);
    else if (active) park(state, p, t, '');
    else hold(state, item, '');
  }

  // Only invert fields owned by this move. A hold's reason may be edited
  // inline; elapsed time and a stopped round are never rewound.
  const count = p.steps.length;
  const afterCursor = p.steps[p.current];
  const afterAwaiting = p.awaitingNext;
  const afterDone = item.done;
  const afterSince = item.waitingSince;
  const afterStarter = item.starter;
  const afterPoint = state.savePoint;
  let used = false;
  return {
    undo() {
      if (
        used ||
        state.day !== day ||
        !canChange(state, p, item, 'board') ||
        p.steps.length !== count ||
        p.steps[current] !== cursor ||
        p.steps[p.current] !== afterCursor ||
        p.awaitingNext !== afterAwaiting ||
        item.done !== afterDone ||
        item.waitingSince !== afterSince ||
        item.starter !== afterStarter ||
        !!item.waiting !== (to === 'held') ||
        state.savePoint !== afterPoint
      )
        return false;

      used = true;
      if (done) item.done = done;
      else delete item.done;
      clearHold(item);
      if (waiting) item.waiting = waiting;
      if (waitingSince) item.waitingSince = waitingSince;
      if (starter === 'active') item.starter = starter;
      p.current = current;
      if (awaitingNext) p.awaitingNext = true;
      else delete p.awaitingNext;
      if (savePoint && !afterPoint) state.savePoint = savePoint;
      return true;
    },
  };
}
