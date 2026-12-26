import { noise, type Grid, type Scene } from '../world.ts';
import { fighter as flightLeader, station } from './siege.ts';

const { abs, ceil, cos, floor, max, min, PI, round, sin, sqrt } = Math;
const ice = '#e3fcff',
  cyan = '#42edff',
  blue = '#76bcff',
  coral = '#ff627c',
  peach = '#ffab76',
  sun = '#fff6c9';
const sea = ['#22274e', '#303867', '#385592', '#3c81c4', '#51bde7', '#68edff', '#bcfcff'];
const reef = ['#2a214b', '#4e3066', '#793e79', '#b54f87', '#ef7292', '#ffab91', sun];
const dust = ['. `', '.,`', '.,:', ':;+', '+*x', '%*#', '#@%'];
const hull = ['#30305a', '#475487', '#557aa4', '#73a4cb', '#a3d1eb', ice];
const plating = [':;i', 'il+', 'xXH', '8%H', '8#M', '@WM'];
const sides = [-1, 1];
// Captions and the camera run on the same clock, including when replayed.
const release = 2.45,
  turn = release + 0.92,
  descent = 0.88,
  stagger = 0.22,
  trailTime = 0.3,
  pullUp = turn + descent + stagger + trailTime + 0.36,
  clear = pullUp + 2.5,
  blast = clear + 1.42,
  regroup = blast + 2.16;
export const sortieTime = regroup + 2.74;

export function sortieCaption(t: number) {
  if (t < release) return 'Stay on target';
  if (t < pullUp) return 'Torpedoes away!';
  if (t < clear) return 'Pull up!';
  if (t < blast) return 'Clear of the trench';
  return t < regroup ? 'Death Star destroyed' : 'Back to Yavin';
}
const orbit = 0.89,
  tilt = 0.24;

function sweep(start: number, end: number, t: number) {
  const p = min(1, max(0, (t - start) / (end - start)));
  return p * p * (3 - 2 * p);
}

// Project the floor by row and the two walls by column. At their seam both
// use the same reciprocal depth: each rib races past as one continuous U.
function channel(g: Grid, cx: number, horizon: number, t: number) {
  const { cols: w, rows: h } = g;
  const width = w * 0.36;
  const travel = t * 1.76;
  for (let y = floor(horizon) + 1; y < h; y++) {
    const z = (y - horizon) / (0.62 * h);
    const radius = z * width;
    const depth = 1.28 / z + travel;
    const rib = depth % 1 < 0.139;
    for (let x = max(0, ceil(cx - radius)); x <= min(w - 1, cx + radius); x++) {
      const u = abs(x - cx) / radius;
      const n = noise(floor(u * 16), floor(depth * 4));
      if (u > 0.91) g.put(x, y, rib ? '#' : ':', rib ? cyan : hull[2]);
      else if (u > 0.68 && u < 0.74) g.put(x, y, x < cx ? '/' : '\\', hull[3]);
      else if (rib || n > 0.78) g.put(x, y, rib ? '=' : '.', rib ? hull[1] : hull[0]);
    }
  }
  for (let x = 0; x < w; x++) {
    const z = abs(x - cx) / width;
    if (!z) continue;
    const depth = 1.28 / z + travel;
    const rib = depth % 1 < 0.139;
    const left = x < cx;
    const side = left ? '/' : '\\';
    const top = round(horizon - h * z * 0.43);
    const foot = round(horizon + h * z * 0.62);
    const bay = floor(depth * 4);
    const lamp = bay % 5 === 1;
    const wall = max(1, foot - top);
    for (let y = max(0, top); y <= min(h - 1, foot); y++) {
      const v = (y - top) / wall;
      const deck = floor(v * 9);
      const n = noise(bay, deck + (left ? 7 : 19));
      if (y === top || y === foot) g.put(x, y, y === top ? (left ? '\\' : '/') : side, rib ? ice : blue);
      else if (rib) g.put(x, y, deck % 4 === 1 ? '+' : '|', deck % 4 === 1 ? hull[4] : hull[2]);
      else if (deck === 2 || deck === 7)
        g.put(x, y, lamp ? '=' : '-', lamp ? (deck === 2 ? blue : cyan) : hull[1]);
      else if (n > 0.16) g.put(x, y, n > 0.8 ? 'H' : n > 0.52 ? ':' : '.', n > 0.8 ? hull[1] : hull[0]);
    }
    if (lamp && top > 0) {
      g.put(x, top - 1, '#', hull[3]);
      if (depth % 1 < 0.39) g.put(x, top - 2, '!', coral);
    }
  }
}

