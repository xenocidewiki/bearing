import type { Controller } from '../controller.ts';
import { handoffFor } from '../desk/handoff.ts';
import { matchesSource, taskSource } from '../inbox/inbox.ts';
import { byId, closePanel, escape, filterBox, notify, position, returnOnCancel, sheet } from '../desk/paper.ts';
import { dayScore, prioritize } from '../planning/priorities.ts';
import { finished, reorderTask } from './steps.ts';
import { projectTree } from './tree.ts';
import { ridge } from '../desk/wayfinding.ts';
import type { Project, Step } from '../desk/workspace.ts';

interface Cursor {
  detail: boolean;
  listTop: number;
  detailTop: number;
  control?: string;
  search?: Step['selection'];
  child?: Project;
  expanded?: string[];
  empty?: boolean;
}
interface Actions {
  create(parent: Project | undefined, saved: (p: Project) => void): void;
  settings(p: Project, saved: () => void): void;
  edit(p: Project, item: Step | undefined, saved: (project: Project, step?: Step) => void): void;
  schedule(p: Project, back: () => void): void;
  work(p: Project, item: Step): void;
}

// Inspecting a project or task is local to this page. Only Work changes the Desk.
export function projectPage(
  app: Controller,
  actions: Actions,
  initial?: Project,
  focus?: Step,
  exit?: () => void,
  cursor?: Cursor,
) {
  const { state } = app;
  const tree = projectTree(state.projects);
  const projects = tree.ordered;
  const place = position('work');
  let picked = initial ?? tree.byId.get(place.id ?? '') ?? tree.byId.get(state.active)!;
  let selected = focus ?? picked.steps[picked.current];
  let entry: HTMLButtonElement | undefined;
  const matches = new Map<Project, Step[]>();
  let term = '';
  function firstMatch(results: Step[] | undefined) {
    return results?.find((s) => s.action.toLowerCase().includes(term)) ?? results?.[0];
  }
  const form = sheet('Projects', (choose) => {
    const open: string[] = [], done: string[] = [];
    for (const [index, p] of projects.entries()) {
      const complete = finished(p);
      const parent = tree.parent(p);
      const nested = parent && finished(parent) === complete;
      const prefix = nested ? `<span class="branch-arm" aria-hidden="true">${'  '.repeat(Math.min(3, tree.depth(p) - 1))}|-</span>` : '';
      const progress = p.steps.reduce((n, s) => n + Number(!!s.done), 0);
      const status = p.id === state.active ? 'On Desk' : p.steps[p.current].waiting ? 'On hold' : state.savePoint?.project === p.id ? 'Parked' : '';
      const name = escape(parent && !nested ? tree.title(p) : tree.name(p));
      (complete ? done : open).push(`<button type="button" data-file="${index}" class="work-entry" aria-controls="workPreview" title="${escape(tree.title(p))}">
        ${prefix}<span class="file-name">${name}<small>${status ? `<b>${status}</b> · ` : ''}${progress}/${p.steps.length} done</small></span><i aria-hidden="true">&gt;</i></button>`);
    }
    return `<div class="project-layout">
      <section class="project-index" aria-label="Browse projects">
        <div class="project-count"><span>${open.length} open</span>${state.closed ? '<button type="button" class="soft" data-do="return">Reopen day</button>' : choose('+ Project <kbd>N</kbd>', () => create(), 'soft new-project', 'New project')}</div>
        ${filterBox('workSearch', 'Find a project or task', place.query)}
        <div class="work-list">${open.join('')}${done.length ? `<details class="finished-work" ${finished(picked) ? 'open' : ''}><summary>Finished · ${done.length}</summary>${done.join('')}</details>` : ''}
          <p class="empty-readout" role="status" hidden>No matches. Try fewer words.</p></div>
        <div class="other-views"><button type="button" data-do="board">Task board <kbd>Shift+B</kbd></button><button type="button" data-do="atlas">Atlas <kbd>Shift+M</kbd></button></div>
      </section>
      <section id="workPreview" aria-label="Selected project"></section>
    </div>`;
  }, undefined, 'work');
  const list = form.querySelector<HTMLElement>('.work-list')!;
  const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('.work-entry'));
  const complete = list.querySelector<HTMLDetailsElement>('.finished-work');
  const empty = list.querySelector<HTMLElement>('.empty-readout')!;
  const search = byId<HTMLInputElement>('workSearch');
  const preview = byId('workPreview');
  const projectFor = (button: HTMLElement) => projects[Number(button.dataset.file)];
  const mode = () => form.classList.contains('in-project');
  const taskButton = () => preview.querySelector<HTMLButtonElement>('.task-choice[aria-expanded=true]');

  function showList() {
    // After leaving a deep link, all subsequent selections belong to this list.
    if (initial) {
      initial = undefined;
      preview.querySelector('.back-index')?.remove();
    }
    form.classList.remove('in-project');
    returnOnCancel(exit);
  }
  function toList(find = false) {
    showList();
    const target = find ? search : entry ?? search;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
    if (find) search.select();
  }
  function toTasks(opening = false) {
    if (!entry) return;
    form.classList.add('in-project');
    returnOnCancel(initial ? exit : () => toList(), initial ? 'Back' : 'Projects');
    const target = taskButton()!;
    const overview = opening && !matches.has(picked) && selected === picked.steps[picked.current];
    if (overview) {
      preview.scrollTop = 0;
      if (target.getBoundingClientRect().bottom > preview.getBoundingClientRect().bottom) {
        byId('projectHeading').focus({ preventScroll: true });
        return;
      }
    }
    target.focus({ preventScroll: true });
    if (!overview) target.parentElement!.scrollIntoView({ block: 'nearest' });
  }
  function expanded() {
    return ['.finished-work', '.child-projects', '.task-draft'].filter((selector) =>
      form.querySelector<HTMLDetailsElement>(selector)?.open);
  }
  function expand(sections: string[]) {
    for (const selector of sections) {
      const section = form.querySelector<HTMLDetailsElement>(selector);
      if (section) section.open = true;
    }
  }
  function redraw() {
    const sections = expanded();
    render(picked, selected);
    expand(sections);
  }
  function restore() {
    const anchor = document.activeElement;
    const cursor: Cursor = {
      detail: mode() || preview.contains(anchor), listTop: list.scrollTop, detailTop: preview.scrollTop,
      expanded: expanded(), empty: !entry,
    };
    const query = search.value;
    if (anchor === search) cursor.search = [search.selectionStart!, search.selectionEnd!, search.selectionDirection!];
    else if (anchor instanceof HTMLButtonElement && form.contains(anchor)) {
      cursor.control = ['new-project', 'add-task', 'route-goal', 'plan-work', 'new-branch', 'edit-route', 'go-work', 'task-rank']
        .map((name) => `.${name}`).find((selector) => anchor.matches(selector));
    }
    return (child?: Project) => {
      place.id = picked.id;
      place.query = query;
      // The child may have been refiled in its settings before going back.
      projectPage(app, actions, initial ? picked : undefined, selected, exit,
        child?.parentId === picked.id ? { ...cursor, detail: true, child } : cursor);
    };
  }
  place.resume = restore;
  function openChild(p: Project) {
    const back = restore();
    projectPage(app, actions, p, undefined, () => back(p));
  }
  function create(parent?: Project) {
    const back = restore();
    actions.create(parent, (p) => {
      const child = parent && p.parentId === parent.id ? p : undefined;
      projectPage(app, actions, p, undefined, () => back(child));
    });
    returnOnCancel(back);
  }
  function edit(item?: Step) {
    const back = restore();
    actions.edit(picked, item, (project, step) =>
      projectPage(app, actions, project, step, initial ? exit : () => projectPage(app, actions)));
    returnOnCancel(back);
  }
  function details(item: Step) {
    const done = item.done;
    const current = item === picked.steps[picked.current];
    const onDesk = picked.id === state.active;
    const label = done ? 'Reopen task' : item.waiting ? 'Resume task' : current && onDesk ? 'Back to draft' : 'Work on this';
    const warning = !onDesk ? '<span class="stop-switch">End round + </span>' : '';
    const marked = item.rank !== undefined;
    return `${item.finish ? `<p class="task-why">${escape(item.finish)}</p>` : ''}
      ${item.starter ? `<p>${item.starter === 'done' ? 'Starter done' : 'First'}: ${escape(item.hint)}</p>` : ''}
      ${item.waiting ? `<p class="task-wait">Waiting for: ${escape(item.waiting)}</p>` : ''}
      ${item.text.trim() ? `<details class="task-draft"><summary>Draft · ${escape(item.text.trim().split('\n', 1)[0].slice(0, 72))}</summary><p class="stamp">${escape(item.text)}</p></details>` : ''}
      ${taskSource(picked, picked.steps.indexOf(item))}
      ${state.closed ? '<small>Reopen the day to work on tasks.</small>' : `<div class="project-actions">
        <button type="button" class="go-work soft">${warning}${label}</button>
        <button type="button" class="edit-route">Edit <kbd>R</kbd></button>
        <button type="button" data-switch-app="step" data-ref="${escape(item.id)}">See in Roadmap</button>
        ${done || dayScore(state).won ? '' : `<button type="button" class="task-rank" aria-pressed="${marked}">${marked ? '− Main' : '+ Main'}</button>`}
      </div>`}`;
  }
  // On a narrow screen the list is the only preview of what Enter opens.
  function taskHint(button: HTMLButtonElement, p: Project, choice?: Step) {
    const results = matches.get(p);
    const item = choice ?? firstMatch(results);
    const hint = button.querySelector('.match-label');
    if (!item || (!results && item === p.steps[p.current])) {
      hint?.remove();
      return;
    }
    const line = hint ?? document.createElement('small');
    line.className = 'match-label';
    if (results && choice && !results.includes(item)) line.textContent = `Match: ${firstMatch(results)!.action} · Opens: ${item.action}`;
    else line.textContent = results && results.length > 1 ? `${item.action} (+${results.length - 1} more)` : item.action;
    if (!hint) button.querySelector('.file-name')!.append(line);
  }
  function selectTask(item: Step) {
    selected = item;
    taskHint(entry!, picked, item);
    const old = taskButton();
    if (old) {
      old.setAttribute('aria-expanded', 'false');
      old.tabIndex = -1;
      old.nextElementSibling!.remove();
    }
    const button = preview.querySelector<HTMLButtonElement>(`[data-step="${picked.steps.indexOf(item)}"]`)!;
    button.setAttribute('aria-expanded', 'true');
    button.tabIndex = 0;
    button.insertAdjacentHTML('afterend', `<div class="task-inspection">${details(item)}</div>`);
  }
  function render(p: Project, item?: Step) {
    const parent = tree.parent(p);
    const children = tree.children(p);
    const context = handoffFor(p, state.day);
    const results = matches.get(p);
    const fact = (name: string, value: string) => value ? `<div class="preview-fact"><b>${name}</b><span>${escape(value)}</span></div>` : '';
    preview.dataset.project = p.id;
    preview.innerHTML = `${initial ? '<button type="button" class="back-index">← Projects</button>' : ''}<div class="project-hero"><div>
      ${parent ? `<button type="button" class="branch-parent">↑ ${escape(tree.title(parent))}</button>` : ''}
      <h3 id="projectHeading" tabindex="-1">${escape(tree.name(p))}</h3>
      ${p.aim && p.aim !== p.title ? `<p class="project-goal">${escape(p.aim)}</p>` : ''}
      </div>${ridge(p)}</div>
      ${state.closed ? '' : `<div class="project-actions project-management">
        <button type="button" class="route-goal">Project settings</button>
        ${p.steps[p.current].done ? '' : '<button type="button" class="plan-work">Schedule project</button>'}
        ${finished(p) ? '' : '<button type="button" class="new-branch">+ Subproject <kbd>Shift+N</kbd></button>'}
      </div>`}
      ${fact('Current state', context.now)}${fact('Next', context.next)}
      ${children.length ? `<details class="child-projects"><summary>Subprojects · ${children.length}</summary>${children.map((c, i) => `<button type="button" class="child-project" data-child="${i}">|- ${escape(tree.name(c))} <small>${finished(c) ? 'Finished' : `${c.steps.filter((s) => !s.done).length} left`}</small></button>`).join('')}</details>` : ''}
      <div class="project-count task-count"><h4>Tasks <span>${p.steps.filter((s) => s.done).length}/${p.steps.length} done</span></h4>
        ${state.closed ? '' : `<button type="button" class="primary add-task" aria-label="Add task to ${escape(tree.title(p))}">+ Task <kbd>A</kbd></button>`}
      </div>
      ${p.awaitingNext && !state.closed ? `<button type="button" class="decide-project soft">${p.id === state.active ? '' : '<span class="stop-switch">End round + </span>'}Finish or extend on Desk</button>` : ''}
      <div class="route-steps">${p.steps.map((s, i) => {
        const current = !s.done && i === p.current;
        const status = s.done ? 'Done' : s.waiting ? 'On hold' : current ? (p.id === state.active ? 'On Desk' : 'Next in project') : '';
        const hit = results?.includes(s);
        const found = hit && !s.action.toLowerCase().includes(term)
          ? (s.label.toLowerCase().includes(term) ? s.label : s.waiting?.toLowerCase().includes(term) ? s.waiting : s.hint.toLowerCase().includes(term) ? s.hint : 'Source') : '';
        return `<div class="project-task${current ? ' selected' : ''}${hit ? ' match' : ''}">
          <button type="button" class="task-choice" data-step="${i}" aria-expanded="false" tabindex="-1">
            <i aria-hidden="true">${s.done ? '[x]' : s.waiting ? '[-]' : current ? '[@]' : '[ ]'}</i>
            <span>${escape(s.action)}${found ? `<small>Match · ${escape(found)}</small>` : ''}</span>
            <small>${status}${s.rank !== undefined && !s.done ? `${status ? ' · ' : ''}Main` : ''}</small>
          </button></div>`;
      }).join('')}</div>
      <div class="key-guide"><span>${state.noKeys ? '↑↓' : 'J/K'} browse</span><span>← Projects</span>${state.closed ? '' : '<span>Shift ↑↓ reorder</span><span>Shift Enter work</span>'}</div>`;
    selectTask(item && p.steps.includes(item) ? item : firstMatch(results) ?? p.steps[p.current]);
    preview.scrollTop = 0;
    if ((results || item) && preview.offsetWidth) taskButton()!.scrollIntoView({ block: 'nearest' });
  }
  function select(button: HTMLButtonElement, item?: Step) {
    if (entry) {
      if (entry !== button) taskHint(entry, picked);
      entry.classList.remove('picked');
      entry.setAttribute('aria-pressed', 'false');
      entry.tabIndex = -1;
    }
    entry = button;
    entry.classList.add('picked');
    entry.setAttribute('aria-pressed', 'true');
    entry.tabIndex = 0;
    picked = projectFor(button);
    place.id = picked.id;
    render(picked, item);
  }
  function filter(preferred?: Project, item?: Step) {
    term = search.value.trim().toLowerCase();
    if (complete && (!!term !== !!place.query || preferred)) complete.open = !!term || !!preferred && finished(preferred);
    place.query = search.value;
    matches.clear();
    let first: HTMLButtonElement | undefined;
    for (const button of buttons) {
      const p = projectFor(button);
      if (term) {
        const hits = p.steps.filter((s) => `${s.action} ${s.label} ${s.hint} ${s.waiting ?? ''}`.toLowerCase().includes(term) || matchesSource(s.trace, term));
        if (hits.length) matches.set(p, hits);
      }
      button.hidden = !!term && !matches.has(p) && !tree.title(p).toLowerCase().includes(term) && !matchesSource(p.trace, term);
      button.tabIndex = -1;
      taskHint(button, p);
      if (!button.hidden && (!finished(p) || complete?.open) && (!first || p === preferred)) first = button;
    }
    if (complete) complete.hidden = !complete.querySelector('.work-entry:not([hidden])');
    if (preferred && term && (!first || projectFor(first) !== preferred)) {
      search.value = '';
      filter(preferred, item);
      return;
    }
    empty.hidden = !!first || !term;
    preview.hidden = !first;
    if (first) select(first, item);
    else {
      entry?.classList.remove('picked');
      entry?.setAttribute('aria-pressed', 'false');
      entry = undefined;
      preview.replaceChildren();
      delete preview.dataset.project;
    }
  }
  function work(item: Step) {
    if (!state.closed) actions.work(picked, item);
  }
  form.querySelector('.project-index')!.addEventListener('focusin', () => {
    if (mode()) showList();
  });
  list.addEventListener('focusin', (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>('.work-entry');
    if (button && button !== entry) select(button);
  });
  list.onclick = (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>('.work-entry');
    if (!button) return;
    if (button !== entry) select(button);
    if (e.detail === 0 || !preview.offsetWidth) toTasks(true);
    else toList();
  };
  preview.onclick = (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.dataset.step !== undefined) {
      const s = picked.steps[Number(button.dataset.step)];
      if (s !== selected) selectTask(s);
      toTasks();
    } else if (button.matches('.back-index')) toList();
    else if (button.matches('.branch-parent')) {
      const parent = tree.parent(picked)!;
      projectPage(app, actions, parent, undefined, exit, { detail: true, child: picked, detailTop: 0, listTop: 0 });
    } else if (button.dataset.child !== undefined) openChild(tree.children(picked)[Number(button.dataset.child)]);
    else if (button.matches('.new-branch')) create(picked);
    else if (button.matches('.route-goal')) {
      const back = restore();
      actions.settings(picked, back);
      returnOnCancel(back);
    } else if (button.matches('.plan-work')) actions.schedule(picked, restore());
    else if (button.matches('.add-task')) edit();
    else if (button.matches('.edit-route')) edit(selected);
    else if (button.matches('.go-work')) work(selected);
    else if (button.matches('.decide-project')) app.jump(picked.id);
    else if (button.matches('.task-rank')) {
      prioritize(state, selected, selected.rank === undefined ? 'add' : 'drop');
      app.refresh();
      const top = preview.scrollTop;
      redraw();
      preview.scrollTop = top;
      preview.querySelector<HTMLButtonElement>('.task-rank')?.focus({ preventScroll: true });
    }
  };
  search.oninput = () => search.value.trim() ? filter() : filter(picked, selected);
  if (complete) complete.ontoggle = () => {
    if (form.isConnected && (preview.hidden || (!complete.open && finished(picked)))) filter();
  };
  form.onkeydown = (e) => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    const typing = target === search;
    const letter = !typing && !state.noKeys ? e.key.toLowerCase() : '';
    const inDetail = preview.contains(target);
    const up = e.key === 'ArrowUp' || letter === 'k';
    const down = e.key === 'ArrowDown' || letter === 'j';
    if (typing && e.key === 'Escape') {
      e.preventDefault();
      if (search.value) {
        search.value = '';
        filter(picked, selected);
      }
      toList();
    } else if (letter === '/') {
      e.preventDefault();
      toList(true);
    } else if (letter === 'n' && !state.closed) {
      e.preventDefault();
      if (!e.repeat && (!e.shiftKey || (entry && !finished(picked)))) create(e.shiftKey ? picked : undefined);
    } else if (!entry) {
      if (typing && (e.key === 'Enter' || up || down)) e.preventDefault();
    } else if (e.key === 'Enter' && e.shiftKey && !typing && !state.closed && preview.offsetWidth) {
      e.preventDefault();
      if (e.repeat) return;
      if (selected.done) notify('Choose Reopen task to undo completion.');
      else work(selected);
    } else if (e.key === 'Enter' && (typing || target.matches('.work-entry, .task-choice, #projectHeading'))) {
      e.preventDefault();
      if (!e.repeat) toTasks(!inDetail);
    } else if (up || down || (!typing && (e.key === 'Home' || e.key === 'End'))) {
      e.preventDefault();
      const first = e.key === 'Home', last = e.key === 'End';
      const delta = down ? 1 : -1;
      if (inDetail) {
        const steps = picked.steps;
        const at = steps.indexOf(selected);
        if (e.shiftKey && !state.closed && (up || down)) {
          if (reorderTask(picked, selected, at + delta)) {
            app.refresh();
            redraw();
          }
        } else selectTask(steps[first ? 0 : last ? steps.length - 1 : (at + delta + steps.length) % steps.length]);
        toTasks();
      } else {
        const visible = buttons.filter((b) => b.getClientRects().length);
        const at = typing ? (down ? -1 : 0) : visible.indexOf(entry);
        visible[first ? 0 : last ? visible.length - 1 : (at + delta + visible.length) % visible.length]?.focus();
      }
    } else if (typing || e.shiftKey) return;
    else if (letter === 'm') {
      e.preventDefault();
      if (!e.repeat) {
        if (mode() || inDetail) closePanel();
        else toTasks(true);
      }
    } else if (e.key === 'ArrowRight' || letter === 'l') {
      e.preventDefault();
      toTasks(!inDetail);
    } else if (e.key === 'ArrowLeft' || letter === 'h') {
      e.preventDefault();
      toList();
    } else if (!state.closed && (letter === 'a' || letter === 'r')) {
      e.preventDefault();
      if (e.repeat) return;
      if (letter === 'r' && !preview.offsetWidth) toTasks(true);
      else edit(letter === 'r' ? selected : undefined);
    }
  };
  filter(cursor?.search || cursor?.empty ? undefined : picked, focus);
  if (cursor?.expanded) expand(cursor.expanded);
  if (cursor?.detail ?? !!initial) toTasks(!focus);
  else toList();
  if (cursor) {
    list.scrollTop = cursor.listTop;
    preview.scrollTop = cursor.detailTop;
    if (cursor.child) {
      preview.querySelector<HTMLDetailsElement>('.child-projects')!.open = true;
      const i = tree.children(picked).indexOf(cursor.child);
      const child = preview.querySelector<HTMLButtonElement>(`[data-child="${i}"]`)!;
      child.focus({ preventScroll: true });
      child.scrollIntoView({ block: 'nearest' });
    } else if (cursor.search) {
      search.focus({ preventScroll: true });
      search.setSelectionRange(...cursor.search);
    } else if (cursor.control) form.querySelector<HTMLElement>(cursor.control)?.focus({ preventScroll: true });
  }
}
