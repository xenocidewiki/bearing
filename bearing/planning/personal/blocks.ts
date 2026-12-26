import { byId, error, escape, field, returnOnCancel, sheet, submit, text, type Choice } from '../../desk/paper.ts';
import { clock, minutes } from '../../desk/workspace.ts';
import { needsCheck, reviewRank } from '../../../common/priorities/triage.ts';
import { dayText, defer, editTask, editable, taskHeader, taskLink } from './actions.ts';
import { opportunity } from '../../../common/library/routines.ts';
import type { PersonalHost } from './host.ts';
import { isOpen, queue, resolveItem, subjectId } from '../../../common/library/commands.ts';
import { target, type Errand, type SmallBlock, type Subject } from '../../../common/models/library.ts';
import { openOccurrence } from './routine-view.ts';
import { blockLabel } from './schedule.ts';
import { reviewHint } from '../../../common/library/tasks.ts';

export interface BlockHost extends PersonalHost {
  checkTime(date: string, start: number, minutes: number, ignore?: string): string | undefined;
  nextGap(date: string, minutes: number, ignore?: string): number | undefined;
  readonly focus: boolean;
  readonly focusDeadline?: number;
  readonly verifiedHours?: { start: number; end: number };
  start(block: SmallBlock): void;
}

export function planBlock(host: BlockHost, picks: Subject[], date: string, at?: number, budget?: number, replace?: SmallBlock, back?: () => void) {
  const duration = budget ?? 20;
  const initial = at ?? host.nextGap(date, duration, replace?.id);
  blockEditor(host, { selected: [...picks], picks, date, duration, initial, replace, back });
}

interface BlockDraft {
  selected: Subject[];
  picks: Subject[];
  date: string;
  duration: number;
  initial?: number;
  replace?: SmallBlock;
  back?: () => void;
}

