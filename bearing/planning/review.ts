import type { Controller } from '../controller.ts';
import { closingPeriod } from '../../common/priorities/triage.ts';
import { achievements } from './personal/day-view.ts';
import { designs } from '../worlds/catalog.ts';
import { bindWork, hasProjectNote, needsHandoff, projectWork, type DayWork } from './day-work.ts';
import { Effort, type Entry } from '../focus/effort.ts';
import { byId, type Choice, escape, field, guardReflow, icon, modEnter, option, closePanel, revealFocus, sheet } from '../desk/paper.ts';
import { resetRound } from '../focus/pomodoro.ts';
import { finished } from '../projects/steps.ts';
import { dutyTitles } from '../interruptions/duty.ts';
import { dayScore } from './priorities.ts';
import { projectTree, type ProjectTree } from '../projects/tree.ts';
import { clock, dateKey, type Project, type Reflection, type Workspace } from '../desk/workspace.ts';

// Minute corrections aren't approved or persisted until explicitly saved.
const corrections = new WeakMap<Entry, string>();
const manualDrafts = new WeakMap<Workspace, { day: string; project: string; minutes: string }>();

function responseDuration(minutes: number) {
  const seconds = Math.round(minutes * 60);
  const whole = Math.floor(seconds / 60);
  return [whole && `${whole} min`, seconds % 60 && `${seconds % 60} sec`].filter(Boolean).join(' ') || '0 sec';
}

// A planned block is not evidence of work. Keep untouched projects out of the
// day's results, but retain a way to see their next actions.
function progress(state: Workspace, review: boolean, tree = projectTree(state.projects)) {
  const today = Effort.total(state.log, state.day, state.day);
  const stats: string[] = [];
  const work: DayWork[] = [];
  const other: DayWork[] = [];
  for (const p of tree.ordered) {
    const active = p.id === state.active;
    const touched = p.steps.some((s) => s.done === state.day || needsHandoff(s, state.day) || (s.waiting && s.rank !== undefined));
    const time = today[p.id];
    const duration = time?.minutes
      ? `${time.minutes} min confirmed`
      : review && time?.unreviewed
        ? 'Time to review'
        : time?.unknown
          ? 'Time unknown'
          : '';
    const row = { p, title: tree.title(p), time: duration, active };
    if (
      touched ||
      duration ||
      hasProjectNote(p, state.day) ||
      (review && active && !finished(p))
    ) {
      if (active) work.unshift(row);
      else work.push(row);
    } else if (review && !finished(p)) other.push(row);
  }
  const score = dayScore(state);
  if (score.won) {
    stats.push(`Main work done · ${score.done}/${score.main}`);
    if (score.extras) stats.push(`${score.extras} extra${score.extras === 1 ? '' : 's'}`);
  } else if (score.steps) stats.push(`${score.steps} ${score.steps === 1 ? 'task' : 'tasks'} done`);
  if (state.covered) stats.push('SOC cover');
  for (const [id, label] of Object.entries(dutyTitles)) {
    if (!today[id]) continue;
    const n = state.log.entries.filter((e) => e.day === state.day && e.project === id).length;
    if (n) {
      const minutes = today[id].minutes;
      stats.push(`${n} ${label}${n === 1 ? '' : 's'}${minutes ? ` · ${responseDuration(minutes)}` : ''}`);
    }
  }
  return { stats: stats.join(' · '), work, other };
}

const prompts = {
  good: 'What worked today?',
  hard: 'What got in the way?',
  next: 'What will you keep or change tomorrow?',
} as const;
const keys = Object.keys(prompts) as (keyof Reflection)[];
function answers(note?: Reflection) {
  if (!note) return '';
  return keys
    .map((key) =>
      note[key].trim() ? `<div><small>${prompts[key]}</small>${escape(note[key].trim())}</div>` : '',
    )
    .join('');
}

