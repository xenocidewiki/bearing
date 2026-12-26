import { noise, type Grid, type Scene } from '../world.ts';

const white = '#ffffff',
  silver = '#cccccc',
  stone = '#909090',
  shadow = '#565656';

function ease(t: number) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

// In local stone coordinates the spring is at (1, -.1), the hinge at (1, .86).
function carving(x: number, y: number, r: number, light: number) {
  if (r < 1.045) return light > 0.4 ? '@' : '#';
  if (r < 1.081) return ' ';
  if (r < 1.235) {
    if (y >= -0.1) {
      if (y < 0 || y > 0.72) return y < -0.05 || y > 0.8 ? '=' : 'M';
      return r < 1.12 ? '|' : r < 1.16 ? ' ' : r < 1.2 ? '!' : ':';
    }
    if (x < 0.097) return r < 1.18 ? 'W' : '#';
    const angle = Math.atan2(-y - 0.1, x) * 6.68;
    if (Math.abs(angle - Math.round(angle)) < 0.09) return ' ';
    return light > 0.65 ? '%' : r < 1.15 ? 'x' : ':';
  }
  if (r < 1.27) return '+';
  // Receding courses turn into coffers at the diagonal ceiling joint.
  const roof = -y > x;
  const d = roof ? -y : x;
  const u = (roof ? x : y) / d;
  const row = Math.floor(u * 10);
  const brick = 12 / d + (row & 1) * 0.5;
  if (Math.abs(u) > 0.96) return '\\';
  if (u * 10 - row < 0.16 || brick % 1 < 0.09) return ' ';
  if (brick % 1 > 0.9) return roof ? '_' : '|';
  const grain = noise(x * 113, y * 66);
  const value = noise(Math.floor(brick), row) * 4 + grain * 4 + light * 3;
  return '  ..:;=xX%#'[Math.floor(value * (roof ? 0.55 : 1))];
}

// The cross in the east gate's diamond resolves into a grinning stone as
// we get closer. Keep the engraving in character cells, not projected pixels.
const seals = [
  {
    width: 36,
    eyes: 6,
    wink: '    |##    (@)        ---    ##|    ',
    rows: [
      '                 /\\                 ',
      '           _____/++\\_____           ',
      '    ______/      \\/      \\______    ',
      '  .##===========*==*===========##.  ',
      '  \\###                        ###/  ',
      '   \\##     ___        ___     ##/   ',
      '    |##    (@)        (@)    ##|    ',
      '    |##          /\\          ##|    ',
      '    |##          \\/          ##|    ',
      '    \\##  +                +  ##/    ',
      '     \\##  \\              /  ##/     ',
      "      \\##  '------------'  ##/      ",
      '       \\##                ##/       ',
      '        [===   EXIT   ===]        ',
      "         '----------------'         ",
    ],
  },
  {
    width: 26,
    eyes: 4,
    wink: '   |#   ()      --   #|   ',
    rows: [
      '            /\\            ',
      '     ______/++\\______     ',
      '  .#========++========#.  ',
      '  \\##                ##/  ',
      '   |#   ()      ()   #|   ',
      '   |#       /\\       #|   ',
      '   |#                #|   ',
      '   \\#  \\          /  #/   ',
      "    \\#  '--------'  #/    ",
      '     \\#            #/     ',
      '      [==  EXIT  ==]      ',
      "       '----------'       ",
    ],
  },
  {
    width: 18,
    eyes: 2,
    wink: '  |#  o    -  #|  ',
    rows: [
      '   _____/\\_____   ',
      ' .#=====++=====#. ',
      '  |#  o    o  #|  ',
      '  |#          #|  ',
      '  \\# \\______/ #/  ',
      '   \\#        #/   ',
      '    [= EXIT =]    ',
      "     '------'     ",
    ],
  },
  {
    width: 10,
    eyes: 1,
    wink: ' | o  - | ',
    rows: [' .======. ', ' | o  o | ', ' \\ \\__/ / ', '  [EXIT]  ', "  '----'  "],
  },
  { width: 5, eyes: 0, wink: ' o - ', rows: [' o o ', ' \\_/ ', ' EXIT '] },
];

