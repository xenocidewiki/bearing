import { noise, type Grid } from '../world.ts';

const white = '#ffffff',
  silver = '#cacaca',
  ash = '#919191',
  stone = '#696969',
  shade = '#444444',
  soot = '#303030';

function unit(n: number) {
  return Math.max(0, Math.min(1, n));
}

// The camera passes two staggered openings. A ray through either one hits the
// return wall of the crossing instead of the long wall beside the camera.
function passage(g: Grid, distance: number, mid: number, eye: number, half: number, rise: number) {
  const courses = Math.min(10, Math.max(5, Math.round(rise / 1.55)));
  const blocks = Math.max(5, Math.round(half / 7));
  for (let x = 0; x < g.cols; x++) {
    const ray = (x - mid) / half;
    const r = Math.abs(ray);
    const end = r * distance <= 1;
    const along = distance - 1 / r;
    const turn = ray < 0 ? 0.55 : 1.86;
    const crossing = along > turn && along < turn + (ray < 0 ? 0.89 : 1.24);
    const depth = end ? distance : crossing ? distance - turn : 1 / r;
    const top = eye - rise / depth;
    const sill = eye + rise / depth;
    const pitch = (sill - top) / courses;
    const u = end ? (1 + ray * depth) / 2 : crossing ? r * depth - 1 : along;
    const step = (end ? depth / 2 : crossing ? depth : depth * depth) / half;
    const corner = end ? Math.min(u, 1 - u) : crossing ? u : Math.min(along, Math.abs(along - turn));
    const left = ray < 0;
    for (let y = 0; y < g.rows; y++) {
      if (y < top || y > sill) {
        // Flagstones and ceiling ribs share the same vanishing point.
        const roof = y < top;
        const d = rise / Math.abs(y - eye);
        const lane = ray * d * 4;
        const tile = (distance - d) * 2;
        const seam = Math.abs(lane - Math.round(lane)) < (2.1 * d) / half;
        const joint = Math.abs(tile - Math.round(tile)) < Math.min(0.16, (d * d) / rise);
        if (joint || seam) {
          const ch = seam && joint ? '+' : joint ? (roof ? '=' : '_') : left !== roof ? '/' : '\\';
          g.put(x, y, ch, roof ? stone : shade);
        } else if (!roof && (Math.floor(lane) + Math.floor(tile)) & 1) {
          g.put(x, y, (x + y) % 3 ? '.' : ':', shade);
        }
        continue;
      }
      const v = (y - top) / pitch;
      const course = Math.floor(v);
      const brick = u * blocks + (course & 1) * 0.5;
      const joint = Math.abs(brick - Math.round(brick)) < Math.min(0.21, step * blocks * 0.53);
      const rim = Math.min(y - top, sill - y);
      const line = (v - course) * pitch < 0.93;
      if (corner < step * 0.65) {
        g.put(x, y, '|', silver);
      } else if (rim < 1) {
        g.put(x, y, end || crossing ? '=' : left !== y < eye ? '/' : '\\', ash);
      } else if (line || joint) {
        g.put(x, y, line ? (joint ? '+' : '-') : '|', crossing ? shade : end ? stone : ash);
      } else {
        const light = noise(Math.floor(brick), course + (end ? 0 : 30));
        const grit = noise(Math.floor(76 * u), Math.floor(v * 5));
        const value = light * 0.65 + grit * 0.35;
        const ch = '  ..:;=+x#'[Math.floor(value * 10)];
        if (ch !== ' ') g.put(x, y, ch, crossing ? soot : end || left ? shade : stone);
      }
    }
  }
}

