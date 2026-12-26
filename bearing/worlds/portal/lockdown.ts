import { aperture, parcel } from './conduit.ts';
import { closeUp, glados } from './glados.ts';
import { recovery, releaseCore } from './reactor.ts';
import { storeroom } from './cake.ts';
import { noise, type Grid } from '../world.ts';

const { abs, cos, floor, max, min, round, sin, sqrt } = Math;
const dark = '#070e14',
  seam = '#182f3c',
  girder = '#395968',
  iron = '#7c9ba9',
  chrome = '#c8e2ed',
  white = '#fffde7',
  yellow = '#ffdb73',
  ember = '#ff8a35',
  red = '#ff4249',
  steelRed = '#983443';
const fire = 1.9,
  crossing = 3.25,
  hit = 6,
  burn = hit + recovery.burn,
  reveal = burn + 2.2;
export const breakoutTime = closeUp + reveal + 3.2;

export function breakoutCaption(elapsed: number) {
  const t = elapsed - closeUp;
  if (t < 0) return 'GLaDOS';
  if (t < fire) return 'Rocket lock';
  if (t < crossing) return 'Incoming';
  if (t < hit) return 'Rocket redirected';
  if (t < hit + recovery.caught) return 'Last core detached';
  if (t < hit + recovery.delivered) return 'Core recovered';
  if (t < burn) return 'Incinerator open';
  if (t < reveal) return 'Core incinerated';
  return 'There really was a cake.';
}

function ease(x: number) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
}

function chamber(g: Grid, deck: number, t: number) {
  const tile = max(6, round(deck * 0.23));
  const pitch = round(tile / g.aspect);
  for (let y = deck - 2; y >= 0; y -= tile) {
    g.line(0, y, g.cols - 1, y, '-', seam);
    for (let x = g.cols - 3; x >= 0; x -= pitch) {
      g.line(x, y - tile + 1, x, y - 1, ':', seam);
      g.put(x, y, '+', girder);
      if (x > 7 && noise(x, y) > 0.68) g.write(x - 6, y - 1, '////', seam);
    }
  }
  for (let x = 0; x < g.cols; x++) {
    g.put(x, deck, x % 9 ? '=' : '#', girder);
    g.put(x, deck + 1, x % 9 ? '-' : '+', seam);
    if (x % 9 === 4) g.put(x, deck + 1, 'o', t > burn ? girder : red);
  }
}

// Side lights through perforated steel. The camera looks up past the
// catwalk on the opening shot, then cuts back to the firing line.
function gallery(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const mid = floor(w / 2);
  const rail = round(h * .87 + ease((t - .55) / 1.95) * h * .1);
  for (const side of [-1, 1]) {
    const light = mid + side * round(w * .36);
    const radius = round(w * .075);
    for (let j = 0; j < rail; j++) {
      const spread = round(radius * (.33 + .67 * j / rail));
      for (let i = -spread; i <= spread; i++) {
        const grain = noise(i, j);
        if (grain < .35 || (i + j) % 2) continue;
        const halo = j / rail - abs(i) / radius;
        g.put(light + i, j, halo > .53 ? ':' : '.', halo > .63 ? iron : halo > .18 ? girder : seam);
      }
    }
    for (let k = 0; k < 3; k++) {
      const x = light + side * (radius + k * 3);
      g.line(x, 0, x, rail, k ? ':' : '|', k ? seam : girder);
      g.line(x, 0, mid + side * w * .17, h * .26 + k, side > 0 ? '/' : '\\', seam);
    }
    for (let i = 0; i < mid; i++) {
      const x = mid + i * side;
      const y = rail - round(h * .12 * (i / mid) ** 2);
      if (i % 13 === 6) g.line(x, y, x, h, '|', girder);
      g.put(x, y, '_', steelRed);
      g.put(x, y + 1, i % 13 === 6 ? '#' : '=', iron);
      g.put(x, y + 3, '-', girder);
      if (i % 13 === 6) g.put(x, y + 2, 'o', t > 1.9 ? red : girder);
    }
  }
}

// The linked openings are cut into stationary panels. Follow a single
// projectile through the seam, not one shot per opening.
function panel(
  g: Grid,
  x: number,
  y: number,
  w: number,
  h: number,
  open: number,
  orange: boolean,
  t: number,
  pulse: number,
) {
  for (let j = -h - 1; j <= h + 1; j++) {
    const k = x + round(j * 0.32);
    const edge = abs(j) === h + 1;
    g.line(k - w - 2, y + j, k + w + 2, y + j, edge ? '=' : ' ', edge ? chrome : dark);
    g.put(k - w - 2, y + j, edge ? '+' : '\\', iron);
    g.put(k + w + 2, y + j, edge ? '+' : '\\', iron);
    if (!edge) g.put(k + w + 1, y + j, '|', girder);
  }
  if (open > 0) aperture(g, x, y, max(1, round(w * open)), max(1, round(h * open)), true, orange, t, pulse);
}

