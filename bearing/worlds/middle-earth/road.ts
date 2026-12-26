import { noise, type Grid, type Scene, type World } from '../world.ts';
import { westGate } from './west-gate.ts';

const { abs, ceil, cos, floor, max, min, round, sin, sqrt } = Math;
const ice = '#d8ffff',
  silver = '#8bdfef',
  amber = '#ffb336',
  gold = '#ffe282',
  flame = '#ff6923';
const legs = [
  'The Shire > Rivendell',
  'Rivendell > Moria',
  'Moria > Mordor / Mount Doom',
  'Mordor / Mount Doom',
];

// The moon keeps block time. Daylight moves independently across the snow and water.
const daylight = [
  { mist: '#874a58', cloud: '#ffab82', snow: '#ffd4b0', rock: '#936374' },
  { mist: '#456b87', cloud: '#e5c795', snow: '#fff1cd', rock: '#7398a3' },
  { mist: '#275c87', cloud: '#78cced', snow: '#ecffff', rock: '#53abc1' },
  { mist: '#674974', cloud: '#fa907a', snow: '#ffc98d', rock: '#ab696c' },
  { mist: '#462f6c', cloud: '#a46fb5', snow: '#d1b6ff', rock: '#69599c' },
];
type Light = (typeof daylight)[number];

function sky(g: Grid, t: number, seed: number, moon: number, day?: number, light?: Light) {
  const { cols: w, rows: h, aspect } = g;
  const mx = round(w * moon),
    my = round(h * (0.21 - 0.08 * sin(Math.PI * moon)));
  const r = min(0.118 * h, 0.09 * w * aspect);
  const elevation = day === undefined ? 0 : sin(Math.PI * day);
  const stars = 0.95 + 0.044 * elevation;
  for (let y = 0; y < h * 0.59; y++) {
    const haze = light ? 0.68 - 2.9 * abs(y / h - 0.29 + 0.19 * elevation) + 0.14 * sin(y * 3.4) : 0;
    for (let x = 0; x < w; x++) {
      const dx = ((x - mx) * aspect) / r,
        dy = (y - my) / r;
      const d = dx * dx + dy * dy;
      const n = noise(x, y + seed);
      if (d <= 1) {
        const crater = noise(floor(x / 3), floor(y / 2)) + n * 0.62 + dx * 0.34;
        if (d > 0.84) g.put(x, y, dy < -0.7 ? '_' : dy > 0.7 ? '"' : dx * dy > 0 ? '/' : '\\', ice);
        else
          g.put(
            x,
            y,
            crater > 1.41 ? 'o' : crater > 1.13 ? '%' : n > 0.44 ? '@' : '#',
            crater > 1.41 ? '#74bacb' : crater > 1.13 ? '#a0e3dd' : '#fff8cf',
          );
      } else if (n > stars) {
        const lit = sin(t * 1.7 + x * 39 + y) > 0.28;
        g.put(x, y, n > 0.996 ? '+' : n > 0.983 ? '*' : '.', lit ? ice : '#5185ae');
      } else if (d < 3.2 && n < (3.2 - d) * 0.38) {
        g.put(x, y, d < 1.5 ? ':' : '.', d < 1.5 ? '#3882aa' : '#24587d');
      } else if (x > 0.69 * w && n + (x / w - 0.69) * 1.6 + y / h > 1.15) {
        g.put(x, y, n > 0.74 ? ':' : '.', y > h * 0.19 ? '#713146' : '#492837');
      } else if (light && day !== undefined && n + haze > 1 + abs(x / w - day) * 0.83) {
        g.put(x, y, n > 0.79 ? '-' : '.', light.mist);
      }
    }
  }
  for (let i = 0; i < 5; i++) {
    const x = (((i * 0.143 + t * 0.009) % 0.73) - 0.06) * w;
    const y = (0.25 + noise(i, 16) * 0.21) * h;
    g.write(x, y, i % 2 ? '.--..__..--' : '---..___,,,..', light?.cloud ?? '#28607e');
  }
  const meteor = (t + 1.08) % 14;
  if (meteor < 2) {
    const x = w * (0.71 - 0.27 * meteor),
      y = h * (0.014 + 0.088 * meteor);
    for (let i = 1; i <= w * 0.07; i++)
      g.put(x + i, y - (i * 0.088 * h) / (0.27 * w), '-', i < 4 ? silver : '#3d748c');
    g.put(x, y, '*', ice);
  }
}