function reflection(state: Workspace) {
  const entry = state.reflections?.[state.day];
  const days = Object.keys(state.reflections ?? {})
    .filter((day) => day < state.day)
    .sort()
    .reverse();
  const history = days.length
    ? `<details><summary>Previous reflections</summary>${days
        .map(
          (day) =>
            `<details><summary>${escape(day)}</summary><div class="answers">${answers(state.reflections![day])}</div></details>`,
        )
        .join('')}</details>`
    : '';
  if (state.closed) return `<div class="answers">${answers(entry)}</div>${history}`;
  const fields = keys.map(
    (key, i) => `<label>
    <span><i aria-hidden="true">0${i + 1}</i>${prompts[key]}</span>
    <textarea name="${key}" required rows="1" aria-describedby="writingKeys">${escape(entry?.[key] ?? '')}</textarea>
  </label>`,
  );
  return `<div id="reflection">${fields.join('')}</div><small id="reflectionError" role="alert"></small>${history}`;
}

export function showBrief(state: Workspace, library: Controller['library']) {
  const content = answers(state.reflections?.[state.day]);
  byId('briefDate').textContent = `End of day / ${state.day}`;
  const { stats, work } = progress(state, false);
  const results = work
    .map((row) => `<article class="day-project">${projectWork(row, state.day, 'brief')}</article>`)
    .join('');
  byId('briefResults').innerHTML =
    `<div class="achieved">${stats}</div>${achievements(library, state.day)}${results ? `<div class="brief-work">${results}</div>` : ''}`;
  byId('briefAnswers').innerHTML = content;
}

function week(day: string): { first: string; last: string } {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  const first = dateKey(date);
  date.setDate(date.getDate() + 6);
  return { first, last: dateKey(date) };
}

interface ReviewTimes {
  html: string;
  bind(tools: HTMLElement): void;
  sync(tree: ProjectTree): void;
}

