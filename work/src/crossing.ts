import { distance, type Passage } from './passage.ts';
import type { TimelineArt } from './design.ts';
import { noise, type Grid } from './world.ts';

// Near plane of each world. Every position on the lit path is a minute inside
// the actual block. Idle movement uses animation seconds, never calendar time.
const pines = [
  ['   ^   ', '  /|\\  ', ' //|\\\\ ', '///|\\\\\\', '   |   '],
  ['  ^  ', ' /|\\ ', '//|\\\\', '  |  '],
  [' ^ ', '/|\\', ' | '],
];
const tents = ['     )      ', '   /\\   (   ', '  /  \\  )   ', ' / /\\ \\/#\\  '];
const flags = ['|>=-', '|~-.', '|=-~', '|~=>'];

function shape(g: Grid, sprite: string[], x: number, y: number, ink: string) {
  for (let i = 0; i < sprite.length; i++)
    g.write(x - (sprite[i].length >> 1), y + 1 - sprite.length + i, sprite[i], ink, true);
}

function wood(g: Grid, x: number, y: number, n: number, shade: string, dim: string) {
  const h = Math.floor(1.7 + 1.55 * Math.sin(x / 10) + n * 1.4);
  for (let j = 1; j <= h; j++) g.put(x, y - j, j === h ? '^' : j === h - 1 ? '/' : ':', shade);
  if (n > 0.42) g.put(x, y, n > 0.8 ? 'v' : ',', dim);
}

function space(g: Grid, x: number, y: number, n: number, t: number, shade: string, dim: string) {
  if (n > 0.58) {
    const j = y - 1 - Math.floor(noise(5, x) * (y - 1));
    g.put(x, j, n > 0.97 ? '+' : '.', Math.sin(1.3 * t + x) > 0 ? dim : shade);
  }
  if (x % 7 < 4) g.put(x, y + 1, '_', shade);
}

function arcade(g: Grid, x: number, y: number, shade: string, dim: string) {
  const c = x % 16;
  const h = Math.min(y - 1, 6);
  const lift = Math.min(h, Math.min(c, 16 - c) + 1);
  if (c === 0 || c === 1) {
    g.line(x, y - h, x, y, '|', shade);
    g.put(x, y - h, '+', dim);
    g.put(x, y, '#', dim);
  } else g.put(x, y - lift, lift === h ? '_' : c < 8 ? '/' : '\\', shade);
  if (c === 8) g.write(x - 1, y - 1, '.^.', dim);
}

function foundry(g: Grid, x: number, y: number, n: number, t: number, shade: string, dim: string) {
  const i = x % 21;
  if (i < 6) {
    const h = i < 3 ? 5 : 3;
    g.line(x, y - h, x, y, i % 3 === 1 ? ':' : '|', shade);
    g.put(x, y - h, '=', dim);
    if (i % 3 === 1) {
      const age = (n + t * 0.36) % 1;
      g.put(x + Math.sin(t + x) * age * 2, y - h - age * 3 - 1, age > 0.6 ? '.' : '~', dim);
    }
  } else {
    g.put(x, y - 1, i % 5 ? '=' : '+', shade);
    g.put(x, y, i % 5 ? ' ' : '|', dim);
    if (n > 0.7) g.put(x, y - 2 - ((t * 1.6 + n * 38) % 5), n > 0.95 ? '*' : "'", dim);
  }
}

export function crossingStart(cols: number) {
  return Math.max(7, Math.round(cols * 0.073));
}

export function drawCrossing(g: Grid, art: TimelineArt, leg: Passage, now: number, t: number) {
  const { scenery } = art;
  const [shade, dim, lit, gold, alert, white] = art.leg;
  const start = crossingStart(g.cols);
  const end = g.cols - start - 1;
  const x = start + Math.round((end - start) * distance(leg, now));
  const y = g.rows - 3;
  const goal = leg.target === 'pad' || leg.target === 'meeting' ? alert : gold;
  const beat = Math.floor(t * 4) % 4;
  const onHold = leg.kind !== 'work' && leg.kind !== 'gap';
  if (scenery === 'custom') art.drawLeg(g, leg, t, start, end, x);
  else {
    for (let i = 0; i < g.cols; i++) {
      const n = noise(i, leg.start);
      if (scenery === 'wood') wood(g, i, y, n, shade, dim);
      else if (scenery === 'space') space(g, i, y, n, t, shade, dim);
      else if (scenery === 'arcade') arcade(g, i, y, shade, dim);
      else foundry(g, i, y, n, t, shade, dim);
    }
  }
  if (scenery === 'wood') {
    for (let i = 0; i < g.cols + 5; i += 6) {
      const n = noise(leg.start, i);
      if (n > 0.5 && Math.abs(i - end) > 7)
        shape(g, pines[Math.floor(noise(i, 2) * 3)], i, y, n > 0.84 ? dim : shade);
    }
  }
  // The same elapsed minutes light a footbridge, contrail, tiled arcade or conveyor.
  for (let i = 0; i < g.cols; i++) {
    const n = i - start;
    const past = i <= x;
    const rail = scenery === 'space' ? (n % 3 === 0 ? '-' : '.') : scenery === 'arcade' ? '_|__'[i % 4] : '=';
    g.put(
      i,
      y + 1,
      i < start || i > end ? '.' : past ? rail : n % 6 ? '-' : '>',
      i < start || i > end ? shade : past ? lit : dim,
    );
    if (scenery !== 'space' && scenery !== 'custom') {
      const base = scenery === 'wood' ? "'---+---' " : scenery === 'arcade' ? '///   ' : '\\_o_/ ';
      g.put(i, y + 2, base[i % base.length], past && i >= start ? dim : shade);
    }
  }
  // Split long stretches into time ticks instead of adding another numeric bar.
  const span = leg.end - leg.start;
  const tick = span <= 60 ? 5 : span <= 180 ? 15 : 60;
  if ((end - start) * tick >= span * 3) {
    for (let m = tick; m < span; m += tick) {
      const at = start + Math.round((m * (end - start)) / span);
      g.put(at, y + 1, '+', at <= x ? white : lit);
    }
  }
  if (scenery === 'custom') {
    g.write(x - 1, y + 1, '[^]', white);
    return;
  }
  const { tower, traveler } = art;
  if (scenery === 'wood') {
    g.line(start, y - 4, start, y, '|', dim);
    g.write(start, y - 4, flags[beat], lit);
  } else if (scenery !== 'space') shape(g, tower, start, y, shade);
  if (leg.target === 'break' && scenery !== 'space') shape(g, tents, end, y, goal);
  else {
    shape(g, tower, end, y, goal);
    if (scenery === 'wood') g.write(end, y - 6, flags[beat], gold);
    if (scenery === 'space') {
      for (let i = 0; i < 3; i++) {
        const ship = end - 10 - i * 7;
        if (ship > x + 9) g.write(ship - 1, y - (i % 2 ? 3 : 5), i === 1 ? '<+>' : '-^-', dim);
      }
    }
    if (scenery === 'foundry') g.write(end - 1, y - 3, beat < 2 ? '[-]' : '[=]', lit);
    if (scenery === 'arcade') g.put(end, y - 3, beat < 2 ? '*' : 'o', white);
  }
  if (leg.kind === 'break' && scenery === 'wood') shape(g, tents, x, y, white);
  else traveler(g, x, y, onHold ? 0 : t, false);
  g.write(x - 1, y + 1, '[^]', white);
}