// A nod to the screensaver's victory roll without rotating the horizon
// or the word EXIT. Four tumblers turn around the fixed center of the lock.
function tumblers(g: Grid, t: number, mid: number, eye: number, w: number, h: number) {
  if (t < 2.14 || t >= 4.88) return;
  const lift = ease((t - 2.14) / 0.58) * (1 - ease((t - 4.23) / 0.65));
  const turn = (ease((t - 3.04) / 1.29) * Math.PI) / 2;
  const radius = Math.min(h * 0.79, w * g.aspect * 0.95);
  const count = Math.ceil(radius * 2.35);
  for (let k = 0; k < 4; k++) {
    const shoulder = (k * Math.PI) / 2 + turn;
    for (let j = 0; j <= count; j++) {
      const a = shoulder + (j / count - 0.5) * 1.32 * lift;
      const x = mid + (Math.cos(a) * radius) / g.aspect;
      const y = eye + Math.sin(a) * radius;
      const axle = Math.abs(j * 2 - count) <= 1;
      const tooth = j === 0 || j === count;
      g.put(x, y, axle ? 'O' : tooth ? '+' : ':', axle ? white : tooth ? silver : stone);
    }
  }
}

function portcullis(g: Grid, t: number, eye: number, w: number, h: number) {
  const mid = (g.cols - 1) / 2;
  const center = Math.round(eye + h * (0.02 - 1.98 * ease((t - 3.35) / 1.55)));
  const sill = Math.round(center + h * 0.84);
  if (sill < 0) return;

  // Same ten divisions per room, and rails at .42 and .16, as the maze.
  const spacing = w / 3.9;
  const rail = Math.round(center + h * 0.52);
  for (let x = Math.ceil(mid - w); x <= mid + w; x++) {
    const u = (x - mid) / spacing;
    const bar = Math.abs(u - Math.round(u)) * spacing <= Math.max(0.5, spacing * 0.08);
    for (let y = 0; y <= sill; y++) {
      if (y === center || y === rail || y === sill) g.put(x, y, bar ? 'o' : '=', silver);
      else if (bar || t > 3.35) g.put(x, y, bar ? '|' : ' ', stone);
    }
  }
  tumblers(g, t, mid, eye, w, h);
  const size = Math.min(w * 1.76, h * 2.3);
  for (const seal of seals) {
    if (seal.width > size) continue;
    const y = center - Math.floor(seal.rows.length / 2);
    for (let i = 0; i < seal.rows.length; i++) {
      const row = i === seal.eyes && t > 2.83 && t < 3.13 ? seal.wink : seal.rows[i];
      g.write((g.cols - row.length) / 2, y + i, row, white);
    }
    break;
  }
}