// Fixed canopy spars and instrument cowl frame the moving vanishing point.
// The dashboard slips down out of view before the chase camera takes over.
function cockpit(g: Grid, t: number, lift: number) {
  const { cols: w, rows: h } = g;
  const cx = floor(w / 2);
  for (const side of sides) {
    const edge = side < 0 ? 0 : w - 1;
    const base = round(0.83 * h);
    for (let y = 0; y < base; y++) {
      const u = y / base;
      const x = edge - side * round(w * (0.182 * (1 - u) ** 2 + 0.032 - lift * 0.25));
      const thick = max(4, round(w * (0.032 + 0.03 * u)));
      for (let k = 1; k < thick - 1; k++) g.put(x + k * side, y, ' ', ice);
      g.put(x, y, u < 0.69 ? (side < 0 ? '/' : '\\') : '|', ice);
      g.put(x + side, y, y % 6 ? '#' : 'O', y % 6 ? hull[3] : cyan);
      g.put(x + (thick - 1) * side, y, y % 4 ? 'H' : 'o', hull[2]);
    }
  }
  for (let x = 0; x < w; x++) {
    const u = abs((x - cx) / w);
    const y = floor(h * (0.86 - max(0, u - 0.32) * 0.76 - max(0, 0.13 - u) * 0.49 + lift * 0.27));
    if (y >= h) continue;
    g.line(x, y, x, h - 1, ' ', ice);
    g.put(x, y, u > 0.32 ? (x < cx ? '\\' : '/') : '_', ice);
    g.put(x, y + 1, u > 0.32 ? 'H' : '=', hull[2]);
    if (u > 0.15 && u < 0.32) {
      const charged = t < release && u < 0.16 + 0.16 * sweep(0, release, t);
      g.put(x, y + 1, x % 4 ? '=' : '|', charged ? sun : hull[2]);
      g.put(x, y + 2, x % 2 ? ':' : '|', hull[2]);
    } else if (u > 0.35) {
      g.put(x, y + 2, x % 5 ? '-' : '+', hull[2]);
      g.put(x, y + 3, x % 5 ? '=' : ' ', x % 9 < 4 ? peach : cyan);
    }
  }
  const y = round(h * (0.9 + 0.27 * lift));
  g.write(cx - 6, y, t < release ? '[ || o o || ]' : '[ -- . . -- ]', t < release ? cyan : hull[3]);
}
const flame = ['#87345f', coral, '#ff8749', '#ffce70', sun, ice];
function fire(g: Grid, x: number, y: number, radius: number) {
  const ry = radius * 1.36;
  const rx = (ry * 1.48) / g.aspect;
  for (let py = max(0, ceil(y - ry)); py <= min(g.rows - 1, y + ry); py++) {
    const v = (py - y) / ry;
    for (let px = max(0, ceil(x - rx)); px <= min(g.cols - 1, x + rx); px++) {
      const u = (px - x) / rx;
      const r = sqrt(u * u + v * v);
      if (r > 1) continue;
      const plume = noise(round(u * 8), round(v * 8)) - 0.86;
      const k = min(5, floor(6.7 * (1 - r) + 0.9 * noise(px, py) + 3 * plume));
      if (k >= 0) g.put(px, py, '.+%#@@'[k], flame[k]);
    }
  }
  g.put(x, y, '@', ice);
}

