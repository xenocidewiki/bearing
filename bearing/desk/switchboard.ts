import type { Controller } from '../controller.ts';
import { matchesSource } from '../inbox/inbox.ts';
import { dismissPanel, escape, guardReflow, returnOnCancel, sheet } from './paper.ts';
import { dayScore, openTargets, prioritize, reviewCue, type Target } from '../planning/priorities.ts';
import { move } from '../projects/steps.ts';
import { projectTree } from '../projects/tree.ts';
import { newProject, type Step } from './workspace.ts';

// The same action is reachable from the atlas, the normal day and recovery.
// Moving through the list never moves the live cursor or a calendar block.
export function switchTo(app: Controller, { project, step }: Target) {
  if (step.done) return;
  project.current = project.steps.indexOf(step);
  delete app.state.regroup;
  app.jump(project.id);
}

export function taskList(app: Controller, mode: 'plan' | 'pick') {
  const planning = mode === 'plan';
  const title = planning ? 'Main work' : 'Choose a task';
  const active = app.state.projects.find(p => p.id === app.state.active)!;
  const task = active.steps[active.current];
  const origin = !planning && !task.done && !task.waiting
    ? `<p class="pick-origin"><small>On Desk · ${escape(active.title)}</small>${escape(move(task))}</p>` : '';
  const root = document.createElement('div');
  root.className = planning ? 'priorities planning' : 'priorities picking';
  const board = switchboard(root, app, false, undefined, mount);
  // Restore the sheet's normal Close action after the inline editor's Back.
  // Keep the actual board, including its search and goal state.
  function mount() {
    const form = sheet(title, () => origin, undefined, planning ? 'priorities' : 'pick', planning ? 'page' : 'drawer');
    form.insertBefore(root, form.querySelector('#error'));
    form.onkeydown = board.press;
  }
  mount();
  board.focus();
}

