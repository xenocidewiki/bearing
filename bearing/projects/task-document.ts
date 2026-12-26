import { handoffFor } from '../desk/handoff.ts';
import { finished } from './steps.ts';
import type { Project, Step, Trace, Workspace } from '../desk/workspace.ts';

// Older saves assigned IDs only on interruption. Keep those IDs: save points
// already refer to them, even if two tasks have exactly the same action.
export function restoreTaskIds(projects: Project[]) {
  for (const p of projects) for (const task of p.steps) task.id ??= crypto.randomUUID();
}

// Explicit public fields only. In particular a remote envelope can contain
// full messages, transient suggestions, links and account-specific metadata.
function source(trace?: Trace) {
  if (!trace) return;
  const record = trace.remote?.record;
  return {
    name: trace.via || 'Inbox',
    externalId: record?.externalId,
    revision: record?.version,
    estimateMinutes: trace.estimateMinutes,
    scheduledDate: record?.scheduledDate,
    deadline: record?.deadline,
    dueAt: record?.dueAt,
    importance: record?.importance,
  };
}

function action(task: Step) {
  const point = task.checkpoint;
  const status = task.done
    ? { status: 'done' as const, completedOn: task.done }
    : task.waiting
      ? { status: 'held' as const, waitingFor: task.waiting }
      : { status: 'open' as const };
  return {
    id: task.id,
    action: task.action,
    label: task.label || undefined,
    finish: task.finish || undefined,
    firstStep: task.hint ? { action: task.hint, status: task.starter ?? ('ready' as const) } : undefined,
    mainRank: task.rank,
    checkpoint: point && {
      current: point.current,
      next: point.next,
      at: point.at,
      priority: point.priority,
      source: point.source,
    },
    source: source(task.trace),
    ...status,
  };
}

// Public view contract: common/models/tasks.schema.json. Both the task board and file
// export use this projection. Never persist another editable copy alongside it.
export function taskDocument(state: Workspace) {
  return {
    version: 1 as const,
    day: state.day,
    activeProjectId: state.active,
    projects: state.projects.map((p) => {
      const { date, now, next } = handoffFor(p, state.day);
      return {
        id: p.id,
        parentId: p.parentId,
        title: p.title,
        goal: p.aim || undefined,
        status: p.awaitingNext
          ? ('needs-decision' as const)
          : finished(p)
            ? ('finished' as const)
            : ('open' as const),
        currentTaskId: p.steps[p.current].id,
        context: date ? { asOf: date, current: now, next } : undefined,
        source: source(p.trace),
        tasks: p.steps.map(action),
      };
    }),
  };
}

export type TaskDocument = ReturnType<typeof taskDocument>;