// A folded snowfield. The two faces meet along a crooked spine; the smaller ribs
// diverge as they descend, carrying tongues of snow down into shadow.
const mountains = [
  [0.102, 0.37, 0.18],
  [0.243, 0.287, 0.129],
  [0.407, 0.31, 0.16],
  [0.68, 0.216, 0.14],
  [0.0, 0.203, 0.151],
  [0.494, 0.235, 0.118],
  [0.716, 0.34, 0.117],
  [0.586, 0.096, 0.146],
];
function ranges(g: Grid, lightX: number, light?: Light) {
  const { cols: w, rows: h } = g;
  for (let i = 0; i < mountains.length; i++) {
    const [at, peak, width] = mountains[i];
    const cx = round(at * w),
      top = round(peak * h),
      base = round(0.72 * h),
      radius = width * w;
    const far = i < 4;
    const litFromRight = cx < w * lightX;
    const reach = light ? 0.16 + 0.84 * max(0, 1 - abs(lightX - at) / width) : 0.16;
    for (let x = max(0, floor(cx - radius)); x <= cx + radius && x < w; x++) {
      const u = (x - cx) / radius;
      const cut = abs(u) * (1 + 0.094 * sin(u * 14) + 0.07 * sin(u * 24)) + (noise(x, i) - 0.5) * 0.068;
      const start = max(top, round(top + cut * (base - top)));
      for (let y = start; y <= base; y++) {
        const z = (y - top + 1) / (base - top);
        const n = noise(x, y);
        const v = u / z + sin(z * 13) * 0.12 + 0.07 * sin(y * 2);
        const sun = litFromRight ? v > -reach : v < reach;
        const ridge = sin(v * 16 + z * 5) + 0.52 * sin(v * 36 + z * 10);
        const snow = z < 0.31 + 0.12 * ridge + n * 0.14 || (y === start && z < 0.56);
        const ch =
          y === start
            ? x === cx
              ? '^'
              : u < 0
                ? '/'
                : '\\'
            : snow
              ? ridge > 0.3
                ? '#'
                : n > 0.55
                  ? '%'
                  : u < 0
                    ? '/'
                    : '\\'
              : ridge > 0.56
                ? u < 0
                  ? '/'
                  : '\\'
                : n < 0.25
                  ? '.'
                  : n < 0.69
                    ? ':'
                    : 'i';
        const color = snow
          ? far
            ? sun
              ? (light?.rock ?? '#6dabc9')
              : '#42698c'
            : sun
              ? (light?.snow ?? ice)
              : '#659bcc'
          : z > 0.78
            ? '#184061'
            : sun
              ? ridge > 0
                ? (light?.rock ?? '#4a95ad')
                : '#2c648b'
              : ridge > 0
                ? '#254875'
                : '#1a3159';
        g.put(x, y, ch, color);
      }
    }
  }
}

function doom(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const cx = round(0.87 * w),
    vent = round(0.251 * h),
    lip = max(1, round(0.027 * w));
  // Backlight the flying cinders, leaving the smoke column in silhouette.
  const spread = min(0.112 * w, 0.72 * h);
  const pulse = 0.07 * sin(t * 1.6);
  for (let y = 0; y < vent + 0.13 * h; y++) {
    const dy = (y - vent) / (g.aspect * spread);
    for (let dx = -floor(spread); dx <= spread; dx++) {
      const n = noise(cx + dx, y);
      const heat = 1 - dy * dy - (dx / spread) ** 2 + pulse - n * 0.39;
      if (heat < 0) continue;
      g.put(
        cx + dx,
        y,
        heat > 0.67 ? '#' : n < 0.15 ? '-' : ':',
        heat > 0.73 ? '#fb5224' : heat > 0.5 ? '#bc342b' : heat > 0.22 ? '#782032' : '#4a2436',
      );
    }
  }
  for (let y = 0; y < vent; y++) {
    const age = vent - y;
    const drift = cx + (0.08 * w * age) / vent + cos(age * 0.6 + t) * 0.014 * w;
    const radius = lip * (1 + (age / vent) * 2.6);
    for (let x = round(drift - radius); x <= drift + radius; x++) {
      const density = 1 - abs(x - drift) / radius + noise(x, y) * 0.65 + 0.16 * sin(t + y * 2 + x * 0.3);
      if (density < 0.58) continue;
      const hot = age <= 2 && density > 1.1;
      g.put(
        x,
        y,
        density > 1.27 ? '@' : density > 0.93 ? '%' : ':',
        hot ? flame : density > 1 ? '#823844' : '#542938',
      );
    }
  }
  for (let y = vent; y < h * 0.88; y++) {
    const z = (y - vent) / h;
    const radius = lip + (0.31 + z * 0.39) * w * z + sin(y * 2.6) * 0.006 * w;
    for (let x = round(cx - radius); x <= cx + radius; x++) {
      const u = (x - cx) / radius,
        n = noise(x, y);
      const fold = sin(u * 17 + z * 6) + n * 0.53;
      const edge = abs(u) > 0.87;
      g.put(
        x,
        y,
        edge ? (u > 0 ? '\\' : '/') : fold > 0.9 ? 'W' : n < 0.4 ? '#' : '%',
        edge ? '#a54236' : fold > 0.9 ? '#803139' : fold < 0 ? '#3a2335' : '#562437',
      );
    }
  }
  for (let stream = -2; stream <= 2; stream++) {
    let last = cx + round(stream * lip * 0.43);
    for (let y = vent; y < (0.46 + noise(stream, 9) * 0.31) * h; y++) {
      const z = (y - vent) / h;
      const x = round(
        cx +
          stream * (lip * 0.43 + 0.171 * w * z) +
          z * w * 0.028 * (sin(y * 1.19) + sin(y * 0.68 + stream * 3)),
      );
      const pulse = sin(t * 3 - y * 1.9 + stream * 5);
      const color = pulse > 0.68 ? '#ffcb46' : pulse > -0.47 ? '#ff601e' : '#da3321';
      g.line(last, y - 1, x, y, x < last ? '/' : x > last ? '\\' : '|', color);
      if (abs(stream) === 1 && w > 112) g.put(x + 1, y, ':', '#a22a21');
      last = x;
    }
  }
  g.line(cx - lip, vent, cx + lip, vent, '=', '#ffed82');
  for (let i = 0; i < w * 0.12; i++) {
    const p = (t * 0.34 + noise(i, 8)) % 1;
    const x = cx + (noise(i, 1) - 0.45) * w * (0.05 + p * 0.23);
    g.put(
      x,
      vent - 1 - p * h * (0.09 + noise(i, 4) * 0.23),
      p < 0.28 ? '*' : "'",
      p < 0.42 ? amber : '#eb4a26',
    );
  }
}

