import { noise, type Grid, type Scene, type World } from '../world.ts';

const WHITE = '#ffffff';
const W = 7,
  H = 5,
  SIZE = W * H;
const START = 2 * W,
  EXIT = START + W - 1;
const EAST = 0,
  SOUTH = 1,
  WEST = 2,
  NORTH = 3;
const stride = [1, W, -1, -W];
const walkTime = 2.15,
  turnTime = 1.15;
const quarter = Math.PI / 2;
const eye = 0.43;
const ink = '   ..:,;=+xX%#@';

interface Vault {
  seed: number;
  doors: Uint8Array;
  route: number[];
}

// Two circuits share the nave. Each passes the east gate, then winds back
// along a different gallery. The walk never crosses the gate or changes vaults.
function carve(seed: number): Vault {
  const doors = new Uint8Array(SIZE);
  const route: number[] = [];
  let room = START;
  function walk(dir: number, count = 1) {
    for (let i = 0; i < count; i++) {
      doors[room] |= 1 << dir;
      room += stride[dir];
      doors[room] |= 1 << (dir ^ 2);
      route.push(dir);
    }
  }
  const first = noise(seed, 0) < 0.5 ? NORTH : SOUTH;
  for (const side of [first, first ^ 2]) {
    walk(EAST, W - 1);
    walk(side);
    let outer = false;
    for (let x = W - 1; x > 0; x--) {
      if (noise(seed, side * W + x) < 0.4) {
        walk(outer ? side ^ 2 : side);
        outer = !outer;
      }
      walk(WEST);
    }
    walk(side ^ 2, outer ? 2 : 1);
  }
  return { seed, doors, route };
}

function nearest(x: number) {
  return Math.abs(x - Math.round(x));
}

// Joint widths are measured in projected character footprints, not world units. This keeps the
// inlaid lines legible down the aisle without turning the vanishing point into a white smear.
function paving(x: number, y: number, dx: number, dy: number, ceiling: boolean, right: boolean) {
  const a = nearest(x * 4),
    b = nearest(y * 4);
  if (a < Math.min(0.12, dx * 1.55) || b < Math.min(0.12, dy * 1.55)) {
    const cross = a < 0.07 && b < 0.07;
    if (ceiling) return cross ? '+' : '.';
    if (cross) return '+';
    return (a < b ? dx : dy) > 0.054 ? '_' : right ? '\\' : '/';
  }
  const n = noise(x * 161, y * 161);
  if (ceiling) {
    const rib = Math.min(nearest(x), nearest(y));
    if (rib < 0.055) return rib < 0.018 ? '=' : ':';
    return n > 0.974 ? '.' : ' ';
  }
  const light = (Math.floor(x * 4) + Math.floor(y * 4)) & 1;
  if (light && Math.min(a, b) > 0.14) return n < 0.38 ? ' ' : n < 0.86 ? '.' : ':';
  return n > 0.94 ? '.' : ' ';
}

// The arch is an ellipse above the spring line, straight fluted piers below. The inner
// radius here is also the aperture used by the ray walker to clip the room behind it.
const spring = 0.54,
  rise = 0.35,
  radius = 0.39;
function arch(u: number, z: number, depth: number, side: string) {
  const x = (u - 0.5) / radius,
    y = (z - spring) / rise;
  const r = y > 0 ? Math.sqrt(x * x + y * y) : Math.abs(x);
  if (r < 1.034) return depth < 1.7 ? '#' : '+';
  if (r < 1.071) return ' ';
  if (y <= 0) {
    if (z < 0.07 || Math.abs(y) < 0.13) return nearest(z * 37) < 0.24 ? '=' : '#';
    if (z < 0.102 || Math.abs(y) < 0.195) return '-';
    if (r > 1.23) return ' ';
    return r < 1.11 ? '|' : r < 1.15 ? '!' : r < 1.19 ? ' ' : ':';
  }
  if (r > 1.265) return z > 0.974 ? side : ' ';
  if (r > 1.23) return '+';
  if (r > 1.195) return ' ';
  if (Math.abs(x) < 0.1) return r < 1.14 ? 'W' : '#';
  const joint = nearest((Math.atan2(y, x) * 15) / Math.PI);
  if (joint < 0.1) return ' ';
  if (joint < 0.19) return u < 0.5 ? '\\' : '/';
  return r < 1.12 ? 'x' : ':';
}

