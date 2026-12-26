import { switchApp } from '../common/navigation/app-switch.ts';
import { pickupCues } from './interruptions/pickup-cues.ts';
import { bearingSwitch } from './desk/bearing-switch.ts';
import { bearingReview, reviewNotice } from './planning/bearing-review.ts';
import { dateReminders } from './planning/desk-review.ts';
import { dateWaits } from '../common/library/tasks.ts';
import { Landscape } from './worlds/landscape.ts';
import { dayScore, type Target } from './planning/priorities.ts';
import { afterProject, type moveOnFinish, release } from './planning/finish.ts';
import { taskList, switchTo } from './desk/switchboard.ts';
import { atlas } from './projects/atlas.ts';
import { restoreTaskIds } from './projects/task-document.ts';
import { taskBoard } from './projects/board.ts';
import { bindContext, bindTaskUpdate } from './desk/context.ts';
import { passage } from './worlds/passage.ts';
import { theater } from './worlds/theater.ts';
import { intermission } from './focus/intermission.ts';
import { cartridgeWorld, dailyWorld, designs, worldKey, worldNames } from './worlds/catalog.ts';
import { clockface } from './focus/clockface.ts';
import {
  advance,
  beginRest,
  endRest,
  finishAt,
  pauseRound,
  resetRound,
  rhythm,
  startRound,
} from './focus/pomodoro.ts';
import { Itinerary, restoreBookings, type Block } from './planning/itinerary.ts';
import { Effort } from './focus/effort.ts';
import type { Controller } from './controller.ts';
import {
  boundary,
  changeProject,
  clock,
  dateKey,
  fresh,
  minutes,
  nextDay,
  newProject,
  sample,
  type Workspace,
  type Project,
  type Step,
} from './desk/workspace.ts';
import {
  byId,
  closePanel,
  dismissPanel,
  error,
  invalid,
  escape,
  field,
  guardReflow,
  icon,
  modEnter,
  keepEdit,
  notify,
  panel,
  panelHasDraft,
  position,
  returnOnCancel,
  sheet,
  submit,
  text,
  togglePanel,
  type Glyph,
} from './desk/paper.ts';
import { projectInputs, projectTools, readProject } from './projects/projects.ts';
import { projectTree, type ProjectTree } from './projects/tree.ts';
import { clearHold, complete, finished, move, nextAfterHold, reopen, startSmall, stepName } from './projects/steps.ts';
import { keymap, type Command } from './desk/keys.ts';
import { bindSections, toggleSections } from './desk/sections.ts';
import { intake } from './inbox/inbox.ts';
import { personalPanel, type PersonalPanel } from './planning/personal/panel.ts';
import { dayEditor } from './planning/day.ts';
import { calendar } from './planning/calendar.ts';
import { review, showBrief, updateReview } from './planning/review.ts';
import { response } from './interruptions/response.ts';
import { endDuty } from './interruptions/duty.ts';
import { restoreHandoffs } from './desk/handoff.ts';
import { bindingFields, chord, setupBindings } from './interruptions/duty-keys.ts';

const storageKey = 'bearing.private.1';
let today = dateKey(new Date());
let practice = sample(today);
let personal: Workspace | undefined;
let saving = false;
let savedCopy: string | null = null;
try {
  savedCopy = localStorage.getItem(storageKey);
  if (savedCopy) {
    const saved = JSON.parse(savedCopy) as Workspace & { noRadio?: boolean };
    if (saved.noRadio) saved.noBlockerScenes = true;
    delete saved.noRadio;
    personal = saved;
    const bookings = restoreBookings(saved.plan.items);
    if (bookings.length !== saved.plan.items.length && saved.day === today)
      notify('Old local meetings removed. Connect Google Calendar for busy times.');
    personal.plan.items = bookings;
    restoreHandoffs(personal.projects);
    restoreTaskIds(personal.projects);
    if (personal.fixedWorld && !Object.hasOwn(designs, personal.fixedWorld)) delete personal.fixedWorld;
    if (!Object.hasOwn(designs, personal.world)) personal.world = personal.fixedWorld ?? dailyWorld(personal.day);
    personal.timer ??= rhythm();
    if (personal.log.running) resetRound(personal);
    endDuty(personal);
    Effort.stop(personal.log, today, 0, 'recovered');
    if (personal.day !== today) nextDay(personal, today);
    dateReminders(personal);
    if (personal.personal) dateWaits(personal.personal, today);
    saving = true;
  }
} catch {
  notify('Could not load local storage. Using the sample.');
  personal = undefined;
}
let state = personal ?? practice;
let score = dayScore(state);
let deskTree: ProjectTree | undefined;
function projectLabel(p: Project) {
  return (deskTree ??= projectTree(state.projects)).title(p);
}
let visibleStep: Step | undefined;
interface Completion {
  owner: Project;
  item: Step;
  next: Step;
  kind: 'starter' | 'step' | 'last';
  // A cross-project handoff can be undone until the next round starts.
  previous?: Step;
  remaining?: number;
  history?: string[];
}
let lastDone: Completion | undefined;
// The return view is local to this tab, not part of a saved or shared task.
const heldViews = new WeakMap<Step, () => void>();
let lastHold: {
  target: Target;
  next: Target;
  day: string;
  previous: Step;
  history: string[];
  remaining?: number;
} | undefined;
let finishReceipt:
  | {
      owner: Project;
      day: string;
      before: Workspace['plan'];
      after: Workspace['plan'];
      next: Step;
      moved?: ReturnType<typeof moveOnFinish>;
      remaining?: number;
    }
  | undefined;
let nextAfterFinish: Target | undefined;
let baseline = performance.now();
const morning = 565;
let practiceTime = morning;
let undoSample: (() => void) | undefined;
let previousPlan = state.plan;
let fast = false;
let alarm = 0;
const note = byId<HTMLTextAreaElement>('note');
const action = byId('action');
const workspace = action.closest('main')!;
const scratch = byId('scratch');
const context = byId<HTMLDetailsElement>('taskContext');
const projectNotes = byId<HTMLDetailsElement>('projectContext');
guardReflow(context, '.follow-up button');
// These actions can replace an entire surface. Catch the second touch even
// if it lands on a different sheet or the task underneath.
guardReflow(document.body, '#focusStatus button, #returnWork, #restoreWork, #escalate, #leaveRest, [data-interrupt], .hold-action, #receipt .revert, [data-do=resumeStep]');
byId('focusStatus').onmousedown = (event) => {
  if (document.activeElement?.matches('input, textarea, select, [contenteditable]')) event.preventDefault();
};
const showTaskUpdate = bindTaskUpdate(context, () => state.day, () => {
  leavePreview();
  reviewNotice(app);
  persist();
});
let contextView: { owner: Project; day: string; sync: () => void };

const app: Controller = {
  get state() {
    return state;
  },
  get sample() {
    return state === practice;
  },
  now,
  refresh,
  persist,
  jump,
  get library() { return life.data; },
  upcoming: () => life.show(),
  inspectBlock: (id) => life.inspect(id),
  inbox: () => life.connected ? life.inbox() : inbox.show(),
  capture: () => inbox.capture(),
  handleSOC: () => duty.run('queue', true),
};
const availability = calendar(app, () => day.show(), modes, tick);
const life: PersonalPanel = personalPanel(app, availability, {
  personal: personalInbox, changeScope: changeInboxScope, saving: () => saving,
  canDisconnect: () => inbox.canDisconnect(),
});
let layout = availability.layout(state.plan);
let previousHolds = availability.holds;
let previousUncertain = availability.uncertain;
const day = dayEditor(app, availability);
const work = projectTools(app, day.add, focusNote);
const taskReview = bearingReview(app, life, work.browse, () => {
  lastHold = lastDone = finishReceipt = nextAfterFinish = undefined;
  day.reset();
});
const inbox = intake(app, day.add, persist, personalInbox, (p, back) => work.browse(p, undefined, back), life);
projectNotes.addEventListener('input', leavePreview);
const map = Landscape(
  clock,
  (block, t) => {
    if (keepEdit()) return;
    world.leave();
    day.inspect(block, t);
  },
  now,
);
const world = theater(app, saveAppearance, map.motion);
const worldCommands: Command[] = worldNames.map((name, index) => ({
  label: designs[name].title,
  key: worldKey(index),
  words: `world ${designs[name].keywords}`,
  run: () => world.select(name),
}));
const timer = clockface(app, takeBreak);
const rest = intermission(app, world, extendBreak, skipRest);
bindSections();
const duty = response(app, world, day.show, work.browse, speed, focusNote, () => life.active);
const pickup = pickupCues(app, () => duty.run('queue'), settings);
const palette = keymap(commands, () => !state.noKeys, app.capture, inbox.hideCapture, world.leave);
const shortcutTitles = Array.from(document.querySelectorAll<HTMLButtonElement>('button[title]'))
  .filter((button) => / \(.\)$/.test(button.title) && !button.matches('#motion, #large, #editTask'))
  .map((button) => ({ button, title: button.title }));
let keysHidden: boolean | undefined;
function shortcutHints() {
  if (state.noKeys === keysHidden) return;
  keysHidden = state.noKeys;
  document.body.classList.toggle('no-keys', keysHidden);
  for (const { button, title } of shortcutTitles)
    button.title = keysHidden ? title.slice(0, -4) : title;
  byId('toggleSections').title = keysHidden ? 'Toggle navigation' : 'Toggle navigation ([)';
  document.querySelector<HTMLButtonElement>('.terminal')!.title = keysHidden
    ? 'Commands (Ctrl/Cmd+K)' : 'Commands (? or Ctrl/Cmd+K)';
  world.shortcutHints();
}
function changeInboxScope() {
  inbox.disconnect();
  inbox.changeScope();
}