// Barad-dûr stands against the fires of Orodruin. Carve the silhouette out
// of the ash first, then pick out the eastern edges and slit windows.
function darkTower(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const cx = round(w * 0.759);
  const top = round(h * 0.065);
  const foot = round(h * 0.66);
  const width = max(3, min(round(w * 0.058), round(h * 0.43)));
  const horns = max(2, round(width * 0.44));
  // On the tall portrait stage the shaft can grow, but the fire and the
  // curvature of its two iron prongs must stay in proportion to their span.
  const crown = max(3, min(horns + 1, round((foot - top) * 0.32)));
  const brazier = top + crown;
  const rise = foot - brazier;
  const glow = '#ff8939';
  const rust = '#b6412f';
  const basalt = '#43243a';

  for (let y = 0; y < foot; y++) {
    const dy = (y - brazier) / (0.57 * foot);
    const span = min(floor(0.067 * w), round(width * (1.35 + y / foot)));
    for (let dx = -span; dx <= span; dx++) {
      const n = noise(dx, y);
      const falloff = abs(dx) / span + dy * dy;
      const smoke = 0.12 * sin(0.34 * dx - 0.57 * t + 2.8 * y) + 0.32 * n;
      if (falloff > 0.98 + smoke) continue;
      const heat = 1.1 + smoke - falloff;
      g.put(
        cx + dx,
        y,
        heat > 1 ? '%' : n > 0.7 ? '-' : ':',
        heat > 1.08 ? '#fd6d26' : heat > 0.82 ? '#b5331e' : heat > 0.56 ? '#762230' : '#4b2032',
      );
    }
  }

  const neck = max(1, round(horns * 0.61));
  for (let y = brazier; y <= foot; y++) {
    const i = y - brazier;
    const tier = floor((i * 3) / rise);
    const ledge = !i || tier !== floor(((i - 1) * 3) / rise);
    const span = ledge ? min(width, horns + tier * 2) : round(neck + (width - neck) * (i / rise) ** 2);
    for (let j = -span; j <= span; j++) {
      const edge = abs(j) === span;
      const slit = !ledge && j % 3 === 0 && i % 4 !== 3;
      const lit = slit && sin(j + i * 2 + t * 0.85) > -0.45;
      const glyph = ledge ? '=' : j === span ? '\\' : j === -span ? '/' : slit ? '!' : '|';
      g.put(cx + j, y, glyph, lit ? flame : edge ? (j > 0 ? glow : rust) : ledge ? rust : basalt);
    }
  }
  for (const side of [-1, 1]) {
    const tip = cx + side * horns;
    for (let i = 0; i < crown; i++) {
      const depth = round((horns - 1) * (i / crown) ** 1.5);
      const y = top + i;
      g.line(tip, y, tip - side * depth, y, '#', basalt);
      g.put(tip - side * depth, y, side > 0 ? '/' : '\\', glow);
      g.put(tip, y, i ? '|' : '^', i ? rust : amber);
    }
    // Outer spear-towers step up from the curtain wall.
    for (let k = 1; k <= 3; k++) {
      const x = cx + side * round(width * (0.27 + k * 0.26));
      const y = brazier + round(rise * (0.04 + k * 0.17));
      const rib = side > 0 ? '\\' : '/';
      const inner = cx + side * neck;
      g.line(inner, y - round(rise * 0.135), x, y + 1, rib, rust);
      g.line(x, y, x, foot, '|', side > 0 ? rust : basalt);
      g.put(x, y - 1, '^', glow);
      if (width >= 7) {
        g.line(x - 1, y + 1, x - 1, foot, '|', basalt);
        g.line(x + 1, y + 1, x + 1, foot, '|', rust);
        g.write(x - 1, y + 1, '[!]', rust);
        g.put(x, y + 1, '!', amber);
      }
    }
  }
  for (let i = 1; i <= crown; i++) {
    const y = brazier - i;
    const drift = (sin(t * 2.7 - i) * i) / crown;
    const radius = min(horns - 1, i, crown + 1 - i);
    for (let j = -radius; j <= radius; j++) {
      const heat = 1 - abs(j - drift) / radius + 0.32 * sin(j * 3 - i * 2 + t * 4) - (0.46 * i) / crown;
      if (heat < -0.1) continue;
      g.put(
        cx + j,
        y,
        heat > 0.66 ? '@' : heat > 0.25 ? 'W' : j < drift ? '(' : ')',
        heat > 0.66 ? '#fff5ac' : heat > 0.25 ? amber : '#ff4621',
      );
    }
  }
  g.line(cx - width, foot, cx + width, foot, '=', rust);
  g.write(cx - 1, foot - 1, '/^\\', flame);
  g.write(cx - 1, foot, '| |', amber);
}

