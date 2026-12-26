import type { Controller } from '../controller.ts';
import { handoffFor, updateHandoff } from '../desk/handoff.ts';
import { newProject, step, templates, type Project, type Step, type Template } from '../desk/workspace.ts';
import { deferred, finished, move, nextAfterHold, nextIndex, park, reopen, takeBranch } from './steps.ts';
import { taskEditor, taskLimit, taskLines } from './tasks.ts';
import { projectTree, type ProjectTree } from './tree.ts';
import { taskSource } from '../inbox/inbox.ts';
import { projectPage } from './project-page.ts';
import { dayScore, prioritize, reviewCue, type Target } from '../planning/priorities.ts';
import { switchTo, taskList } from '../desk/switchboard.ts';
import {
  byId,
  escape,
  closePanel,
  keepEdit,
  panel,
  returnOnCancel,
  sheet,
  submit,
  field,
  text,
  error,
  invalid,
  notify,
  option,
  projectPicker,
} from '../desk/paper.ts';

function parentPicker(tree: ProjectTree, parent?: Project, owner?: Project) {
  const options = tree.ordered
    .filter((p) => (!owner || tree.canParent(owner, p)) && (!finished(p) || p === parent))
    .map((p) => option(p.id, tree.title(p), parent?.id))
    .join('');
  return projectPicker(
    'Parent project',
    'parentId',
    option('', 'None · top level', parent?.id ?? '') + options,
  );
}

export function projectInputs(parent = '') {
  return `${field('Project name', 'title', '', 'required autofocus maxlength="160" placeholder="What are you working on?"')}
    ${parent}
    <label>Tasks · one per line<textarea rows="2" name="first" maxlength="6600" placeholder="Name the first thing you can do"></textarea></label>
    <p class="subnote">Just one task? Use its name above and leave this blank.</p>
    <details><summary>Context, goal &amp; templates</summary>
    <label>Use a starting path<select name="template">${option('', 'No template')}${Object.entries(templates)
      .map(([key, name]) => option(key, name))
      .join('')}</select></label>
      ${field('Current state', 'currentState', '', 'maxlength="280" placeholder="Where are things now?"')}
      ${field('Next', 'nextState', '', 'maxlength="280" placeholder="What would move this forward?"')}
      ${field('Where should this lead?', 'aim', '', 'maxlength="160"')}</details>`;
}
export function readProject(form: FormData, day: string) {
  const title = text(form, 'title');
  if (!title) {
    invalid(panel.querySelector<HTMLInputElement>('[name=title]')!, 'A short name is enough.');
    return;
  }
  const tasks = taskLines(text(form, 'first'));
  if (tasks.some((task) => task.length > taskLimit)) {
    invalid(panel.querySelector<HTMLTextAreaElement>('[name=first]')!,
      `Use up to ${taskLimit} characters per task. Put each one on its own line.`);
    return;
  }
  const project = newProject(title, text(form, 'template') as Template | undefined, tasks[0]);
  if (tasks.length > 1) project.steps.splice(1, 0, ...tasks.slice(1).map((action) => step('', action)));
  if (text(form, 'parentId')) project.parentId = text(form, 'parentId');
  project.aim = text(form, 'aim');
  const now = text(form, 'currentState');
  const next = text(form, 'nextState');
  if (now) updateHandoff(project, day, 'now', now);
  if (next) updateHandoff(project, day, 'next', next);
  return project;
}

