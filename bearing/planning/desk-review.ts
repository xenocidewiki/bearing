import { addStep, detachStep } from '../projects/steps.ts';
import { needsCheck, periodStart, type ReviewAction } from '../../common/priorities/triage.ts';
import type { Archived, Project, Step, Workspace } from '../desk/workspace.ts';

// Run after rolling over an old save. A checkpoint, receipt or day last
// opened tells us nothing about when a wait or a private reminder began.
export function dateReminders(state: Workspace): void {
  for (const project of state.projects) {
    for (const step of project.steps) {
      if (step.waiting) step.waitingSince ??= state.day;
      if (step.followUp?.detail.trim()) step.followUp.since ??= state.day;
    }
  }
}

export function deskReviewItems(state: Workspace) {
  const rows: { project: Project; step: Step; archived?: string }[] = [];
  function collect(project: Project, archived?: string) {
    for (const step of project.steps) {
      if (archived) rows.push({ project, step, archived });
      else if (!step.done || step.followUp) rows.push({ project, step });
    }
    if (project.archivedSteps) {
      for (const entry of project.archivedSteps)
        rows.push({ project, step: entry.item, archived: entry.archived });
    }
  }
  for (const project of state.projects) collect(project);
  if (state.archivedProjects) for (const entry of state.archivedProjects) collect(entry.item, entry.archived);
  return rows;
}

const stale = 'This task changed or moved. Open the review again.';

function archiveGuard(state: Workspace, project: Project, step: Step): string | undefined {
  if (step.done) return 'Completed work stays in your history.';
  if (step.rank !== undefined) return 'Remove this task from today’s Main first.';
  if (state.savePoint?.step === step.id) return 'Today’s save point is here. Put the task on hold first, or archive it tomorrow.';
  if (state.duty || state.regroup || state.timer.rest) return 'Return to the Desk before archiving.';
  const active = state.active === project.id;
  if (active && project.steps[project.current] === step && (state.log.running || state.timer.left != null))
    return 'End the current round or switch projects before archiving this task.';
  if (project.steps.some((s) => s !== step && !s.done)) return;
  if (active) return 'Switch projects or add another task first. This is the last task on the Desk.';
  if (state.plan.items.some((item) => item.project === project.id))
    return 'Remove the project’s booking or add another task first.';
  if (project.steps.length > 1) return;

  // With just one step the project itself leaves the live tree. Do not
  // strand time, subprojects or the receipt from a cancelled booking.
  if (state.log.entries.some((entry) => entry.project === project.id))
    return 'This project holds time records. Add another task to keep that history available.';
  if (state.projects.some((p) => p.parentId === project.id) ||
      state.archivedProjects?.some(({ item }) => item.parentId === project.id))
    return 'Keep a task in this project for its subprojects, or move them first.';
  if (state.inbox.some((item) => item.project === project.id))
    return 'Choose “Keep in Projects” on the linked inbox receipt first.';
}

export function deskArchiveGuard(state: Workspace, step: Step): string | undefined {
  const project = state.projects.find((p) => p.steps.includes(step));
  return project ? archiveGuard(state, project, step) : stale;
}

// The sorted positions include hidden siblings. Archiving A then B and
// restoring A then B preserves their order, even after a reload.
function shelve<T>(entries: Archived<T>[], item: T, position: number, archived: string) {
  let i = 0;
  while (i < entries.length && entries[i].position <= position) {
    position++;
    i++;
  }
  entries.splice(i, 0, { item, position, archived });
}

function unshelve<T>(entries: Archived<T>[], item: T) {
  const i = entries.findIndex((entry) => entry.item === item);
  const position = entries[i].position - i;
  entries.splice(i, 1);
  return position;
}

function restore(state: Workspace, step: Step) {
  if (state.duty || state.regroup || state.timer.rest) throw new Error('Return to the Desk before restoring.');
  if (state.projects.some((p) => p.steps.some((s) => s.id === step.id))) throw new Error(stale);
  for (const project of state.projects) {
    const entries = project.archivedSteps;
    if (!entries?.some((entry) => entry.item === step)) continue;
    const index = Math.min(unshelve(entries, step), project.steps.length);
    if (!entries.length) delete project.archivedSteps;
    delete step.rank;
    addStep(project, step, false, index);
    return;
  }
  const projects = state.archivedProjects;
  const record = projects?.find(({ item }) => item.steps[0] === step || item.archivedSteps?.some((e) => e.item === step));
  if (!projects || !record || state.projects.some((p) => p.id === record.item.id)) throw new Error(stale);
  const project = record.item;
  // Restoring an earlier sibling brings only that task back. The last
  // task kept the archived project nonempty; it stays in the archive.
  if (project.steps[0] !== step) {
    const entries = project.archivedSteps!;
    shelve(entries, project.steps[0], 0, record.archived);
    unshelve(entries, step);
    project.steps[0] = step;
  }
  delete step.rank;
  state.projects.splice(unshelve(projects, project), 0, project);
  if (!projects.length) delete state.archivedProjects;
}

export function reviewStep(state: Workspace, step: Step, decision: ReviewAction): void {
  if (decision.kind === 'restore') return restore(state, step);
  const project = state.projects.find((p) => p.steps.includes(step));
  if (!project) throw new Error(stale);
  if (decision.kind === 'check') {
    if (!needsCheck(step, state.day)) throw new Error('This follow-up is no longer due.');
    (step.triage ??= {}).checkedOn = state.day;
  } else if (decision.kind === 'classify') {
    if (step.done) throw new Error('This task has already been completed.');
    const triage = (step.triage ??= {});
    triage.quadrant = decision.quadrant;
    triage[decision.period] = periodStart(decision.period, state.day);
  } else if (decision.kind === 'archive') {
    const reason = archiveGuard(state, project, step);
    if (reason) throw new Error(reason);
    if (project.steps.length > 1) {
      const index = detachStep(project, step);
      shelve(project.archivedSteps ??= [], step, index, state.day);
    } else {
      const index = state.projects.indexOf(project);
      state.projects.splice(index, 1);
      shelve(state.archivedProjects ??= [], project, index, state.day);
      const recent = state.history.indexOf(project.id);
      if (recent >= 0) state.history.splice(recent, 1);
    }
  }
}
