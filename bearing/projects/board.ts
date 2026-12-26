import type { Controller } from '../controller.ts';
import { bindMoves, columns, titles } from './board-controls.ts';
import { byId, escape, filterBox, notify, position, returnOnCancel, sheet } from '../desk/paper.ts';
import { compareSuggestions, dayScore, prioritize, reviewCue, type Target } from '../planning/priorities.ts';
import { deferred, moveTask, reopen, type TaskStatus } from './steps.ts';
import { switchTo } from '../desk/switchboard.ts';
import { taskDocument, type TaskDocument } from './task-document.ts';
import { taskEditor } from './tasks.ts';
import { projectTree } from './tree.ts';
import type { Project, Step } from '../desk/workspace.ts';

type Task = TaskDocument['projects'][number]['tasks'][number];
const markers = { open: '[ ]', held: '[-]', done: '[x]' };

function download(doc: TaskDocument) {
  const file = new Blob([JSON.stringify(doc, null, 2) + '\n'], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `bearing-tasks-${doc.day}.json`;
  link.click();
  // Let the browser start consuming the blob before releasing it.
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export function taskBoard(app: Controller, reopenDay: () => void, changed: (completed: boolean) => void) {
  const { state } = app;
  const place = position('board');
  let query = place.query ?? '';
  let lane: Task['status'] = place.lane ?? 'open';
  let last: { step: Step; status: TaskStatus; paused: boolean; undo: () => boolean } | undefined;
  const edit = taskEditor(app, (_, saved) => {
    last = undefined;
    show(saved);
  });

  function change(target: Target, status: TaskStatus) {
    const running = !!state.log.running;
    const result = moveTask(state, target, status, app.now());
    if (!result) return;
    last = { step: target.step, status, paused: running && !state.log.running, undo: result.undo };
    changed(status === 'done');
    show(target.step, true);
  }

  function undo() {
    if (!last) return;
    const { step, undo } = last;
    last = undefined;
    if (!undo()) {
      show();
      notify('That task changed. Check its current status.');
      return;
    }
    changed(false);
    show(step, true);
    notify('Move undone.');
  }

  function openEditor(p: Project, task?: Step) {
    const fromToolbar = document.activeElement?.matches('.board-add');
    edit(p, task);
    returnOnCancel(() => {
      const add = show(task, true);
      if (fromToolbar) add?.focus();
    });
  }

  function show(focus?: Step, preserveFilter = false) {
    const doc = taskDocument(state);
    const tree = projectTree(state.projects);
    const wrapped = state.closed;
    const score = dayScore(state);
    const locked = wrapped || score.won;
    const active = tree.byId.get(doc.activeProjectId)!;
    let destination: Project;
    const live = active.steps[active.current];
    const targets = new Map<string, Target>();
    const groups: Record<Task['status'], Task[]> = { open: [], held: [], done: [] };
    for (const project of doc.projects) {
      const owner = tree.byId.get(project.id)!;
      for (const step of owner.steps) targets.set(step.id, { project: owner, step });
      for (const task of project.tasks) {
        groups[task.status].push(task);
        if (task.id === focus?.id) lane = task.status;
      }
    }
    if (!wrapped && !focus && place.id) {
      focus = targets.get(place.id)?.step;
      if (focus) lane = focus.done ? 'done' : focus.waiting ? 'held' : 'open';
    }
    if (!place.lane && !groups[lane].length) lane = columns.find((key) => groups[key].length)!;
    const priority = (task: Task) =>
      task.id === live.id ? -Infinity : (task.mainRank ?? Number.MAX_SAFE_INTEGER);
    const suggest = (a: Task, b: Task) =>
      compareSuggestions(targets.get(a.id)!.step, targets.get(b.id)!.step, state.day);
    groups.open.sort((a, b) => priority(a) - priority(b) || suggest(a, b));
    groups.held.sort(suggest);
    groups.done.sort((a, b) => b.completedOn!.localeCompare(a.completedOn!));
    const searchable = new Map<string, string>();
    const form = sheet(
      'Task board',
      (choose) => {
        function ticket(task: Task) {
          const target = targets.get(task.id)!;
          const { project, step: item } = target;
          const path = tree.title(project);
          const current = !wrapped && item === live && !item.done;
          const main = task.mainRank !== undefined;
          const done = task.status === 'done';
          const held = task.status === 'held';
          const cue = reviewCue(item, state.day);
          const first = task.firstStep?.status === 'active' ? task.firstStep.action : '';
          const sub = held ? task.waitingFor : done ? task.completedOn : first ? `First: ${first}` : '';
          const ref = task.source?.externalId || task.source?.name;
          searchable.set(task.id, [path, task.label, task.action, held ? '' : sub, ref, task.source?.name].join(' ').toLowerCase());
          function work() {
            if (done) reopen(project, item);
            switchTo(app, target);
          }
          function rank() {
            last = undefined;
            prioritize(state, item, main ? 'drop' : 'add');
            app.refresh();
            show(item);
            notify(main ? 'Removed from Main. Task kept.' : 'Added to today’s Main.');
          }
          const workLabel = done
            ? 'Reopen & switch'
            : held
              ? 'Resume'
              : current
                ? 'Back to work'
                : 'Work on this';
          const stop = project !== active ? '<span class="stop-switch">End round · </span>' : '';
          return `<article class="ticket${current ? ' here' : ''}" data-task="${escape(task.id)}">
            <div class="ticket-meta">
              <div class="ticket-path">${current && !held ? '<b>Now</b> ' : ''}${escape(path)}${ref ? ` · ${escape(ref)}` : ''}</div>
              ${wrapped ? '' : `<button type="button" class="ticket-move" aria-expanded="false" aria-label="Change status: ${escape(task.action)} · ${escape(path)}" title="Drag or choose a status"${state.noKeys ? '' : ' aria-keyshortcuts="M"'}><i aria-hidden="true">::</i>Status</button>`}
            </div>
            ${wrapped ? `<strong class="ticket-title">${escape(task.action)}</strong>` : choose(`<span>${escape(task.action)}</span><i aria-hidden="true">[/]</i>`, () => openEditor(project, item), 'waypoint' + (item === focus ? ' picked' : ''), `Edit ${task.action} · ${path}`)}
            ${held && !wrapped ? `<button type="button" class="ticket-reason" title="Edit hold reason">${escape(task.waitingFor === deferred ? '+ Add reason' : task.waitingFor)}</button>` : sub ? `<div class="ticket-note">${escape(sub)}</div>` : ''}
            ${cue ? `<div class="ticket-note"><b>${cue}</b></div>` : ''}
            <footer>${wrapped ? '' : choose(stop + workLabel, work, 'ticket-go')}
            ${locked || done ? (main ? '<b>Main</b>' : '') : choose(main ? '− Main' : '+ Main', rank, 'ticket-rank' + (main ? ' ranked' : ''), `${main ? 'Remove from' : 'Add to'} Main: ${task.action}`)}</footer>
          </article>`;
        }
        const progress = score.main ? `<b class="board-progress">Main ${score.done}/${score.main}</b>` : '';
        const ending = score.won && !wrapped ? '<button type="button" data-do="large" class="soft">Ending <kbd>D</kbd></button>' : '';
        return `<div class="board-rail"><div class="board-tools">${filterBox('boardSearch', 'Find a task or project', query)}
          ${progress}${ending}
          ${
            wrapped
              ? choose(
                  'Reopen day',
                  () => {
                    reopenDay();
                    show();
                  },
                  'soft board-reopen',
                )
              : choose(
                  '<span>+ Task →</span><span class="board-destination"><bdi></bdi></span><kbd>A</kbd>',
                  () => openEditor(destination),
                  'soft board-add',
                )
          }
          <details class="board-export"><summary>Export</summary>
            <div>Unarchived projects and tasks, including context, holds and source IDs. No drafts, private reminders, links, inbox or reflections.
            ${choose('Download JSON', () => download(taskDocument(state)), 'primary')}
            <a href="tasks.schema.json" download>Schema v1</a></div></details>
          </div>
          ${last ? `<div class="board-change"><span role="status"><b>${titles[last.status]}${last.paused ? ' · Focus paused' : ''}</b> · ${escape(last.step.action)}</span>${choose('Undo', undo, 'undo-move', 'Undo status change')}</div>` : ''}
          </div>
          <div class="board-switch" role="group" aria-label="Show tasks">${columns
            .map((key) =>
              choose(`${titles[key]} <b></b>`, () => {
                place.lane = lane = key;
                select(lane);
                remember(firstTicket());
                byId('dock').scrollTop = 0;
              }),
            )
            .join('')}</div>
          <div class="key-guide board-help">${wrapped ? '<span>Day complete. Reopen to edit or switch work.</span>' : `<span>Drag or choose Status</span><span>${state.noKeys ? '↑↓' : 'J/K'} browse</span><span class="single-key">M status</span><span>Enter edit</span><span>Shift+Enter work</span>`}</div>
          <div class="board-lanes">${columns
            .map(
              (
                key,
              ) => `<section data-lane="${key}" class="${key === lane ? 'shown' : ''}" aria-label="${titles[key]}">
            <h3><span aria-hidden="true">${markers[key]}</span> ${titles[key]} <b></b></h3>
            ${groups[key].map(ticket).join('')}<p class="board-empty"></p>
          </section>`,
            )
            .join('')}</div>`;
      },
      undefined,
      'board',
    );
    const search = byId<HTMLInputElement>('boardSearch');
    const filterButtons = form.querySelectorAll<HTMLButtonElement>('.board-switch button');
    const lanes = form.querySelectorAll<HTMLElement>('[data-lane]');
    const tickets = form.querySelectorAll<HTMLElement>('.ticket');
    const add = form.querySelector<HTMLButtonElement>('.board-add');
    filterButtons.forEach((button, i) => button.dataset.drop = columns[i]);
    const tools = form.querySelector<HTMLElement>('.board-rail')!;
    const size = new ResizeObserver(() => {
      if (!form.isConnected) return size.disconnect();
      form.style.setProperty('--tools-height', `${tools.offsetHeight}px`);
    });
    size.observe(tools);
    function select(key: Task['status']) {
      columns.forEach((k, i) => {
        filterButtons[i].setAttribute('aria-pressed', String(k === key));
        lanes[i].classList.toggle('shown', k === key);
      });
    }
    function firstTicket() {
      const container = filterButtons[0].offsetWidth ? form.querySelector('.shown')! : form;
      return container.querySelector<HTMLElement>('.ticket:not([hidden])');
    }
    // Commands and the toolbar operate on the same card even after taking focus.
    let selected = form.querySelector<HTMLButtonElement>('.ticket .waypoint.picked');
    function remember(card: HTMLElement | null) {
      if (!add) return;
      const next = card?.querySelector<HTMLButtonElement>('.waypoint') ?? null;
      if (next !== selected) {
        selected?.classList.remove('picked');
        selected = next;
        selected?.classList.add('picked');
      }
      // A wide board can pick a card outside the lane shown when it narrows.
      if (card) {
        const status = card.parentElement!.dataset.lane as Task['status'];
        if (lane !== status) select(lane = status);
      }
      place.id = card?.dataset.task;
      const project = place.id ? targets.get(place.id)!.project : active;
      if (project === destination) return;
      destination = project;
      const path = tree.title(project);
      add.querySelector('bdi')!.textContent = path;
      add.title = `Add task to ${path}`;
      add.setAttribute('aria-label', add.title);
    }
    function filter() {
      query = search.value;
      const term = query.trim().toLowerCase();
      for (const card of tickets) {
        const id = card.dataset.task!;
        const target = targets.get(id)!;
        card.hidden = !!term && !searchable.get(id)!.includes(term) && !target.step.waiting?.toLowerCase().includes(term);
      }
      let first: Task['status'] | undefined;
      columns.forEach((key, i) => {
        const count = lanes[i].querySelectorAll('.ticket:not([hidden])').length;
        if (count) first ??= key;
        lanes[i].querySelector('h3 b')!.textContent = filterButtons[i].querySelector('b')!.textContent =
          String(count);
        lanes[i].querySelector<HTMLElement>('.board-empty')!.textContent = query
          ? 'No matches.'
          : key === 'held'
            ? 'Nothing on hold.'
            : key === 'done'
              ? 'Nothing finished yet.'
              : 'No open tasks.';
      });
      // A match in another lane can reveal it, but never changes the user's
      // preferred lane. Clearing the filter brings that choice back.
      select(
        term && first && !form.querySelector(`[data-lane="${lane}"] .ticket:not([hidden])`) ? first : lane,
      );
    }
    search.oninput = () => {
      // Keep the pre-search tab through temporary matches and editor round trips.
      if (!query.trim()) place.lane = lane;
      else lane = place.lane ?? lane;
      place.query = search.value;
      filter();
      remember(firstTicket());
      byId('dock').scrollTop = 0;
    };
    filter();
    if (focus && !wrapped) {
      const picked = form.querySelector<HTMLElement>('.waypoint.picked')!;
      const hidden = picked.closest<HTMLElement>('.ticket')!.hidden;
      if (hidden && preserveFilter) {
        (form.querySelector<HTMLElement>('.undo-move') ?? search).focus();
        notify('Task outside this filter.');
      } else {
        if (hidden) {
          place.query = search.value = '';
          filter();
        }
        picked.focus({ preventScroll: true });
        picked.scrollIntoView({ block: 'nearest' });
      }
    } else if (!wrapped && (query || !form.querySelector('.ticket:focus-within:not([hidden])'))) {
      const first = firstTicket()?.querySelector<HTMLButtonElement>('.waypoint');
      (first ?? search).focus({ preventScroll: true });
    }
    if (wrapped) return;
    // sheet() can focus the first card before our listeners exist.
    remember(form.querySelector('.ticket:focus-within') ?? firstTicket());
    form.addEventListener('focusin', (e) => {
      const card = (e.target as Element).closest<HTMLElement>('.ticket');
      if (card) remember(card);
    });
    bindMoves(form, targets, (id, to) => change(targets.get(id)!, to), (id, reason) => {
      const item = targets.get(id)!.step;
      const trimmed = reason.trim();
      item.waiting = trimmed || deferred;
      form.querySelector<HTMLElement>(`[data-task="${CSS.escape(id)}"] .ticket-reason`)!.textContent =
        trimmed || '+ Add reason';
      app.refresh();
    }, (card, restoreFocus) => {
      // A reason can be the only match. Don't remove its editor while typing.
      if (!query.trim()) return;
      filter();
      if (!card.hidden) return;
      if (card.contains(selected)) remember(firstTicket());
      if (restoreFocus) search.focus();
      notify('Task outside this filter.');
    }, last ? undo : undefined, !state.noKeys);
    form.onkeydown = (e) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || e.metaKey || e.ctrlKey) return;
      const target = e.target as HTMLElement;
      if (target instanceof HTMLInputElement && target !== search) return;
      if (target === search && e.key === 'Escape' && !search.value) {
        e.preventDefault();
        (selected ?? form.querySelector<HTMLElement>('.board-switch [aria-pressed=true]'))?.focus();
      } else if (target === search && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        selected?.click();
      } else if (e.key === 'Enter' && e.shiftKey && (target === search || target.closest('.ticket, .board-switch'))) {
        e.preventDefault();
        // Opening completed work changes progress. Require the explicit button.
        const card = selected?.closest('.ticket');
        if (card?.closest('[data-lane=done]')) notify('Use Reopen & switch to undo completion.');
        else card?.querySelector<HTMLButtonElement>('.ticket-go')!.click();
      } else if (!state.noKeys && target !== search && (e.key === 'a' || e.key === 'r')) {
        e.preventDefault();
        if (e.key === 'a') add!.click();
        else selected?.click();
      }
    };
    return add;
  }
  show();
}
