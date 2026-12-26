import { bindContext, trailText, writeTaskUpdate } from '../desk/context.ts';
import { bindFollowUp, followUpLabel } from '../desk/follow-up.ts';
import { escape, icon } from '../desk/paper.ts';
import { finished } from '../projects/steps.ts';
import { taskLimit } from '../projects/tasks.ts';
import { dateKey, type Project, type Step } from '../desk/workspace.ts';

export interface DayWork {
  p: Project;
  title: string;
  time: string;
  active: boolean;
}

export function needsHandoff(step: Step, day: string) {
  return !!step.followUp || (step.checkpoint && dateKey(new Date(step.checkpoint.at)) === day);
}

export function hasProjectNote(project: Project, day: string) {
  const entry = project.handoffs?.[day];
  return !!(entry?.now.trim() || entry?.next.trim());
}

const notes = (step: Step) => step.text.trim()
  ? `<details class="work-notes"><summary>Notes</summary><p class="snippet">${escape(step.text.trim())}</p></details>`
  : '';

function result(step: Step, status: string, brief: boolean) {
  const cue = step.done ? 'done' : step.waiting ? 'flag' : 'arrow';
  const context = step.checkpoint && trailText({ now: step.checkpoint.current, next: step.checkpoint.next });
  return `<li class="${step.done ? '' : 'next-move'}">${icon(cue)}<div>
    <b class="${step.done ? 'sr-only' : ''}">${escape(status)}: </b><span class="step-action">${escape(step.action)}</span>
    ${context ? `<p class="state-result">${escape(context)}</p>` : ''}
    ${step.followUp ? `<p class="pending-contact">Private reminder · ${escape(followUpLabel(step))}</p>` : ''}${brief ? '' : notes(step)}</div></li>`;
}

function projectStatus(p: Project, complete = finished(p)) {
  return complete ? 'Finished' : p.awaitingNext ? 'Choose the next task or finish the project' : '';
}

export function projectWork({ p, title, active, time }: DayWork, day: string, view: 'closed' | 'brief') {
  const brief = view === 'brief';
  const rows: string[] = [], later: string[] = [];
  p.steps.forEach((step, index) => {
    const changed = needsHandoff(step, day);
    const done = step.done === day;
    if (step.done && !done && !changed) return;
    const current = !step.done && index === p.current;
    const status = step.done ? 'Done' : step.waiting ? `On hold · ${step.waiting}`
      : current ? active ? 'On Desk' : 'Next in project' : 'Open';
    if (brief && !done && !changed && !step.waiting) return;
    const row = result(step, status, brief);
    if (current) rows.unshift(row);
    else if (done || step.waiting || changed) rows.push(row);
    else later.push(row);
  });
  const complete = finished(p);
  const status = projectStatus(p, complete);
  const heading = `<div class="project-heading"><h3>${escape(title)}</h3>${status ? `<span>${status}</span>` : ''}<small class="spent">${time}</small></div>`;
  const more = `${later.length} other open ${later.length === 1 ? 'task' : 'tasks'}`;
  const entry = p.handoffs?.[day];
  const summary = entry ? trailText(complete ? { now: entry.now, next: '' } : entry) : '';
  return `${heading}
    ${rows.length ? `<ul>${rows.join('')}</ul>` : ''}
    ${summary ? `<p class="state-result"><b>Project notes</b> · ${escape(summary)}</p>` : ''}
    ${later.length ? `<details class="later-tasks"><summary>${more}</summary><ul>${later.join('')}</ul></details>` : ''}`;
}

