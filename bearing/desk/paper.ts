import { sign } from './wayfinding.ts';
import type { Step } from './workspace.ts';
import { markOptionalDates } from '../../common/components/dates.ts';

export const modEnter = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd+Enter' : 'Ctrl+Enter';

const glyphs = {
  stack: '//',
  inbox: '[+]',
  plus: '+',
  x: 'x',
  down: 'v',
  left: '<',
  right: '>',
  settings: '[=]',
  pen: '/',
  edit: '[/]',
  expand: '[ ]',
  collapse: '][',
  enter: '<-',
  speed: '>>',
  calendar: '[~]',
  moon: ' )',
  locate: '@',
  page: '~/',
  flag: '|>',
  play: '>',
  pause: '||',
  check: 'x',
  done: '[x]',
  small: '><',
  undo: '<-',
  cup: 'u)',
  clock: '@',
  compass: '^',
  eye: '-',
  up: '^',
  arrow: '->',
};
export type Glyph = keyof typeof glyphs;
export function icon(name: Glyph): string {
  return `<i data-icon="${name}" aria-hidden="true">${escape(glyphs[name])}</i>`;
}
export function escape(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
export const panel = byId('panel');
export function panelHasDraft() {
  return panel.dataset.view !== 'preferences' && !!panel.querySelector('input[name], textarea, select');
}
// Review answers and preferences already persist on input. Other forms may
// still contain uncommitted text even when focus has moved onto a button.
function hasEdits() {
  const view = panel.dataset.view;
  if (!view || view === 'preferences' || view === 'review') return false;
  if (panel.querySelector('form[data-edited]')) return true;
  for (const field of panel.querySelectorAll('input[name], textarea[name], select[name]')) {
    if (field instanceof HTMLSelectElement) {
      const initial = field.querySelector<HTMLOptionElement>('option[selected]')?.index ?? 0;
      if (field.selectedIndex === initial) continue;
    } else if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
      if (field.checked === field.defaultChecked) continue;
    } else if (
      (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) &&
      field.value === field.defaultValue
    )
      continue;
    return true;
  }
  return false;
}
export function keepEdit(destination?: HTMLButtonElement) {
  if (!hasEdits()) return false;
  confirmEdit(false, destination);
  return true;
}

// Close and navigation share one decision. Never replace Close under the
// pointer with Discard, or make a repeated Escape destructive.
function confirmEdit(closing: boolean, destination?: HTMLButtonElement) {
  disarmDiscard();
  const form = panel.querySelector('form')!;
  const save = form.querySelector<HTMLButtonElement>('button[type=submit]');
  const task = form.querySelector<HTMLElement>('[name=action]');
  const canContinue = !closing && save && task;
  const decision = document.createElement('div');
  decision.className = 'edit-decision';
  decision.innerHTML = `<b role="status">${task ? 'Unsaved task' : 'Unsaved changes'}</b>
    ${canContinue ? '<button type="button" class="soft">Save &amp; continue</button>' : ''}
    <button type="button" class="keep-editing">Keep editing</button>
    <button type="button" class="danger">${closing ? 'Discard changes' : 'Discard'}</button>`;
  panel.querySelector('.sheet-top')!.append(decision);
  const stay = decision.querySelector<HTMLButtonElement>('.keep-editing')!;
  const field = document.activeElement instanceof HTMLElement && form.contains(document.activeElement)
    ? document.activeElement : task ?? form.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]), textarea, select');
  stay.onclick = () => {
    disarmDiscard();
    (field ?? byId('panelTitle')).focus();
    revealFocus();
  };
  // Only resume an explicit destination, never replay a task or timer action.
  if (canContinue) decision.querySelector<HTMLButtonElement>('.soft')!.onclick = () => {
    disarmDiscard();
    form.requestSubmit(save);
    if (!form.isConnected && destination && (!destination.dataset.section || panel.dataset.view !== destination.dataset.section))
      destination.click();
  };
  decision.querySelector<HTMLButtonElement>('.danger')!.onclick = () => {
    disarmDiscard();
    if (!destination) return leavePanel();
    closePanel(false);
    destination.click();
  };
  stay.focus({ preventScroll: true });
}
const dock = byId('dock');
const sections = byId('sections');
// Lookup state lasts only while browsing: never store searches or selection in
// the work document, or share them across a return to Desk or a workspace swap.
interface Position {
  id?: string;
  query?: string;
  lane?: 'open' | 'held' | 'done';
  atlasAction?: 'add' | 'path' | { step: Step; toggle: boolean };
  resume?: () => () => void;
  scroll?: number;
}
const positions = new Map<string, Position>();
export function position(view: 'work' | 'board' | 'atlas' | 'plan'): Position {
  let saved = positions.get(view);
  if (!saved) positions.set(view, saved = {});
  return saved;
}
function showSection(view = 'desk') {
  sections.querySelector('[aria-current]')?.removeAttribute('aria-current');
  const selected = sections.querySelector<HTMLElement>(`[data-section="${view}"]`)
    ?? (dock.getAttribute('role') === 'complementary' ? sections.querySelector<HTMLElement>('[data-section="desk"]') : null);
  selected?.setAttribute('aria-current', 'page');
  if (selected?.offsetHeight) selected.scrollIntoView({ block: 'nearest' });
}
let origin: HTMLElement | null = null;
let back: (() => void) | undefined;

