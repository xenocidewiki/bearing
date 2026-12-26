import { followUpAge, needsCheck, reviewRank } from '../../common/priorities/triage.ts';
import type { Project, Step, Workspace } from '../desk/workspace.ts';

export interface Target {
  project: Project;
  step: Step;
}

// Rank lives on the action, not its position in a project's editable path.
// The finish is derived from actual completions, so reopening a step undoes it.
export function dayScore(state: Workspace) {
  let steps = 0,
    main = 0,
    done = 0;
  let first: Target | undefined;
  for (const project of state.projects) {
    for (const step of project.steps) {
      if (step.done === state.day) steps++;
      if (step.rank === undefined) continue;
      main++;
      if (step.done === state.day) done++;
      else if (!step.waiting && (!first || step.rank < first.step.rank!)) first = { project, step };
    }
  }
  return { steps, main, done, first, extras: steps - done, won: main > 0 && done === main };
}

// Only the age goes on shared surfaces like the picker and the task board.
// Reminder text stays in the private editor and review.
export function reviewCue(step: Step, day: string) {
  const age = followUpAge(step, day);
  if (!age) return '';
  return `${needsCheck(step, day) ? 'Check due' : 'Follow-up'} · ${age} ${age === 1 ? 'day' : 'days'}`;
}

export function compareSuggestions(a: Step, b: Step, day: string) {
  if (a.waiting && b.waiting) {
    const due = Number(needsCheck(b, day)) - Number(needsCheck(a, day));
    if (due) return due;
  }
  return reviewRank(a, day) - reviewRank(b, day);
}

export function openTargets(state: Workspace) {
  const main: Target[] = [],
    other: Target[] = [],
    later: Target[] = [],
    held: Target[] = [];
  for (const project of state.projects) {
    for (const step of project.steps) {
      if (step.done) continue;
      const list = step.waiting
        ? held
        : step.rank !== undefined
          ? main
          : step === project.steps[project.current]
            ? other
            : later;
      list.push({ project, step });
    }
  }
  main.sort((a, b) => a.step.rank! - b.step.rank!);
  // Stable ties retain the project cursors first, then the rest of each path.
  const compare = (a: Target, b: Target) => compareSuggestions(a.step, b.step, state.day);
  held.sort(compare);
  return { main, other: other.concat(later).sort(compare), held };
}

function edgeRank(state: Workspace, first: boolean) {
  let edge = 0;
  for (const p of state.projects)
    for (const s of p.steps)
      if (s.rank !== undefined) edge = first ? Math.min(edge, s.rank) : Math.max(edge, s.rank);
  return edge;
}

// A pasted list has one decision about today's scope, not one per line.
export function appendMain(state: Workspace, tasks: Step[]) {
  if (state.closed || dayScore(state).won) return;
  let rank = edgeRank(state, false);
  for (const task of tasks) if (!task.done && task.rank === undefined) task.rank = ++rank;
}

export function prioritize(
  state: Workspace,
  step: Step,
  op: 'first' | 'add' | 'drop' | 'up' | 'down' | 'extend' | number,
) {
  if (step.done || state.closed || (op !== 'extend' && dayScore(state).won)) return;
  if (op === 'drop') {
    delete step.rank;
    return;
  }
  if (op === 'first' || op === 'add' || op === 'extend') {
    if (step.rank !== undefined) return;
    step.rank = edgeRank(state, op === 'first') + (op === 'first' ? -1 : 1);
    return;
  }
  const { main } = openTargets(state);
  const i = main.findIndex((item) => item.step === step);
  if (i < 0) return;
  // Rotate only the ready steps; a held step keeps its place until resumed.
  const to = typeof op === 'number' ? op : i + (op === 'up' ? -1 : 1);
  if (!main[to] || to === i) return;
  const stride = to > i ? 1 : -1;
  const rank = main[to].step.rank;
  for (let j = to; j !== i; j -= stride) main[j].step.rank = main[j - stride].step.rank;
  step.rank = rank;
}