// A preview can wrap to two lines with an ellipsis. The native editor stays
// in the cell, so the first click positions the caret, even on a touch screen.
function taskRow(step: Step, current: boolean, active: boolean, day: string, changed: () => void) {
  const row = document.createElement('tr');
  const point = step.checkpoint;
  const status = step.done ? 'Done' : step.waiting ? 'On hold' : current ? active ? 'On Desk' : 'Up next' : 'Open';
  const title = `work-title-${escape(step.id)}`;
  function field(name: 'action' | 'current' | 'next', label: string, prompt: string) {
    const main = name === 'action';
    const text = escape(main ? step.action : point?.[name] ?? '');
    return `<label class="work-field">
      <span aria-hidden="true"${main ? ` id="${title}"` : ''} data-prompt="${step.done ? '' : prompt}">${text}</span>
      <textarea rows="1" data-field="${name}" maxlength="${main ? taskLimit : 640}"
        aria-label="${label}"${main ? '' : ` aria-describedby="${title}"`} placeholder="${prompt}">${text}</textarea>
    </label>`;
  }
  row.dataset.step = step.id;
  row.dataset.status = step.done ? 'done' : step.waiting ? 'held' : current && active ? 'desk' : 'open';
  row.setAttribute('aria-label', `Task: ${step.action}`);
  row.innerHTML = `<th scope="row" class="task-name">
      <div>${field('action', 'Task', 'Name the task')}${step.text.trim() ? `<button type="button" class="task-notes" aria-label="Notes" title="Read task notes" aria-expanded="false">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 2h12v11l-5 5H4zM11 18v-5h5M7 6h6M7 9h4"/></svg></button>` : ''}</div>
      ${step.waiting ? `<small class="hold-reason">On hold · ${escape(step.waiting)}</small>` : ''}
      ${point?.priority ? `<small class="task-priority" data-priority="${escape(point.priority)}">${escape(point.priority)} priority</small>` : ''}
    </th>
    <td class="work-status"><span>${status}</span></td>
    <td data-caption="State">${field('current', 'Current state', 'Add update')}</td>
    <td data-caption="Next">${field('next', 'Next action', 'Add next step')}</td>
    <td class="reminder-cell"><div class="follow-up"></div></td>`;
  const toggle = row.querySelector<HTMLButtonElement>('.task-notes');
  if (toggle) {
    const draft = document.createElement('p');
    draft.className = 'snippet';
    draft.hidden = true;
    draft.textContent = step.text.trim();
    row.cells[0].append(draft);
    toggle.onclick = () => {
      draft.hidden = !draft.hidden;
      toggle.setAttribute('aria-expanded', String(!draft.hidden));
    };
  }
  bindFollowUp(row.querySelector<HTMLElement>('.follow-up')!, () => day, changed)(step);
  const [action, state, next] = row.querySelectorAll('textarea');
  let original = step.action;
  action.onfocus = () => {
    original = step.action;
    row.cells[0].querySelector('[role=status]')?.remove();
  };
  action.onblur = () => {
    if (!action.value.trim()) {
      action.value = step.action;
      const status = document.createElement('small');
      status.setAttribute('role', 'status');
      status.textContent = 'Kept the previous task name.';
      row.cells[0].append(status);
    }
    row.setAttribute('aria-label', `Task: ${step.action}`);
  };
  action.oninput = () => {
    const name = action.value.trim() || original;
    if (name === step.action) return;
    step.action = name;
    action.previousElementSibling!.textContent = name;
    changed();
  };
  state.oninput = next.oninput = (event) => {
    const input = event.target as HTMLTextAreaElement;
    input.previousElementSibling!.textContent = input.value.trim();
    if (writeTaskUpdate(step, state.value, next.value, step.checkpoint?.priority)) changed();
  };
  return row;
}

function projectGroup({ p, title }: DayWork, day: string, changed: () => void) {
  const group = document.createElement('tbody');
  group.className = 'day-project';
  group.setAttribute('aria-label', title);
  const status = projectStatus(p);
  group.innerHTML = `<tr class="work-group"><th scope="rowgroup" colspan="5"><div class="project-heading">
    <h3 title="${escape(title)}">${escape(title)}</h3>${status ? `<span>${status}</span>` : ''}<small class="spent"></small>
    <button type="button" aria-label="Project notes: ${escape(title)}" aria-expanded="false">Project notes ${icon('down')}</button>
    </div></th></tr>
    <tr class="project-update" aria-label="Project notes: ${escape(title)}" hidden><td colspan="5"></td></tr>`;
  const toggle = group.querySelector('button')!;
  const notes = group.rows[1];
  const editor = notes.cells[0];
  function disclose(open: boolean) {
    if (open && !editor.childElementCount) bindContext(editor, p, day, changed);
    toggle.setAttribute('aria-expanded', String(open));
    notes.hidden = !open;
    if (open) editor.querySelector('textarea')!.focus();
    else toggle.focus({ preventScroll: true });
  }
  toggle.onclick = () => disclose(notes.hidden);
  editor.onkeydown = (event) => {
    if (event.isComposing || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      disclose(false);
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.target instanceof HTMLTextAreaElement) {
      event.preventDefault();
      if (event.repeat) return;
      if (event.target.dataset.state === 'now') editor.querySelector<HTMLTextAreaElement>('[data-state=next]')!.focus();
      else disclose(false);
    }
  };
  return { group, spent: group.querySelector('small')!, rows: new Map<Step, HTMLTableRowElement>() };
}

// Keep one mounted editor per visited task. Switching views, correcting time,
// and parking the workspace for an incident must not replace an existing draft.
export function bindWork(table: HTMLTableElement, day: string, changed: (p: Project, recount: boolean) => void) {
  const groups = new Map<Project, ReturnType<typeof projectGroup>>();
  // Clearing the last update can take a row (or its whole project) out of
  // Today. Keep its editor reachable across refreshes, even while a response
  // owns document.activeElement. Changing views explicitly reapplies the filter.
  let showingAll = false;
  let editing: HTMLTableRowElement | null = null;
  // Only crossing the handoff boundary can change the Today count while typing.
  // Reminder buttons can cross it without firing a native change event.
  function watch(project: Project, step?: Step) {
    const included = () => step ? !!needsHandoff(step, day) : hasProjectNote(project, day);
    let previous = included();
    return () => {
      const next = included();
      const recount = showingAll && next !== previous;
      previous = next;
      changed(project, recount);
    };
  }
  table.closest('form')!.addEventListener('focusin', ({ target }) => {
    editing = !showingAll && target instanceof Element ? target.closest<HTMLTableRowElement>('.day-project > tr') : null;
  });
  // Blurring a tall editor on mousedown can move a button before mouseup,
  // cancelling the click. Leave text selection native; focus actions on click.
  table.onmousedown = (event) => {
    if (event.button !== 0 || !table.contains(document.activeElement)) return;
    const target = event.target as Element;
    if (target.closest('button, summary') || target instanceof HTMLTableCellElement ||
        (target.closest('.reminder-entry') && !(target instanceof HTMLInputElement))) event.preventDefault();
  };
  table.addEventListener('click', ({ target }) => {
    if (target instanceof HTMLTableCellElement && target.parentElement?.hasAttribute('data-step'))
      target.querySelector('textarea')?.focus();
    else if (target instanceof Element)
      target.closest<HTMLElement>('button, summary')?.focus({ preventScroll: true });
  }, true);
  return (work: DayWork[], other: DayWork[], allOpen: boolean) => {
    showingAll = allOpen;
    if (allOpen) editing = null;
    let today = 0, open = 0;
    function display(item: DayWork, reviewed: boolean) {
      const { p, time } = item;
      let section = groups.get(p);
      const inToday = reviewed || (!!section && editing?.parentElement === section.group);
      const visible = allOpen ? p.steps.some((step) => !step.done) : inToday;
      if (visible && !section) {
        section = projectGroup(item, day, watch(p));
        groups.set(p, section);
        table.append(section.group);
      }
      if (section) {
        section.group.hidden = !visible;
        if (section.spent.textContent !== time) section.spent.textContent = time;
      }
      for (const [i, step] of p.steps.entries()) {
        const current = !step.done && i === p.current;
        let row = visible ? section?.rows.get(step) : undefined;
        const listed = inToday && (current || row === editing || step.done === day || step.waiting || needsHandoff(step, day));
        if (!step.done) open++;
        if (listed) today++;
        if (!section || !visible) continue;
        const show = allOpen ? !step.done : !!listed;
        if (!row && show) {
          row = taskRow(step, current, item.active, day, watch(p, step));
          section.rows.set(step, row);
          section.group.insertBefore(row, current ? section.group.rows[2] ?? null : null);
        }
        if (row) row.hidden = !show;
      }
    }
    for (const item of work) display(item, true);
    for (const item of other) display(item, false);
    table.hidden = allOpen ? !open : !work.length && !today;
    return { today, open };
  };
}
