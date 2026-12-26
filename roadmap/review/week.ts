import { taskMenu } from '../prototype/actions.ts';
import { bindDrag } from '../prototype/drag.ts';
import { bindFollowUps, repliesSection, weekFollowUps } from './follow.ts';
import {
  addWork, dateLabel, deadlineConflict, escape, focusAfter, groupOptions, groups, inScope, matchingPaths, notify, outcomes, ownerName, pathText, planned, refresh,
  prerequisiteHint, selected, statusMark, statusName, taskContext, unexpected, weekForecast, weekLoad, windowLabel, work
} from '../prototype/model.ts';
import { noFilters } from '../prototype/session.ts';
import type {Outcome, Work} from '../facts.ts';

function missing({ empty, unestimated }: { empty: number; unestimated: number }) {
  return `${empty ? `<span>${empty} ${empty === 1 ? 'outcome needs' : 'outcomes need'} a first action</span>` : ''}
    ${unestimated ? `<span>${unestimated} ${unestimated === 1 ? 'task needs' : 'tasks need'} an estimate</span>` : ''}`;
}

function balance(commitments: number) {
  const { minutes, unestimated, tracked, empty } = weekLoad();
  return `<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px] text-quiet">
    <span><strong class="font-mono text-ink">${minutes} min</strong> ${unestimated ? 'estimated' : 'left'} for me</span>
    <span>${commitments} ${commitments === 1 ? 'commitment' : 'commitments'}</span>
    ${tracked ? `<span>${tracked} not assigned to me</span>` : ''}
    ${unestimated ? `<span class="warn">${unestimated} without estimates</span>` : ''}
    ${empty ? `<span class="warn">${empty} ${empty === 1 ? 'outcome needs' : 'outcomes need'} a first action</span>` : ''}
  </div>`;
}


const independent: Outcome = { id: '', groupId: '', title: 'Independent work' };
const outside: Outcome = { id: 'outside', groupId: '', title: 'Unplanned work' };
const targets = [...outcomes, independent];
const newOutcome: Outcome = { id: 'new-outcome', groupId: '', title: '' };
const intentions = new Map<Outcome, { title: string; group: string }>();
const choices = (target: Outcome) => target === outside ? unexpected : selected.get(target.id)!;
const member = (target: Outcome, id: string) => choices(target).has(id);
const soleAction = (target: Outcome) => target !== outside && !!target.id && choices(target).size === 1;
type Picker = { mode: 'existing' | 'create'; target: Outcome };
type Row = { target: Outcome; item: Work };
type Draft = { query: string; task: string; title: string; group: string; question?: string; creating: boolean };
type Move = Row & { mode: 'move'; destination?: Outcome; keep: boolean };
const drafts = new Map<Outcome, Draft>();
let panel: Picker | Move | (Row & { mode: 'remove' }) | { mode: 'question' | 'outcome'; target: Outcome } | undefined;

function dueBySunday(item: Work) {
  return item.owner === 'me' && item.status !== 'done' && item.due && item.due <= '2027-04-11';
}

function placements(taskId: string, except: Outcome) {
  return targets.filter(t => t !== except && member(t, taskId)).map(t => t.title).join('; ');
}

// The first appearance is the destination of “On Week” from other views.
function taskFocus(id: string, target: Outcome) {
  const first = targets.find(t => member(t, id));
  return !first || first === target ? `week-${id}` : `week-${id}-${target.id || 'standalone'}`;
}

function forecast(item: Pick<Work, 'id' | 'minutes' | 'status' | 'owner'>, target: Outcome, action: 'add' | 'remove', from?: Outcome) {
  const { before, after, other, gap, adding } = weekForecast(item, target.id, action);
  const losesAction = from && soleAction(from);
  const earlier = losesAction ? from : !adding && gap ? target : undefined;
  const label = from ? 'moved' : adding ? 'added' : 'removed';
  const change = before.minutes === after.minutes ? `Still ${after.minutes} min` : `${before.minutes} min → ${after.minutes} min`;
  return `<div class="wk-effect"><strong>If ${label} for 5–11 Apr</strong>
    ${earlier ? `<p>“${escape(earlier.title)}” will need a new first action.</p>` : ''}
    ${adding ? `<p>${gap ? 'First action for' : 'For'} ${escape(target.title)}</p>` : ''}
    ${other && !from && adding ? '<p>Already planned. Counted once.</p>' : ''}
    <div class="wk-projection">${change} for me</div>
    ${item.owner!=='me' ? `<p class="wk-note">${escape(ownerName(item.owner))} · not in my total</p>` : ''}
    <div class="wk-missing">${missing(losesAction ? { ...after, empty: after.empty + 1 } : after)}</div>
  </div>`;
}

const cancel = '<button type="button" data-week-cancel data-focus="week-cancel">Cancel</button>';
const capture = '<button type="button" data-action="capture" data-local-capture data-focus="week-capture" title="Capture a separate idea without leaving this edit">Inbox note</button>';

