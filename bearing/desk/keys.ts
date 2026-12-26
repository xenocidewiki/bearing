import {
  byId,
  closePanel,
  dismissPanel,
  escape,
  keepEdit,
  panel,
} from './paper.ts';
import { sectionShortcut } from './sections.ts';

export interface Command {
  label: string;
  run: () => void;
  key?: string;
  words?: string;
  keepsEdit?: boolean;
}

export function keymap(
  commands: (includeProjects?: boolean) => Command[],
  enabled: () => boolean,
  capture: () => void,
  hideCapture: () => void,
  leaveWorld: () => void,
) {
  // Commands borrow focus without moving the workspace or its selection.
  const form = byId<HTMLFormElement>('commands');
  const input = byId<HTMLInputElement>('query');
  const list = byId('matches');
  const trigger = document.querySelector<HTMLButtonElement>('[data-do=commands]')!;
  let origin: HTMLElement | undefined;
  function hide(restore = true) {
    form.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    list.replaceChildren();
    input.value = '';
    if (restore && origin?.isConnected) origin.focus({ preventScroll: true });
    origin = undefined;
  }
  trigger.onpointerdown = () => {
    if (form.hidden) origin = document.activeElement as HTMLElement;
  };
  byId('closeCommands').onclick = () => hide();
  function leaveCommands(e: Event) {
    const target = e.target as Element;
    if (!form.hidden && !form.contains(target) && !trigger.contains(target)) hide(false);
  }
  document.addEventListener('focusin', (e) => {
    // On pointer down don't shift the intended hit target before click.
    if (!(e.target as Element).matches(':active')) leaveCommands(e);
  });
  document.addEventListener('click', leaveCommands, true);
  function palette() {
    if (!form.hidden) return hide();
    origin ??= document.activeElement as HTMLElement;
    const all = commands(true);
    let selected = 0;
    let results: Command[] = [];
    form.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    input.focus();
    form.onsubmit = (e) => {
      e.preventDefault();
      run(selected, true);
    };
    // Scroll only the results, never the search bar or the page behind it.
    function reveal(item: Element) {
      const box = item.getBoundingClientRect(), bounds = list.getBoundingClientRect();
      const over = box.top + Math.min(box.height, bounds.height) - bounds.bottom;
      if (box.top < bounds.top - 1) list.scrollTop += box.top - bounds.top;
      else if (over > 1) list.scrollTop += over;
      else return false;
      return true;
    }
    function run(i: number, keyboard = false) {
      const action = results[i];
      if (!action) return;
      // After scrolling away, the first Enter reveals the command, not commits it.
      if (keyboard && reveal(list.children[i])) return;
      hide();
      // Picking a destination means "go there", never toggle it off. Use
      // the rail's normal path, including its unsaved-edit protection.
      const destination = action.key && sectionShortcut(action.key);
      if (destination) return destination.click();
      if (!action.keepsEdit && keepEdit()) return;
      action.run();
    }
    function highlight() {
      for (const item of list.children)
        item.setAttribute('aria-selected', String(item.id === `command-${selected}`));
      const picked = list.children[selected];
      for (const target of [input, list]) {
        if (picked) target.setAttribute('aria-activedescendant', picked.id);
        else target.removeAttribute('aria-activedescendant');
      }
      if (picked) reveal(picked);
    }
    function filter() {
      const query = input.value.toLowerCase().trim();
      const terms = query.split(/\s+/);
      // Prefer literal names to aliases and abbreviations. Keep original order on ties.
      function score(cmd: Command) {
        const name = cmd.label.toLowerCase();
        if (cmd.key && (enabled() || cmd.key.startsWith('Alt+')) && cmd.key.toLowerCase() === query) return -4;
        if (name === query) return -3;
        if (name.startsWith(query)) return -2;
        const words = cmd.words?.toLowerCase();
        if (words && ` ${words} `.includes(` ${query} `)) return -1;
        let weight = 0;
        for (const term of terms) {
          if (name.startsWith(term)) continue;
          if (name.includes(term)) weight++;
          else if (words?.includes(term)) weight += 2;
          else {
            let pos = 0;
            for (const letter of term) {
              const at = name.indexOf(letter, pos);
              if (at < 0) return Infinity;
              pos = at + 1;
            }
            weight += 3;
          }
        }
        return weight;
      }
      results = !terms[0]
        ? all
        : all
            .map((cmd) => ({ cmd, rank: score(cmd) }))
            .filter((hit) => hit.rank < Infinity)
            .sort((a, b) => a.rank - b.rank)
            .map((hit) => hit.cmd);
      selected = 0;
      list.innerHTML =
        results
          .map(
            ({ label, key }, i) =>
              `<div role="option" id="command-${i}" data-match="${i}"><span>${escape(label)}</span>${key && (enabled() || key.startsWith('Alt+')) ? `<kbd>${escape(key)}</kbd>` : ''}</div>`,
          )
          .join('') || '<p>No matching command.</p>';
      highlight();
    }
    input.oninput = filter;
    list.onclick = (e) => {
      const hit = (e.target as Element).closest<HTMLElement>('[data-match]');
      if (hit) run(Number(hit.dataset.match));
    };
    form.onkeydown = (e) => {
      // The listbox can receive focus itself, including by tabbing in Chrome.
      if (e.altKey && e.code === 'KeyI') return;
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') ||
          (e.key === '?' && enabled() && !input.value)) {
        e.preventDefault();
        hide();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (e.target !== input && e.target !== list) input.focus();
        selected = (selected + (e.key === 'ArrowUp' ? -1 : 1) + results.length) % Math.max(1, results.length);
        highlight();
      } else if (e.key === ' ' && e.target === list) {
        e.preventDefault();
      } else if (e.key === 'Enter' && (e.target === input || e.target === list)) {
        e.preventDefault();
        if (!e.repeat) run(selected, true);
      }
    };
    filter();
  }
  const retreat = byId<HTMLDialogElement>('retreat');
  const drawer = byId<HTMLDialogElement>('sectionDrawer');
  document.addEventListener('keydown', (e) => {
    // Tabbing past a native dialog's last control can target the document
    // body. Never dispatch shortcuts to the work behind a modal.
    if (e.defaultPrevented || e.isComposing || e.repeat || retreat.open || drawer.open) return;
    if (!byId('quick').hidden && e.key === 'Escape') {
      e.preventDefault();
      hideCapture();
      return;
    }
    if (e.altKey && e.code === 'KeyI' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (!form.hidden) hide();
      leaveWorld();
      capture();
      return;
    }
    const target = e.target as HTMLElement;
    const cinema = document.body.classList.contains('cinema');
    const view = cinema ? undefined : panel.dataset.view;
    const inDock = !cinema && (panel.contains(target) || (!!view && target === document.body));
    const filter = inDock && target.matches('input.filter');
    if (filter && (e.key === 'Escape' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const field = target as HTMLInputElement;
      if (e.key === 'Escape' && field.value) {
        field.value = '';
        field.dispatchEvent(new Event('input'));
      }
      const rows = visibleRows();
      const button = e.key === 'ArrowUp' ? rows.at(-1) : rows[0];
      button?.focus();
      if (button && e.key === 'Enter') button.click();
      return;
    }
    if (e.key === 'Escape' && inDock) {
      e.preventDefault();
      dismissPanel();
      return;
    }
    const typing = target.matches(
      'input:not([type=checkbox]), textarea:not([readonly]), select, [contenteditable]',
    );
    const searchKey = !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '/' || e.key === '?');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      leaveWorld();
      palette();
      return;
    }
    if (typing) {
      if (e.key === 'Escape') target.blur();
      return;
    }
    if (
      !view &&
      !e.altKey &&
      !e.shiftKey &&
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === 'z'
    ) {
      // Browsers can apply native Undo to the last *blurred* textarea.
      // Outside an editor only the visible Desk receipt owns this chord.
      e.preventDefault();
      document.querySelector<HTMLButtonElement>('#receipt:not([hidden]) .revert, #actions [data-do=resumeStep]')?.click();
      return;
    }
    if (e.key === 'Escape' && !byId('dock').hidden) {
      e.preventDefault();
      dismissPanel();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const next = e.key === 'ArrowDown' || (enabled() && e.key === 'j');
    const previous = e.key === 'ArrowUp' || (enabled() && e.key === 'k');
    if (inDock && (next || previous || e.key === 'Home' || e.key === 'End')) {
      let items: HTMLElement[] = visibleRows();
      if (!items.length) {
        if (!next && !previous) return;
        items = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'form button:not(:disabled),form summary,form input[type=checkbox]',
          ),
        ).filter((el) => el.getClientRects().length);
      }
      if (!items.length) return;
      e.preventDefault();
      const parent = target.closest('.dispatch,.row,.ticket')?.querySelector<HTMLElement>('.waypoint');
      const i = items.indexOf(parent ?? target);
      const first = e.key === 'Home' || (i < 0 && next);
      const last = e.key === 'End' || (i < 0 && previous);
      items[
        first ? 0 : last ? items.length - 1 : (i + (next ? 1 : -1) + items.length) % items.length
      ].focus();
      return;
    }
    if (!enabled()) return;
    if (searchKey) {
      e.preventDefault();
      const local = view && e.key === '/' && panel.querySelector<HTMLInputElement>('input.filter, #atlasSearch');
      if (local) {
        local.focus();
        local.select();
      } else {
        leaveWorld();
        palette();
      }
      return;
    }
    if (e.key === ' ' && target.closest('button, summary, a, input')) return;
    const letter = e.key.toLowerCase();
    const key =
      e.key === ' '
        ? 'space'
        : e.shiftKey && /^[mbuw]$/.test(letter)
          ? `Shift+${letter.toUpperCase()}`
          : letter;
    // The cursor in Work can be on another project, even after focus moves
    // to a toolbar or blank space. Never send its shortcuts to the open draft.
    if (key === 'e' && view === 'work') {
      // E always means the desk draft, never the highlighted preview.
      if (byId('scratch').hidden || byId<HTMLTextAreaElement>('note').readOnly) return;
      e.preventDefault();
      closePanel(false);
      commands()
        .find((cmd) => cmd.key === 'e')
        ?.run();
      return;
    }
    if (
      view &&
      (['x', 's', 'a', 'e', 'r', 'space', ';'].includes(key) ||
        (key === 'q' && view !== 'discover') ||
        key === 'm')
    )
      return;
    const hit = commands().find((action) => action.key === key);
    if (hit) {
      e.preventDefault();
      const transport = /^[1-9]$/.test(key) || ['d', 't', 'v', 'z', 'f'].includes(key);
      if (!transport) {
        // A fresh Q remembers an expanded world before stepping out of it.
        // If a blocker is already open underneath, just reveal the existing edit.
        if (key !== 'q' || panel.dataset.view) leaveWorld();
        if (cinema && key === 'q' && panel.dataset.view === 'discover') return;
        if (panel.dataset.view && !hit.keepsEdit && key !== 'b' && keepEdit(sectionShortcut(key))) return;
      }
      hit.run();
    }
  });
  return palette;
}

function visibleRows() {
  return Array.from(panel.querySelectorAll<HTMLButtonElement>('button.waypoint')).filter(
    (row) => row.getClientRects().length,
  );
}