function blockEditor(host: BlockHost, draft: BlockDraft, fields?: FormData) {
  const { selected, picks, date, duration, initial, replace } = draft;
  const routine = picks.some((s) => 'occurrenceId' in s);
  const lib = host.data, ctx = host.time;
  const back = () => host.show(date <= ctx.date ? 'today' : 'later');
  const enrolled = new Set<string>();
  for (const b of lib.blocks) if (isOpen(b, ctx) && b.id !== replace?.id) for (const s of b.items) enrolled.add(subjectId(s));
  const candidates = routine ? [] : lib.tasks.filter((item) => !item.archived && !item.done && !item.waiting && !enrolled.has('task:' + item.id));
  candidates.sort((a, b) => reviewRank(a, ctx.date) - reviewRank(b, ctx.date));
  function past(date: string, start: number) {
    const now = host.time;
    return date < now.date || (date === now.date && start < now.minute && (replace?.date !== date || replace.start !== start));
  }
  const form = sheet(replace ? 'Edit block' : routine ? 'Plan this occurrence' : 'Small tasks', (choose) => `<div class="life-builder">
    <section class="life-form"><h3>Time budget</h3>
    ${field('Day', 'date', date, `type="date" required min="${ctx.date}"`)}
    <div class="inline">${field('Start', 'start', initial == null ? '' : clock(initial), 'type="time" required')}
    ${field('Minutes', 'minutes', String(duration), 'type="number" required min="1" max="1440" inputmode="numeric"')}</div>
    <div id="blockCheck" class="life-meta" role="status"></div>
    <div class="form-actions">${submit(replace ? 'Save block' : 'Add block')}${replace ? choose('Remove block', () => host.commit({ op: 'day.remove', input: target(replace) }, back), 'danger') : ''}</div>
    <small>${replace ? 'Removing the block keeps the tasks.' : 'The block starts only when you choose Start block.'}</small></section>
    <section class="life-section"><h3>${routine ? 'This time' : 'Run in this order'}</h3>
    <div id="blockLineup"></div><p class="life-meta" id="blockTotals"></p>
    ${routine ? '' : `<div class="life-bar"><h3>Ready to add</h3>${choose('New task', () => edit(), 'soft')}</div>
      <div id="blockChoices" class="life-list"></div>`}</section>
    </div>`, (data) => {
      const day = text(data, 'date');
      const start = minutes(text(data, 'start'));
      const length = Number(text(data, 'minutes'));
      if (past(day, start)) return render();
      const conflict = host.checkTime(day, start, length, replace?.id);
      if (conflict) return error(`Overlaps ${conflict}. Choose a different time.`);
      host.commit({ op: 'day.place', input: { date: day, start, minutes: length, items: selected, replace: replace && target(replace) } },
        () => host.show(day === host.time.date ? 'today' : 'later'));
    }, 'upcoming', 'page');
  returnOnCancel(draft.back ?? back);
  if (fields) for (const input of form.querySelectorAll<HTMLInputElement>('input[name]')) input.value = text(fields, input.name);
  function edit(task?: Errand) {
    // Keep unsaved values (even empty ones) and the original booking revision.
    // Rebuild the choices against the new library snapshot on either return path.
    const values = new FormData(form);
    const resume = () => blockEditor(host, draft, values);
    editTask(host, task, resume, { inBlock(id) {
      if (!task) selected.push({ taskId: id });
      resume();
    } });
  }
  const lineup = byId('blockLineup'), choices = document.getElementById('blockChoices');
  const check = byId('blockCheck'), apply = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  function preview() {
    const data = new FormData(form);
    const date = text(data, 'date');
    const start = minutes(text(data, 'start'));
    const length = Number(text(data, 'minutes'));
    form.toggleAttribute('data-edited', selected.length !== picks.length || selected.some((item, i) => subjectId(item) !== subjectId(picks[i])));
    const named = selected.map((ref) => resolveItem(lib, ref, date));
    const blocked = named.some((item) => !item || item.done || item.blocked);
    const contexts = new Set(named.flatMap((n) => n?.task?.context ? [n.task.context.trim().toLowerCase()] : []));
    const inputsValid = date && Number.isInteger(start) && length > 0 && start + length <= 1440;
    const first = selected[0];
    const slot = first && 'occurrenceId' in first ? opportunity(lib, first.occurrenceId, date) : undefined;
    const passed = inputsValid && past(date, start);
    const gap = passed && !slot ? host.nextGap(date, length, replace?.id) : undefined;
    const reason = passed ? `That start time has passed. ${gap == null ? 'Pick another time.' : `Next opening: ${clock(gap)}.`}`
      : contexts.size > 1 ? 'Use a separate block for each context.' : slot && (!slot.eligible || start < slot.start || start + length > slot.end || length > slot.remaining ||
      !slot.split && length !== slot.remaining || lib.free.some((f) => f.date === date && start < f.end && start + length > f.start))
        ? slot.eligible ? `Choose ${slot.split ? 'up to ' : ''}${slot.remaining} min in ${clock(slot.start)}–${clock(slot.end)} outside protected time.` : 'Not available that day.'
        : '';
    const conflict = inputsValid && !reason ? host.checkTime(date, start, length, replace?.id) : undefined;
    const verified = host.verifiedHours;
    const now = host.time;
    const inside = date === now.date && verified && start >= verified.start && start + length <= verified.end;
    check.classList.toggle('error', !!reason || !!conflict || blocked);
    check.textContent = !inputsValid ? 'Choose a start and finish within the day.' : reason ? reason : conflict ? `Overlaps ${conflict}.` : blocked
      ? 'One action isn’t available on this date.' : `${clock(start)}–${clock(start + length)} · ${inside ? 'Open in day plan' : 'Manual time · check availability'}`;
    apply.disabled = !!reason || !!conflict || !selected.length || !!blocked || !inputsValid;
    const deadline = host.focusDeadline;
    const overlaps = !apply.disabled && inside && deadline != null && start < deadline && start + length > now.minute;
    const pausesNow = overlaps && start <= now.minute;
    if (overlaps) check.textContent += pausesNow ? ' · Saving pauses focus now.' : ` · Focus will pause at ${clock(start)}.`;
    apply.textContent = (replace ? 'Save block' : 'Add block') + (pausesNow ? ' & pause focus' : '');
    return { named, slot, date, contexts, length };
  }
  // A running round can be paused or reach a boundary during editing. Leave
  // the pick list and its focused controls in place on these clock updates.
  check.addEventListener('timechange', preview);
  function render() {
    const { named, slot, date, contexts, length } = preview();
    lineup.innerHTML = named.map((item, i) => `<div class="life-row"><b class="life-number">${i + 1}</b>
      ${item?.task ? `<button type="button" class="life-main" data-edit="${i}" aria-label="Edit ${escape(item.title)}"><strong>${escape(item.title)}</strong>
        <small>${escape(item.done ? 'Done' : item.blocked ? 'Waiting: ' + item.blocked : item.task.context ?? '')}</small></button>`
        : `<div class="life-main">${escape(item?.title ?? 'Not available')}</div>`}
      ${routine ? '' : `<div class="life-actions">${i > 0 ? `<button type="button" data-up="${i}" aria-label="Move ${escape(item?.title ?? '')} earlier">Earlier</button>` : ''}
      <button type="button" data-remove="${i}" aria-label="Remove ${escape(item?.title ?? '')} from block">Remove</button></div>`}</div>`).join('')
      || '<p class="life-empty">Pick one or more tasks below.</p>';
    if (!choices) {
      byId('blockTotals').textContent = slot ? `${slot.remaining} min left · ${slot.split ? 'can split' : 'one session'}` : '';
      return;
    }
    const added = new Set(selected.map(subjectId));
    const available = candidates.filter((t) => !added.has('task:' + t.id) && (!t.later || t.later <= date));
    choices.innerHTML = available.map((task) => {
      const different = contexts.size && task.context && !contexts.has(task.context.trim().toLowerCase());
      return `<button type="button" class="life-pick" data-pick="${escape(task.id)}"${different ? ' disabled' : ''}><span>${escape(task.title)}</span>
        <small>${escape(task.context ?? '')}${task.context ? ' · ' : ''}${task.minutes ? task.minutes + ' min' : 'Unestimated'}${different ? ' · Different context' : ''}</small></button>`;
    }).join('') || `<small>${selected.length ? 'No other ready tasks for this day.' : 'Add a task or choose a different day.'}</small>`;
    const total = named.reduce((sum, n) => sum + (n?.task?.minutes || 0), 0);
    const unknown = named.filter((n) => !n?.task?.minutes).length;
    byId('blockTotals').textContent = [total ? `${total} min estimated` : '', unknown ? `${unknown} unestimated` : '',
      total > length ? 'More than the budget. Unfinished tasks stay open.' : ''].filter(Boolean).join(' · ');
  }
  form.oninput = render;
  form.addEventListener('click', (event) => {
    const node = (event.target as Element).closest<HTMLButtonElement>('[data-pick],[data-up],[data-remove],[data-edit]');
    if (!node || node.disabled) return;
    const { pick, up, remove, edit: index } = node.dataset;
    if (index !== undefined) {
      const ref = selected[+index];
      const task = 'taskId' in ref && host.data.tasks.find((t) => t.id === ref.taskId && !t.archived);
      return task ? edit(task) : error('Task changed. Reopen the block.');
    }
    if (pick) selected.push({ taskId: pick });
    if (up) selected.splice(+up - 1, 0, ...selected.splice(+up, 1));
    if (remove) selected.splice(+remove, 1);
    form.dispatchEvent(new Event('input'));
    const next = (pick ? choices : lineup)?.querySelector<HTMLElement>('button:not(:disabled)') ??
      (apply.disabled ? choices?.querySelector<HTMLElement>('button:not(:disabled)') : apply);
    next?.focus();
  });
  render();
}