function outcomeEditor(target: Outcome) {
  const creating = target === newOutcome;
  const draft = intentions.get(target);
  return `<form class="wk-editor wk-intent" data-week-outcome>
    <label id="wk-heading-${target.id}" for="wk-intent">${creating ? 'What should be true by the end of the week?' : 'Outcome title'}</label>
    <div class="wk-entry"><input id="wk-intent" name="title" data-focus="week-intent" required pattern=".*\\S.*" maxlength="240" autocomplete="off" placeholder="Outcome title" value="${escape(draft?.title ?? target.title)}">${capture}</div>
    ${creating ? `<label class="wk-destination">Project or group<select name="group" data-focus="week-intent-group">${groupOptions(draft?.group ?? '')}</select></label>` : ''}
    <div class="wk-controls"><button class="primary" data-focus="week-save-outcome">${creating ? 'Add outcome' : 'Save title'}</button>${cancel}</div>
  </form>`;
}

function bindOutcome(form: HTMLFormElement, target: Outcome) {
  const field = form.querySelector('input')!;
  const group = form.querySelector('select');
  const save = form.querySelector<HTMLButtonElement>('.primary')!;
  function remember() {
    const groupId = group?.value ?? target.groupId;
    if (field.value === target.title && groupId === target.groupId) intentions.delete(target);
    else intentions.set(target, { title: field.value, group: groupId });
    save.disabled = !field.value.trim() || field.value.trim() === target.title;
  }
  field.addEventListener('input', remember);
  group?.addEventListener('change', remember);
  remember();
  form.addEventListener('submit', event => {
    event.preventDefault();
    const title = field.value.trim();
    intentions.delete(target);
    panel = undefined;
    if (target === newOutcome) {
      const outcome = { id: crypto.randomUUID(), title, groupId: group!.value };
      outcomes.unshift(outcome);
      targets.unshift(outcome);
      selected.set(outcome.id, new Set());
      focusAfter(`week-add-${outcome.id}`);
      notify(`Added “${title}” to this week.`, () => {
        // Undo is still available while a local (uncommitted) first action is open.
        if (panel?.target === outcome) panel = undefined;
        else if (panel?.mode === 'move' && panel.destination === outcome) panel.destination = undefined;
        drafts.delete(outcome);
        intentions.delete(outcome);
        selected.delete(outcome.id);
        targets.splice(targets.indexOf(outcome), 1);
        outcomes.splice(outcomes.indexOf(outcome), 1);
        focusAfter('week-new-outcome');
      });
    } else {
      const previous = target.title;
      target.title = title;
      focusAfter(`week-edit-${target.id}`);
      notify(`Renamed “${previous}” to “${title}”.`, () => {
        target.title = previous;
        focusAfter(`week-edit-${target.id}`);
      });
    }
    refresh();
  });
}

function removal(item: Work, target: Outcome, others: string) {
  const record = target === outside;
  const remaining = others ? `Still planned for ${others}.` : !record && unexpected.has(item.id) ? 'The unplanned work log stays with this task.' : 'The task itself stays unchanged.';
  return `<div class="wk-editor wk-confirm">
    <div id="wk-effect">${record ? `Remove the record of work on “${escape(item.title)}” for 5–11 Apr?` : `Take “${escape(item.title)}” out of ${escape(target.title)}?`}
      <p class="wk-note">${escape(remaining)}</p>${record ? '' : forecast(item, target, 'remove')}</div>
    <div class="wk-controls"><button class="subtle" data-week-confirm data-focus="week-confirm" aria-describedby="wk-effect">${record ? 'Remove record' : others ? 'Remove here only' : 'Remove from week'}</button>${cancel}</div>
  </div>`;
}

function mover({ target, item, destination, keep }: Move) {
  return `<form class="wk-editor wk-chooser" data-week-mover data-reveal>
    <div><div class="wk-label">${target === outside ? 'Plan for' : 'Change outcome'}</div>
      <div role="radiogroup" aria-label="Destination" class="wk-places">${targets.filter(t => t !== target).map(t => {
        const used = member(t, item.id);
        return `<label><input type="radio" name="place" value="${t.id}" data-focus="week-place-${t.id}" ${used ? 'disabled' : t === destination ? 'checked' : ''}>
          <span>${escape(t.title)}${used ? ' (already here)' : ''}</span></label>`;
      }).join('')}</div>
      ${target === outside ? '<p class="wk-note">The original work record stays with the task.</p>' : `<label class="wk-keep"><input type="checkbox" name="keep" data-focus="week-keep-here" ${keep ? 'checked' : ''}>Keep it here too</label>`}
    </div>
    <div class="wk-decision"><div class="wk-preview" aria-live="polite"></div><div class="wk-controls">
      <button class="primary" data-week-apply data-focus="week-apply"></button>${cancel}</div></div>
  </form>`;
}

