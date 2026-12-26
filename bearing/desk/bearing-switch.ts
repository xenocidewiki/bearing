import { appVisible, installSwitch, type DeskRow, type Reference } from '../../common/navigation/app-switch.ts';
import type { Controller } from '../controller.ts';
import type { PersonalPanel } from '../planning/personal/panel.ts';
import { byId, keepEdit, notify, panel, panelHasDraft } from './paper.ts';
import { projectTree } from '../projects/tree.ts';
import type { Project, Step } from './workspace.ts';

// Render a same-tab index, not a second copy of the work document. No drafts,
// sources, reminders, daily rank, time, credentials or SQLite rows cross over.
function index(app: Controller, connected: boolean) {
  const tree = projectTree(app.state.projects);
  const rows: DeskRow[] = [];
  for (const project of tree.ordered) {
    const name = tree.title(project);
    for (const task of project.steps) rows.push({
      kind: 'step', id: task.id, title: task.action, project: name,
      status: task.done ? 'done' : task.waiting ? 'waiting' : 'open',
    });
  }
  if (!connected) for (const task of app.library.tasks) {
    if (!task.archived) rows.push({
      kind: 'personal', id: task.id, title: task.title, project: task.project || 'Unfiled',
      status: task.done ? 'done' : task.waiting ? 'waiting' : 'open',
    });
  }
  return rows;
}

export function bearingSwitch(app: Controller, life: PersonalPanel, tick: () => void,
  inspect: (project: Project, step: Step) => void, review: () => void) {
  const queued = byId('queuedReference');
  const trigger = byId<HTMLButtonElement>('openReference');
  let waiting: Reference | undefined;
  function clear() {
    waiting = undefined;
    queued.hidden = true;
  }
  byId('skipReference').onclick = clear;
  function open(target: Reference, deliberate = false) {
    const state = app.state;
    if ('id' in target && target.kind !== 'step' &&
        target.id === panel.querySelector<HTMLElement>('[data-task-sources]')?.dataset.taskSources &&
        (target.kind === 'shared') === life.connected) return clear();
    // An explicit request can wait for an unfinished edit, response or break.
    // Never replay it by surprise on the next timer tick or modal dismissal.
    if (state.duty || state.regroup || document.querySelector(':modal') || !byId('quick').hidden ||
        !byId('commands').hidden || document.body.classList.contains('cinema') || (!deliberate && panelHasDraft())) {
      waiting = target;
      queued.hidden = false;
      return;
    }
    if (deliberate && keepEdit(trigger)) return;
    clear();
    if (target.kind === 'review') return review();
    if (target.kind === 'step') {
      for (const p of state.projects) {
        const step = p.steps.find(item => item.id === target.id);
        if (step) return inspect(p, step);
      }
      return notify('Task no longer on this Desk. Check the archive or switch days.');
    }
    if (target.kind === 'shared') {
      if (!life.connected) return life.connect(() => life.openTask(target.id));
      return life.openTask(target.id);
    }
    if (target.kind === 'personal') {
      if (life.connected) return notify('This task belongs to the separate browser list.');
      life.openTask(target.id);
    }
  }
  trigger.onclick = () => { if (waiting) open(waiting, true); };
  installSwitch({
    name: 'Bearing', still: () => app.state.still,
    overview: () => ({sample: app.sample, connected: life.connected, rows: () => index(app, life.connected)}),
    async resume(target) {
      tick();
      if (life.connected) {
        try { await life.refresh(); }
        catch (reason) {
          if (appVisible()) notify((reason as Error).message);
          return;
        }
      }
      if (target && appVisible()) open(target);
    },
  });
}