// A second, rat-sized vanishing point: unlit throat, cut stone rim and keystone.
function boltHole(g: Grid, x: number, floor: number, h: number, radius: number) {
  const crown = h * 0.55;
  for (let y = 0; y <= h; y++) {
    const a = Math.max(0, (y - h + crown) / crown);
    const width = Math.round(radius * Math.sqrt(Math.max(0, 1 - a * a)));
    const outer = Math.round((radius + 2) * Math.sqrt(1 - ((a * crown) / (crown + 1)) ** 2));
    for (let i = -outer; i <= outer; i++) {
      const edge = Math.abs(i) - width;
      const ch = edge < 0 ? ' ' : !edge ? (a < 0.2 ? '|' : i < 0 ? '/' : '\\') : y % 3 ? '#' : '=';
      g.put(x + i, floor - y, ch, edge > 0 ? ash : white);
    }
  }
  g.write(x - 2, floor - h, '[###]', silver);
  g.line(x - radius + 1, floor, x + radius - 1, floor, '_', stone);
}

// Each drawing ends at the ankles. Fold rows in the indicated order to duck
// under the lintel without ever dropping the eye or the tip of the snout.
const pocket = {
  fur: [
    '           _   _',
    '     .----( )_( )',
    "   .'::..  '   O `-.",
    '  (::..  .-.     _.-@',
    "   `----(  )--.-'",
  ],
  fold: [0],
  heel: 10,
  wrist: 14,
};
const small = {
  fur: [
    '               .--.  .-.',
    '       _.----.( () )(__ )',
    "    .-':::..   `--'    `-.",
    "  .':::..             O   `-.",
    ' /:::..   .---.          __.-@',
    "(:::..   (     )    _.--'",
    ' `---..___)   /---. |',
  ],
  fold: [0, 2],
  heel: 13,
  wrist: 20,
};
const big = {
  fur: [
    '                     .----.    .---.',
    "                    /  __  \\.-' .-. )",
    '          _..------(  (  )  )  `-. /',
    "       .-':::...    \\  `'  /      `-.",
    "     .':::...        `----'     O    `-.",
    '    /:::...                           . `-.',
    '   /:::..     .----.                .  __.-@',
    "  (:::..    .'      \\         ___..--''",
    "   \\::..    \\       /    .--'",
    "    `'---..__`-.   /----. |",
  ],
  fold: [5, 2, 0],
  heel: 18,
  wrist: 26,
};
const giant = {
  fur: [
    '                          .------.      .----.',
    "                        .'   __   `.  .' .-.  )",
    "                       /   .'  `.   \\/_.'   )/",
    "            _..-------(   (      )   )  `-..'",
    "         .-':::::..    \\   `-..-'   /      `-.",
    "       .'::::..         `-.______.-'      O   `.",
    "     .'::::..                             _     `-.",
    '    /::::..                                     .. `-.',
    '   /:::..      .-------.                  .   .  __.-@',
    "  ;:::..     .'         \\              ____..--''",
    "  (:::..    (            )        _.--'",
    "   \\:::..    `-.        /    _.-'",
    "    `---.._____ `-.    /----' \\",
  ],
  fold: [7, 3, 0, 2],
  heel: 22,
  wrist: 30,
};

const hindPaws = ['<__/', ' _/', '(->', '(__>'];
const forePaws = ['\\__>', ' \\_', '<_/', '_/'];

