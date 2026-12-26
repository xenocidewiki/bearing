import { handoffFor, updateHandoff, type Handoff } from './handoff.ts';
import { byId, escape } from './paper.ts';
import { bindFollowUp, followUpLabel } from './follow-up.ts';
import { taskUpdate, updateLabel, type Checkpoint, type Priority } from '../../common/models/task-update.ts';
import { dateKey, type Project, type Step } from './workspace.ts';

const prompts = {
  now: ['Current state', 'Where are things now?'],
  next: ['Next', 'What would move this forward?'],
} as const;
const fields = Object.keys(prompts) as (keyof Handoff)[];

function fieldText(name: keyof Handoff, value: string) {
  return value && `${prompts[name][0]}: ${value}`;
}

export function trailText(entry: Handoff) {
  const now = fieldText('now', entry.now.trim());
  const next = fieldText('next', entry.next.trim());
  return now && next ? `${now}  ->  ${next}` : now || next;
}

export function showUpdateStamp(root: HTMLElement, point: Checkpoint | undefined, hideTime: boolean) {
  const time = root.querySelector('time')!;
  const priority = root.querySelector<HTMLElement>('.task-priority')!;
  if (point) {
    time.dateTime = hideTime ? dateKey(new Date(point.at)) : point.at;
    time.textContent = hideTime ? time.dateTime : updateLabel(point);
  } else {
    time.removeAttribute('datetime');
    time.textContent = '';
  }
  const level = point?.priority;
  priority.textContent = level ? `${level[0].toUpperCase()}${level.slice(1)} priority` : '';
  priority.dataset.priority = level ?? '';
}

export function writeTaskUpdate(step: Step, current: string, next: string, priority?: Priority) {
  const point = taskUpdate(step.checkpoint, { current, next, priority }, 'bearing');
  if (point === step.checkpoint) return false;
  if (point) step.checkpoint = point;
  else delete step.checkpoint;
  return true;
}

// Wrap up edits the same Step. Refresh just the fields it changed, leaving
// unrelated live text, selections and unsaved reminder choices alone.
export function bindTaskUpdate(root: HTMLDetailsElement, day: () => string, changed: () => void) {
  const heading = root.querySelector('b')!;
  const current = byId<HTMLTextAreaElement>('taskCurrent');
  const next = byId<HTMLTextAreaElement>('taskNext');
  const priority = byId<HTMLSelectElement>('taskPriority');
  const clear = byId<HTMLButtonElement>('clearTaskUpdate');
  const where = byId('taskCurrentPreview');
  const toward = byId('taskNextPreview');
  const follow = byId('taskFollowPreview');
  const showFollowUp = bindFollowUp(byId('taskFollow'), day, edited);
  let owner: Step;
  let hidden: boolean;
  let done: string | undefined;
  let rendered: Checkpoint | undefined;
  let renderedFollow: Step['followUp'];
  let cleared: { point?: Checkpoint; followUp?: Step['followUp']; current: string; next: string } | undefined;

  function fill(reset: boolean, draft?: Pick<Checkpoint, 'current' | 'next'>) {
    const point = owner.checkpoint;
    if (reset || (point?.current ?? '') !== (rendered?.current ?? ''))
      current.value = draft?.current ?? point?.current ?? '';
    if (reset || (point?.next ?? '') !== (rendered?.next ?? ''))
      next.value = draft?.next ?? point?.next ?? '';
    if (reset || point?.priority !== rendered?.priority) priority.value = point?.priority ?? '';
    if (reset || owner.followUp !== renderedFollow) showFollowUp(owner);
  }
  function preview() {
    const point = owner.checkpoint;
    rendered = point;
    if (owner.followUp !== renderedFollow) {
      renderedFollow = owner.followUp;
      follow.textContent = followUpLabel(owner);
    }
    const recorded = !!point || !!renderedFollow;
    root.classList.toggle('recorded', recorded);
    const title = recorded ? 'Last update' : 'Task update';
    heading.textContent = done ? `Finished task · ${title}` : title;
    showUpdateStamp(root, point, hidden);
    where.textContent = point?.current ?? '';
    toward.textContent = point?.next ?? '';
    clear.textContent = cleared ? 'Undo clear' : 'Clear update';
    clear.disabled = !recorded && !cleared;
  }
  function edited() {
    cleared = undefined;
    preview();
    changed();
  }
  current.oninput = next.oninput = priority.oninput = () => {
    const level = (priority.value || undefined) as Priority | undefined;
    if (writeTaskUpdate(owner, current.value, next.value, level)) edited();
  };
  clear.onclick = () => {
    const restore = cleared;
    if (restore) {
      if (restore.point) owner.checkpoint = restore.point;
      if (restore.followUp) owner.followUp = restore.followUp;
      cleared = undefined;
    } else {
      // Checkpoints are trimmed; Undo also restores the exact text being edited.
      cleared = { point: owner.checkpoint, followUp: owner.followUp, current: current.value, next: next.value };
      delete owner.checkpoint;
      delete owner.followUp;
    }
    fill(true, restore);
    preview();
    changed();
  };
  return (task: Step, hideTime: boolean) => {
    const switched = task !== owner;
    if (switched || task.checkpoint !== rendered || task.followUp !== renderedFollow) {
      if (switched) root.open = false;
      owner = task;
      cleared = undefined;
      fill(switched);
    } else if (hidden === hideTime && done === task.done) return;
    hidden = hideTime;
    done = task.done;
    preview();
  };
}