function times(app: Controller, choice: Choice, first: string, last: string, tree: ProjectTree): ReviewTimes {
  const { log, active, day } = app.state;
  const draft = manualDrafts.get(app.state);
  const manual = draft?.day === day ? draft : { day, project: active, minutes: '' };
  const titles = new Map(Object.entries(dutyTitles));
  const fields = new Map<string, { entry: Entry; name: string }>();
  let drafts = 0;
  let rendered = log.entries.length;
  const heading = () =>
    drafts
      ? `Check ${drafts} time ${drafts === 1 ? 'estimate' : 'estimates'} · Optional`
      : fields.size
        ? 'Time by project · Optional'
        : 'Add untimed work · Optional';
  function changed(): void {
    byId('minutesAdded').textContent = '';
    byId('time-heading').textContent = heading();
    app.refresh();
  }

  function status(entry: Entry) {
    const label = entry.confirmed ? entry.minutes === null ? 'Time unknown' : 'Confirmed' : 'Estimate';
    return entry.reason === 'response' && entry.minutes !== null ? `${label} · ${responseDuration(entry.minutes)}` : label;
  }

  function timeLabel(entry: Entry, name: string) {
    if (entry.reason !== 'manual') return name;
    return `${name}, ${entry.minutes === null ? 'time unknown' : `${entry.minutes} min saved`}`;
  }

  function confirm(id: string) {
    const input = byId<HTMLInputElement>(id);
    if (!input.reportValidity()) return;
    const { entry, name } = fields.get(id)!;
    if (!entry.confirmed) drafts--;
    const value = input.valueAsNumber;
    const minutes = entry.reason === 'response' ? Math.round(value * 60) / 60 : value;
    Effort.check(log, log.entries.indexOf(entry), input.value === '' ? null : minutes);
    corrections.delete(entry);
    byId(`${id}-status`).textContent = status(entry);
    const [save, remove] = byId(`${id}-row`).querySelectorAll('button');
    const label = timeLabel(entry, name);
    save.textContent = 'Save';
    save.setAttribute('aria-label', `Save time for ${label}`);
    if (entry.reason === 'manual') {
      input.setAttribute('aria-label', `Minutes for ${label}`);
      remove.setAttribute('aria-label', `Delete time for ${label}`);
    }
    changed();
  }

  // Rows keep their entry identity when a sibling is deleted. Other edits stay in place.
  let sequence = 0;
  // Manual entries have no clock; responses can share a minute. Number them
  // in log order so inserting the latest row first doesn't rename older rows.
  const numbers = new Map<string, number>();
  let removed: HTMLElement | undefined;
  function row(entry: Entry): string {
    const id = `entry-${sequence++}`;
    const project = tree.byId.get(entry.project);
    let title = project ? tree.title(project) : titles.get(entry.project)!;
    const response = entry.reason === 'response';
    if (response || entry.reason === 'manual') {
      const key = `${entry.day}:${entry.project}`;
      const number = (numbers.get(key) ?? 0) + 1;
      numbers.set(key, number);
      title += response ? ` #${number}` : ` · Manual #${number}`;
    }
    const date = `${entry.day === day ? 'Today' : entry.day}${entry.since === undefined || app.state.hidden ? '' : ` · ${clock(entry.since)}`}`;
    const field = { entry, name: `${title}, ${date}` };
    fields.set(id, field);
    const remove = () => {
      if (!entry.confirmed) drafts--;
      const index = log.entries.indexOf(entry);
      Effort.forget(log, index);
      fields.delete(id);
      rendered--;
      removed?.remove();
      const el = byId(`${id}-row`);
      const contents = document.createDocumentFragment();
      contents.append(...el.childNodes);
      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'soft';
      undo.textContent = 'Undo';
      undo.setAttribute('aria-label', `Undo removal of ${timeLabel(entry, field.name)}`);
      undo.onclick = () => {
        log.entries.splice(index, 0, entry);
        if (!entry.confirmed) drafts++;
        fields.set(id, field);
        rendered++;
        removed = undefined;
        el.replaceChildren(contents);
        changed();
        byId(id).focus();
      };
      el.replaceChildren(`Removed ${title}`, undo);
      removed = el;
      changed();
      undo.focus();
    };
    const edit = corrections.get(entry);
    const label = timeLabel(entry, field.name);
    const action = entry.confirmed ? 'Save' : 'Confirm';
    const value = entry.minutes == null ? '' : String(Math.round(entry.minutes * 100) / 100);
    return `<div class="row time-entry" id="${id}-row">
      <div class="main">${escape(title)}<small>${escape(date)} · <span id="${id}-status">${edit !== undefined ? 'Unsaved' : status(entry)}</span></small></div>
      <span class="timing"><input id="${id}" data-entry type="number" min="0" max="1440" ${response ? 'step="0.01" inputmode="decimal"' : 'inputmode="numeric"'}
        aria-label="Minutes for ${escape(label)}" value="${escape(edit ?? value)}">min</span>
      ${choice(action, () => confirm(id), 'soft', `${action} time for ${label}`)}
      ${choice(response ? 'Remove response' : 'Delete', remove, 'danger', response ? `Remove ${label}` : `Delete time for ${label}`)}
    </div>`;
  }

  const add = () => {
    const input = byId<HTMLInputElement>('manual-minutes');
    if (!input.reportValidity()) return;
    const project = byId<HTMLSelectElement>('manual-project').value;
    const entry: Entry = {
      day,
      project,
      minutes: input.valueAsNumber,
      reason: 'manual',
      confirmed: true,
    };
    log.entries.push(entry);
    input.value = '';
    manualDrafts.delete(app.state);
    changed();
    byId('minutesAdded').textContent = `${entry.minutes} min added`;
    input.closest('.manual-time')!.scrollIntoView({ block: 'nearest' });
  };

  const rows: string[] = [];
  for (const entry of log.entries) {
    if (!entry.confirmed) drafts++;
    else if (entry.day < first || entry.day > last) continue;
    rows.push(row(entry));
  }
  // An interruption can append several entries while this form is parked.
  // Insert only those rows; the user's unapproved edits must stay in place.
  function sync(latest: ProjectTree) {
    if (tree !== latest) {
      const select = byId<HTMLSelectElement>('manual-project');
      for (const p of latest.ordered) if (!tree.byId.has(p.id)) select.add(new Option(latest.title(p), p.id));
      tree = latest;
    }
    if (rendered === log.entries.length) return;
    for (; rendered < log.entries.length; rendered++) {
      const entry = log.entries[rendered];
      if (!entry.confirmed) drafts++;
      byId('time-entries').insertAdjacentHTML('afterbegin', row(entry));
    }
    byId('time-heading').textContent = heading();
  }
  function edit(input: HTMLInputElement | HTMLSelectElement) {
    if (input.id === 'manual-project' || input.id === 'manual-minutes') {
      byId('minutesAdded').textContent = '';
      manualDrafts.set(app.state, {
        day,
        project: byId<HTMLSelectElement>('manual-project').value,
        minutes: byId<HTMLInputElement>('manual-minutes').value,
      });
      return;
    }
    if (!input.hasAttribute('data-entry')) return;
    corrections.set(fields.get(input.id)!.entry, input.value);
    byId(`${input.id}-status`).textContent = 'Unsaved';
  }
  // Time edits are available even in a closed brief. Enter commits only this input.
  function bind(tools: HTMLElement) {
    tools.oninput = ({ target }) => {
      if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) edit(target);
    };
    tools.onkeydown = (event) => {
      const { target } = event;
      if (event.defaultPrevented || event.isComposing || event.key !== 'Enter' ||
          event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
          !(target instanceof HTMLInputElement) || target.type !== 'number') return;
      event.preventDefault();
      if (event.repeat) return;
      if (target.id === 'manual-minutes') add();
      else confirm(target.id);
    };
  }
  const html = `<details><summary id="time-heading">${heading()}</summary>
    <p class="subtle">Confirm timer estimates or log untimed work. Only confirmed minutes appear in your brief.</p>
    <div class="manual-time"><label><span>Untimed work today <small id="minutesAdded" role="status"></small></span><select id="manual-project">${tree.ordered.map((p) => option(p.id, tree.title(p), manual.project)).join('')}</select></label>
      ${field('Minutes', 'manual', manual.minutes, 'id="manual-minutes" type="number" inputmode="numeric" min="1" max="1440" required')}
    ${choice('Log minutes', add, 'soft')}</div>
    <small>This week and older drafts · Clear minutes to keep a response with unknown time.</small>
    <div id="time-entries">${rows.reverse().join('')}</div></details>`;
  return { html, sync, bind };
}