function schedule(item: Work, record: boolean) {
  const conflict = deadlineConflict(item);
  return `${item.window ? `<span>Target ${windowLabel(item)}</span>` : ''}
    ${item.due ? `<span class="${dueBySunday(item) || conflict ? 'warn' : ''}">Due ${dateLabel(item.due, '2027')}</span>` : ''}
    ${conflict ? `<span class="warn">${conflict === 'planned later' ? 'Planned after deadline' : `Plan ${conflict}`}</span>` : ''}
    ${record && dueBySunday(item) && unexpected.has(item.id) ? '<span>Logged as unplanned</span>' : ''}`;
}
function rows(items: Work[], target: Outcome) {
  if (!items.length) return '';
  const record = target === outside;
  return `<ul class="wk-rows">${items.map((item, index) => {
    const others = placements(item.id, target);
    const key = taskFocus(item.id, target);
    const title = escape(item.title);
    const next = item.status !== 'done' && item.checkpoint?.next;
    const dependency = prerequisiteHint(item);
    const instruction = !dependency && (next || item.note);
    const move = record ? 'Plan for this week' : 'Change outcome';
    const context = !target.groupId || !inScope(item, target.groupId) ? taskContext(item) : '';
    const edit = panel && 'item' in panel && panel.target === target && panel.item === item ? panel : undefined;
    const hasRoom = targets.some(t => !member(t, item.id));
    return `<li data-week-task="${item.id}" data-week-target="${target.id}">
      <div class="wk-block relative grid min-w-0 cursor-grab select-none" data-status="${item.status}" data-week-index="${index}">
        <button class="wk-subject grid min-w-0 cursor-grab gap-1 text-left" data-nav data-open="${item.id}" data-focus="${key}">
          <span class="wk-task-title text-[15px] font-semibold">${title}</span>
          ${dependency}
          ${item.status === 'waiting' && item.blocker ? `<span class="warn">${escape(item.blocker)}</span>` : ''}
          ${instruction ? `<span class="line-clamp-3 max-w-[72ch] text-quiet">${next ? '<span class="mr-2 text-accent">Next</span>' : ''}${escape(instruction)}</span>` : ''}
          ${context ? `<span class="wk-note">${escape(context)}</span>` : ''}
          ${item.source && item.source !== 'printer' && !item.source.startsWith('note-') ? `<span class="wk-note">${escape(item.source)}</span>` : ''}
          ${others ? `<span class="text-[13px] text-accent">Also in ${escape(others)}. Counted once.</span>` : ''}
        </button>
        <div class="wk-facts flex flex-wrap items-center gap-x-3 text-[13px] text-quiet">
          <button class="inline-flex items-center gap-1.5" data-open="${item.id}" data-field="status" data-focus="${key}-status" aria-label="Status of ${title}: ${statusName(item.status)}">${statusMark(item.status)}${statusName(item.status)}</button>
          ${item.checkpoint?.priority === 'high' ? '<span class="font-medium text-waiting">High priority</span>' : ''}
          <button data-open="${item.id}" data-field="owner" data-focus="${key}-owner" aria-label="Owner of ${title}: ${escape(ownerName(item.owner))}">${escape(ownerName(item.owner))}</button>
          ${schedule(item, record)}
          ${item.source === 'printer' ? `<button class="text-accent" data-thread data-focus="${key}-source">Source</button>` : ''}
        </div>
        <div class="wk-tools flex flex-wrap items-center justify-end text-[13px] text-quiet">
          ${!record && item.status !== 'done' ? `<button class="mr-2 text-ink" data-open="${item.id}" data-field="minutes" data-focus="${key}-minutes" aria-label="Edit remaining minutes for ${title}">${item.minutes === undefined ? 'Estimate…' : `<span class="font-mono">${item.minutes} min</span>`}</button>` : ''}
          ${hasRoom ? `<button data-week-move data-focus="week-move-${target.id}-${item.id}" aria-expanded="${edit?.mode === 'move'}" title="${move} (M)" aria-label="${move}: ${title}">${record ? 'Plan' : '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2 3h5v10H2zM9 8h6m-3-3 3 3-3 3"/></svg>'}</button>` : ''}
          ${!record && items.length > 1 ? `<button data-week-rank="-1" aria-label="Move ${title} earlier" title="Earlier · Alt+↑" ${!index ? 'disabled' : ''}>↑</button><button data-week-rank="1" aria-label="Move ${title} later" title="Later · Alt+↓" ${index === items.length - 1 ? 'disabled' : ''}>↓</button>` : ''}
          ${!record || unexpected.has(item.id) ? `<button data-week-remove data-focus="week-remove-${target.id}-${item.id}" aria-expanded="${edit?.mode === 'remove'}" title="${record ? 'Remove work record' : 'Remove from plan'}" aria-label="Remove ${title} from ${escape(target.title)}">×</button>` : ''}
        </div>
      </div>
      ${edit?.mode === 'remove' ? removal(item, target, others) : edit?.mode === 'move' ? mover(edit) : ''}
    </li>`;
  }).join('')}</ul>`;
}

