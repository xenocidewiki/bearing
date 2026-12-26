import type { Controller } from '../controller.ts';
import { showUpdateStamp } from '../desk/context.ts';
import { followUpLabel } from '../desk/follow-up.ts';
import { dutyTitles, endDuty, interrupt, toggleCoverage } from './duty.ts';
import { chord, dutyCommand, responseSpace, type DutyCommand } from './duty-keys.ts';
import { handoffFor } from '../desk/handoff.ts';
import type { Block } from '../planning/itinerary.ts';
import { byId, closePanel, disarmDiscard, escape, panel, panelHasDraft, position, revealFocus } from '../desk/paper.ts';
import { queue } from '../../common/library/commands.ts';
import type { SmallBlock } from '../../common/models/library.ts';
import { switchboard } from '../desk/switchboard.ts';
import { closeDrawer } from '../desk/sections.ts';
import { draftExcerpt, returnPlan } from './reentry.ts';
import { move } from '../projects/steps.ts';
import { projectTree, type ProjectTree } from '../projects/tree.ts';
import { clock, dateKey, type Project } from '../desk/workspace.ts';
import type { theater } from '../worlds/theater.ts';

// This view parks the whole workspace, not just the current step. The dock,
// quick capture and draft all stay mounted, including unfinished form inputs.
export function response(
  app: Controller,
  world: ReturnType<typeof theater>,
  plan: () => void,
  work: () => void,
  speed: () => void,
  focusNote: () => void,
  activeBlock: () => SmallBlock | undefined,
) {
  const surface = byId('response');
  const title = byId('callTitle');
  const coming = byId('remainingPlan');
  const more = byId<HTMLDetailsElement>('restOfDay');
  const write = byId('writeParked');
  const alternatives = byId('responseWork');
  let board: ReturnType<typeof switchboard> | undefined;
  let currentTree: ProjectTree | undefined;
  let scheduled: Project | undefined;
  let block: SmallBlock | undefined;
  let fromInbox = false;
  let protectedEdit = false;
  let canWrite = false;
  let day = '';
  let origin: HTMLElement | undefined;
  let resumeProjects: (() => void) | undefined;
  let resumeControl: HTMLElement | undefined;
  let mode: 'incident' | 'queue' | 'regroup' | undefined;
  let previous: Block[] | undefined;
  let minute = -1;
  let stale = false;

  function run(action: DutyCommand, inboxItem = false) {
    const s = app.state;
    // A shortcut can wake the tab before the first calendar tick of a new day.
    if (!app.sample && dateKey(new Date()) !== s.day) app.refresh();
    if (action === 'coverage') {
      if (s.closed || s.duty || s.regroup) return;
      toggleCoverage(s);
    } else if (action === 'back') {
      if (!s.duty) return;
      endDuty(s, app.now());
    } else {
      closeDrawer();
      disarmDiscard();
      if (!mode) {
        block = activeBlock();
        fromInbox = inboxItem;
      }
      interrupt(s, action, app.now(), !block);
    }
    app.refresh();
  }
  function leaveRegroup() {
    if (board?.keepEdit()) return false;
    delete app.state.regroup;
    return true;
  }
  function decide(next?: () => void) {
    if (!leaveRegroup()) return;
    app.refresh();
    next?.();
  }
  function restore() {
    const openBlock = block && !protectedEdit && panel.dataset.view !== 'upcoming';
    decide(openBlock ? app.upcoming : undefined);
  }
  function binding(id: string, action?: DutyCommand) {
    const button = byId(id);
    const space = !app.state.noKeys && (id === 'returnWork' || id === 'restoreWork');
    const key = action ? chord(app.state.dutyKeys, action) : '';
    if (action) {
      // On the response screen the Alt fallback stays visible even with single keys off.
      const hint = button.querySelector<HTMLElement>('[data-chord]') ?? button.querySelector('kbd')!;
      hint.textContent = space && key ? `or ${key}` : key;
      hint.hidden = !key;
    }
    const sameDraft = id === 'restoreWork' && (protectedEdit || (canWrite && origin === byId('note')));
    const shortcuts = space && sameDraft ? 'Space E' : space && key ? `Space ${key}` : space ? 'Space' : key;
    if (shortcuts) button.setAttribute('aria-keyshortcuts', shortcuts);
    else button.removeAttribute('aria-keyshortcuts');
  }
  function controls() {
    const covering = !!app.state.onQueue;
    const button = byId('cover');
    if (button.getAttribute('aria-pressed') !== String(covering)) {
      button.setAttribute('aria-pressed', String(covering));
      byId('coverLabel').textContent = covering ? 'SOC on' : 'SOC cover';
    }
    button.hidden = !!app.state.closed;
    binding('cover', 'coverage');
    binding('pickUp', 'queue');
    binding('declare', 'incident');
    binding('railIncident', 'incident');
    binding('railQueue', 'queue');
    binding('escalate', 'incident');
    binding('returnWork', 'back');
    binding('restoreWork');
  }
  function writeHere() {
    if (mode !== 'regroup' || !canWrite) return;
    decide(() => {
      closePanel(false);
      focusNote();
    });
  }
  function showParked(active: Project, tree: ProjectTree) {
    const step = active.steps[active.current];
    const s = app.state;
    const saved = s.savePoint;
    byId('parkedAt').textContent =
      !block && saved?.project === active.id && saved.day === s.day && !s.hidden ? ` · ${clock(saved.at)}` : '';
    byId('parkedTitle').textContent = block ? 'Personal block' : tree.title(active);
    const cue = active.awaitingNext
      ? `Last task: ${step.action}`
      : step.done
        ? 'Finished'
        : step.starter === 'active'
          ? `Starter: ${move(step)}`
          : move(step);
    byId('parkedStep').textContent = block
      ? queue(app.library, block).ready[0]?.title ?? 'Personal work'
      : cue === active.title ? '' : cue;
    surface.toggleAttribute('data-personal', !!block);
    const pause = s.timer.left != null ? 'Focus stays paused.' : 'The timer stays off.';
    byId('responsePause').textContent = `${fromInbox ? 'Inbox item stays open.' : 'Work parked.'} ${pause} No break prompts.`;
    byId('returnTimer').textContent = pause;
    const capturing = !byId('quick').hidden;
    const taskEdit = origin?.closest('#taskContext :is(textarea, input, select, button)');
    const projectEdit = origin?.closest('#projectContext textarea');
    protectedEdit = capturing || panelHasDraft() || !!taskEdit || !!projectEdit;
    const edit = byId('openEdit');
    const wrap = !capturing && origin?.closest('#wrapForm');
    surface.toggleAttribute('data-wrap', !!wrap);
    edit.hidden = !protectedEdit;
    if (!protectedEdit) edit.textContent = '';
    if (protectedEdit) {
      const desk = capturing ? 'Inbox capture' : taskEdit ? 'Task update' : projectEdit ? 'Project notes' : '';
      if (desk) edit.textContent = `Return to: ${desk}`;
      else if (wrap) {
        const group = origin?.closest('.day-project')?.getAttribute('aria-label');
        const field = origin?.closest('#reflection') ? 'Reflection'
          : origin?.closest('.project-update') ? 'Project notes'
          : origin?.closest('.reminder-cell') ? 'Private reminder'
          : origin?.closest('.review-tools') ? 'Time review' : origin?.getAttribute('aria-label');
        edit.textContent = 'Return to: ' + [byId('panelTitle').textContent, group, field].filter(Boolean).join(' · ');
      } else {
        const dest = panel.querySelector<HTMLSelectElement>('.project-picker select[name=project]');
        const project = dest?.selectedOptions[0]?.text ?? panel.querySelector('.task-destination')?.textContent;
        const action = panel.querySelector<HTMLInputElement | HTMLTextAreaElement>('[name=action]')?.value.trim();
        const parts = [byId('panelTitle').textContent, project, action && (action.length > 76 ? action.slice(0, 75) + '…' : action)];
        edit.textContent = 'Return to: ' + parts.filter(Boolean).join(' · ');
      }
    }
    if (mode !== 'regroup') return;
    if (block) {
      canWrite = false;
      write.hidden = byId('replanActions').hidden = true;
      byId('alsoWrite').hidden = !protectedEdit;
      byId('restoreLabel').textContent = protectedEdit ? 'Return to editor' : 'Return to personal work';
      binding('restoreWork');
      return;
    }

    const handoff = handoffFor(active, s.day);
    const source = step.trace?.description || (active.steps.length === 1 ? active.trace?.description : '');
    const instruction = step.starter === 'active'
      ? step.action
      : step.finish || (!step.starter && step.hint) ||
        (source && source.length > 160 ? source.slice(0, 159) + '…' : source);
    const point = step.checkpoint;
    const stamp = byId('parkedUpdate');
    stamp.hidden = !point;
    showUpdateStamp(stamp, point, s.hidden);
    byId('parkedCurrent').textContent = point?.current ?? '';
    byId('parkedNow').textContent = handoff.now;
    byId('parkedHold').textContent = step.waiting ?? '';
    byId('parkedFollow').textContent = followUpLabel(step);
    const taskNext = !step.done && point?.next;
    byId('nextCue').textContent = taskNext ? 'Task next' : active.awaitingNext || instruction ? 'Task' : 'Project next';
    byId('parkedNext').textContent = taskNext || (active.awaitingNext
      ? 'Add a task or finish this project.'
      : step.done || step.waiting ? '' : instruction || handoff.next);
    const note = byId<HTMLTextAreaElement>('note');
    const excerpt = draftExcerpt(step.text, note.selectionStart, note.selectionEnd);
    byId('beforeCaret').textContent = excerpt.before;
    byId('atCaret').textContent = excerpt.selected;
    byId('afterCaret').textContent = excerpt.after;
    byId('parkedNote').hidden = !step.text;

    canWrite = !protectedEdit && !step.done && !step.waiting;
    const sameDraft = canWrite && origin === note;
    byId('restoreLabel').textContent = protectedEdit
      ? 'Return to editor'
      : sameDraft
        ? 'Continue writing'
        : fromInbox ? 'Return to inbox' : 'Return to workspace';
    byId('alsoWrite').hidden = !sameDraft && !protectedEdit;
    byId('findOther').textContent = protectedEdit ? 'Reorder work ↓' : 'Switch or reorder ↓';
    binding('restoreWork');
    board ??= switchboard(alternatives, app, protectedEdit, tree, undefined, restore);
    byId('replanActions').hidden = protectedEdit;
    write.hidden = !canWrite || sameDraft;
    if (s.noKeys) write.removeAttribute('aria-keyshortcuts');
    else write.setAttribute('aria-keyshortcuts', 'E');
  }
  function recommend(active: Project, blocks: Block[], now: number, uncertain: boolean, tree: ProjectTree) {
    const advice = returnPlan(app.state, active, blocks, now, uncertain, tree);
    const priority = byId('priority');
    if (priority.textContent !== advice.now) priority.textContent = advice.now;
    byId('horizon').textContent = advice.next;
    const target = protectedEdit ? undefined : advice.switchTo;
    if (scheduled === target) return;
    scheduled = target;
    // Never repoint a focused button between Space down and Space up.
    const slot = byId('scheduledAction');
    slot.replaceChildren();
    byId('scheduledStep').textContent = '';
    if (!target) return;
    const cue = target.awaitingNext
      ? 'Add a task or finish this project.'
      : move(target.steps[target.current]);
    if (cue !== target.title) byId('scheduledStep').textContent = cue;
    const button = document.createElement('button');
    button.className = 'soft';
    button.textContent = `Switch to ${tree.title(target)}`;
    button.onclick = () => {
      if (leaveRegroup()) app.jump(target.id);
    };
    slot.append(button);
  }
  function timeline(blocks: Block[], now: number, uncertain: boolean, tree: ProjectTree) {
    const hide = app.state.hidden;
    const rows: string[] = [];
    for (const block of blocks) {
      if (block.end <= now) continue;
      const label = block.kind === 'gap' && uncertain ? 'Unverified' : tree.label(block);
      const current = block.start <= now;
      const when = hide ? '' : `<time>${current ? 'Now' : clock(block.start)}–${clock(block.end)}</time>`;
      const left = current && !hide && !uncertain ? ` · ${block.end - now} min left` : '';
      rows.push(`<li data-kind="${block.kind}">${when}<span>${escape(label)}${left}</span></li>`);
    }
    coming.innerHTML = rows.join('') || '<li>Nothing left on today’s calendar.</li>';
  }
  more.ontoggle = () => {
    if (more.open && previous && currentTree) timeline(previous, minute, stale, currentTree);
  };
  function update(active: Project, blocks: Block[], now: number, uncertain: boolean, fast: boolean) {
    const s = app.state;
    const next = s.duty?.kind ?? (s.regroup ? 'regroup' : undefined);
    const entering = next !== mode;
    if (entering) {
      if (!mode) {
        world.leave();
        if (!byId('commands').hidden) byId('closeCommands').click();
        origin = document.activeElement as HTMLElement;
        if (panel.dataset.view === 'work') resumeProjects = position('work').resume?.();
        if (origin.matches('body, #railIncident, #railQueue, #toggleSections, #declare, #pickUp')) {
          origin = panel.querySelector<HTMLElement>('[autofocus], #panelTitle') ?? byId('action');
        }
        world.suspend(true);
      }
      if (scheduled) {
        scheduled = undefined;
        byId('scheduledAction').replaceChildren();
        byId('scheduledStep').textContent = '';
      }
      // Another call can interrupt regroup itself. Park its live editor just
      // like the underlying workspace, including the title, checkbox and caret.
      if (mode === 'regroup' && next) {
        const focused = document.activeElement;
        resumeControl = focused instanceof HTMLElement && alternatives.contains(focused)
          ? focused : alternatives.querySelector<HTMLInputElement>('.rank-create [name=title]') ?? undefined;
      }
      mode = next;
      surface.hidden = !mode;
      document.body.classList.toggle('responding', !!mode);
      previous = undefined;
      if (board && !mode) {
        board = undefined;
        alternatives.replaceChildren();
        if (panel.dataset.view === 'work') {
          // Re-ranking changes the badges. Restore the original search or
          // selection, not whatever was focused on the response surface.
          resumeProjects?.();
          origin = document.activeElement as HTMLElement;
        } else if (((panel.dataset.view === 'priorities' || panel.dataset.view === 'pick') && !panelHasDraft()) || panel.dataset.view === 'atlas')
          closePanel(false);
      }
      if (!mode) {
        currentTree = undefined;
        resumeProjects = undefined;
        resumeControl = undefined;
        block = undefined;
        fromInbox = false;
        world.suspend(false);
        if (origin === byId('note')) focusNote();
        else if (origin?.isConnected && origin.getClientRects().length) {
          origin.focus({ preventScroll: true });
          if (origin === byId('action')) origin.closest('main')!.scrollTop = 0;
          else if (origin.closest('#wrapForm')) revealFocus();
          else origin.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } else {
          byId('action').focus({ preventScroll: true });
          byId('action').closest('main')!.scrollTop = 0;
        }
        origin = undefined;
        return;
      }
      surface.dataset.mode = mode;
      const choosing = mode === 'regroup';
      title.textContent = mode === 'regroup' ? 'Pick up the thread' : dutyTitles[mode];
      byId('liveDuty').hidden = choosing;
      byId('regroup').hidden = !choosing;
      byId('escalate').hidden = mode !== 'queue';
      byId('dutySpeed').hidden = !app.sample || s.hidden;
      surface.scrollTop = 0;
      more.open = false;
      title.setAttribute(
        'aria-describedby',
        choosing ? 'openEdit parkedTitle parkedStep priority restoreWork' : 'openEdit parkedTitle returnWork',
      );
    }
    if (!mode) return;
    if (entering || day !== s.day || !currentTree) {
      day = s.day;
      currentTree = projectTree(s.projects);
      byId('returnLabel').textContent =
        mode === 'queue' && !s.regroup && s.duty?.day === day
          ? fromInbox ? 'Return to inbox' : 'Back to parked work'
          : 'End response & regroup';
      showParked(active, currentTree);
    }
    const rate = fast ? 'Normal speed' : 'Fast-forward';
    if (byId('dutySpeed').textContent !== rate) byId('dutySpeed').textContent = rate;
    if (minute === now && previous === blocks && stale === uncertain) return;
    minute = now;
    previous = blocks;
    stale = uncertain;
    if (mode === 'regroup') {
      if (block) {
        const running = activeBlock()?.id === block.id;
        byId('priority').textContent = running ? 'Personal block in progress' : 'Personal block ended';
        byId('horizon').textContent = running && !s.hidden ? `Until ${clock(block.start + block.minutes)}` : '';
      } else recommend(active, blocks, now, uncertain, currentTree);
      if (more.open) timeline(blocks, now, uncertain, currentTree);
    } else {
      const duty = s.duty!;
      const elapsed = Math.floor(app.now() - duty.since);
      byId('responseTime').textContent = s.hidden || day !== duty.day || elapsed < 0 ? ''
        : `Started ${clock(duty.since)} · ${elapsed || '<1'} min in response`;
      const meeting = blocks.find((b) => b.kind === 'meeting' && b.end > now);
      byId('dutyClock').textContent = s.hidden
        ? ''
        : uncertain
          ? 'Calendar unverified'
          : meeting
            ? `${meeting.start <= now ? 'Now' : clock(meeting.start)} · ${meeting.title}`
            : '';
    }
    if (entering) {
      if (mode === 'regroup' && resumeControl) {
        resumeControl.focus();
        resumeControl = undefined;
      } else {
        if (document.activeElement === title) title.blur();
        title.focus({ preventScroll: true });
      }
    }
  }
  const space = responseSpace();
  let held = '';
  function handlePress(e: KeyboardEvent) {
    // A writing shortcut or native Enter can move focus into a text field
    // on keydown. Keep repeats out of that field until the key is released.
    if (held && e.key.toLowerCase() === held) {
      if (!e.repeat) held = '';
      if (e.repeat || e.type === 'keyup') {
        e.preventDefault();
        e.stopPropagation();
        return true;
      }
    }
    const atTitle = e.target === title || e.target === surface || e.target === document.body;
    // J/K moves focus to a task, not the destination of the Space shortcut.
    // Enter opens the task. Keep native Space on controls like + Main and Move.
    const browsing = mode === 'regroup' && e.target instanceof Element && e.target.matches('.rank-target');
    const intent = space(e, !!mode && (atTitle || browsing) && !app.state.noKeys);
    if (!intent) return false;
    e.preventDefault();
    e.stopPropagation();
    if (intent === 'exit') {
      if (mode === 'regroup') restore();
      else run('back');
    }
    return true;
  }
  window.addEventListener('keyup', handlePress, true);

  // Explicit modified chords are usable from an editor, a game and a break.
  // Never let a key pressed here reach the parked task or a game handler.
  window.addEventListener(
    'keydown',
    (e) => {
      if (handlePress(e)) return;
      const action = dutyCommand(app.state.dutyKeys, e);
      if (action === 'back' && !app.state.duty) return;
      if (action === 'coverage' && (mode || app.state.closed)) return;
      if (action) {
        e.preventDefault();
        e.stopPropagation();
        run(action);
      } else if (mode) {
        e.stopPropagation();
        if (e.repeat || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
        if (mode === 'regroup') {
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) held = 'enter';
          board?.press(e);
          if (e.defaultPrevented || e.target instanceof HTMLInputElement) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            title.focus();
            return;
          }
        }
        if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) held = 'enter';
        if (e.altKey || e.ctrlKey || e.metaKey || e.getModifierState('AltGraph') || app.state.noKeys) return;
        const key = e.key.toLowerCase();
        if (key === 'e' && mode === 'regroup' && (canWrite || protectedEdit)) {
          e.preventDefault();
          held = key;
          if (protectedEdit) decide();
          else writeHere();
        } else if (mode === 'regroup' && !block && !protectedEdit && (key === 'g' || key === 'p')) {
          e.preventDefault();
          held = key;
          decide(key === 'g' ? plan : work);
        } else if (key === 'f' && app.sample && !app.state.hidden) speed();
      }
    },
    true,
  );
  // Clicking a duty button shouldn't take the editor's place as the return point.
  byId('cover').onmousedown = byId('declare').onmousedown = byId('pickUp').onmousedown = (event) => {
    if (document.activeElement?.matches('input, textarea, select, [contenteditable]')) event.preventDefault();
  };
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-interrupt]')) {
    button.onmousedown = (event) => event.preventDefault();
    button.onclick = () => run(button.dataset.interrupt === 'queue' ? 'queue' : 'incident');
  }
  byId('cover').onclick = () => run('coverage');
  byId('railQueue').onclick = byId('pickUp').onclick = () => run('queue');
  byId('railIncident').onclick = byId('declare').onclick = byId('escalate').onclick = () => run('incident');
  byId('returnWork').onclick = () => run('back');
  byId('restoreWork').onclick = restore;
  write.onclick = writeHere;
  byId('replanDay').onclick = () => decide(plan);
  byId('otherWork').onclick = () => decide(work);
  byId('findOther').onclick = () => {
    board?.focus();
    alternatives.scrollIntoView({ block: 'start' });
  };
  byId('dutySpeed').onclick = speed;
  return { update, controls, run };
}