function stop(host: PersonalHost, block: SmallBlock) {
  host.commit({ op: 'day.stop', input: target(block) }, () => host.show('today'));
}
export function finish(host: PersonalHost, task: Errand) {
  host.commit({ op: 'tasks.complete', input: target(task) }, () => host.celebrate(task.title));
}

export function blockRow(host: BlockHost, block: SmallBlock, choose: Choice) {
  const { date, start, minutes, started } = block;
  const end = start + minutes;
  const ctx = host.time;
  const { ready, open, items } = queue(host.data, block);
  const eligible = date === ctx.date && start <= ctx.minute && ctx.minute < end;
  const current = ready[0], task = current?.task;
  const clash = host.checkTime(date, Math.max(start, date === ctx.date ? ctx.minute : 0), end - Math.max(start, date === ctx.date ? ctx.minute : 0), block.id);
  const back = () => host.show(date === ctx.date ? 'today' : 'later');
  const edit = () => planBlock(host, block.items, date, start, minutes, block);
  const live = !!started && eligible;
  const show = (id: string) => openOccurrence(host, id, date, back);
  const when = `${date !== ctx.date ? dayText(date, ctx) + ' · ' : ''}${clock(start)}–${clock(end)}`;
  const label = blockLabel(host.data, block);
  const action = !current ? '<small>Nothing ready · check holds</small>' : !eligible || started || clash ? ''
    : choose(host.focus ? 'Pause focus &amp; start' : 'Start block', () => host.start(block), 'primary');
  const status = clash ? `<span class="error">Overlaps ${escape(clash)}. Check the time.</span>` : '';
  const details = (item: Errand) => editTask(host, item, back, { inBlock: back });
  const title = (item: Errand) => choose(escape(item.title), () => details(item), 'life-edit', 'Edit ' + item.title);
  const names = (items: typeof ready) => items.map((item) => item.task ? title(item.task) : escape(item.title)).join(' → ');
  const next = ready[1] ? `<small>Next · ${names(ready.slice(1))}</small>` : '';
  const detail = live && current ? `<div class="life-active"><div class="life-main">
      ${task ? `${title(task)}${task.checkpoint?.next ? `<small>${escape(task.checkpoint.next)}</small>` : ''}` : `<h3>${escape(current.title)}</h3>`}
      ${next}</div><div class="life-actions">${task ? `${taskLink(host.data, task)}${choose('Done', () => finish(host, task), 'primary waypoint')}${choose('Later…', () => defer(host, task, back))}` : choose('Log progress', () => show(current.occurrence!), 'primary waypoint')}</div></div>`
    : `<div class="life-preview">${names(ready)}</div>`;
  return `<article class="life-block${live ? ' is-live' : ''}"><div class="life-bar"><div class="life-main"><b>${escape(when)}</b>
    <span class="life-meta">${live ? `${end - ctx.minute} min left · ${items.length - open.length}/${items.length} closed` : `${minutes} min · ${escape(label)}`}</span>${status}</div>
    <div class="life-actions">${action}${started ? choose('Stop block', () => stop(host, block), 'soft') : choose('Edit block', edit, 'soft')}
      ${!started && current?.occurrence ? choose('Progress', () => show(current.occurrence!)) : ''}</div></div>
    ${live || block.items.length > 1 || !current ? detail : task ? `<div class="life-actions">${taskLink(host.data, task)}${choose('Task details', () => details(task))}${choose('Done', () => finish(host, task))}</div>` : ''}
    ${open.filter((item) => item.blocked).map((item) => `<small>${item.task ? title(item.task) : escape(item.title)}: ${escape(item.blocked!)}${item.task?.waiting ? ' · ' + reviewLine(item.task, ctx.date) : ''}</small>`).join(' · ')}</article>`;
}