function pine(g: Grid, x: number, base: number, height: number, near: boolean) {
  const shade = near ? '#103f40' : '#15585c',
    light = near ? '#279878' : '#31887e';
  for (let i = 0; i <= height; i++) {
    const r = floor(i * 0.48 + (i % 3) * 0.38);
    const y = base - height + i;
    for (let dx = -r; dx <= r; dx++) {
      const n = noise(x + dx, y);
      g.put(
        x + dx,
        y,
        i === 0 ? '^' : !dx ? '|' : abs(dx) === r ? (dx < 0 ? '/' : '\\') : n > 0.57 ? 'Y' : 'A',
        dx === -r || n > 0.83 ? light : shade,
      );
    }
  }
}

function valley(g: Grid, t: number, light?: Light) {
  const { cols: w, rows: h } = g;
  for (let x = 0; x < w; x++) {
    const u = x / w;
    // Keep the falls by Rivendell. On the far side of Moria the path
    // crosses broken rock; do not paint a lake under the tower or the cone.
    const ash = 0.613 + 0.018 * sin(57 * u);
    const bank = round(h * (0.716 + 0.048 * cos(u * 13) + 0.055 * sin(u * 22) - 0.14 * max(0, 0.27 - u)));
    const shore = 0.627 + 0.039 * cos(31 * u) + 0.043 * sin(53 * u) + 0.009 * noise(x, 63);
    for (let y = round(shore * h); y < h; y++) {
      const n = noise(x, y);
      if (u < ash && y < bank) {
        const ripple = sin(x * 0.38 + y * 6 + t * 1.7) + n;
        g.put(
          x,
          y,
          ripple > 1.5 ? '~' : ripple > 0.88 ? '-' : '.',
          ripple > 1.58 ? (light?.cloud ?? '#56b6bd') : '#194865',
        );
      } else {
        const dry = u >= ash;
        const contour = sin(y * 0.9 + 2 * cos(x * 0.09)) + n;
        const ch = n < 0.21 ? ' ' : contour < 0.15 ? '.' : contour < 1.1 ? ',' : dry ? '#' : 'v';
        const color = dry
          ? n > 0.94
            ? '#ab4932'
            : '#572a39'
          : n > 0.84
            ? '#319067'
            : contour > 1
              ? '#1d674e'
              : '#143f42';
        g.put(x, y, ch, color);
      }
    }
    if (u >= 0.217 && u <= 0.464) {
      const rim = 0.563 + abs(u - 0.35) * 0.35 + noise(x, 4) * 0.036;
      const fall = abs(u - 0.428) < 0.013 || abs(u - 0.261) < 0.009;
      for (let y = round(rim * h); y <= bank; y++) {
        const n = noise(x, y);
        if (fall)
          g.put(
            x,
            y,
            y === bank ? '~' : n > 0.5 ? '!' : '|',
            sin(y * 2.14 - t * 5 + x) > 0.15 ? silver : '#4d92c1',
          );
        else g.put(x, y, n < 0.2 ? '/' : n > 0.87 ? '%' : '|', noise(x, 19) > 0.54 ? '#24566c' : '#173653');
      }
    }
  }
  for (let i = 0; i < w * 0.34; i++) {
    const x = round(noise(i, 13) * w * 0.577),
      u = x / w;
    if ((u > 0.227 && u < 0.431) || (u > 0.444 && u < 0.557)) continue;
    const y = h * (u < 0.25 ? 0.69 - 0.08 * cos(u * 27) : 0.745);
    pine(g, x, round(y), ceil((0.04 + noise(x, 25) * 0.134) * h), false);
  }
  for (let i = 0; i < w * 0.15; i++) {
    const x = floor(noise(i, 23) * w * 0.577),
      u = x / w;
    if ((u > 0.136 && u < 0.332) || u > 0.464) continue;
    const height = u < 0.13 ? 0.315 - u : 0.087;
    pine(g, x, h - 1 + (i % 3), ceil((0.28 + noise(x, 25) * 0.72) * height * h), true);
  }
}

