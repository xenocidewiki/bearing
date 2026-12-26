import type { Design } from './design.ts';
import type { Grid } from './world.ts';
import type { Step } from '../desk/workspace.ts';
import { byId } from '../desk/paper.ts';

// A hold briefly replaces the recording without taking focus from the next task.
export function cutaway(refresh: () => void) {
  const artwork = byId('blocker');
  const caption = byId('blockerLine');
  let active: Design['blocker'] | undefined;
  let held: Step | undefined, desk: Step | undefined;
  let started = 0, timer = 0;
  let moving = false;

  function stop() {
    if (!active) return;
    clearTimeout(timer);
    active = held = desk = undefined;
    moving = false;
    artwork.hidden = true;
    caption.textContent = '';
  }
  function finish() {
    stop();
    refresh();
  }
  function play(clip: Design['blocker'], animate: boolean, blocked: Step, next: Step) {
    stop();
    held = blocked;
    desk = next;
    active = clip;
    moving = animate;
    started = performance.now();
    caption.hidden = animate && !!clip.captionAt;
    caption.textContent = clip.captionArt ?? clip.caption;
    artwork.hidden = false;
    timer = window.setTimeout(finish, (clip.duration ?? 3.6) * 1000);
    refresh();
  }
  return {
    play,
    stop,
    // A normal Desk redraw is not a switch or a resume.
    follow(task: Step) {
      if (active && (task !== desk || task.done || !held?.waiting)) finish();
    },
    get active() { return active; },
    get moving() { return moving; },
    // Choose the settled pose rather than a blank opening frame in quiet mode.
    draw(grid: Grid) {
      if (!active) return;
      const elapsed = moving ? (performance.now() - started) / 1000 : (active.stillAt ?? 2.2);
      if (caption.hidden && elapsed >= (active.captionAt ?? 0)) caption.hidden = false;
      active.draw(grid, elapsed);
    },
  };
}