// An alternative opened from a form can return to that form on cancel.
// A successful submission still closes the dock, not the previous form.
export function returnOnCancel(open?: () => void, label = 'Back') {
  back = open;
  const dismiss = panel.querySelector<HTMLButtonElement>('.dismiss')!;
  dismiss.textContent = open ? `Esc · ${label}` : 'Esc · Close';
  dismiss.setAttribute('aria-label', open ? label : 'Close');
}
export function disarmDiscard() {
  panel.querySelector('.edit-decision')?.remove();
}
panel.addEventListener('input', disarmDiscard);
panel.addEventListener('keydown', (event) => {
  if (event.repeat && event.key === 'Enter' && event.target instanceof HTMLButtonElement)
    event.preventDefault();
}, true);
export function dismissPanel() {
  const stay = panel.querySelector<HTMLButtonElement>('.keep-editing');
  if (stay) return stay.click();
  if (panel.dataset.view === 'inbox') {
    const disclosure = panel.querySelector<HTMLDetailsElement>('.dispatch.open details[open], .life-incoming.is-open details[open]');
    if (disclosure) {
      disclosure.open = false;
      disclosure.querySelector('summary')?.focus();
      return;
    }
    const item = panel.querySelector<HTMLButtonElement>(':is(.dispatch-title, .life-main)[aria-expanded=true]');
    if (item) return item.click();
  }
  if (panel.querySelector('.dismiss') && hasEdits()) return confirmEdit(true);
  leavePanel();
}
function leavePanel() {
  if (back) back();
  else closePanel();
}
export function closePanel(restore = true) {
  if (dock.hidden) return;
  back = undefined;
  positions.clear();
  dock.hidden = true;
  showSection();
  panel.removeAttribute('data-view');
  panel.removeAttribute('data-section');
  panel.replaceChildren();
  panel.onclick = null;
  if (restore) {
    const target = origin?.isConnected && origin !== document.body && !sections.contains(origin) && origin.getClientRects().length
      ? origin : byId(document.body.classList.contains('wrapped') ? 'briefTitle' : 'action');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  }
  origin = null;
}
// Toggle at the command boundary. A live update may render the same view again.
export function togglePanel(view: string, open: () => void) {
  return () => {
    if (panel.dataset.view === view) closePanel();
    else open();
  };
}
export type Choice = (label: string, handler: () => void, style?: string, description?: string) => string;
export function submit(text: string) {
  return `<button type="submit" class="primary">${escape(text)}</button>`;
}
export function filterBox(id: string, label: string, query = '') {
  return `<div class="filter-line"><kbd>/</kbd><input type="search" class="filter" id="${id}" aria-label="${label}" placeholder="${label}" value="${escape(query)}"></div>`;
}
export function field(label: string, name: string, value: string, extras = '') {
  return `<label>${escape(label)}<input name="${name}" value="${escape(value)}" ${extras}></label>`;
}
// Keep the native picker for keyboard and touch, but let its visible value wrap
// so two long paths that differ at the end are distinguishable before saving.
export function projectPicker(label: string, name: 'parentId' | 'project', options: string, focus = false) {
  return `<label>${label}<span class="project-picker"><span aria-hidden="true"></span><select name="${name}" ${focus ? 'autofocus' : ''}>${options}</select></span></label>`;
}
export function option(value: string, label: string, selected?: string) {
  return `<option value="${escape(value)}" ${value === selected ? 'selected' : ''}>${escape(label)}</option>`;
}
export function text(form: FormData, name: string) {
  return String(form.get(name) ?? '').trim();
}
export function error(message: string) {
  byId('error').textContent = message;
  byId('error').scrollIntoView({ block: 'nearest' });
}