function vault(g: Grid, t: number) {
  const { cols, rows } = g;
  const mid = (cols - 1) / 2,
    eye = rows * 0.475;
  // Look straight down the last two rooms of the east nave. Walk under
  // each arch, pause for the wink, then pass through the rising grille.
  const distance = 2.4 - 1.7 * ease(t / 2.55) - 0.55 * ease((t - 5.15) / 1.75);
  const open = ease((t - 4.9) / 1.8);
  const s = Math.sin(open * 1.18),
    c = Math.cos(open * 1.18);
  for (let i = 0; i < 3; i++) {
    const depth = distance - i;
    if (depth <= 0.14) break;
    const w = (cols * 0.36 * 0.39) / depth,
      h = (rows * 0.71 * 0.5) / depth;
    if (i === 0 && t < 4.9) portcullis(g, t, eye, w, h);
    const light = Math.max(0, 1 - Math.abs(depth - 0.7) * 2);
    const floor = 0.86 + 2 * open;
    // A nearer arch masks everything outside its aperture.
    const near = depth > 1 ? depth / (depth - 1) : Infinity;
    const reach = Math.min(cols - 1, mid + w * near);
    const top = Math.max(0, Math.floor(eye - 1.1 * h * near));
    const end = Math.min(rows - 1, Math.ceil(eye + 0.86 * h * near));
    for (let row = top; row <= end; row++) {
      const v = (row - eye) / h;
      for (let col = Math.ceil(mid); col <= reach; col++) {
        const u = (col - mid) / w;
        const x = 1 + (u - 1) * c + (v - 0.86) * s;
        const y = 0.86 - (u - 1) * s + (v - 0.86) * c;
        let ch: string;
        let ink = white;
        if (v >= floor) {
          const z = v - floor + 0.86;
          const seam = (u * 5) / z;
          ch =
            z < 0.92 ? '=' : (7 / z) % 1 < 0.18 ? '_' : Math.abs(seam - Math.round(seam)) < 0.08 ? '\\' : ' ';
        } else {
          if (x < 0 || y > 0.86) continue;
          const r = y < -0.1 ? Math.sqrt(x * x + (y + 0.1) ** 2) : x;
          if (r < 1) continue;
          ch = carving(x, y, r, light);
          // The gate stays white. Moving brickwork is peripheral, especially
          // when a side wall fills the whole screen on the first approach.
          if (r > 1.28) ink = s > 0.65 || t < 3.35 ? shadow : stone;
          else if (t < 3.35) ink = i ? stone : silver;
        }
        g.put(col, row, ch, ink);
        g.put(cols - 1 - col, row, ch === '\\' ? '/' : ch, ink);
      }
    }
  }
}

function ridge(x: number, seed: number) {
  const i = Math.floor(x);
  return noise(i, seed) * (1 - (x - i)) + noise(i + 1, seed) * (x - i);
}

function moonlitSound(g: Grid, t: number, seed: number) {
  const { rows, cols, aspect } = g;
  const horizon = Math.round(rows * 0.59);
  const mx = cols * 0.257,
    my = rows * (0.34 - 0.065 * ease((t - 1) / 3));
  const radius = Math.min(rows * 0.215, cols * aspect * 0.146);
  for (let y = 0; y < horizon; y++) {
    const v = (y - my) / radius;
    for (let x = 0; x < cols; x++) {
      const u = ((x - mx) * aspect) / radius;
      const r = u * u + v * v;
      const n = noise(x + seed, y);
      if (r < 1) {
        // Pale highlands and dark basalt seas, bounded by a white limb.
        const basin =
          (u + 0.34) ** 2 + (v + 0.1) ** 2 * 1.8 < 0.24 + n * 0.1 ||
          (u - 0.32) ** 2 + (v - 0.41) ** 2 < 0.085 + n * 0.07;
        g.put(x, y, r > 0.82 ? '#' : basin ? 'X%M#'[Math.floor(n * 4)] : n < 0.82 ? '@' : 'M', white);
      } else if (r < 1.7 && n > (r - 1) * 1.45) {
        g.put(x, y, r < 1.16 ? '+' : '.', r < 1.16 ? silver : stone);
      } else if (n > 0.976) {
        g.put(x, y, n > 0.998 ? '+' : '.', n > 0.994 ? silver : stone);
      }
    }
  }

  // Against the light the far shore is a cutout. Only the slopes facing the
  // disc take a thin engraved highlight, mirrored in the first few ripples.
  let previous = 0;
  for (let x = 0; x < cols; x++) {
    const u = (x * aspect) / rows;
    const height =
      (0.055 + 0.19 * ridge(u * 2, seed + 3) + 0.07 * ridge(u * 9, seed + 4) + 0.027 * noise(x, seed)) *
      Math.min(1, 0.2 + (Math.abs(x - mx) * 3) / cols);
    const peak = Math.round(horizon - rows * height);
    const lit = (x - mx) * (peak - previous) < 0;
    for (let y = peak; y < horizon; y++) {
      const n = noise(x, y);
      const ch =
        y === peak
          ? previous < peak
            ? '\\'
            : previous > peak
              ? '/'
              : '_'
          : lit && n > (y - peak) / (horizon - peak)
            ? ':'
            : n < 0.19
              ? '.'
              : ' ';
      g.put(x, y, ch, lit ? stone : shadow);
    }
    previous = peak;
  }
  for (let y = horizon; y < rows; y++) {
    const depth = (y - horizon) / (rows - horizon);
    const swell = Math.sin(y * 7.33 + t * 0.57) * (0.08 + depth * 0.26);
    const wave = Math.sin(y * 12.6 - t * 0.39);
    const width = 0.68 + wave * 0.24 - 0.14 * depth;
    for (let x = 0; x < cols; x++) {
      const u = Math.abs(((x - mx) * aspect) / radius + swell);
      const n = noise((x + 2 * wave) / (2 + depth * 5), y);
      if (u < width + 0.3 * n && n > 0.09 + depth * 0.22) {
        const bright = u < width * 0.73 && n > 0.3;
        g.put(x, y, bright ? (wave > 0.33 ? '=' : '~') : '-', bright ? white : silver);
      } else if (n > 0.88 || (y === horizon && n > 0.36)) {
        g.put(x, y, y === horizon || wave > 0 ? '_' : '-', depth < 0.15 ? stone : shadow);
      }
    }
  }

  const flight = ease((t - 4.05) / 4.95);
  for (let i = 0; i < 5; i++) {
    const x = cols * (0.62 - flight * 0.24 + i * 0.038 + 0.047 * Math.sin(t * 0.15));
    const y = rows * (0.35 - flight * 0.2 + Math.abs(i - 2) * 0.047) + Math.sin(t * 0.42 + i);
    const down = Math.sin(t * 2.2 + i * 7) > 0.3;
    if (i === 0 || i === 3) g.write(x - 1, y, down ? '-v-' : '\\_/', silver);
    else g.put(x, y, down ? 'v' : '~', stone);
  }
}