function gun(g: Grid, x: number, y: number, end: number, h: number, deck: number, t: number) {
  const charge = ease(t / (fire - 0.18));
  const recoil = t < fire ? 0 : max(0, 1 - (t - fire) / 0.5);
  const barrel = end + round(recoil * h * 1.55);
  const rim = t < fire ? (charge > 0.88 ? white : red) : t < fire + 0.3 ? yellow : iron;
  const r = min(h + 1, max(1, round((x - end) * .18)));
  const w = round(r / g.aspect);
  const axle = x - w + 1;
  // The barrel slides in its trunnion, leaving the feet on the deck.
  for (let side = -1; side <= 1; side += 2) {
    const foot = axle + side * (w + 1);
    g.line(axle + side, y, foot, deck - 2, side === 1 ? '\\' : '/', iron);
    g.line(axle + side * 2, y, axle + side * 2, deck - 2, '|', girder);
    g.write(foot - 1, deck - 1, '[#]', chrome);
  }
  g.line(axle - w + 1, deck - 1, axle + w - 1, deck - 1, '=', iron);
  for (let j = -h; j <= h; j++) {
    const edge = abs(j) === h;
    g.line(x, y + j, barrel, y + j, edge ? '=' : ' ', j < 0 ? chrome : girder);
    g.write(barrel, y + j, edge ? '###' : '| |', rim);
    g.put(x, y + j, edge ? '#' : '|', iron);
  }
  const width = axle - w - barrel - 3;
  for (let i = 1; i <= width; i++) {
    const powered = t < fire && i <= charge * width;
    g.put(axle - w - i, y, i % 4 ? '<' : '|', powered ? red : girder);
  }
  for (let j = -r; j <= r; j++) {
    const span = round(w * sqrt(1 - (j / (r + .4)) ** 2));
    for (let i = -span; i <= span; i++) {
      const edge = abs(i) === span || abs(j) === r;
      if (edge) g.put(axle + i, y + j, abs(j) === r ? '=' : i < 0 ? '(' : ')', j > 0 ? iron : chrome);
      else g.put(axle + i, y + j, abs(i) < r ? ':' : '#', j < 0 ? iron : girder);
    }
  }
  g.write(axle - 1, y, t < fire ? '(@)' : '(-)', rim);
  if (t < fire || recoil < 0.25) return;
  for (let j = -1; j <= 1; j++)
    g.line(barrel - 1, y, barrel - 1 - recoil * h * 4, y + j * h, j ? '*' : '#', j ? ember : white);
}

function sight(g: Grid, muzzle: number, box: number, row: number, half: number, h: number, t: number) {
  const r = half + 2 + round(half * 1.6 * (1 - ease(t / 1.3)));
  const v = h + 1;
  const lock = t > 1.15;
  const ink = lock ? yellow : red;
  for (let x = box + r + 1; x < muzzle; x++)
    if (x % 4 || lock) g.put(x, row, lock && x % 3 === 0 ? '=' : '-', lock ? '#ff6963' : red);
  for (let side = -1; side <= 1; side += 2) {
    const x = box + side * r;
    g.put(x, row, side < 0 ? '>' : '<', ink);
    for (let dir = -1; dir <= 1; dir += 2) {
      g.write(x - (side > 0 ? 2 : 0), row + dir * v, side < 0 ? '+--' : '--+', ink);
      g.put(x, row + dir * (v - 1), '|', ink);
    }
  }
}

// Progress is measured at the nose. Every body column and exhaust fleck is
// painted exactly once, on the appropriate side of the shared portal plane.
function missile(
  g: Grid,
  entry: number,
  low: number,
  exit: number,
  high: number,
  nose: number,
  mouth: number,
  radius: number,
  t: number,
) {
  const length = max(7, min(round(g.cols * 0.115), 8 * radius + 4));
  const flame = round(length * (0.56 + 0.09 * sin(28 * t)));
  for (let i = 0; i < length + flame; i++) {
    const d = nose - i;
    if (entry - d > mouth) break;
    const back = d >= 0;
    const x = back ? exit + d : entry - d;
    const y = back ? high : low;
    if (i >= length) {
      const p = (i - length) / flame;
      g.put(
        x,
        y,
        p < 0.25 ? '#' : p < 0.56 ? '=' : p < 0.85 ? '-' : '.',
        p < 0.28 ? white : p < 0.6 ? yellow : ember,
      );
      if (radius > 1 && p < 0.5) {
        g.put(x, y - 1, p < 0.25 ? '*' : '.', ember);
        g.put(x, y + 1, p < 0.25 ? '*' : '.', ember);
      }
      continue;
    }
    if (!i) {
      g.put(x, y, back ? '>' : '<', white);
      continue;
    }
    const u = i / length;
    const fin = u > 0.74;
    const width = round(radius * min(1, u * 3.2));
    const stripe = u < 0.31 || (u > 0.48 && u < 0.64);
    for (let j = -width; j <= width; j++) {
      const edge = abs(j) === width;
      const ink = stripe ? (edge ? red : '#ff8484') : j < 0 ? white : j > 0 ? iron : chrome;
      g.put(x, y + j, stripe ? '#' : edge ? '=' : j ? ':' : '-', ink);
    }
    if (fin) {
      g.put(x, y - width - 1, back ? '\\' : '/', red);
      g.put(x, y + width + 1, back ? '/' : '\\', red);
    }
  }
}

