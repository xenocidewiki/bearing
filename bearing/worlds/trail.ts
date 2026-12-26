import type { Block } from '../planning/itinerary.ts';
import type { Passage } from './passage.ts';
import type { TimelineArt } from './design.ts';
import { noise, type Grid } from './world.ts';

// All landmarks live in calendar minutes. Only the idle poses and weather use
// animation time. Scrubbing the view must never move the traveller in time.
const halt = ['  _  ', ' | | ', ' | | '];
const tent = ['  ^  ', ' /|\\ ', '/_|_\\'];
const gate = [' +---+ ', ' |###| ', '-|. .|-', ' |] [| ', ' |] [| '];
const lamp = ['  |>', '  | ', '  | '];
const finish = ['  _|^^', ' /_|  ', '  ||  ', ' /||\\ '];

function stamp(g: Grid, x: number, bottom: number, image: string[], ink: string) {
  const left = x - Math.floor(image[0].length / 2);
  for (let i = 0; i < image.length; i++) g.write(left, bottom - image.length + i + 1, image[i], ink, true);
}

export function drawTrail(
  g: Grid,
  art: TimelineArt,
  blocks: Block[],
  leg: Passage,
  now: number,
  time: number,
  center: number,
  pin: number,
  scale: number,
) {
  const { scenery } = art;
  const [shade, dim, work, rest, meeting, white] = art.day;
  const col = (minute: number) => Math.round(pin + (minute - center) * scale);
  const x = col(now),
    floor = g.rows - 1;
  const next = leg.end > now ? col(leg.end) : -1;
  const beat = Math.floor(time * 4);
  // Narrow day views can fit fewer than ten cells before a meeting. Keep
  // every true rail tick, but don't let its gate cut through the traveler.
  const icon = x < 0 || x >= g.cols ? x : Math.max(4, Math.min(x, g.cols - 5));
  for (const b of blocks) {
    const start = col(b.start),
      end = col(b.end);
    if (start > g.cols + 4) break;
    if (end < -4) continue;
    const color = b.kind === 'meeting' ? meeting : b.kind === 'work' ? work : b.kind === 'gap' ? dim : rest;
    const symbol =
      b.kind === 'meeting'
        ? '#'
        : b.kind === 'pad'
          ? '/'
          : b.kind === 'gap'
            ? '.'
            : b.kind === 'break'
              ? '~'
              : '=';
    for (let i = Math.max(0, start); i < Math.min(g.cols, end); i++) {
      const ink = i < x ? shade : color;
      g.put(i, floor, i === start ? '+' : symbol, ink);
      if (scenery === 'custom' && (b.kind === 'gap' || b.kind === 'work')) continue;
      const n = noise(i - start, b.start);
      if (b.kind === 'pad') {
        g.put(i, floor - 1, '/', i < x ? shade : dim);
      } else if (b.kind === 'meeting') {
        g.put(i, floor - 1, (i - start) % 4 < 2 ? '|' : '_', i < x ? shade : dim);
      } else if (b.kind === 'break') {
        if (n > 0.4) g.put(i, floor - 1, Math.sin(i + time * 2) > 0 ? '~' : '-', i < x ? shade : dim);
      } else if (scenery === 'space') {
        if (n > 0.64)
          g.put(i, floor - 1 - Math.floor(noise(i - start, 2) * (floor - 1)), n > 0.97 ? '+' : '.', dim);
      } else if (scenery === 'arcade') {
        const j = (i - start) % 13;
        g.put(i, floor - 1, '|_  ___   __|'[j], shade);
        g.put(i, floor - 2, '|_ |   |__   '[j], dim);
      } else if (scenery === 'foundry') {
        g.put(i, floor - 1, n > 0.89 ? '^' : n > 0.6 ? '~' : '_', n > 0.92 && i >= x ? work : shade);
      } else {
        g.put(i, floor - 1, n > 0.92 ? 'v' : n > 0.7 ? ',' : '_', n > 0.9 && i >= x ? dim : shade);
      }
    }
    if (b.kind === 'gap' || b.kind === 'work') {
      if (scenery === 'custom') art.drawSpan(g, start, end, x, time);
      else {
        const spacing = Math.max(12, Math.round(scale * 12));
        for (let i = start + spacing; i < end - 5; i += spacing) {
          if (i < -3 || i > g.cols + 3 || Math.abs(i - next) < 5 || Math.abs(i - icon) < 8) continue;
          stamp(g, i, floor - 1, art.landmark, i < x ? shade : dim);
          if (scenery === 'foundry') g.put(i + Math.round(Math.sin(i + time)), floor - 5, "'", dim);
        }
      }
    }
    if (end - start < 4 && b.kind !== 'meeting') continue;
    if (Math.abs(start - icon) < 9) continue;
    if (b.kind === 'meeting') stamp(g, start, floor - 1, gate, start < x ? dim : meeting);
    if (b.kind === 'break') stamp(g, start + 2, floor - 1, tent, start < x ? dim : rest);
    if (b.kind === 'work' && (scenery !== 'custom' || end - start < 8))
      stamp(g, start, floor - 1, lamp, start < x ? dim : work);
    if (b.kind === 'close') stamp(g, start, floor - 1, finish, rest);
  }
  if (next > x && next < g.cols) {
    // The flag marks the next real boundary (including transition time), not
    // the far side of the following appointment.
    g.put(next, floor, '+', white);
    if (next - icon > 5) {
      g.put(next, floor - 1, '|', white);
      g.put(next, floor - 2, '|', white);
      g.write(next - 1, floor - 3, '[>]', white);
    }
    if (next - x > 10) for (let i = x + 4; i < next - 2; i += 5) g.put(i, floor, '>', work);
  }
  if (x < -5 || x >= g.cols + 5) return;
  const atRest = leg.kind === 'break';
  const waiting = leg.kind === 'meeting' || leg.kind === 'close' || leg.kind === 'off' || leg.kind === 'pad';
  if (atRest || waiting) {
    stamp(g, x, floor - 1, atRest ? tent : halt, white);
    if (atRest) g.put(x + 3, floor - 1, beat % 2 ? '*' : '^', meeting);
  } else {
    art.traveler(g, icon, floor - 1, time, true);
  }
  g.put(x, floor, '^', white);
}