function questionEditor(target: Outcome, draft: Draft) {
  const cue = target.id === 'redaction' ? 'What would someone need to see in the example to review this?' : 'What is still unclear about this outcome?';
  return `<form class="wk-editor" data-week-question-form>
    <label for="wk-question">${cue}</label>
    <div class="wk-entry"><input id="wk-question" name="question" data-focus="week-question" maxlength="280" required pattern=".*\\S.*" value="${escape(draft.question ?? target.question ?? '')}" placeholder="Write a question for later">${capture}</div>
    <div class="wk-controls"><button class="primary" data-focus="week-keep">Keep question</button>
      ${target.question ? '<button type="button" data-week-clear data-focus="week-clear">Remove question</button>' : ''}${cancel}</div>
  </form>`;
}

function chooser({ mode, target }: Picker, draft: Draft) {
  const create = mode === 'create';
  const log = target === outside;
  const submit = log ? (create ? 'Create and log' : 'Log work ↵') : (create ? 'Create and plan' : 'Plan action ↵');
  return `<form class="wk-editor wk-chooser" data-week-chooser="${mode}" data-reveal>
    <div class="wk-inputs">
      <div class="wk-modes"><label for="wk-field">${create ? 'New task' : 'Choose existing'}</label>
        <button type="button" class="link" data-week-switch data-focus="${create ? 'week-existing' : 'week-new'}">${create ? 'Choose existing' : 'Create a task'}</button>
      </div>
      ${create ? `<div class="wk-entry"><input id="wk-field" name="title" aria-label="New task title" data-focus="week-field" required maxlength="240" pattern=".*\\S.*" value="${escape(draft.title)}" placeholder="Name the action">${capture}</div>
        <label class="wk-destination">File in<select name="group" data-focus="week-group">${groupOptions(draft.group)}</select></label>` :
      `<input id="wk-field" name="search" aria-label="Find an existing task by title or path" data-search data-focus="week-field" autocomplete="off" value="${escape(draft.query)}" placeholder="Search tasks across projects">
        <div class="wk-hits" role="radiogroup" aria-label="Preview an existing task" data-pan="week-hits-${target.id}"></div>`}
    </div>
    <div class="wk-decision">
      <div class="wk-preview" aria-live="polite" aria-atomic="true"></div>
      <div class="wk-controls"><button class="primary" data-focus="week-submit" ${log ? 'data-week-log' : 'data-week-plan'} disabled>${submit}</button>${cancel}</div>
    </div>
  </form>`;
}

function planSection(target: Outcome, items: Map<string, Work>) {
  const { id, title, question } = target;
  const here = Array.from(choices(target), id => items.get(id)!);
  const empty = id && !here.length;
  const group = groups.find(g => g.id === target.groupId);
  const draft = drafts.get(target);
  const local = panel?.target === target ? panel : undefined;
  const choosing = local?.mode === 'existing' || local?.mode === 'create';
  const asking = local?.mode === 'question';
  const editing = local?.mode === 'outcome';
  const resume = draft?.title || draft?.task || draft?.query;
  const verb = resume ? 'Resume action' : empty ? 'Choose first action' : id || here.length ? 'Add action' : 'Plan a standalone task';
  const add = `<button class="${empty ? 'subtle' : 'text-accent'} text-[13px]" data-week-add data-target="${id}" data-focus="week-add-${id}" ${!here.length ? 'data-nav' : ''} aria-expanded="${choosing}" aria-label="${verb} for ${escape(title)}">${verb}</button>`;
  if (!id && !here.length && !local) return `<div class="wk-standalone drop-well py-2" data-week-zone="">${add}</div>`;
  return `<section class="wk-section drop-well" data-week-zone="${id}" aria-labelledby="wk-heading-${id}">
    ${editing ? outcomeEditor(target) : `${group ? `<button class="wk-project text-[13px] text-dim" data-project="${group.id}" data-focus="week-project-${id}">${escape(pathText(group.id))}</button>` : ''}
      <div class="wk-head">
        <h3 id="wk-heading-${id}">${id ?
          `<button class="wk-title" data-week-edit-outcome="${id}" data-focus="week-edit-${id}" title="Edit outcome">${escape(title)} <span class="text-[13px] font-normal text-dim">${intentions.has(target) ? 'Resume edit' : 'Edit'}</span></button>` : escape(title)}</h3>${!empty && !choosing ? add : ''}
      </div>`}
    ${empty && group?.summary ? `<p class="mt-1 max-w-[68ch] text-quiet">${escape(group.summary)}</p>` : ''}
    ${!editing && !asking && !choosing && (empty || question || draft?.question) ? `<div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">${empty ? add : ''}
      <button class="wk-question text-[13px] text-quiet" data-week-question="${id}" data-focus="week-ask-${id}">${draft?.question !== undefined ? 'Resume question' : question ? escape(question) : 'Keep a question'}</button></div>` : ''}
    ${asking ? questionEditor(target, draft!) : choosing ? chooser(local, draft!) : ''}
    ${id && here.length && here.every(w => w.status === 'done') ? '<p class="mt-2 text-done"><strong>Review outcome</strong> — all its actions are done.</p>' : ''}
    ${rows(here, target)}
  </section>`;
}


