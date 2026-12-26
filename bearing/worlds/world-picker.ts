import { designs, worldKey, worldNames, type WorldName } from './catalog.ts';
import { byId } from '../desk/paper.ts';

// One top-layer list for both triggers. Browsing never changes the world or
// commits a preference. Only selection does, including the number shortcuts.
export function worldPicker(current: () => WorldName, select: (name: WorldName) => void) {
  const list = byId('worldChoice');
  let anchor: HTMLButtonElement | undefined;
  let anchorBox: DOMRect;
  let prefix = '',
    typedAt = 0;
  const cards = worldNames.map((name, index) => {
    const design = designs[name];
    const card = document.createElement('button');
    card.type = 'button';
    card.dataset.pick = name;
    card.setAttribute('role', 'option');
    card.style.setProperty('--ink', design.ink);
    const image = document.createElement('pre');
    image.setAttribute('aria-hidden', 'true');
    image.textContent = design.miniature;
    card.append(image, design.shortTitle ?? design.title);
    const key = worldKey(index);
    if (key) {
      const hint = document.createElement('kbd');
      hint.textContent = key;
      card.append(hint);
    }
    card.onclick = () => {
      close(true);
      select(name);
    };
    list.append(card);
    return card;
  });

  function mark() {
    const selected = current();
    for (const card of cards) card.setAttribute('aria-selected', String(card.dataset.pick === selected));
    const label = byId('worldSelectLabel');
    if (label) label.textContent = designs[selected].shortTitle ?? designs[selected].title;
  }
  function focus(index: number) {
    for (const [i, card] of cards.entries()) card.tabIndex = i === index ? 0 : -1;
    cards[index].focus({ preventScroll: true });
    cards[index].scrollIntoView({ block: 'nearest' });
  }
  function position() {
    if (!anchor) return;
    if (!anchor.isConnected || !anchor.offsetWidth) return close(false);
    const box = anchor.getBoundingClientRect();
    anchorBox = box;
    const above = box.top > innerHeight - box.bottom;
    const room = above ? box.top : innerHeight - box.bottom;
    list.style.maxHeight = `${Math.max(1, room - 18)}px`;
    list.style.left = `${Math.max(8, Math.min(box.left, innerWidth - list.offsetWidth - 8))}px`;
    list.style.top = `${above ? box.top - list.offsetHeight - 6 : box.bottom + 6}px`;
  }
  function release() {
    anchor?.setAttribute('aria-expanded', 'false');
    anchor = undefined;
    window.removeEventListener('resize', position);
    document.removeEventListener('scroll', scroll, true);
  }
  function scroll(event: Event) {
    if (!anchor || event.target === list) return;
    // Scrolling the trigger into view can deliver a queued event after the
    // click. Only dismiss when the trigger actually moved under the picker.
    const { x, y } = anchor.getBoundingClientRect();
    if (x !== anchorBox.x || y !== anchorBox.y) close(false);
  }
  function close(restore: boolean) {
    const button = anchor;
    if (!button) return;
    list.hidePopover();
    if (restore) button.focus({ preventScroll: true });
  }
  list.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState === 'closed') release();
  });
  list.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.key === 'Tab') {
      close(true);
      return;
    }
    const at = cards.indexOf(event.target as HTMLButtonElement);
    const last = cards.length - 1;
    const key = event.key.toLowerCase();
    const keys = !document.body.classList.contains('no-keys');
    event.preventDefault();
    event.stopPropagation();
    if (key === 'escape') return close(true);
    if (key === 'enter' || key === ' ') {
      if (!event.repeat) cards[at].click();
      return;
    }
    if (key === 'home') return focus(0);
    if (key === 'end') return focus(last);
    if (key === 'arrowleft' || (keys && key === 'k')) return focus(Math.max(0, at - 1));
    if (key === 'arrowright' || (keys && key === 'j')) return focus(Math.min(last, at + 1));
    if (key === 'arrowdown') return focus(Math.min(last, at + 2));
    if (key === 'arrowup') return focus(Math.max(0, at - 2));
    if (keys && /^[1-9]$/.test(key)) return cards[Number(key) - 1]?.click();
    if (key.length !== 1) return;
    prefix = event.timeStamp - typedAt < 750 ? prefix + key : key;
    typedAt = event.timeStamp;
    const match = worldNames.findIndex((id) => designs[id].title.toLowerCase().startsWith(prefix));
    if (match !== -1) focus(match);
  };
  function bind(button: HTMLButtonElement) {
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-controls', list.id);
    button.setAttribute('aria-expanded', 'false');
    // Native light dismissal treats the invoking button as part of its popover.
    button.popoverTargetElement = list;
    button.onclick = (e) => {
      e.preventDefault();
      if (anchor === button) return close(true);
      close(false);
      anchor = button;
      prefix = '';
      mark();
      button.setAttribute('aria-expanded', 'true');
      list.showPopover();
      position();
      focus(worldNames.indexOf(current()));
      window.addEventListener('resize', position);
      document.addEventListener('scroll', scroll, true);
    };
    button.onkeydown = (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        button.click();
      }
    };
  }
  bind(byId<HTMLButtonElement>('worldPicker'));
  return { bind, mark, close };
}