function focusWorkspace() {
  const heading = panel.querySelector<HTMLElement>('#panelTitle') ?? byId(state.closed ? 'briefTitle' : 'action');
  heading.focus({ preventScroll: true });
  heading.closest<HTMLElement>('#dock, main')!.scrollTop = 0;
}
byId('skipNav').onclick = focusWorkspace;

function project() {
  return state.projects.find((p) => p.id === state.active)!;
}
function current() {
  const p = project();
  return p.steps[p.current];
}
function now() {
  if (app.sample)
    return Math.min(1439, practiceTime + (performance.now() - baseline) / (fast ? 1000 : 60000));
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 + d.getMilliseconds() / 60000;
}
function speed() {
  if (!app.sample) return;
  practiceTime = now();
  baseline = performance.now();
  fast = !fast;
  tick();
}
const tabOnly = 'Changes stay in this tab.';
const saveLocally = 'Save on this browser';
function stopSaving(message: string) {
  saving = false;
  if (state === personal) {
    byId('dayName').textContent = 'My day · tab only';
    if (panel.dataset.view === 'preferences') {
      byId('storageStatus').textContent = tabOnly;
      panel.querySelector('.storage-choice')!.textContent = saveLocally;
    }
  }
  notify(message);
}
function persist() {
  forgetReset();
  // Only the personal workspace owns this key. Never write a stale tab over newer work or deletion.
  if (!saving || state !== personal) return;
  try {
    // The current calendar cutoff is transient, just like the busy overlay.
    const next = JSON.stringify(
      state.timer.until == null ? state : { ...state, timer: { ...state.timer, until: undefined } },
    );
    if (next === savedCopy) return;
    if (localStorage.getItem(storageKey) !== savedCopy) {
      stopSaving('Saved work changed elsewhere. This tab is no longer saving.');
      return;
    }
    localStorage.setItem(storageKey, next);
    savedCopy = next;
  } catch {
    stopSaving('Storage unavailable. Your changes are only in this tab.');
  }
}
window.addEventListener('storage', (event) => {
  if (saving && (event.key === storageKey || event.key === null) && event.newValue !== savedCopy) {
    stopSaving('Saved work changed elsewhere. This tab is no longer saving.');
  }
});
function rememberCaret() {
  if (!visibleStep) return;
  visibleStep.selection = [note.selectionStart, note.selectionEnd, note.selectionDirection];
  visibleStep.scroll = note.scrollTop;
}
function focusNote() {
  if (note.disabled || scratch.hidden) return;
  note.focus({ preventScroll: true });
  note.setSelectionRange(...current().selection);
  note.scrollTop = current().scroll;
  const bounds = workspace.getBoundingClientRect();
  if (action.getBoundingClientRect().top < bounds.top) workspace.scrollTop = 0;
  const writing = note.getBoundingClientRect();
  // Center inside the desk only. scrollIntoView(center) can also scroll the
  // document, pushing half the header off a shallow landscape screen.
  if (writing.bottom > bounds.bottom)
    workspace.scrollTop += writing.top - bounds.top - Math.max(0, (bounds.height - writing.height) / 2);
}
function fitNote() {
  if (scratch.classList.contains('wide') || !note.getClientRects().length) return;
  note.style.height = 'auto';
  note.style.height = `${Math.min(121, note.scrollHeight)}px`;
}
// The dock is non-modal on wide screens. Typing in the workspace leaves the
// preview, but must never silently throw away an edit or a quick capture.
function leavePreview() {
  if ((panel.dataset.view === 'priorities' || panel.dataset.view === 'pick') && !panelHasDraft()) closePanel(false);
}
note.oninput = () => {
  leavePreview();
  current().text = note.value;
  fitNote();
  rememberCaret();
  persist();
};
note.onkeydown = (event) => {
  if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey) || event.isComposing) return;
  event.preventDefault();
  if (!event.repeat && !keepEdit()) finishStep();
};
note.onselect = rememberCaret;
note.onscroll = rememberCaret;
note.onblur = () => {
  rememberCaret();
  if (!app.sample) persist();
};
window.addEventListener('resize', fitNote);

function jump(id: string, undo?: Completion) {
  closePanel(false);
  changeProject(state, id, now());
  if (undo?.history) state.history = undo.history;
  if (undo?.remaining !== undefined) state.timer.left = undo.remaining;
  const step = current();
  const resuming = !!step.waiting;
  const restore = resuming && heldViews.get(step);
  const hold = lastHold;
  if (resuming && hold?.target.step === step && hold.next.step === visibleStep && hold.next.project !== hold.target.project) {
    // Undo the automatic project switch, not time already logged.
    const previous = hold.next.project.steps.indexOf(hold.previous);
    if (previous >= 0) hold.next.project.current = previous;
    state.history = hold.history;
    state.timer.left = hold.remaining;
  }
  heldViews.delete(step);
  clearHold(step);
  refresh();
  if (restore) return restore();
  workspace.scrollTop = 0;
  if (resuming) focusNote();
  else action.focus({ preventScroll: true });
}

function editContext(details = context) {
  if (state.closed) return;
  if (!details.getClientRects().length) {
    if (panelHasDraft()) return notify('Save or close your edit first.');
    closePanel(false);
  }
  details.open = !details.open;
  if (details.open) {
    const field = details.querySelector('textarea')!;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  } else details.querySelector('summary')!.focus();
}
for (const details of [context, projectNotes]) {
  details.onkeydown = (e) => {
    if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'Escape' && details.open) {
      e.preventDefault();
      details.open = false;
      details.querySelector('summary')!.focus();
    }
  };
}

function showPoint() {
  const point = state.savePoint;
  const button = byId('resumePoint');
  button.hidden = !point;
  if (!point) return;
  const p = state.projects.find((p) => p.id === point.project)!;
  const item = p.steps.find((item) => item.id === point.step)!;
  const time = state.hidden ? '' : ` ${clock(point.at)}`;
  const stopping = state.log.running && p.id !== state.active;
  const verb = item.waiting ? 'View held draft' : stopping ? 'Stop timer & return' : 'Save point';
  button.querySelector('span')!.textContent = `${verb}${time} · ${projectLabel(p)} · ${stepName(item)}`;
  button.title = `${item.waiting ? 'View held draft' : 'Return to'}: ${move(item)}`;
}

function resumePoint() {
  const point = state.savePoint;
  if (!point) return;
  if (panelHasDraft() || !byId('quick').hidden) return notify('Save or close your edit first.');
  const p = state.projects.find((p) => p.id === point.project)!;
  const index = p.steps.findIndex((item) => item.id === point.step);
  if (p.steps[index].waiting) return work.look(p, index);
  p.current = index;
  jump(p.id);
  focusNote();
}

function actions() {
  const p = project(),
    s = current();
  const bar = byId('actions');
  if (state.closed) bar.innerHTML = '<button data-do="close">Review brief</button>';
  else if (s.waiting) {
    const ready = nextAfterHold(state, p);
    bar.innerHTML = `<button class="primary" data-do="pick">${ready ? 'Choose another task' : 'Review holds'}</button>
      <button data-do="resumeStep">Resume task <kbd>E</kbd></button><button data-do="discover">Edit hold <kbd>Q</kbd></button>`;
  } else if (s.done)
    bar.innerHTML = `<button data-do="pick">Choose a task</button><button data-do="addStep">Add task</button><button data-do="newProject">New project</button>`;
  else {
    const small = s.starter === 'active';
    const label = small ? 'Starter done' : 'Finish task';
    bar.innerHTML = `<button class="primary" data-do="done" aria-label="${label}" aria-keyshortcuts="${state.noKeys ? '' : 'x '}Control+Enter Meta+Enter"><span>${label} <kbd>X</kbd></span><span class="in-note">Finish <kbd>${modEnter}</kbd></span></button>
      <button data-do="smaller"${state.noKeys ? '' : ' aria-keyshortcuts="s"'}>${small ? 'Back to task' : s.starter === 'done' ? 'Another starter' : 'Smaller step'} <kbd>S</kbd></button>
      <button data-do="discover">Blocked? <kbd>Q</kbd></button>`;
  }
  if (state.closed) return;
  if (score.won || s.done)
    bar.insertAdjacentHTML('afterbegin', '<button data-do="close">Wrap up <kbd>W</kbd></button>');
  if (s.done) {
    if (nextAfterFinish) {
      const { project, step } = nextAfterFinish;
      const label = score.won ? 'Optional' : step.rank !== undefined ? 'Next in Main' : 'Suggested';
      bar.insertAdjacentHTML('afterbegin', `<button class="next-draft" data-do="mainNext">
        <span><small>${label} · ${escape(projectLabel(project))}</small>${escape(move(step))}</span>
        <b>Open draft ${icon('right')}</b></button>`);
    }
    return;
  }
  if (score.won) bar.querySelector('[data-do=close]')!.classList.add('primary');
  const next = score.first;
  if (next && next.step !== s) {
    const label = next.project === p ? stepName(next.step) : projectLabel(next.project);
    const stopping = (state.log.running || state.timer.left != null) && next.project !== p;
    bar.insertAdjacentHTML('beforeend', `<button class="main-next" data-do="mainNext" title="${escape(next.step.action)}">${stopping ? 'End round · ' : ''}Next main: ${escape(label)} <kbd>J</kbd></button>`);
  }
  if (!s.waiting) bar.insertAdjacentHTML('beforeend', '<button data-do="pick" class="switch-task">Switch task</button>');
}