function unplannedSection(items: Work[]) {
  const draft = drafts.get(outside);
  const resume = draft?.title || draft?.task || draft?.query;
  const picker = panel?.target === outside && (panel.mode === 'existing' || panel.mode === 'create') ? panel : undefined;
  return `<section class="wk-section wk-extra" aria-labelledby="wk-extra">
    <div class="wk-head">
      <h2 id="wk-extra">${outside.title}</h2>
      ${picker ? '' : `<button class="text-[13px] text-accent" data-nav data-week-add data-target="${outside.id}" data-focus="week-add-${outside.id}">${resume ? 'Resume work log' : 'Log work'}</button>`}
    </div>
    <p class="wk-note">Not counted in estimates</p>
    ${picker ? chooser(picker, draft!) : ''}
    ${rows(items, outside)}
  </section>`;
}

function closePanel(discard = false) {
  if (!panel) return;
  const { target } = panel;
  if (panel.mode === 'outcome') {
    if (discard) intentions.delete(target);
    focusAfter(target === newOutcome ? 'week-new-outcome' : `week-edit-${target.id}`);
    panel = undefined;
    return refresh();
  }
  if (discard && !('item' in panel)) {
    const draft = drafts.get(target)!;
    if (panel.mode === 'question') delete draft.question;
    else {
      draft.query = draft.title = draft.task = '';
      draft.group = target.groupId;
      draft.creating = false;
    }
  }
  focusAfter('item' in panel ? `week-${panel.mode}-${target.id}-${panel.item.id}` :
    panel.mode === 'question' ? `week-ask-${target.id}` : `week-add-${target.id}`);
  panel = undefined;
  refresh();
}

function remove({ target, item }: Row) {
  const record = target === outside;
  const set = choices(target);
  const previous = [...set];
  set.delete(item.id);
  panel = undefined;
  focusAfter(`week-add-${target.id}`);
  notify(`Removed “${item.title}” from ${target.title}. Task unchanged.`, () => {
    if (record) set.add(item.id);
    else setOrder(target, previous);
    focusAfter(taskFocus(item.id, target));
  }, item.id);
  refresh();
}

function setOrder(target: Outcome, ordered: string[]) {
  const selection = choices(target);
  selection.clear();
  for (const id of ordered) selection.add(id);
}

// 'before' is the neighbour, not a screen row: the source may itself be in this lane.
function transfer({ target, item }: Row, destination: Outcome, keep = false, before?: string) {
  const reorder = destination === target;
  const moving = !reorder && target !== outside && !keep;
  const previous = [...choices(destination)];
  const original = moving ? [...choices(target)] : undefined;
  const order = previous.filter(id => id !== item.id);
  const at = before ? order.indexOf(before) : order.length;
  if (at < 0 || (reorder && previous[at] === item.id)) return;
  order.splice(at, 0, item.id);
  if (moving) choices(target).delete(item.id);
  setOrder(destination, order);
  panel = undefined;
  focusAfter(taskFocus(item.id, destination));
  const change = reorder ? 'Reordered' : moving ? 'Moved' : keep ? 'Also planned' : 'Planned';
  notify(`${change} “${item.title}” ${reorder ? 'in' : moving ? 'to' : 'for'} ${destination.title}.${keep ? ' Counted once.' : ''}`, () => {
    setOrder(destination, previous);
    if (original) setOrder(target, original);
    focusAfter(taskFocus(item.id, target));
  }, item.id);
  refresh();
}

function rank(row: Row, direction: number) {
  if (row.target === outside) return;
  const list = [...choices(row.target)];
  const next = list.indexOf(row.item.id) + direction;
  if (next < 0 || next >= list.length) return;
  transfer(row, row.target, false, list[next + (direction > 0 ? 1 : 0)]);
}

function bindMove(form: HTMLFormElement, move: Move) {
  const { item, target } = move;
  const preview = form.querySelector<HTMLElement>('.wk-preview')!;
  const apply = form.querySelector<HTMLButtonElement>('[data-week-apply]')!;
  function show() {
    const moving = target !== outside && !move.keep;
    apply.disabled = !move.destination;
    apply.textContent = moving ? 'Change outcome' : move.keep ? 'Plan in both' : 'Plan action';
    preview.innerHTML = move.destination ? forecast(item, move.destination, 'add', moving ? target : undefined) : 'Choose where this task belongs this week.';
  }
  form.addEventListener('change', event => {
    const input = event.target as HTMLInputElement;
    if (input.name === 'place') move.destination = targets.find(t => t.id === input.value);
    else move.keep = input.checked;
    show();
    if (form.offsetHeight+28<=form.closest('#canvas')!.clientHeight) form.scrollIntoView({block:'nearest'});
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (move.destination) transfer(move, move.destination, move.keep);
  });
  show();
}

function rowFor(element: HTMLElement): Row {
  const { weekTarget, weekTask } = element.closest<HTMLElement>('[data-week-task]')!.dataset;
  return { target: targets.find(t => t.id === weekTarget) ?? outside, item: work.find(w => w.id === weekTask)! };
}