// Layered, windswept pads of a single old tree. Units are crown half-width
// and root-to-apex height. The spaces between pads expose the silver forks.
const pads = [
  [-0.61, 0.62, 0.39, 0.147],
  [0.58, 0.57, 0.41, 0.155],
  [-0.32, 0.39, 0.27, 0.098],
  [0.04, 0.846, 0.49, 0.16],
];

function garden(g: Grid, cx: number, base: number, span: number, t: number) {
  const { rows, aspect } = g;
  const h = rows * 0.375,
    w = Math.min(g.cols * 0.178, (h * 0.94) / aspect);
  const length = Math.max(3, Math.round(rows * 0.24));
  for (let x = -span; x <= span; x++) {
    const edge = Math.abs(x / span);
    const tip = Math.round((1 - edge) * length * (0.62 + noise(Math.floor(x / 2), 10) * 0.52));
    g.put(cx + x, base, edge === 1 ? '+' : '=', white);
    for (let d = 1; d <= tip + 1; d++) {
      const n = noise(x, d);
      const ch = d === 1 ? (x % 4 ? 'M' : '|') : d === tip + 1 ? '!' : n < 0.33 ? '|' : n < 0.7 ? ':' : '#';
      g.put(cx + x, base + d, ch, d === 1 ? silver : x < 0 ? stone : shadow);
    }
    if (edge > 0.48 && noise(x, 92) > 0.44) g.put(cx + x, base - 1, x % 2 ? ',' : 'v', silver);
  }
  const fork = cx - w * 0.08;
  g.line(fork, base - h * 0.27, cx + w * 0.12, base - h * 0.87, '/', white);
  g.line(fork, base - h * 0.27, cx - w * 0.58, base - h * 0.61, '\\', silver);
  g.line(cx, base - h * 0.43, cx + w * 0.65, base - h * 0.56, '_', silver);
  g.line(cx - 0.3 * w, base, fork, base - h * 0.22, '/', silver);
  g.line(cx + 0.22 * w, base, fork, base - h * 0.22, '\\', stone);
  for (let d = 0; d < h * 0.63; d++) {
    const u = d / h;
    const left = cx - Math.round(w * (0.14 * Math.sin(u * 6) + 0.065));
    const thick = Math.round(w * (0.17 - u * 0.21));
    for (let x = 0; x <= thick; x++) {
      g.put(
        left + x,
        base - d,
        x === 0 ? (u < 0.28 ? '\\' : '/') : x === thick ? '|' : '#',
        x ? stone : white,
      );
    }
  }
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    const rx = w * pad[2],
      ry = h * pad[3];
    const mx = cx + w * pad[0],
      my = base - h * pad[1];
    const glint = Math.sin(t * 0.74 + i) * 0.07;
    for (let y = Math.floor(my - ry); y <= my + ry; y++) {
      const v = (y - my) / ry;
      for (let x = Math.floor(mx - rx); x <= mx + rx; x++) {
        const u = (x - mx) / rx;
        const n = noise(x, y);
        if (u * u + v * v > 0.8 + n * 0.48) continue;
        const shade = Math.floor(Math.max(0, Math.min(8, 3.5 - v * 3 - u + n * 3)));
        g.put(x, y, '.,:xX%#M@'[shade], v + u * 0.29 < n - 0.58 + glint ? white : stone);
      }
    }
  }
}

