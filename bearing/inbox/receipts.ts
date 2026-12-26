import {
  newProject,
  step,
  type Capture,
  type Project,
  type Step,
  type Trace,
  type Workspace,
} from '../desk/workspace.ts';
import { addStep } from '../projects/steps.ts';
import { syncFiled } from '../planning/personal/receiving.ts';
import type { Envelope } from '../../common/models/record.ts';

// Undoing a booking puts a receipt back in the inbox, not a second piece of work.
export function acceptedProject(state: Workspace, item: Capture) {
  return item.project ? state.projects.find((project) => project.id === item.project) : undefined;
}

export function acceptTask(state: Workspace, item: Capture, project: Project, action: string) {
  const index = state.inbox.indexOf(item);
  if (index < 0 || !state.projects.includes(project) || acceptedProject(state, item)) return;
  const task = step('', action);
  task.trace = item.trace;
  addStep(project, task, false);
  state.inbox.splice(index, 1);
  return task;
}

export function acceptCapture(state: Workspace, item: Capture, first?: string) {
  const existing = acceptedProject(state, item);
  const project = existing ?? newProject(item.text, undefined, first);
  if (!existing) {
    project.trace = item.trace;
    item.project = project.id;
    state.projects.push(project);
  }
  state.inbox.splice(state.inbox.indexOf(item), 1);
  return project;
}

function sourceTrace(remote: Envelope): Trace {
  const { record, source, received } = remote;
  return {
    remote,
    via: source,
    received,
    description: record.description,
    link: record.link,
    estimateMinutes: record.estimateMinutes,
  };
}

export function restoreCapture(state: Workspace, capture: Capture) {
  const project = acceptedProject(state, capture);
  if (!project || state.inbox.some((item) => item.id === capture.id)) return;
  if (capture.trace?.remote) {
    // Undo the booking against today's evidence, never restore a withdrawn text snapshot.
    const trace = project.trace;
    if (!trace?.remote || trace.remote.id !== capture.trace.remote.id) return;
    state.inbox.unshift({ ...capture, text: trace.remote.record.title!, trace });
  } else state.inbox.unshift(capture);
}

function continuous(ref: Envelope, fresh: Envelope | undefined): fresh is Envelope {
  return !!fresh && fresh.record.lifecycle === 'open' && (fresh.closedVersion ?? 0) < ref.record.version;
}

// Replace source evidence, not local edits, decisions, or timers. A new immutable capture
// invalidates any outstanding schedule preview made from an older submission.
export function reconcile(state: Workspace, items: Envelope[]) {
  const received = new Map(items.map((item) => [item.id, item]));
  const linked = new Set<string>();
  if (state.personal) syncFiled(state.personal, items, linked);
  function refresh(owner: Project | Step) {
    const ref = owner.trace?.remote;
    if (!ref) return;
    const fresh = received.get(ref.id);
    if (!continuous(ref, fresh)) {
      delete owner.trace;
    } else {
      owner.trace = sourceTrace(fresh);
      linked.add(ref.id);
    }
  }
  // An archive still owns its evidence. A continuous revision must not
  // reappear in the inbox; withdrawal still removes the private source.
  function refreshProject(project: Project) {
    refresh(project);
    for (const task of project.steps) refresh(task);
    if (project.archivedSteps) for (const { item } of project.archivedSteps) refresh(item);
  }
  for (const project of state.projects) refreshProject(project);
  if (state.archivedProjects) for (const { item } of state.archivedProjects) refreshProject(item);
  const retained: Capture[] = [];
  for (const capture of state.inbox) {
    const ref = capture.trace?.remote;
    if (!ref) {
      retained.push(capture);
      continue;
    }
    const fresh = received.get(ref.id);
    if (!continuous(ref, fresh) || (linked.has(ref.id) && !capture.project)) continue;
    received.delete(ref.id);
    if (fresh.record.version === ref.record.version) {
      capture.trace = sourceTrace(fresh);
      retained.push(capture);
    } else retained.push({ ...capture, trace: sourceTrace(fresh), text: fresh.record.title! });
  }
  const incoming: Capture[] = [];
  for (const remote of received.values()) {
    if (remote.record.lifecycle !== 'open' || linked.has(remote.id)) continue;
    incoming.push({
      id: crypto.randomUUID(),
      text: remote.record.title!,
      shelf: 'inbox',
      trace: sourceTrace(remote),
    });
  }
  state.inbox = incoming.concat(retained);
  return incoming.length;
}

export function suggestedAction(item: Capture, now: number) {
  const env = item.trace?.remote;
  const offer = env?.proposal;
  if (
    !offer ||
    !env ||
    env.record.version !== offer.version ||
    env.record.lifecycle !== 'open' ||
    item.shelf !== 'inbox'
  )
    return;
  const from = Date.parse(offer.issuedAt);
  if (now >= from && now < from + 900000) return offer;
}
