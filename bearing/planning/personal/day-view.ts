import { escape, sheet, type Choice } from '../../desk/paper.ts';
import { clock } from '../../desk/workspace.ts';
import { needsCheck, reviewRank } from '../../../common/priorities/triage.ts';
import { cueRow, datePart, editTask, reminder } from './actions.ts';
import { blockRow, taskRow, type BlockHost } from './blocks.ts';
import type { Tab } from './host.ts';
import { monday, type Context, type Errand, type Library, type SmallBlock } from '../../../common/models/library.ts';
import { isOpen } from '../../../common/library/commands.ts';
import { blockLabel, running } from './schedule.ts';
import { openOccurrence, routineSection } from './routine-view.ts';
import { activeCues, reviewHint } from '../../../common/library/tasks.ts';

function visibleToday(task: Errand, date: string) {
  return !task.archived && !task.done && (task.today === date || (task.later ? task.later <= date : !!task.due && datePart(task.due) <= date));
}
export function dailyLine(lib: Library, ctx: Context) {
  const parts = [];
  const live = running(lib, ctx);
  let next: SmallBlock | undefined;
  if (live) parts.push(`${blockLabel(lib, live)} · ${live.start + live.minutes - ctx.minute} min left`);
  else for (const block of lib.blocks) {
    if (block.date === ctx.date && isOpen(block, ctx) && (!next || block.start < next.start)) next = block;
  }
  let checks = 0, best = Infinity, tasks = 0, title = '';
  let first: Errand | undefined;
  for (const task of lib.tasks) {
    if (needsCheck(task, ctx.date)) {
      checks++;
      const rank = reviewRank(task, ctx.date);
      if (rank < best) {
        first = task;
        best = rank;
      }
    } else if (!live && !next && visibleToday(task, ctx.date)) {
      tasks++;
      title = task.title;
    }
  }
  if (first) parts.push(`${reviewHint(first, ctx.date)} · ${first.title}${checks > 1 ? ` (+${checks - 1})` : ''}`);
  if (live) return parts.join('  /  ');
  const reminders = activeCues(lib, ctx, true).length;
  if (reminders) parts.push(`${reminders} reminder${reminders === 1 ? '' : 's'}`);
  if (next) parts.push(`${clock(next.start)} · ${blockLabel(lib, next)}`);
  else if (tasks) parts.push(tasks === 1 ? title : `${tasks} personal tasks`);
  return parts.join('  /  ');
}

export function achievements(lib: Library | undefined, date: string) {
  if (!lib) return '';
  const done = lib.tasks.filter((t) => t.done === date).map((t) => t.title);
  for (const o of lib.occurrences) if (o.done === date) done.push(o.rule.title);
  if (!done.length) return '';
  return `<div class="life-results"><small>Personal · ${done.length} done</small><ul>${done.map((title) => `<li>${escape(title)}</li>`).join('')}</ul></div>`;
}

function section(title: string, body: string) {
  return body && `<section class="life-section"><h3>${title}</h3><div class="life-list">${body}</div></section>`;
}
function tea(message: string, still: boolean) {
  return `<div class="life-tea${still ? ' still' : ''}" role="status"><pre aria-hidden="true"><i>  (  )</i> .----.\n |    |)\n '----'</pre>
    <div><strong>${escape(message)}</strong><div class="life-meta">Done. Enjoy the breather.</div></div></div>`;
}

