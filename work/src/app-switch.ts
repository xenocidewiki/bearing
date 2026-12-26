import { logo } from './preview/libraryIcons.ts';

export type Reference = { kind: 'step' | 'personal' | 'shared'; id: string } | { kind: 'overview' | 'library' | 'review' };
export interface DeskRow {
  kind: 'step' | 'personal';
  id: string;
  title: string;
  project: string;
  status: 'done' | 'waiting' | 'open';
}
export interface DeskOverview {
  sample: boolean;
  connected: boolean;
  rows(): DeskRow[];
}
interface Surface {
  name: 'Bearing' | 'Roadmap';
  resume(target?: Reference, desk?: DeskOverview): void;
  overview?(): DeskOverview;
  still?(): boolean;
}
interface Endpoint {
  activate(target?: Reference, desk?: DeskOverview, still?: boolean): void;
  park(): boolean;
  back(): boolean;
  overview?(): DeskOverview;
}
interface PairedFrame extends HTMLIFrameElement {
  join(endpoint: Endpoint): void;
  leave(target?: Reference): void;
  sync(): void;
}

export function appVisible() {
  return !document.hidden && !document.documentElement.hasAttribute('data-parked');
}

// One data-free Back entry covers all open layers, including the second
// document. Hidden frame editors never receive a Back meant for the foreground.
let hasLayer: () => boolean;
let closeLayer: () => void;
let removing = false;
let overlay: HTMLDialogElement | undefined;
let child: Endpoint | undefined;
let frame: PairedFrame | undefined;

export function syncBack() {
  if (frame) return frame.sync();
  if (removing || !hasLayer) return;
  const open = overlay?.open || hasLayer();
  if (open && !history.state?.workLayer) history.pushState({ workLayer: true }, '');
  else if (!open && history.state?.workLayer) {
    removing = true;
    history.back();
  }
}
export function bindBack(open: () => boolean, close: () => void) {
  hasLayer = open;
  closeLayer = close;
  if (window !== window.top) return;
  window.addEventListener('popstate', () => {
    if (!removing && !history.state?.workLayer) {
      if (overlay?.open) {
        if (!child?.back()) flip();
      } else closeLayer();
    }
    removing = false;
    syncBack();
  });
}

let flip: (target?: Reference) => void;
export function switchApp(target?: Reference) { flip(target); }

function wordmark(name: Surface['name']) {
  const button = document.getElementById('app-mark')!;
  const other = name === 'Bearing' ? 'Roadmap' : 'Bearing';
  const boat = '<span class="sign-boat">   *    \n  /|\\   \n /_|_\\  \n  `|`   </span>';
  const face = (label: string) => `<span class="sign-face">${label === 'Bearing' ? boat : logo}<b>${label}</b>
    <svg class="sign-arrow" viewBox="0 0 12 16" width="12" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m2 6 4-4 4 4M2 10l4 4 4-4"/></svg></span>`;
  button.title = `Switch to ${other} (Alt+/)`;
  button.setAttribute('aria-label', `Switch to ${other}`);
  button.setAttribute('aria-keyshortcuts', 'Alt+/');
  button.innerHTML = `<span class="flip-drum" aria-hidden="true">${face(name)}${face(other)}</span>`;
  return (still: boolean) => {
    if (still || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    button.firstElementChild!.animate([
      {transform:'rotateX(-180deg)'}, {transform:'rotateX(9deg)', offset:.8}, {transform:'rotateX(0)'},
    ], { duration: 420, easing: 'cubic-bezier(.32,.02,.16,1)' });
  };
}

// The parent creates exactly one same-origin child. Only that frame element
// carries the callbacks; no opener, storage events, URL payloads or token handoff.
export function installSwitch(surface: Surface) {
  const animate = wordmark(surface.name);
  if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') {
    document.documentElement.classList.add('standalone');
    const mark = document.getElementById('app-mark') as HTMLButtonElement;
    mark.disabled = true;
    mark.title = 'Use npm start to switch apps';
    mark.setAttribute('aria-label', surface.name);
    return;
  }
  const other = surface.name === 'Bearing' ? 'Roadmap' : 'Bearing';
  let origin: HTMLElement | undefined;
  let title = '';
  const endpoint: Endpoint = {
    overview: surface.overview,
    park() {
      origin = document.activeElement as HTMLElement;
      title = document.title;
      document.documentElement.setAttribute('data-parked', '');
      document.dispatchEvent(new Event('pairchange'));
      return !!surface.still?.();
    },
    activate(target, desk, still) {
      if (title) document.title = title;
      document.documentElement.removeAttribute('data-parked');
      document.dispatchEvent(new Event('pairchange'));
      if (origin?.isConnected) origin.focus({ preventScroll: true });
      origin = undefined;
      animate(!!still || !!surface.still?.());
      surface.resume(target, desk);
    },
    back() {
      if (!hasLayer()) return false;
      closeLayer();
      return true;
    },
  };
  if (window.frameElement && 'join' in window.frameElement) {
    frame = window.frameElement as PairedFrame;
    flip = frame.leave;
    frame.join(endpoint);
  } else {
    let pending: Reference | undefined;
    let still = false;
    let view: PairedFrame;
    const reveal = () => {
      if (!overlay?.open || !child) return;
      view.hidden = false;
      view.focus({ preventScroll: true });
      child.activate(pending, surface.overview?.(), still);
      pending = undefined;
    };
    const leave = (target?: Reference) => {
      if (!overlay?.open) return;
      const paused = child?.park();
      overlay.close();
      if (!child) {
        view.onload = null;
        overlay.remove();
        overlay = undefined;
      }
      endpoint.activate(target, child?.overview?.(), paused);
      syncBack();
    };
    flip = (target) => {
      if (overlay?.open) return leave(target);
      pending = target;
      still = endpoint.park();
      if (!overlay) {
        overlay = document.createElement('dialog');
        overlay.id = 'app-pair';
        overlay.setAttribute('aria-label', other);
        overlay.innerHTML = `<section><p role="status">Opening ${other}…</p><button type="button">Back to ${surface.name}</button></section>`;
        overlay.querySelector('button')!.onclick = () => leave();
        overlay.oncancel = event => { event.preventDefault(); leave(); };
        view = document.createElement('iframe') as PairedFrame;
        view.title = other;
        view.hidden = true;
        view.leave = leave;
        view.sync = syncBack;
        view.join = endpoint => {
          child = endpoint;
          view.previousElementSibling!.remove();
          if (overlay?.open) reveal();
          else endpoint.park();
        };
        view.onload = () => {
          if (child) return;
          overlay!.querySelector('p')!.textContent = `${other} unavailable. Run npm run build and restart the local server.`;
          view.remove();
        };
        view.src = '/paired-' + other.toLowerCase();
        overlay.append(view);
        document.body.append(overlay);
      }
      document.title = other;
      overlay.showModal();
      syncBack();
      reveal();
    };
  }
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.getModifierState('AltGraph') ||
        !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.code !== 'Slash' || event.key === 'Dead') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) flip();
  }, true);
  document.addEventListener('mousedown', event => {
    if ((event.target as Element).closest('[data-switch-app]') && document.activeElement?.matches('input,textarea,select,[contenteditable]')) event.preventDefault();
  });
  document.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLElement>('[data-switch-app]');
    if (!button) return;
    const kind = button.dataset.switchApp;
    const id = button.dataset.ref;
    if (id && (kind === 'step' || kind === 'shared' || kind === 'personal')) flip({kind, id});
    else if (kind === 'overview' || kind === 'library' || kind === 'review') flip({kind});
    else flip();
  });
}