// Show the text that led here, not a transient toast or an empty new page.
// The receipt points to a specific step even if the path is reordered.
function showReceipt() {
  const p = project(),
    s = current();
  const root = byId('receipt');
  const prior = byId('previousTask');
  const previous = p.steps[p.current - 1];
  prior.hidden = !!state.closed || !!s.done || !previous?.done || !previous.text.trim();
  if (!prior.hidden) {
    prior.title = stepName(previous);
    prior.onclick = () => {
      if (!keepEdit()) work.look(p, p.steps.indexOf(previous));
    };
  } else prior.onclick = null;
  const hold = lastHold;
  if (hold && hold.next.step === s && hold.day === state.day && !s.done && !s.waiting &&
      !state.closed && !state.log.running && hold.target.step.waiting &&
      hold.target.project.steps.includes(hold.target.step)) {
    const label = escape(move(hold.target.step));
    root.hidden = false;
    root.innerHTML = `<button class="receipt-note held-task" aria-label="Edit hold: ${label}" title="${escape(hold.target.step.waiting)}">
      <span>On hold · ${label}</span>${icon('edit')}</button>
      <button class="revert" aria-keyshortcuts="Control+z Meta+z" title="Return to the held task (Ctrl/Cmd+Z)">Resume task</button>`;
    root.querySelector<HTMLButtonElement>('.held-task')!.onclick = () => {
      if (!keepEdit()) discover(hold.target);
    };
    root.querySelector<HTMLButtonElement>('.revert')!.onclick = () => {
      if (!keepEdit()) switchTo(app, hold.target);
    };
    return;
  }
  lastHold = undefined;
  const receipt = finishReceipt;
  if (
    receipt &&
    receipt.next === s &&
    receipt.day === state.day &&
    receipt.after === state.plan &&
    !state.closed &&
    !state.log.running &&
    !state.duty &&
    !state.regroup &&
    !s.waiting &&
    finished(receipt.owner) &&
    (!s.done || p === receipt.owner)
  ) {
    const { moved, owner } = receipt;
    const shift =
      !moved || state.hidden
        ? ''
        : moved.left
          ? ` · ${moved.minutes} min now, ${moved.left} at ${clock(moved.from)}`
          : ` · ${moved.minutes} min moved from ${clock(moved.from)}`;
    root.hidden = false;
    root.innerHTML = `<button class="receipt-note finished" title="View finished project">${icon('done')}<span>${escape(projectLabel(owner))} finished${shift}</span></button><button class="revert" aria-keyshortcuts="Control+z Meta+z" title="Undo finish (Ctrl/Cmd+Z)">Undo finish</button>`;
    root.querySelector<HTMLButtonElement>('.receipt-note')!.onclick = () => {
      if (!keepEdit()) work.browse(owner);
    };
    root.querySelector<HTMLButtonElement>('.revert')!.onclick = () => {
      if (keepEdit()) return;
      finishReceipt = undefined;
      owner.awaitingNext = true;
      state.plan = receipt.before;
      if (receipt.remaining !== undefined) state.timer.left = receipt.remaining;
      closePanel(false);
      refresh();
      action.focus({ preventScroll: true });
    };
    return;
  }
  finishReceipt = undefined;
  const latest = lastDone;
  const starter = !s.done && (latest ? latest.kind === 'starter' : s.starter === 'done');
  const item = starter ? s : latest?.item ?? (s.done ? s : undefined);
  const owner = latest?.owner ?? p;
  const undo = !!owner.awaitingNext || !!latest;
  root.hidden = !!state.closed || !item || (!s.done && !undo && !starter) || (!starter && !item.done);
  if (root.hidden || !item) return;
  if (item === previous) prior.hidden = true;
  const label = starter ? 'Starter done' : stepName(item);
  const detail = starter ? item.hint : item.text.trim();
  root.innerHTML = `<button class="receipt-note" title="${escape(detail ? `${label} · ${detail}` : label)}">${icon('done')}<span>${escape(label)}</span></button>
    ${undo || s.done ? `<button class="revert">${undo ? 'Undo' : 'Reopen'}</button>` : ''}
    ${owner.awaitingNext ? `<button data-do="finishProject" aria-label="Finish project: ${escape(projectLabel(owner))}">Finish ${escape(owner.title)}…</button>` : ''}`;
  root.querySelector<HTMLButtonElement>('.receipt-note')!.onclick = () => {
    if (!keepEdit()) work.look(owner, owner.steps.indexOf(item));
  };
  const reverse = root.querySelector<HTMLButtonElement>('.revert');
  if (reverse)
    reverse.onclick = () => {
      if (keepEdit()) return;
      closePanel(false);
      byId('checkpoint').hidden = true;
      lastDone = undefined;
      if (starter) item.starter = 'active';
      else reopen(owner, item);
      if (owner !== p) {
        if (latest?.previous && p.steps.includes(latest.previous)) p.current = p.steps.indexOf(latest.previous);
        jump(owner.id, latest);
      } else refresh();
      focusNote();
    };
}
function writeCue() {
  const p = project(),
    s = current();
  const small = s.starter === 'active';
  // Never show an old completion over an unrelated task, even on a return visit.
  if (lastDone) {
    const { owner, item, next } = lastDone;
    const leftHandoff = owner !== p && (state.log.running || s.waiting || (!owner.awaitingNext && !finishReceipt));
    const changedStarter = lastDone.kind === 'starter' && (item.starter !== 'done' || !item.hint);
    if (changedStarter || next !== s || leftHandoff || (item.done && item.done !== state.day) || !owner.steps.includes(item))
      lastDone = undefined;
  }
  if (state.closed || !s.done) headlineText(state.closed ? 'Day wrapped.' : move(s));
  byId('stepNumber').textContent = s.done
    ? p.awaitingNext
      ? `${p.steps.length} of ${p.steps.length} done`
      : 'Project finished'
    : lastDone && lastDone.owner !== p
      ? `${s.rank === undefined ? 'Optional' : 'Next in Main'} · Timer off`
      : `${score.main && s.rank === undefined ? 'Optional · ' : ''}${small ? 'Starter for task' : 'Task'} ${p.current + 1} of ${p.steps.length}`;
  byId('mainWork').hidden = !!state.closed;
  const marker = byId('mainLabel');
  marker.textContent = score.won
    ? `Main done · ${score.done}/${score.main}${score.extras ? ` + ${score.extras} extra${score.extras === 1 ? '' : 's'}` : ''}`
    : score.main
      ? `Main ${score.done}/${score.main} done`
      : 'Choose main work';
  byId('mainWork').classList.toggle('won', score.won);
  const purpose = byId('purpose');
  purpose.textContent = state.closed
    ? state === personal && saving
      ? 'Saved on this browser.'
      : 'Kept in this tab until reload.'
    : s.waiting
      ? `On hold · ${s.waiting}`
      : s.done ? '' : small ? `Then: ${s.action}` : s.finish;
  purpose.hidden = !purpose.textContent;
  const edit = byId('editTask');
  edit.hidden = !!state.closed || !!s.done;
  edit.firstChild!.textContent = small ? 'Edit starter' : 'Edit task';
  edit.title = `${small ? 'Edit starter' : 'Edit task'}${state.noKeys ? '' : ' (R)'}`;
  scratch.hidden = !!state.closed || !!s.done || (!!s.waiting && !s.text);
  note.readOnly = !!s.waiting;
  note.placeholder =
    !small && s.action === p.title && !s.finish
      ? 'I have… The first thing I can change is…'
      : s.finish ? 'Draft your answer…' : 'Write a first line…';
  projectNotes.classList.toggle('deciding', !!s.done);
  showReceipt();
  // Keep the recording slot in place after playback. Moving it on a timeout
  // could put a different control under a finger on a short phone.
  workspace.classList.toggle('hold-view', !state.closed && !state.noBlockerScenes && !!(lastHold || s.waiting));
  nextAfterFinish = undefined;
  actions();
}

function headlineText(title: string) {
  if (action.textContent === title) return;
  action.textContent = title;
  action.classList.toggle('long', title.length > 45);
}