function masonry(u: number, z: number, depth: number, side: string, id: number, light: number) {
  const edge = Math.min(u, 1 - u);
  if (edge < 0.056) return edge < 0.013 ? '|' : edge < 0.029 ? ' ' : edge < 0.044 ? ':' : '!';
  const band = Math.min(z, 1 - z);
  if (band < 0.045) return band < 0.023 ? ' ' : '=';
  if (band < 0.139) {
    if (band > 0.121) return side;
    const stitch = nearest(u * 10) + Math.abs(band - 0.083) * 10;
    return stitch < 0.13 ? '*' : stitch < 0.32 ? ' ' : stitch < 0.48 ? 'X' : '.';
  }
  const course = Math.floor(z * 10);
  const brick = u * 4 + (course & 1) * 0.5;
  const along = brick - Math.floor(brick),
    across = z * 10 - course;
  if (across < 0.095 || along < 0.04) return ' ';
  if (across > 0.885) return side;
  if (along < 0.068) return '|';
  if (along > 0.953 || across < 0.205) return '.';
  const block = noise(id + Math.floor(brick), course);
  const grit = noise(id + Math.floor(u * 155), z * 80);
  const value = (block * 5.7 + grit * 4.5 + light) / (0.78 + depth * 0.56);
  return ink[Math.max(0, Math.min(ink.length - 1, Math.floor(value)))];
}

function gate(u: number, z: number, time: number, lift: number) {
  const a = Math.abs(u - 0.5),
    bar = z - lift;
  if (bar >= 0) {
    const diamond = a + Math.abs(bar - 0.42);
    if (diamond < 0.12) return diamond > 0.084 ? '#' : a < 0.014 ? '+' : ' ';
    if (Math.abs(bar - 0.42) < 0.022 || Math.abs(bar - 0.16) < 0.019)
      return nearest(u * 10) < 0.15 ? 'o' : '=';
    return nearest(u * 10) < 0.13 ? '|' : ' ';
  }
  if (z < 0.3) return a < 0.07 + (0.3 - z) ? (nearest(z * 21) < 0.2 ? '=' : '.') : ' ';
  const distance = Math.sqrt(a * a + (z - 0.42) ** 2);
  if (distance < 0.045) return '*';
  return nearest(distance * 9 - time * 0.5) < 0.065 ? '+' : noise(u * 105, z * 50) > 0.965 ? '.' : ' ';
}

interface View {
  x: number;
  y: number;
  cos: number;
  sin: number;
  mid: number;
  horizon: number;
  focal: number;
  scale: number;
}

