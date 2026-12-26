import type { TaskStatus } from './steps.ts';

function status(target: HTMLElement) {
  return (target.dataset.lane ?? target.dataset.drop) as TaskStatus;
}

export function bindBoardDrag(
  form: HTMLFormElement,
  drop: (id: string, to: TaskStatus) => void,
  titles: Record<TaskStatus, string>,
) {
  const dock = form.closest<HTMLElement>('#dock')!;
  const rail = form.querySelector<HTMLElement>('.board-rail')!;
  const tabs = form.querySelector<HTMLElement>('.board-switch')!;
  const heading = dock.querySelector<HTMLElement>('.sheet-top');
  let tracking = false;
  let dragged = false;

  // A click can follow pointerup even after capture was released by Escape.
  // A fresh press always starts clean; keyboard clicks have no click count.
  form.addEventListener('click', (e) => {
    if (!dragged || !e.detail) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  form.addEventListener('pointerdown', (down) => {
    if (tracking || !down.isPrimary) return;
    dragged = false;
    if (down.button !== 0) return;
    const start = down.target as Element;
    const ticket = start.closest<HTMLElement>('.ticket[data-task]');
    const handle = start.closest<HTMLButtonElement>('.ticket-move');
    if (!ticket || !handle || handle.disabled) return;

    tracking = true;
    const id = ticket.dataset.task!;
    const from = ticket.closest<HTMLElement>('section[data-lane]')!.dataset.lane;
    const { pointerId } = down;
    const session = new AbortController();
    const { signal } = session;
    const capture = { capture: true, signal };
    let x = down.clientX;
    let y = down.clientY;
    let ghost: HTMLElement | undefined;
    let width = 0;
    let target: HTMLElement | undefined;
    let frame = 0;
    let speed = 0;

    function finish() {
      session.abort();
      observer.disconnect();
      tracking = false;
      if (frame) cancelAnimationFrame(frame);
      if (!ghost) return;
      if (start.hasPointerCapture(pointerId)) start.releasePointerCapture(pointerId);
      target?.classList.remove('drop-target');
      ticket!.classList.remove('drag-source');
      form.classList.remove('board-dragging');
      ghost.remove();
    }

    function hit(left: number, top: number) {
      const over = document.elementFromPoint(left, top)?.closest<HTMLElement>(
        '.board-lanes section[data-lane], .board-switch button[data-drop]:enabled',
      );
      if (over && form.contains(over) && status(over) !== from) return over;
    }

    // Each scroll event re-tests the stationary pointer and requests another
    // step only if there's still room to scroll in that direction.
    function update() {
      const next = hit(x, y);
      const bounds = dock.getBoundingClientRect();
      const top = Math.max(0, bounds.top, heading?.getBoundingClientRect().bottom ?? 0,
        rail.getBoundingClientRect().bottom, tabs.getBoundingClientRect().bottom);
      const bottom = Math.min(innerHeight, bounds.bottom);
      const edge = Math.min(60, (bottom - top) / 3);
      speed = 0;
      if (x >= bounds.left && x < bounds.right && y >= top && y < bottom) {
        if (y < top + edge && dock.scrollTop > 0)
          speed = -Math.ceil(14 * (1 - (y - top) / edge));
        else if (y > bottom - edge && dock.scrollTop + dock.clientHeight < dock.scrollHeight)
          speed = Math.ceil(14 * (1 - (bottom - y) / edge));
      }
      if (speed && !frame) frame = requestAnimationFrame(() => {
        frame = 0;
        dock.scrollTop += speed;
      });
      if (next === target) return;
      target?.classList.remove('drop-target');
      target = next;
      target?.classList.add('drop-target');
      ghost!.dataset.destination = target ? titles[status(target)] : 'Cancel';
    }

    // A sheet refresh can replace the form before pointerup or even before
    // capture. Only a pending gesture owns listeners outside its form.
    const observer = new MutationObserver(() => {
      if (!ticket.isConnected || !form.contains(ticket) || ticket.closest('[hidden]')) finish();
    });
    observer.observe(document, { childList: true, subtree: true, attributeFilter: ['hidden'] });
    window.addEventListener('blur', finish, { signal });
    window.addEventListener('pagehide', finish, { signal });
    document.addEventListener('visibilitychange', finish, { signal });
    start.addEventListener('lostpointercapture', (e) => {
      if ((e as PointerEvent).pointerId === pointerId) finish();
    }, { signal });
    window.addEventListener('pointercancel', (e) => {
      if (e.pointerId === pointerId) finish();
    }, capture);
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' && (e.altKey || e.ctrlKey || e.metaKey)) return finish();
      if (!ghost && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') finish();
    }, capture);
    form.addEventListener('selectstart', (e) => e.preventDefault(), { signal });
    form.addEventListener('dragstart', (e) => e.preventDefault(), { signal });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointerId) return;
      if (!(e.buttons & 1)) return finish();
      x = e.clientX;
      y = e.clientY;
      if (!ghost) {
        if (Math.hypot(x - down.clientX, y - down.clientY) < 6) return;
        start.setPointerCapture(pointerId);
        dragged = true;
        width = Math.min(ticket.offsetWidth, 280, innerWidth - 16);
        ghost = document.createElement('div');
        ghost.className = 'board-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.textContent = ticket.querySelector('.waypoint span')!.textContent;
        ghost.dataset.destination = 'Cancel';
        ghost.style.width = `${width}px`;
        document.body.append(ghost);
        ticket.classList.add('drag-source');
        form.classList.add('board-dragging');
        window.addEventListener('scroll', update, capture);
        window.addEventListener('resize', finish, { signal });
      }
      update();
      const left = Math.max(8, Math.min(innerWidth - width - 8, x - width / 2));
      const gap = down.pointerType === 'touch' ? 36 : 16;
      const top = y < innerHeight / 2 ? `${y + gap}px` : `calc(${y - gap}px - 100%)`;
      ghost.style.translate = `${left}px ${top}`;
    }, capture);
    window.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pointerId) return;
      const destination = ghost && hit(e.clientX, e.clientY);
      finish();
      if (destination) drop(id, status(destination));
    }, capture);
  }, true);
}