// A tick, reload or change in availability may update the suggestion, never accept it.
function showHandover(minute: number, block: Block | undefined, booked: Project | undefined) {
  const plan = afterProject(state, layout.blocks, minute, score, availability.uncertain);
  const target = plan.kind === 'ready' || plan.kind === 'later' ? plan.target : undefined;
  if (target?.step !== nextAfterFinish?.step) {
    nextAfterFinish = target;
    actions();
  }
  let title = score.won ? 'Main work complete.' : 'What’s next?';
  let line = 'Opening a draft won’t start the timer or change your calendar.';
  if (plan.kind === 'later') {
    const until = block && !state.hidden ? ` until ${clock(block.end)}` : '';
    if (availability.uncertain) line = 'Calendar unverified.';
    else if (!block) line = 'Outside work hours.';
    else if (booked?.steps[booked.current].waiting) line = `${projectLabel(booked)} is on hold · time reserved${until}.`;
    else if (block.kind !== 'gap' && block.kind !== 'work') line = `${block.title}${until}.`;
    else line = plan.at === undefined ? 'Less than ten minutes free.' : 'Booking stays in place.';
    if (plan.at !== undefined && !state.hidden) line += ` ${projectLabel(plan.target.project)} at ${clock(plan.at)}.`;
    line += state.timer.left == null ? ' Timer off.' : ' Focus paused.';
  } else if (plan.kind === 'held') {
    title = 'Remaining tasks are on hold.';
    line = 'Resume one when you’re ready, or wrap up.';
  } else if (plan.kind === 'undecided') {
    title = 'No more tasks lined up.';
    line = 'Some projects are still open. Add a task or wrap up.';
  } else if (plan.kind === 'empty') {
    title = 'All project tasks done.';
    line = 'Check personal tasks in Upcoming, add another task or wrap up.';
  }
  headlineText(title);
  const bar = byId('actions');
  const choose = bar.querySelector<HTMLButtonElement>('[data-do=pick]')!;
  choose.hidden = plan.kind === 'empty' || plan.kind === 'undecided';
  const text = plan.kind === 'held' ? 'Review holds' : 'Choose another task';
  if (choose.textContent !== text) choose.textContent = text;
  choose.classList.toggle('primary', plan.kind === 'held' && !score.won);
  bar.querySelector('[data-do=close]')!.classList.toggle('primary', score.won || choose.hidden);
  const purpose = byId('purpose');
  if (purpose.textContent !== line) purpose.textContent = line;
  purpose.hidden = false;
}
let lastCue = '';
function tick(redraw = false) {
  clearTimeout(alarm);
  const date = dateKey(new Date());
  if (date !== today) {
    // The sample keeps its practice clock and work, but follows real theme days.
    today = date;
    practice.world = practice.fixedWorld ?? dailyWorld(today);
  }
  if (!app.sample && today !== state.day) {
    // Only today's bids for time and review expire; leave parked editors intact.
    if (
      panel.dataset.view === 'plan' ||
      panel.dataset.view === 'work' ||
      panel.dataset.view === 'review' ||
      panel.dataset.view === 'priorities' ||
      panel.dataset.view === 'pick' ||
      panel.dataset.view === 'atlas' ||
      panel.dataset.view === 'board' ||
      panel.querySelector('#planPreview')
    )
      closePanel(false);
    nextDay(state, today);
    panel.querySelector('[data-review-root]')?.dispatchEvent(new Event('reviewchange'));
    day.reset();
    refresh();
    map.step(0);
    notify('New day. Work and inbox kept. Availability cleared.');
    return;
  }
  const t = now(),
    minute = Math.floor(t);
  if (app.sample && t >= 1439) {
    practiceTime = 1439;
    fast = false;
  }
  // A calendar edit can shorten (or restore) a running focus window. Do not
  // reinterpret elapsed time against the new calendar after a late wake-up.
  const elapsed = advance(state, t);
  availability.watch();
  const calendarChanged = previousHolds !== availability.holds;
  if (calendarChanged && previousPlan === state.plan && !state.closed) {
    // Preserve the plan's identity while a user is editing it. Refit only its
    // own work, never copy Google blocks into the reversible, saved plan.
    state.plan.items = Itinerary.atEdit(layout.blocks, state.plan, minute).items;
  }
  if (redraw || calendarChanged || previousPlan !== state.plan) {
    layout = availability.layout(state.plan);
    // Resolve current paths on the visible copy, not on stored bookings or undo snapshots.
    for (const block of layout.blocks)
      if (block.project) block.title = (deskTree ??= projectTree(state.projects)).label(block);
  }
  const confidenceChanged = previousUncertain !== availability.uncertain;
  if (
    (redraw || calendarChanged || confidenceChanged || previousPlan !== state.plan) &&
    state.log.running &&
    state.timer.until != null
  ) {
    const limit = boundary(layout.blocks, t).until;
    state.timer.until = availability.uncertain ? Math.min(state.timer.until, limit) : limit;
  }
  previousPlan = state.plan;
  previousHolds = availability.holds;
  previousUncertain = availability.uncertain;
  if (calendarChanged || confidenceChanged) day.update();
  const transition = elapsed ?? advance(state, t);
  if (transition) {
    if (transition === 'interrupted') notify('Focus paused at the next block.');
    if (transition === 'ready') notify('Break window ended. Start when ready.');
    updateReview();
    persist();
  }
  const windowNow = boundary(layout.blocks, minute);
  const leg = passage(layout.blocks, t);
  const scheduled = layout.blocks[leg.index];
  day.updateClock(minute, leg.index);
  life.tick(!!redraw || calendarChanged || confidenceChanged);
  pickup.sync();
  const next =
    scheduled?.project && scheduled.project !== state.active
      ? state.projects.find((p) => p.id === scheduled.project)
      : undefined;
  const cue = state.hidden
    ? '<strong>Time hidden</strong><button data-do="hide">Show time</button>'
    : availability.uncertain
      ? '<strong>Calendar unverified</strong>'
      : next?.steps[next.current].waiting && !state.closed
        ? `<button data-do="resumeHeld" data-project="${escape(next.id)}">${state.log.running ? 'Stop timer & resume' : 'Resume'} held · ${escape(projectLabel(next))} ${icon('right')}</button>`
        : '';
  if (cue !== lastCue) {
    byId('timeText').innerHTML = cue;
    lastCue = cue;
  }
  const speedButton = byId('speed');
  speedButton.hidden = !app.sample || state.hidden;
  if (speedButton.classList.contains('fast') !== fast || !speedButton.textContent) {
    speedButton.classList.toggle('fast', fast);
    speedButton.title = fast ? 'Return to normal speed' : 'Run the sample at one minute per second';
    speedButton.setAttribute('aria-label', fast ? 'Normal speed' : 'Fast-forward sample');
    speedButton.innerHTML = icon(fast ? 'pause' : 'speed') +
      `<span>${fast ? 'Normal<span> speed</span>' : 'Fast<span>-forward</span>'}</span><kbd>F</kbd>`;
  }
  const active = project();
  const item = active.steps[active.current];
  if (item.done && !state.closed) showHandover(minute, scheduled, next);
  const booked = byId('bookedWork');
  booked.hidden = !next || state.hidden || !!state.closed || !!item.done || availability.uncertain ||
    !!next.steps[next.current].done || !!next.steps[next.current].waiting;
  if (next && !booked.hidden) {
    const label = `Scheduled: ${projectLabel(next)} · ${state.log.running || state.timer.left != null ? 'End round & switch' : 'Switch'}`;
    if (booked.textContent !== label) booked.textContent = label;
    booked.dataset.project = next.id;
  }
  const { phase, readout } = timer.draw(t, windowNow.until, !!(item.done || item.waiting), !!life.active);
  const owner = projectLabel(active);
  byId('watch').textContent = `${readout}  /  ${owner}`;
  const status = byId('focusStatus');
  status.hidden = !state.log.running;
  if (!status.hidden) {
    const name = byId('focusOwner');
    if (name.textContent !== owner) name.textContent = owner;
    byId('focusTime').textContent = readout;
  }
  world.update(active, layout.blocks, t, leg, phase, redraw ? score : undefined);
  map.update(
    layout.blocks,
    t,
    leg,
    active,
    availability.uncertain,
    state.hidden ? undefined : state.savePoint?.at,
  );
  if (redraw || transition) showPoint();
  rest.update(layout.blocks, t);
  duty.update(active, layout.blocks, minute, availability.uncertain, fast);
  if (app.sample && t >= 1439) {
    alarm = window.setTimeout(tick, 60000);
    return;
  }
  const minuteMs = fast ? 1000 : 60000;
  const deadline = finishAt(state);
  let interval = (1 - (t % 1)) * minuteMs;
  if (deadline != null)
    interval = Math.min(interval, (deadline - t) * minuteMs, state.hidden ? Infinity : fast ? 100 : 1000);
  alarm = window.setTimeout(tick, Math.max(16, interval + 2));
}
function refresh() {
  deskTree = undefined;
  score = dayScore(state);
  const p = project(),
    s = current();
  showTaskUpdate(s, state.hidden);
  if (contextView?.owner !== p || contextView.day !== state.day) {
    projectNotes.open = false;
    contextView = { owner: p, day: state.day, sync: bindContext(projectNotes, p, state.day, persist) };
  } else contextView.sync();
  byId('source').hidden = !(s.trace || p.trace);
  byId('taskRoadmap').dataset.ref = s.id;
  reviewNotice(app);
  document.body.classList.toggle('no-clock', state.hidden);
  shortcutHints();
  document.body.classList.toggle('wrapped', !!state.closed);
  byId('reviewLabel').textContent = state.closed ? 'Review brief' : 'Wrap up';
  byId('recap').hidden = !state.closed;
  if (state.closed) showBrief(state, life.data);
  updateReview();
  if (state.closed || state.duty || lastDone?.next !== s) byId('checkpoint').hidden = true;
  byId('dayName').textContent = app.sample ? 'Sample day' : saving ? 'My day · saved' : 'My day · tab only';
  const trail = projectLabel(p);
  byId('project').title = trail;
  byId('project').innerHTML = `${icon('page')}<span>${escape(trail)}</span>${icon('down')}`;
  const back = byId('back');
  const recent = state.history
    .map((id) => state.projects.find((q) => q.id === id))
    .find((q) => q && !q.steps[q.current].done && !q.steps[q.current].waiting);
  back.hidden = !recent;
  back.dataset.id = recent?.id;
  if (recent) back.innerHTML = `${icon('undo')}<span class="stop-switch">End round &amp; return to </span>${escape(projectLabel(recent))}`;
  if (s !== visibleStep) {
    if (scratch.classList.contains('wide')) setDraftSize(false);
    if (visibleStep) projectNotes.open = false;
    visibleStep = s;
    note.value = s.text;
    note.setSelectionRange(...s.selection);
    note.scrollTop = s.scroll;
  } else if (s.text !== note.value) note.value = s.text;
  inbox.count();
  duty.controls();
  work.draw(p);
  writeCue();
  tick(true);
  fitNote();
  persist();
}
function toggleTimer() {
  leavePreview();
  const running = state.log.running;
  tick();
  // A click on Pause delivered just after the deadline isn't a second
  // command to dismiss the break or restart a calendar-paused round.
  if (running && !state.log.running) return;
  if (state.closed) {
    reopenDay();
    return;
  }
  if (state.timer.rest) {
    endRest(state);
    refresh();
    return;
  }
  if (current().waiting || current().done) return;
  const t = now();
  if (state.log.running) {
    pauseRound(state, t);
    refresh();
    return;
  }
  if (life.active) return life.switchToFocus(() => {
    closePanel();
    toggleTimer();
  });
  const windowNow = boundary(layout.blocks, t);
  if (windowNow.until <= t) {
    sheet(
      windowNow.label === 'Outside work hours' ? windowNow.label : 'Calendar hold',
      (choose) => `<p>${escape(windowNow.label)} · ${escape(windowNow.detail)}</p>
      <div class="form-actions">${choose(
        'Keep writing',
        () => {
          closePanel();
          focusNote();
        },
        'soft',
      )}${choose(state.timer.left == null ? 'Start anyway' : 'Resume anyway', () => {
        closePanel();
        startRound(state, now());
        refresh();
      })}</div>`,
    );
    return;
  }
  startRound(state, t, windowNow.until);
  refresh();
}
function stopTimer() {
  Effort.stop(state.log, state.day, now(), 'stop');
  resetRound(state);
  refresh();
}
function takeBreak() {
  tick();
  if (state.closed || state.timer.rest) return;
  beginRest(state, now());
  refresh();
}
function extendBreak() {
  const interval = state.timer.rest;
  tick();
  if (!interval || interval !== state.timer.rest) return;
  interval.end++;
  refresh();
}
function skipRest() {
  if (!state.timer.rest) return;
  endRest(state);
  refresh();
}
function reopenDay() {
  state.closed = false;
  refresh();
  workspace.scrollTop = 0;
  if (!panel.dataset.view) action.focus({ preventScroll: true });
}
let checkpointTimer = 0;
function celebrate(item: Step, starter: boolean) {
  const badge = byId('checkpoint');
  clearTimeout(checkpointTimer);
  // The ending is the reward. A second plaque obscures the first beat,
  // especially on a shallow phone canvas.
  if (world.playingEnding || (!starter && score.won && item.rank !== undefined)) {
    badge.hidden = true;
    return;
  }
  badge.querySelector('strong')!.textContent = starter
    ? 'Starter done'
    : score.won
      ? 'Extra complete'
      : 'Checkpoint';
  badge.querySelector('span')!.textContent = starter ? item.hint : stepName(item);
  for (const animation of badge.getAnimations({ subtree: true })) animation.currentTime = 0;
  badge.hidden = false;
  checkpointTimer = window.setTimeout(() => {
    badge.hidden = true;
  }, 2100);
}
// A click should preserve an editor's return point before the button gets focus.
byId('actions').onmousedown = (event) => {
  if ((event.target as Element).closest('[data-do=discover]') && document.activeElement?.matches('textarea, input'))
    event.preventDefault();
};