// Two curved patches below the switchbacks. Grow out from each centre, then
// up the bank. Neither the active project nor the animation clock scatters them.
const meadows = [
  [0.451, 0.108, 0.8],
  [0.07, 0.061, 0.88],
];
function flowers(g: Grid, count: number) {
  const { cols: w, rows: h } = g;
  const spacing = w < 80 ? 3 : 4;
  for (let base = h - 1; base >= floor(h * 0.8) && count > 0; base -= 3) {
    for (const [centre, width, top] of meadows) {
      const radius = width * w;
      for (let i = 0; count > 0; i++) {
        const offset = ceil(i / 2) * spacing * (i % 2 ? 1 : -1);
        if (abs(offset) > radius) break;
        const x = round(centre * w) + offset;
        const limit = floor(h * (top + 0.105 * (offset / radius) ** 2));
        if (base < limit) break;
        const n = noise(x, base);
        const y = max(limit, base - (n < 0.48 ? 1 : 2));
        if (y + 1 < base) g.put(x, base, '|', '#5cbd78');
        if (y < base) g.write(x - 1, y + 1, '\\|/', '#58d58b');
        const petals = n < 0.67 ? '#ff83bc' : '#ef9dff';
        g.put(x - 1, y, '(', petals);
        g.put(x, y, n < 0.48 ? 'o' : '@', '#ffedef');
        g.put(x + 1, y, ')', petals);
        count--;
      }
    }
  }
}

function shire(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const x = round(w * 0.108),
    base = round(0.815 * h),
    r = max(1, min(0.09 * h, 0.055 * w * aspect));
  const cy = round(base - r),
    roof = round(cy - r * 1.8),
    chimney = round(x - r / aspect);
  g.line(chimney, roof - 2, chimney, cy, 'H', '#d79059');
  g.write(chimney - 1, roof - 2, '=[]', amber);
  for (let i = 0; i < 7; i++) {
    const f = (t * 0.31 + i / 7) % 1;
    g.put(
      chimney + h * f * 0.16 + sin(2 * t - f * 10),
      roof - 3 - f * h * 0.19,
      f < 0.48 ? ')' : '~',
      f < 0.42 ? '#c5d0b6' : '#577c85',
    );
  }
  for (let a = 0; a < w * 0.228; a++) {
    const u = (a - x) / (w * 0.122);
    const ridge = round(roof + u * u * (base - roof) * 0.93);
    for (let y = ridge; y <= base; y++) {
      const n = noise(a, y);
      const d = (((a - x) * aspect) / r) ** 2 + ((y - cy) / r) ** 2;
      if (d < 0.84) g.put(a, y, a % 2 ? '|' : 'H', a < x ? '#35d986' : '#16a36e');
      else if (d < 1.47) g.put(a, y, d > 1.26 ? '#' : 'O', d > 1.26 ? '#b47036' : gold);
      else if (y <= ridge + 1 || abs(u) >= 0.76)
        g.put(a, y, n > 0.54 ? 'v' : '%', n < 0.65 ? '#60b854' : '#b1da50');
      else g.put(a, y, n > 0.6 ? '=' : '#', n > 0.67 ? '#a36c3f' : '#80512d');
    }
    if (noise(a, 72) > 0.82) g.put(a, ridge - 1, '*', gold);
  }
  if (w > 57)
    for (const side of [-1, 1]) {
      const wx = x + side * round(0.082 * w);
      if (w >= 96) g.write(wx - 1, cy, '(+)', gold);
      else g.put(wx, cy, '@', gold);
    }
  g.put(x, cy, '@', gold);
  for (let a = 0; a < w * 0.085; a++) g.put(a, base + 1, a % 3 ? '=' : 'H', '#d7a358');
}

function banner(g: Grid, x: number, y: number, t: number) {
  g.write(x, y, sin(t * 3 + x) > 0 ? '|~>' : '|=>', amber);
  g.put(x, y + 1, '|', gold);
}

