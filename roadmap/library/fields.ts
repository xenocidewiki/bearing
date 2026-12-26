import {dateOf, monday, safeLink, type Details, type Errand, type Note, type TaskFields} from '../../common/models/library.ts';
import {updateLabel} from '../../common/models/task-update.ts';

// This entry cannot import the sketch's model (it restores sample work on import).
export function escape(value = '') {
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}

export function openLink(url?: string) {
  if (!url || !safeLink(url)) return '';
  const host = escape(new URL(url).host);
  return `<a class="lib-link" target="_blank" rel="noopener noreferrer" href="${escape(url)}" title="Open ${host} in a new tab">Open ${host} ↗</a>`;
}

export function noteContent(note: Note) {
  const info = [note.via, note.due && `Due ${note.due}`, note.minutes && `${note.minutes} min`, note.context];
  return `<div class="lib-note-body">
    <strong>${escape(note.title)}</strong>
    ${note.description ? `<p>${escape(note.description)}</p>` : ''}
    <div class="lib-meta">${info.filter(Boolean).map(value => `<span>${escape(String(value))}</span>`).join('')}${openLink(note.link)}</div>
  </div>`;
}

export function detailFields(item: Partial<Details>, capture = false) {
  const instant = item.due && item.due.length > 10;
  return `<label class="lib-wide">${capture ? 'Note' : 'Task'}
      <input name="title" maxlength="240" required autofocus value="${escape(item.title)}">
    </label>
    <label>Link<input type="url" name="link" maxlength="1024" placeholder="https://" value="${escape(item.link)}"></label>
    <label>Due${instant ? ' · date or ISO timestamp' : ''}<input type="${instant ? 'text' : 'date'}" name="due" value="${escape(item.due)}"></label>
    <details class="lib-wide" ${item.description || item.context || item.via || item.minutes ? 'open' : ''}>
      <summary>Notes, estimate &amp; context</summary>
      <div class="lib-fields">
        <label class="lib-wide">Notes<textarea name="description" maxlength="2000" rows="2">${escape(item.description)}</textarea></label>
        <label>Minutes<input type="number" name="minutes" min="1" max="10080" value="${item.minutes ?? ''}"></label>
        <label>Context<input name="context" maxlength="120" value="${escape(item.context)}"></label>
        <label class="lib-wide">Source label<input name="via" maxlength="120" value="${escape(item.via)}"></label>
      </div>
    </details>`;
}

export function taskFields(item: Partial<Errand>, projects: string[]) {
  const point = item.checkpoint;
  return `${detailFields(item)}
    <label>Project<input name="project" list="lib-projects" maxlength="240" placeholder="Unfiled" value="${escape(item.project)}"></label>
    <datalist id="lib-projects">${projects.map(name => `<option value="${escape(name)}"></option>`).join('')}</datalist>
    <div class="lib-week-field">
      <label>Week of · Monday<input name="week" type="date" min="1000-01-01" max="9999-12-31" value="${escape(item.week)}"></label>
      <button type="button" class="link" data-week="${monday(dateOf(new Date()))}">This week</button>
      <button type="button" class="link" data-week="">Clear</button>
    </div>
    <label>Current state<textarea name="current" rows="2" maxlength="2000">${escape(point?.current)}</textarea></label>
    <label>Next action<textarea name="next" rows="2" maxlength="2000">${escape(point?.next)}</textarea></label>
    <label>Priority<select name="priority">
      <option value="">Not set</option>${(['high','normal','low'] as const).map(p => `<option value="${p}" ${point?.priority === p ? 'selected' : ''}>${p[0].toUpperCase()+p.slice(1)}</option>`).join('')}
    </select></label>
    <label>Waiting for<input name="waiting" maxlength="240" placeholder="Not waiting" value="${escape(item.waiting)}"></label>
    ${point ? `<p class="lib-wide text-dim text-xs">State updated ${escape(updateLabel(point))}</p>` : ''}`;
}

export function readDetails(data: FormData): Details {
  const text = (name: string) => String(data.get(name)).trim() || undefined;
  return {
    title: text('title') ?? '', link: text('link'), due: text('due'), description: text('description'),
    context: text('context'), via: text('via'), minutes: data.get('minutes') ? Number(data.get('minutes')) : undefined,
  };
}

export function readTask(data: FormData): TaskFields {
  const priority = data.get('priority');
  const week = String(data.get('week'));
  return {
    ...readDetails(data), project: String(data.get('project')).trim() || undefined,
    week: week ? monday(week) : undefined, waiting: String(data.get('waiting')).trim() || undefined,
    update: {
      current: String(data.get('current')).trim(), next: String(data.get('next')).trim(),
      priority: priority === 'high' || priority === 'normal' || priority === 'low' ? priority : undefined,
    },
  };
}
