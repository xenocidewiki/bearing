import { noise, type Grid, type Scene, type World } from '../world.ts';

const { abs, ceil, cos, floor, hypot, max, min, PI, round, sin, sqrt } = Math;
const sides = [-1, 1];
const launch = [0.62, 0.16, 0.38, 0.86];
const ice = '#dbf7ff',
  blue = '#79ccff',
  cyan = '#38edff',
  steel = '#538cbb';
const red = '#ff385e',
  rose = '#ff7699',
  gold = '#ffbd5b',
  fire = '#fff5bb';
const green = '#6bff68',
  lime = '#ddffb0',
  jade = '#28bc70',
  violet = '#b78bff';
const fraction = (n: number) => n - floor(n);
const clamp = (n: number, a: number, b: number) => min(b, max(a, n));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

function space(g: Grid, t: number, seed: number, pan: number, day?: number) {
  const { cols: w, rows: h } = g;
  // Two folds of stardust with a dark rift. Keep the dust fixed within its layer.
  const drift = round(pan * w * 0.035 + 3 * sin(t * 0.08));
  const tilt = day === undefined ? -0.57 : 1.14 * (day - 0.5);
  for (let x = 0; x < w; x++) {
    const u = (x + drift) / w;
    const ridge = h * (0.425 + tilt * (u - 0.5) + 0.08 * sin(u * 12) + 0.028 * cos(u * 34));
    for (let y = max(0, floor(ridge - h * 0.26)); y < min(h, ridge + h * 0.3); y++) {
      const n = noise(x + drift, y + seed);
      const d = (y - ridge) / h;
      const cloud = n - 3 * abs(abs(d) - 0.068) - 0.13 * cos(36 * u + d * 14);
      if (cloud > 0.43)
        g.put(
          x,
          y,
          cloud > 0.82 ? ':*+'[floor(n * 23) % 3] : '.,`'[floor(n * 31) % 3],
          d < 0 ? (cloud > 0.72 ? '#6a539e' : '#393a73') : cloud > 0.73 ? '#854978' : '#502f60',
        );
    }
  }
  for (let i = 0; i < (w * h) / 25; i++) {
    const z = fraction(noise(i, seed) + t * (0.013 + (i % 4) * 0.007));
    const x = w * (0.5 + (noise(i + 328, seed) - 0.5) * (0.3 + z * 1.28) - pan * z * 0.1);
    const y = h * (0.47 + (noise(i, seed + 721) - 0.5) * (0.3 + z * 1.28));
    if (z < 0.21 || x < 0 || y < 0 || x >= w || y >= h) continue;
    const glint = sin(i + t * 1.75);
    g.put(
      x,
      y,
      z > 0.8 && glint > 0.35 ? '+' : i % 6 ? '.' : '*',
      z < 0.55 ? '#474775' : glint > 0.6 ? ice : i % 3 ? '#8aa7e6' : violet,
    );
  }
  for (const side of sides) {
    const x = w * (0.49 + side * 0.409 - pan * 0.08 + 0.01 * cos(t * 0.25));
    const y = h * (0.61 - side * 0.03 + 0.022 * sin(t * 0.3));
    const tint = side < 0 ? violet : blue;
    g.write(x - 3, y, sin(t + side) > 0 ? '.--+--.' : ' .-+-. ', tint, true);
    g.put(x, y - 1, '|', tint);
    g.put(x, y + 1, '|', tint);
    g.put(x, y, '*', ice);
  }
}

// Trace a constellation round each limb. The knots stay fixed while the dust
// and ordinary stars drift behind them. Only today's real steps add stars.
const constellation = [
  [0.096, 0.135],
  [0.155, 0.186],
  [0.212, 0.1],
  [0.27, 0.044],
  [0.183, 0.03],
  [0.126, 0.064],
  [0.047, 0.034],
  [0.027, 0.208],
  [0.091, 0.282],
  [0.033, 0.36],
  [0.074, 0.438],
  [0.029, 0.524],
];
function starChart(g: Grid, count: number) {
  const { cols: w, rows: h } = g;
  for (const side of sides) {
    const stars = min(constellation.length, count);
    if (!stars) break;
    const edge = side < 0 ? w - 1 : 0;
    for (let i = 1; i < stars; i++) {
      const [x, y] = constellation[i - 1];
      const [u, v] = constellation[i];
      g.line(edge + side * x * w, y * h, edge + side * u * w, v * h, '.', '#bc6cbc');
    }
    for (let i = 0; i < stars; i++) {
      const [u, v] = constellation[i];
      const x = edge + side * round(u * w),
        y = round(v * h);
      g.put(x - 1, y, '-', '#ff88df');
      g.put(x + 1, y, '-', '#ff88df');
      if (i === 0 || (h >= 32 && i % 4 === 0)) {
        g.put(x, y - 1, '|', '#ff88df');
        g.put(x, y + 1, '|', '#ff88df');
      }
      g.put(x, y, '*', '#fff3cd');
    }
    count -= stars;
  }
}

