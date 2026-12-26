import type { Controller } from '../controller.ts';
import {
  closePanel,
  error,
  escape,
  field,
  invalid,
  notify,
  option,
  panel,
  projectPicker,
  sheet,
  submit,
  text,
} from '../desk/paper.ts';
import { appendMain, dayScore } from '../planning/priorities.ts';
import { addStep, fileTask, finished, reorderTask } from './steps.ts';
import { projectTree } from './tree.ts';
import { step, type Project, type Step } from '../desk/workspace.ts';

export const taskLimit = 240;

export function taskLines(raw: string) {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function taskEditor(app: Controller, route: (p: Project, focus?: Step) => void) {
  return function edit(initial: Project, item?: Step, afterCurrent = false) {
    const { state } = app;
    const tree = projectTree(state.projects);
    const browsing = ['work', 'atlas', 'board'].includes(panel.dataset.view ?? '');
    const line = (label: string, name: 'action' | 'finish' | 'hint') =>
      `<label>${label}<textarea rows="1" name="${name}" enterkeyhint="done" ${name === 'action' ? `required autofocus maxlength="${item ? taskLimit : 6600}"` : 'maxlength="280"'}>${escape(item?.[name] ?? '')}</textarea></label>`;
    // A run of “Add & keep typing” is one ordered insertion, not a stack.
    let batch: { project: Project; at: number } | undefined;
    const insertion = (p: Project) => batch?.project === p ? batch.at : p.current + 1;
    const canRank = !item && !state.closed && !dayScore(state).won;
    const movable = !!item && !item.done && initial.steps.length > 1;
    const onDesk = movable && initial.id === state.active && item === initial.steps[initial.current];
    const picker =
      !item || movable
        ? projectPicker(
            'Project or subproject',
            'project',
            tree.ordered
              .map((p) => option(p.id, tree.title(p) + (finished(p) ? ' · finished' : ''), initial.id))
              .join(''),
          )
        : '';
    const form = sheet(
      item ? 'Edit task' : afterCurrent ? 'Insert next task' : 'Add task',
      () => `
      ${picker || `<p class="task-destination">${escape(tree.title(initial))}</p>`}
      ${item && !item.done && !movable ? '<p class="subnote">Only task in this project. To move the project, change its parent in Project settings.</p>' : ''}
      ${movable ? '<p class="filing-effect" role="status" hidden></p>' : ''}
      ${onDesk && !item.waiting ? '<label class="tick" hidden><input type="checkbox" name="follow" disabled>Move and continue this task on Desk · ends the round</label>' : ''}
      ${line('Task', 'action')}
      ${item && initial.steps.length > 1 ? field(`Position in project · 1–${initial.steps.length}`, 'position', String(initial.steps.indexOf(item) + 1), `type="number" inputmode="numeric" required min="1" max="${initial.steps.length}"`) : ''}
      ${item ? '' : `<label class="tick" hidden><input name="split" type="checkbox"><span></span></label>`}
      <details class="task-detail" ${item ? 'open' : ''}><summary>More detail</summary>
        ${field('Short name on the path', 'label', item?.label ?? '', 'maxlength="26" placeholder="Use the action"')}
        ${line('Why, or where to stop', 'finish')}
        ${line('A smaller first action', 'hint')}
      </details>
      ${
        item
          ? ''
          : `<div class="filing-options">
        <label class="tick"><input name="after" type="checkbox" ${afterCurrent ? 'checked' : ''}><span></span></label>
        ${canRank ? '<label class="tick"><input name="main" type="checkbox"><span>Make it main work today</span></label>' : ''}
        <label class="tick"><input name="use" type="checkbox"><span>Switch now</span></label>
        <p role="status" class="filing-effect"></p>
      </div>`
      }
      <div class="form-actions">${submit(item ? 'Save task' : 'Add task')}${item ? '' : '<button type="submit" class="add-again" value="again">Add &amp; keep typing</button>'}</div>
      ${item ? '' : '<div class="key-guide"><span>Enter add</span><span>Ctrl+Enter add another</span><span>Shift+Enter new line</span></div>'}`,
      (data) => {
        const action = text(data, 'action');
        if (!action) return invalid(actionField, 'Name the task.');
        const lines = data.has('split') ? taskLines(action) : [action];
        if (lines.some((l) => l.length > taskLimit))
          return invalid(actionField, `Use up to ${taskLimit} characters per task. Split a list or put details below.`);
        const label = text(data, 'label'),
          finish = text(data, 'finish'),
          hint = text(data, 'hint');
        if (item) {
          if (item.hint !== hint) delete item.starter;
          Object.assign(item, { label, action, finish, hint });
          const target = movable ? tree.byId.get(text(data, 'project'))! : initial;
          if (target !== initial) {
            fileTask(state, initial, item, target, app.now());
            notify(`Moved to ${tree.title(target)}.`);
            if (data.has('follow')) {
              target.current = target.steps.indexOf(item);
              return app.jump(target.id);
            }
          } else if (data.has('position')) reorderTask(initial, item, Number(data.get('position')) - 1);
          app.refresh();
          if (browsing || target !== initial) route(target, item);
          else closePanel();
          return;
        }
        const p = tree.byId.get(text(data, 'project'))!;
        const use = data.has('use');
        const added = lines.map((l) => step(label, l, finish, hint));
        const insert = data.has('after');
        const at = insert ? insertion(p) : p.steps.length;
        addStep(p, added[0], use, at);
        if (added.length > 1) p.steps.splice(at + 1, 0, ...added.slice(1));
        if (data.has('main')) appendMain(state, added);
        const message = `${added.length === 1 ? 'Task' : `${added.length} tasks`} added to ${tree.title(p)}.`;
        if (use) app.jump(p.id);
        else {
          app.refresh();
          if (again) {
            form.reset();
            for (const opt of destination.options) {
              opt.defaultSelected = opt.value === p.id;
              if (opt.defaultSelected) opt.text = tree.title(p);
            }
            destination.value = p.id;
            form.querySelector<HTMLDetailsElement>('.task-detail')!.open = false;
            batch = insert ? { project: p, at: at + added.length } : undefined;
            check('after').checked = check('after').defaultChecked = insert;
            actionField.focus();
            actionField.dispatchEvent(new Event('input', { bubbles: true }));
          } else if (browsing || p !== initial) route(p, added[0]);
          else closePanel();
        }
        notify(message);
      },
    );
    let again = false;
    const actionField = form.querySelector<HTMLTextAreaElement>('[name=action]')!;
    const destination = form.querySelector<HTMLSelectElement>('[name=project]')!;
    const check = (name: string) => form.querySelector<HTMLInputElement>(`[name=${name}]`)!;
    function preview() {
      const p = tree.byId.get(destination.value)!;
      const split = check('split'),
        use = check('use'),
        after = check('after');
      const count = actionField.value.includes('\n') ? taskLines(actionField.value).length : 1;
      split.parentElement!.hidden = count < 2;
      if (count < 2) split.checked = false;
      split.nextElementSibling!.textContent = `One task per line · ${count} tasks`;
      const detail = form.querySelector<HTMLDetailsElement>('.task-detail')!;
      const hasDetail = !!(
        check('label').value.trim() ||
        check('finish').value.trim() ||
        check('hint').value.trim()
      );
      split.disabled = hasDetail;
      if (hasDetail) split.nextElementSibling!.textContent = 'Clear task details to split this list.';
      detail.hidden = split.checked;
      const n = split.checked ? count : 1;
      const last = !!p.steps[p.current].done;
      after.disabled = last || insertion(p) === p.steps.length;
      after.nextElementSibling!.textContent = batch?.project === p
        ? 'Continue after the last task added'
        : 'Insert after the current task';
      after.parentElement!.hidden = after.disabled;
      const immediate = last && p.id === state.active;
      use.disabled = immediate;
      use.parentElement!.hidden = immediate;
      const switching = p.id !== state.active;
      const paused = switching && state.timer.left != null;
      const stop = switching && state.log.running;
      use.nextElementSibling!.textContent =
        (stop ? 'Stop timer & switch' : paused ? 'End paused round & switch' : 'Switch') +
        (n > 1 ? ' to the first task now' : ' to this task now');
      if (canRank)
        check('main').nextElementSibling!.textContent =
          n > 1 ? `Add all ${n} to today’s main work` : 'Make it main work today';
      const pos = 1 + (after.checked && !after.disabled ? insertion(p) : p.steps.length);
      const where = n > 1 ? `Tasks ${pos}–${pos + n - 1}` : `Task ${pos}`;
      const effect = immediate
        ? 'Becomes current'
        : use.checked
          ? paused
            ? 'Ends paused round'
            : stop
              ? 'Stops focus'
              : 'Opens now'
          : 'Keeps your place';
      const status = form.querySelector('.filing-effect')!;
      const message = `${finished(p) ? 'Reopens this project · ' : ''}${where} · ${effect}. No time booked.`;
      if (status.textContent !== message) status.textContent = message;
      form.querySelector('button[type=submit]')!.textContent = n > 1 ? `Add ${n} tasks` : 'Add task';
      form.querySelector<HTMLButtonElement>('.add-again')!.hidden = !immediate && use.checked;
    }
    if (movable) {
      destination.onchange = () => {
        const moving = destination.value !== initial.id;
        const position = check('position');
        position.disabled = moving;
        position.parentElement!.hidden = moving;
        const effect = form.querySelector<HTMLElement>('.filing-effect')!;
        const follow = check('follow');
        if (follow) {
          follow.disabled = follow.parentElement!.hidden = !moving;
          if (!moving) follow.checked = false;
        }
        effect.hidden = !moving;
        effect.textContent = `Moves this task and its notes. ${onDesk ? `${state.log.running ? 'Pauses focus. ' : ''}Desk stays in the original project by default. ` : ''}Bookings and logged time stay with ${tree.title(initial)}.`;
        form.querySelector('button[type=submit]')!.textContent = moving ? 'Move task' : 'Save task';
      };
    } else if (!item) {
      form.oninput = preview;
      form.addEventListener(
        'submit',
        (e) => {
          again = (e.submitter as HTMLButtonElement | null)?.value === 'again';
        },
        true,
      );
      preview();
    }
    form.onkeydown = (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.shiftKey || event.altKey) return;
      const keepAdding = !item && (event.metaKey || event.ctrlKey);
      if (!keepAdding && !(event.target instanceof HTMLTextAreaElement)) return;
      event.preventDefault();
      if (event.repeat) return;
      if (keepAdding) {
        const another = form.querySelector<HTMLButtonElement>('.add-again')!;
        if (another.hidden) return error('Uncheck Switch to keep adding here.');
        form.requestSubmit(another);
      } else form.requestSubmit();
    };
  };
}
