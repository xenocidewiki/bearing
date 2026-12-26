import type { Passage } from '../passage.ts';
import type { Grid } from '../world.ts';

const { abs, floor, min, round, sin } = Math;
const blue = '#4edbff',
  orange = '#ff9849',
  shell = '#d7f5ff',
  edge = '#325568',
  shadow = '#182e3b',
  lamp = '#76a3b4';

// A narrow side view of the same chamber. The two holes look into each
// other; one box straddles both rims as a calendar block rolls over.
const left = ['   .--.  ', '  / /  \\ ', ' ( (    )', ' ( (    )', ' ( (    )', '  \\ \\  / ', "   '--'  "];
const right = ['  .--.   ', ' /  \\ \\  ', '(    ) ) ', '(    ) ) ', '(    ) ) ', ' \\  / /  ', "  '--'   "];
// A cell is ~0.59 as wide as it is tall. The nine-by-five face and the
// seven-by-four miniature both read as squares, with a separate top and side.
const load = [
  '  +-------+',
  ' /_______/|',
  '+--+--+-+ |',
  '| /---\\ |:|',
  '|=| * |=|:|',
  '| \\___/ | /',
  '+--+--+-+/',
];
const parcel = [' /-----+', '+-----+|', '| (o) ||', '|     |/', '+-----+'];
const slice = ['    i   ', '  .-^--.', ' /____/|', '|#####|/'];

function windowRim(g: Grid, x: number, base: number, inlet: boolean, t: number) {
  const rim = inlet ? left : right;
  const hot = inlet ? blue : orange;
  const cold = inlet ? '#147aa0' : '#a8562d';
  const mid = base - 3;
  for (let i = 0; i < rim.length; i++) {
    const line = rim[i];
    const y = base - 6 + i;
    g.write(x - 4, y, line, hot);
    const glow = sin(i * 0.62 + (inlet ? t : -t) * 1.6) > 0.72;
    if (i > 0 && i < 6) {
      const side = inlet ? -1 : 1;
      const dx = i === 1 || i === 5 ? 3 : 4;
      g.put(x + side * dx, y, line[4 + side * (dx - 1)], glow ? shell : cold);
      g.put(x + side * (dx + 1), y, glow ? ':' : '.', cold);
    }
  }
  g.write(x - 1, mid, inlet ? ' >' : '> ', inlet ? orange : blue, true);
}

export function chamberClock(g: Grid, leg: Passage, t: number, start: number, end: number, x: number) {
  const base = g.rows - 3;
  const held = leg.kind !== 'work' && leg.kind !== 'gap';
  const moving = !held && x > start && x < end;
  for (let i = start + 7; i < end - 6; i++) {
    const j = (i - start) % 24;
    g.put(i, base - 6, j === 0 ? '+' : j >= 9 && j <= 15 ? '=' : '-', j >= 9 && j <= 15 ? edge : shadow);
    if (!j) g.line(i, base - 5, i, base, '|', shadow);
    if (j === 12 && i + 3 < end - 6) {
      g.write(i - 2, base - 5, '[___]', edge);
      if (i < x) g.write(i - 1, base - 5, '+++', lamp);
    }
    if (j % 4 === 2) g.put(i, base - 2, i < x ? '>' : '.', i < x ? edge : lamp);
    g.put(i, base, j % 6 ? '_' : '|', edge);
  }
  windowRim(g, start, base, true, t);
  windowRim(g, end, base, false, t);
  const cake = leg.kind === 'break';
  const cargo = cake ? slice : load;
  const bob = moving ? round(sin(2.4 * t) * 0.55) : 0;
  const top = Math.max(0, min(base - cargo.length + 1, base - (cake ? 4 : 6) + bob));
  drawCargo(g, cargo, x, top, t, start, end);
  if (leg.target === 'break') g.write(end - 1, base - 7, '^i^', orange);
  if (leg.target === 'meeting' || leg.target === 'pad') g.write(end - 1, base - 7, '[!]', orange);
}

function drawCargo(g: Grid, image: string[], x: number, top: number, t: number, start?: number, end?: number) {
  const left = x - (image[0].length >> 1);
  const core = sin(t * 2.4) > 0.6 ? shell : orange;
  for (let row = 0; row < image.length; row++) {
    const line = image[row];
    for (let j = 0; j < line.length; j++) {
      const c = line[j];
      if (c === ' ' && (row === 0 || (row === 1 && !j))) continue;
      let col = left + j;
      if (start !== undefined && end !== undefined) {
        if (col < start) col += end - start;
        else if (col >= end) col -= end - start;
      }
      const ink = c === '*' || c === 'o' ? core : c === 'i' ? orange : c === '#' ? '#d48450'
        : c === '=' || c === ':' ? blue : j > image[0].length - 3 || !row ? lamp : shell;
      g.put(col, top + row, c, ink);
    }
  }
}

export function chamberParcel(g: Grid, x: number, base: number, t: number) {
  drawCargo(g, parcel, x, base - parcel.length + 1, t);
}

// Whole day: keep the paired marks inside their real interval, even when
// scrolling crops one end. Short gaps must never paint over a meeting.
export function chamberSpan(g: Grid, start: number, end: number, now: number, t: number) {
  const y = g.rows - 3;
  if (end - start < 8) return;
  for (let x = Math.max(start + 2, 0); x < min(end - 2, g.cols); x++) {
    const light = x <= now;
    if ((x - start) % 5 === 1) g.put(x, y, '>', light ? edge : lamp);
    if (abs(x - now) > 3) g.put(x, y + 1, (x - start) % 6 ? '_' : '|', shadow);
  }
  const a = floor(t * 2) % 2;
  for (let i = -1; i <= 1; i++) {
    g.write(start + 1, y + i, i ? (i < 0 ? '/|' : '\\|') : a ? '((' : '(|', start < now ? edge : blue);
    g.write(end - 2, y + i, i ? (i < 0 ? '|\\' : '|/') : a ? '|)' : '))', end < now ? edge : orange);
  }
}
