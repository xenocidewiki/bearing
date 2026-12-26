import { bindBoardDrag } from './board-drag.ts';
import { escape } from '../desk/paper.ts';
import type { Target } from '../planning/priorities.ts';
import { deferred, type TaskStatus } from './steps.ts';

export const columns = ['open', 'held', 'done'] as const;
export const titles = { open: 'Open', held: 'On hold', done: 'Done' };

export function bindMoves(
  form: HTMLFormElement,
  targets: Map<string, Target>,
  move: (id: string, status: TaskStatus) => void,
  reason: (id: string, text: string) => void,
  finishReason: (card: HTMLElement, restoreFocus: boolean) => void,
  undo: (() => void) | undefined,
  keys: boolean,
) {
  bindBoardDrag(form, move, titles);
  let selected: { card: HTMLElement; trigger: HTMLElement; edited?: boolean } | undefined;
  const choices = document.createElement('div');
  choices.className = 'ticket-options';
  function close(focus = false) {
    if (!selected) return;
    const { card, trigger, edited } = selected;
    selected = undefined;
    card.querySelector('.ticket-move')!.setAttribute('aria-expanded', 'false');
    choices.remove();
    if (edited) finishReason(card, focus);
    if (focus && !card.hidden) trigger.focus();
  }
  function open(trigger: HTMLElement, edit: boolean) {
    const card = trigger.closest<HTMLElement>('.ticket')!;
    if (selected?.card === card) {
      if (edit) choices.querySelector('input')!.focus();
      else close(true);
      return;
    }
    close();
    selected = { card, trigger };
    const id = card.dataset.task!;
    const { step } = targets.get(id)!;
    const lane = card.closest<HTMLElement>('[data-lane]')!.dataset.lane;
    const labels = { open: lane === 'done' ? 'Reopen' : 'Unblock', held: 'Put on hold', done: 'Mark done' };
    choices.innerHTML = `<div role="group" aria-label="Change status">${columns
      .filter((key) => key !== lane)
      .map((key) => `<button type="button" data-status="${key}">${labels[key]}</button>`).join('')}
      <button type="button" aria-label="Close move options">Close</button></div>
      ${step.starter === 'active' ? '<small>Done finishes the whole task.</small>' : ''}
      ${step.waiting ? `<label>Waiting for <input maxlength="280" name="hold" placeholder="${deferred}" value="${escape(step.waiting === deferred ? '' : step.waiting)}"></label>` : ''}`;
    choices.onclick = (e) => {
      const button = (e.target as Element).closest('button');
      if (!button) return;
      const status = button.dataset.status as TaskStatus | undefined;
      if (status) move(id, status);
      else close(true);
    };
    const buttons = Array.from(choices.querySelectorAll('button'));
    choices.onkeydown = (e) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
      const index = buttons.indexOf(e.target as HTMLButtonElement);
      if (index < 0) return; // Native editing keys in the hold reason.
      const next = e.key === 'ArrowDown' || e.key === 'ArrowRight' || (keys && e.key === 'j');
      const previous = e.key === 'ArrowUp' || e.key === 'ArrowLeft' || (keys && e.key === 'k');
      if (!next && !previous && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const last = buttons.length - 1;
      buttons[e.key === 'Home' ? 0 : e.key === 'End' ? last :
        (index + buttons.length + (next ? 1 : -1)) % buttons.length].focus();
    };
    const input = choices.querySelector('input');
    if (input) input.oninput = () => {
      selected!.edited = true;
      reason(id, input.value);
      input.defaultValue = input.value;
    };
    card.querySelector('.ticket-move')!.setAttribute('aria-expanded', 'true');
    card.querySelector('footer')!.before(choices);
    (edit && input ? input : buttons[0]).focus({ preventScroll: true });
    choices.scrollIntoView({ block: 'nearest' });
  }
  // Search, quick capture and incident response temporarily borrow focus
  // outside the form. Keep the reason and its caret mounted for the return.
  form.addEventListener('focusin', ({ target }) => {
    if (selected && target instanceof Element && !selected.card.contains(target) && !target.matches(':active'))
      close();
  });
  form.addEventListener('click', (e) => {
    if (e.defaultPrevented) return;
    const target = e.target as Element;
    const control = target.closest<HTMLElement>('.ticket-move, .ticket-reason');
    if (control) open(control, control.classList.contains('ticket-reason'));
    else if (!choices.contains(target)) {
      close();
      // Clicking the path or card surface selects it without opening the editor.
      if (!target.closest('button') && window.getSelection()?.isCollapsed)
        target.closest('.ticket')?.querySelector<HTMLElement>('.waypoint')?.focus({ preventScroll: true });
    }
  });
  form.addEventListener('input', (e) => {
    if (e.target === form.querySelector('#boardSearch')) close();
  });
  form.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey) return;
    const target = e.target as HTMLElement;
    if (e.key === 'Escape' && selected && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      close(true);
    } else if (target.matches('input')) {
      if (e.key === 'Enter' && choices.contains(target)) {
        e.preventDefault();
        close(true);
      }
    } else if (undo && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) undo();
    } else if (keys && !e.ctrlKey && !e.metaKey && e.key === 'm') {
      const trigger = target.closest('.ticket') ? target : form.querySelector<HTMLElement>('.waypoint.picked');
      if (trigger) {
        e.preventDefault();
        if (!e.repeat) open(trigger, false);
      }
    }
  });
}
