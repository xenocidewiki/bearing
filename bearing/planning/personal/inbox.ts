import { byId, escape, field, option, returnOnCancel, sheet, submit, text, type Choice } from '../../desk/paper.ts';
import { dayText, editTask, evidence, readFields, reminder, stamp, suggested, taskFields } from './actions.ts';
import type { PersonalHost } from './host.ts';
import { shiftDay, target, type Decision, type Note } from '../../../common/models/library.ts';
import { pendingNotes } from '../../../common/library/tasks.ts';

export type Disposition = (decision: Decision) => void;

export function disposition(host: PersonalHost, note: Note, choose: Choice, back: () => void, resolve: Disposition, shared: boolean) {
  const decision = note.result;
  const assigned = decision && decision.kind !== 'dismiss';
  const current = decision?.kind === 'task' && host.data.tasks.find((task) => task.id === decision.id);
  const active = host.data.tasks.filter((task) => !task.done && !task.archived);
  const create = (today: boolean) => resolve({ kind: 'createTask', task: suggested(note), today });
  function link() {
    sheet('Attach to an existing task', () => `<div class="life-form"><p>${escape(note.title)}</p>
      <label>Task<select name="task" required><option value="">Choose task</option>${active.map((t) => option(t.id, [t.project, t.title].filter(Boolean).join(' / '), '')).join('')}</select></label>
      <div class="form-actions">${submit('Attach source')}</div></div>`,
      (data) => resolve({ kind: 'link', taskId: text(data, 'task') }), 'inbox', 'page');
    returnOnCancel(back);
  }
  if (assigned) return `<div class="life-review"><p>Source changed · your ${escape(decision.kind)} is unchanged.</p>
    <div class="life-actions">${current && !current.archived ? choose('Review task', () => editTask(host, current, back), 'soft') : ''}
    ${choose('Acknowledge update', () => resolve({ kind: 'dismiss' }), 'primary')}</div></div>`;
  return `<div class="life-actions life-triage">${choose('Add to Today', () => create(true), 'primary')}
    ${choose('Handle as SOC', host.handleSOC, 'soft handle-soc')}
    ${choose('Keep for later', () => create(false), 'soft')}
    ${choose('Remind me…', () => reminder(host, back, { capture: note, resolve: (fields) => resolve({ kind: 'makeReminder', reminder: fields }) }), 'soft')}
    ${active.length ? choose('Attach…', link) : ''}${shared ? choose('Handled', () => resolve({ kind: 'dismiss' })) : ''}</div>`;
}

export function sharedInbox(host: PersonalHost, connect: () => void, selected?: string, later = false) {
  const ctx = host.time;
  const pending = pendingNotes(host.data, ctx.date);
  const deferred = host.data.captures.filter((n) => n.deferred && n.deferred > ctx.date);
  const items = later ? deferred : pending;
  const back = () => sharedInbox(host, connect, selected, later);
  const list = () => sharedInbox(host, connect, undefined, later);
  const resolved = (note: Note) => (decision: Decision) => host.commit({ op: 'inbox.resolve', input: { ...target(note), source: note.source, decision } }, () => {
    if (decision.kind === 'createTask') host.show(decision.today ? 'today' : 'later');
    else if (decision.kind === 'makeReminder') host.show(decision.reminder.when <= host.time.date ? 'today' : 'later');
    else list();
  });
  function edit(prior?: Note) {
    const initial = prior ?? { title: '' };
    sheet(prior ? 'Edit capture' : 'Capture', () => `<div class="life-form">${taskFields(initial)}
      <div class="form-actions">${submit(prior ? 'Save' : 'Add to inbox')}</div></div>`, (data) => {
        const capture = readFields(data, initial);
        if (prior) host.commit({ op: 'inbox.edit', input: { ...target(prior), capture } }, back);
        else host.commit({ op: 'inbox.capture', input: capture }, ({ captureId }) => sharedInbox(host, connect, captureId));
      }, 'inbox', 'page');
    returnOnCancel(back);
  }
  function switchShelf(deferred: boolean) {
    sharedInbox(host, connect, undefined, deferred);
    byId('dock').querySelector<HTMLButtonElement>('.life-nav .is-active')!.focus();
  }
  function defer(note: Note) {
    const tomorrow = shiftDay(host.time.date, 1);
    sheet('Review later', () => `<div class="life-form"><strong>${escape(note.title)}</strong>
      ${field('Return to inbox', 'date', tomorrow, `autofocus type="date" min="${tomorrow}" required`)}
      <div class="form-actions">${submit('Defer decision')}</div></div>`,
      (data) => resolved(note)({ kind: 'defer', until: text(data, 'date') }), 'inbox', 'page');
    returnOnCancel(back);
  }
  function toggle(index: number, id?: string) {
    const dock = byId('dock'), top = dock.scrollTop;
    sharedInbox(host, connect, id, later);
    dock.scrollTop = top;
    const title = dock.querySelectorAll<HTMLElement>('.life-incoming > .life-main')[index];
    title.focus({ preventScroll: true });
    title.parentElement!.scrollIntoView({ block: 'nearest' });
  }
  const form = sheet('Inbox', (choose) => `<section class="personal life-inbox" data-current-list="inbox" data-note="${escape(selected ?? '')}" data-deferred="${later}"><nav class="life-nav">
    ${choose(`New · ${pending.length}`, () => switchShelf(false), later ? '' : 'is-active')}
    ${choose(`Deferred · ${deferred.length}`, () => switchShelf(true), later ? 'is-active' : '')}
    ${choose(later ? 'New in Inbox' : 'Capture', () => edit(), 'soft')}${choose('Library', connect)}</nav>
    <p class="life-meta" id="lifeStatus"></p><div class="life-list">${items.map((note, index) => {
      const open = note.id === selected;
      const label = [note.review ? 'Updated' : '', note.via, note.deferred ? `Back ${dayText(note.deferred, ctx)}` : note.received ? stamp(note.received, ctx) : '', note.due ? `Due ${stamp(note.due, ctx)}` : ''];
      return `<article class="life-incoming${open ? ' is-open' : ''}">${choose(`<strong>${escape(note.title)}</strong><span class="life-meta">${escape(label.filter(Boolean).join(' · '))}</span>`,
        () => toggle(index, open ? undefined : note.id), open ? 'waypoint life-main picked' : 'waypoint life-main')}
        ${open ? evidence(note, ctx) + disposition(host, note, choose, back, resolved(note), true) + `<div class="life-actions">
          ${note.source || note.result ? '' : choose('Edit', () => edit(note))}${choose('Review later…', () => defer(note))}</div>` : ''}</article>`;
    }).join('') || `<p class="life-empty">${later ? 'Nothing deferred.' : 'Caught up. Use Capture to add an idea.'}</p>`}</div></section>`, undefined, 'inbox');
  form.querySelector('.life-nav .is-active')!.setAttribute('aria-current', 'true');
  for (const title of form.querySelectorAll('.life-incoming > .life-main'))
    title.setAttribute('aria-expanded', String(title.classList.contains('picked')));
}