export function invalid(field: HTMLInputElement | HTMLTextAreaElement, message: string) {
  const alert = byId('error');
  field.closest('label')!.after(alert);
  alert.textContent = message;
  field.setAttribute('aria-invalid', 'true');
  field.setAttribute('aria-describedby', alert.id);
  field.focus();
  revealFocus();
  field.addEventListener('input', () => {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
    if (alert.previousElementSibling?.contains(field)) alert.textContent = '';
  }, { once: true });
}

// Older WebKit doesn't size textareas to their content. Only measure visible
// fields on edit, disclosure or width changes. The main draft has its own cap.
if (!CSS.supports('field-sizing', 'content')) {
  const size = (field: HTMLTextAreaElement) => {
    if (field.id === 'note' || !field.getClientRects().length) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  };
  function fit(container: Element) {
    for (const field of container.querySelectorAll('textarea')) size(field);
  }
  document.addEventListener('input', (e) => {
    if (e.target instanceof HTMLTextAreaElement) size(e.target);
  });
  document.addEventListener(
    'toggle',
    (e) => {
      if (e.target instanceof HTMLDetailsElement && e.target.open) fit(e.target);
    },
    true,
  );
  const widths = new WeakMap<Element, number>();
  const observe = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      if (widths.get(target) === contentRect.width) continue;
      widths.set(target, contentRect.width);
      fit(target);
    }
  });
  observe.observe(panel);
  observe.observe(byId('taskContext'));
  new MutationObserver(() => fit(panel)).observe(panel, { childList: true });
  // An expanded row group has no measurable cells until hidden is removed.
  new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (target instanceof HTMLElement && !target.hidden && target.childElementCount) fit(target);
    }
  }).observe(panel, { subtree: true, attributeFilter: ['hidden'] });
}

// Full-page views replace the workspace; other views share space with it.
// Escape sender and user text before composing markup for `choice`.
export function sheet(
  title: string,
  build: (choice: Choice) => string,
  save?: (data: FormData) => void,
  view = 'tool',
  presentation?: 'page' | 'drawer',
) {
  back = undefined;
  const actions: Array<() => void> = [];
  const choice: Choice = (label, handler, style = '', description = '') => {
    const i = actions.push(handler) - 1;
    return `<button type="button" class="${style}" data-choice="${i}" ${description ? `aria-label="${escape(description)}"` : ''}>${label}</button>`;
  };
  const backgroundRefresh =
    view !== 'tool' && panel.dataset.view === view && !panel.contains(document.activeElement);
  const previous = panel.dataset.view;
  if (previous === 'work') delete position('work').resume;
  if (dock.hidden) origin = document.activeElement as HTMLElement;
  else if (previous && previous !== view) {
    const leaving = positions.get(previous);
    if (leaving) leaving.scroll = dock.scrollTop;
  }
  // Editors opened from a workspace keep its surface and navigation context.
  const section = view === 'project' ? 'work' : view === 'calendar' ? 'plan'
    : view === 'tool' ? panel.dataset.section ?? 'desk' : view;
  const page = presentation ? presentation === 'page'
    : ['review', 'inbox', 'atlas', 'board', 'work', 'project', 'plan', 'priorities', 'setup', 'calendar', 'preferences'].includes(view) ||
      (view === 'tool' && !dock.hidden && dock.getAttribute('role') === 'main');
  dock.hidden = false;
  panel.dataset.view = view;
  panel.dataset.section = section;
  dock.setAttribute('role', page ? 'main' : 'complementary');
  showSection(section);
  const heading =
    view === 'review'
      ? ''
      : `<div class="sheet-top"><h2 id="panelTitle" tabindex="-1">${escape(title)}</h2>${sign(view)}${choice('Esc · Close', dismissPanel, 'dismiss', 'Close')}</div>`;
  panel.innerHTML =
    heading + `<form autocomplete="off">${build(choice)}<p id="error" role="alert" class="error"></p></form>`;
  const form = panel.querySelector('form')!;
  markOptionalDates(form);
  for (const select of form.querySelectorAll<HTMLSelectElement>('.project-picker select')) {
    const show = () => {
      select.previousElementSibling!.textContent = select.selectedOptions[0].text;
    };
    select.addEventListener('change', show);
    form.addEventListener('reset', () => queueMicrotask(show));
    show();
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    save?.(new FormData(form));
  };
  panel.onclick = (e) => {
    const button = (e.target as Element).closest<HTMLElement>('[data-choice]');
    if (button) actions[Number(button.dataset.choice)]();
  };
  dock.scrollTop = 0;
  if (!backgroundRefresh) {
    const first =
      form.querySelector<HTMLElement>('[autofocus]') ??
      form.querySelector<HTMLElement>('.waypoint.picked') ??
      form.querySelector<HTMLElement>('.selected .waypoint,.dispatch.open .waypoint') ??
      form.querySelector<HTMLElement>('.waypoint, .feature') ??
      byId('panelTitle');
    first.focus({ preventScroll: true });
    if (first.classList.contains('waypoint')) first.scrollIntoView({ block: 'nearest' });
  }
  const place = positions.get(view);
  if (place?.scroll !== undefined && previous !== view) {
    const scroll = place.scroll;
    delete place.scroll;
    queueMicrotask(() => {
      if (!form.isConnected) return;
      dock.scrollTop = scroll;
      revealFocus();
    });
  }
  return form;
}

