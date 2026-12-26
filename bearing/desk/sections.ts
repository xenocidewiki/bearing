import { bindBack, syncBack } from '../../common/navigation/app-switch.ts';
import { byId, dismissPanel, panel, revealFocus } from './paper.ts';

const toggle = byId('toggleSections');
const rail = byId('sections');
const shortcuts = new Map<string, HTMLButtonElement>();
for (const key of rail.querySelectorAll('button[data-section] kbd'))
  shortcuts.set(key.textContent!, key.closest('button')!);
const drawer = byId<HTMLDialogElement>('sectionDrawer');
const small = matchMedia('(max-width: 1050px)');
let collapsed = false;
let editor: HTMLElement | undefined;

// Capture before a pointer press blurs a textarea. WebKit doesn't focus a
// tapped button; relying on activeElement in the click loses the return point.
function remember() {
  const target = document.activeElement;
  editor = target instanceof HTMLElement && (panel.contains(target) || target.matches('input, textarea, select, [contenteditable]'))
    ? target : undefined;
}
function restore() {
  if (editor?.isConnected) editor.focus({ preventScroll: true });
  editor = undefined;
}
function describe() {
  const expanded = small.matches ? drawer.open : !collapsed;
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.setAttribute('aria-controls', small.matches ? drawer.id : rail.id);
  toggle.setAttribute('aria-label', expanded ? 'Menu: hide navigation' : 'Menu: show navigation');
}
export function closeDrawer() {
  if (!drawer.open) return;
  drawer.close();
  describe();
  if (!editor) toggle.focus({ preventScroll: true });
  restore();
}
export function toggleSections() {
  if (drawer.open) return closeDrawer();
  if (small.matches) {
    if (document.activeElement !== toggle && document.activeElement !== document.body) remember();
    drawer.showModal();
    rail.querySelector<HTMLElement>('[aria-current]')?.focus();
  } else {
    collapsed = !collapsed;
    if (collapsed && rail.contains(document.activeElement)) toggle.focus();
    rail.hidden = collapsed;
    restore();
    revealFocus();
  }
  describe();
}
function layout() {
  const focused = rail.contains(document.activeElement) && !drawer.open;
  closeDrawer();
  if (small.matches) drawer.append(rail);
  else document.querySelector('.layout')!.prepend(rail);
  rail.hidden = !small.matches && collapsed;
  if (focused) toggle.focus();
  describe();
}

// Keep one temporary, data-free entry while a sheet or drawer covers Desk.
// Back peels off the top surface and goes through the normal discard guard.
// Closing it ourselves removes that entry, not the user's preceding page.
function handleBack() {
  const dock = byId('dock');
  const commands = byId('commands');
  const response = byId('response');
  const quick = byId('quick');
  const retreat = byId<HTMLDialogElement>('retreat');
  const gallery = byId('worldChoice');
  const watch = byId('watch');
  bindBack(() => drawer.open || retreat.open || !dock.hidden || !commands.hidden || !response.hidden ||
    !quick.hidden || !watch.hidden || gallery.matches(':popover-open'), () => {
    if (!response.hidden) return;
    if (retreat.open) byId('leaveRest').click();
    else if (gallery.matches(':popover-open')) {
      const trigger = document.querySelector<HTMLButtonElement>('[aria-controls=worldChoice][aria-expanded=true]');
      gallery.hidePopover();
      trigger?.focus({ preventScroll: true });
    } else if (drawer.open) closeDrawer();
    else if (!commands.hidden) byId('closeCommands').click();
    else if (!quick.hidden) document.querySelector<HTMLButtonElement>('[data-do=capture]')!.click();
    else if (!watch.hidden) byId('large').click();
    else if (!dock.hidden && !document.querySelector(':modal')) dismissPanel();
  });
  const observer = new MutationObserver(syncBack);
  observer.observe(dock, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(commands, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(response, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(quick, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(drawer, { attributes: true, attributeFilter: ['open'] });
  observer.observe(retreat, { attributes: true, attributeFilter: ['open'] });
  observer.observe(watch, { attributes: true, attributeFilter: ['hidden'] });
  // `toggle` fires in a later task. Back can arrive first on a touch device.
  gallery.addEventListener('beforetoggle', () => queueMicrotask(syncBack));
}

export function sectionShortcut(key: string) {
  return shortcuts.get(key.length === 1 ? key.toUpperCase() : key);
}

export function bindSections() {
  layout();
  handleBack();
  small.addEventListener('change', layout);
  toggle.onpointerdown = remember;
  toggle.onclick = toggleSections;
  byId('closeSections').onclick = closeDrawer;
  drawer.oncancel = (e) => {
    e.preventDefault();
    closeDrawer();
  };
  drawer.onclick = (e) => {
    if (e.target === drawer && e.clientX >= drawer.getBoundingClientRect().right) closeDrawer();
  };
  // A hidden desk must not receive X, Space or other task actions. Modified
  // incident shortcuts are handled first by the response listener on window.
  drawer.onkeydown = (e) => {
    e.stopPropagation();
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ' || e.key === 'Tab') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const buttons = [...rail.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.offsetHeight);
      e.preventDefault();
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'ArrowDown' ? i + 1 : (i < 0 ? buttons.length : i) - 1;
      buttons[(next + buttons.length) % buttons.length].focus();
    } else if (!document.body.classList.contains('no-keys')) {
      const key = e.shiftKey && /^[mbuw]$/i.test(e.key) ? `Shift+${e.key.toUpperCase()}` : e.key.toUpperCase();
      if (key === '[') closeDrawer();
      else {
        const target = sectionShortcut(key);
        if (target?.offsetHeight) target.click();
      }
    }
  };
  rail.onpointerdown = () => {
    if (!drawer.open) remember();
  };
  rail.addEventListener('click', (e) => {
    const button = (e.target as Element).closest('button');
    if (!button) return;
    if (drawer.open) closeDrawer();
    else if (editor) restore();
    else button.focus({ preventScroll: true });
  }, true);
}
