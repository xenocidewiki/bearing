import {appVisible, bindBack, installSwitch, switchApp, syncBack, type DeskOverview, type Reference} from '../../common/navigation/app-switch.ts';
import {mountReview} from '../../common/components/review-deck.ts';
import {taskCard, taskDecision} from '../../common/components/review-items.ts';
import {closingPeriod, needsCheck} from '../../common/priorities/triage.ts';
import {deskOverview} from './desk-overview.ts';
import {LibraryClient} from '../../common/library/client.ts';
import {markOptionalDates} from '../../common/components/dates.ts';
import {dateOf, emptyLibrary, monday, shiftDay, target, validDate, type Change, type Decision, type Errand, type Library, type Note} from '../../common/models/library.ts';
import {pendingNotes, taskEvidence} from '../../common/library/tasks.ts';
import {detailFields, escape, noteContent, readDetails, readTask, taskFields} from './fields.ts';
import {icon} from '../../common/components/icons.ts';
import {inboxRows, taskGroups} from './list.ts';

const views = {projects: 'Projects', week: 'My week', inbox: 'Inbox', review: 'Task review'};
type View = keyof typeof views;
let view: View = 'projects';
let project: string | undefined;
let week = monday(dateOf(new Date()));
let library = emptyLibrary();
let projects: string[] = [];
let saving = false;
let shortcuts = true;
let renderedDate = '';
let updateEditor: (() => void) | undefined;
let updateReview: (() => void) | undefined;
let desk: DeskOverview | undefined;
let requested: Reference | undefined;
let editing: string | undefined;

function ui<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

const client = new LibraryClient('roadmap', updated, message => {
  ui('lib-warning').textContent = message;
  if (dialog.open) ui('lib-offline').textContent = message;
});

// The installed page and standalone sketch share only static assets and styling.
document.body.className = 'lib';
document.body.innerHTML = `<header id="bar">
  <button type="button" id="app-mark" data-switch-app>Roadmap</button>
  <button class="link" id="lib-scope" hidden></button>
  <div class="ml-auto flex items-center gap-1">
    <button data-act="theme" aria-label="Switch light or dark mode">${icon('sun')}</button>
    <button data-act="help" aria-label="Keyboard shortcuts" title="Shortcuts  ?">${icon('help')}</button>
    <button class="capture" data-act="capture">${icon('capture')} Capture <kbd>C</kbd></button>
    <button data-act="disconnect">Disconnect</button>
  </div>
</header>
<main id="lib-start">
  <form autocomplete="off" method="post">
    <h1>Connect Roadmap</h1>
    <p>Open your private inbox, projects and week on this device.</p>
    <label>Roadmap code<input type="password" autocomplete="off" spellcheck="false" required id="lib-code" autofocus></label>
    <p>Use the Roadmap code printed by <code>npm start</code>. It stays in this tab until you disconnect or reload.</p>
    <p id="lib-auth-error" role="alert"></p>
    <button class="primary">Connect</button>
  </form>
</main>
<main id="lib-local" hidden></main>
<div id="lib-work" hidden>
  <aside id="rail" aria-label="Navigation">
    <nav id="lib-nav"></nav>
    <div class="project-select"><h2 class="rail-label">Projects</h2><nav id="lib-projects-nav" aria-label="Projects"></nav></div>
  </aside>
  <main class="min-w-0 min-h-0">
    <div class="lib-toolbar">
      <h1 tabindex="-1" id="lib-title"></h1>
      <input id="lib-search" type="search" autocomplete="off" placeholder="Search  /" aria-label="Search this view">
      <select id="lib-filter" aria-label="Task status"><option value="all">All tasks</option><option value="open">Open</option><option value="done">Done</option></select>
      <button class="primary" data-act="new">${icon('add')} New task <kbd>A</kbd></button>
    </div>
    <div id="lib-week" class="lib-actions">
      <button class="subtle" data-act="previous" aria-label="Previous week">‹</button>
      <label>Week of <input type="date" id="lib-date" min="1000-01-01" max="9999-12-31" required></label>
      <button class="subtle" data-act="next" aria-label="Next week">›</button>
      <button class="link" data-act="current">This week</button>
      <button class="subtle" data-act="select">Add existing task</button>
    </div>
    <div id="lib-warning" role="alert"></div>
    <div id="lib-feedback" role="status"></div>
    <div id="lib-list" tabindex="-1"></div>
  </main>
</div>
<dialog id="lib-dialog" aria-labelledby="lib-heading"></dialog>`;
const gate = ui('lib-start');
const local = ui('lib-local');
const overview = deskOverview(local);
const scope = ui<HTMLButtonElement>('lib-scope');
const workspace = ui('lib-work');
const dialog = ui<HTMLDialogElement>('lib-dialog');
const search = ui<HTMLInputElement>('lib-search');
const filter = ui<HTMLSelectElement>('lib-filter');
const day = ui<HTMLInputElement>('lib-date');
const list = ui('lib-list');
const feedback = ui('lib-feedback');
const code = ui<HTMLInputElement>('lib-code');