function discover(target: Target = { project: project(), step: current() }) {
  if (state.closed) return;
  const expanded = document.body.classList.contains('cinema');
  world.leave();
  const scroll = workspace.scrollTop;
  const origin = document.activeElement;
  const wide = scratch.classList.contains('wide');
  const update = context.open, notes = projectNotes.open;
  function restore() {
    setDraftSize(wide);
    fitNote();
    context.open = update;
    projectNotes.open = notes;
    workspace.scrollTop = scroll;
    if (expanded) world.expanded();
    else if (origin === note) focusNote();
    else {
      const focus = origin instanceof HTMLElement && workspace.contains(origin) && origin.getClientRects().length
        ? origin : action;
      focus.focus({ preventScroll: true });
    }
  }
  const running = !!state.log.running;
  work.discover(target, (next) => {
    heldViews.set(target.step, restore);
    lastDone = finishReceipt = undefined;
    if (next) {
      lastHold = {
        target, next, day: state.day, previous: next.project.steps[next.project.current],
        history: state.history, remaining: state.timer.left,
      };
      switchTo(app, next);
    } else {
      refresh();
      focusWorkspace();
    }
    world.blocked(target.step, current(), running);
  }, expanded ? () => {
    closePanel(false);
    restore();
  } : undefined);
}
function finishStep() {
  // The task under a clean blocker or task editor is about to change.
  // A dirty form has already stopped this action at the command boundary.
  closePanel(false);
  const owner = project(), item = current(), t = now();
  const result = complete(state, owner, t);
  if (!result) return;
  const receipt: Completion = { owner, item, next: current(), kind: result };
  finishReceipt = undefined;
  lastDone = receipt;
  if (result !== 'starter') {
    world.victory();
    note.blur();
  }
  // A Main task is already a deliberate choice. Never pick an extra, cross
  // a fixed booking, release time or close a project on the user's behalf.
  let next: Target | undefined;
  if (owner.awaitingNext && !life.active && !state.timer.rest) {
    const order = dayScore(state);
    if (order.first) {
      const plan = afterProject(state, layout.blocks, Math.floor(t), order, availability.uncertain);
      if (plan.kind === 'ready' && plan.target.step === order.first.step) next = plan.target;
    }
  }
  if (next) {
    receipt.next = next.step;
    receipt.previous = next.project.steps[next.project.current];
    receipt.remaining = state.timer.left;
    receipt.history = state.history;
    switchTo(app, next);
  } else {
    refresh();
    if (result !== 'starter') {
      workspace.scrollTop = 0;
      action.focus({ preventScroll: true });
    }
  }
  celebrate(item, result === 'starter');
}

function finishProject() {
  const owner = lastDone?.owner ?? project();
  if (!owner.awaitingNext || state.closed || state.duty || state.regroup || state.timer.rest) return;
  tick();
  const minute = Math.floor(now());
  const before = state.plan;
  const blocks = layout.blocks;
  const plan = afterProject(state, blocks, minute, score, availability.uncertain, owner.id);
  const shift = plan.kind === 'ready' ? plan.move : undefined;
  const booked = before.items.some(b => b.kind === 'work' && b.project === owner.id && b.end > minute) ||
    blocks.some(b => b.kind === 'work' && b.project === owner.id && b.end > minute);
  const children = state.projects.some(child => child.parentId === owner.id && !finished(child));
  const finish = (moved?: ReturnType<typeof moveOnFinish>) => {
    tick();
    if (!owner.awaitingNext || state.closed || state.duty || state.regroup || state.timer.rest) return;
    if (state.log.running) {
      closePanel();
      notify('Focus is running. Finish the project from Projects when you’re ready.');
      return;
    }
    if (before !== state.plan || layout.blocks !== blocks || minute !== Math.floor(now()) || (moved && availability.uncertain)) {
      finishProject();
      notify('The plan changed. Check the times again.');
      return;
    }
    const after = booked ? release(before, blocks, owner.id, minute, moved) : before;
    delete owner.awaitingNext;
    state.plan = after;
    finishReceipt = {
      owner, day: state.day, before, after, moved, next: current(),
      remaining: owner === project() ? state.timer.left : undefined,
    };
    if (owner === project()) resetRound(state);
    closePanel(false);
    refresh();
    workspace.scrollTop = 0;
    action.focus({ preventScroll: true });
  };
  sheet(`Finish ${projectLabel(owner)}?`, choose => `
    <p>${owner.steps.length === 1 ? 'The task is done.' : `All ${owner.steps.length} tasks are done.`}${children ? ' Subprojects stay open.' : ''}</p>
    ${booked ? '<p>Free the remaining time booked for this project.</p>' : ''}
    <p>${owner === project() ? 'No other task will open.' : `Keep ${escape(projectLabel(project()))} on the Desk.`} The timer stays off.</p>
    <div class="form-actions">${choose(shift ? 'Finish · keep other bookings' : 'Finish project', () => finish(), 'primary')}
      ${shift ? choose(`Finish &amp; move ${escape(projectLabel(shift.target.project))} ${state.hidden ? 'earlier' : `from ${clock(shift.from)} · ${shift.minutes} min now${shift.left ? `, ${shift.left} min later` : ''}`}`, () => finish(shift)) : ''}
    </div>`);
}
function shrink() {
  closePanel(false);
  const s = current();
  if (state.closed || s.done || s.waiting) return;
  if (s.starter === 'done') return work.editStarter(s);
  if (s.starter === 'active') delete s.starter;
  else if (!startSmall(project())) return work.editStarter(s);
  refresh();
  action.focus({ preventScroll: true });
}
function editCurrent() {
  const s = current();
  if (s.starter === 'active') work.editStarter(s);
  else work.edit(project(), s);
}
function setDraftSize(expanded: boolean) {
  scratch.classList.toggle('wide', expanded);
  const button = scratch.querySelector('button')!;
  button.textContent = expanded ? 'Collapse' : 'Expand';
  button.setAttribute('aria-expanded', String(expanded));
  button.setAttribute('aria-label', expanded ? 'Collapse writing space' : 'Expand writing space');
}
function widen() {
  setDraftSize(!scratch.classList.contains('wide'));
  fitNote();
  focusNote();
  // A wrapped line (or a backwards selection) can be anywhere in the
  // collapsed viewport. Measure its active end only when a resize clips text.
  if (note.scrollHeight <= note.clientHeight) return;
  const at = note.selectionDirection === 'backward' ? note.selectionStart : note.selectionEnd;
  if (at === note.value.length) note.scrollTop = note.scrollHeight;
  else {
    const mirror = document.createElement('div');
    const style = getComputedStyle(note);
    mirror.style.cssText = `position:absolute;visibility:hidden;white-space:pre-wrap;overflow-wrap:anywhere;width:${note.clientWidth}px`;
    mirror.style.font = style.font;
    mirror.style.lineHeight = style.lineHeight;
    mirror.style.padding = style.padding;
    const caret = document.createElement('span');
    caret.textContent = '\u200b';
    mirror.append(note.value.slice(0, at), caret, note.value.slice(at));
    scratch.append(mirror);
    const y = caret.offsetTop;
    mirror.remove();
    const height = parseFloat(style.lineHeight);
    if (y < note.scrollTop || y + height > note.scrollTop + note.clientHeight)
      note.scrollTop = y - (note.clientHeight - height) / 2;
  }
  rememberCaret();
}
function hideClock() {
  if (fast) speed();
  state.hidden = !state.hidden;
  if (panel.dataset.view === 'preferences') byId<HTMLInputElement>('pref-hidden').checked = state.hidden;
  refresh();
  if (!state.hidden) map.step(0);
}