// A grid DDA with a shrinking visible interval per ray. No averaging or colors: black space is
// as opaque as stone. Save the winning depth for the flames and ivy between the walls.
function halls(grid: Grid, vault: Vault, v: View, scene: Scene, time: number, depths: Float32Array) {
  const { dayProgress } = scene;
  const lift = ((spring + rise) * scene.done) / Math.max(1, scene.steps);
  const { cols, rows } = grid;
  const { x, y, cos, sin, mid, horizon, focal, scale } = v;
  const baseX = Math.floor(x),
    baseY = Math.floor(y);
  const flicker = 0.5 * Math.sin(time * 6) + 0.29 * Math.sin(time * 13);
  // Light through a divided clerestory. The shafts fan out towards the floor,
  // slanting in opposite directions either side of the middle of the workday.
  const sun = dayProgress === undefined ? 0 : (dayProgress - 0.5) * cols;
  const entry = mid + sun * 0.76,
    slope = (-sun * 0.46) / rows,
    spread = (cols * 0.09) / rows;
  function surface(col: number, row: number, depth: number, ch: string) {
    depths[row * cols + col] = depth;
    if (dayProgress !== undefined) {
      const offset = Math.abs(col - (entry + row * slope));
      const width = cols * 0.052 + row * spread;
      if (offset < width && (offset < width * 0.56 || offset > width * 0.78)) {
        if (ch === ' ') {
          if ((col + row * 2) % 3) ch = '.';
        } else {
          const shade = ink.indexOf(ch);
          if (shade >= 0) ch = ink[Math.min(ink.length - 1, shade + 5)];
        }
      }
    }
    if (ch !== ' ') grid.put(col, row, ch, WHITE);
  }
  for (let col = 0; col < cols; col++) {
    const offset = (col - mid) / focal;
    const rx = cos - sin * offset,
      ry = sin + cos * offset;
    const sx = 1 / Math.abs(rx),
      sy = 1 / Math.abs(ry);
    let tx = rx === 0 ? Infinity : (rx > 0 ? baseX + 1 - x : x - baseX) * sx;
    let ty = ry === 0 ? Infinity : (ry > 0 ? baseY + 1 - y : y - baseY) * sy;
    let room = baseY * W + baseX,
      top = 0,
      bottom = rows - 1;
    while (top <= bottom) {
      const vertical = tx < ty;
      const dir = vertical ? (rx > 0 ? EAST : WEST) : ry > 0 ? SOUTH : NORTH;
      const depth = Math.max(0.0001, vertical ? tx : ty);
      const along = vertical ? y + ry * depth : x + rx * depth;
      const u = along - Math.floor(along);
      const through = vault.doors[room] & (1 << dir);
      const portal = room === EXIT && dir === EAST;
      const frame = through || portal;
      const inset = (u - 0.5) / radius;
      const gap = frame && Math.abs(inset) < 1 ? spring + rise * Math.sqrt(1 - inset * inset) : 0;
      const height = scale / depth;
      const sill = horizon + eye * height;
      const crown = sill - height;
      const limit = through ? sill - gap * height : sill;
      const side = (vertical ? Math.abs(cos) : Math.abs(sin)) > 0.74 ? '_' : col < mid ? '\\' : '/';
      const torch = vertical ? 0.69 : 0.73;
      const light = (vertical ? 0.95 : 0.15) + Math.max(0, 1 - 4 * Math.abs(u - torch)) * (2.4 + flicker);
      while (top <= bottom && (top < crown || bottom > sill)) {
        const ceiling = top < crown;
        const row = ceiling ? top++ : bottom--;
        const d = ((ceiling ? eye - 1 : eye) * scale) / (row - horizon);
        const step = d / Math.abs(row - horizon);
        const ch = paving(
          x + d * rx,
          y + d * ry,
          Math.abs(rx) * step + (Math.abs(sin) * d) / focal,
          Math.abs(ry) * step + (Math.abs(cos) * d) / focal,
          ceiling,
          col > mid,
        );
        surface(col, row, d, ch);
      }
      while (top <= bottom && top <= limit) {
        const z = (sill - top) / height;
        const ch = !frame
          ? masonry(u, z, depth, side, vault.seed + room * 17 + dir, light)
          : portal && z < gap
            ? gate(u, z, time, lift)
            : arch(u, z, depth, side);
        surface(col, top, depth, ch);
        top++;
      }
      room += stride[dir];
      if (vertical) tx += sx;
      else ty += sy;
    }
  }
}

const leaves = [
  [' |__, ', ' |/_/ '],
  [' ,__| ', ' \\_\\| '],
];
const roses = [
  [' |(@) ', ' |/   '],
  [' (@)| ', '   \\| '],
];

// Each step grows another leaf up the stonework. Once the vine reaches
// the roof, the newest flower continues travelling around its leaf sites.
function ivy(grid: Grid, v: View, depths: Float32Array, done: number) {
  if (!done) return;
  const { x, y, cos, sin, mid, horizon, focal, scale } = v;
  const { cols, rows } = grid;
  // Set the roots just inside the near corners. Clip against the architecture
  // but leave depth intact: the torches always draw on top.
  const roomX = Math.floor(x),
    roomY = Math.floor(y);
  for (let cy = roomY - 1; cy <= roomY + 2; cy++) {
    for (let cx = roomX - 1; cx <= roomX + 2; cx++) {
      const dx = cx - x + Math.sign(x - cx) * 0.1,
        dy = cy - y + Math.sign(y - cy) * 0.1;
      const d = dx * cos + dy * sin;
      if (d < 0.24 || d > 1.8) continue;
      const stem = Math.round(mid + (focal * (dy * cos - dx * sin)) / d);
      if (stem < -4 || stem >= cols + 4) continue;
      const base = Math.round(horizon + (eye * scale) / d);
      const sites = Math.max(1, Math.floor((scale * 0.4) / d));
      const tip = (done - 1) % sites;
      for (let i = 0; i < Math.min(sites, done); i++) {
        const side = (i + cx + cy) & 1;
        const art = (i === tip ? roses : leaves)[side];
        const left = stem - (side ? 4 : 1);
        for (let j = 0; j < art.length; j++) {
          const row = base - 2 * i - 1 + j;
          if (row < 0 || row >= rows) continue;
          for (let k = 0; k < art[j].length; k++) {
            const col = left + k;
            if (col >= 0 && col < cols && depths[row * cols + col] >= d) {
              grid.put(col, row, art[j][k], WHITE);
            }
          }
        }
      }
    }
  }
}