function switchScope(showDesk: boolean) {
  local.hidden = !showDesk;
  gate.hidden = showDesk || client.connected;
  workspace.hidden = showDesk || !client.connected;
  scope.hidden = !desk;
  scope.textContent = showDesk ? client.connected ? 'Shared library' : 'Connect Roadmap' : 'Desk overview';
  document.body.classList.toggle('lib-connected', client.connected && !showDesk);
  document.body.classList.toggle('lib-local', showDesk);
  if (showDesk) document.title = 'Desk overview · Roadmap';
  else overview.clear();
}
scope.onclick = () => {
  if (!desk) return;
  requested = undefined;
  switchScope(local.hidden);
  if (!local.hidden) overview.update(desk, {kind:'overview'});
  else if (client.connected) render();
  else code.focus();
};

function lock() {
  client.disconnect();
  library = emptyLibrary();
  projects = [];
  project = undefined;
  view = 'projects';
  week = monday(dateOf(new Date()));
  requested = updateReview = undefined;
  switchScope(false);
  document.title = 'Roadmap';
  for (const id of ['lib-warning','lib-nav','lib-projects-nav','lib-title','lib-list','lib-feedback','lib-auth-error']) ui(id).replaceChildren();
  search.value = code.value = '';
  filter.value = 'all';
  code.focus();
}
lock();
gate.querySelector('form')!.onsubmit = async event => {
  event.preventDefault();
  const submit = gate.querySelector('button')!;
  if (submit.disabled) return;
  submit.disabled = code.disabled = true;
  ui('lib-auth-error').textContent = '';
  const connection = client.connect(code.value);
  code.value = '';
  try {
    await connection;
    ui('lib-title').focus();
    followRequest();
  } catch (error) {
    ui('lib-auth-error').textContent = (error as Error).message;
  } finally {
    submit.disabled = code.disabled = false;
    if (!gate.hidden) code.focus();
  }
};

function updated(data: Library) {
  library = data;
  projects = [...new Set(data.tasks.flatMap(task => !task.archived && task.project ? [task.project] : []))].sort((a,b) => a.localeCompare(b));
  if (project && !projects.includes(project)) project = undefined;
  if (local.hidden) {
    switchScope(false);
    render();
  }
  updateEditor?.();
}