// The transport and world shortcuts are still live while the dock is open.
function saveAppearance() {
  if (panel.dataset.view === 'preferences') {
    world.selection();
    byId<HTMLInputElement>('pref-still').checked = state.still;
    byId<HTMLInputElement>('pref-quiet').checked = !!state.quiet;
  }
  persist();
}
function settings() {
  world.leave();
  const tickbox = (key: string, label: string, on: boolean) =>
    `<label class="tick">${label}<input type="checkbox" id="pref-${key}" name="${key}" ${on ? 'checked' : ''}></label>`;
  const form = sheet(
    'Preferences',
    (choose) => `
    <div class="pref-title"><h3>Today’s world</h3><span>Changes apply instantly</span></div>
    <button type="button" id="worldSelect"><strong id="worldSelectLabel"></strong><span>${worldNames.length} worlds ${icon('down')}</span></button>
    <p id="worldKey" class="subnote"></p>
    <div id="worldPolicy" role="status"></div>
    <div class="world-actions"><button id="pinWorld" type="button">Keep this world</button><button id="restoreDaily" type="button">Rotate daily</button></div>
    <h3>Display &amp; keys</h3>
    <div class="toggles">
      ${tickbox('still', 'Pause animation', state.still)}
      ${tickbox('quiet', 'Pause animation during focus', !!state.quiet)}
      ${tickbox('blockers', 'Show artwork and short scenes on hold', !state.noBlockerScenes)}
      ${tickbox('tea', 'Tea after finishing a personal task', !state.noTea)}
      ${tickbox('hidden', 'Hide countdown and timeline', state.hidden)}
      ${tickbox('nokeys', 'Disable single-key shortcuts', state.noKeys)}
    </div>
    <p class="subnote">Ctrl/Cmd+K searches commands. Alt+I captures a thought. Alt+/ flips between Bearing and Roadmap. All work with single keys off.</p>
    ${bindingFields(state.dutyKeys)}
    <div class="sheet-links">${choose(`SOC pickup cues${pickup.enabled ? ' · connected' : ''}`, pickup.show)}</div>
    <h3>Privacy &amp; storage</h3><p><span id="storageStatus">${app.sample ? 'Sample day · this tab only.' : saving ? 'Saved on this browser, not encrypted.' : tabOnly}</span> ${life.connected ? 'Inbox and personal tasks are shared with Roadmap. ' : ''}No activity monitoring.</p>
    ${app.sample ? '' : choose(saving ? 'Remove saved copy' : saveLocally, storage, 'soft storage-choice')}
    <div class="sheet-links">${choose('Commands', palette)}${choose('Choose day', modes)}</div>`,
    undefined,
    'preferences',
  );
  world.bindPicker(form);
  for (const key of ['still', 'quiet'] as const) {
    const box = byId<HTMLInputElement>('pref-' + key);
    box.onchange = () => {
      state[key] = box.checked;
      tick();
      persist();
    };
  }
  const blockers = byId<HTMLInputElement>('pref-blockers');
  blockers.onchange = () => {
    state.noBlockerScenes = !blockers.checked;
    persist();
  };
  const tea = byId<HTMLInputElement>('pref-tea');
  tea.onchange = () => {
    state.noTea = !tea.checked;
    persist();
  };
  byId('pref-hidden').onchange = hideClock;
  const keys = byId<HTMLInputElement>('pref-nokeys');
  keys.onchange = () => {
    state.noKeys = keys.checked;
    refresh();
  };
  setupBindings(form, (bindings) => {
    state.dutyKeys = bindings;
    duty.controls();
    persist();
  });
}
function storage() {
  sheet(
    saving ? 'Remove saved copy?' : 'Keep work here?',
    (choose) =>
      `<p>${saving ? 'All private work remains in this tab until you close or reload it. This does not delete shared library items.' : 'This saves drafts, inbox, times and preferences to this browser in plain text. Unsubmitted forms and quick captures do not survive reload. Use only approved, non-sensitive material.'}</p><div class="form-actions">${choose(
        saving ? 'Delete browser copy' : 'Save locally',
        () => {
          if (saving) {
            try {
              if (localStorage.getItem(storageKey) !== savedCopy) {
                error('The saved copy changed. Reload before deleting it.');
                return;
              }
              localStorage.removeItem(storageKey);
              savedCopy = null;
            } catch {
              error('Cannot remove the saved copy from this browser.');
              return;
            }
          }
          if (!saving) {
            try {
              if (localStorage.getItem(storageKey) !== savedCopy) {
                error(
                  'Another tab changed saved work. Keep this tab open and reload the saved copy separately.',
                );
                return;
              }
            } catch {
              error('Browser storage is unavailable.');
              return;
            }
          }
          saving = !saving;
          closePanel();
          refresh();
        },
        'primary',
      )}</div>`,
  );
}
function inheritWorld(target: Workspace) {
  target.dutyKeys = state.dutyKeys;
  target.noBlockerScenes = state.noBlockerScenes;
  target.noTea = state.noTea;
  target.fixedWorld = state.fixedWorld;
  target.world = target.day === today ? state.world : (state.fixedWorld ?? dailyWorld(target.day));
}
function personalInbox() {
  if (!personal) {
    const project = newProject('Inbox review', undefined, 'Choose a first task.');
    project.steps[0].finish = 'Open Upcoming to choose one thing or keep the time free.';
    personal = fresh(dateKey(new Date()), project, 540, 1020);
    inheritWorld(personal);
    personal.still = state.still;
    personal.noKeys = state.noKeys;
  }
  enter(personal, true);
}
function enter(target: Workspace, connecting = false) {
  availability.reset();
  if (!connecting) {
    inbox.disconnect();
    life.reset();
  }
  world.leave();
  Effort.stop(state.log, state.day, now(), 'switch');
  resetRound(state);
  persist();
  if (app.sample) {
    practiceTime = now();
    fast = false;
  }
  state = target;
  // During a local API grant the bridge is still installing its token.
  if (life.connected) inbox.disconnect();
  inbox.changeScope();
  baseline = performance.now();
  if (!app.sample && state.day !== dateKey(new Date())) nextDay(state, dateKey(new Date()));
  openDesk();
}
// A committed day change lands on the task, not the menu button that
// opened setup. Otherwise the first Space opens the day picker again.
function openDesk() {
  closePanel(false);
  day.reset();
  refresh();
  map.step(0);
  workspace.scrollTop = 0;
  (state.closed ? byId('briefTitle') : action).focus({ preventScroll: true });
}
function newDay() {
  sheet(
    'Start my day',
    () => `${projectInputs()}
    <div class="inline">${field('From', 'start', '09:00', 'type="time" required')}${field('Until', 'end', '17:00', 'type="time" required')}</div>
    <label class="tick"><input type="checkbox" name="main" checked>Make the first task main work today</label>
    <label class="tick"><input type="checkbox" name="save">Keep on this browser (plain text)</label>
    <small>Unsubmitted forms and quick captures only stay open in this tab until reload.</small>
    <p class="subtle">Off: this tab only. Use non-sensitive material.</p>
    <div class="form-actions">${submit('Start my day')}</div>
    <p class="subtle">Day plan <kbd>G</kbd> books work. Connect Google Calendar there for read-only busy times.</p>`,
    (data) => {
      const day = dateKey(new Date());
      const p = readProject(data, day);
      if (!p) return;
      const start = minutes(text(data, 'start')),
        end = minutes(text(data, 'end'));
      if (end - start < 15) {
        invalid(panel.querySelector<HTMLInputElement>('[name=end]')!, 'Choose at least 15 minutes within the same day.');
        return;
      }
      if (data.has('main')) p.steps[0].rank = 1;
      personal = fresh(day, p, start, end);
      inheritWorld(personal);
      personal.quiet = state.quiet;
      personal.pace = state.pace;
      const { short, long, every } = state.timer;
      Object.assign(personal.timer, { short, long, every });
      personal.noKeys = state.noKeys;
      personal.still = state.still;
      personal.hidden = state.hidden;
      saving = data.has('save');
      enter(personal);
    },
    'setup',
  );
  returnOnCancel(modes);
}
// Keep one detached practice day, not a copy of the live or personal day.
// A write to the replacement retires the receipt rather than erasing new work.
function forgetReset() {
  if (!undoSample) return;
  undoSample = undefined;
  const receipt = byId('receipt');
  if (receipt.querySelector('.undo-sample')) {
    receipt.replaceChildren();
    showReceipt();
  }
}
byId('thought').addEventListener('input', forgetReset);
function openSample(day: Workspace, at: number) {
  state = practice = day;
  inbox.changeScope();
  practiceTime = at;
  baseline = performance.now();
  fast = false;
  openDesk();
}
function resetSample() {
  const previous = practice, at = now();
  advance(previous, at);
  pauseRound(previous, at, 'switch');
  const draft = inbox.reset();
  const restore = undoSample ?? (() => {
    openSample(previous, at);
    inbox.reset(draft);
    notify('Sample restored.');
  });
  const next = sample(dateKey(new Date()));
  inheritWorld(next);
  next.still = previous.still;
  next.quiet = previous.quiet;
  next.noKeys = previous.noKeys;
  next.hidden = previous.hidden;
  lastDone = finishReceipt = undefined;
  openSample(next, morning);
  undoSample = restore;
  const receipt = byId('receipt');
  receipt.hidden = false;
  receipt.innerHTML = `<span role="status">Sample reset · 09:25</span>
    <button class="revert undo-sample" aria-keyshortcuts="Control+z Meta+z">Undo reset</button>`;
  receipt.querySelector('button')!.onclick = () => {
    if (!keepEdit()) undoSample?.();
  };
}
function modes() {
  sheet(
    app.sample ? 'Sample day' : 'My day',
    (
      choose,
    ) => `<p>${app.sample ? 'Fictional work and a practice clock, starting at 09:25. Changes last until reload.' : 'Private schedule on your local clock. Switching to the sample stops live reads in this tab.'}</p>
    ${choose(
      `<strong>${app.sample ? (personal ? 'Return to my day' : 'Start my own day') : 'Explore the sample'}</strong><small>${app.sample ? 'Real local time · your own projects' : 'Practice with a clock you can speed up'}</small>`,
      () => {
        if (!app.sample) {
          if (inbox.canDisconnect()) enter(practice);
        } else if (personal) enter(personal);
        else newDay();
      },
      'feature',
    )}
    ${
      app.sample
        ? choose(
            '<strong>Reset sample</strong><small>Clear sample edits and restart at 09:25. Undo on Desk before making changes.</small>',
            resetSample,
            'feature',
          )
        : ''
    }
    <div class="form-actions">${choose('Preferences', settings)}${choose('Edit day plan', day.show)}</div>`,
  );
}