function reviewLine(task: Errand, date: string) {
  const hint = reviewHint(task, date);
  return hint ? `<span class="life-meta${needsCheck(task, date) ? ' life-due' : ''}">${escape(hint)}</span>` : '';
}

export function taskRow(host: PersonalHost, task: Errand, choose: Choice, back: () => void, onDay: boolean) {
  const ctx = host.time;
  return `<div class="life-row">${task.done ? '<i class="life-done" aria-hidden="true">[x]</i>' : task.waiting ? '<i class="life-held" aria-hidden="true">||</i>' :
    choose('[ ]', () => finish(host, task), 'life-check', 'Finish ' + task.title)}
    ${choose(taskHeader(task, ctx) + reviewLine(task, ctx.date), () => editTask(host, task, back), 'life-main waypoint')}
    <div class="life-actions">${taskLink(host.data, task)}${task.done ? choose('Reopen', () => host.commit({ op: 'tasks.reopen', input: target(task) }, () => host.show(task.today === host.time.date ? 'today' : 'later')))
      : onDay ? choose('Later…', () => defer(host, task, back), '', 'Do later: ' + task.title)
      : choose('Today', () => moveToday(host, task), 'soft', 'Add to today: ' + task.title)}</div></div>`;
}

function moveToday(host: PersonalHost, task: Errand) {
  host.commit({ op: 'tasks.update', input: { ...target(task), task: editable(task), today: true } }, () => host.show('today'));
}