const torches = [
  [
    '    .   ',
    '   ( `  ',
    '  ) ) ) ',
    ' ( (@) )',
    '  \\###/ ',
    ' [=====]',
    '   |#|  ',
    '   |!|  ',
    '    V   ',
  ],
  [
    '     ,  ',
    '   . )  ',
    '  ( ( , ',
    ' ( (@) )',
    '  \\###/ ',
    ' [=====]',
    '   |#|  ',
    '   |!|  ',
    '    V   ',
  ],
  [
    '   `    ',
    '   ) .  ',
    '  ( ( ) ',
    ' ( (#) )',
    '  \\###/ ',
    ' [=====]',
    '   |#|  ',
    '   |!|  ',
    '    V   ',
  ],
];
const smallTorch = ['  .  ', ' ( ) ', ' \\#/ ', ' [=] ', '  !  '];
const farTorch = ['*', 'V'];
const crystal = [
  [
    '      +      ',
    '    / |#\\    ',
    '  /   |###\\  ',
    '<-----+----->',
    '  \\   |XXx/  ',
    '    \\ |+/    ',
    '      +      ',
  ],
  [
    '      +      ',
    '    /#| \\    ',
    '  /###|   \\  ',
    '<-----+----->',
    '  \\xXX|   /  ',
    '    \\+| /    ',
    '      +      ',
  ],
];
const smallGem = ['   +   ', '  /#\\  ', ' <|+|> ', '  \\X/  ', '   +   '];

// The focus light floats above its stand. At a pause or a saved interruption
// it comes to rest there, independently of the calendar candle opposite it.
function beacon(g: Grid, scene: Scene, time: number) {
  const lit = scene.phase === 'focus';
  if (!lit && scene.phase !== 'paused' && !scene.parked) return;
  const x = Math.max(8, Math.round(g.cols * 0.075));
  const base = g.rows - 2;
  const art = lit && g.cols >= 90 && g.rows >= 24 ? crystal[Math.floor(time * 2) % 2] : smallGem;
  const top = base - art.length - (lit ? 2 + Math.round(Math.sin(time * 2.4)) : 0);
  for (let i = 0; i < art.length; i++) g.write(x - (art[i].length >> 1), top + i, art[i], WHITE, true);
  g.write(x - 4, base, '\\_=====_/', WHITE);
  g.write(x - 3, base + 1, "'-----'", WHITE);
}

function lights(grid: Grid, vault: Vault, v: View, time: number, depths: Float32Array) {
  const { cols, rows } = grid;
  const { x, y, cos, sin, mid, horizon, focal, scale } = v;
  function sprite(px: number, py: number, id: number) {
    const dx = px - x,
      dy = py - y;
    const d = dx * cos + dy * sin;
    if (d < 0.12 || d > 4) return;
    const cx = Math.round(mid + (focal * (dy * cos - dx * sin)) / d);
    if (cx < -3 || cx >= cols + 4) return;
    const size = Math.min(scale, focal * 0.65) / d;
    const art = size > 29 ? torches[Math.floor(time * 6 + id) % 3] : size > 11 ? smallTorch : farTorch;
    const cy = Math.round(horizon - (scale * 0.063) / d);
    const top = cy - (art.length >> 1);
    for (let j = 0; j < art.length; j++) {
      const line = art[j],
        left = cx - (line.length >> 1),
        row = top + j;
      if (row < 0 || row >= rows) continue;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === ' ') continue;
        const col = left + i;
        if (col < 0 || col >= cols || d > depths[row * cols + col]) continue;
        grid.put(col, row, line[i], WHITE);
        depths[row * cols + col] = d;
      }
    }
  }
  for (let room = 0; room < SIZE; room++) {
    const doors = vault.doors[room];
    if (!doors) continue;
    const cx = (room % W) + 0.5,
      cy = Math.floor(room / W) + 0.5;
    if (!(doors & (1 << NORTH))) sprite(cx + 0.23, cy - 0.447, room);
    if (!(doors & (1 << SOUTH))) sprite(cx + 0.23, cy + 0.447, room + 1);
    if (!(doors & (1 << WEST))) sprite(cx - 0.447, cy + 0.19, room + 2);
    if (room !== EXIT && !(doors & (1 << EAST))) sprite(cx + 0.447, cy + 0.19, room + 3);
  }
}