function content(host: BlockHost, tab: Tab, choose: Choice) {
  const ctx = host.time, lib = host.data, date = ctx.date;
  const back = () => host.show(tab);
  const routines = routineSection(host, tab, choose);
  if (tab === 'repeats') return routines;
  const today = tab === 'today';
  const cues = activeCues(lib, ctx, today);
  cues.sort((a,b) => a.when.localeCompare(b.when));
  const open = lib.blocks.filter((block) => isOpen(block, ctx));
  const placed = new Map<string, string>();
  for (const block of open) for (const ref of block.items) if ('taskId' in ref) placed.set(ref.taskId, block.date);
  const blocks = open.filter((block) => (block.date === date) === today).sort((a,b) => a.date.localeCompare(b.date) || a.start - b.start);
  const ready: Errand[] = [], candidates: Errand[] = [], finished: Errand[] = [], waiting: Errand[] = [], checks: Errand[] = [];
  const week = monday(date);
  for (const task of lib.tasks) {
    if (task.archived) continue;
    if (task.done) {
      if ((task.done === date) === today) finished.push(task);
      continue;
    }
    if (needsCheck(task, date)) {
      if (today && placed.get(task.id) !== date) checks.push(task);
      continue;
    }
    if (placed.has(task.id)) continue;
    if (visibleToday(task, date) === today) {
      if (task.waiting) waiting.push(task);
      else ready.push(task);
    } else if (today && task.week === week && !task.waiting && !task.later) candidates.push(task);
  }
  const rank = (a: Errand, b: Errand) => reviewRank(a, date) - reviewRank(b, date) ||
    (a.later ?? a.due ?? 'z').localeCompare(b.later ?? b.due ?? 'z');
  ready.sort(rank);
  candidates.sort(rank);
  waiting.sort(rank);
  checks.sort(rank);
  const rows = (tasks: Errand[], onDay = today) => tasks.map((t) => taskRow(host, t, choose, back, onDay)).join('');
  const repeats = lib.occurrences.filter((o) => o.done && (o.done === date) === today);
  const count = finished.length + repeats.length;
  const resolved = count ? `<details class="life-history"><summary>Done${today ? ' today' : ' earlier'} · ${count}</summary>
    ${rows(finished)}${repeats.map((o) => `<div class="life-row"><i class="life-done">[x]</i> ${escape(o.rule.title)}</div>`).join('')}</details>` : '';
  // Keep the receipt of a real booking within reach after the window closes.
  // It does not nominate work for another day or silently credit any minutes.
  const ended = new Set<string>();
  if (today) for (const block of lib.blocks) {
    if (block.date !== date || isOpen(block, ctx)) continue;
    for (const item of block.items) if ('occurrenceId' in item) ended.add(item.occurrenceId);
  }
  const past = lib.occurrences.filter((o) => ended.has(o.id) && !o.done && !o.skipped && (!o.moved || o.moved <= date)
    && !open.some((b) => b.items.some((ref) => 'occurrenceId' in ref && ref.occurrenceId === o.id)));
  const log = past.length ? `<details class="life-history"><summary>Earlier blocks · log progress</summary>${past.map((o) =>
    choose(escape(o.rule.title), () => openOccurrence(host, o.id, date, back), 'life-main waypoint')).join('')}</details>` : '';
  const now = section('Time blocks', blocks.map((b) => blockRow(host, b, choose)).join('')) +
    section(today ? 'Remember' : 'Upcoming reminders', cues.map((cue) => cueRow(host, cue, choose, back)).join('')) +
    section('Follow up', rows(checks)) + section(today ? 'On your list' : 'Open tasks', rows(ready)) + section('Waiting', rows(waiting));
  const first = !now && !routines && !log ? candidates.shift() : undefined;
  const suggested = first ? section('From this week · not booked', taskRow(host, first, choose, back, false) +
    (first.checkpoint?.next ? `<p class="life-meta">Next: ${escape(first.checkpoint.next)}</p>` : '')) : '';
  const optional = candidates.length ? `<details class="life-history"><summary>This week · ${candidates.length} not scheduled</summary>${rows(candidates, false)}</details>` : '';
  const blank = !now && !routines && !log && !suggested ? `<section class="life-blank"><pre aria-hidden="true">   .       .\n_ /\\ _/\\_ _ _</pre>
    <h3>${today ? 'Nothing booked.' : 'No tasks waiting.'}</h3>
    <p>${today ? 'Leave it open, or pick one thing from Later.' : 'Tasks without a day and upcoming reminders appear here.'}</p></section>` : '';
  return `${now}${log}${suggested}${blank}${routines}${optional}${resolved}`;
}

interface DailyActions { connect(): void; privateDay(): void; inbox(): void; storage: string; inboxCount: number; warning: string }
export function showDay(host: BlockHost, tab: Tab, actions: DailyActions, reward?: string) {
  const back = () => host.show(tab);
  const nav = [['today','Today'], ['later','Later'], ['repeats','Repeats']] as const;
  const form = sheet('Upcoming', (choose) => `<div class="personal" data-current-list="${tab}">
      <header class="life-bar life-header"><nav aria-label="Personal tasks" class="life-nav">${nav.map(([key, title]) => choose(title, () => host.show(key), tab === key ? 'is-active' : '')).join('')}
        ${choose('Inbox' + (actions.inboxCount ? ' · ' + actions.inboxCount : ''), actions.inbox)}</nav>
      ${tab === 'repeats' ? '' : `<div class="life-actions">${choose('New task', () => editTask(host, undefined, back, { today: tab === 'today' }), 'primary')}
        ${choose('Remind me', () => reminder(host, back), 'soft')}${choose('Plan a block', () => host.plan([], host.time.date, undefined, undefined, back), 'soft')}</div>`}</header>
      <div class="life-body">${reward && !host.quiet ? tea(reward, host.still) : ''}
      <p id="lifeStatus" class="life-meta" role="status">${escape(actions.warning)}</p>${content(host, tab, choose)}</div>
      <footer class="life-bar"><div class="life-meta">${escape(actions.storage)}</div><div class="life-actions">
      ${host.sample ? choose('My personal day', actions.privateDay, 'soft') : ''}
      ${choose(host.connected ? 'Library settings' : 'Connect library', actions.connect)}
      <button type="button" data-switch-app="${host.connected ? 'library' : 'overview'}">See in Roadmap</button></div></footer>
    </div>`, undefined, 'upcoming', 'page');
  form.querySelector('.life-nav .is-active')?.setAttribute('aria-current','page');
}