export function switchboard(
  root: HTMLElement,
  app: Controller,
  protectedEdit: boolean,
  tree = projectTree(app.state.projects),
  mount?: () => void,
  restoreParked?: () => void,
) {
  const { state } = app;
  const planning = root.classList.contains('planning');
  const picking = root.classList.contains('picking');
  const returning = !!state.regroup;
  const browse = document.createElement('div');
  if (!picking) guardReflow(browse, '[data-op="add"], [data-op="drop"], button[data-position]');
  root.replaceChildren(browse);
  browse.innerHTML = `
    <div class="rank-heading">${returning ? '<h2>Work order</h2>' : ''}<strong role="status" class="rank-total"></strong><button type="button" class="find-held" hidden></button><button type="button" class="revise-goal" hidden></button></div>
    <p class="rank-hint"></p>
    <small class="switch-warning">Switching projects ends the current round.</small>
    <div class="rank-search">
      <div class="filter-line"><kbd>/</kbd><input class="find-step" type="search" placeholder="Find work" aria-label="Find a task or project" maxlength="160"></div>
      <button type="button" class="soft rank-add">New project${planning && !state.noKeys ? ' <kbd>N</kbd>' : ''}</button>
    </div>
    <div class="rank-list${planning ? ' rank-columns' : ''}"></div>
    <div class="key-guide"><span>↑↓ Browse</span>${protectedEdit ? '' : '<span>Enter open</span>'}${returning && !state.noKeys ? '<span>Space return</span>' : ''}${planning && !state.noKeys ? '<span>+ / − Main</span>' : ''}<span class="move-keys">Shift ↑↓ reorder</span></div>`;
  const list = root.querySelector<HTMLElement>('.rank-list')!;
  const search = root.querySelector<HTMLInputElement>('.find-step')!;
  const add = root.querySelector<HTMLButtonElement>('.rank-search .rank-add')!;
  const guide = root.querySelector<HTMLElement>('.key-guide')!;
  add.hidden = protectedEdit;
  let showOther = !returning;
  let creating: { title: HTMLInputElement; submit: HTMLButtonElement; cancel: () => void; keepEdit: () => boolean } | undefined;
  const revise = root.querySelector<HTMLButtonElement>('.revise-goal')!;
  const findHeld = root.querySelector<HTMLButtonElement>('.find-held')!;
  findHeld.onclick = () => {
    search.value = '';
    draw();
    focus(targets.findIndex((t) => !!t.step.waiting));
  };
  let revising = false;
  revise.onclick = () => {
    revising = !revising;
    draw();
  };
  let targets: Target[] = [];
  let rows: HTMLButtonElement[] = [];

  function focus(index = targets.findIndex((t) => !t.step.waiting)) {
    if (creating) return creating.title.focus();
    const button = rows[index] ?? (picking ? rows[0] : undefined);
    // Do not put the initial cursor in a text box: the panel toggle must still close it.
    (button ?? (protectedEdit ? search : add)).focus({ preventScroll: true });
    if (button) button.scrollIntoView({ block: 'nearest' });
  }

  let positions = 0;
  function draw(anchor?: Step) {
    if (tree.ordered.length !== state.projects.length) tree = projectTree(state.projects);
    const score = dayScore(state);
    if (!score.won) revising = false;
    revise.hidden = picking || !score.won;
    revise.textContent = revising ? 'Cancel' : 'Change goal';
    const { main, other, held } = openTargets(state);
    positions = main.length;
    findHeld.textContent = `${held.length} on hold ↓`;
    let readyCount = 0;
    const term = search.value.trim().toLowerCase();
    const parts: string[] = [];
    targets = [];
    const choose = (target: Target, number: number) => {
      const { project, step } = target;
      const here = project.id === state.active && project.steps[project.current] === step;
      if (picking && here && !step.waiting) return;
      const path = tree.title(project);
      if (
        term &&
        !`${path} ${step.label} ${step.action} ${step.hint} ${step.waiting ?? ''}`
          .toLowerCase()
          .includes(term) &&
        !matchesSource(step.trace, term) &&
        !matchesSource(project.trace, term)
      )
        return;
      const i = targets.push(target) - 1;
      if (!step.waiting) readyCount++;
      const status = step.waiting ? (step.rank !== undefined ? 'Main · On hold' : 'On hold')
        : here ? (returning ? 'Parked' : 'On Desk') : '';
      const name = escape(path);
      const control = (op: string, label: string, title: string) =>
        `<button type="button" class="rank-${op}" data-op="${op}" ${op === 'move' ? 'aria-expanded="false"' : ''} aria-label="${title}: ${escape(step.action)} · ${name}" title="${title}">${label}</button>`;
      const detail = move(step);
      const controls = picking || (score.won && !revising)
        ? ''
        : step.rank === undefined
          ? control('add', '+ Main', 'Add to main work')
          : (number && main.length > 1 ? control('move', 'Move', 'Choose position') : '') +
            control('drop', planning ? 'Remove' : '−', 'Remove from today’s main work');
      const verb = step.waiting ? 'Resume' : here ? 'Return' : 'Open';
      const pathLabel = `${name}${term && step.label.toLowerCase().includes(term) ? ` · ${escape(step.label)}` : ''}`;
      const cue = reviewCue(step, state.day);
      const reason = step.waiting || cue
        ? `<small>${cue ? `<b>${cue}</b>` : ''}${cue && step.waiting ? ' · ' : ''}${escape(step.waiting ?? '')}</small>`
        : '';
      const row = `<div class="rank-row${number ? ' ranked' : ''}" data-slot="${i}" data-position="${number - 1}">
        <button type="button" class="rank-target" ${protectedEdit ? 'aria-disabled="true"' : ''} title="${protectedEdit ? 'Return to your edit before switching' : `${verb} this task`}">
          ${picking ? `<span><strong>${escape(detail)}</strong><small>${pathLabel}</small>${reason}</span>`
            : `<i aria-hidden="true">${number ? String(number).padStart(2, '0') : '·'}</i>
          <span><small>${pathLabel}${status ? ` <b>${status}</b>` : ''}</small>${escape(detail)}${reason}</span>`}
          ${protectedEdit ? '' : `<span class="rank-verb">${verb}</span>`}
        </button>
        ${controls}
      </div>`;
      parts.push(row);
    };
    const total = root.querySelector<HTMLElement>('.rank-total')!;
    const hint = root.querySelector<HTMLElement>('.rank-hint')!;
    hint.textContent = picking
      ? held.length ? 'Resume clears the hold and returns to the task.' : ''
      : revising
        ? 'Add a task to Main to reopen today’s goal.'
      : score.won
        ? 'The rest is extra. Each task adds to your world.'
        : protectedEdit
          ? 'Reorder only. Finish editing before switching.'
          : !main.length && !other.length
            ? 'Nothing ready. Add work or come back later.'
            : returning
              ? 'Reordering won’t change your calendar.'
              : 'Open a task to work on it. + Main adds it to today’s order without switching.';
    root.querySelector<HTMLElement>('.move-keys')!.hidden = picking || main.length < 2;
    // Number the complete ready order before filtering. Move and Shift+arrows
    // always refer to these positions, not to a row's index in the results.
    if (planning) parts.push('<section class="rank-main"><h3>Today’s order</h3>');
    main.forEach((item, index) => choose(item, index + 1));
    if (picking && parts.length) parts.unshift('<h3>Today’s Main tasks</h3>');
    if (planning) {
      if (!targets.length) {
        const empty = main.length ? 'No matching Main tasks.'
          : score.won ? 'Main complete.'
          : score.main ? 'Remaining Main tasks are on hold.'
          : 'Choose + Main to start.';
        parts.push(`<p class="empty-readout">${empty}</p>`);
      }
      parts.push('</section><section class="rank-candidates">');
    }
    const showHeld = () => {
      const before = parts.length;
      for (const item of held) choose(item, 0);
      if (parts.length > before)
        parts.splice(before, 0, '<h3>On hold</h3>');
    };
    // A project search should find the parked draft before its later steps.
    if (term) showHeld();
    const split = parts.length;
    const folded = !showOther && !term && main.length && other.length;
    if (folded)
      parts.push(`<button class="show-other" type="button">Show ${other.length} other ${other.length === 1 ? 'task' : 'tasks'} ↓</button>`);
    else for (const item of other) choose(item, 0);
    if (!folded && (planning || parts.length > split)) {
      if (parts.length === split)
        parts.push(`<p class="empty-readout" role="status">${term ? 'No available matches.' : 'No other tasks ready.'}</p>`);
      parts.splice(
        split,
        0,
        `<h3>${score.won ? 'Extras' : planning ? 'Available' : score.main ? 'Other tasks' : 'Ready tasks'}</h3>`,
      );
    }
    if (!term) showHeld();
    if (planning) parts.push('</section>');
    findHeld.hidden = !held.length || (picking ? !readyCount : !main.length && !other.length);
    if (picking) {
      total.textContent = term ? `${targets.length} matching` : `${readyCount} ready`;
      hint.hidden = !held.length;
    } else {
      total.textContent = score.won ? `Main done · ${score.done}/${score.main}`
        : score.main ? `Main · ${score.done}/${score.main} done` : 'No Main tasks yet';
    }
    guide.hidden = !targets.length;
    list.innerHTML = parts.length || targets.length ? parts.join('') :
      `<p class="empty-readout" role="status">${term ? 'No matching tasks. Try fewer words.' : picking ? 'No other project tasks. Add a project or return to the Desk.' : 'No unfinished tasks.'}</p>`;
    rows = Array.from(browse.querySelectorAll<HTMLButtonElement>('.rank-target'));
    if (picking && term && rows.length === 1) rows[0].classList.add('only-match');
    if (anchor)
      focus(
        Math.max(
          0,
          targets.findIndex((t) => t.step === anchor),
        ),
      );
  }
  function change(at: number, op: 'up' | 'down' | 'add' | 'drop' | number) {
    const step = targets[at].step;
    prioritize(state, step, revising && op === 'add' ? 'extend' : op);
    if (!planning) search.value = '';
    app.refresh();
    draw(step);
  }
  add.onclick = () => {
    if (creating) return creating.title.focus();
    closePositions();
    // Only mount named fields while editing: a disruption parks the draft,
    // but a search alone must never prevent switching on return.
    const create = document.createElement('div');
    create.className = 'rank-create';
    const extra = dayScore(state).won && !revising;
    create.innerHTML = `
      <label>New project name<input type="text" name="title" maxlength="160" required autocomplete="off"></label>
      <small>The first task uses this name. ${picking ? 'Open it on the Desk without starting the timer.' : 'Your current task stays open.'}</small>
      ${extra ? '<small>Main is done. This will be extra work.</small>' : state.closed || picking ? '' : `<label class="tick"><input type="checkbox" name="main">${revising ? 'Reopen Main with this task' : 'Put this task first in Main'}</label>`}
      <div class="form-actions">
        <button type="button" class="primary rank-submit">${picking ? 'Create and open' : 'Create project'}</button>
        <button type="button" class="rank-cancel">Cancel</button>
      </div>`;
    const title = create.querySelector<HTMLInputElement>('[name=title]')!;
    const main = create.querySelector<HTMLInputElement>('[name=main]');
    const submit = create.querySelector<HTMLButtonElement>('.rank-submit')!;
    function close() {
      creating = undefined;
      create.remove();
      browse.hidden = false;
      mount?.();
    }
    function cancel() {
      close();
      search.focus();
      search.select();
    }
    // Regroup lives above a parked sheet. Its exits must protect this name
    // without asking the underlying sheet to discard its own draft.
    function keepEdit() {
      if (title.value === title.defaultValue && !main?.checked) return false;
      const previous = create.querySelector<HTMLButtonElement>('.rank-discard button');
      if (previous) previous.focus();
      else {
        const decision = document.createElement('div');
        decision.className = 'rank-discard';
        decision.innerHTML = `<p role="status">New project not saved.</p><div class="form-actions">
          <button type="button" class="soft">Keep editing</button>
          <button type="button" class="danger">Discard changes</button></div>`;
        const [stay, discard] = decision.querySelectorAll('button');
        stay.onclick = () => {
          decision.remove();
          title.focus();
        };
        discard.onclick = cancel;
        create.append(decision);
        stay.focus();
      }
      return true;
    }
    function requestCancel() {
      if (mount) dismissPanel();
      else if (!keepEdit()) cancel();
    }
    if (mount) returnOnCancel(cancel);
    create.querySelector<HTMLButtonElement>('.rank-cancel')!.onclick = requestCancel;
    submit.onclick = () => {
      const name = title.value.trim();
      if (!name) return;
      const project = newProject(name);
      state.projects.push(project);
      if (picking) return app.jump(project.id);
      if (main?.checked) prioritize(state, project.steps[0], revising ? 'extend' : 'first');
      else showOther = true;
      close();
      search.value = '';
      app.refresh();
      draw(project.steps[0]);
    };
    title.defaultValue = search.value.trim();
    const validate = () => {
      submit.disabled = !title.value.trim();
    };
    create.oninput = () => {
      create.querySelector('.rank-discard')?.remove();
      validate();
    };
    validate();
    creating = { title, submit, cancel: requestCancel, keepEdit };
    browse.hidden = true;
    root.append(create);
    title.focus();
    title.select();
  };
  // Pick a destination once. Repeated taps on row arrows would move the
  // neighboring task back under the user's thumb after the first tap.
  function closePositions() {
    const open = browse.querySelector<HTMLButtonElement>('.rank-move[aria-expanded=true]');
    if (open) {
      open.setAttribute('aria-expanded', 'false');
      browse.querySelector('.rank-places')!.remove();
    }
    return open;
  }
  browse.onclick = (e) => {
    const button = (e.target as Element).closest('button');
    if (!button) return;
    if (button.classList.contains('show-other')) {
      showOther = true;
      draw();
      focus(positions);
      return;
    }
    const row = button.closest<HTMLElement>('[data-slot]');
    if (!row) return;
    const index = Number(row.dataset.slot);
    const { op, position } = button.dataset;
    if (position !== undefined) change(index, Number(position));
    else if (op === 'move') {
      if (closePositions() === button) return;
      button.setAttribute('aria-expanded', 'true');
      const places = document.createElement('div');
      places.className = 'rank-places';
      places.setAttribute('role', 'group');
      const { project, step } = targets[index];
      places.setAttribute('aria-label', `Move ${step.action} in ${tree.title(project)} to position`);
      const from = Number(row.dataset.position);
      for (let i = 0; i < positions; i++) {
        const place = document.createElement('button');
        place.type = 'button';
        place.textContent = i === 0 ? 'First' : String(i + 1);
        place.dataset.position = String(i);
        place.disabled = i === from;
        places.append(place);
      }
      row.append(places);
      places.querySelector<HTMLButtonElement>('button:enabled')!.focus();
    } else if (op === 'add' || op === 'drop') change(index, op);
    else if (!protectedEdit) {
      const target = targets[index];
      const { project, step } = target;
      if (restoreParked && !step.waiting && project.id === state.active && project.steps[project.current] === step)
        restoreParked();
      else switchTo(app, target);
    }
  };
  search.oninput = () => draw();
  function press(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey)
      return;
    const key = e.key.toLowerCase();
    const target = e.target as HTMLElement;
    // Holding Enter through creation must not open the newly focused task.
    if (key === 'enter' && e.repeat) {
      e.preventDefault();
      return;
    }
    if (creating) {
      // The global sheet handler owns Escape (including its repeat guard).
      if (key === 'escape' && !mount) {
        e.preventDefault();
        creating.cancel();
      } else if (target === creating.title && key === 'enter') {
        e.preventDefault();
        creating.submit.click();
      } else if (target !== creating.title && root.contains(target) && key.length === 1 && key !== ' ') {
        // Keep letter shortcuts on buttons from abandoning the name mid-edit.
        e.preventDefault();
      }
      return;
    }
    if (target === search) {
      if (key === 'escape') {
        e.preventDefault();
        search.value = '';
        draw();
        focus();
      } else if (key === 'enter' || key === 'arrowdown' || key === 'arrowup') {
        e.preventDefault();
        if (e.repeat || !targets.length) return;
        // Only a single, visibly highlighted picker result is unambiguous.
        // Searching the planner never switches the task.
        if (key === 'enter' && rows[0].classList.contains('only-match')) rows[0].click();
        else focus(key === 'arrowup' ? rows.length - 1 : 0);
      }
      return;
    }
    if (key === 'escape') {
      const open = closePositions();
      if (open) {
        e.preventDefault();
        open.focus();
        return;
      }
    }
    const letters = !state.noKeys;
    if (key === '/' && letters) {
      e.preventDefault();
      search.focus();
      search.select();
      return;
    }
    const at = target.closest<HTMLElement>('[data-slot]');
    const pos = at ? Number(at.dataset.slot) : -1;
    const up = key === 'arrowup' || (letters && key === 'k'),
      down = key === 'arrowdown' || (letters && key === 'j');
    if (up || down) {
      e.preventDefault();
      if (!picking && e.shiftKey && pos >= 0) {
        if (!e.repeat && targets[pos].step.rank !== undefined) change(pos, up ? 'up' : 'down');
      } else if (rows.length)
        focus(pos < 0 ? (up ? rows.length - 1 : 0) : (pos + (up ? -1 : 1) + rows.length) % rows.length);
    } else if (!picking && letters && pos >= 0 && (key === '+' || key === '-' || key === '=')) {
      e.preventDefault();
      if (!e.repeat) change(pos, key === '-' ? 'drop' : 'add');
    }
  }
  draw();
  return { press, focus, keepEdit: () => creating?.keepEdit() ?? false };
}