// Sparks at the coupling; the big pressure wave waits for incineration.
function rupture(g: Grid, x: number, y: number, deck: number, r: number, age: number) {
  if (age < 0 || age > 2.5) return;
  const scale = min(g.cols * g.aspect * 0.31, r * 2.4);
  const count = min(132, round(scale * 8));
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996;
    const heat = noise(i, 51);
    const u = (age - 0.13 * noise(8, i)) / (0.92 + heat * 1.45);
    if (u <= 0 || u > 1) continue;
    const speed = scale * (1 + noise(42, i) * 1.65);
    const vx = (cos(a) * speed) / g.aspect;
    const vy = (sin(a) - 0.62) * speed;
    const px = x + u * vx,
      py = y + u * (vy + 3.3 * scale * u);
    if (py >= deck) continue;
    const tail = max(0, u - (u < 0.3 ? 0.09 : 0.025));
    g.line(
      x + tail * vx,
      y + tail * (vy + 3.3 * scale * tail),
      px,
      py,
      u < 0.25 ? ':' : '.',
      u < 0.22 ? ember : steelRed,
    );
    g.put(px, py, u < 0.21 ? '*' : i % 3 ? '+' : '#', u < 0.24 ? white : u < 0.52 ? yellow : ember);
  }
  if (age >= 0.93) return;
  const p = age / 0.93;
  const ring = (1 - (1 - p) ** 2) * scale + 1;
  for (let i = 0; i < count; i++) {
    const a = (2 * Math.PI * i) / count;
    if (noise(72, i) < p * p) continue;
    const d = ring * (0.92 + 0.13 * noise(19, i));
    const px = x + (cos(a) * d) / g.aspect,
      py = y + sin(a) * d;
    if (py < deck)
      g.put(px, py, p < 0.32 ? '@' : p < 0.6 ? '*' : '+', p < 0.23 ? white : p < 0.4 ? yellow : ember);
  }
  const core = r * sqrt(max(0, 1 - age / 0.68)) * (0.55 + 0.7 * sin(p * Math.PI));
  for (let j = -floor(core); j <= core; j++) {
    const span = floor(sqrt(max(0, core * core - j * j)) / g.aspect);
    for (let i = -span; i <= span; i++) {
      const n = noise(i, j);
      if (n < p * 0.95) continue;
      const hot = i * i * g.aspect * g.aspect + j * j < core * core * 0.43;
      g.put(
        x + i,
        y + j,
        hot ? (n > 0.58 ? '@' : '#') : n > 0.83 ? '%' : '*',
        hot ? white : n > 0.68 ? yellow : ember,
      );
    }
  }
}

export function breakout(g: Grid, elapsed: number, extras: number) {
  const t = elapsed - closeUp;
  if (t >= reveal) return storeroom(g, t - reveal, extras);
  const { cols: w, rows: h } = g;
  const deck = min(h - 2, round(h * 0.87));
  if (t < 0) gallery(g, elapsed);
  else chamber(g, deck, t);
  const socket = glados(g, deck, elapsed, t - hit, t - burn);
  if (t < 0) return;
  const { x, y } = socket;
  const half = max(1, min(round(h * 0.1), floor(w * 0.04), 5));
  const entry = round(w * 0.34),
    exit = round(w * 0.15);
  const mouth = round(w * 0.52),
    base = round(w * 0.62);
  const size = max(1, min(3, round(h * 0.046), floor(w * 0.031)));
  const tall = max(2, min(y - 2, round(min(h * 0.158, w * 0.119))));
  const wide = max(2, round(min(w * 0.06, tall * 1.13)));
  const low = deck - tall - 3;
  const target = x - round(socket.r / g.aspect);
  const speed = t < crossing ? (mouth - entry) / (crossing - fire) : (target - exit) / (hit - crossing);
  const nose = round((t - crossing) * speed);
  const open = ease((t - fire + 0.18) / 0.6) * (1 - ease((t - hit + 0.25) / 0.55));
  const pulse = max(0, 1 - abs(nose) / (w * 0.16));

  const furnace = entry;
  if (t < hit + 0.3) {
    panel(g, entry, low, wide, tall, open, false, t, pulse);
    panel(g, exit, y, wide, tall, open, true, t, pulse);
  }
  parcel(g, round(w * 0.11), deck - half - 1, round((half + 0.5) / g.aspect - 0.5), half, deck - 1);
  gun(g, base, low, mouth, size, deck, t);
  releaseCore(g, socket, deck, furnace, t - hit);
  if (t < fire) sight(g, mouth, entry, low, max(1, wide - 2), max(1, tall - 2), t);
  else if (t < hit) missile(g, entry, low, exit, y, nose, mouth, size, t);
  if (t < burn) rupture(g, x, y, deck, max(2, tall * 0.6), (t - hit) * 2.7);
  else {
    rupture(
      g,
      furnace,
      deck - 1,
      deck,
      max(4, h * 0.3),
      t - burn,
    );
    rupture(g, x, y, deck, max(4, socket.r * 2.4), t - burn - 0.36);
  }
}