// A control can disappear between two taps, leaving a different action (even
// Delete) under the finger. WebKit may report both clicks with detail === 1.
export function guardReflow(root: HTMLElement, actions: string) {
  const dismiss = '.reminder-done, .danger';
  let previous: { x: number; y: number; at: number; area: DOMRect; action: Element } | undefined;
  function guard(event: MouseEvent) {
    const { clientX: x, clientY: y, timeStamp: at } = event;
    const target = event.target as Element;
    if (previous && event.detail && at - previous.at < 500) {
      const { left, right, top, bottom } = previous.area;
      const overLabel = x >= left && x <= right && y >= top && y <= bottom;
      const dx = Math.abs(x - previous.x), dy = Math.abs(y - previous.y);
      // A saved reminder can span the whole cell. Guard nearby taps on
      // Done/Remove, not a deliberate switch or a move across the cell.
      const displaced = previous.action.matches('.reminder-value')
        ? dx <= 24 && dy <= 24 && target.closest(dismiss)
        : !previous.action.getClientRects().length || previous.action.matches(dismiss) || target.closest('.danger');
      if ((!dx && !dy) || (overLabel && displaced)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
    }
    // With a keyboard resize, Chromium can count a tap in a different
    // textarea as a double-click and leave the caret in the previous field.
    if (event.type === 'mousedown' && event.detail > 1 && target instanceof HTMLTextAreaElement &&
        target !== document.activeElement && !target.value && target.closest('.work-table')) {
      event.preventDefault();
      target.focus();
    }
    if (event.type === 'click') {
      const action = event.detail && target.closest(actions);
      previous = action ? { x, y, at, area: action.getBoundingClientRect(), action } : undefined;
    }
  }
  root.addEventListener('mousedown', guard, true);
  root.addEventListener('click', guard, true);
  root.addEventListener('input', () => { previous = undefined; });
  root.addEventListener('keydown', (event) => {
    previous = undefined;
    if (event.repeat && event.key === 'Enter' && event.target instanceof HTMLButtonElement && event.target.matches(actions))
      event.preventDefault();
  }, true);
}

// Prefer the complete reminder, then its field and actions, then just the
// focused control when a landscape keyboard leaves less than one row.
export function revealFocus() {
  const target = document.activeElement;
  if (!(target instanceof HTMLElement) || target.closest('.sheet-top, .board-rail')) return;
  const scroller = target.closest<HTMLElement>('.review-body, #dock, main, #sections');
  if (!scroller) return;
  let visible = target;
  const reminder = target.closest<HTMLElement>('.follow-up');
  if (reminder) {
    const entry = target.closest<HTMLElement>('.reminder-entry');
    if (reminder.offsetHeight <= scroller.clientHeight) visible = reminder;
    else if (entry && entry.offsetHeight <= scroller.clientHeight) visible = entry;
  }
  visible.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// A keyboard, sidebar or rotation can change either dimension without a
// focus event. Observe only the currently affected scroll surface.
const resize = new ResizeObserver((entries) => {
  const active = document.activeElement;
  if (!active || !entries.some(({ target }) => target.contains(active))) return;
  // Chromium adjusts its own scroll anchor after the resize callback. Reveal
  // against the final viewport so opening the keyboard can't scroll twice.
  requestAnimationFrame(() => {
    if (active === document.activeElement) revealFocus();
  });
});
resize.observe(dock);
resize.observe(sections);
resize.observe(document.querySelector('main')!);

let messageTimer = 0;
function clearNotice() {
  if (!messageTimer) return;
  clearTimeout(messageTimer);
  messageTimer = 0;
  byId('notice').textContent = '';
}
// Keep the status row in place until the pointer has completed its click.
document.addEventListener('click', clearNotice, true);
document.addEventListener('keydown', clearNotice, true);
export function notify(message: string) {
  clearTimeout(messageTimer);
  byId('notice').textContent = message;
  messageTimer = window.setTimeout(clearNotice, 3400);
}
