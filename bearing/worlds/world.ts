import type { Passage } from './passage.ts';
import type { Plan } from '../planning/itinerary.ts';

/** Sites are laid out by the atlas. Leave rows y+4 through y+9 clear for its live labels. */
export interface Site {
  x: number;
  y: number;
  selected: boolean;
  active: boolean;
  main: boolean;
  done: number;
  total: number;
}

// Compare elapsed time only with the configured window, never with a task count.
export function dayPosition(plan: Plan, minute: number) {
  return Math.min(1, Math.max(0, (minute - plan.start) / (plan.end - plan.start)));
}

export interface Scene {
  /** Seconds on the animation clock. Frozen on reduced motion, pause and hidden tabs. */
  time: number;
  phase: 'idle' | 'focus' | 'paused' | 'break' | 'ready' | 'closed';
  /** Main-work milestones, or project steps when the day has no main list. */
  step: number;
  steps: number;
  done: number;
  /** Deliberate completions across all projects today, independent of elapsed time. */
  todayDone: number;
  /** Across all work hours, omitted when live time is hidden. */
  dayProgress?: number;
  /** Stable over the day's main list, otherwise specific to this project. */
  seed: number;
  /** Time of last deliberate step completion on the animation clock, initially -100. */
  victory: number;
  /** How full is the next hour, excluding the user's own plans? Range 0..1. */
  busy: number;
  /** Omitted when the user hides time. No calendar or task text enters a scene. */
  passage?: Passage;
  /** Elapsed fraction of the current calendar block, independent of Pomodoro. */
  through: number;
  /** This project's interrupted step is still open. */
  parked: boolean;
  still: boolean;
}
export interface Grid {
  readonly cols: number;
  readonly rows: number;
  /** Width / height of one cell. */
  readonly aspect: number;
  put(x: number, y: number, char: string, color: string): void;
  write(x: number, y: number, text: string, color: string, transparent?: boolean): void;
  line(x0: number, y0: number, x1: number, y1: number, char: string, color: string): void;
}
export interface World {
  draw(grid: Grid, scene: Scene): void;
  /** Very short status, e.g. a landmark, sector, or heading. No user strings. */
  status(): string;
}
export function noise(x: number, y: number) {
  let n = Math.imul(x, 1779033703) ^ Math.imul(y, 3144134277);
  n = Math.imul(n ^ (n >>> 16), 2246822507);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}
