import type { Grid, Scene, Site, World } from './world.ts';
import type { Passage } from './passage.ts';

/** Seconds on the shared animation clock. Paint the supplied grid, not the DOM. */
type Paint = (grid: Grid, seconds: number) => void;
type Inks = [shade: string, dim: string, work: string, rest: string, alert: string, light: string];

/** The host owns minute-to-column conversion, ticks, landmarks for meetings and the now pin. */
export type TimelineArt = {
  pin: string;
  leg: Inks;
  day: Inks;
  /** Calendar position is fixed; only pose and lighting depend on animation time. */
  traveler: (g: Grid, x: number, bottom: number, seconds: number, compact: boolean) => void;
} & (
  | {
      scenery: 'wood' | 'space' | 'arcade' | 'foundry';
      tower: string[];
      landmark: string[];
    }
  | {
      scenery: 'custom';
      /** Draw above the last two rows. All three positions are supplied in columns. */
      drawLeg: (g: Grid, leg: Passage, seconds: number, start: number, end: number, now: number) => void;
      /** Draw a work or gap interval [start, end) above the day rail. Bounds can be offscreen. */
      drawSpan: (g: Grid, start: number, end: number, now: number, seconds: number) => void;
    }
);

export const colors = [
  'bg',
  'pane',
  'edge',
  'text',
  'quiet',
  'dim',
  'accent',
  'spark',
  'danger',
  'visited',
  'work',
  'meeting',
  'hold',
] as const;

/** One registered module per world. The host owns input, timers, privacy and playback. */
export interface Design {
  title: string;
  shortTitle?: string;
  keywords: string;
  icon: string;
  miniature: string;
  ink: string;
  monochrome?: boolean;
  palette: Partial<Record<(typeof colors)[number], string>>;
  description: string;
  clock: string;
  cue: string;
  /** Stateless artwork or one cached simulation per world. The cartridge is the local IWAD engine. */
  create: (() => World) | 'cartridge';
  timeline: TimelineArt;
  atlas: { region: string; draw: (grid: Grid, sites: readonly Site[]) => void };
  /** Timing in seconds from the first frame. */
  blocker: {
    draw: Paint;
    caption: string;
    captionArt?: string;
    alt: string;
    duration?: number;
    captionAt?: number;
    stillAt?: number;
  };
  rest: {
    draw: Paint;
    title: string;
    alt: string;
    hot: string;
    cool: string;
    sparks: string;
    size?: (width: number, height: number) => number;
    wide?: boolean;
  };
  /** After duration the same renderer holds a living landscape; extras never replay the ending. */
  ending: {
    draw: (grid: Grid, seconds: number, extras: number, scene: Scene) => void;
    size?: (width: number, height: number) => number;
    duration: number;
    caption: (seconds: number) => string;
    aftermath: string;
    resolution: string;
  };
  /** Three % marks in the horizon light as the three reflection prompts are answered. */
  wrap: { draw: Paint; horizon: string };
}