function openMove(row: Row) {
  if (panel?.mode !== 'move' || panel.item !== row.item || panel.target !== row.target) {
    panel = { mode: 'move', ...row, keep: false };
  }
  const first = panel.destination ?? targets.find(t => !member(t, row.item.id))!;
  focusAfter(`week-place-${first.id}`);
  refresh();
}

function bindBlocks(root: HTMLElement) {
  bindDrag<{ destination: Outcome; before?: string }>(root, {
    source: '.wk-block',
    ignore: 'button:not(.wk-subject), input, select, textarea, form',
    label: source => rowFor(source).item.title,
    locate(source, hit, _x, y) {
      const zone = hit.closest<HTMLElement>('[data-week-zone]');
      if (!zone || !root.contains(zone)) return;
      const destination = targets.find(t => t.id === zone.dataset.weekZone)!;
      const { target, item } = rowFor(source);
      const reorder = destination === target;
      if (!reorder && member(destination, item.id)) return { target: zone, label: 'Already planned here' };
      // The whole outcome receives the task. Only the clue changes as the
      // pointer crosses a task's midpoint, never the layout of the plan.
      const rows = zone.querySelector('.wk-rows')?.children;
      const count = choices(destination).size;
      let gap = 0, end = count;
      while (gap < end) {
        const middle = Math.floor((gap + end) / 2);
        const rect = rows![middle]!.firstElementChild!.getBoundingClientRect();
        if (y < rect.top + rect.height / 2) end = middle;
        else gap = middle + 1;
      }
      const before = rows?.[gap]?.getAttribute('data-week-task') ?? undefined;
      if (reorder) {
        const original = Number(source.dataset.weekIndex);
        if (gap > original) gap--;
        if (gap === original) return { target: zone, label: `Current position · ${gap + 1} of ${count}` };
      }
      const action = reorder ? 'Reorder' : target === outside ? 'Plan' : 'Move';
      const position = `${gap + 1} of ${count + (reorder ? 0 : 1)}`;
      const warning = !reorder && soleAction(target) ? ' · leaves previous outcome empty' : '';
      return { target: zone, value: { destination, before }, label: `${action} · ${position}${warning} · ${destination.title}` };
    },
    drop: (source, { destination, before }) => transfer(rowFor(source), destination, false, before),
  });
  function menu(event: MouseEvent | KeyboardEvent) {
    const hit = event.target as Element;
    const block = hit.closest<HTMLElement>('.wk-block');
    if (!block || event.defaultPrevented) return;
    const trigger = hit.closest<HTMLButtonElement>('button[data-open]') ?? block.querySelector<HTMLButtonElement>('.wk-subject')!;
    const row = rowFor(block);
    const place = matchingPaths(row.item, noFilters(), row.target.groupId)[0] ?? row.item.groupId;
    const move = block.querySelector('[data-week-move]') ? () => openMove(row) : undefined;
    taskMenu(trigger, row.item, place, event, move && {run: move, label: row.target === outside ? 'Plan for this week…' : 'Change outcome…'});
  }
  root.addEventListener('contextmenu', menu);
  root.addEventListener('task-move', event => {
    const block = (event.target as Element).closest<HTMLElement>('.wk-block');
    if (!block?.querySelector('[data-week-move]')) return;
    event.preventDefault();
    openMove(rowFor(block));
  });
  root.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) return menu(e);
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !['ArrowUp', 'ArrowDown'].includes(e.key) || !(e.target as Element).matches('.wk-subject')) return;
    const row = rowFor(e.target as HTMLElement);
    if (row.target === outside) return;
    e.preventDefault();
    rank(row, e.key === 'ArrowUp' ? -1 : 1);
  });
}

function bindQuestion(form: HTMLFormElement, target: Outcome) {
  const draft = drafts.get(target)!;
  const input = form.querySelector('input')!;
  input.addEventListener('input', () => { draft.question = input.value; });
  function save(value: string) {
    const prior = target.question;
    if (value) target.question = value;
    else delete target.question;
    delete draft.question;
    panel = undefined;
    focusAfter(!value && choices(target).size ? `week-add-${target.id}` : `week-ask-${target.id}`);
    notify(`Question ${value ? 'kept with' : 'removed from'} ${target.title}.`, () => {
      if (prior) target.question = prior;
      else delete target.question;
    });
    refresh();
  }
  form.addEventListener('submit', event => { event.preventDefault(); save(input.value.trim()); });
  form.querySelector('[data-week-clear]')?.addEventListener('click', () => save(''));
}