// The wake follows the same curve as the nose. After the nose is below
// the near lip, the trailing points keep falling past it one by one.
function dive(g: Grid, cx: number, y: number, radius: number, depth: number, t: number, side: number) {
  const duration = descent + (side > 0 ? stagger : 0);
  if (t >= turn + duration + trailTime) return;
  const { cols: w, rows: h } = g;
  const crest = h * 0.26;
  const lip = y + depth + 1;
  const track = max(2, round(radius * 0.26));
  const samples = ceil(max(w, h) * 0.36);
  for (let i = samples; i >= 0; i--) {
    const age = i / samples;
    const at = t - age * trailTime;
    if (at < release || at >= turn + duration) continue;
    const approach = max(0, (turn - at) / (turn - release));
    const fall = max(0, (at - turn) / duration);
    const glide = max(0, 1 - (at - release) / (turn + 0.55 - release));
    const row = round(crest + h * 0.49 * approach ** 2 + (lip - crest) * fall ** 1.55);
    if (row >= lip) continue;
    const below = max(0, (row - y) / depth);
    const offset = track * (1 - 0.48 * below) + (w * 0.3 - track) * glide ** 1.55;
    const x = cx + side * round(offset);
    if (i) {
      const trail = fall > 0.42 ? '|' : (fall > 0) === (side < 0) ? '\\' : '/';
      const color = age > 0.67 || below > 0.6 ? '#c04a71' : age < 0.25 ? peach : coral;
      g.put(x, row, age > 0.8 ? '.' : trail, color);
    } else if (below > 0) {
      g.put(x, row, below < 0.7 ? 'o' : '.', below < 0.7 ? peach : coral);
    } else {
      g.write(x - 1, row, '(@)', coral);
      g.put(x, row, '@', sun);
      if (fall > 0.26) g.put(x, row + 1, 'v', coral);
    }
  }
}

// A ribbed back wall, dark shaft and continuous near edge. Keep the rim
// cool and undamaged; the only explosion is in the distant view.
function payload(g: Grid, cx: number, y: number, radius: number, t: number) {
  const depth = max(1, min(round(radius * g.aspect * 0.52), floor(g.rows * 0.16)));
  const lip = round(radius * 0.62);
  const rib = max(2, round(radius / 4));
  for (let j = -depth; j <= depth; j++) {
    const half = radius - round((radius - lip) * (abs(j) / (depth + 1)) ** 2);
    g.line(cx - half - 1, y + j, cx + half + 1, y + j, ' ', ice);
    if (j <= 0) {
      for (let i = -3; i <= 3; i++) {
        const x = i * rib;
        if (abs(x) < half - 2) g.put(cx + x, y + j, '|', j < -depth / 2 ? hull[2] : hull[0]);
      }
    }
    for (const side of sides) {
      const x = cx + side * half;
      g.put(x, y + j, j === 0 ? (side < 0 ? '[' : ']') : j * side < 0 ? '\\' : '/', ice);
      g.put(x - side, y + j, '#', hull[3]);
      if (half > 4) g.put(x - 2 * side, y + j, ':', hull[1]);
    }
  }
  g.line(cx - lip, y - depth - 1, cx + lip, y - depth - 1, '=', hull[4]);
  if (t < release) {
    const lock = radius + 2 + round(0.14 * g.cols * (1 - sweep(0.18, release - 0.34, t)));
    g.write(cx - lock - 2, y, '=>', cyan);
    g.write(cx + lock + 1, y, '<=', cyan);
    g.put(cx, y, '+', sun);
  } else {
    for (const side of sides) dive(g, cx, y, radius, depth, t, side);
  }
  g.line(cx - lip, y + depth + 1, cx + lip, y + depth + 1, '=', ice);
}

function run(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const approach = sweep(0, turn + 0.32, t);
  const lift = sweep(pullUp, pullUp + 0.85, t);
  const cx = round(w * (0.5 + 0.075 * sin(t * 2.5 - 1.1) * (1 - sweep(0, release, t))));
  const horizon = h * (0.34 - 0.118 * approach + 1.58 * lift);
  channel(g, cx, horizon, t);
  // Leave the foreground rim clear of the cockpit on shallow displays.
  const y = floor(horizon + h * (0.107 + 0.19 * approach + 0.32 * lift));
  const radius = max(3, round(min(w * 0.14, h * 0.79) * (0.23 + 0.77 * approach)));
  if (y - radius < h) payload(g, cx, y, radius, t);
  if (lift < 0.92) cockpit(g, t, lift);
}