function rivendell(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const cx = round(0.35 * w),
    floorY = round(0.566 * h),
    half = min(round(w * 0.114), round(h * 0.79));
  function tower(offset: number, height: number, width: number, pennant = false) {
    const x = cx + round(offset * half),
      r = max(1, round(width * half));
    const peak = max(pennant ? 2 : 1, floorY - round(floorY * height));
    const roof = max(2, round((floorY - peak) * 0.38));
    if (pennant) banner(g, x, peak - 2, t);
    g.put(x, peak, '^', gold);
    for (let y = peak + 1; y <= floorY; y++) {
      const dy = y - peak,
        cap = dy <= roof;
      const size = cap ? round((r + 1) * (dy / roof) ** 1.38) : r;
      for (let a = -size; a <= size; a++) {
        const edge = abs(a) === size,
          n = noise(x + a, y);
        if (cap) {
          const ch = !a ? '|' : edge ? (a < 0 ? '/' : '\\') : n > 0.5 ? '#' : ':';
          g.put(x + a, y, ch, edge || !a ? silver : a < 0 ? '#4bb2ba' : '#266288');
        } else if (edge) {
          g.put(x + a, y, '|', a < 0 ? '#c0f9e8' : '#5793ae');
        } else if ((dy - roof) % 4 === 1) {
          g.put(x + a, y, '=', a < 0 ? '#a6e8e6' : '#5088a9');
        } else if ((a + r) % 2 && (dy - roof) % 4 !== 0) {
          const lit = n + 0.12 * sin(t * 1.7 + a + x + y) > 0.18;
          g.put(x + a, y, (dy - roof) % 4 === 2 ? 'n' : '!', lit ? (n > 0.58 ? gold : amber) : '#31718c');
        } else g.put(x + a, y, a < 0 ? 'H' : ':', a < 0 ? '#5fa8bd' : '#347097');
      }
    }
  }
  if (half > 10) {
    tower(-0.76, 0.59, 0.074);
    tower(0.64, 0.69, 0.081);
    tower(-0.25, 0.798, 0.099);
    tower(0.27, 0.74, 0.099);
  }
  tower(-0.52, 0.76, 0.117, half >= 14);
  tower(0.452, 0.818, 0.133);
  tower(0, 0.902, 0.194, true);
  const level = floorY - max(2, round(h * 0.105));
  for (let x = cx - half; x <= cx + half; x++) {
    for (let y = level; y <= floorY; y++) {
      const a = abs(x - cx) % 4;
      if (y === level) g.put(x, y, a % 2 ? '_' : 'n', silver);
      else if (!a) g.put(x, y, '|', '#aed2d4');
      else if (y === level + 1) g.put(x, y, a === 2 ? '^' : '=', '#7da8bb');
      else g.put(x, y, a === 2 ? '!' : ':', a === 2 ? amber : '#295777');
    }
  }
  tower(-0.887, 0.448, 0.113);
  tower(0.881, 0.503, 0.097);
  if (half > 12) {
    tower(-0.317, 0.45, 0.085);
    tower(0.307, 0.398, 0.085);
  }
  g.write(cx - 1, floorY - 2, '/^\\', ice);
  g.write(cx - 1, floorY - 1, '|!|', gold);
  g.write(cx - 1, floorY, '| |', amber);
}

// The viaduct above the falls leads directly into the western doors.
function moria(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const y = round(0.608 * h),
    a = round(0.44 * w),
    b = round(0.55 * w);
  const arches = max(1, round((b - a) / (h * 0.19)));
  for (let x = a; x <= b; x++) {
    const u = ((x - a) * arches) / (b - a);
    const z = abs(u - round(u)) * 2;
    const length = round(h * (0.162 - 0.128 * sqrt(z)));
    for (let i = 1; i <= length; i++) {
      g.put(x, y + i, i === 1 ? '=' : z < 0.25 ? '|' : u > round(u) ? '/' : '\\', i < 2 ? silver : '#4996a5');
    }
  }
  westGate(g, t, round(0.603 * w), round(0.684 * h), 0.175 * w, 0.52 * h);
}