const dawn = ['#34315d', '#4c4268', '#705570', '#92687a', '#bb8075', '#eba574', '#ffd199', '#fff1ce'];
const dusk = ['#27284c', '#423663', '#544a86', '#6654a3', '#796fc2', '#a38ddd', '#d1acfb', '#faf0ff'];
const armor = ['#34315d', '#4c4c7e', '#515f93', '#597ead', '#78a0c7', '#9ec6e5', '#c4e0f6', ice];
const plates = ['..::,', '::;=-', ':+=il', 'llx+%', 'X8%#H', 'H8M#@', 'MB#@W', '#W@@M'];

// Project the plating in latitude/longitude. A shared panel value gives each slab
// a face, a bright bevel and a recessed seam instead of independent pixel noise.
function sphere(g: Grid, cx: number, cy: number, r: number, t: number, scene: Scene, quiet: boolean) {
  const { seed, dayProgress: day } = scene;
  const rx = r / g.aspect;
  // The lit face sweeps left to right, broadening at midday. Hidden time
  // keeps the original fixed studio light, even as the view turns.
  const high = day === undefined ? 0 : sin(PI * day);
  const sunX = day === undefined ? -0.62 : -0.86 * cos(PI * day);
  const sunY = day === undefined ? -0.66 : -0.34 - 0.38 * high;
  const sunZ = 0.28 + 0.4 * high;
  const palette = day === undefined ? armor : day < 0.25 ? dawn : day > 0.75 ? dusk : armor;
  for (let y = ceil(cy - r); y <= cy + r; y++) {
    const v = (y - cy) / r;
    const edge = rx * sqrt(max(0, 1 - v * v));
    const lat = Math.asin(v) * 9;
    const deck = floor(lat);
    const offset = noise(deck, seed) * 8 + t * 0.085;
    for (let x = ceil(cx - edge); x <= cx + edge; x++) {
      const u = (x - cx) / rx;
      const z = sqrt(max(0, 1 - u * u - v * v));
      const lon = Math.atan2(u, z) * (6 + (deck % 3)) + offset;
      const plate = noise(floor(lon), deck + seed);
      const fine = noise(floor(lon * 7), floor(lat * 2) + seed);
      const bevel = fraction(lon) < 0.14;
      const seam = fraction(lat) < 0.21;
      const light = sunZ * z + sunX * u + sunY * v;
      const value = clamp(
        floor(1.1 + light * 4.6 + 2.3 * (plate - 0.5) + fine + (bevel ? 0.8 : seam ? -1.6 : 0)),
        0,
        7,
      );
      let color = palette[value];
      let char = plates[value][floor(fine * 5)];
      if (z < 0.22) {
        color = light > 0 ? palette[7] : violet;
        char = abs(v) > 0.8 ? (v > 0 ? '_' : '=') : v * u < 0 ? '/' : '\\';
      } else if (bevel || seam) {
        char = bevel ? '|I:'[floor(fine * 3)] : fine < 0.55 ? '=' : '-';
      } else if (plate < 0.17) {
        char = fine > 0.53 ? 'H' : '+';
      }
      if (light < 0.28 && fine > 0.83 && (seam || plate > 0.63)) {
        color = plate > 0.73 || quiet ? blue : gold;
        char = fine > 0.95 ? '=' : '.';
      }
      g.put(x, y, char, color);
    }
  }
  // The equatorial cut is in shadow, with illuminated hangars along its lip.
  for (let i = -floor(rx); i <= rx; i++) {
    const x = cx + i;
    const d = i / rx;
    const y = cy + r * (0.083 * sqrt(1 - d * d) - 0.074 * d);
    const k = floor(Math.asin(d) * rx + t * 0.36);
    g.put(x, y - 1, k % 5 ? '=' : ']', d * sunX > 0.2 ? palette[7] : steel);
    g.put(x, y + 1, k % 7 ? '-' : '|', d * sunX > 0 ? steel : '#825c9f');
    const lit = (k + round(t * 7)) % 19 === 0;
    g.put(
      x,
      y,
      lit ? '*' : k % 8 === 0 ? '[' : k % 8 === 2 ? ']' : k % 3 ? '.' : ' ',
      lit ? ice : k % 8 === 0 || k % 8 === 2 ? (quiet ? cyan : gold) : '#422e58',
    );
  }
}