// The same project can be visible in the workspace and in a review. Update the
// other copy in place; calendar ticks and incidents must not replace a draft.
export function bindContext(root: HTMLElement, project: Project, day: string, changed: () => void) {
  const history = Object.keys(project.handoffs ?? {})
    .filter((date) => date < day || (date === day && project.handoffs![date].earlier))
    .sort()
    .reverse();
  const prior = history.length
    ? `<details class="previous-states"><summary>Earlier states · ${history.length}</summary>${history
        .map((date) => {
          const entry = project.handoffs![date];
          const earlier = entry.earlier ? `<div><b>Earlier</b> ${escape(entry.earlier)}</div>` : '';
          const notes =
            date === day
              ? ''
              : fields
                  .map((name) =>
                    entry[name].trim() ? `<div><b>${prompts[name][0]}</b> ${escape(entry[name])}</div>` : '',
                  )
                  .join('');
          return `<section><time>${escape(date)}</time>${earlier}${notes}</section>`;
        })
        .join('')}</details>`
    : '';
  const desk = root.id === 'projectContext';
  const editors = fields.map((name) => {
    const [label, hint] = prompts[name];
    return `<label><b>${label}</b><textarea data-state="${name}" rows="1" maxlength="280" placeholder="${hint}"></textarea></label>`;
  }).join('');
  root.innerHTML = desk
    ? `<summary><i aria-hidden="true"></i><b>Project notes</b><time></time><span class="state-preview"><span></span></span></summary>
      <div class="context-fields">${editors}${prior}</div>`
    : `<div class="project-fields"><strong>Project notes<time></time></strong>${editors}${prior}</div>`;
  const summary = root.querySelector(':scope > summary');
  const date = root.querySelector('time')!;
  const preview = root.querySelector<HTMLElement>('.state-preview span');
  const inputs = root.querySelectorAll('textarea');
  let shown: (Handoff & { date?: string }) | undefined;
  function sync() {
    const state = handoffFor(project, day);
    // Today's raw text can change without changing the trimmed summary.
    const draft = project.handoffs?.[day] ?? state;
    for (const input of inputs) {
      const value = draft[input.dataset.state as keyof Handoff];
      if (input.value !== value) input.value = value;
    }
    if (shown && shown.date === state.date && shown.now === state.now && shown.next === state.next) return;
    shown = state;
    const carried = state.date && state.date !== day;
    date.dateTime = state.date ?? day;
    date.textContent = carried ? `from ${state.date}` : desk ? day : '';
    date.classList.toggle('carried', !!carried);
    if (summary && preview) {
      const text = trailText(state);
      preview.textContent = fieldText('next', state.next) || state.now;
      summary.setAttribute('title', `Project · ${state.date ?? day}${text ? ` · ${text}` : ''}`);
    }
  }
  root.oninput = (event) => {
    const input = event.target as HTMLTextAreaElement;
    updateHandoff(project, day, input.dataset.state as keyof Handoff, input.value);
    sync();
    changed();
  };
  sync();
  return sync;
}