// Each leg occupies one third of the journey, regardless of the screen's aspect.
const waypoints = [
  [0.136, 0.819],
  [0.244, 0.929],
  [0.395, 0.833],
  [0.292, 0.698],
  [0.35, 0.566],
  [0.439, 0.608],
  [0.54, 0.608],
  [0.552, 0.662],
  [0.603, 0.684],
  [0.537, 0.82],
  [0.662, 0.926],
  [0.808, 0.778],
  [0.747, 0.675],
  [0.865, 0.565],
  [0.818, 0.426],
  [0.87, 0.251],
];
interface TrailPoint {
  x: number;
  y: number;
}
function trail(w: number, h: number) {
  const path: TrailPoint[] = [];
  const samples = 3 * w;
  for (let i = 0; i <= samples; i++) {
    const f = i <= w * 2 ? (4 * i) / w : 8 + 7 * (i / w - 2);
    const k = min(floor(f), waypoints.length - 2),
      t = f - k;
    const a = waypoints[max(0, k - 1)],
      b = waypoints[k],
      c = waypoints[k + 1],
      d = waypoints[min(k + 2, waypoints.length - 1)];
    // Cubic Hermite tangents keep the switchbacks smooth. The bridge stays level.
    function sample(j: number) {
      const m = j === 1 && (k === 5 || k === 6) ? 0 : (c[j] - a[j]) * 0.5;
      const n = j === 1 && (k === 4 || k === 5) ? 0 : (d[j] - b[j]) * 0.5;
      return b[j] + (c[j] - b[j]) * t * t * (3 - 2 * t) + t * (1 - t) * ((1 - t) * m - t * n);
    }
    path.push({ x: round(w * sample(0)), y: round(h * sample(1)) });
  }
  return path;
}

function camp(g: Grid, scene: Scene, x: number, y: number, walking: boolean) {
  const { time: t, phase, parked } = scene;
  const large = g.cols > 105 && g.rows > 24;
  const stride = walking && sin(t * 12) > 0;
  if (large) {
    g.write(x - 6, y - 1, '/A\\', '#c18852');
    g.put(x - 5, y - 2, 'o', gold);
    g.write(x - 6, y, stride ? '/ /' : '/ \\', '#efbe71', true);
    g.write(x - 3, y - 1, '/M\\', '#4cd7bd');
    g.put(x - 2, y - 2, 'o', ice);
    g.write(x - 3, y, stride ? '/ \\' : '| |', silver, true);
  }
  if (g.rows >= 22) {
    g.put(x, y - 2, 'O', '#fff4ba');
    g.write(x - 1, y - 1, '/A\\', gold);
    g.write(x - 1, y, stride ? '/ /' : '/ \\', ice, true);
  } else g.put(x, y, '@', ice);
  // The standard travels with the party. At a saved stop it holds a lantern
  // instead; the fire stays lit until the work resumes.
  const pole = x + 2;
  const top = y - (large ? 5 : 3);
  if (parked) {
    g.line(pole, top, pole, y, '|', silver);
    g.write(pole, top, '+--.', ice);
    g.write(pole + 1, top + 1, '[*]', silver);
    g.put(pole + 2, top + 1, '*', gold);
  } else if (phase === 'focus' || walking) {
    g.line(pole, top, pole, y, '|', gold);
    g.write(pole + 1, top, sin(t * 3) > 0 ? '==~>' : '~==>', gold);
    g.write(pole + 1, top + 1, sin(t * 3 - 1) > 0 ? '~~' : '==', amber);
    return;
  } else if (phase === 'paused') {
    banner(g, pole, y - 2, t);
    g.put(pole, y, '|', gold);
  }
  const fire = x + (large ? 6 : -3);
  g.write(fire - 1, y, '/#\\', flame);
  g.put(fire, y - 1, sin(t * 6) < 0 ? ')' : '(', gold);
  for (let i = 0; i < 3; i++) {
    const age = (t * 0.73 + i / 3) % 1;
    g.put(fire + age * 2 + sin(t * 5 + i), y - 1 - age * 3, age < 0.4 ? '*' : "'", age < 0.6 ? amber : flame);
  }
}

function road(g: Grid, scene: Scene, path: TrailPoint[], fraction: number, walking: boolean) {
  const end = path.length - 1,
    pos = round(end * fraction);
  for (let i = 0; i <= end; i++) {
    const { x, y } = path[i];
    if (y < g.rows * 0.738) continue;
    g.put(x, y + 1, noise(x, y) < 0.58 ? '_' : '.', i < pos ? '#bf6931' : '#886944');
    if (y >= g.rows * 0.85) g.put(x, y - 1, '.', '#a98b52');
  }
  for (let i = 0; i <= end; i++) {
    const { x, y } = path[i];
    const next = path[i + 1];
    if (next && next.x === x && next.y === y) continue;
    const lit = i <= pos;
    const glyph = lit ? (i % 5 ? '=' : '#') : (x + y) % 3 ? '-' : '+';
    const color = lit ? (i % 5 ? '#ffce4b' : '#fffac0') : (x + y) % 3 ? '#cd984c' : gold;
    const prev = path[max(0, i - 1)];
    if (abs(x - prev.x) > 1 || abs(y - prev.y) > 1) g.line(prev.x, prev.y, x, y, glyph, color);
    else g.put(x, y, glyph, color);
  }
  const posts = scene.steps && scene.steps <= g.cols / 13 ? scene.steps : 3;
  for (let i = 1; i <= posts; i++) {
    const { x, y } = path[round((i * end) / posts)];
    if (i / posts > fraction && i === posts) continue;
    const lit = i / posts <= fraction;
    g.put(x, y, 'A', lit ? amber : silver);
    g.put(x, y - 1, lit ? (sin(scene.time * 4 + i) > 0 ? '*' : 'Y') : 'o', lit ? gold : ice);
  }
  const party = path[pos];
  camp(g, scene, party.x, party.y, walking);
}