// The light behind the gates resolves into two arms. Each carries a blue ridge
// of young stars, a dark dust lane and a finer, warmer filament on its inner edge.
function sky(g: Grid, cx: number, cy: number, span: number, t: number, drift: number, seed: number) {
  const { cols: w, rows: h } = g;
  const front = 1.47 * sweep(blast, blast + 3.8, t);
  if (front > 0) {
    const turn = 1.5 * (1 - sweep(blast, blast + 4.6, t)) + 0.048 * sin(drift * 0.09);
    const height = span * 0.84;
    for (let x = 0; x < w; x++) {
      const u = (x - cx) / (w * 0.47);
      const mid = cy - u * height * 0.36;
      const extent = height * sqrt(max(0, min(front, 1.26) ** 2 - u * u));
      for (let y = max(0, ceil(mid - extent)); y <= min(h - 1, mid + extent); y++) {
        const v = (y - mid) / height;
        const r = sqrt(u * u + v * v);
        const twist = (r - 1) * (7 - 3 * r) + turn;
        const c = cos(twist),
          s = sin(twist);
        const d = (v * c - u * s) * (u * c + v * s < 0 ? -1 : 1);
        const n = noise(x, y + seed);
        const cloud = noise(floor(x / 4), floor(y / 2) + seed);
        const cold = 1.22 - abs(d - 0.12 * r) / (0.15 + 0.25 * r);
        const warm = 0.94 - abs(d + 0.34 * r) / (0.1 + 0.14 * r);
        const core = 1.6 - r * 4.8;
        const light = max(core, cold, warm) + 0.85 * n + 0.37 * cloud - 0.95 - 0.46 * r;
        const k = floor(6 * (light - max(0, (r - 0.94) * 2.2, (r - front + 0.24) * 5)));
        if (k < 0) continue;
        const value = min(6, k);
        const hue = warm > cold || core > cold ? reef : sea;
        g.put(x, y, dust[value][floor(n * 31) % 3], hue[value]);
      }
    }
  }
  const pan = h * 0.42 * sweep(pullUp, clear, t);
  for (let i = 0; i < (w * h) / 18; i++) {
    const x = floor(noise(i, seed + 78) * w),
      y = floor((noise(i, seed + 54) * h + pan * (0.55 + (i % 4) * 0.15)) % h);
    const bright = sin(i + drift * 0.91);
    if (i % 43 === 0 && bright > 0.35) {
      g.write(x - 1, y, '-*-', blue);
      g.put(x, y, '*', ice);
    } else {
      g.put(x, y, i % 7 ? '.' : '+', bright < 0 ? '#495989' : i % 4 ? '#89a9df' : '#fdb4ce');
    }
  }
}

// Two nested fronts: a hard continuous lip, then ragged curtains of ionized gas.
function shock(g: Grid, cx: number, cy: number, span: number, t: number) {
  const p = (t - blast) / 2.45;
  if (p < 0 || p >= 1) return;
  const rx = (g.cols - 2) * (0.025 + 0.467 * (1 - (1 - p) ** 2)),
    ry = span * (0.05 + 0.9 * (1 - (1 - p) ** 2));
  const samples = ceil(7 * max(rx, ry));
  for (let i = 0; i < samples; i++) {
    const a = (i * 2 * PI) / samples;
    const x = rx * cos(a),
      y = ry * (sin(a) - tilt * cos(a));
    const n = noise(i, 11);
    if (n < (p - 0.65) * 2.8) continue;
    g.put(cx + x, cy + y, abs(y) > ry * 0.52 ? '=' : '+', n < 0.55 ? cyan : ice);
    if (n > 0.41) g.put(cx + x * 0.91, cy + y * 0.91, ':', blue);
    if (n > 0.68) g.put(cx + x * 0.83, cy + y * 0.83, '.', coral);
  }
}