function dish(g: Grid, x: number, y: number, r: number, t: number, active: boolean) {
  const a = g.aspect;
  const pulse = fraction((t + 1.4) / 10) * 10;
  const charging = active && pulse < 2.3;
  const firing = charging && pulse > 1.04;
  for (let j = -ceil(r); j <= r; j++) {
    for (let i = -ceil(r / a); i <= r / a; i++) {
      const u = (i * a) / r,
        v = j / r;
      const d = hypot(u, v + u * 0.16);
      if (d > 1.08) continue;
      const near = u + v > 0;
      if (d > 0.85) {
        g.put(x + i, y + j, abs(v) > 0.65 ? '=' : u * v > 0 ? '/' : '\\', near ? steel : ice);
      } else {
        const spoke = abs(sin(6 * Math.atan2(v, u))) < 0.3;
        g.put(
          x + i,
          y + j,
          d > 0.7 ? ':' : spoke ? '+' : near ? 'o' : '.',
          d > 0.7 ? '#232348' : charging && spoke ? jade : near ? '#6198b3' : '#36416b',
        );
      }
    }
  }
  g.write(x - 1, y, '(*)', charging ? lime : active ? green : ice);
  if (!charging) return;
  const fx = x - (1.98 * r) / a,
    fy = y - r * 0.48;
  for (let i = 0; i < 8; i++) {
    const theta = (PI * (i + 0.5)) / 4;
    const sx = x + (cos(theta) * r * 0.78) / a;
    const sy = y + (sin(theta) - 0.16 * cos(theta)) * r * 0.78;
    const p = min(1, pulse * 1.12);
    g.line(
      sx,
      sy,
      mix(sx, fx, p),
      mix(sy, fy, p),
      abs(sy - fy) < 1 ? '-' : sy > fy ? '\\' : '/',
      i % 2 ? green : jade,
    );
    g.put(sx, sy, '*', lime);
  }
  if (firing) {
    const end = g.rows * (0.025 + (pulse - 1.04) * 0.09);
    if (g.rows > 26) {
      g.line(0, end - 1, fx, fy - 1, '.', jade);
      g.line(0, end + 1, fx, fy + 1, "'", green);
    }
    g.line(0, end, fx, fy, '=', green);
    g.line(fx * 0.48, mix(end, fy, 0.48), fx, fy, '=', lime);
    g.write(fx - 2, fy, '-<@>-', lime);
    g.put(fx, fy - 1, '+', green);
    g.put(fx, fy + 1, '+', green);
  }
}

// Keep the same silhouette, plate pattern and light during the approach
// and the final run. The dish is distinct from the target on the hull.
export function station(g: Grid, cx: number, cy: number, r: number, t: number, scene: Scene, quiet: boolean) {
  sphere(g, cx, cy, r, t, scene, quiet);
  dish(g, cx - (r * 0.31) / g.aspect, cy - r * 0.402, r * 0.33, t, scene.phase === 'focus' && !quiet);
}

