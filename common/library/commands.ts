import { DecisionError, ensure, existing, fields, numberIn, validDate,
  type Change, type Context, type Library, type Result, type SmallBlock, type Subject } from '../models/library.ts';
import { changeWork } from './tasks.ts';
import { changeRoutine, materialize, opportunity } from './routines.ts';
import { recordReview } from './weekly.ts';

export function subjectId(ref: Subject) {
  return 'taskId' in ref ? `task:${ref.taskId}` : `repeat:${ref.occurrenceId}`;
}

export function resolveItem(lib: Library, ref: Subject, date: string) {
  if ('taskId' in ref) {
    const task = lib.tasks.find((item) => item.id === ref.taskId);
    if (!task || task.archived) return;
    return { title: task.title, task, done: !!task.done, blocked: task.waiting ||
      (task.later && task.later > date ? `Deferred to ${task.later}` : undefined) };
  }
  const slot = lib.occurrences.find((item) => item.id === ref.occurrenceId);
  const projected = opportunity(lib, ref.occurrenceId, date);
  if (!projected && !slot) return;
  return { title: slot?.rule.title ?? projected!.title, occurrence: ref.occurrenceId,
    done: !!(slot?.done || slot?.skipped || projected?.finished),
    blocked: slot?.moved && (slot.rule.cadence === 'after' ? date < slot.moved : date !== slot.moved)
      ? 'Moved to ' + slot.moved : undefined };
}

export function queue(lib: Library, block: SmallBlock) {
  const items = block.items.map((ref) => resolveItem(lib, ref, block.date)).filter((item) => !!item);
  const open = items.filter((item) => !item.done);
  const ready = open.filter((item) => !item.blocked);
  return { items, open, ready };
}
export function isOpen(block: SmallBlock, ctx: Pick<Context, 'date' | 'minute'>) {
  return !block.stopped && (block.date > ctx.date || (block.date === ctx.date && block.start + block.minutes > ctx.minute));
}

function place(lib: Library, input: Extract<Change, { op: 'day.place' }>['input'], ctx: Context): Result {
  fields(input, 'date start minutes items replace');
  const { date, start, minutes, items, replace } = input;
  let old: SmallBlock | undefined;
  if (replace !== undefined) {
    fields(replace, 'id revision');
    old = existing(lib.blocks, replace);
    ensure(!old.started && !old.stopped, 'Only an unstarted block can move.');
  }
  ensure(validDate(date) && date >= ctx.date, 'Choose today or a later day.');
  ensure(numberIn(start, 0, 1439) && numberIn(minutes, 1, 1440 - start), 'Choose a time that fits within one day.');
  const end = start + minutes;
  ensure(date !== ctx.date || end > ctx.minute, 'That time has passed. Choose another opening.');
  ensure(Array.isArray(items) && items.length > 0 && items.length <= 50, 'Choose between 1 and 50 actions.');
  const selected = new Set<string>();
  let context: string | undefined;
  for (const ref of items) {
    fields(ref, 'taskId occurrenceId');
    ensure(Object.keys(ref).length === 1 && typeof ('taskId' in ref ? ref.taskId : ref.occurrenceId) === 'string', 'Choose a task or routine.');
    const id = subjectId(ref);
    ensure(!selected.has(id), 'An action can appear only once in a block.');
    selected.add(id);
    if ('occurrenceId' in ref) {
      const slot = opportunity(lib, ref.occurrenceId, date);
      ensure(slot && slot.eligible && !slot.finished, 'This occurrence is unavailable. Check the next opportunity.');
      ensure(start >= slot.start && end <= slot.end, 'Choose a time in the routine’s window.');
      ensure(minutes <= slot.remaining, `Only ${slot.remaining} minutes remain for this routine.`);
      ensure(items.length === 1, 'Book a routine separately from other actions.');
      ensure(slot.split || minutes === slot.remaining, 'This repeat needs the full window.');
      ensure(!lib.free.some((f) => f.date === date && start < f.end && end > f.start), 'You kept that time free.');
    } else {
      const item = resolveItem(lib, ref, date);
      ensure(item && !item.done && !item.blocked, item?.blocked || 'This task is no longer available.', 409);
      const next = item.task?.context?.trim().toLowerCase();
      if (next) {
        ensure(!context || context === next, 'Use a separate block for each context.');
        context = next;
      }
    }
  }
  for (const block of lib.blocks) {
    if (block === old || !isOpen(block, ctx)) continue;
    ensure(block.date !== date || block.start >= end || block.start + block.minutes <= start, 'That time already has a block.');
    ensure(!block.items.some((item) => selected.has(subjectId(item))), 'Already planned. Move the existing block instead.');
  }
  for (const item of items) if ('occurrenceId' in item) materialize(lib, item.occurrenceId, date);
  const block = { id: old?.id ?? crypto.randomUUID(), revision: (old?.revision ?? 0) + 1, date, start, minutes, items };
  if (old) lib.blocks[lib.blocks.indexOf(old)] = block;
  else lib.blocks.push(block);
  return { blockId: block.id };
}