function render() {
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && (list.contains(active) || ui('rail').contains(active)) ? active : null;
  const id = focused?.closest<HTMLElement>('[data-id]')?.dataset.id;
  renderedDate = dateOf(new Date());
  const notes = pendingNotes(library, renderedDate);
  const due = library.tasks.filter(task => needsCheck(task, renderedDate)).length;
  const current = (yes: boolean) => yes ? 'aria-current="page"' : '';
  ui('lib-nav').innerHTML = (Object.keys(views) as View[]).map(page => `<button data-act="${page}" ${current(view === page && project === undefined)}>
    ${icon(page === 'review' ? 'table' : page)}${views[page]}${page === 'inbox' && notes.length ? `<span class="rail-count ml-auto">${notes.length}</span>` : ''}
    ${page === 'review' && due ? `<span class="rail-count ml-auto">${due} due</span>` : ''}
  </button>`).join('');
  ui('lib-projects-nav').innerHTML = ['',...projects].map(name => `<button data-act="project" data-id="${escape(name)}" ${current(project === name)}>${escape(name || 'Unfiled')}</button>`).join('');
  document.title = `${views[view]} · Roadmap`;
  ui('lib-title').textContent = project === undefined ? views[view] : project || 'Unfiled';
  search.hidden = view === 'review';
  filter.hidden = view === 'inbox' || view === 'review';
  ui('lib-week').hidden = view !== 'week';
  list.classList.toggle('lib-review', view === 'review');
  if (view === 'review') {
    if (updateReview) updateReview();
    else updateReview = mountReview(list, {
      period: closingPeriod(renderedDate), today: () => dateOf(new Date()),
      items: () => library.tasks.map(task => taskCard(task)),
      async decide(card, decision) { await client.commit(taskDecision(card, decision)); },
      async moveToWeek(card, currentWeek) {
        const task = library.tasks.find(t => t.id === card.id);
        if (!task || task.revision !== card.revision) throw new Error('Task changed. Review its current week first.');
        await client.commit(selectWeek(task, currentWeek));
        feedback.textContent = 'Moved to this week. No time booked.';
      },
      open: card => run('edit', card.id),
    });
    return;
  }
  updateReview = undefined;
  if (active !== day) day.value = week;
  const q = search.value.trim().toLowerCase();
  const matches = (item: Note | Errand) => !q || [item.title, item.context, item.description, item.via, item.link, item.due,
    ...('created' in item ? [item.project, item.checkpoint?.current, item.checkpoint?.next, item.waiting] : []),
  ].some(s => s?.toLowerCase().includes(q));
  let content: string;
  if (view === 'inbox') {
    content = inboxRows(library, notes.filter(matches));
  } else {
    const visible = library.tasks.filter(task => !task.archived && (view !== 'week' || task.week === week) &&
      (project === undefined || (task.project ?? '') === project) &&
      (filter.value === 'all' || !!task.done === (filter.value === 'done')) && matches(task));
    content = taskGroups(visible, view === 'week', renderedDate);
  }
  if (!content) {
    const filtered = q || (view !== 'inbox' && filter.value !== 'all');
    const message = filtered ? 'No matches.' : view === 'week' ? 'No tasks selected for this week.' : view === 'inbox' ? 'Inbox is clear.' : 'No tasks here yet.';
    const action = filtered ? '<button class="link" data-act="reset">Clear filters</button>' : view === 'inbox' ? '<button class="link" data-act="capture">Capture a note</button>' : '<button class="link" data-act="new">New task</button>';
    content = `<div class="blank">${message} ${action}</div>`;
  }
  list.innerHTML = content;
  if (focused && !dialog.open) {
    const replacement = [...workspace.querySelectorAll<HTMLElement>(`[data-act="${focused.dataset.act}"]`)].find(el => el.closest<HTMLElement>('[data-id]')?.dataset.id === id);
    (replacement ?? ui('lib-title')).focus({preventScroll:true});
  }
}

function visit(page: View, label?: string) {
  view = page;
  project = label;
  search.value = '';
  filter.value = 'all';
  feedback.textContent = '';
  render();
  list.scrollTop = 0;
  (list.querySelector<HTMLElement>('.review-card') ?? ui('lib-title')).focus({preventScroll:true});
}
search.oninput = filter.onchange = render;
// A wait can become urgent and an intention can age out overnight even when
// the next library query returns 204. Recompute the local boundary across DST.
function dayChanged() {
  if (appVisible() && local.hidden && client.connected && renderedDate !== dateOf(new Date())) render();
}
function watchDate() {
  const next = new Date();
  next.setHours(24,0,0,0);
  window.setTimeout(() => { dayChanged(); watchDate(); }, next.getTime() - Date.now() + 1);
}
watchDate();
document.addEventListener('visibilitychange', dayChanged);
day.onchange = () => {
  if (!day.validity.valid || !validDate(day.value)) return;
  const value = monday(day.value);
  if (validDate(value)) week = value;
  render();
};
day.onblur = () => { day.value = week; };

function selectWeek(task: Errand, chosen?: string): Change {
  const {title, description, via, due, context, minutes, link, project, waiting} = task;
  return {op:'tasks.update', input:{...target(task), task:{title, description, via, due, context, minutes, link, project, waiting, week:chosen}}};
}

function decide(note: Note, decision: Decision): Change {
  return {op:'inbox.resolve', input:{...target(note), source:note.source, decision}};
}