const openReviews = new WeakMap<HTMLFormElement, () => void>();
export function updateReview() {
  const form = byId<HTMLFormElement>('wrapForm');
  if (form) openReviews.get(form)?.();
}

// Three beacons mirror the answers themselves. Revising a blank lights no beacon.
function summit(state: Workspace) {
  const horizon = escape(designs[state.world].wrap.horizon).replaceAll('%', '<i>o</i>');
  return `<pre class="summit" aria-hidden="true">${horizon}</pre>`;
}

function light(beacon: HTMLElement, answered: boolean) {
  beacon.classList.toggle('lit', answered);
  beacon.textContent = answered ? '*' : 'o';
}

interface ReflectionEditor {
  inputs: HTMLTextAreaElement[];
  firstMissing(): HTMLTextAreaElement | undefined;
  resume(): void;
  validate(): boolean;
}

function bindReflection(app: Controller, beacons: NodeListOf<HTMLElement>, endButton: HTMLButtonElement): ReflectionEditor {
  const { state } = app;
  const reflection = byId('reflection');
  const inputs = Array.from(reflection.querySelectorAll('textarea'));
  const counter = byId('reflectionCount');
  const error = byId('reflectionError');
  const firstMissing = () => inputs.find((input) => !input.value.trim());
  const resume = () => (firstMissing() ?? endButton).focus();
  let invalid: HTMLTextAreaElement | undefined;
  function clearError() {
    if (!invalid) return;
    invalid.removeAttribute('aria-invalid');
    invalid.setAttribute('aria-describedby', 'writingKeys');
    error.textContent = '';
    invalid = undefined;
  }
  function validate() {
    const missing = firstMissing();
    if (!missing) return true;
    if (missing !== invalid) {
      clearError();
      invalid = missing;
      missing.after(error);
      missing.setAttribute('aria-invalid', 'true');
      missing.setAttribute('aria-describedby', 'reflectionError writingKeys');
      error.textContent = 'Answer this question to end the day.';
    }
    missing.focus();
    missing.scrollIntoView({ block: 'center' });
    return false;
  }

  let count = 0;
  let continuation: HTMLButtonElement | undefined;
  function mark(input: HTMLTextAreaElement, i: number) {
    const answered = !!input.value.trim();
    const label = input.closest('label')!;
    if (label.classList.contains('answered') === answered) return;
    if (answered && invalid === input) clearError();
    count += answered ? 1 : -1;
    label.classList.toggle('answered', answered);
    light(beacons[i], answered);
    label.querySelector('i')!.textContent = answered ? '[x]' : `0${i + 1}`;
  }
  function showCount() {
    const complete = count === inputs.length;
    counter.textContent = complete ? 'Reflection complete' : `${count}/${inputs.length} required answers`;
    if (continuation) continuation.hidden = complete;
  }
  inputs.forEach((input, i) => {
    mark(input, i);
    input.oninput = () => {
      const notes = (state.reflections ??= {});
      const entry = (notes[state.day] ??= { good: '', hard: '', next: '' });
      entry[keys[i]] = input.value;
      if (!entry.good && !entry.hard && !entry.next) delete notes[state.day];
      const previous = count;
      mark(input, i);
      if (count !== previous) showCount();
      app.persist();
    };
  });
  showCount();
  // Keep the heading focused on open so a second W doesn't type in an answer.
  if (count && count < inputs.length && !state.log.running) {
    continuation = document.createElement('button');
    continuation.type = 'button';
    continuation.textContent = 'Continue reflection ↓';
    continuation.className = 'soft';
    continuation.onclick = resume;
    counter.after(continuation);
  }
  return { inputs, firstMissing, resume, validate };
}