function rat(g: Grid, t: number, coat: typeof big, door: number, floor: number, radius: number) {
  const { fur, heel, wrist } = coat;
  const height = fur.length;
  const muzzle = Math.round(height * 0.6);
  const length = fur[muzzle].length - 1;
  const tail = Math.round(length * 0.78);
  const enter = unit((t - 0.39) / 0.77);
  const dash = unit((t - 1.37) / 0.56);
  const recoil = unit((t - 1.93) / 0.36);
  const lip = door - radius;
  const rest = Math.min(lip - 6, Math.round(g.cols * 0.53));
  const nose = Math.round(rest * (1 - (1 - enter) ** 1.5) + (lip - 2 - rest) * (dash - 0.86 * recoil));
  const rump = nose - length;
  const duck = dash * (1 - recoil);
  const stride = Math.floor(t * 12) % 4;
  const running = enter < 1 || (dash > 0 && recoil < 1);
  const hop = running && stride === 1 && duck < 1 ? 1 : 0;
  const feet = floor + Math.round((1 - duck) * Math.min(g.rows - 3 - floor, g.rows * 0.12)) - hop;
  const squash = Math.round(coat.fold.length * duck);
  const head = feet - height + squash;
  const hip = head + Math.round((height - squash) * 0.69);
  const blink = (t > 1.32 && t < 1.45) || (t > 1.92 && t < 2.4);
  const sniff = !running && Math.sin(t * 23) > 0;

  function mark(x: number, y: number, ch: string, color = white) {
    if (x < lip && ch !== ' ') g.put(x, y, ch, color);
  }
  for (let i = -1; i < wrist + 4; i++)
    mark(rump + i, feet + 1 + hop, i % 4 ? '_' : '.', shade);
  let prev = hip;
  for (let i = 0; i <= tail; i++) {
    const u = i / tail;
    const y = Math.round(hip + (feet - hip) * u * (0.19 + 0.77 * Math.sin(7 * u - t * 7)));
    const x = rump + 3 - i;
    mark(x, y, y > prev ? '/' : y < prev ? '\\' : i === tail ? '~' : '_', silver);
    prev = y;
  }
  let y = head;
  for (let row = 0; row < height; row++) {
    const fold = coat.fold.indexOf(row);
    if (fold >= 0 && fold < squash) continue;
    const text = fur[row];
    for (let i = text.search(/\S/); i < text.length; i++) {
      const ch = text[i];
      if (rump + i < lip) g.put(rump + i, y, ch === 'O' && blink ? '-' : ch, ch === ':' ? ash : white);
    }
    if (row === muzzle) {
      mark(nose + 1, y, '=');
      mark(nose + 2, y, sniff ? "'" : '-');
      mark(nose + 1, y - 1, sniff ? '|' : '/');
      mark(nose + 1, y + 1, '\\');
    }
    y++;
  }
  const back = running ? hindPaws[stride] : '(__>';
  const front = running ? forePaws[stride] : 'L->';
  const rear = rump + heel - (running ? 3 - stride : 1);
  const fore = rump + wrist - (running && stride > 1 ? 2 : 0);
  for (let i = 0; i < back.length; i++) mark(rear + i, feet, back[i]);
  for (let i = 0; i < front.length; i++) mark(fore + i, feet, front[i]);
  if (recoil > 0) {
    for (let i = 0; i < 3; i++) {
      const angle = t * 4 + i * ((Math.PI * 2) / 3);
      mark(nose - height + Math.cos(angle) * height, Math.max(1, head - 2) + Math.sin(angle), '*');
    }
  }
}

export function blindAlley(g: Grid, t: number) {
  const { cols, rows } = g;
  const coat =
    cols >= 180 && rows >= 40
      ? giant
      : cols >= 135 && rows >= 27
        ? big
        : cols >= 92 && rows >= 21
          ? small
          : pocket;
  const distance = 1 + 3.2 * (1 - unit(t)) ** 1.65;
  const mid = (cols - 1) * 0.5;
  const eye = rows * 0.39;
  const half = cols * 0.355;
  const rise = rows * 0.335;
  passage(g, distance, mid, eye, half, rise);
  const door = Math.round(mid + (half * 0.63) / distance);
  const floor = Math.round(eye + rise / distance);
  const h = Math.round((coat.fur.length * 0.8 + 1) / distance);
  const radius = Math.max(2, Math.round((h * 0.51) / g.aspect));
  boltHole(g, door, floor, h, radius);
  // A portcullis slams down just before the rat reaches the opening.
  const drop = unit((t - 1.49) / 0.36);
  const end = Math.round(h * drop * drop);
  for (let j = 1; j <= end; j++) {
    const y = floor - h + j;
    const bar = j === end || j === end - 3;
    for (let x = 1 - radius; x < radius; x++) {
      const post = (x + radius) % 3 === 1;
      if (bar || post) g.put(door + x, y, bar ? (post ? '+' : '=') : '|', bar ? white : silver);
    }
  }
  if (t >= 0.39) rat(g, t, coat, door, floor, radius);
}
