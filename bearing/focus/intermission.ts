import { appVisible } from '../../common/navigation/app-switch.ts';
import { Display } from '../worlds/display.ts';
import { byId } from '../desk/paper.ts';
import { designs, type WorldName } from '../worlds/catalog.ts';
import { noise } from '../worlds/world.ts';
import { clock } from '../desk/workspace.ts';
import type { Controller } from '../controller.ts';
import type { Block } from '../planning/itinerary.ts';
import type { theater } from '../worlds/theater.ts';

// Reveal the refuge behind a rising edge of glyphs. No screen reads: the
// original page, including any open form, stays in place under a native dialog.
function melt(canvas: HTMLCanvasElement, wave: Display, world: WorldName, fraction: number) {
  const { hot, cool, sparks } = designs[world].rest;
  const { cols, rows } = wave;
  let path = 'polygon(0 100%, ';
  wave.begin();
  for (let x = 0; x < cols; x += 3) {
    const offset = 0.13 * Math.sin(x / 12 + 3 * fraction) + 0.08 * noise(x, 39);
    const y = Math.round((1.18 - 1.52 * fraction + offset) * rows);
    const at = (y / rows) * 100;
    path += `${(x * 100) / cols}% ${at}%, ${((x + 3) * 100) / cols}% ${at}%, `;
    if (y < -2 || y > rows + 6) continue;
    for (let j = x; j < x + 3; j++) {
      const n = Math.floor(noise(j, y) * 4);
      wave.put(j, y, sparks[n], hot);
      wave.put(j, y + 1, n % 2 ? ':' : '.', cool);
      wave.put(j, y - n - 1, n < 2 ? '*' : "'", cool);
    }
  }
  canvas.style.clipPath = path + '100% 100%)';
  wave.flush();
}

export function intermission(
  app: Controller,
  world: ReturnType<typeof theater>,
  extend: () => void,
  end: () => void,
) {
  const dialog = byId<HTMLDialogElement>('retreat');
  const canvas = byId<HTMLCanvasElement>('refuge');
  const scene = new Display(canvas);
  const curtain = byId<HTMLCanvasElement>('wave');
  const wave = new Display(curtain);
  const motion = byId('restMotion');
  const motionLabel = byId('restMotionLabel');
  const appointment = byId('appointment');
  let timer = 0,
    last = 0,
    time = 0,
    intro = 0;
  let guardInput = false;

  function arrange() {
    if (!dialog.open) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    const { size } = designs[app.state.world].rest;
    scene.resize(size?.(width, height) ?? Math.max(8, Math.min(width / 90, height / 32, 18)));
    if (!curtain.hidden) wave.resize(15);
    render();
  }
  function clearCurtain() {
    curtain.hidden = true;
    canvas.style.clipPath = '';
  }
  function render() {
    clearTimeout(timer);
    if (!dialog.open || !appVisible()) return;
    const now = performance.now();
    const frozen = world.frozen();
    if (last && !frozen) time += Math.min(150, now - last) / 1000;
    last = frozen ? 0 : now;
    scene.begin();
    designs[app.state.world].rest.draw(scene, time);
    scene.flush();
    if (!curtain.hidden) {
      const fraction = (now - intro) / 880;
      if (frozen || fraction >= 1) clearCurtain();
      else melt(canvas, wave, app.state.world, fraction);
    }
    if (!frozen) timer = window.setTimeout(render, curtain.hidden ? 100 : 36);
  }
  function labelMotion() {
    const still = world.frozen();
    motionLabel.textContent = still ? 'Resume art' : 'Pause art';
    const hint = app.state.noKeys ? '' : ' (V)';
    motion.title = still
      ? `Resume animation${hint}`
      : `Pause animation only${hint}. The break timer keeps running.`;
    motion.ariaKeyShortcuts = app.state.noKeys ? null : 'V';
  }
  function toggle() {
    world.toggleMotion();
    labelMotion();
    render();
  }
  function update(blocks: Block[], now: number) {
    const { timer: rhythm, hidden, world: name } = app.state;
    if (!rhythm.rest) {
      if (dialog.open) {
        clearTimeout(timer);
        clearCurtain();
        dialog.close();
        // A manual break replaces its own opener when the timer controls redraw.
        // Retain native restoration when a break interrupted an editor instead.
        if (dialog.contains(document.activeElement) || document.activeElement === document.body)
          document.getElementById('restNow')?.focus({ preventScroll: true });
        world.suspend(false);
      }
      return;
    }
    // A break may straddle a live calendar edit. Keep an impending meeting
    // visible, but don't turn the rest screen into another list of tasks.
    const meeting = !hidden && blocks.find((b) => b.kind === 'meeting' && b.end > now);
    const cue =
      meeting && meeting.start <= rhythm.rest.end + app.state.plan.pad
        ? `${meeting.start <= now ? 'Now' : clock(meeting.start)} · ${meeting.title}`
        : '';
    if (appointment.textContent !== cue) appointment.textContent = cue;
    if (dialog.open || !appVisible()) return;
    guardInput = !!document.activeElement?.matches('input, textarea, select, [contenteditable], #art');
    dialog.classList.toggle('typing', guardInput);
    world.suspend(true);
    const refuge = designs[name].rest;
    dialog.classList.toggle('wide-rest', !!refuge.wide);
    canvas.setAttribute('aria-label', refuge.alt);
    byId('place').textContent = `/ ${refuge.title} /`;
    byId('breakTitle').textContent = rhythm.rest.long ? 'Take a long break' : 'Take a break';
    labelMotion();
    dialog.showModal();
    dialog.scrollTop = 0;
    time = last = 0;
    intro = performance.now();
    curtain.hidden = world.frozen() || document.hidden;
    arrange();
  }
  byId('extend').onclick = extend;
  byId('leaveRest').onclick = end;
  motion.onclick = toggle;
  dialog.oncancel = (e) => {
    e.preventDefault();
    end();
  };
  function deliberate() {
    guardInput = false;
    dialog.classList.remove('typing');
  }
  dialog.onpointerdown = deliberate;
  dialog.onkeydown = (e) => {
    // No shortcuts can act on the document underneath. In particular a space
    // typed across the deadline must not skip the break or fire the game.
    e.stopPropagation();
    // End on the keydown like B, before the next workspace shortcut.
    // Native cancel still handles other dismissal mechanisms.
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      if (!e.repeat) end();
      return;
    }
    if (e.key === 'Tab') deliberate();
    if (guardInput || e.isComposing || e.repeat || e.altKey || e.metaKey || e.ctrlKey || app.state.noKeys)
      return;
    const key = e.key.toLowerCase();
    if (key === '+' || key === '=') extend();
    else if (key === 'v') toggle();
    else if (key === 'b') end();
    else return;
    e.preventDefault();
  };
  dialog.onkeyup = (e) => e.stopPropagation();
  new ResizeObserver(arrange).observe(canvas);
  function visibility() {
    if (dialog.open) {
      last = 0;
      render();
    }
  }
  document.addEventListener('visibilitychange', visibility);
  document.addEventListener('pairchange', visibility);
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => {
    if (dialog.open) {
      labelMotion();
      render();
    }
  });
  return { update };
}