// Perspective from the exhaust port down the two trench walls. Moving ribs
// use reciprocal depth so that they accelerate as they pass under the camera.
function trench(g: Grid, x: number, y: number, scene: Scene, quiet: boolean) {
  const { time: t, steps, done } = scene;
  const through = scene.passage && scene.passage.kind !== 'off' ? scene.through : undefined;
  const length = g.rows - y;
  const approach = through == null ? -1 : Math.round((length - 1) * (1 - through));
  for (let j = 0; j < length; j++) {
    const z = (j + 1) / length;
    const span = g.cols * z;
    const depth = 4 / z + t * 3;
    const rib = fraction(depth) < 0.26;
    const light = fraction(depth * 0.5) < 0.34;
    for (const side of sides) {
      const bound = min(span * 0.76, side < 0 ? x : g.cols - x);
      for (let i = side < 0 ? 1 : 0; i <= bound; i++) {
        const u = i / span;
        const n = noise(floor(u * 52), floor(depth * 3));
        let c = ' ',
          color = '#2c3756';
        if (u > 0.62) {
          c = rib ? '#' : n < 0.66 ? '=' : '+';
          color = rib ? steel : '#4a5580';
        } else if (u > 0.33) {
          c = rib ? 'H' : n < 0.2 ? '|' : n < 0.5 ? ':' : '-';
          color = rib ? '#5e6e98' : '#383b61';
          if (light && n > 0.83) {
            c = '=';
            color = quiet ? blue : gold;
          }
        } else if (rib || n > 0.9) {
          c = n > 0.4 ? '.' : '-';
        }
        g.put(x + side * i, y + j, c, color);
      }
      const slope = side > 0 ? '\\' : '/';
      // The two banks of runway lamps light up from here to the horizon.
      // The gate at the far end lights separately, only for completed steps.
      const passed = approach >= 0 && j >= approach;
      const edge = round(x + side * span * 0.33);
      g.put(edge, y + j, slope, passed ? cyan : steel);
      if (j === approach) g.write(edge - 1, y + j, '<*>', fire);
      g.put(x + side * span * 0.26, y + j, passed ? '=' : rib ? '+' : '.', passed ? cyan : steel);
      g.put(x + side * span * 0.62, y + j, slope, blue);
      const top = x + side * span * 0.75;
      if (rib && z > 0.28) {
        g.write(top - 1, y + j - 1, '[!]', quiet ? cyan : rose);
        g.put(top, y + j - 2, '|', blue);
      }
    }
  }
  g.write(x - 3, y, '<[(o)]>', quiet ? cyan : fire);
  const lamps = min(steps, 9, floor(g.cols * 0.08));
  for (let i = 0; i < lamps; i++) {
    const lit = (i + 1) * steps <= done * lamps;
    for (const side of sides) g.put(x + side * (i + 4), y, lit ? '#' : '-', lit ? cyan : steel);
  }
}

// Each entry is the port half and the centreline, mirrored once at load time.
const opposite: Record<string, string> = {
  '/': '\\',
  '\\': '/',
  '[': ']',
  ']': '[',
  '(': ')',
  ')': '(',
  '<': '>',
  '>': '<',
};
export function wings(...rows: string[]) {
  const radius = max(...rows.map((row) => row.length)) - 1;
  return rows.map((row) => {
    const half = row.slice(0, -1).padStart(radius);
    return (
      half +
      row.slice(-1) +
      [...half]
        .reverse()
        .map((c) => opposite[c] ?? c)
        .join('')
    );
  });
}
const xWings = [
  wings('|       ^', '`==(@) /A', '     ==[#', '.==(@) \\V', '|        '),
  wings(
    '-!          ',
    ' `==.__    ^',
    "    '--(@)/A",
    '       \\=[#',
    '    .--(@)\\V',
    ' .==`        ',
    '-!          ',
  ),
  wings(
    ' |                ',
    '-+--             ^',
    '  `===.__       /A',
    '      `--=[(@)]/[#',
    '           \\===|:#',
    '           /===|:_',
    '      .--=[(@)]\\_V',
    '  .===`           ',
    '-+--              ',
  ),
];
const ties = [
  ['|-o-|'],
  [' /|   |\\ ', '|#|-(o)-|#|', ' \\|   |/ '],
  wings(' /|      ', '/#|  .--.', '|X|==[(+', '\\#|  `--`', ' \\|      '),
  wings(
    '  /|       ',
    ' /#|    ___',
    '|#X|  ./###',
    '|#X|==[|( +',
    '|#X|  `\\___',
    ' \\#|       ',
    '  \\|       ',
  ),
];