// Wax follows the calendar block even when the flame is still.
function candle(g: Grid, through: number, time: number) {
  const x = g.cols - Math.max(7, Math.round(g.cols * 0.075));
  const base = g.rows - 2;
  const wick = base - 2 - Math.round(g.rows * 0.29 * (1 - through));
  const sway = Math.sin(time * 6);
  for (let y = wick + 1; y < base; y++) g.write(x - 2, y, (base - y) % 3 ? '|# :|' : '|#--|', WHITE);
  g.write(x - 2, wick, '.-~-;', WHITE);
  g.write(x - 1, wick - 1, '(@)', WHITE);
  g.write(x - 1, wick - 2, sway < 0 ? '( )' : ' ))', WHITE, true);
  g.put(sway > 0.4 ? x + 1 : x, wick - 3, sway > 0.4 ? ',' : "'", WHITE);
  g.write(x - 4, base, '\\_=====_/', WHITE);
  g.write(x - 3, base + 1, "'-----'", WHITE);
}

export function createMaze(): World {
  let project: number | undefined,
    completed = 0,
    title = 'Entry hall';
  let vault: Vault,
    room = START,
    dir = EAST,
    index = 0;
  let last = 0,
    time = 0,
    elapsed = 0;
  let depths = new Float32Array(0);

  return {
    draw(grid, scene) {
      // A checkpoint is derived, not earned by travelling. Loading, undoing
      // and returning to this project all lead to the same architecture.
      if (project !== scene.seed || completed !== scene.done) {
        project = scene.seed;
        completed = scene.done;
        title = completed ? 'Vault ' + completed : 'Entry hall';
        vault = carve(project + Math.imul(completed, 17239));
        room = START;
        dir = EAST;
        index = 0;
        elapsed = -0.9;
        last = scene.time;
        time = 0;
      }
      const dt = scene.still ? 0 : Math.max(0, Math.min(0.25, scene.time - last));
      last = scene.time;
      time += dt;
      elapsed += dt;
      let next = vault.route[index];
      if (dir !== next && elapsed >= turnTime) {
        dir = next;
        elapsed -= turnTime;
      }
      if (elapsed >= walkTime) {
        room += stride[dir];
        index = (index + 1) % vault.route.length;
        next = vault.route[index];
        elapsed -= walkTime;
        if (room === EXIT) elapsed -= 1.5;
      }

      const { cols, rows } = grid;
      if (depths.length !== cols * rows) depths = new Float32Array(cols * rows);
      // The circuit only makes quarter turns, never a U-turn at a wall.
      const turn = dir === next ? 0 : (dir + 1) % 4 === next ? 1 : -1;
      const t = Math.max(0, elapsed) / (turn ? turnTime : walkTime);
      const f = t * t * (3 - 2 * t);
      const angle = (dir + turn * f) * quarter;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      // Trail the walker just enough to keep the nearest arch in frame.
      const travel = (turn ? 0 : f) - 0.3;
      const view: View = {
        x: (room % W) + 0.5 + cos * travel,
        y: Math.floor(room / W) + 0.5 + sin * travel,
        cos,
        sin,
        mid: (cols - 1) * 0.5,
        focal: cols * 0.36,
        scale: rows * 0.71,
        horizon: rows * 0.475 + (turn ? 0 : Math.sin(t * Math.PI * 2) * rows * 0.012),
      };
      halls(grid, vault, view, scene, time, depths);
      ivy(grid, view, depths, scene.todayDone);
      lights(grid, vault, view, time, depths);
      beacon(grid, scene, time);
      if (scene.passage && scene.passage.kind !== 'off') candle(grid, scene.through, time);
    },
    status() {
      return title;
    },
  };
}