// The hull fragments only after the reactor lights. Rotate each piece
// around its own center as the explosion throws it out of orbit.
function segment(
  g: Grid,
  cx: number,
  cy: number,
  span: number,
  rx: number,
  i: number,
  t: number,
  drift: number,
) {
  const a = ((i - 4) * PI) / 8;
  const distance = abs(12 - i);
  const age = (t - blast) * 1.62 - min(distance, 16 - distance) * 0.224;
  const charge = sweep(blast, blast + 0.12, t) * sweep(-0.45, 0, age) * (1 - sweep(0.3, 1.6, age));
  const split = 0.32 * sweep(0, 2.6, age) + 0.68 * sweep(2.1, 5.6, age);
  const side = i < 8 ? 1 : -1;
  const sector = i % 8;
  const wreck = sector === 4 || sector === 5 || sector === 7;
  if (!wreck && split === 1) return;
  const ry = span * 0.73;
  const ax = rx * cos(a),
    ay = ry * (sin(a) - tilt * cos(a));
  const bx = -rx * sin(a),
    by = ry * (cos(a) + tilt * sin(a));
  const roll = noise(i, 82) - 0.5;
  const endX = wreck
    ? side * g.cols * g.aspect * (sector === 4 ? 0.43 : sector === 5 ? 0.34 : 0.205)
    : ax * 2.5 + bx * 0.32;
  const endY = wreck
    ? side * span * (sector === 4 ? -0.08 : sector === 5 ? 0.33 : 0.51)
    : ay * 2.6 + by * 0.32;
  const arc = split * (1 - split);
  const x = cx + (ax * orbit * (1 - split) + endX * split + bx * arc * roll) / g.aspect;
  const y =
    cy + ay * orbit * (1 - split) + endY * split + by * arc * roll + split * 0.6 * sin(i + drift * 0.25);
  const angle = split * (roll * 5 + 0.65 + 0.056 * sin(i + drift * 0.17));
  const scale = 1 - split * (sector === 4 ? 0.17 : 0.34);
  const c = cos(angle) * scale,
    s = sin(angle) * scale;
  const ux = (c * ax - s * ay) / g.aspect,
    uy = s * ax + c * ay;
  const vx = (c * bx - s * by) / g.aspect,
    vy = s * bx + c * by;
  const inverse = 1 / (ux * vy - uy * vx);
  const w = abs(ux) * 0.27 + abs(vx) * 0.23,
    h = abs(uy) * 0.27 + abs(vy) * 0.23;
  if (x + w < 0 || y + h < 0 || x - w >= g.cols || y - h >= g.rows) return;

  for (let py = max(0, ceil(y - h)); py <= min(g.rows - 1, y + h); py++) {
    for (let px = max(0, ceil(x - w)); px <= min(g.cols - 1, x + w); px++) {
      const r = orbit + ((px - x) * vy - (py - y) * vx) * inverse;
      if (r < 0.635 || r > 1.15) continue;
      const u = (((py - y) * ux - (px - x) * uy) * inverse) / (0.199 * r);
      const edge = abs(u);
      if (edge > 0.96 || (r > 1.07 && edge > 0.58)) continue;
      const n = noise(floor(u * 8), floor(r * 19) + i);
      if (edge > 0.96 - split * n * 0.43) continue;
      const seam = edge > 0.8 - split * n * 0.43;
      const bevel = r > 1.025 || r < 0.695 || abs(edge - 0.6) < 0.08;
      const v = floor(2.5 - sin(a) - cos(a) + 1.65 * n + (bevel ? 1 : seam ? -2 : -1) - split);
      const k = max(0, min(5, v));
      let ink = hull[k],
        glyph = plating[k][floor(n * 3)];
      if (charge > n && (seam || r < 0.82 || edge < 0.24)) {
        ink = charge > 0.87 ? sun : charge > 0.53 ? peach : coral;
        glyph = charge > 0.75 ? '@' : '%';
      } else if (r > 0.74 && r < 0.84) {
        ink = split < 0.38 ? coral : n > 0.58 ? peach : '#b95768';
        glyph = abs(vx) > abs(vy) ? '=' : '|';
      } else if (edge < 0.42 && r > orbit && r < 1.02) {
        ink = edge < 0.14 ? cyan : '#272b55';
        glyph = edge < 0.14 ? 'o' : '#';
      }
      g.put(px, py, glyph, ink);
    }
  }
  if (charge > 0.56) g.write(x - 1, y, '*@*', sun);

  // Splinters peel off the severed ends, curling across the flight path.
  if (age <= 0) return;
  for (let j = 0; j < 13; j++) {
    const n = noise(i, j + 54);
    const p = min(1, age / (1.4 + n * 3));
    const reach = (j % 2 ? -1 : 1) * (0.19 + (0.13 + 0.31 * n) * p);
    const lift = (noise(j, i) - 0.5) * p * (1.6 - p);
    const dx = reach * vx + lift * ux,
      dy = reach * vy + lift * uy;
    if (p < 0.7) g.line(x + dx * 0.65, y + dy * 0.65, x + dx, y + dy, '.', coral);
    g.put(x + dx, y + dy, p < 0.65 ? '*' : '.,/%+'[j % 5], p < 0.65 ? sun : j % 3 ? hull[j % 4] : coral);
  }
}