function candidateRows(target: Outcome, query: string, current: string) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  // Surface nearby unfinished tasks first, without picking one on the user's behalf.
  let local = '', elsewhere = '', finished = '';
  for (const item of work) {
    const already = member(target, item.id);
    if (target === outside && (already || planned(item.id))) continue;
    const paths = [taskContext(item), ...(item.alsoIn ?? []).map(pathText)].join(' · Also in ');
    const text = `${item.title} ${paths} ${ownerName(item.owner)}`.toLowerCase();
    if (!terms.every(term => text.includes(term))) continue;
    const others = target === outside ? '' : placements(item.id, target);
    const row = `<label><input type="radio" name="candidate" data-week-candidate="${item.id}" data-focus="week-option-${item.id}" value="${item.id}" ${already ? 'disabled' : current === item.id ? 'checked' : ''}>
      <span><span class="wk-hit-title">${escape(item.title)} <span class="wk-note">${statusName(item.status)}${item.status === 'done' ? '' : item.minutes === undefined ? ', no estimate' : `, ${item.minutes} min`}</span></span>
        <span class="wk-note">${escape(ownerName(item.owner))} · ${escape(paths)}</span>
        ${prerequisiteHint(item)}
        ${already || others ? `<span class="wk-prior">${already ? 'Already here' : `Planned for ${escape(others)}`}</span>` : ''}</span>
    </label>`;
    if (already || item.status === 'done') finished += row;
    else if (inScope(item, target.groupId)) local += row;
    else elsewhere += row;
  }
  return local + elsewhere + finished || '<p class="wk-note">No matches. Try a shorter name or create a task.</p>';
}

function bindChooser(form: HTMLFormElement, { target, mode }: Picker) {
  const create = mode === 'create';
  const draft = drafts.get(target)!;
  const input = form.querySelector('input')!;
  const group = form.querySelector('select');
  const hits = form.querySelector<HTMLElement>('.wk-hits');
  const preview = form.querySelector<HTMLElement>('.wk-preview')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-focus="week-submit"]')!;
  const set = choices(target);
  const log = target === outside;

  function showEffect() {
    const item = create ? { id: '', status: 'ready' as const, owner: 'me', title: draft.title.trim() } : work.find(w => w.id === draft.task);
    submit.disabled = !item?.title;
    if (!item) {
      preview.innerHTML = `<span class="wk-note">${log ? 'Choose a task not already planned or logged.' : 'Select a task to see how it changes the week.'}</span>`;
      return;
    }
    const path = 'groupId' in item ? taskContext(item) : `Create for me in ${pathText(draft.group)}`;
    const effect = log ? `<div class="wk-effect">
      <strong>${escape(ownerName(item.owner))} · ${statusName(item.status)}</strong>
      <p>Log work for 5–11 Apr without planning or finishing the task.</p>
      ${'groupId' in item && dueBySunday(item) ? '<p class="wk-note">Stays under Due by Sunday.</p>' : ''}
    </div>` : forecast(item, target, 'add');
    preview.innerHTML = `<strong>${escape(item.title || 'New task')}</strong>
      <p class="wk-note">${escape(path)}</p>
      ${item.status === 'waiting' ? `<p class="warn">${escape(item.blocker ?? 'Still waiting')}</p>` : ''}
      ${'groupId' in item ? prerequisiteHint(item) : ''}
      ${effect}`;
  }

  function filter() {
    draft.query = input.value;
    hits!.innerHTML = candidateRows(target, draft.query, draft.task);
    if (!hits!.querySelector(':checked')) draft.task = '';
    showEffect();
  }
  if (hits) {
    filter();
    input.addEventListener('input', filter);
    hits.addEventListener('change', event => {
      const radio = event.target as HTMLInputElement;
      draft.task = radio.value;
      showEffect();
      // Keep the complete result and the consequence in view, including
      // when a docked reference leaves a short or narrow plan pane.
      radio.closest('label')!.scrollIntoView({ block: 'nearest' });
      const region = form.closest('#canvas')!;
      const top = region.getBoundingClientRect().top;
      const bottom = top + region.clientHeight;
      const delta = submit.getBoundingClientRect().bottom - bottom + 8;
      if (delta > 0) region.scrollTop += Math.min(delta, Math.max(0, radio.getBoundingClientRect().top - top - 8));
    });
    hits.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      const radio = event.target as HTMLInputElement;
      if (radio.checked && !submit.disabled) form.requestSubmit(submit);
      else radio.click();
    });
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const choices = hits.querySelectorAll<HTMLInputElement>('input:enabled');
      const choice = hits.querySelector<HTMLInputElement>(':checked') ?? choices[event.key === 'ArrowUp' ? choices.length - 1 : 0];
      choice?.focus();
      choice?.click();
    });
  } else if (group) {
    input.addEventListener('input', () => { draft.title = input.value; showEffect(); });
    group.addEventListener('change', () => { draft.group = group.value; showEffect(); });
    showEffect();
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (submit.disabled || (!create && e.submitter !== submit)) return;
    const item = create ? addWork(draft.title.trim(), draft.group, { owner: 'me' }) : work.find(w => w.id === draft.task)!;
    set.add(item.id);
    if (create) {
      draft.title = '';
      draft.group = target.groupId;
    }
    draft.query = draft.task = '';
    draft.creating = false;
    panel = undefined;
    focusAfter(taskFocus(item.id, target));
    const message = log ? `Logged unplanned work on “${item.title}”. Plan unchanged.` :
      `${create ? 'Created and planned' : 'Planned'} “${item.title}” for ${target.title}.`;
    const undo = log ? (create ? 'Undo creation and log' : 'Undo work log') : (create ? 'Undo creation' : 'Undo selection');
    notify(message, () => {
      set.delete(item.id);
      if (create) work.splice(work.indexOf(item), 1);
      focusAfter(`week-add-${target.id}`);
    }, item.id, undo);
    refresh();
  });
}

