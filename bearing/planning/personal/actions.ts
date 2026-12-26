import { error, escape, field, option, returnOnCancel, sheet, submit, text, type Choice } from '../../desk/paper.ts';
import { clock } from '../../desk/workspace.ts';
import type { PersonalHost } from './host.ts';
import { dateOf, monday, safeLink, shiftDay, target, type Context, type Cue, type Details, type Errand,
  type Library, type Note, type ReminderFields, type TaskFields } from '../../../common/models/library.ts';
import { cueDue, overdue, taskEvidence } from '../../../common/library/tasks.ts';

export function dayText(date: string, ctx: Context) {
  if (date === ctx.date) return 'Today';
  if (date === shiftDay(ctx.date, 1)) return 'Tomorrow';
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: date.slice(0, 4) === ctx.date.slice(0, 4) ? undefined : 'numeric',
  });
}
export function datePart(value: string) {
  return value.length === 10 ? value : dateOf(new Date(value));
}
export function stamp(value: string, ctx: Context) {
  const day = dayText(datePart(value), ctx);
  return value.length === 10 ? day : `${day} ${new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
export function reference(item: Details, caption = 'Open source') {
  if (!item.link || !safeLink(item.link)) return '';
  const host = new URL(item.link).host;
  return `<a class="life-source" href="${escape(item.link)}" title="${escape(host)}" aria-label="${escape(caption + ' for ' + item.title + ' at ' + host)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escape(caption)} <i aria-hidden="true">-&gt;</i></a>`;
}
export function taskLink(lib: Library, task: Errand) {
  const source = task.link ? task : taskEvidence(lib, task.id).find((n) => n.link);
  return source ? reference(source) : '';
}
export function detailsOf(item: Details): Details {
  const { title, description, link, via, minutes, due, context } = item;
  return { title, description, link, via, minutes, due, context };
}
export function editable(task: Errand): TaskFields {
  const { project, week, waiting } = task;
  return { ...detailsOf(task), project, week, waiting };
}
export function suggested(note: Note): TaskFields {
  return note.source ? { title: note.title, due: note.due, minutes: note.minutes, context: note.context } : detailsOf(note);
}

export function evidence(note: Note, ctx: Context) {
  const facts = [note.via, note.minutes && `${note.minutes} min`, note.due && `Due ${stamp(note.due, ctx)}`, note.context];
  return `<div class="life-evidence"><div class="life-meta">${facts.filter(Boolean).map((x) => escape(String(x))).join(' · ')}</div>
    ${note.description ? `<p>${escape(note.description)}</p>` : ''}${reference(note)}</div>`;
}
export function taskHeader(item: Errand, ctx: Context) {
  const meta = [item.project, item.minutes && `${item.minutes} min`, item.due && `Due ${stamp(item.due, ctx)}`,
    item.later && item.later > ctx.date && `Back ${dayText(item.later, ctx)}`, item.waiting && `Waiting: ${item.waiting}`];
  const facts = meta.filter(Boolean).map((m) => escape(String(m))).join(' · ');
  return `<strong>${escape(item.title)}</strong>${facts ? `<span class="life-meta${overdue(item, ctx) ? ' life-due' : ''}">${facts}</span>` : ''}`;
}

export function taskFields(item: Details) {
  return `${field('Task', 'title', item.title, 'autofocus required maxlength="240"')}
    <div class="inline">${field('Due', 'due', item.due ? datePart(item.due) : '', 'type="date"')}
    ${field('Minutes', 'minutes', item.minutes?.toString() ?? '', 'type="number" inputmode="numeric" min="1" max="10080" placeholder="Unknown"')}</div>
    ${item.due && item.due.length > 10 ? `<small>Exact deadline: ${escape(new Date(item.due).toLocaleString())}. Changing the date replaces it.</small>` : ''}
    <details${item.link || item.description ? ' open' : ''}><summary>Source &amp; details</summary>
      ${field('Reference · HTTPS', 'link', item.link ?? '', 'type="url" maxlength="1024" placeholder="https://"')}
      <label>Details<textarea name="description" rows="2" maxlength="2000">${escape(item.description ?? '')}</textarea></label>
      <div class="inline">${field('From', 'via', item.via ?? '', 'maxlength="120"')}${field('Context', 'context', item.context ?? '', 'maxlength="120" placeholder="Home, errands…"')}</div>
    </details>`;
}
export function readFields(data: FormData, initial: Details): Details {
  const due = text(data, 'due');
  return { title: text(data, 'title'), due: due && initial.due && due === datePart(initial.due) ? initial.due : due || undefined,
    minutes: Number(text(data, 'minutes')) || undefined, via: text(data, 'via') || undefined,
    link: text(data, 'link') || undefined, description: text(data, 'description') || undefined, context: text(data, 'context') || undefined };
}

type Back = () => void;
function taskSources(host: PersonalHost, task: Errand) {
  return taskEvidence(host.data, task.id)
    .map((n) => `<div class="life-attachment"><strong>${escape(n.title)}</strong>${evidence(n, host.time)}</div>`)
    .join('');
}