async function save(change: Change, message: string) {
  if (saving) return;
  saving = true;
  const form = dialog.querySelector('form');
  if (form) {
    ui('lib-error').textContent = '';
    form.querySelector('fieldset')!.disabled = true;
    form.querySelector<HTMLButtonElement>('[type=submit]')!.disabled = true;
  }
  feedback.textContent = 'Saving…';
  try {
    const result = await client.commit(change);
    feedback.textContent = message;
    if (change.op === 'inbox.resolve' && result.taskId) {
      const open = document.createElement('button');
      open.className = 'link ml-2';
      open.dataset.act = 'edit';
      open.dataset.id = result.taskId;
      open.textContent = 'Open task';
      feedback.append(open);
    }
    if (form && dialog.open) dialog.close();
  } catch (error) {
    feedback.textContent = '';
    const outlet = form && dialog.open ? ui('lib-error') : feedback;
    outlet.textContent = (error as Error).message;
  } finally {
    saving = false;
    if (form && dialog.open) {
      form.querySelector('fieldset')!.disabled = false;
      form.querySelector<HTMLButtonElement>('[type=submit]')!.disabled = false;
      updateEditor?.();
    }
  }
}

type Editor = {
  title: string; fields: string; submit: string; message: string;
  change: (data: FormData) => Change; note?: Note; task?: Errand;
};
function edit({title, fields, submit, message, change, note, task}: Editor) {
  editing = task?.id;
  dialog.innerHTML = `<form autocomplete="off" method="dialog">
    <header><h2 id="lib-heading">${title}</h2>
      <button class="link" type="button" ${task ? `data-switch-app="shared" data-ref="${escape(task.id)}"` : 'data-switch-app'}>${task ? 'See in Bearing' : 'Bearing'}</button>
      <button type="button" data-act="close" aria-label="Close">×</button></header>
    <div id="lib-request" role="status" hidden>Another task is waiting. Finish this edit first.</div>
    <div class="lib-scroll">
      <div id="lib-evidence"></div>
      <fieldset class="lib-fields">${fields}</fieldset>
    </div>
    <div id="lib-offline" role="alert"></div><div id="lib-error" role="alert"></div><div id="lib-stale" role="status"></div>
    <footer><button type="button" class="subtle" data-act="close">Cancel</button>
      <button class="primary" type="submit">${submit}</button></footer>
  </form>`;
  const form = dialog.querySelector('form')!;
  markOptionalDates(form);
  form.oninput = form.onchange = () => { form.dataset.edited = ''; };
  const submitButton = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  ui('lib-offline').textContent = ui('lib-warning').textContent;
  // Keep the form and original revision while refreshing live evidence around it.
  updateEditor = () => {
    let stale = '';
    let evidence = '';
    if (task) {
      const latest = library.tasks.find(t => t.id === task.id);
      if (latest?.revision !== task.revision) stale = latest ? `Changed elsewhere: ${latest.title}${latest.archived ? ' · Archived' : latest.done ? ' · Done' : ' · Open'}.` : 'Task no longer available.';
      evidence = taskEvidence(library,task.id).map(noteContent).join('');
    }
    if (note) {
      const latest = library.captures.find(item => item.id === note.id);
      if (latest && (latest.source || form.elements.namedItem('choice') || latest.revision !== note.revision)) evidence = noteContent(latest);
      if (!latest || latest.revision !== note.revision || latest.source?.version !== note.source?.version || latest.source?.generation !== note.source?.generation) {
        const linked = library.tasks.find(t => t.id === latest?.result?.id);
        stale = linked ? `Already linked to ${linked.title}.` : latest?.result ? 'Already reviewed elsewhere.' : latest ? 'The note changed elsewhere.' : 'Source no longer available.';
      }
    }
    ui('lib-evidence').innerHTML = evidence;
    ui('lib-stale').textContent = stale && `${stale} Your draft is here. Close and reopen to use the latest version.`;
    submitButton.disabled = saving || !!stale;
  };
  updateEditor();
  const selectedWeek = form.querySelector<HTMLInputElement>('input[name=week]');
  if (selectedWeek) selectedWeek.onchange = () => {
    if (validDate(selectedWeek.value)) selectedWeek.value = monday(selectedWeek.value);
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (!submitButton.disabled) void save(change(new FormData(form)),message);
  };
  openDialog();
}

function chooseTask(note?: Note) {
  const candidates = library.tasks.filter(task => !task.archived && (note || (!task.done && task.week !== week)));
  const fields = `<label class="lib-wide">Task<select name="choice" required autofocus>
      <option value="">Choose a task…</option>
      ${candidates.map(task => `<option value="${escape(task.id)}">${escape(task.title)} · ${escape(task.project ?? 'Unfiled')}${task.done ? ' · Done' : ''}${task.week ? ` · Week of ${escape(task.week)}` : ''} · ${escape(task.id.slice(0,8))}</option>`).join('')}
    </select></label>
    <p class="lib-wide text-quiet">${note ? 'Attach this note without changing the task or its status.' : `Move the selected task to the week of ${week}. Its due date stays the same.`}</p>`;
  if (!candidates.length) {
    feedback.textContent = 'No other open tasks to add.';
    return;
  }
  edit({title:note ? 'Link to existing task' : 'Add existing task', fields, note,
    submit:note ? 'Link task' : 'Add to week', message:note ? 'Note linked.' : 'Week updated.',
    change:data => {
      const task = candidates.find(item => item.id === data.get('choice'))!;
      return note ? decide(note,{kind:'link',taskId:task.id}) : selectWeek(task,week);
    },
  });
}

