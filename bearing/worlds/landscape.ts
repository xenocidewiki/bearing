import { appVisible } from '../../common/navigation/app-switch.ts';
import type { Block } from '../planning/itinerary.ts';
import { byId, escape } from '../desk/paper.ts';
import { Display } from './display.ts';
import { drawTrail } from './trail.ts';
import { crossingStart, drawCrossing } from './crossing.ts';
import type { Project } from '../desk/workspace.ts';
import type { Passage } from './passage.ts';
import { designs, worldNames, type WorldName } from './catalog.ts';

interface Drag {
  id: number;
  px: number;
  origin: number;
  block?: Block;
  moved?: boolean;
}

// The foreground, day map and magnified view all inspect the same calendar.
// Inspecting a block never reschedules it.
export function Landscape(
  clock: (t: number) => string,
  inspect: (block: Block | undefined, t: number) => void,
  currentTime: () => number,
) {
  const view = byId('viewport'),
    labels = byId('labels'),
    marker = byId('marker'),
    stamp = byId('stamp'),
    home = byId('home'),
    overview = byId('overview'),
    crossing = byId('crossing'),
    here = byId('here'),
    there = byId<HTMLButtonElement>('there'),
    preview = byId('inspection');
  const reader = byId('dayReader'),
    older = byId<HTMLButtonElement>('earlierBlock'),
    newer = byId<HTMLButtonElement>('laterBlock'),
    readBlock = byId('readBlock'),
    readRange = byId('readRange'),
    readName = byId('readName');
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const coarse = matchMedia('(pointer: coarse)');
  const minLabel = 24;
  view.setAttribute('role', 'group');
  const journey = view.getAttribute('aria-label')!;
  const canvas = byId<HTMLCanvasElement>('trail');
  const trail = new Display(canvas);
  let art = designs[worldNames[0]].timeline;
  let mode: 'leg' | 'day' | 'explore' = 'leg';
  let leg: Passage;
  let active: Project;
  let uncertain = false;
  let savedAt: number | undefined;
  const title = (b: Block) => (uncertain && b.kind === 'gap' ? 'Unverified' : b.title);
  // Store the two samples that made the visible frame. The minute label's
  // clock can be almost a minute behind the traveller when motion stops.
  let visible = false,
    pulse = 0,
    lastPulse = 0,
    pose = 0,
    traveller = 0,
    catchUpMs = 0;
  let width = 0,
    pin = 0,
    scale = 1,
    now = 0,
    center = 0,
    destination = 0,
    frame = 0;
  let allowMotion = true,
    drag: Drag | null = null;
  let blocks: Block[] = [];
  // Remember a minute, not an index: a calendar refresh can split a block.
  let selectedMinute: number | undefined;
  function dayIndex() {
    const t = selectedMinute ?? now;
    const index = blocks.findIndex((b) => b.end > t);
    return index === -1 ? blocks.length - 1 : index;
  }
  function browseBlock(dir: number) {
    const block = blocks[dayIndex() + dir];
    if (!block) return;
    selectedMinute = block.start;
    render();
  }
  older.onclick = () => browseBlock(-1);
  newer.onclick = () => browseBlock(1);
  function inspectSelected() {
    const block = blocks[dayIndex()];
    inspect(block, clamp(Math.floor(selectedMinute ?? now), block.start, block.end - 1));
  }
  readBlock.onclick = inspectSelected;
  const x = (t: number) => pin + (t - center) * scale;
  const at = (t: number) => blocks.find((b) => b.start <= t && t < b.end);
  const timeAt = (px: number) => {
    const t = Math.floor(center + (px - pin) / scale);
    if (mode === 'leg') return leg.index < 0 ? Math.floor(now) : clamp(t, leg.start, leg.end - 1);
    return clamp(t, 0, 1439);
  };
  const elements = new Map<Block, HTMLButtonElement>();
  function paint() {
    if (!leg || !width || !visible || !appVisible()) return;
    const factor = trail.cols / width;
    trail.begin();
    if (mode === 'leg') drawCrossing(trail, art, leg, traveller, pose);
    else drawTrail(trail, art, blocks, leg, traveller, pose, center, pin * factor, scale * factor);
    // Keep the flag pinned to the original minute when the user pans, or
    // when a new meeting splits the block. Never pin it to a different leg.
    if (savedAt != null && (mode !== 'leg' || (savedAt >= leg.start && savedAt < leg.end))) {
      const col = Math.floor(x(savedAt) * factor);
      if (col >= 0 && col < trail.cols) {
        const ink = art.pin;
        const y = mode === 'leg' ? 0 : Math.min(3, trail.rows - 4);
        // A short flag above the current figure, a planted one elsewhere.
        trail.write(col, y, '|>~', ink);
        if (Math.abs(x(traveller) * factor - col) > (mode === 'leg' ? 9 : 6)) {
          trail.put(col, y + 1, '|', ink);
          trail.write(col - 1, y + 2, '_|_', ink);
        }
      }
    }
    trail.flush();
  }
  function pulseOnce() {
    pulse = 0;
    if (!visible || !appVisible() || !allowMotion) return;
    const stamp = performance.now();
    const elapsed = stamp - lastPulse;
    lastPulse = stamp;
    pose += elapsed / 1000;
    const t = currentTime();
    // Rejoin the live clock over four frames, never in the resume event.
    if (elapsed < catchUpMs) {
      traveller += (t - traveller) * elapsed / catchUpMs;
      catchUpMs -= elapsed;
    } else {
      traveller = t;
      catchUpMs = 0;
    }
    paint();
    pulse = window.setTimeout(pulseOnce, 125);
  }
  function motion(name: WorldName, still: boolean) {
    art = designs[name].timeline;
    if (!allowMotion && !still) catchUpMs = 500;
    allowMotion = !still;
    syncPlayback();
  }
  function syncPlayback() {
    clearTimeout(pulse);
    if (allowMotion) {
      lastPulse = performance.now();
      pulseOnce();
    } else paint();
  }
  function describe() {
    const current = blocks[leg.index];
    const next = blocks[leg.next];
    const done = leg.end === leg.start;
    const left = Math.max(0, Math.ceil(leg.end - now));
    const buffer = blocks[leg.index + 1];
    here.dataset.kind = leg.kind;
    there.dataset.kind = next?.kind ?? 'off';
    there.disabled = !next;
    const unscheduled = current?.kind === 'gap';
    const label = unscheduled
      ? title(current)
      : current?.project && current.project !== active.id
        ? 'Calendar'
        : 'Now';
    byId('localTime').textContent = `${label} ${clock(now)}`;
    byId('currentBlock').textContent = unscheduled
      ? active.steps[active.current].done || active.steps[active.current].waiting
        ? 'Free time'
        : active.title
      : (current?.title ?? 'Off hours');
    byId('timeLeft').textContent = done ? 'Day over' : `${left} min left`;
    byId('changeAt').textContent = done
      ? ''
      : current?.project && current.project !== active.id
        ? `Booked to ${clock(leg.end)}`
        : buffer?.kind === 'pad'
          ? `${buffer.end - buffer.start} min to switch`
          : `Until ${clock(leg.end)}`;
    byId('nextTime').textContent = next
      ? `Next ${clock(next.start)}`
      : done
        ? ''
        : `At ${clock(blocks[blocks.length - 1].end)}`;
    byId('nextBlock').textContent = next?.title ?? (done ? '' : 'End of day');
    here.title = current
      ? `${title(current)} / ${clock(current.start)} - ${clock(current.end)}`
      : 'Work hours';
    there.title = next ? `${next.title} / ${clock(next.start)} - ${clock(next.end)}` : '';
  }
  function render() {
    if (!leg || !width) return;
    const compactDay = mode === 'day' && (width <= 695 || coarse.matches || blocks.length * minLabel > width);
    if (compactDay === reader.hidden) {
      const oldControls = compactDay ? labels : reader;
      if (oldControls.contains(document.activeElement)) view.focus({ preventScroll: true });
      reader.hidden = !compactDay;
      labels.inert = compactDay;
    }
    if (mode === 'leg') {
      center = leg.start;
      pin = width * ((crossingStart(trail.cols) + 0.5) / trail.cols);
      scale = (width - pin * 2) / Math.max(1, leg.end - leg.start);
      describe();
      paint();
      return;
    }
    if (mode === 'day') {
      center = blocks[0].start;
      pin = 0;
      scale = width / (blocks[blocks.length - 1].end - center);
    } else {
      pin = Math.round(Math.min(width * 0.19, 200));
      scale = width / Math.max(52, Math.min(165, width / 10));
    }
    const exploring = mode === 'explore';
    const t = exploring ? Math.round(center) : now;
    const selected = at(t);
    const pick = compactDay ? dayIndex() : -1;
    if (compactDay) {
      const block = blocks[pick];
      const range = `${clock(block.start)} – ${clock(block.end)} · ${block.end - block.start} min`;
      const name = title(block);
      if (readName.textContent !== name) readName.textContent = name;
      if (readRange.textContent !== range) readRange.textContent = range;
      readBlock.dataset.kind = block.kind;
      const first = pick === 0;
      const last = pick === blocks.length - 1;
      if ((first && document.activeElement === older) || (last && document.activeElement === newer))
        readBlock.focus({ preventScroll: true });
      older.disabled = first;
      newer.disabled = last;
    }
    const offHours = !exploring && !selected;
    const caption = `${exploring ? 'View' : offHours ? 'Off hours' : 'Now'} ${clock(t)}`;
    const text = exploring && selected && width <= 695 ? `${caption} / ${title(selected)}` : caption;
    if (stamp.textContent !== text) stamp.textContent = text;
    if (exploring) {
      const subject = selected ? title(selected) : 'Off hours';
      const hint = `${caption} · ${subject}. Arrows move 30 minutes. Enter for details.`;
      if (view.getAttribute('aria-label') !== hint) view.setAttribute('aria-label', hint);
    }
    const px = exploring ? pin : x(t);
    const margin = marker.offsetWidth / 2;
    const label = clamp(px, margin, width - margin);
    marker.style.left = `${label}px`;
    marker.style.setProperty('--needle', `${px - label}px`);
    marker.classList.toggle('outside', offHours);
    for (const [block, button] of elements) {
      const left = x(block.start),
        right = x(block.end);
      if (right <= 0 || left >= width) {
        if (document.activeElement === button) view.focus({ preventScroll: true });
        button.remove();
        elements.delete(block);
      }
    }
    // Keep the picture and playhead proportional to time. In the legend,
    // borrow space on each side of a short stop without overlapping buttons.
    let edge = 0;
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      let left = Math.max(0, x(block.start)), right = Math.min(width, x(block.end));
      if (right <= left) continue;
      if (mode === 'day' && !compactDay) {
        const next = blocks[i + 1];
        const reserve = next ? Math.max(0, minLabel - (next.end - next.start) * scale) / 2 : 0;
        left = edge;
        right = clamp(right - reserve, left + minLabel, width - (blocks.length - i - 1) * minLabel);
        edge = right;
      }
      let btn = elements.get(block);
      if (!btn) {
        btn = document.createElement('button');
        btn.className = 'map-label';
        btn.dataset.block = String(i);
        btn.dataset.kind = block.kind;
        const range = `${clock(block.start)} - ${clock(block.end)}`;
        const name = title(block);
        btn.title = name + ' / ' + range;
        btn.setAttribute('aria-label', `${name}, ${range}`);
        btn.innerHTML = `<strong>${escape(name)}</strong><time>${range}</time><i aria-hidden="true">${escape(name.charAt(0))}</i>`;
        const after = [...labels.children].find((child) => Number((child as HTMLElement).dataset.block) > i);
        labels.insertBefore(btn, after ?? null);
        elements.set(block, btn);
      }
      btn.style.left = left + 'px';
      btn.style.width = right - left + 'px';
      btn.classList.toggle('current', i === leg.index);
      btn.classList.toggle('picked', i === pick);
    }
    paint();
  }
  function resize() {
    width = view.clientWidth;
    if (!width) return;
    trail.resize(clamp(Math.min(width / 54, canvas.clientHeight / 10.5), 8, 17));
    render();
  }
  function setMode(next: typeof mode) {
    cancelAnimationFrame(frame);
    frame = 0;
    if (mode === next) return;
    if (view.contains(document.activeElement)) view.focus({ preventScroll: true });
    selectedMinute = undefined;
    mode = next;
    view.setAttribute('aria-label', mode === 'day' ? 'Whole day. Use arrows to browse blocks. Enter for details.' : journey);
    preview.hidden = true;
    home.hidden = mode !== 'explore';
    crossing.hidden = mode !== 'leg';
    labels.hidden = marker.hidden = mode === 'leg';
    overview.querySelector('span')!.textContent = mode === 'day' ? 'Now & next' : 'Whole day';
    marker.classList.toggle('preview', mode === 'explore');
  }
  function toggleDay() {
    setMode(mode === 'day' ? 'leg' : 'day');
    render();
  }
  function go(t: number, animate = false) {
    cancelAnimationFrame(frame);
    frame = 0;
    destination = t;
    const prior = center;
    if (!animate || !allowMotion || Math.abs(t - prior) > 35 || t === prior) {
      center = t;
      render();
      return;
    }
    const start = performance.now();
    function slide(ms: number) {
      const f = clamp((ms - start) / 330, 0, 1);
      center = prior + (t - prior) * (1 - (1 - f) ** 3);
      render();
      frame = f < 1 ? requestAnimationFrame(slide) : 0;
    }
    frame = requestAnimationFrame(slide);
  }
  function step(dir: number) {
    const origin = mode === 'explore' ? (frame ? destination : center) : now;
    if (!dir) {
      setMode('leg');
      return render();
    }
    const animate = mode === 'explore';
    if (labels.contains(document.activeElement)) view.focus({ preventScroll: true });
    preview.hidden = true;
    setMode('explore');
    go(clamp(Math.round(origin) + dir * 30, 0, 1439), animate);
  }
  function update(
    next: Block[],
    t: number,
    passage: Passage,
    project: Project,
    unverified: boolean,
    point?: number,
  ) {
    const refresh = next !== blocks || uncertain !== unverified || active !== project;
    const newLeg = !leg || leg.start !== passage.start || leg.end !== passage.end;
    if (newLeg) {
      traveller = t;
      catchUpMs = 0;
    }
    const changed = refresh || newLeg || Math.floor(now) !== Math.floor(t) || point !== savedAt;
    savedAt = point;
    active = project;
    uncertain = unverified;
    leg = passage;
    if (refresh) {
      if (labels.contains(document.activeElement)) view.focus({ preventScroll: true });
      elements.clear();
      labels.replaceChildren();
      blocks = next;
    }
    now = t;
    if (changed) render();
  }
  here.onclick = () => inspect(blocks[leg.index], now);
  there.onclick = () => {
    const next = blocks[leg.next];
    if (next) inspect(next, next.start);
  };
  const pointerX = (e: PointerEvent) => e.clientX - view.getBoundingClientRect().left;
  view.onpointerdown = (e) => {
    if (
      e.button !== 0 ||
      drag ||
      crossing.contains(e.target as Element) ||
      reader.contains(e.target as Element)
    )
      return;
    cancelAnimationFrame(frame);
    frame = 0;
    const button = (e.target as Element).closest<HTMLElement>('[data-block]');
    view.setPointerCapture(e.pointerId);
    const px = pointerX(e);
    drag = {
      id: e.pointerId,
      px,
      origin: mode === 'explore' ? center : mode === 'day' ? timeAt(px) : now,
      block: button ? blocks[Number(button.dataset.block)] : undefined,
    };
  };
  function showPreview(px: number, text: string) {
    preview.hidden = false;
    preview.textContent = text;
    const margin = preview.offsetWidth / 2 + 3;
    preview.style.left = clamp(px, margin, width - margin) + 'px';
  }
  labels.addEventListener('focusin', (event) => {
    const button = event.target as HTMLButtonElement;
    if (drag) return;
    showPreview(button.offsetLeft + button.offsetWidth / 2, button.title);
  });
  view.addEventListener('focusout', () => { preview.hidden = true; });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') preview.hidden = true;
  });
  view.onpointermove = (e) => {
    const px = pointerX(e);
    if (!drag) {
      if (e.pointerType !== 'mouse') return;
      preview.hidden = crossing.contains(e.target as Element) || reader.contains(e.target as Element);
      if (preview.hidden) return;
      const label = (e.target as Element).closest<HTMLButtonElement>('[data-block]');
      if (label) return showPreview(px, label.title);
      const t = timeAt(px),
        b = at(t);
      showPreview(px, `${clock(t)} / ${b ? title(b) + ' / ' + (b.end - t) + 'm left' : 'Outside plan'}`);
      return;
    }
    if (e.pointerId !== drag.id) return;
    const diff = px - drag.px;
    if (!drag.moved && Math.abs(diff) < 6) return;
    if (!drag.moved && mode !== 'explore') {
      setMode('explore');
      go(drag.origin);
    }
    drag.moved = true;
    go(clamp(drag.origin - diff / scale, 0, 1439));
    preview.hidden = true;
  };
  view.onpointerup = view.onpointercancel = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const move = drag;
    drag = null;
    preview.hidden = true;
    if (e.type === 'pointercancel') return;
    if (move.moved) go(Math.round(center));
    // A legend button selects the same block start as Enter. The picture
    // above it is the time scale, where individual minutes can be picked.
    else if (move.block) inspect(move.block, move.block.start);
    else {
      const t = timeAt(pointerX(e));
      if (!reader.hidden) {
        selectedMinute = t;
        render();
      } else inspect(at(t), t);
    }
  };
  view.onpointerleave = () => {
    preview.hidden = true;
  };
  view.onclick = (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-block]');
    if (btn && e.detail === 0) {
      const b = blocks[Number(btn.dataset.block)];
      inspect(b, b.start);
    }
  };
  view.onkeydown = (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
    if (e.key === 'Enter' && e.target === view && mode !== 'leg') {
      e.preventDefault();
      if (e.repeat) return;
      if (mode === 'day') inspectSelected();
      else {
        // A second key can arrive during the slide. Inspect the requested minute.
        if (frame) go(destination);
        const minute = Math.round(center);
        inspect(at(minute), minute);
      }
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    if (mode === 'day') {
      const index = Number((e.target as HTMLElement).dataset.block ?? dayIndex());
      const last = blocks.length - 1;
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? last :
        clamp(index + (e.key === 'ArrowRight' ? 1 : -1), 0, last);
      if (reader.hidden) elements.get(blocks[next])!.focus({ preventScroll: true });
      else {
        browseBlock(next - index);
        if (e.target === view) readBlock.focus({ preventScroll: true });
      }
    } else if (e.key === 'End') {
      setMode('explore');
      go(blocks.at(-1)?.end ?? 1439);
    } else step(e.key === 'Home' ? 0 : e.key === 'ArrowRight' ? 1 : -1);
  };
  coarse.addEventListener('change', render);
  new ResizeObserver(resize).observe(view);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncPlayback();
  }).observe(view);
  document.addEventListener('visibilitychange', syncPlayback);
  document.addEventListener('pairchange', syncPlayback);
  return { update, step, motion, toggleDay };
}