const openTask = 'tr[data-step]:not([hidden], [data-status=done])';
const openState = `tbody:not([hidden]) > ${openTask} [data-field=current]`;

function goToWork() {
  const heading = byId('work-heading');
  const first = byId('reviewProgress').querySelector<HTMLTextAreaElement>(openState);
  (first ?? heading).focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'start' });
  first?.scrollIntoView({ block: 'nearest' });
}

// Look forward from the editor, not through every earlier task in All open.
function following(field: HTMLTextAreaElement) {
  const row = field.closest('tr')!;
  const name = field.dataset.field;
  if (name !== 'next') return row.querySelector<HTMLTextAreaElement>(
    name === 'action' ? '[data-field=current]' : '[data-field=next]',
  );
  for (let next = row.nextElementSibling; next; next = next.nextElementSibling) {
    if (next.matches(openTask)) return next.querySelector<HTMLTextAreaElement>('[data-field=current]');
  }
  for (let group = row.parentElement!.nextElementSibling; group; group = group.nextElementSibling) {
    if (group.hasAttribute('hidden')) continue;
    const first = group.querySelector<HTMLTextAreaElement>(openState);
    if (first) return first;
  }
  return null;
}

function bindNavigation(
  form: HTMLFormElement,
  { inputs, firstMissing }: ReflectionEditor,
  stopButton: HTMLButtonElement,
  endButton: HTMLButtonElement,
) {
  const heading = byId('panelTitle');
  const advance = byId<HTMLButtonElement>('reviewAdvance');
  let source: HTMLTextAreaElement | null = null;
  let destination: HTMLTextAreaElement | null = null;

  // The footer and the shortcut use the same destination, including after a view change.
  function updateAdvance() {
    destination = source && !source.closest('[hidden]') ? following(source) : null;
    advance.hidden = !destination;
    if (!destination || !source) return;
    advance.textContent = destination.closest('tbody') !== source.closest('tbody') ? 'Next project'
      : destination.closest('tr') !== source.closest('tr') ? 'Next task' : destination.getAttribute('aria-label');
  }
  form.querySelector('.review-body')!.addEventListener('focusin', ({ target }) => {
    // Recheck pinned headings and expanding editors after the layout change.
    if (target instanceof HTMLElement && target.matches('textarea, :focus-visible')) {
      requestAnimationFrame(() => {
        if (target === document.activeElement) revealFocus();
      });
    }
    source = target instanceof HTMLTextAreaElement && target.dataset.field ? target : null;
    updateAdvance();
  });
  advance.onclick = () => destination?.focus();

  form.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const { key, target, repeat } = event;
    if (key !== 'Enter' && key !== 'Tab') return;
    // Holding Enter as focus moves onto a button must never stop focus or close the day.
    if (repeat && key === 'Enter' && (target === endButton || target === stopButton)) {
      event.preventDefault();
      return;
    }
    if (event.shiftKey || event.altKey) return;
    const modified = event.ctrlKey || event.metaKey;
    const stop = stopButton.hidden ? undefined : stopButton;
    if (target === heading && !modified) {
      event.preventDefault();
      if (repeat) return;
      const start = stop ?? firstMissing() ?? (key === 'Tab' ? inputs[0] : undefined);
      if (start) start.focus();
      else goToWork();
      return;
    }
    // Leave plain Enter and Tab native in editors. Project notes handle their own shortcut.
    if (key !== 'Enter' || !modified || !(target instanceof HTMLTextAreaElement)) return;
    if (target === source) {
      event.preventDefault();
      if (!repeat) (destination ?? firstMissing() ?? stop ?? endButton).focus();
      return;
    }
    const i = inputs.indexOf(target);
    if (i < 0) return;
    event.preventDefault();
    if (repeat) return;
    const next = inputs[i + 1] ?? firstMissing() ?? stop;
    if (next) next.focus();
    else goToWork();
  });
  return updateAdvance;
}