function decide(lib: Library, change: Change, ctx: Context): Result {
  switch (change.op) {
    case 'day.place': return place(lib, change.input, ctx);
    case 'day.start': case 'day.stop': case 'day.remove': {
      fields(change.input, 'id revision');
      const block = existing(lib.blocks, change.input);
      ensure(!block.stopped, 'This block has ended.', 409);
      if (change.op === 'day.remove') {
        ensure(!block.started, 'Stop this block instead.');
        lib.blocks.splice(lib.blocks.indexOf(block), 1);
      } else {
        if (change.op === 'day.start') {
          ensure(!block.started && isOpen(block, ctx) && ctx.date === block.date && ctx.minute >= block.start, 'Start inside the planned time.');
          ensure(queue(lib, block).ready.length, 'No actions are ready in this block.', 409);
          block.started = ctx.now.toISOString();
        } else {
          ensure(block.started, 'This block has not started.');
          block.stopped = ctx.now.toISOString();
        }
        block.revision++;
      }
      return { blockId: block.id };
    }
    case 'routines.save': case 'routines.pause': case 'occurrences.move': case 'occurrences.skip':
    case 'occurrences.progress': case 'occurrences.complete': case 'day.keepFree': case 'day.restore':
      return changeRoutine(lib, change, ctx);
    case 'review.record': return recordReview(lib, change.input, ctx);
    case 'tasks.complete': case 'tasks.reopen': case 'tasks.create': case 'tasks.update': case 'tasks.defer': case 'tasks.review':
    case 'inbox.capture': case 'inbox.resolve': case 'inbox.edit':
    case 'reminders.set': case 'reminders.dismiss': case 'reminders.snooze':
      return changeWork(lib, change, ctx);
    default: throw new DecisionError('Unknown command.');
  }
}

/** Same validation and semantics for a browser workspace and the local SQLite writer. */
export function apply(lib: Library, change: Change, ctx: Context): Result {
  fields(change, 'op input');
  ensure(change.input && typeof change.input === 'object' && !Array.isArray(change.input), 'A command needs an input.');
  const held = change.op === 'tasks.update' && !!lib.tasks.find((t) => t.id === change.input.id)?.waiting;
  const result = decide(lib, change, ctx);
  const archive = change.op === 'tasks.review' && change.input.decision.kind === 'archive';
  const holdChanged = change.op === 'tasks.update' && held !== !!change.input.task.waiting;
  if (archive || holdChanged || change.op === 'tasks.complete' || change.op === 'tasks.defer' || change.op.startsWith('occurrences.')) {
    for (const block of lib.blocks) {
      if (!isOpen(block, ctx)) continue;
      // Restore never rebooks time. A hold can stay in an unstarted plan,
      // but changing it must not silently resume work in a running block.
      if (archive || holdChanged) {
        if (!archive && !block.started) continue;
        const index = block.items.findIndex((ref) => 'taskId' in ref && ref.taskId === result.taskId);
        if (index < 0) continue;
        if (block.items.length === 1) {
          block.stopped = ctx.now.toISOString();
          block.revision++;
          continue;
        }
        block.items = block.items.filter((_, i) => i !== index);
      }
      const { open, ready } = queue(lib, block);
      if ((block.started && !ready.length) ||
        open.every((item) => item.occurrence ? !!item.blocked : !!item.task?.later && item.task.later > block.date))
        block.stopped = ctx.now.toISOString();
      if (block.stopped || archive || holdChanged) block.revision++;
    }
  }
  lib.revision++;
  return result;
}