// A bird in profile: stroke the wings around the body rather than moving the
// whole sprite up and down. Mirroring also reverses the slanted flight feathers.
const wings = [
  ['_..---.', ' `-.\\\\`-.', '    `-.\\|'],
  ['', '.__----..', ' `--==\\\\|'],
  ['', '', '____..==='],
  ['', '', ''],
];
function eagle(g: Grid, x: number, y: number, face: number, t: number) {
  const frame = round(1.5 - 1.5 * cos(t * 4.8));
  function feathers(dx: number, dy: number, text: string, color: string) {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === ' ') continue;
      const c = face > 0 ? ch : ch === '/' ? '\\' : ch === '\\' ? '/' : ch === '>' ? '<' : ch;
      g.put(x + face * (dx + i), y + dy, c, color);
    }
  }
  if (g.cols < 105 || g.rows < 25) {
    feathers(-3, 0, '~=v-o>', gold);
    feathers(-2, frame <= 1 ? -1 : 1, frame <= 1 ? '\\\\/' : '//\\', ice);
    return;
  }
  feathers(-9, 0, '==---==v--.', amber);
  feathers(-5, 1, "`---'`-", gold);
  feathers(1, -1, '.-o', ice);
  feathers(1, 0, '`=->', gold);
  for (let j = 0; j < 3; j++) feathers(-9, j - 3, wings[frame][j], j === 2 ? gold : ice);
  if (frame >= 2) {
    feathers(-6, 1, '.-///v', ice);
    if (frame === 3) feathers(-8, 2, "`--''", gold);
  }
}

function sparks(g: Grid, x: number, y: number, age: number) {
  if (age < 0 || age > 1.5) return;
  for (let i = 0; i < 22; i++) {
    const r = (1 - (1 - age / 1.5) ** 2) * (3 + noise(i, 43) * 4);
    g.put(
      x + (r * cos(i * 4)) / g.aspect,
      y + r * sin(i * 4) + age ** 2,
      age < 0.72 ? '*' : '.',
      i % 3 ? gold : ice,
    );
  }
}

export function createRoad(): World {
  let w = 0,
    h = 0,
    seed = NaN,
    done = 0,
    from = 0,
    arrived = -100,
    leg = 0;
  let path: TrailPoint[] = [];

  return {
    status: () => legs[leg],
    draw(g, scene) {
      const { time: t } = scene;
      if (w !== g.cols || h !== g.rows) {
        w = g.cols;
        h = g.rows;
        path = trail(w, h);
      }
      const progress = scene.steps ? scene.done / scene.steps : 0;
      leg = min(3, floor(progress * 3));
      if (seed !== scene.seed || done !== scene.done) {
        arrived = seed === scene.seed && scene.done > done ? scene.victory : -100;
        from = done / max(1, scene.steps);
        seed = scene.seed;
        done = scene.done;
      }
      if (scene.still || scene.parked || scene.phase === 'paused') arrived = -100;
      const age = t - arrived;
      const march = min(1, max(0, age / 2.5));
      const fraction = march < 1 ? from + (progress - from) * march * march * (3 - 2 * march) : progress;
      // Moonrise follows the calendar crossing. The party below only moves
      // when a step is actually finished.
      const moon = scene.passage && scene.passage.kind !== 'off' ? 0.073 + 0.854 * scene.through : 0.154;
      const day = scene.dayProgress;
      const light = day === undefined ? undefined : daylight[round(day * (daylight.length - 1))];
      sky(g, t, seed, moon, day, light);
      ranges(g, day ?? moon, light);
      doom(g, t);
      valley(g, t, light);
      shire(g, t);
      rivendell(g, t);
      moria(g, t);
      darkTower(g, t);
      flowers(g, scene.todayDone);
      road(g, scene, path, fraction, march < 1);
      if (age < 4) {
        const stop = path[round(progress * (path.length - 1))];
        sparks(g, stop.x, stop.y - 2, age - 2.48);
      }
      const f = t * 0.17 + 0.56;
      const x = (0.35 + 0.27 * sin(f)) * w;
      const y = (0.155 + 0.058 * sin(f * 2 - 1.2)) * h;
      eagle(g, round(x), round(y), cos(f) > 0 ? 1 : -1, t);
    },
  };
}