export function updateEvidence(host: PersonalHost) {
  const view = document.querySelector<HTMLElement>('#panel [data-task-sources]');
  if (!view) return;
  const current = host.data.tasks.find((t) => t.id === view.dataset.taskSources);
  const changed = current && String(current.revision) !== view.dataset.revision;
  const status = !current ? 'This task was removed elsewhere.' : changed ? 'Changed elsewhere.' : '';
  const latest = changed ? taskHeader(current, host.time) : '';
  view.innerHTML = (status ? `<div role="status" class="life-attachment">${status} Your draft is still here. Copy edits you need before reopening the task.${latest}</div>` : '')
    + (current ? taskSources(host, current) : '');
}

interface TaskEditor {
  today?: boolean;
  inBlock?: (id: string) => void;
}
export function editTask(host: PersonalHost, item: Errand | undefined, back: Back, { today = false, inBlock }: TaskEditor = {}) {
  const ctx = host.time;
  const details = item ?? { title: '' };
  const saved = item?.checkpoint;
  const sources = item ? `<div data-task-sources="${escape(item.id)}" data-revision="${item.revision}">${taskSources(host, item)}</div>` : '';
  const onDay = item ? item.today === ctx.date : today;
  let nextAction: 'remind' | 'defer' | undefined;
  const form = sheet(item ? 'Task details' : 'New task', (choose) => `<div class="life-form life-task-form">
    ${sources}${taskFields(details)}
    ${item?.done ? `<small>Finished ${escape(dayText(item.done, ctx))}</small>` : inBlock
      ? `<small>${item ? 'Changes to this task are saved separately from the block.' : 'Save the task now. Confirm the time when you return to the block.'}</small>`
      : `<label class="tick"><input type="checkbox" name="today" ${onDay ? 'checked' : ''}>Today · no time booked</label>`}
    <details${item?.waiting ? ' open' : ''}><summary>Project, status &amp; next action</summary>
      ${field('Project · optional', 'project', item?.project ?? '', 'maxlength="240"')}
      ${field('Waiting for', 'waiting', item?.waiting ?? '', 'maxlength="240"')}
      <label>Current state<textarea name="current" maxlength="2000" rows="2">${escape(saved?.current ?? '')}</textarea></label>
      <label>Next action<textarea name="next" maxlength="2000" rows="2">${escape(saved?.next ?? '')}</textarea></label>
      <label>Priority<select name="priority">${option('', 'None', saved?.priority)}${['high','normal','low'].map((k) => option(k, k, saved?.priority)).join('')}</select></label>
      <label class="tick"><input type="checkbox" name="week" ${item?.week === monday(ctx.date) ? 'checked' : ''}>This week</label>
    </details>
    <div class="form-actions">${submit(item ? 'Save changes' : 'Add task')}
      ${item ? `<button type="button" data-switch-app="${host.connected ? 'shared' : 'personal'}" data-ref="${escape(item.id)}">See in Roadmap</button>` : ''}
      ${item && !item.done && !inBlock
      ? choose('Remind me…', () => follow('remind'), 'add-cue') + choose('Do later…', () => follow('defer'), 'defer-task')
      : ''}</div></div>`, (data) => {
      const week = monday(ctx.date);
      const task: TaskFields = { ...readFields(data, details), project: text(data, 'project') || undefined,
        week: data.has('week') ? week : item?.week === week ? undefined : item?.week,
        waiting: text(data, 'waiting') || undefined,
        update: { current: text(data, 'current'), next: text(data, 'next'), priority: (text(data,'priority') || undefined) as NonNullable<TaskFields['update']>['priority'] } };
      if (saved && saved.current === task.update!.current && saved.next === task.update!.next &&
          saved.priority === task.update!.priority) delete task.update;
      const selected = inBlock || item?.done ? onDay : data.has('today');
      const action = nextAction;
      if (item) host.commit({ op: 'tasks.update', input: { ...target(item), task, today: selected === onDay ? undefined : selected } }, () => {
        if (inBlock) inBlock(item.id);
        else if (action) openAction(action, host.data.tasks.find((t) => t.id === item.id)!);
        else if (selected !== onDay) host.show(selected ? 'today' : 'later');
        else back();
      });
      else host.commit({ op: 'tasks.create', input: { task, today: selected } }, ({ taskId }) => {
        if (inBlock) inBlock(taskId!);
        else host.show(selected ? 'today' : 'later');
      });
    }, 'upcoming', 'page');
  returnOnCancel(back, inBlock ? 'Back to block' : 'Back');
  let changed = false;
  if (item && !item.done && !inBlock) form.addEventListener('input', () => {
    changed = true;
    form.querySelector('.add-cue')!.textContent = 'Save & remind…';
    form.querySelector('.defer-task')!.textContent = 'Save & defer…';
  }, { once: true });
  function openAction(action: 'remind' | 'defer', task: Errand) {
    if (action === 'remind') reminder(host, () => editTask(host, task, back), { task });
    else defer(host, task, back);
  }
  function follow(action: 'remind' | 'defer') {
    if (!changed) return openAction(action, item!);
    nextAction = action;
    form.requestSubmit();
    nextAction = undefined;
  }
}