function nova(g: Grid, cx: number, cy: number, span: number, t: number, drift: number) {
  const age = t - blast;
  const burst = sweep(0, 0.85, age) * (1 - sweep(1.46, 3.1, age));
  if (burst > 0) {
    const p = age / 3.1;
    for (let i = 0; i < 80; i++) {
      const a = (PI * i) / 40;
      const n = noise(i, 162);
      const reach = (0.19 + 0.98 * n) * sweep(0, 0.45, p);
      const dx = cos(a) * reach * g.cols * 0.42,
        dy = sin(a) * reach * span;
      const base = 0.1 + 0.9 * p;
      const color = i % 3 ? cyan : peach;
      if (n < burst) g.line(cx + dx * base, cy + dy * base, cx + dx, cy + dy, i % 2 ? '.' : ':', color);
      if (n > p) g.put(cx + dx, cy + dy, '+', i % 2 ? ice : sun);
    }
  }
  const size = 0.035 + burst * 0.29 + sweep(0.55, 4.1, age) * (0.06 + 0.006 * sin(drift));
  for (const side of sides) {
    const ray = ceil(size * g.cols);
    for (let j = 1; j <= ray; j++) {
      const q = j / ray;
      g.put(cx + side * j, cy, q < 0.22 ? '=' : q < 0.72 ? '-' : '.', q < 0.45 ? sun : peach);
    }
    for (let j = 1; j <= ceil(size * span * 1.7); j++) {
      g.put(cx, cy + side * j, j === 1 ? '!' : '|', j < 3 ? ice : cyan);
    }
  }
  if (age < 2.02) {
    const core = max(1.7, span * 0.13);
    const bloom = core + (span * 0.65 - core) * sweep(0, 0.68, age);
    fire(g, cx, cy, bloom * (1 - sweep(0.75, 2.02, age)));
  }
  g.write(cx - 1, cy, '*@*', ice);
  g.put(cx, cy, '@', sun);
}

// A freighter, two fighters and a twin-engine bomber. The small shuttles
// belong to the extra-work epilogue, not the four-ship escape.
const freighter = [
  '    .------.  _',
  '  /   ____  \\/o>',
  ' [   / __ \\  ====>',
  '[:  ( (@) )    /',
  ' [   \\____/  ====>',
  '  \\         /',
  "    '-----'",
];
const runner = ['  .---.=>', '[::(@) /', "  '---'=>"];
const fighter = ['  \\\\_.', '[::=(@)=>', "  //-'"];
const scout = ['  \\_', '<=o=>', '  /-'];
const bomber = ['[::]=====', '   |--(@)>', '[::]====='];
const skiff = ['[=]--', '  |-o>', '[=]--'];
const formation = [
  { big: freighter, small: runner, x: 0.265, y: 0, delay: 0 },
  { big: fighter, small: scout, x: 0.114, y: -0.49, delay: 0.22 },
  { big: fighter, small: scout, x: 0.142, y: 0.46, delay: 0.37 },
  { big: bomber, small: skiff, x: -0.218, y: 0.32, delay: 0.51 },
];