function ship(g: Grid, x: number, y: number, art: string[], bank: number, rebel: boolean) {
  for (let j = 0; j < art.length; j++) {
    const row = art[j],
      middle = (row.length - 1) / 2,
      dy = j - floor(art.length / 2);
    for (let i = 0; i < row.length; i++) {
      const c = row[i];
      if (c === ' ') continue;
      const dx = i - middle;
      const color = rebel
        ? c === '@'
          ? fire
          : '()!+'.includes(c)
            ? red
            : c === '=' || c === 'A'
              ? cyan
              : c === '#'
                ? blue
                : ice
        : c === '+' || c === 'o'
          ? lime
          : c === 'X'
            ? '#93568c'
            : c === '#'
              ? '#d078ac'
              : c === '=' || c === '|'
                ? rose
                : dy < 0
                  ? fire
                  : '#ff9c7b';
      g.put(x + dx, y + dy + round((bank * dx) / max(1, middle)), c, color);
    }
  }
}

export function fighter(
  g: Grid,
  x: number,
  y: number,
  bank: number,
  t: number,
  size: number,
  holding = false,
  parked = false,
) {
  const art = xWings[size];
  const radius = floor(art[0].length / 2);
  for (const side of sides) {
    if (parked) {
      const light = x + side * (radius + 2);
      g.write(light - 1, y, '[*]', gold);
      g.put(light, y, '*', fire);
    } else if (!holding) {
      const dx = side * (size === 2 ? 5 : size === 1 ? 3 : 4);
      const dy = y + round((bank * dx) / radius) + (size === 2 ? 2 : 1);
      const length = 2 + size + round(sin(t * 14 + side));
      for (let i = length; i > 0; i--) {
        g.put(
          x + dx - bank * i * 0.4,
          dy + i,
          i === length ? '.' : i === 1 ? 'V' : '!',
          i > 2 ? violet : rose,
        );
      }
    }
  }
  ship(g, x, y, art, bank, true);
}

function flare(g: Grid, x: number, y: number, p: number) {
  const scale = g.rows * 0.85;
  const count = 72;
  for (let i = 0; i < count; i++) {
    const angle = (i * 2 * PI) / count;
    const d = (0.18 + p) * scale * (0.35 + 0.65 * noise(i, 3));
    const dx = (d * cos(angle)) / g.aspect,
      dy = d * sin(angle);
    const color = i % 2 ? cyan : ice;
    if (p < 0.62) g.line(x + dx * 0.51, y + dy * 0.51, x + dx, y + dy, '.', color);
    if (noise(i, 13) > p * p) g.put(x + dx, y + dy, p > 0.6 ? '.' : i % 2 ? '+' : '*', color);
  }
  if (p < 0.36) g.write(x - 2, y, '-<@>-', fire);
}

// Intercept on the flight clock, not the work clock. Both shots use the
// same banked wingtips and moving target as the ships in this frame.
function volley(
  g: Grid,
  age: number,
  tx: number,
  ty: number,
  x: number,
  y: number,
  bank: number,
  size: number,
) {
  const wings = xWings[size];
  const radius = floor(wings[0].length / 2) - (size ? 1 : 0);
  for (const side of sides) {
    const head = 1 + (age + (side < 0 ? 0.13 : 0)) / 0.48;
    if (head < 0 || head > 1.2) continue;
    const mx = x + side * radius;
    const my = y - floor(wings.length / 2) + round(side * bank);
    const bolt = abs(tx - mx) < (my - ty) * 0.45 ? '|' : tx > mx ? '/' : '\\';
    const tail = max(0, head - 0.22);
    const px = mix(mx, tx, min(1, head)),
      py = mix(my, ty, min(1, head));
    g.line(mix(mx, tx, tail), mix(my, ty, tail), px, py, bolt, red);
    g.put(px, py, head < 1 ? bolt : '*', head < 1 ? rose : fire);
    if (head < 0.16) g.put(mx, my - 1, '*', fire);
  }
  if (age < 0) return;
  const burst = age / 0.46;
  for (let i = 0; i < 10; i++) {
    const angle = i * ((2 * PI) / 10) + 0.3;
    const length = (i % 2 ? 3 : 5) * burst;
    g.put(
      tx + (cos(angle) * length) / g.aspect,
      ty + sin(angle) * length,
      burst > 0.66 ? '.' : i % 2 ? '*' : '+',
      burst < 0.25 ? fire : i % 2 ? gold : red,
    );
  }
  if (burst < 0.4) g.put(tx, ty, '*', fire);
}