export function defer(host: PersonalHost, task: Errand, back: Back) {
  const tomorrow = shiftDay(host.time.date, 1);
  sheet('Do later', () => `<div class="life-form"><strong>${escape(task.title)}</strong>
    ${field('Bring back on', 'date', tomorrow, `autofocus type="date" min="${tomorrow}" required`)}
    <small>The due date and any reminders stay in place.</small><div class="form-actions">${submit('Move to Later')}</div></div>`,
  (data) => host.commit({ op: 'tasks.defer', input: { ...target(task), until: text(data, 'date') } }, back), 'upcoming', 'page');
  returnOnCancel(back);
}

interface ReminderOptions {
  task?: Errand;
  cue?: Cue;
  capture?: Note;
  resolve?: (fields: ReminderFields) => void;
}
export function reminder(host: PersonalHost, back: Back, { task, cue, capture, resolve }: ReminderOptions = {}) {
  const ctx = host.time;
  const when = cue?.when;
  const title = task?.title ?? cue?.title ?? capture?.title ?? '';
  const reschedule = cue && !cueDue(cue, ctx);
  const action = reschedule ? 'Reschedule' : 'Snooze';
  const day = reschedule ? datePart(cue.when) : cue ? shiftDay(ctx.date, 1) : capture?.due ? datePart(capture.due) : ctx.date;
  const local = when && when.length > 10 ? new Date(when) : undefined;
  const form = sheet(cue ? `${action} reminder` : 'New reminder', () => `<div class="life-form">
    ${cue || task ? `<strong>${escape(title)}</strong>` : field('Remember', 'title', title, 'autofocus required maxlength="240"')}
    ${task ? '<small>Finishing this task dismisses its reminders.</small>' : ''}
    ${field('Day', 'date', day, 'type="date" required')}
    <label class="tick"><input name="timed" type="checkbox" ${local ? 'checked' : ''}>At a specific time</label>
    ${field('Local time', 'time', local ? clock(local.getHours() * 60 + local.getMinutes()) : '', 'type="time" required')}
    <small>Appears in Today when you next look. No notification.</small>
    <div class="form-actions">${submit(cue ? action : 'Set reminder')}</div></div>`, (data) => {
      const date = text(data, 'date'), time = data.has('timed') ? text(data, 'time') : '';
      const moment = new Date(`${date}T${time || '00:00'}`);
      if (time && (!Number.isFinite(moment.getTime()) || dateOf(moment) !== date || clock(moment.getHours() * 60 + moment.getMinutes()) !== time))
        return error('That local time does not exist. Pick another time.');
      const timing = { when: time ? moment.toISOString() : date, zone: time ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined };
      if (cue) {
        if (time ? moment <= ctx.now : date <= ctx.date)
          return error(reschedule ? 'Choose a future date or time.' : 'Pick a later time to snooze.');
        host.commit({ op: 'reminders.snooze', input: { ...target(cue), ...timing } }, back);
      } else {
        const fields: ReminderFields = { title: task?.title ?? text(data, 'title'), taskId: task?.id, ...timing };
        if (resolve) resolve(fields);
        else host.commit({ op: 'reminders.set', input: fields }, () => host.show(date <= ctx.date && (!time || moment <= ctx.now) ? 'today' : 'later'));
      }
    }, 'upcoming', 'page');
  returnOnCancel(back);
  const toggle = form.querySelector<HTMLInputElement>('[name=timed]')!;
  const time = form.querySelector<HTMLInputElement>('[name=time]')!;
  const syncTime = () => {
    time.disabled = !toggle.checked;
    time.closest('label')!.hidden = time.disabled;
    if (toggle.checked && !time.value) time.value = clock(Math.min(1439, host.time.minute + 15));
  };
  toggle.onchange = syncTime;
  syncTime();
}

export function cueRow(host: PersonalHost, cue: Cue, choose: Choice, back: Back) {
  const task = cue.taskId ? host.data.tasks.find((entry) => entry.id === cue.taskId) : undefined;
  const source = !task && host.data.captures.find((n) => n.result?.kind === 'reminder' && n.result.id === cue.id);
  const title = task?.title ?? cue.title;
  const action = cueDue(cue, host.time) ? 'Snooze' : 'Reschedule';
  const detail = `<strong>${escape(title)}</strong><span class="life-meta">${escape(stamp(cue.when, host.time))}</span>`;
  return `<div class="life-row">${task ? choose(detail, () => editTask(host, task, back), 'life-main waypoint') : `<div class="life-main">${detail}</div>`}
    ${task ? taskLink(host.data, task) : source ? reference(source) : ''}<div class="life-actions">
    ${choose(action, () => reminder(host, back, { cue, task }), 'soft', `${action} ${title}`)}
    ${choose('Dismiss', () => host.commit({ op: 'reminders.dismiss', input: target(cue) }, back), '', 'Dismiss reminder: ' + title)}</div></div>`;
}