function commands(includeProjects = false): Command[] {
  const entries: Command[] = [
    { label: 'Capture to inbox', key: 'c', run: app.capture, words: 'park idea request alt+i', keepsEdit: true },
    { label: 'Desk', words: 'home workspace', run: () => byId('sections').querySelector<HTMLButtonElement>('[data-section=desk]')!.click(), keepsEdit: true },
    { label: 'Inbox', key: 'i', run: controls.inbox },
    { label: 'Upcoming', key: 'Shift+U', run: controls.upcoming, words: 'personal reminder later repeats small tasks blocks' },
    { label: 'Weekly review', key: 'Shift+W', run: controls.weekly, words: 'personal reflection' },
    ...(!document.documentElement.classList.contains('standalone') ?
      [{ label: 'Switch to Roadmap', key: 'Alt+/', run: switchApp, keepsEdit: true, words: 'flip projects week' }] : []),
    { label: 'SOC pickup cues', run: pickup.show, words: 'self claim signal case suggestion adapter' },
    { label: 'Task review', run: controls.triage, words: 'weekly monthly matrix Eisenhower swipe' },
    { label: 'Follow-ups due', run: controls.checks, words: 'blocked waiting check back' },
    { label: 'Archived tasks', run: controls.archived, words: 'restore undo' },
    { label: 'Personal library', run: life.connect, words: 'roadmap share connect' },
    ...(!life.connected ? [{ label: 'Connect local API', run: inbox.setup, words: 'task intake source agent LLM' }] : []),
    { label: 'Projects', key: 'p', run: controls.projects, words: 'switch work tasks' },
    { label: 'Toggle navigation', key: '[', run: toggleSections, words: 'sidebar menu', keepsEdit: true },
    {
      label: 'Task board',
      key: 'Shift+B',
      run: controls.board,
      words: 'all tasks export json held completed search edit move',
    },
    {
      label: 'Work atlas',
      key: 'Shift+M',
      run: controls.atlas,
      words: 'map open projects overview roadmap remaining universe',
    },
    { label: 'New project', key: 'n', run: controls.newProject, words: 'new work project subproject child' },
    { label: 'Day plan', key: 'g', run: controls.plan, words: 'schedule work calendar meeting busy' },
    {
      label: state.closed ? 'Review brief' : 'Wrap up',
      key: 'w',
      run: controls.close,
      words: 'wrap up review reflection effort',
    },
    { label: 'Preferences', key: ',', run: controls.settings, words: 'settings keyboard shortcuts help motion' },
    { label: 'Pomodoro settings', key: 'u', run: controls.pace, words: 'focus timer length rest rounds' },
    {
      label: 'Project tasks',
      key: 'm',
      run: controls.route,
      words: 'path order settings rename move parent',
    },
    {
      label: 'Google Calendar',
      run: availability.show,
      words: 'gcal connect sync availability busy meetings',
    },
    {
      label: 'Start incident response',
      key: chord(state.dutyKeys, 'incident'),
      keepsEdit: true,
      run: () => duty.run('incident'),
      words: 'interrupt park',
    },
    {
      label: 'Handle a SOC item',
      key: chord(state.dutyKeys, 'queue'),
      keepsEdit: true,
      run: () => duty.run('queue'),
      words: 'respond interrupt',
    },
  ];
  if (!state.closed)
    entries.push({
      label: state.onQueue ? 'Leave SOC cover' : 'Join SOC cover',
      key: chord(state.dutyKeys, 'coverage'),
      run: () => duty.run('coverage'),
      keepsEdit: true,
      words: 'queue shift',
    });
  // Never present a hidden desk action as if it applied to a highlighted card.
  if (includeProjects && panel.dataset.view) {
    const local: Command[] = [];
    const add = panel.querySelector<HTMLButtonElement>('#workPreview .add-task, .board-add, [data-add-task], .dispatch.open .add-task');
    const edit = panel.querySelector<HTMLButtonElement>('#workPreview .edit-route, .ticket .waypoint.picked');
    const task = panel.querySelector<HTMLElement>('.task-choice[aria-expanded=true] span, .ticket .waypoint.picked span');
    const path = panel.querySelector<HTMLButtonElement>('.work-entry.picked, #atlasProject [data-path]');
    if (path && !path.disabled) {
      const title = path.title || panel.querySelector('#atlasProject h3')?.textContent;
      local.push({ label: `Inspect tasks: ${title}`, run: () => path.click() });
    }
    if (add && !add.disabled) local.push({
      label: add.getAttribute('aria-label') ?? 'Add task to selected project', key: 'a', run: () => add.click(),
    });
    if (edit?.offsetWidth && task) local.push({ label: `Edit task: ${task.textContent}`, key: 'r', run: () => edit.click() });
    if (panel.dataset.view === 'work' && !state.closed && !current().waiting && !current().done)
      local.push({ label: `Return to Desk draft: ${project().title}`, key: 'e', run: () => {
        closePanel(false);
        focusNote();
      } });
    if (!state.closed) entries.push({ label: 'Main work', key: '!', run: controls.priorities });
    if (state.log.running)
      entries.push({ label: 'Pause focus', run: controls.pauseFocus, keepsEdit: true, words: 'stop timer' });
    const tree = (deskTree ??= projectTree(state.projects));
    for (const p of tree.ordered)
      entries.push({ label: `Inspect project: ${tree.title(p)}`, run: () => work.browse(p) });
    return local.concat(entries.filter((cmd) => cmd.key !== 'm' && (cmd.key !== 'n' || !state.closed)));
  }
  if (panel.dataset.view === 'review') return entries;
  const next = current().done ? nextAfterFinish : score.first;
  const endsRound = !!state.log.running || state.timer.left != null;
  if (!state.closed) {
    entries.push({
      label: 'Main work',
      key: '!',
      run: controls.priorities,
      words: 'choose goals priorities order today extras',
    });
    if (!panel.dataset.view) {
      entries.push({ label: 'Choose a task', run: controls.pick, words: 'switch work open resume' });
      if (includeProjects) {
        const prior = byId('previousTask');
        const receipt = byId('receipt');
        const undo = receipt.querySelector<HTMLButtonElement>('.revert');
        const back = byId('back');
        if (!receipt.hidden && undo)
          entries.push({ label: `${undo.textContent} · ${receipt.querySelector('span')!.textContent}`, run: () => undo.click() });
        if (!prior.hidden)
          entries.push({ label: `Previous task: ${prior.title}`, run: () => prior.click() });
        if (!back.hidden)
          entries.push({ label: `Return to previous project: ${back.querySelector('span:last-child')!.textContent}`, run: controls.back, words: 'last work' });
      }
      const owner = lastDone?.owner ?? project();
      if (owner.awaitingNext)
        entries.push({ label: `Finish project: ${projectLabel(owner)}`, run: finishProject, words: 'complete close project' });
    }
    if (!panel.dataset.view && !current().done && next && next.step !== current())
      entries.push({
        label: `${endsRound && next.project.id !== state.active ? 'End round · ' : ''}${next.step.rank === undefined ? 'Open' : 'Next main'}: ${projectLabel(next.project)}`,
        key: 'j',
        words: 'switch to',
        run: controls.mainNext,
      });
    entries.push({
      label: 'Task update · current state and next',
      key: ';',
      run: editContext,
      words: 'last task update context now next priority',
    });
    entries.push({
      label: 'Project notes',
      run: () => editContext(projectNotes),
      words: 'daily context current state next earlier history',
    });
    if (!byId('resumePoint').hidden)
      entries.push({ label: 'Return to save point', run: resumePoint, words: 'resume parked work' });
    const task = current();
    const starter = task.starter === 'active';
    if (!task.done) {
      entries.push(
        {
          label: task.waiting ? 'Resume held task' : 'Write in the draft',
          key: 'e',
          run: task.waiting ? controls.resumeStep : focusNote,
        },
        { label: starter ? 'Edit starter' : 'Edit task', key: 'r', run: editCurrent },
      );
      if (!task.waiting)
        entries.push(
          { label: starter ? 'Back to task' : 'Smaller step', key: 's', run: shrink, words: 'starter stuck' },
          { label: starter ? 'Finish starter' : 'Finish task', key: 'x', run: finishStep, words: 'done' },
        );
    }
    entries.push(
      {
        label: 'Add task to a project',
        key: 'a',
        run: () => work.edit(project()),
        words: 'step subtask follow-up subproject file',
      },
      {
        label: task.done ? 'What’s next?' : task.waiting ? 'Edit hold or resume' : 'Blocked? Put on hold or ask for help',
        key: 'q',
        run: controls.discover,
        words: 'question unknown new direction discovery branch',
      },
    );
  }
  if (state.closed || state.timer.rest || (!current().done && !current().waiting))
    entries.push({
      label: state.closed ? 'Reopen day' : state.timer.rest ? 'End break' : state.log.running
        ? 'Pause focus' : state.timer.left != null ? 'Resume focus' : 'Start focus',
      key: 'space',
      run: state.timer.rest
        ? skipRest
        : state.log.running
          ? () => {
              if (state.log.running) toggleTimer();
            }
          : toggleTimer,
      words: 'start stop',
    });
  if (!state.closed) entries.push({
    label: state.timer.rest ? 'End break' : 'Take a break',
    key: 'b',
    run: state.timer.rest ? skipRest : takeBreak,
  });
  entries.push(
    { label: 'Whole day / now and next', key: 'o', run: map.toggleDay, words: 'overview timeline' },
    { label: 'Look earlier', key: 'h', run: () => map.step(-1) },
    { label: 'Look later', key: 'l', run: () => map.step(1) },
    { label: 'Return to now', key: '0', run: () => map.step(0) },
    { label: state.hidden ? 'Show live time' : 'Hide live time', key: 'z', run: hideClock, words: 'quiet' },
    ...worldCommands,
    { label: 'Next world', key: 't', run: world.cycle },
    { label: 'Pause or resume animation', key: 'v', run: world.toggleMotion },
    { label: 'Expand or restore world', key: 'd', run: world.expanded },
    { label: app.sample ? (personal ? 'Return to my day' : 'Start my own day') : 'Sample day', run: modes },
  );
  if (cartridgeWorld && (!score.won || world.hasWad()))
    entries.push({
      label: world.hasWad() ? 'Eject WAD' : 'Load your own WAD',
      run: world.loadWad,
      words: 'doom game data',
    });
  if (app.sample && !state.hidden)
    entries.push({ label: fast ? 'Normal speed' : 'Fast-forward', key: 'f', run: speed });
  if (includeProjects) {
    const tree = (deskTree ??= projectTree(state.projects));
    const prefix = endsRound ? 'End round & ' : '';
    for (const p of tree.ordered) {
      if (p.id === state.active || finished(p) || next?.step === p.steps[p.current]) continue;
      const held = p.steps[p.current].waiting;
      const verb = held ? 'Resume held task in' : 'Switch to';
      entries.push({ label: `${prefix}${prefix ? verb.toLowerCase() : verb} ${tree.title(p)}`, run: () => jump(p.id) });
    }
  }
  return entries;
}
// A quick tool over a work page returns to that page; don't keep a detached
// copy of a task list which could go stale while the tool is open.
function utility(view: string, open: () => void) {
  return () => {
    if (panel.dataset.view === view) {
      dismissPanel();
      return;
    }
    const origin = panel.dataset.view;
    const back = origin === 'work' ? position('work').resume?.()
      : origin === 'board' ? controls.board
      : origin === 'atlas' ? openAtlas
      : origin === 'plan' ? day.show
      : origin === 'inbox' ? (life.connected ? life.inbox : inbox.resume)
      : origin === 'upcoming' ? life.resume
      : origin === 'weekly' ? life.weekly
      : origin === 'review' ? controls.close
      : origin === 'priorities' && panel.querySelector('.planning') ? controls.priorities
      : undefined;
    open();
    if (back) returnOnCancel(back);
  };
}
function openAtlas(initial?: string) {
  const back = () => openAtlas();
  atlas(app,
    (p, step) => work.browse(p, step, back),
    (p) => {
      work.edit(p, undefined, false, back);
      returnOnCancel(back, 'Atlas');
    },
    initial,
  );
}
const controls: Record<string, () => void> = {
  desk: () => {
    closePanel(false);
    focusWorkspace();
  },
  overview: map.toggleDay,
  previous: () => map.step(-1),
  next: () => map.step(1),
  home: () => map.step(0),
  capture: app.capture,
  cancelCapture: inbox.cancel,
  projects: togglePanel('work', work.browse),
  board: togglePanel('board', () => taskBoard(app, reopenDay, (completed) => {
    lastDone = undefined;
    finishReceipt = undefined;
    byId('checkpoint').hidden = true;
    if (completed) world.victory();
    refresh();
  })),
  newProject: () => {
    const local = panel.querySelector<HTMLButtonElement>('.new-project, .rank-search .rank-add');
    if (local) local.click();
    else work.create();
  },
  atlas: togglePanel('atlas', () => openAtlas(panel.querySelector<HTMLElement>('#workPreview:not([hidden])')?.dataset.project)),
  priorities: togglePanel('priorities', () => taskList(app, 'plan')),
  pick: togglePanel('pick', () => taskList(app, 'pick')),
  mainNext: () => {
    const next = current().done ? nextAfterFinish : score.first;
    if (next) switchTo(app, next);
  },
  source: () => inbox.source(project()),
  inbox: togglePanel('inbox', app.inbox),
  large: world.expanded,
  motion: world.toggleMotion,
  mode: utility('mode', modes),
  settings: utility('preferences', settings),
  close: togglePanel('review', () => review(app, () => {
    contextView.sync();
    reviewNotice(app);
    const task = current();
    showTaskUpdate(task, state.hidden);
    if (!task.done) headlineText(move(task));
  })),
  resumePoint,
  resumeStep: () => jump(state.active),
  plan: togglePanel('plan', day.show),
  upcoming: togglePanel('upcoming', app.upcoming),
  weekly: () => panel.dataset.view === 'weekly' ? dismissPanel() : life.weekly(),
  triage: togglePanel('triage', () => taskReview()),
  checks: () => taskReview('checks'),
  archived: () => taskReview('archive'),
  weekReview: () => taskReview('review', 'week'),
  monthReview: () => taskReview('review', 'month'),
  calendar: availability.show,
  speed,
  timer: toggleTimer,
  pauseFocus: () => {
    if (!state.log.running) return;
    const fromStatus = byId('focusStatus').contains(document.activeElement);
    toggleTimer();
    if (fromStatus) panel.querySelector<HTMLElement>('#panelTitle')?.focus({ preventScroll: true });
  },
  pace: utility('pomodoro', timer.pace),
  stop: stopTimer,
  smaller: shrink,
  done: finishStep,
  editStep: editCurrent,
  addStep: () => work.edit(project()),
  discover: () => panel.dataset.view === 'discover' ? dismissPanel() : discover(),
  finishProject,
  route: () => work.browse(project()),
  cartridge: world.loadWad,
  break: takeBreak,
  return: () => {
    closePanel(false);
    reopenDay();
  },
  hide: hideClock,
  widen,
  commands: palette,
  back: () => jump(byId('back').dataset.id!),
  booked: () => jump(byId('bookedWork').dataset.project!),
  resumeHeld: () => {
    const id = byId('timeText').querySelector<HTMLElement>('[data-project]')!.dataset.project!;
    jump(id);
  },
};
// Transport controls and quick capture don't replace the dock.
const besideEdit = [
  'overview',
  'previous',
  'next',
  'home',
  'capture',
  'cancelCapture',
  'commands',
  'motion',
  'speed',
  'break',
  'pauseFocus',
  'stop',
  'hide',
  'widen',
  'large',
  'cartridge',
];
document.addEventListener('click', (e) => {
  if (e.defaultPrevented) return;
  const button = (e.target as Element).closest<HTMLButtonElement>('button[data-do]');
  const key = button?.dataset.do;
  // The first click can replace the button with another task's Finish.
  if (key === 'done' && e.detail > 1) return;
  if (!button || !key) return;
  const destination = button.dataset.section;
  if (destination && destination === (panel.dataset.view ?? 'desk')) return;
  const pause = key === 'timer' && state.log.running;
  if (!pause && !besideEdit.includes(key) && keepEdit(destination ? button : undefined)) return;
  if (destination || key === 'mode') inbox.hideCapture(false);
  controls[key]();
});
for (const el of document.querySelectorAll<HTMLElement>('i[data-icon]'))
  el.outerHTML = icon(el.dataset.icon as Glyph);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
});
window.addEventListener('pageshow', () => tick());
refresh();
bearingSwitch(app, life, tick, work.browse, taskReview);
