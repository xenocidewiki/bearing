import { Effort } from './effort.ts';
import type { Workspace } from '../desk/workspace.ts';
import type { Scene } from '../worlds/world.ts';

export interface Rhythm {
  short: number;
  long: number;
  every: number;
  rounds: number;
  left?: number;
  until?: number;
  rest?: { start: number; end: number; long: boolean };
  ready?: boolean;
}
export function rhythm(): Rhythm {
  return { short: 5, long: 15, every: 4, rounds: 0 };
}
export function resetRound({ timer }: Workspace) {
  delete timer.left;
  delete timer.until;
  delete timer.rest;
  delete timer.ready;
}
export function startRound(state: Workspace, t: number, until?: number) {
  const remaining = state.timer.left ?? state.pace;
  resetRound(state);
  state.timer.until = until;
  Effort.start(state.log, state.day, t, state.active, remaining);
}
export function pauseRound(state: Workspace, t: number, reason = 'pause') {
  const session = state.log.running;
  if (!session) return;
  state.timer.left = session.goal - Math.max(0, t - session.t);
  delete state.timer.until;
  Effort.stop(state.log, state.day, t, reason);
}
export function beginRest(state: Workspace, t: number, long = false) {
  pauseRound(state, t, 'break');
  const rhythm = state.timer;
  rhythm.rest = { start: t, end: t + (long ? rhythm.long : rhythm.short), long };
  delete rhythm.ready;
}
export function endRest({ timer }: Workspace) {
  delete timer.rest;
  timer.ready = true;
}
export function finishAt(state: Workspace) {
  const run = state.log.running;
  return run ? Math.min(run.t + run.goal, state.timer.until ?? Infinity) : state.timer.rest?.end;
}

// Process late callbacks at the original deadline. A background tab cannot earn work,
// run a second focus cycle or miss a calendar stop just because it woke up late.
export function advance(state: Workspace, t: number) {
  const { timer, log, day } = state,
    run = log.running;
  const deadline = finishAt(state);
  if (deadline == null || t < deadline) return;
  if (run) {
    if (deadline < run.t + run.goal) {
      pauseRound(state, deadline, 'calendar');
      return 'interrupted';
    }
    Effort.stop(log, day, deadline, 'focus');
    timer.rounds++;
    resetRound(state);
    beginRest(state, deadline, timer.rounds % timer.every === 0);
  }
  if (timer.rest && t >= timer.rest.end) {
    endRest(state);
    return 'ready';
  }
  return timer.rest?.long ? 'long' : 'short';
}
export function setRhythm(
  state: Workspace,
  t: number,
  focus: number,
  settings: Pick<Rhythm, 'short' | 'long' | 'every'>,
) {
  const { timer, log } = state;
  const delta = focus - state.pace;
  Object.assign(timer, settings);
  state.pace = focus;
  if (timer.rest) timer.rest.end = timer.rest.start + (timer.rest.long ? timer.long : timer.short);
  if (timer.left != null) {
    timer.left += delta;
    if (timer.left <= 0) delete timer.left;
  }
  if (log.running) log.running.goal = Math.max(t - log.running.t, log.running.goal + delta);
  return advance(state, t);
}
export function progress(state: Workspace, t: number) {
  const { timer, log, pace } = state;
  const remaining = timer.rest
    ? timer.rest.end - t
    : log.running
      ? log.running.t + log.running.goal - t
      : (timer.left ?? pace);
  const length = timer.rest ? timer.rest.end - timer.rest.start : pace;
  const phase: Scene['phase'] = state.closed
    ? 'closed'
    : timer.rest
      ? 'break'
      : log.running
        ? 'focus'
        : timer.left != null
          ? 'paused'
          : timer.ready
            ? 'ready'
            : 'idle';
  return {
    phase,
    remaining: Math.max(0, remaining),
    fraction: Math.max(0, Math.min(1, 1 - remaining / length)),
  };
}