function flyby(
  g: Grid,
  slot: number,
  scene: Scene,
  pilotX: number,
  pilotY: number,
  pilotBank: number,
  pilotSize: number,
) {
  const side = slot % 2 ? 1 : -1;
  const pair = floor(slot / 2);
  const offset = noise(slot, scene.seed);
  const period = 9.5 + offset;
  const p = fraction(scene.time / period + launch[pair] + (side > 0 ? 0.07 : 0));
  // Stagger the pair. One takes a glancing hit; the other breaks apart.
  const age = (p - (side > 0 ? 0.3 : 0.49)) * period;
  const destroyed = !scene.still && side < 0 && age >= 0;
  if (destroyed && age > 0.46) return;
  const turn = p * PI * 2 + offset * 1.7;
  const x = 0.5 + side * (0.067 + 0.36 * p + 0.23 * p ** 7 + 0.038 * sin(turn * 1.5));
  if (x <= 0 || x >= 1) return;
  const y = 0.38 - 0.23 * sin(PI * p) + 0.34 * p ** 2 - 0.094 * sin(turn) - 0.035 * side;
  const bank = cos(turn) * side * min(1.25, p * 1.8);
  const size = min(g.cols < 65 ? 1 : g.cols < 115 || g.rows < 28 ? 2 : 3, floor(p * 5.4));
  const tx = x * g.cols,
    ty = y * g.rows;
  if (!destroyed) ship(g, tx, ty, ties[size], bank, false);
  if (!scene.still && age >= -0.61 && age <= 0.46)
    volley(g, age, tx, ty, pilotX, pilotY, pilotBank, pilotSize);
}

export function createSiege(): World {
  let caption = 'In orbit';
  return {
    status: () => caption,
    draw(g, scene) {
      const { cols: w, rows: h } = g;
      const { time: t, phase, parked, seed } = scene;
      const complete = scene.steps > 0 && scene.done === scene.steps;
      const holding = parked || complete || phase === 'paused' || phase === 'break' || phase === 'closed';
      caption = holding ? 'In orbit' : 'Approach';
      const focused = !holding && phase === 'focus';
      const age = t - scene.victory;
      const arriving =
        !scene.still && !parked && phase !== 'paused' && scene.done > 0 && age >= 0 && age < 2.1;
      const quiet = holding || arriving;

      // Fly a wide arc during focus. During a hold the ships fall into a fixed
      // formation while the sky and the runway keep their own time.
      const pan = quiet ? 0 : (focused ? 1 : 0.4) * (0.135 * sin(t * 0.81) + 0.05 * sin(t * 1.93));
      const bank = quiet ? 0 : (focused ? 0.75 : 0.3) * sin(t * 1.41);
      const r = min(h * 0.47, w * g.aspect * 0.34);
      const cx = round(w * (0.5 - pan * 0.13)),
        cy = round(h * 0.49);
      const portY = round(cy + r * 0.38);
      space(g, t, seed, pan, scene.dayProgress);
      starChart(g, scene.todayDone);
      station(g, cx, cy, r, t, scene, quiet);
      trench(g, cx, portY, scene, quiet);

      const size = w >= 123 && h >= 31 ? 2 : w >= 74 && h >= 25 ? 1 : 0;
      const x = w * (0.5 + pan);
      // Leave the gate lights visible above the nose on shallow displays.
      const y = max(
        h * (parked ? 0.85 : quiet ? 0.8 : 0.797 + 0.024 * cos(t * 1.39)),
        portY + floor(xWings[size].length / 2) + 1,
      );
      if (quiet) {
        if (arriving) flare(g, cx, portY, age / 2.1);
        const spread = arriving ? min(1, age / 1.65) : 1;
        for (const side of sides) {
          const x = cx + side * min(w * (0.12 + spread * 0.2), w / 2 - 9);
          const y = h * (0.69 - spread * 0.17);
          ship(g, x, y, xWings[0], -side * (1 - spread), true);
        }
      } else {
        const count = 4 + round(scene.busy * 4);
        for (let i = 0; i < count; i++) flyby(g, i, scene, x, y, bank, size);
      }
      fighter(g, x, y, bank, t, size, quiet, parked);
    },
  };
}
