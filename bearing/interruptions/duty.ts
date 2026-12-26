import { advance, endRest, pauseRound } from '../focus/pomodoro.ts';
import type { Workspace } from '../desk/workspace.ts';

// These two effort buckets are separate from project UUIDs. No ticket,
// incident identifier or other operational detail is needed to switch.
export const dutyTitles = { incident: 'Incident response', queue: 'SOC response' };
export type ResponseKind = keyof typeof dutyTitles;
export interface Duty {
  kind: ResponseKind;
  since: number;
  day: string;
}

export function toggleCoverage(state: Workspace) {
  state.onQueue = !state.onQueue;
  if (state.onQueue) state.covered = true;
}

// Keep the project, its draft and the remaining round in place. A queue
// response can escalate, but a second hotkey must never demote an incident.
export function interrupt(state: Workspace, kind: ResponseKind, t: number, parkProject = true) {
  if (state.duty) {
    if (state.duty.kind === 'incident' || kind === 'queue') return;
    endDuty(state, t);
  } else {
    // An escalation stays anchored to the first interruption, not the handoff.
    if (!state.regroup && parkProject) {
      const p = state.projects.find((p) => p.id === state.active)!;
      const item = p.steps[p.current];
      if (!item.done && !item.waiting) {
        state.savePoint = { project: p.id, step: item.id, at: t, day: state.day };
      } else delete state.savePoint;
    }
    advance(state, t);
    pauseRound(state, t, 'interrupted');
    if (state.timer.rest) endRest(state);
  }
  state.closed = false;
  state.duty = { kind, since: t, day: state.day };
}

// No end time on reload. Keep an editable unknown, not a fabricated shift.
export function endDuty(state: Workspace, t?: number) {
  const duty = state.duty;
  if (!duty) return;
  const { kind, day, since } = duty;
  const elapsed = day === state.day && t != null ? t - since : NaN;
  state.log.entries.push({
    day,
    project: kind,
    since,
    // Several short pickups can add up to real work. Round once to seconds,
    // not to whole minutes per pickup; null is reserved for unknown spans.
    minutes: elapsed >= 0 ? Math.round(elapsed * 60) / 60 : null,
    reason: 'response',
    confirmed: false,
  });
  delete state.duty;
  if (kind === 'incident' || t == null || day !== state.day) state.regroup = true;
}