export function review(app: Controller, syncContext: () => void): void {
  const state = app.state;
  const { first, last } = week(state.day);
  const date = new Date(`${state.day}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  let tree = projectTree(state.projects);
  let entries!: ReviewTimes;
  const closed = !!state.closed;
  const title = closed ? 'Review brief' : 'Wrap up';
  const form = sheet(
    title,
    (choice) => {
      entries = times(app, choice, first, last, tree);
      return `<div class="review-body">
      <header class="review-heading">
        <div><h1 id="panelTitle" tabindex="-1" autofocus${closed ? '' : ' aria-describedby="reviewTimer"'}>${title}</h1>
          <time datetime="${escape(state.day)}">${escape(date)}</time></div>
        ${summit(state)}
        <div class="review-results"><strong id="day-stats"></strong><div class="review-tools">${entries.html}</div></div>
      </header>
      ${closed ? '' : `<div class="review-focus">
        <strong id="reviewTimer" role="status"></strong>
        ${choice('Stop focus', stop, 'soft review-stop')}
      </div>`}
      <div class="review-flow">
        <section aria-labelledby="reflection-heading">
          <div class="review-label"><h2 id="reflection-heading">Reflection</h2><span id="reflectionCount" role="status"></span>
            ${closed ? '' : `<small id="writingKeys">Enter for a new line · ${modEnter} to advance</small>`}
            ${choice('Review tasks ↓', goToWork, 'review-jump')}</div>
          ${reflection(state)}
        </section>
        <section aria-labelledby="work-heading">
          <div class="review-label"><h2 id="work-heading" tabindex="-1">Today’s work</h2>
            ${closed ? '' : `<div class="work-view" role="group" aria-label="Show tasks">
              <button type="button" id="todayWork" aria-pressed="true">Today <span></span></button>
              <button type="button" id="allOpen" aria-pressed="false">All open <span></span></button>
            </div><small class="work-guide">Changes save as you type · ${modEnter} skips completed tasks</small>
            <small class="work-touch-guide">Tap a field to edit · Autosaves · Reminders are private</small>`}</div>
          <div id="personalResults"></div>
          ${closingPeriod(state.day) ? `<button type="button" data-do="triage" class="soft">End of ${closingPeriod(state.day)} · Review open tasks</button>` : ''}
          ${closed ? `<div id="reviewProgress"></div><details id="other-work"><summary></summary><div></div></details>` :
            `<table id="reviewProgress" class="work-table" aria-labelledby="work-heading">
              <thead><tr><th scope="col">Task</th><th scope="col">Status</th><th scope="col">Current state</th>
                <th scope="col">Next action</th><th scope="col">Private reminder</th></tr></thead>
            </table>`}
          <p id="noWork" class="subtle" hidden>No tasks or time logged today.</p>
        </section>
      </div>
      </div>
      <div class="review-actions">
        ${choice(`${icon('left')} ${state.closed ? 'Back to brief' : 'Back to work'} <kbd>W</kbd>`, () => closePanel(), 'back-work')}
        ${closed ? '' : `<button id="reviewAdvance" type="button" hidden></button>${choice('End day<small>Stop focus first</small>', end, 'primary review-end')}`}
      </div>`;
    },
    undefined,
    'review',
  );
  form.id = 'wrapForm';
  guardReflow(form, '.follow-up button, .time-entry button, .manual-time button');
  entries.bind(form.querySelector<HTMLElement>('.review-tools')!);
  const stopButton = form.querySelector<HTMLButtonElement>('.review-stop')!;
  const endButton = form.querySelector<HTMLButtonElement>('.review-end')!;
  const beacons = form.querySelectorAll<HTMLElement>('.summit i');
  const editor = closed ? undefined : bindReflection(app, beacons, endButton);
  const updateAdvance = editor && bindNavigation(form, editor, stopButton, endButton);
  if (closed) keys.forEach((key, i) => light(beacons[i], !!state.reflections?.[state.day]?.[key].trim()));

  let stopped = false;
  function stop() {
    stopped = true;
    Effort.stop(state.log, state.day, app.now(), 'close');
    resetRound(state);
    app.refresh();
    editor!.resume();
  }
  function end() {
    if (!editor!.validate()) return;
    state.onQueue = false;
    state.closed = true;
    closePanel(false);
    resetRound(state);
    app.refresh();
    byId('briefTitle').focus({ preventScroll: true });
    byId('recap').closest('main')!.scrollTop = 0;
  }

  const progressView = byId('reviewProgress');
  const showTasks = progressView instanceof HTMLTableElement ? bindWork(progressView, state.day, (project, recount) => {
    if (project.id === state.active) syncContext();
    app.persist();
    if (recount) update();
  }) : undefined;
  const today = byId<HTMLButtonElement>('todayWork');
  const all = byId<HTMLButtonElement>('allOpen');
  let allOpen = false;
  // The closed brief has no editors. Preserve any open notes during time corrections.
  const cards = new Map<Project, HTMLElement>();
  const rest = byId<HTMLDetailsElement>('other-work');
  function showProjects(parent: HTMLElement, rows: DayWork[]) {
    let at = parent.firstElementChild;
    for (const row of rows) {
      let card = cards.get(row.p);
      if (!card) {
        card = document.createElement('article');
        card.className = 'day-project';
        card.innerHTML = projectWork(row, state.day, 'closed');
        cards.set(row.p, card);
      } else card.querySelector('.spent')!.textContent = row.time;
      if (card !== at) parent.insertBefore(card, at);
      at = card.nextElementSibling;
    }
    while (at) {
      const next = at.nextElementSibling;
      at.remove();
      at = next;
    }
  }
  const update = () => {
    if (!!state.closed !== closed) return review(app, syncContext);
    // The incident chooser can add a project while this sheet is parked.
    if (tree.ordered.length !== state.projects.length) tree = projectTree(state.projects);
    if (!closed) {
      const run = state.log.running;
      const status = byId('reviewTimer');
      const text = run
        ? `Still timing ${tree.title(tree.byId.get(run.project)!)}`
        : state.timer.left != null
          ? 'Focus paused'
          : stopped
            ? 'Focus stopped'
            : '';
      if (status.textContent !== text) status.textContent = text;
      // A meeting, incident or break can remove the focused action without a click.
      if (!run && !stopped && document.activeElement === stopButton) byId('panelTitle').focus();
      stopButton.hidden = !run;
      endButton.disabled = !!run;
    }
    const { stats, work, other } = progress(state, true, tree);
    byId('day-stats').textContent = stats;
    const results = achievements(app.library, state.day);
    byId('personalResults').innerHTML = results;
    byId('personalResults').hidden = allOpen;
    const empty = byId('noWork');
    if (showTasks) {
      const counts = showTasks(work, other, allOpen);
      updateAdvance?.();
      today.querySelector('span')!.textContent = String(counts.today);
      all.querySelector('span')!.textContent = String(counts.open);
    } else {
      showProjects(progressView, work);
      rest.hidden = !other.length;
      rest.querySelector('summary')!.textContent = `Other open work · ${other.length}`;
      if (rest.open) showProjects(rest.querySelector('div')!, other);
    }
    empty.hidden = allOpen ? !progressView.hidden : !!(work.length || stats || results);
    empty.textContent = allOpen ? 'No open tasks.' : 'No tasks or time logged today.';
    entries.sync(tree);
  };
  if (closed) rest.ontoggle = () => {
    if (rest.isConnected && rest.open) update();
  };
  else {
    today.onclick = all.onclick = (event) => {
      if (allOpen === (event.currentTarget === all)) return;
      allOpen = !allOpen;
      today.setAttribute('aria-pressed', String(!allOpen));
      all.setAttribute('aria-pressed', String(allOpen));
      update();
    };
  }
  openReviews.set(form, update);
  update();
}
