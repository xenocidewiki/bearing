import type {Errand, Library, Note} from '../../common/models/library.ts';
import {reviewHint} from '../../common/library/tasks.ts';
import {reviewRank} from '../../common/priorities/triage.ts';
import {escape, noteContent, openLink} from './fields.ts';

export function priorDecision(note: Note, lib: Library) {
  const result = note.result;
  if (!result) return '';
  if (result.kind === 'dismiss') return 'Previously dismissed';
  if (result.kind === 'reminder') return 'Previously filed as a reminder';
  const task = lib.tasks.find(t => t.id === result.id);
  if (task?.archived) return 'Linked to an archived task';
  return task ? `Linked to <button class="link" data-act="edit" data-id="${escape(task.id)}">${escape(task.title)}</button> · ${escape(task.project ?? 'Unfiled')}${task.done ? ' · Done' : ''}` : 'Already linked to a task';
}

export function inboxRows(lib: Library, notes: Note[]) {
  const canLink = lib.tasks.some(task => !task.archived);
  return notes.map(note => {
    const prior = priorDecision(note, lib);
    const filed = note.result?.kind === 'task' || note.result?.kind === 'reminder';
    return `<article class="lib-note" data-id="${escape(note.id)}">
      <div class="min-w-0">
        ${note.review ? `<div class="lib-change">Updated source${prior ? ` · ${prior}` : ''}</div>` : ''}
        ${noteContent(note)}
      </div>
      <div class="lib-actions">
        ${filed ? '<button class="subtle" data-entry data-act="dismiss">Acknowledge update</button>' : `
          <button class="subtle" data-entry data-act="accept">Make task</button>
          ${canLink ? '<button class="link" data-act="link">Link to task</button>' : ''}
          ${!note.source ? '<button data-act="edit-note">Edit</button>' : ''}
          <button data-act="dismiss">Dismiss</button>`}
      </div>
    </article>`;
  }).join('');
}

function taskRow(task: Errand, inWeek: boolean, today: string) {
  const point = task.checkpoint;
  const hint = reviewHint(task, today);
  const title = escape(task.title);
  const toggle = task.done ? 'Reopen' : 'Complete';
  const notes = [task.waiting && `Waiting for ${task.waiting}`, point?.current, point?.next && `Next: ${point.next}`];
  return `<article class="lib-task" data-id="${escape(task.id)}" ${task.done ? 'data-done' : ''}>
    <button class="lib-toggle" data-act="complete" aria-label="${toggle} ${title}" title="${task.waiting && !task.done ? 'Clear waiting status to complete' : toggle}" ${task.waiting && !task.done ? 'disabled' : ''}>
      <svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <rect x="2" y="2" width="14" height="14" rx="3"/>${task.done ? '<path d="M5 9l3 3 5-6"/>' : ''}
      </svg>
    </button>
    <button class="lib-title" data-act="edit" data-entry title="Edit ${title}">
      <strong>${title}</strong>
      ${hint ? `<small>${escape(hint)}</small>` : ''}
      ${notes.some(Boolean) ? `<span>${escape(notes.filter(Boolean).join(' · '))}</span>` : ''}
    </button>
    <div class="lib-meta">
      ${point?.priority ? `<span class="capitalize">${escape(point.priority)}</span>` : ''}
      ${task.minutes ? `<span>${task.minutes} min</span>` : ''}
      ${task.due ? `<span>Due ${escape(task.due)}</span>` : ''}
      ${openLink(task.link)}
      <button type="button" class="link" data-act="bearing">See in Bearing</button>
    </div>
    ${inWeek ? '<button class="lib-week-action" data-act="remove">Remove from week</button>' :
      task.week ? `<button class="lib-week-action" data-act="edit-week">Week of ${escape(task.week)}</button>` :
      !task.done ? '<button class="lib-week-action" data-act="add-week">+ This week</button>' : ''}
  </article>`;
}

export function taskGroups(tasks: Errand[], inWeek: boolean, today: string) {
  const groups = new Map<string, Errand[]>();
  for (const task of tasks) {
    if (task.archived) continue;
    const label = task.project ?? '';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(task);
  }
  return [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([project, items]) => {
    items.sort((a,b) => a.done ? (b.done ? 0 : 1) : b.done ? -1 : reviewRank(a, today) - reviewRank(b, today));
    return `<section class="lib-group"><h2>${escape(project || 'Unfiled')} <span>${items.length}</span></h2>${items.map(task => taskRow(task, inWeek, today)).join('')}</section>`;
  }).join('');
}