function taskEditor(task?: Errand, note?: Note) {
  const initial = task ?? (note?.source ? {title:note.title,due:note.due,minutes:note.minutes} : note) ?? {project,week:view === 'week' ? week : undefined};
  edit({title:task ? 'Edit task' : note ? 'Make task' : 'New task', fields:taskFields(initial,projects), task, note,
    submit:task ? 'Save changes' : 'Create task', message:task ? 'Task updated.' : 'Task created.',
    change:data => {
      const fields = readTask(data);
      if (task) return {op:'tasks.update',input:{...target(task),task:fields}};
      if (note) return decide(note,{kind:'createTask',task:fields});
      return {op:'tasks.create',input:{task:fields}};
    },
  });
}

function help() {
  const keys = [['Alt + /','Switch to Bearing'],['1 / 2 / 3 / 4','Projects / My week / Inbox / Task review'],['C','Capture to Inbox'],['A','New task'],['/','Search'],['J / K','Next / previous item'],['Enter','Activate focused control'],['⌘ / Ctrl + Enter','Save editor'],['Esc','Close editor'],['?','Shortcuts']];
  dialog.innerHTML = `<section class="key-help"><div><h2 id="lib-heading">Shortcuts</h2><button class="link" data-act="close">Close</button></div>
    ${keys.map(([key,label]) => `<div><span>${label}</span><kbd>${key}</kbd></div>`).join('')}
    <label><input type="checkbox" ${shortcuts ? 'checked' : ''}> Single-key shortcuts</label><div id="lib-offline" role="alert"></div></section>`;
  dialog.querySelector('input')!.onchange = () => {
    shortcuts = !shortcuts;
    document.body.classList.toggle('lib-no-keys', !shortcuts);
    updateReview?.();
  };
  openDialog();
}

function openDialog() {
  dialog.showModal();
  syncBack();
}
function cancelDialog() {
  if (dialog.querySelector('form[data-edited]')) {
    ui('lib-error').textContent = 'Unsaved changes. Keep editing, or choose Cancel to discard.';
    return;
  }
  dialog.close();
}
dialog.oncancel = event => {
  event.preventDefault();
  cancelDialog();
};
bindBack(() => dialog.open, cancelDialog);
dialog.onclose = () => {
  editing = updateEditor = undefined;
  dialog.replaceChildren();
  if (document.activeElement === document.body) ui('lib-title').focus();
  followRequest();
  syncBack();
};

// The two grants never cross the switch. Resolve IDs only against the receiving
// app's refreshed scope, and wait behind any unsubmitted editor.
function followRequest() {
  const target = requested;
  if (!target || !appVisible()) return;
  if (dialog.open) {
    if (target.kind === 'shared' && editing === target.id) requested = undefined;
    else if (saving || dialog.querySelector('form[data-edited]')) ui('lib-request').hidden = false;
    else dialog.close();
    return;
  }
  if (desk && (target.kind === 'overview' || target.kind === 'step' || target.kind === 'personal')) {
    switchScope(true);
    overview.update(desk, target);
  } else {
    switchScope(false);
    if (!client.connected) {
      code.focus();
      return;
    }
    visit('projects');
    if (target.kind === 'shared') {
      const task = library.tasks.find(t => t.id === target.id);
      if (task && !task.archived) taskEditor(task);
      else feedback.textContent = task ? 'Task archived. Restore it from Task review.' : 'Task unavailable in this library.';
    }
  }
  requested = undefined;
}

