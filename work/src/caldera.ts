import { noise, type Grid, type Scene } from './world.ts';
import { salute } from './rest/company.ts';

const { abs, ceil, cos, floor, max, min, round, sin } = Math;
const cream = '#fff5ca',
  gold = '#ffcd64',
  flame = '#ff6828',
  ice = '#d8ffff';

function ease(t: number, start: number, end: number) {
  const u = min(1, max(0, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

// The map can be wider than the screen. Change the number of cells in the
// landscape, never the type size: close-ups reveal masonry instead of pixels.
class Panorama implements Grid {
  cols = 0;
  rows = 0;
  left = 0;
  top = 0;
  right = 0;
  bottom = 0;
  east = 0;
  west = 0;

  readonly screen: Grid;

  constructor(screen: Grid) {
    this.screen = screen;
  }

  get aspect() {
    return this.screen.aspect;
  }

  frame(seconds: number) {
    const push = ease(seconds, 1.85, 4.18);
    const follow = ease(seconds, 4.86, 6.41);
    // Pull out a little before the crown hits. Don't pan west until it has
    // fallen: on a tall screen the crown travels almost the entire width.
    const pullBack = ease(seconds, 5.93, 7.46);
    const gate = ease(seconds, 6.42, 7.72);
    this.east = ease(seconds, 8.45, 11.95);
    this.west = ease(seconds, 14.8, journey);
    const { cols, rows } = this.screen;
    this.cols = round(cols * (1.08 + 2.03 * push - 0.76 * pullBack - 0.45 * this.west));
    this.rows = round(rows * (1.015 + 0.542 * push - 0.37 * pullBack + 0.11 * this.east - 0.205 * this.west));
    // Follow the crown as it pitches east, then the wave running back west.
    const tip = min(0.119, (0.205 * this.rows) / (this.aspect * this.cols));
    const center =
      0.5 - 0.125 * push + tip * follow * (1 - gate) - 0.167 * gate + 0.515 * this.east - 0.419 * this.west;
    this.left = max(0, round(center * this.cols - cols / 2));
    const drop =
      0.01 + 0.73 * ease(seconds, 5.36, 6.56) - 0.13 * pullBack - 0.56 * this.east + 0.43 * this.west;
    this.top = round((this.rows - rows) * drop);
    this.right = this.left + cols;
    this.bottom = this.top + rows;
  }

  put(x: number, y: number, char: string, color: string) {
    this.screen.put(x - this.left, y - this.top, char, color);
  }

  write(x: number, y: number, text: string, color: string, transparent = false) {
    this.screen.write(x - this.left, y - this.top, text, color, transparent);
  }

  line(x: number, y: number, toX: number, toY: number, char: string, color: string) {
    this.screen.line(x - this.left, y - this.top, toX - this.left, toY - this.top, char, color);
  }
}

const panoramas = new WeakMap<Grid, Panorama>();
const journey = 18.8;
const celebration = 2.4;
export const flightTime = journey + celebration;

// Slow the pan while the company raises their weapons. The birds and
// landscape share this clock, so neither jumps forward on the way out.
export function cameraTime(seconds: number) {
  return seconds - min(celebration, max(0, seconds - 7.42) * 0.75);
}

// Seconds on the screen → landmarks on the original landscape clock. The
// eastbound crossing gets open air between the celebration and the pickups.
const passage = [
  [0, 0],
  [2.2, 1.61],
  [4.25, 2.39],
  [6.4, 3.84],
  [8.45, 4.85],
  [11.95, 5.7],
  [14.25, 7.48],
  [journey, 9],
];
function landscapeTime(seconds: number) {
  for (let i = 1; i < passage.length; i++) {
    const end = passage[i];
    if (seconds > end[0]) continue;
    const start = passage[i - 1];
    return start[1] + (end[1] - start[1]) * ((seconds - start[0]) / (end[0] - start[0]));
  }
  return 9 + seconds - journey;
}

// Ash hangs in the pass. Daylight breaks through behind the surviving army,
// not over the cone; the black ridges stay backlit even on the return flight.
function sky(g: Panorama, t: number, plain: number) {
  const { cols: w, rows: h } = g;
  const dawn = ease(t, 4.38, 8.81);
  for (let x = g.left; x < g.right; x++) {
    const u = x / w;
    const slope = min(abs(u - 0.041), abs(u - 0.326) + 0.044, abs(u - 0.975));
    const ridge = 0.262 + 1.89 * slope + 0.044 * sin(65 * u) + 0.018 * sin(134 * u);
    const far = 0.565 + 0.036 * sin(41 * u) + 0.033 * cos(94 * u);
    const crest = round(h * (min(ridge, far) + 0.035 * noise(x, 49)));
    const west = dawn * max(0, 1 - abs(u - 0.213) * 2.5);
    const bank = 0.351 + 0.052 * sin(u * 15 - t * 0.066) + 0.025 * sin(u * 49 - t * 0.14);
    for (let y = g.top; y < min(plain, g.bottom); y++) {
      const v = y / h;
      const n = noise(x, y + 831);
      if (y >= crest) {
        const fold = sin(98 * u + 12 * v + sin(35 * u)) + 0.46 * cos(171 * u - 23 * v) + 0.67 * n;
        const lit = y === crest || fold > 1.37;
        const glyph = lit ? (fold > 0.1 ? '/' : '\\') : fold > 0.59 ? '%' : n > 0.53 ? ':' : '#';
        const rim = west > 0.43 ? '#da9462' : '#965044';
        const face = fold > 0.55 ? '#58404a' : '#312837';
        g.put(x, y, glyph, lit ? rim : face);
        continue;
      }
      const dust = 1 - 7 * abs(v - bank) + 0.41 * n + 0.11 * sin(y * 2.4 + 31 * u - t * 0.24);
      const gap = west - 1.96 * abs(v - 0.435) - 0.2 * n;
      if (gap > 0.32) {
        const ray = sin((113 * (u - 0.2)) / (1.3 - v)) + n;
        g.put(x, y, gap > 0.67 ? '%' : ray > 0.98 ? '/' : ':', gap > 0.64 ? '#c97842' : '#874738');
      } else if (dust > 0.35) {
        const ember = v > bank && dust > 0.87;
        g.put(x, y, ember ? '%' : dust > 0.91 ? ':' : '.', ember ? '#984433' : '#552f3b');
      }
    }
  }
}

// A split in the basalt opens beneath the eastern ranks. Its western lip
// stays under the standards; the foreground rock breaks into larger facets.
function plateau(g: Panorama, t: number, plain: number) {
  const { rows: h, cols: w } = g;
  const split = ease(t, 4.01, 4.84);
  for (let y = max(g.top, plain); y < g.bottom; y++) {
    const z = (y - plain) / (h - plain);
    const lip = round(w * (0.248 - z * 0.042 + 0.018 * sin(16 * z) + 0.009 * noise(y, 801)));
    const width = round(w * (0.061 + 0.113 * z + 0.031 * sin(z * 8)) * split);
    for (let x = g.left; x < g.right; x++) {
      const u = x / w;
      const n = noise(x, y);
      const edge = min(x - lip, lip + width - x);
      if (width > 0 && edge >= 0) {
        if (edge < 1 + n * 2.5) {
          const ch = x < lip + width / 2 ? '\\' : '/';
          g.put(x, y, edge ? ch : '#', edge ? '#6f4141' : '#ca7852');
        } else if (n > 0.93 && edge < width * 0.26) {
          g.put(x, y, ':', '#583037');
        }
        continue;
      }
      const spur = (u - 0.41) / (0.57 + z);
      const face = sin(82 * spur + 3 * z) + 0.67 * sin(197 * spur - z * 3) + n * 0.75;
      const lipLit = face > 1.61;
      const ch = lipLit ? (spur < 0 ? '\\' : '/') : face > 0.88 ? '%' : n > 0.74 ? '#' : n < 0.26 ? ' ' : ':';
      const lit = u > 0.48 ? '#ac4b34' : '#9f6951';
      g.put(x, y, ch, lipLit ? lit : face > 0.53 ? '#583642' : '#372836');
    }
  }
}

// Two fronts of lava run down the flank, divide at the survivors' outcrop
// and fan into the broken ground. Dark crust makes the slope legible at rest.
function lava(g: Panorama, t: number, cx: number, vent: number, lip: number) {
  const reach = ease(t, 4.85, 5.91);
  if (!reach) return;
  const { cols: w, rows: h } = g;
  const shelf = round(0.582 * h);
  const outcrop = round(0.821 * w);
  const start = cx + lip * 0.52;
  const end = min(g.bottom, round(vent + (h - vent) * reach));
  for (let side = -1; side <= 1; side += 2) {
    let last = round(start + side * lip * 0.18);
    for (let y = vent + 1; y < end; y++) {
      const z = (y - vent) / (shelf - vent);
      const fan = min(1, z);
      const width = max(1, round(w * (0.006 + min(z, 1.9) * 0.014)));
      const part = fan * (w * 0.054 + 5) + max(0, z - 1) * w * 0.048;
      const x = round(start + (outcrop - start) * fan + side * (lip * 0.18 + part) + 0.015 * w * sin(6 * z));
      const left = max(g.left, min(last, x) - width);
      const right = min(g.right, max(last, x) + width + 1);
      for (let i = left; i < right; i++) {
        const n = noise(i, y);
        const heat = 0.48 * sin(y * 1.62 - t * 4 + i * 0.22) + n - (0.38 * abs(i - x)) / width;
        const ink = heat > 1.06 ? gold : heat > 0.5 ? flame : heat > -0.1 ? '#c03a22' : '#742c2a';
        g.put(i, y, heat > 0.95 ? '@' : n > 0.61 ? '#' : x >= last ? '\\' : '/', ink);
      }
      last = x;
    }
  }
}

function mountain(g: Panorama, t: number, cx: number, plain: number, quiet: boolean) {
  const { cols: w, rows: h } = g;
  const breach = ease(t, 4.94, 6.03),
    cool = ease(t, 6.45, 8.9);
  const blast = ease(t, 4.85, 5.66) * (1 - ease(t, 6.13, 7.65));
  const lip = max(2, round(w * (0.029 + breach * 0.033)));
  const vent = round(h * (0.319 + 0.079 * breach));

  // A narrow incandescent throat fans into a rolling cap. Separate the
  // billows from the fountain so the upper cloud persists after the jet dies.
  const cloud = (0.59 + 0.41 * blast) * (1 - ease(t, 6.55, 8.75));
  if (cloud > 0) {
    const height = vent * (0.68 + 0.32 * blast);
    for (let y = vent - 1; y >= g.top; y--) {
      const z = (vent - y) / height;
      const wind = w * z * (0.093 - 0.066 * blast + 0.095 * (1 - cloud));
      const center = cx + wind + w * 0.01 * sin(13 * z - t * 2);
      const cap = max(0, 1 - (z - 0.76) ** 2 * 11);
      const width = w * (0.038 + z * 0.057 + cap * blast * 0.108);
      for (let x = max(g.left, floor(center - width)); x <= center + width && x < g.right; x++) {
        const u = (x - center) / width;
        const billow = noise(x, y) * 0.23 + sin(15 * u + 13 * z + t * 2.2) * 0.12;
        const density = (1 - u * u + billow - max(0, z - 0.85) * 4) * cloud;
        if (density < 0.19) continue;
        const heat = density + blast * (0.94 - z) - z * 0.39;
        const ink =
          heat > 1.62
            ? gold
            : heat > 1.3
              ? flame
              : heat > 1
                ? '#c4382a'
                : heat > 0.62
                  ? '#863246'
                  : '#51283f';
        g.put(
          x,
          y,
          heat > 1.35 ? 'W' : density > 1 ? '@' : density > 0.75 ? '%' : density > 0.53 ? 'o' : ':',
          ink,
        );
      }
    }
  }
  for (let y = vent; y < plain; y++) {
    const z = (y - vent) / (plain - vent);
    const radius = lip + w * (0.13 * z + 0.094 * z * z) + 0.006 * w * sin(17 * z);
    for (let x = max(g.left, ceil(cx - radius)); x <= cx + radius && x < g.right; x++) {
      const u = (x - cx) / radius,
        n = noise(x, y);
      const rib = sin(17 * u + 3 * z) + 0.42 * sin(31 * u - z * 6) + 0.51 * n;
      const edge = abs(x - cx) > radius - 1;
      const ch = edge ? (u < 0 ? '/' : '\\') : rib > 0.94 ? 'M' : n < 0.34 ? '%' : n > 0.78 ? ':' : '#';
      const ink =
        cool > n
          ? edge || (rib > 1.04 && u < 0)
            ? '#af6350'
            : rib > 0.25
              ? '#51363c'
              : '#302733'
          : edge || rib > 1.25
            ? '#ac4436'
            : rib > 0
              ? '#653047'
              : '#39213a';
      g.put(x, y, ch, ink);
    }
  }
  for (let i = -2; i <= 2; i++) {
    let last = cx + round(i * lip * 0.4);
    const end = vent + (plain - vent) * (0.39 + 0.42 * noise(i, 739) + 0.18 * blast);
    for (let y = vent + 1; y < end; y++) {
      const z = (y - vent) / (plain - vent);
      const x = round(cx + i * (lip * 0.4 + 0.074 * w * z) + w * z * 0.023 * sin(13 * z + i * 9));
      const heat = sin(i * 15 + y * 4 - t * 3) * 0.25 + blast - cool - z;
      const color =
        heat > 0.56
          ? cream
          : heat > 0.05
            ? gold
            : heat > -0.76
              ? flame
              : heat > -1.29
                ? '#b54b3a'
                : '#52314b';
      g.line(last, y - 1, x, y, x === last ? '|' : x > last ? '\\' : '/', color);
      last = x;
    }
  }
  for (let i = -lip; i <= lip; i++) {
    const broken = noise(i, 121) < breach * 0.31;
    g.put(cx + i, vent, broken ? 'v' : '=', broken ? '#a44945' : cool > 0.72 ? '#ff9752' : cream);
  }

  lava(g, t, cx, vent, lip);
  if (blast > 0) {
    // Each bomb draws just the hot segment of its own parabola.
    for (let i = 0; i < w * 0.19; i++) {
      const age = ((t - 4.85) * (0.36 + noise(i, 25) * 0.22) + noise(i, 7)) % 1;
      const range = (i % 2 ? -1 : 1) * w * (0.073 + 0.185 * noise(i, 11));
      const height = vent * blast * (0.39 + 0.59 * noise(i, 12));
      const tail = 2 + floor(5 * blast);
      for (let j = tail; j >= 0; j--) {
        const p = age - j * 0.022;
        if (p < 0) continue;
        const x = cx + range * p * blast;
        const y = vent - height * 4 * p * (1 - p) + p * p * h * 0.18;
        g.put(x, y, j === 0 ? '*' : j > 3 ? '.' : "'", j === 0 ? cream : j < 3 ? gold : flame);
      }
    }
  }
  if (quiet && t >= 9) return;
  for (let i = 0; i < w * (0.034 + blast * 0.15); i++) {
    const p = (noise(i, 49) + t * (0.114 + blast * 0.27)) % 1;
    const x = cx + (noise(i, 50) - 0.5) * lip * 1.8 + p * w * (0.074 + 0.015 * sin(i + t));
    g.put(
      x,
      vent - 1 - p * vent * 0.63,
      p > 0.54 ? '.' : "'",
      p < 0.24 ? gold : p < 0.52 ? flame : '#a9514c',
    );
  }
}

function watch(g: Grid, t: number, foot: number) {
  const { cols: w, rows: h, aspect } = g;
  const base = round(0.375 * w),
    hinge = round(h * 0.537);
  const rise = hinge - round(0.132 * h),
    r = max(2, round(min(0.044 * w, (0.12 * h) / aspect)));
  const gem = max(1, round(min(r * aspect, 0.091 * h)));
  const fall = min(1, max(0, (t - 2.39) / 1.45));
  const impact = ease(t, 3.84, 4.48),
    fracture = ease(t, 2.22, 2.72);
  const angle = fall * fall * Math.PI * 0.5,
    c = cos(angle),
    s = sin(angle);
  // Foreshorten the fall into the valley on portrait stages. Sample in local
  // masonry coordinates so the turning walls stay solid between glyph rows.
  const scale = max(aspect, (rise + gem) / (w * 0.232));
  const det = c * c + (s * s * aspect) / scale;
  const pivot = hinge + impact * (foot - hinge) * 0.91;
  const tipX = base + (s * rise) / scale,
    tipY = pivot - c * rise;
  const heat = 1 - ease(t, 3.45, 3.93);
  if (heat > 0) {
    const pulse = (1 + 0.09 * sin(t * 7) + fracture * 0.32) * heat;
    for (let y = 0; y < tipY + gem * 3; y++) {
      const v = (y - tipY) / (gem + 0.5);
      for (let x = floor(tipX - r * 3.3); x <= tipX + r * 3.3; x++) {
        const u = (x - tipX) / r;
        const d = pulse - (u * u + v * v) * 0.147 - noise(x, y) * 0.27;
        if (d > 0)
          g.put(
            x,
            y,
            d > 0.78 ? '#' : d > 0.53 ? ':' : '.',
            d > 0.83 ? flame : d > 0.48 ? '#be3335' : '#73213a',
          );
      }
    }
  }
  const cap = max(1, rise - gem - max(2, round(gem * 0.94)));
  for (let y = max(0, floor(tipY - gem - r * aspect)); y <= foot; y++) {
    for (let x = base - 2 * r; x <= tipX + 2 * r + gem / scale; x++) {
      const across = ((x - base) * c + ((y - pivot) * s) / scale) / det;
      const lift = ((x - base) * aspect * s - (y - pivot) * c) / det;
      const j = round(lift),
        k = round(across),
        n = noise(k, j + 631);
      if (j < 0) continue;
      if (j > cap) {
        // Carve the hollow between the iron points in the tower's own
        // coordinates so both prongs rotate and break with the shaft.
        if (n < impact * 0.57) continue;
        const u = abs(across) / r;
        const depth = (rise - lift) / (rise - cap);
        const d = u + ((lift - rise) / (gem * 0.74 + 0.38)) ** 2;
        if (d <= 1.05 && heat > n * 0.86) {
          const slit = abs(across) < max(0.51, r * 0.125) && d < 0.86;
          const ch = slit ? (fall > 0.73 ? '-' : '|') : d < 0.51 ? '@' : d < 0.77 ? '#' : '*';
          g.put(x, y, ch, slit ? '#611d18' : d < 0.51 ? cream : d < 0.77 ? gold : flame);
        } else if (depth >= 0 && u <= 1.18) {
          const rim = u * u + depth * depth;
          if (rim < 0.93) g.put(x, y, ' ', ice);
          else if (rim < 1.27) g.put(x, y, k < 0 ? '\\' : '/', heat > 0.5 ? gold : '#925547');
          else g.put(x, y, fall > 0.73 ? '-' : '|', '#71404a');
        }
        continue;
      }
      const lintel = j === cap || j === floor(0.52 * cap);
      const half = round(r * (lintel ? 1.26 : 0.6 + 0.53 * (1 - j / cap) ** 2));
      if (abs(k) > half || n < impact * 0.19) continue;
      const edge = abs(k) === half;
      const crack =
        fracture > 0 &&
        ((k === round(sin(j * 2.28)) && j <= fracture * cap) ||
          (j === abs(k) % 2 && k <= (2 * fracture - 1) * half));
      const slot = !lintel && !edge && j % 4 !== 1 && k % 3 === 0;
      const ch = crack
        ? j % 2
          ? '/'
          : '\\'
        : lintel
          ? fall < 0.73
            ? '='
            : '|'
          : slot
            ? '!'
            : edge
              ? fall < 0.73
                ? '|'
                : '_'
              : n > 0.5
                ? '#'
                : 'H';
      const color =
        impact > n
          ? edge || lintel
            ? '#906252'
            : '#48333a'
          : crack
            ? heat > 0.61
              ? cream
              : flame
            : slot
              ? '#de4c31'
              : edge
                ? '#f37f4c'
                : lintel
                  ? '#a2403f'
                  : k > 0
                    ? '#67283b'
                    : '#352238';
      g.put(x, y, ch, color);
    }
  }
  // The heavy stepped footing stays put. Its torn edge outlasts the dust.
  for (let i = -2 * r; i <= 2 * r; i++) {
    const x = base + i,
      z = abs(i) / (2 * r);
    const pier = abs(i) === round(1.43 * r) || abs(i) === round(1.87 * r);
    const spur = pier ? (1 - impact) * (foot - hinge) * 0.66 : 0;
    const top = min(foot, round(hinge + (foot - hinge) * z * z - spur - noise(i, 483) * impact * 1.7));
    for (let y = top; y <= foot; y++) {
      const trim = y === top || y === foot;
      const color = impact > 0.64 ? (trim ? '#a8694b' : '#50323e') : trim ? '#c36149' : '#502236';
      const glyph = y === foot ? '=' : y === top ? (spur ? '^' : '#') : pier || i % 3 === 0 ? '|' : 'H';
      g.put(x, y, glyph, color);
    }
  }
  if (t > 3.83 && t < 5.53) {
    for (let i = 0; i < w * 0.61; i++) {
      const p = (t - 3.83 - noise(i, 619) * 0.19) / (0.72 + noise(i, 25) * 0.78);
      if (p < 0 || p > 1) continue;
      const x = base + (tipX - base) * noise(i, 91) + p * w * (noise(i, 747) - 0.5) * 0.22;
      const y = foot - h * (0.073 + noise(i, 393) * 0.19) * 4 * p * (1 - p);
      g.put(x, y, i % 5 === 0 ? '#' : p < 0.55 ? '*' : '.', p > 0.5 ? '#976075' : i % 3 ? flame : gold);
    }
  }
}

const mint = '#67ffdb',
  blue = '#64bfff',
  red = '#ff6251';

// A relief map, not a succession of camera cuts. The two paths meet at the
// falling beacon: first the signal from the crater, then the wave to the gate.
function signal(g: Grid, t: number, from: number, to: number, y: number, start: number) {
  const p = (t - start) / 0.78;
  if (p < 0 || p > 1.4) return;
  const width = abs(from - to);
  for (let i = 0; i <= width; i++) {
    const u = i / width,
      age = p - u;
    if (age < 0 || age >= 0.4) continue;
    const x = from + (to - from) * u;
    const h = y - sin(Math.PI * u) * g.rows * 0.097;
    g.put(x, h, age < 0.12 ? '*' : age < 0.23 ? '=' : '.', age < 0.12 ? cream : gold);
    if (age < 0.1) {
      g.put(x, h - 1, "'", gold);
      g.put(x, h + 1, '.', flame);
    }
  }
  if (p <= 1) {
    const x = from + (to - from) * p;
    const h = y - sin(Math.PI * p) * g.rows * 0.097;
    g.write(x - 1, h - 1, '\\|/', gold);
    g.write(x - 2, h, '-*@*-', cream);
    g.write(x - 1, h + 1, '/|\\', gold);
  }
}

// The army has already marched through. Leave the pass open between the
// spiked iron leaves; as their foundations fail the two wings fall inward.
function gate(g: Panorama, t: number, extras: number) {
  const { cols: w, rows: h } = g;
  const ground = round(h * 0.84),
    center = round(w * 0.213);
  const height = max(6, round(h * 0.31));
  const half = max(4, round(w * 0.06)),
    width = max(2, round(half * 0.36));
  const lost = ease(t, 4.04, 4.78),
    raise = ease(t, 4.17, 4.7);
  for (let i = -2 * half; i <= 2 * half; i++) {
    const d = abs(i);
    if (d < half - width) continue;
    const pier = d <= half + width;
    const high = round(height * (pier ? 1 : 0.74 + 0.14 * (d / half - 1)));
    const collapse = min(1, lost * (1.04 + 0.37 * noise(i, 15)));
    const top = ground - round(high * (1 - collapse) + noise(i, 6) * lost * 1.6);
    const x = center + i - round((i < 0 ? -1 : 1) * width * collapse);
    if (i % 2 === 0 && collapse < 0.74) g.put(x, top - 1, '^', '#d29c7c');
    for (let y = top; y <= ground; y++) {
      const rib = abs(d - half) === width || d % 4 === 0;
      const ch = y === top ? (lost > 0.5 ? '%' : '#') : rib ? '|' : y === top + 2 ? 'V' : ':';
      g.put(x, y, ch, y === top ? '#be805f' : rib ? '#92605a' : '#382937');
    }
  }
  // Standards are deliberately different shapes as well as different inks.
  for (let i = 0; i < 2; i++) {
    const x = round(w * (i ? 0.125 : 0.055)),
      y = ground - round(height * (0.9 + 0.5 * raise) + i * 1.4);
    const ink = i ? ice : gold;
    g.line(x, y, x, ground - 1, '|', ink);
    g.write(x - 1, y - 1, i ? '-*-' : '\\V/', ink);
    if (!i) g.write(x - 1, y, '[=]', ink);
    const length = max(3, min(10, round(w * 0.049)));
    for (let j = 1; j <= length; j++) {
      const wave = round((sin(t * 4 - j * 0.52 + i) * j) / length);
      g.put(x + j, y + 1 + wave, j === length ? '>' : '~', i ? mint : gold);
      if (length > 4) g.put(x + j, y + 2 + wave, j === length ? '>' : '=', i ? blue : flame);
    }
  }
  const ranks = max(2, min(5, round(h * 0.082)));
  // The cheering ranks recede into the smoke behind the close-up.
  const distant = t > 4.51;
  for (let row = 0; row < ranks; row++) {
    const y = ground - 2 * (ranks - row - 1);
    const clash = round(center + sin(min(t, 4.1) * 4 + row * 1.5) * w * 0.011);
    const charge = t - 0.135 * row;
    const space = round(w * 0.059 * (1 - ease(charge, 0, 0.95)));
    for (let side = -1; side <= 1; side += 2) {
      const enemy = side === 1;
      for (let i = 0; i < floor(w * 0.041); i++) {
        const x = clash + side * (space + 3 + 4 * i + (row % 2));
        if (enemy && lost > noise(i, row + 17)) continue;
        const cheering = !enemy && t > 4.1 + 0.38 * noise(i, row);
        if (cheering && t < 5.55 && row === 0 && i % 3 === 1) {
          const peak = y - 3 - round((0.12 + 0.02 * sin(t * 8 + i)) * h * raise);
          g.line(x, y - 2, x, peak, '|', ice);
          g.put(x, peak - 1, '^', gold);
          g.write(x + 1, peak, '==>', mint);
        }
        const bob = cheering && t < 5.12 && sin(t * 10 + 2 * i + row) > 0.21 ? 1 : 0;
        const ink = distant ? (enemy ? '#91453e' : '#408482') : enemy ? red : cheering ? mint : blue;
        g.write(x - 1, y - bob, cheering ? '\\o/' : enemy ? '<#|' : '|#>', ink);
        g.put(x, y - 1 - bob, cheering ? '!' : enemy ? 'v' : '^', distant ? '#9e6c4c' : cheering ? gold : enemy ? flame : ice);
      }
    }
    if (charge > 0.84 && t < 4.1) {
      const tick = floor(t * 9) + row;
      g.write(clash - 1, y, tick % 3 ? ' X ' : '+*+', tick % 3 ? cream : gold, true);
      g.put(clash + (tick % 3) - 1, y - 1, tick % 2 ? "'" : '+', flame);
    }
  }
  // After the rescue, extras raise victory pennants on the surviving side.
  if (t >= 8.64 && extras) {
    const step = g.screen.cols > 110 ? 7 : 5;
    const files = max(1, floor((center - 3) / step));
    const span = step - 2;
    for (let i = 0; i < min(extras, files * 2); i++) {
      const tier = floor(i / files);
      const x = center - step - (i % files) * step;
      const y = ground - ranks * 2 - 1 - (i % 2) - tier * 4;
      g.line(x, y, x, tier ? y + 3 : ground - ranks * 2, '|', cream);
      g.put(x, y - 1, '+', gold);
      for (let j = 1; j <= span; j++) {
        g.put(x + j, y, j === span ? '>' : '=', gold);
        if (j < span) g.put(x + j, y + 1, j === span - 1 ? '/' : '#', flame);
      }
    }
  }
  if (t > 4.1 && t < 5.45) {
    for (let i = 0; i < 28; i++) {
      const q = (t - 4.1 - 0.46 * noise(i, 17)) / 0.87;
      if (q < 0 || q > 1) continue;
      g.put(
        (0.03 + 0.19 * noise(i, 5)) * w,
        ground - 3 - height * q * (0.32 + noise(i, 6)),
        i % 2 ? '+' : "'",
        i % 3 ? gold : mint,
      );
    }
  }
}

function band(g: Grid, t: number, x: number) {
  if (t >= 2.22) return;
  const { rows: h, cols: w } = g;
  const fall = ease(t, 0.56, 1.57);
  const y = round(h * (0.134 + 0.24 * fall));
  const center = x + round(w * 0.05 * (1 - fall));
  const melt = ease(t, 1.48, 1.92);
  const high = max(1, round(min(0.077 * h, 0.028 * w) * (1 - melt)));
  const wide = max(2, round(high * 1.96));
  if (t < 1.88) {
    for (let j = -high; j <= high; j++) {
      const span = round(wide * Math.sqrt(max(0, 1 - (j / (high + 0.42)) ** 2)));
      if (abs(j) === high) g.line(center - span, y + j, center + span, y + j, j > 0 ? '-' : '_', gold);
      for (let dir = -1; dir <= 1; dir += 2) {
        const at = center + dir * span;
        g.put(at, y + j, !j ? (dir > 0 ? ')' : '(') : j * dir > 0 ? '/' : '\\', cream);
        if (high > 1) g.put(at - dir, y + j, '#', gold);
      }
    }
    g.put(center + wide - 1, y - high, sin(t * 10) > 0 ? '+' : '*', ice);
  }
  if (t > 1.48) {
    const spread = ease(t, 1.48, 2.22);
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      g.put(
        x + cos(a) * spread * w * 0.098,
        y + sin(a) * spread * h * 0.128,
        i % 2 ? '*' : '+',
        i % 3 ? gold : cream,
      );
    }
  }
}

// The same two colored map pawns move off the summit, then ride in separate
// talons. Their positions are never reset on a camera cut, pause or resize.
function pawn(g: Grid, x: number, y: number, ink: string, large: boolean) {
  if (large) {
    g.write(x - 1, y - 1, '.-.', ink);
    g.write(x - 1, y, '(o)', cream);
    g.write(x - 1, y + 1, '/#\\', ink);
    g.write(x - 2, y + 2, '/###\\', ink);
  } else {
    g.put(x, y, 'o', cream);
    g.write(x - 1, y + 1, '/#\\', ink);
  }
  g.write(x - 1, y + (large ? 3 : 2), "' '", cream, true);
}

// Fold the primaries upward from the wrist, behind a pale hooked beak.
// A small third bird flies above the two carrying the markers.
function eagle(
  g: Panorama,
  seconds: number,
  x: number,
  y: number,
  half: number,
  phase: number,
  east: boolean,
) {
  const beat = sin(min(seconds, journey) * 4.75 + max(0, seconds - journey) * 1.15 + phase);
  const lift = min(half * 0.19, g.screen.rows * 0.11);
  for (let side = -1; side <= 1; side += 2) {
    for (let j = 1; j <= half; j++) {
      const u = j / half;
      const arch = sin(Math.PI * u);
      const z = round(y - lift * (0.74 * arch + (0.46 + 0.83 * beat) * u * u));
      const thick = round(lift * (0.23 + 0.62 * arch));
      const px = x + side * j;
      g.put(px, z, u < 0.35 ? (side < 0 ? '\\' : '/') : u > 0.75 ? (side < 0 ? '/' : '\\') : '_', cream);
      for (let k = 1; k <= thick; k++) {
        const edge = k === thick;
        const feather = j % 3 === 0;
        g.put(
          px,
          z + k,
          edge ? (side === 1 ? '/' : '\\') : feather ? '|' : '#',
          edge ? gold : feather ? '#b7653c' : '#f3954e',
        );
      }
      if (j % 2 === 0 && u > 0.57) g.put(px, z + thick + 1, side === 1 ? '/' : '\\', cream);
    }
  }
  if (half >= 7) {
    g.write(x - 2, y - 1, '.--.', ice);
    g.write(x - 3, y, east ? '<###o>' : '<o###>', cream);
    g.write(x - 1, y + 1, "'\\/", gold);
  } else g.write(x - 1, y, '<v>', ice);
}

function rescue(g: Panorama, t: number, seconds: number) {
  const { cols: w, rows: h, screen, east, west } = g;
  const large = screen.cols >= 68 && screen.rows >= 24;
  const run = ease(t, 4.76, 5.84);
  const ledge = round(w * (0.796 + 0.025 * run));
  const floorY = round(h * (0.398 + 0.184 * run));
  const spacing = large ? 4 : 3;
  const radius = spacing * 2 + 1;
  const breakUp = ease(t, 7.65, 8.38);
  if (breakUp < 1) {
    for (let j = 0; j < max(2, h * 0.117); j++) {
      const half = radius + round(j * 0.73);
      for (let i = -half; i <= half; i++) {
        const n = noise(i, j + 352);
        if (breakUp > n) continue;
        const edge = abs(i) === half;
        const ch = !j ? (n < 0.3 ? '#' : '_') : edge ? (i < 0 ? '/' : '\\') : n < 0.21 ? '%' : '#';
        const ink = !j ? '#d98c54' : edge ? flame : n < 0.22 ? '#613037' : '#38202a';
        g.put(ledge + i, floorY + j + breakUp * h * 0.11, ch, ink);
      }
    }
  }
  // Keep the formation in the lens while the ruins pass underneath.
  const entry = 1 - ease(seconds, 7.55, 9.12);
  const size = min(screen.cols * 0.103, screen.rows * 0.81);
  if (entry < 1) {
    // The scout sweeps outside the second dive instead of crossing the
    // carriers directly above the ledge.
    const turn = ease(seconds, 14.13, 15.76);
    const bank = 0.073 * ease(seconds, 11.76, 13.16) - 0.18 * turn;
    const x = w * (0.306 + 0.515 * east - 0.42 * entry + bank - 0.446 * west);
    const y = g.top + screen.rows * (0.145 + 0.31 * (1 - ease(seconds, 8.03, 9.14)));
    eagle(g, seconds, round(x), round(y), max(4, round(0.55 * size)), 0, turn < 0.36);
  }

  for (let i = 1; i >= 0; i--) {
    const pickup = i ? 14.52 : 13.23;
    const dive = ease(seconds, i ? 12.69 : 11.63, pickup);
    const climb = ease(seconds, pickup + 0.12, pickup + (i ? 1.19 : 1.48));
    const ledgeX = ledge + (i ? spacing : -spacing);
    const ledgeY = floorY - (large ? 4 : 3);
    const talons = large ? 3 : 2;
    if (entry === 1) {
      pawn(g, ledgeX, ledgeY, i ? mint : gold, large);
      continue;
    }
    const lane = w * ((i ? 0.097 : 0.215) + 0.515 * east - 0.42 * entry);
    const ascent = 1 - ease(seconds, 8.16 + i * 0.17, 9.26 + i * 0.27);
    const approach = g.top + ((i ? 0.164 : 0.312) + ascent * (i ? 0.32 : 0.215)) * screen.rows;
    const homeX = w * (i ? 0.813 - 0.455 * west : 0.631 - 0.465 * west);
    const homeY = g.top + screen.rows * ((i ? 0.353 : 0.237) - 0.033 * sin(west * Math.PI));
    const x = round(lane + (ledgeX - lane) * dive + (homeX - ledgeX) * climb);
    // Cross high until the gold marker is clear, then dive for the mint one.
    const descent = i ? dive ** 4 : dive * dive;
    const y = round(approach + (ledgeY - talons - approach) * descent + (homeY - ledgeY + talons) * climb);
    const span = max(4, round(size * (1 - 0.35 * dive + 0.63 * climb)));
    eagle(g, seconds, x, y, span, 1.5 + i, dive < 0.78);
    if (seconds >= pickup) {
      g.write(x - 1, y + 1, '\\V/', gold);
      pawn(g, x, y + talons, i ? mint : gold, large);
    } else {
      pawn(g, ledgeX, ledgeY, i ? mint : gold, large);
    }
  }
}

export function caldera(screen: Grid, elapsed: number, extras: number, scene: Scene): void {
  let g = panoramas.get(screen);
  if (!g) {
    g = new Panorama(screen);
    panoramas.set(screen, g);
  }
  const seconds = cameraTime(elapsed);
  g.frame(seconds);
  const t = landscapeTime(seconds);
  const plain = round(0.679 * g.rows),
    vent = round(0.66 * g.cols);
  sky(g, t, plain);
  plateau(g, t, plain);
  if (g.right > 0.36 * g.cols)
    mountain(g, t, vent, plain, scene.phase === 'focus' || scene.phase === 'paused');
  const tower = round(g.cols * 0.375);
  if (g.right > 0.24 * g.cols) watch(g, t, plain - 1);
  if (g.left < 0.44 * g.cols) gate(g, t, extras);
  signal(g, t, vent, tower, round(g.rows * 0.4), 1.61);
  signal(g, t, tower, round(g.cols * 0.213), round(g.rows * 0.615), 3.73);
  band(g, t, vent);
  rescue(g, t, seconds);
  const home = seconds > 17.87;
  const reveal = home
    ? ease(seconds, 17.87, journey)
    : ease(elapsed, 7.42, 8.08) * (1 - ease(elapsed, 10.18, 10.93));
  if (reveal > 0) salute(screen, reveal, elapsed, home);
  if (elapsed < 2.25) {
    g.write(round(0.213 * g.cols) - 6, g.bottom - 2, ' BLACK GATE ', mint);
    g.write(round(0.78 * g.cols) - 6, g.bottom - 2, ' MOUNT DOOM ', gold);
  }
}