function stair(g: Grid, landing: number, top: number, t: number) {
  const { rows, cols } = g;
  const height = rows - top;
  for (let y = top; y < rows; ) {
    const u = (y - top) / height;
    const stride = Math.max(1, Math.round(1 + rows * 0.14 * u * u));
    const bend = Math.sin(u * Math.PI);
    const x = Math.round(landing - cols * 0.146 * bend * bend);
    const half = Math.round(cols * (0.035 + u * u * 0.156));
    const drop = Math.round((1 - ease((t - 4.35 - u * 2.15) / 1.15)) * height);
    const level = y + drop;
    for (let k = -half; k <= half; k++) {
      const edge = half - Math.abs(k);
      const lip = edge === 0 ? (k < 0 ? '/' : '\\') : edge === 1 ? '+' : stride < 2 ? '=' : '_';
      g.put(x + k, level, lip, white);
      for (let d = 1; d < stride; d++) {
        const ch =
          d === 1
            ? edge === 0
              ? '|'
              : edge < 3
                ? '#'
                : '='
            : edge === 1
              ? '|'
              : edge < 4
                ? ':'
                : k % 7
                  ? ' '
                  : '.';
        g.put(x + k, level + d, ch, k < 0 ? silver : stone);
      }
    }
    y += stride;
  }
}

// The wake of each new lantern occupies its own berth, starting in the
// foreground. A second rank of smaller lights sits close to the far shore.
const berths = [0.11, 0.89, 0.34, 0.045, 0.964, 0.185, 0.824, 0.267];
function flotilla(g: Grid, extras: number, t: number, focus: boolean) {
  for (let i = 0; i < Math.min(extras, 2 * berths.length); i++) {
    const far = i >= berths.length;
    const x = Math.round(berths[i % berths.length] * (g.cols - 1));
    const y = Math.round(g.rows * (far ? 0.65 : 0.837));
    const lit = i === extras - 1 && focus;
    if (!far) g.write(x - 1, y - 1, '.^.', silver);
    if (far) g.put(x, y, '*', white);
    else g.write(x - 1, y, lit ? '[@]' : '[*]', white);
    g.write(x - 1, y + 1, far ? '-~-' : '\\_/', silver);
    if (!far) g.write(x - 1, y + 2, Math.sin(t + i) > 0 ? '-~-' : ' ~ ', lit ? white : stone, true);
  }
}

export function unfold(g: Grid, elapsed: number, extras: number, scene: Scene): void {
  const t = Math.min(elapsed, 9);
  if (t > 3.35) {
    const cx = Math.round(g.cols * 0.69),
      top = Math.round(g.rows * 0.44),
      span = Math.round(Math.min(g.cols * 0.14, (g.rows * 0.52) / g.aspect));
    moonlitSound(g, t, scene.seed);
    garden(g, cx, top, span, t);
    stair(g, cx - Math.round(span * 0.48), top, t);
    flotilla(g, extras, t, scene.phase === 'focus');
  }
  if (t < 6.9) vault(g, t);
}