function run(action: string, id?: string) {
  if (action === 'theme') {
    const light = document.documentElement.toggleAttribute('data-light');
    document.querySelector('[data-act=theme]')!.innerHTML = icon(light ? 'moon' : 'sun');
    return;
  }
  if (!client.connected || saving) return;
  switch (action) {
    case 'disconnect': return lock();
    case 'help': return help();
    case 'inbox': case 'week': case 'projects': case 'review': return visit(action);
    case 'project': return visit('projects', id);
    case 'reset': return visit(view, project);
    case 'previous': case 'next': case 'current': {
      const value = action === 'current' ? monday(dateOf(new Date())) : shiftDay(week,action === 'next' ? 7 : -7);
      if (validDate(value)) week = value;
      render();
      return;
    }
    case 'new': return taskEditor();
    case 'select': return chooseTask();
    case 'capture': return edit({title:'Capture to Inbox',fields:detailFields({},true),submit:'Save to Inbox',message:'Saved to Inbox.',
      change:data => ({op:'inbox.capture',input:readDetails(data)})});
  }
  const note = library.captures.find(item => item.id === id);
  if (note) {
    switch (action) {
      case 'accept': return taskEditor(undefined,note);
      case 'link': return chooseTask(note);
      case 'edit-note': return edit({title:'Edit note',fields:detailFields(note,true),note,submit:'Save changes',message:'Note updated.',
        change:data => ({op:'inbox.edit',input:{...target(note),capture:readDetails(data)}})});
      case 'dismiss': return void save(decide(note,{kind:'dismiss'}),note.result ? 'Update acknowledged.' : 'Note dismissed.');
    }
  }
  const task = library.tasks.find(item => item.id === id);
  if (!task || task.archived) return;
  switch (action) {
    case 'bearing': return switchApp({kind:'shared', id:task.id});
    case 'edit': return taskEditor(task);
    case 'edit-week': taskEditor(task); dialog.querySelector<HTMLInputElement>('[name=week]')!.focus(); return;
    case 'complete': return void save({op:task.done ? 'tasks.reopen' : 'tasks.complete',input:target(task)},task.done ? 'Task reopened.' : 'Task completed.');
    case 'remove': return void save(selectWeek(task),'Removed from week.');
    case 'add-week': return void save(selectWeek(task,monday(dateOf(new Date()))),'Added to this week.');
  }
}

document.addEventListener('click', event => {
  const button = (event.target as Element).closest('button');
  if (!button) return;
  if (button.dataset.week !== undefined) {
    const picker = dialog.querySelector<HTMLInputElement>('[name=week]')!;
    picker.value = button.dataset.week;
    picker.dispatchEvent(new Event('change'));
  } else if (button.dataset.act === 'close') {
    dialog.close();
  } else if (button.dataset.act) run(button.dataset.act, button.closest<HTMLElement>('[data-id]')?.dataset.id);
});
window.addEventListener('keydown', event => {
  if (event.isComposing || event.defaultPrevented || event.altKey || event.repeat) return;
  if (!local.hidden) {
    if (shortcuts && !event.ctrlKey && !event.metaKey && event.key === '/' && !(event.target as Element).closest('input,select')) {
      event.preventDefault();
      overview.search.focus();
    }
    return;
  }
  if (!client.connected) return;
  if (dialog.open) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      dialog.querySelector('form')?.requestSubmit();
    }
    return;
  }
  if (event.ctrlKey || event.metaKey || !shortcuts || (event.target as Element).closest('input,textarea,select,[contenteditable]')) return;
  const key = event.key.toLowerCase();
  if (key === '/' && !search.hidden) search.focus();
  else if (key === 'j' || key === 'k') {
    const items = [...list.querySelectorAll<HTMLElement>('[data-entry]')];
    const index = items.indexOf(document.activeElement as HTMLElement);
    items[Math.max(0,Math.min(items.length-1,index+(key === 'j' ? 1 : -1)))]?.focus();
  } else {
    const actions: Record<string,string> = {'1':'projects','2':'week','3':'inbox','4':'review',c:'capture',a:'new','?':'help'};
    if (!actions[key]) return;
    run(actions[key]);
  }
  event.preventDefault();
});

installSwitch({
  name: 'Roadmap',
  async resume(target, source) {
    if (!desk && source && window.frameElement && !source.connected && !target) target = {kind:'overview'};
    desk = source;
    scope.hidden = !source;
    if (target) requested = target;
    if (client.connected) {
      try { await client.refresh(); }
      catch { return; } // LibraryClient keeps the existing view and reports the outage.
      if (!appVisible()) return;
      if (local.hidden && renderedDate !== dateOf(new Date())) render();
    }
    if (requested) followRequest();
    else if (desk && !local.hidden) overview.update(desk);
    else scope.textContent = 'Desk overview';
  },
});