export function projectTools(
  app: Controller,
  schedule: (id: string, capture?: string, back?: () => void) => void,
  focusNote: () => void,
) {
  function work(p: Project, item: Step) {
    const resuming = !!item.waiting;
    reopen(p, item);
    app.jump(p.id);
    if (!resuming) focusNote();
  }
  function browse(initial?: Project, focus?: Step, back?: () => void) {
    projectPage(app, {
      create,
      edit: (p, item, saved) => edit(p, item, false, saved),
      settings: aim,
      schedule: (p, restore) => schedule(p.id, undefined, restore),
      work,
    }, initial, focus, back);
  }
  function edit(p: Project, item?: Step, afterCurrent = false, saved: (p: Project, step?: Step) => void = browse) {
    taskEditor(app, saved)(p, item, afterCurrent);
  }
  function create(parent?: Project, saved: (p: Project) => void = browse) {
    const tree = projectTree(app.state.projects);
    const form = sheet(
      parent ? 'New subproject' : 'New project',
      () => `${projectInputs(parentPicker(tree, parent))}
        <p class="branch-effect" role="status"></p>
        ${dayScore(app.state).won || app.state.closed ? '' : '<label class="tick"><input name="main" type="checkbox">Add the first task to today’s main work</label>'}
        <label class="tick"><input name="switch" type="checkbox">Switch now${app.state.log.running ? ' and stop timing' : app.state.timer.left != null ? ' and end paused round' : ''}</label>
        <div class="form-actions">${submit('Create project')}</div>`,
      (form) => {
        const p = readProject(form, app.state.day);
        if (!p) return;
        app.state.projects.push(p);
        if (form.has('main')) prioritize(app.state, p.steps[0], 'add');
        if (form.has('switch')) app.jump(p.id);
        else {
          app.refresh();
          saved(p);
          notify(`${p.parentId ? 'Subproject' : 'Project'} created. Current work unchanged.`);
        }
      },
      'project',
    );
    const select = form.querySelector<HTMLSelectElement>('[name=parentId]')!;
    function describe() {
      const child = !!select.value;
      form.querySelector('.branch-effect')!.textContent = child
        ? 'Own tasks, notes and time. Finishing the parent won’t finish this.'
        : '';
      form.querySelector('button[type=submit]')!.textContent = child ? 'Create subproject' : 'Create project';
    }
    select.onchange = describe;
    describe();
  }
  function editStarter(item: Step) {
    function use(action: string) {
      if (!action) return invalid(form.querySelector('input')!, 'Name one small action.');
      item.hint = action;
      item.starter = 'active';
      closePanel(false);
      app.refresh();
      byId('action').focus();
    }
    const form = sheet(
      'Smaller step',
      (choose) => `
      <p>${escape(item.action)}</p>
      ${field('What can you do in two minutes?', 'starter', item.starter === 'done' ? '' : item.hint, 'required autofocus maxlength="280" placeholder="Open the last draft"')}
      <div class="form-actions">${submit('Do this first')}</div>
      <div class="kicker">Or try one</div>
      ${['Write a rough first line.', 'Name one missing fact.', 'Ask one person for help.'].map((suggestion) => choose(suggestion, () => use(suggestion), 'feature')).join('')}`,
      (data) => use(text(data, 'starter')),
    );
    form.querySelector('input')!.select();
  }
  function aim(p: Project, saved: () => void) {
    const tree = projectTree(app.state.projects);
    const context = handoffFor(p, app.state.day);
    sheet(
      'Project settings',
      () =>
        `${field('Project name', 'title', p.title, 'required autofocus maxlength="160"')}${parentPicker(tree, tree.parent(p), p)}
        <p class="subnote">Moving keeps tasks, time and subprojects together.</p>
        ${field('What would a good outcome be?', 'aim', p.aim, 'maxlength="160"')}
        <label>Current state<textarea name="now" rows="2" maxlength="280">${escape(context.now)}</textarea></label>
        <label>Next<textarea name="next" rows="2" maxlength="280">${escape(context.next)}</textarea></label>
        <div class="form-actions">${submit('Save project')}</div>`,
      (data) => {
        const title = text(data, 'title');
        if (!title) {
          error('Keep a name for the work.');
          return;
        }
        for (const item of app.state.plan.items)
          if (item.project === p.id && item.title === p.title) item.title = title;
        const parent = text(data, 'parentId');
        if (parent) p.parentId = parent;
        else delete p.parentId;
        p.aim = text(data, 'aim');
        p.title = title;
        for (const key of ['now', 'next'] as const) {
          const value = text(data, key);
          if (value !== context[key]) updateHandoff(p, app.state.day, key, value);
        }
        app.refresh();
        saved();
      },
      'project',
    );
  }
  function look(p: Project, i: number) {
    const s = p.steps[i];
    sheet(`Task ${i + 1} of ${p.steps.length}`, (choose) => {
      const here = p.id === app.state.active && i === p.current;
      const cue = reviewCue(s, app.state.day);
      return `<p class="task-destination">${escape(projectTree(app.state.projects).title(p))}</p><strong class="summary">${escape(s.action)}</strong>${s.finish ? `<p>${escape(s.finish)}</p>` : ''}
        ${s.starter ? `<p>${s.starter === 'done' ? '[x]' : 'First:'} ${escape(s.hint)}</p>` : ''}
        ${s.text ? `<p class="stamp">${escape(s.text)}</p>` : ''}
        ${s.waiting ? `<p>On hold: ${escape(s.waiting)}</p>` : ''}
        ${cue ? `<p>${cue}</p>` : ''}
        ${s.done ? `<small>Marked done · ${s.done}</small>` : ''}
        ${taskSource(p, i)}
        ${p.id === app.state.active ? '' : '<p class="subtle stop-switch">Switching projects ends the current round.</p>'}
        <div class="form-actions">${choose(
          s.done ? 'Reopen task' : s.waiting ? 'Resume task' : here ? 'Write here' : 'Work on this',
          () => work(p, s),
          'primary',
        )}${choose('Edit', () => {
          edit(p, s);
          returnOnCancel(() => look(p, i));
        })}${choose('All tasks', () => browse(p, s))}</div>`;
    });
  }
  // A detour is explicit. If the current action is unfinished, it becomes
  // the next action again as soon as the detour is complete.
  function discover({ project: p, step: current }: Target, held: (next?: Target) => void, cancel?: () => void) {
    const next = current.done || current.waiting ? undefined : nextAfterHold(app.state, p);
    let reason = current.waiting ?? '';
    let main = true;
    function visit(open: () => void) {
      if (!current.done) {
        reason = byId<HTMLInputElement>('holdReason').value;
        main = panel.querySelector<HTMLInputElement>('#holdMain')?.checked ?? true;
      }
      open();
      returnOnCancel(choices);
    }
    function opening(ask: boolean) {
      sheet(
        ask ? 'Ask someone' : 'Check a fact',
        () => `${ask ? field('Who can answer?', 'who', '', 'autofocus required maxlength="60"') : ''}
          ${field(ask ? 'What do you need to ask?' : 'What do you want to find out?', 'question', '', `${ask ? '' : 'autofocus '}required maxlength="150"`)}
          ${ask ? '<p class="subtle">This creates a task. You send the message.</p>' : ''}
          ${current.done ? '' : `<p class="subtle">Choose Finish task <kbd>X</kbd> to return to: ${escape(move(current))}</p>`}
          <div class="form-actions">${submit(current.done ? 'Start this task' : 'Do this first')}</div>`,
        (data) => {
          const who = text(data, 'who');
          const question = text(data, 'question');
          if (!question || (ask && !who)) return error('Fill in the question and any missing details.');
          const action = ask ? `Ask ${who}: ${question}` : `Find out: ${question}`;
          takeBranch(
            p,
            step(
              '',
              action,
              ask
                ? 'Send the question. You don’t have to wait for the reply.'
                : 'Stop at an answer or a specific gap.',
              ask ? 'Draft the question in one sentence.' : 'Name the first place you could check.',
            ),
          );
          closePanel(false);
          app.jump(p.id);
        },
      );
    }
    function hold(data: FormData) {
      const fresh = !current.waiting;
      const why = text(data, 'reason');
      if (fresh) park(app.state, p, app.now(), why);
      else current.waiting = why || deferred;
      if (current.rank !== undefined && panel.querySelector('#holdMain') && !data.has('main'))
        prioritize(app.state, current, 'drop');
      closePanel(false);
      if (fresh) return held(next);
      app.refresh();
      byId('action').focus({ preventScroll: true });
      notify('Hold updated.');
    }
    function choices() {
      const form = sheet(
        current.done ? 'What comes next?' : current.waiting ? 'Edit hold' : 'Blocked?',
        (choose) => `
        <p class="summary">${current.done ? 'Done · ' : ''}${escape(move(current))}</p>
        ${
          current.done
            ? choose('Choose another task', () => taskList(app, 'pick'), 'primary')
            : `${field('Waiting for (optional)', 'reason', current.waiting ?? '', 'id="holdReason" autofocus maxlength="280" placeholder="A reply, time to think…"')}
        ${current.rank === undefined ? '' : '<label class="tick"><input id="holdMain" type="checkbox" name="main" checked>Keep in Main today</label>'}
        <button type="submit" class="primary hold-action">${current.waiting ? 'Save hold' : 'Put task on hold'} <kbd>Enter</kbd></button>
        <p class="subtle">${current.waiting ? 'Your draft stays on hold.' : `${app.state.log.running ? 'Stops focus. ' : ''}Keeps your draft.`}</p>
        ${current.waiting ? '' : `<p class="hold-next">${next
          ? `Up next · ${escape(next.project.title)}<strong>${escape(move(next.step))}</strong>`
          : 'No other tasks are ready. You can add a task or resume this one.'}</p>`}`
        }
        ${
          current.waiting
            ? choose('Resume task', () => switchTo(app, { project: p, step: current }), 'soft')
            : `
        ${current.done ? '' : '<h3 class="kicker">Or clear the blocker now</h3>'}
        <div class="fork">
        ${choose('<strong>Ask someone</strong><small>Draft a question to send.</small>', () => visit(() => opening(true)), 'feature')}
        ${choose('<strong>Check a fact</strong><small>Look for an answer or identify what’s missing.</small>', () => visit(() => opening(false)), 'feature')}</div>
        ${current.done ? '' : '<p class="subtle">Finish the new task to return here.</p>'}`
        }
        <div class="sheet-links">${choose(current.done ? 'Add a task' : 'Add a task after this', () => visit(() => edit(p, undefined, !current.done)))}
        ${choose('All tasks', () => visit(() => browse(p)))}</div>`,
        current.done ? undefined : hold,
        'discover',
      );
      if (cancel) returnOnCancel(cancel, 'Close');
      const input = form.querySelector<HTMLInputElement>('#holdReason');
      if (input) input.value = reason;
      const keep = form.querySelector<HTMLInputElement>('#holdMain');
      if (keep) keep.checked = main;
    }
    choices();
  }

  function draw(p: Project) {
    const preview = byId<HTMLButtonElement>('onDeck');
    const index = nextIndex(p);
    const next = p.steps[index];
    const current = p.steps[p.current];
    const label = next ? move(next) : current.done ? move(current) : 'Add another task';
    byId('previewLabel').textContent = current.done
      ? 'Last completed'
      : next
        ? 'Next task'
        : 'This project';
    byId('previewAction').textContent = label;
    preview.title = label;
    preview.onclick = () => {
      if (keepEdit()) return;
      if (next) look(p, index);
      else if (current.done) look(p, p.current);
      else edit(p);
    };
    byId('goal').textContent = p.aim || 'Project tasks';
  }
  return { browse, create, edit, editStarter, draw, look, discover };
}