export function renderWeek(root: HTMLElement) {
  const items = new Map<string, Work>();
  const due: Work[] = [], extra: Work[] = [];
  for (const item of work) {
    if (planned(item.id)) items.set(item.id, item);
    else if (dueBySunday(item)) due.push(item);
    else if (unexpected.has(item.id)) extra.push(item);
  }
  due.sort((a,b) => a.due!.localeCompare(b.due!));
  if (panel && 'item' in panel) {
    const { target, item } = panel;
    if (target === outside ? !extra.includes(item) && !due.includes(item) : !member(target, item.id)) panel = undefined;
    else if (panel.mode === 'move' && targets.every(t => member(t, item.id))) panel = undefined;
    else if (panel.mode === 'move' && panel.destination && member(panel.destination, item.id)) panel.destination = undefined;
  }
  root.innerHTML = `<div class="wk grid pb-6">
    ${repliesSection()}
    <div class="wk-plan min-w-0">
      <div class="wk-roster grid gap-2 pb-3">
        <div class="wk-head">
          <h2>Work plan</h2>
          ${panel?.target === newOutcome ? '' : `<button class="subtle text-[13px]" data-week-new-outcome data-focus="week-new-outcome">${intentions.has(newOutcome) ? 'Resume new outcome' : 'New outcome'}</button>`}
        </div>
        ${balance(items.size)}
        ${panel?.target === newOutcome ? outcomeEditor(newOutcome) : ''}
      </div>
      ${due.length ? `<section class="wk-section wk-due" aria-labelledby="wk-due">
        <div class="wk-head"><h3 class="warn" id="wk-due">Due by Sunday · not planned</h3></div>
        ${rows(due, outside)}
      </section>` : ''}
      ${targets.map(target => planSection(target, items)).join('')}
      ${unplannedSection(extra)}
    </div>
    ${weekFollowUps()}
  </div>`;
  if (panel?.mode === 'outcome') bindOutcome(root.querySelector('form[data-week-outcome]')!, panel.target);
  else if (panel?.mode === 'question') bindQuestion(root.querySelector('form[data-week-question-form]')!, panel.target);
  else if (panel?.mode === 'move') bindMove(root.querySelector('form[data-week-mover]')!, panel);
  else if (panel?.mode === 'existing' || panel?.mode === 'create') bindChooser(root.querySelector('form[data-week-chooser]')!, panel);
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.weekNewOutcome !== undefined || data.weekEditOutcome !== undefined) {
      const target = data.weekEditOutcome ? outcomes.find(o => o.id === data.weekEditOutcome)! : newOutcome;
      panel = { target, mode: 'outcome' };
      focusAfter('week-intent');
    } else if (data.weekAdd !== undefined || data.weekQuestion !== undefined) {
      const question = data.weekQuestion !== undefined;
      const target = data.target === outside.id ? outside : targets.find(t => t.id === (data.weekQuestion ?? data.target))!;
      const draft = drafts.get(target) ?? { query: '', task: '', title: '', group: target.groupId, creating: false };
      drafts.set(target, draft);
      panel = { target, mode: question ? 'question' : draft.creating ? 'create' : 'existing' };
      focusAfter(question ? 'week-question' : 'week-field');
    } else if (data.weekSwitch !== undefined && panel) {
      const { target } = panel;
      const draft = drafts.get(target)!;
      draft.creating = panel.mode === 'existing';
      if (draft.creating && !draft.title) draft.title = draft.query.slice(0, 240);
      panel = { target, mode: draft.creating ? 'create' : 'existing' };
      focusAfter('week-field');
    } else if (data.weekRank) return rank(rowFor(button), Number(data.weekRank));
    else if (data.weekMove !== undefined || data.weekRemove !== undefined) {
      const row = rowFor(button);
      const mode = data.weekMove !== undefined ? 'move' : 'remove';
      if (panel?.mode === mode && panel.item === row.item && panel.target === row.target) return closePanel();
      if (mode === 'move') return openMove(row);
      panel = { mode, ...row };
      focusAfter('week-confirm');
    } else if (data.weekConfirm !== undefined && panel?.mode === 'remove') return remove(panel);
    else if (data.weekCancel !== undefined) return closePanel(true);
    else return;
    refresh();
  });
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || !panel || !(event.target as Element).closest('.wk-section, .wk-roster')) return;
    event.preventDefault();
    event.stopPropagation();
    closePanel();
  });
  bindBlocks(root);
  bindFollowUps(root);
}