function escape(g: Grid, cx: number, cy: number, span: number, t: number, drift: number) {
  const wide = g.cols >= 100 && span >= 12;
  for (const { big, small, x: dx, y: dy, delay } of formation) {
    const p = sweep(regroup + delay, regroup + 2.16 + delay, t);
    if (!p) continue;
    const ship = wide ? big : small;
    const x = round((cx + g.cols * (dx + sin(drift * 0.41 + dy) * 0.012)) * p - (1 - p) * ship[0].length);
    const y = round(cy + dy * max(8, span) + 0.51 * sin(drift * 0.87 + dy * 4));
    const wake = round(p * g.cols * (dy ? 0.113 : 0.205));
    for (let j = 1; j <= wake; j++) {
      const r = j / wake;
      g.put(
        x - j,
        y - dy * r * r * span * 0.42,
        r < 0.35 ? '=' : r < 0.67 ? '-' : '.',
        r < 0.16 ? sun : r < 0.38 ? peach : coral,
      );
    }
    const mid = floor(ship.length / 2);
    for (let row = 0; row < ship.length; row++) {
      const line = ship[row];
      for (let col = 0; col < line.length; col++) {
        const ch = line[col];
        if (ch === ' ') continue;
        const ink = ch === '@' || ch === 'o' ? sun : ch === ':' ? cyan : row > mid ? blue : ice;
        g.put(x + col, y + row - mid, ch, ink);
      }
    }
  }
}

// One gold cabin per extra completion, in two mirrored, staggered fleets.
function convoy(g: Grid, cx: number, cy: number, span: number, extras: number, drift: number) {
  const lanes = min(7, max(1, floor((g.cols * 0.36) / 5)));
  const count = min(extras, lanes * 4);
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    const row = floor(i / (2 * lanes));
    const u = ((floor(i / 2) % lanes) + 0.35 + row * 0.42) / lanes;
    const x = round(cx + side * g.cols * (0.46 - u * 0.36));
    const y = round(cy + side * (span * (0.88 - 0.11 * sin(PI * u)) - row * 2));
    g.write(x - 1, y, side > 0 ? '=o>' : '<o=', cyan);
    g.put(x, y, '*', sun);
    g.put(x - side * 2, y, sin(drift * 1.6 + i) < 0 ? '.' : '-', peach);
  }
}

// As the deck drops away, follow the same fighter seen during work. Give
// it a full beat of dark sky between its engines and the unbroken sphere.
function climb(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const lift = sweep(pullUp + 0.38, pullUp + 1.97, t);
  const bank = sweep(pullUp + 0.92, clear + 0.46, t);
  const away = sweep(blast - 0.42, blast + 0.94, t);
  const x = w * (0.5 + 0.293 * bank + 0.045 * sweep(clear, blast, t) + 0.41 * away);
  const y = h * (1.36 - 0.81 * lift - 0.31 * bank - 0.26 * away);
  const size = w >= 106 && h >= 26 && lift < 0.89 ? 2 : w >= 67 && bank < 0.87 ? 1 : 0;
  const roll = 1.9 * sin(PI * bank) + 0.73 * bank;
  flightLeader(g, x, y, roll, t, size);
}

export function fracture(g: Grid, t: number, extras: number, scene: Scene): void {
  const drift = scene.phase === 'paused' ? 0 : max(0, t - sortieTime);
  const w = g.cols;
  const cx = floor(w / 2),
    cy = floor(g.rows / 2);
  const span = min((g.rows - 1) / 2, w * g.aspect * 0.38);
  const far = min(span * 0.81, w * g.aspect * 0.174);
  sky(g, cx, cy, span, t, drift, scene.seed);
  if (t >= pullUp + 0.55 && t < blast + 0.62) {
    const near = min(1.24 * g.rows, 0.46 * w * g.aspect);
    const zoom = 1 - sweep(pullUp + 0.55, clear, t);
    const radius = (far + (near - far) * zoom) * (1 - 0.64 * sweep(blast, blast + 0.62, t));
    station(g, cx, cy + (near + g.rows - cy) * zoom, radius, t, scene, true);
  }
  if (t < pullUp + 0.85) run(g, t);
  if (t >= blast) {
    const scale = far + (span - far) * sweep(blast, blast + 0.45, t);
    const rx = min(scale * (1 + 0.76 * sweep(blast, blast + 1.15, t)), w * g.aspect * 0.39);
    shock(g, cx, cy, scale, t);
    for (let i = 0; i < 16; i++) segment(g, cx, cy, scale, rx, i, t, drift);
    nova(g, cx, cy, scale, t, drift);
  }
  if (t > pullUp + 0.38 && t < blast + 0.94) climb(g, t);
  if (t >= regroup) escape(g, cx, cy, span, t, drift);
  if (t >= sortieTime && extras) convoy(g, cx, cy, span, extras, drift);
}
