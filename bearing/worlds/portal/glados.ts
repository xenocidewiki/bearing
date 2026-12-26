import { full, medium, small, tiny } from './glados-art.ts';
import { noise, type Grid } from '../world.ts';

const { abs, ceil, exp, floor, max, min, round, sin, sqrt } = Math;
const shadow = '#203947', hose = '#3e6373', steel = '#7096a7', silver = '#b1d1db', ice = '#edfdff';
const red = ['#9f3631', '#ff4938', '#ff9361'], blue = ['#205baf', '#489eff', '#78e2ff'];
const amber = ['#a55b1b', '#ffad28', '#ffe578'];
const sides = [-1, 1];
export const closeUp = 3.2;

function ease(x: number) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
}

// Both ends stay pinned. A change of load travels along the slack rather
// than moving the ceiling attachment with the face.
function cable(g: Grid, x: number, y: number, end: number, bottom: number, sag: number, color: string) {
  const dx = end - x, dy = bottom - y;
  const steps = ceil(max(1, abs(dx), abs(dy) + 4 * sag));
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const slope = dy + 4 * sag * (1 - 2 * u);
    const char = abs(slope) > abs(dx) * 1.35 ? '|' : abs(slope) < abs(dx) * .24 ? '_' : slope * dx > 0 ? '\\' : '/';
    g.put(x + u * dx, y + u * (dy + 4 * sag * (1 - u)), char, color);
  }
}

function suspension(g: Grid, anchor: number, x: number, top: number, w: number, h: number, sway: number) {
  const reach = max(w * .94, g.cols * .21);
  for (const side of sides) {
    const lug = x + side * w * .43;
    const roof = anchor + side * reach;
    const load = h * (.38 + side * sway * .07);
    cable(g, roof, -2, lug, top + h * .32, load, hose);
    cable(g, roof + side * 2, -2, lug, top + h * .32, load * .72, shadow);
    cable(g, anchor + side * w * .61, -2, x + side * w * .15, top + h * .46, load * 1.32, steel);
    cable(g, anchor + side * w * .65, -2, x + side * w * .19, top + h * .46, load * 1.24, hose);
    const strut = anchor + side * w * .84;
    for (let i = 0; i < max(2, round(w * .09)); i++) {
      const dx = i * side;
      g.line(strut + dx, -2, lug + dx, top + h * .24, side > 0 ? '/' : '\\', i === 1 ? steel : hose);
    }
    const pin = x + side * w * .11;
    g.line(anchor + side * w * .11, 0, pin, top + 2, '|', silver);
    g.line(anchor + side * w * .14, 0, pin + 2 * side, top + 2, '#', hose);
    g.line(anchor + side * w * .06, 0, pin - 2 * side, top + 1, ':', steel);
  }
  const half = round(w * .24);
  for (let j = 0; j < min(4, top); j++) {
    const r = half - j * 2;
    g.line(anchor - r, j, anchor + r, j, j === 1 ? '=' : '_', j ? steel : hose);
    g.put(anchor - r, j, '\\', silver);
    g.put(anchor + r, j, '/', silver);
  }
}

// Each plate turns about its own bearing. Coordinates for the optics use
// the same row offsets as the metal, including on the recoil frame.
function plate(g: Grid, rows: typeof full.body, x: number, y: number, slope: number, gleam: number, dead: boolean) {
  for (let j = max(0, -y); j < rows.length && j + y < g.rows; j++) {
    const { text, start } = rows[j];
    const left = x + round(j * slope);
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      const shine = abs(i + j * .46 - gleam) < 2;
      const color = i === start || i === text.length - 1 ? ice :
        ch === ':' ? hose : ch === '.' || ch === '#' ? steel :
        shine ? ice : ch === '|' || ch === '/' || ch === '\\' ? silver : '#90b6c6';
      g.put(left + i, y + j, ch, dead ? (ch === '#' ? shadow : hose) : color);
    }
  }
}

function optic(g: Grid, x: number, y: number, r: number, colors: string[], gaze: number, open: number, lip = g.rows - 1) {
  const w = round((r + .2) / g.aspect);
  const offset = round((w - 1) * gaze * .48);
  const pupil = floor(w * .26);
  const lid = round(r * open);
  for (let j = -r; j <= r && y + j <= lip; j++) {
    const span = max(1, round(w * sqrt(1 - (j / (r + .3)) ** 2)));
    for (let i = -span; i <= span; i++) {
      const dx = abs(i - offset);
      const px = x + i, py = y + j;
      if (abs(j) > lid || !lid) g.put(px, py, j === 0 ? '-' : ':', j === 0 ? silver : shadow);
      else if (j === 0 && dx <= pupil) g.put(px, py, '@', '#fffedd');
      else if (abs(j) === r) g.put(px, py, abs(i) === span ? '.' : '=', colors[1]);
      else if (abs(i) === span) g.put(px, py, !j ? '|' : i * j > 0 ? '/' : '\\', colors[1]);
      else if (j === 0 && dx === pupil + 1) g.put(px, py, i < offset ? '(' : ')', colors[2]);
      else if (abs(j) === 1 && dx <= pupil + 1) g.put(px, py, '=', colors[2]);
      else g.put(px, py, dx < w * .72 ? ':' : '.', colors[0]);
    }
  }
}

// The mounted and airborne core are one drawing. The spherical housing
// rolls around the red lens; the furnace lip occludes it from below.
export function core(g: Grid, x: number, y: number, r: number, roll: number, lip: number) {
  const w = round(r / g.aspect);
  const iris = max(1, round(r * .55));
  for (let j = -r; j <= r && y + j <= lip; j++) {
    const span = round(w * sqrt(1 - (j / (r + .3)) ** 2));
    for (let i = -span; i <= span; i++) {
      const rim = abs(i) === span || abs(j) === r;
      const band = abs(i / w - .16 * j / r - roll);
      if (rim) g.put(x + i, y + j, abs(j) === r ? '=' : i < 0 ? '(' : ')', j > 0 ? steel : ice);
      else if (band < .69) g.put(x + i, y + j, band > .56 ? '|' : ':', band > .56 ? silver : red[0]);
      else g.put(x + i, y + j, j < 0 ? '#' : '.', j < 0 ? silver : steel);
    }
  }
  optic(g, x + round(roll * w), y, iris, red, roll, 1, lip);
}

function discharge(g: Grid, x: number, y: number, span: number, t: number) {
  const frame = floor(t * 12);
  for (const side of sides) {
    let px = x, py = y;
    for (let i = 1; i <= 9; i++) {
      const nx = x + side * span * (i / 9 + .24 * (noise(i, frame) - .5));
      const ny = y * (1 - i / 9) + span * .2 * (noise(frame, i * side) - .5);
      g.line(px, py, nx, ny, (nx - px) * (ny - py) > 0 ? '\\' : '/', i % 3 ? blue[2] : ice);
      g.put(nx, ny, '*', ice);
      px = nx;
      py = ny;
    }
  }
}

export function glados(g: Grid, deck: number, t: number, age: number, overload: number) {
  const { cols, rows } = g;
  const close = t < closeUp;
  const room = close ? cols : cols * .45;
  const height = close ? rows * 1.65 : rows * .84;
  const rig = room >= full.width && height >= full.height ? full :
    room >= medium.width && height >= medium.height ? medium :
    room >= small.width && height >= small.height ? small : tiny;
  const { width, body, head, socket, eye, radius } = rig;
  const half = floor(width / 2);
  const anchor = close ? floor(cols / 2) : min(round(cols * .745), cols - ceil(width * .59));
  const top = min(round(rows * .305) - socket.y, max(1, deck - rig.height - 1));
  const pan = ease((t - .55) / 1.95);
  const kick = age < 0 ? 0 : sin(age * 6.9) * exp(-age * 1.23);
  const pull = ease((overload - .22) / 1.66);
  const drift = sin(t * 2.13 - 1.2) * (close ? 1 : .54) * ease(-age / .8);
  const sway = drift + kick * 1.6 + .38 * sin(3.2 * age) * ease(age / .8);
  const x = anchor + round(width * .071 * sway);
  const bob = round(radius * (.44 * sin(t * 2.75) * ease(-age / .9) - .9 * kick));
  const extension = round(radius * (.52 * sin(2.5 * t) * ease(abs(age) / .65) + .7 * kick) + rows * .13 * sin(pull * Math.PI));
  // On a shallow stage pan from the two cores down to the eye. In the
  // wide shot the piston takes up slack before the jaw can hit the deck.
  const framing = max(3, (rows - rig.height) * .5) + bob;
  const y = close
    ? round(framing + min(0, rows - rig.height - 3 - extension - framing) * pan)
    : min(top + bob, deck - rig.height - extension) - round(rows * pull);
  const tilt = .19 * sway + .34 * kick - .46 * pull;
  const left = x - half - round(socket.y * tilt);
  const neck = left + round((body.length - 1) * tilt);
  const pivot = y + body.length - 1;
  const look = close ? .79 - 1.7 * pan : -.72 + .28 * sin(3.1 * t) - .22 * ease(age);
  const pitch = .51 * look - .69 * kick + .17 * sin(4 * t) + .72 * pull;
  const jaw = pivot + extension;
  const eyeX = neck + eye.x + round(eye.y * pitch), eyeY = jaw + eye.y;
  const cx = x - half + socket.x, cy = y + socket.y;
  const gleam = width * (.52 + .48 * sin(t * 2));
  const dead = overload > .42;

  suspension(g, anchor, x, y, width, rig.height, sway);
  for (const side of sides) {
    const pin = neck + eye.x + side * width * .13;
    cable(g, x + side * half, cy, pin, jaw + head.length * .32, rig.height * (.27 + side * .04 * sway), hose);
  }
  const hinge = neck + eye.x - radius;
  for (let j = pivot - 2; j <= jaw + 2; j++) {
    const rib = (j - pivot) % 3 === 0;
    g.line(hinge - 2 * radius, j, hinge + 2 * radius, j, rib ? '=' : '|', dead ? shadow : rib ? steel : hose);
  }
  plate(g, body, left, y, tilt, gleam, dead);
  plate(g, head, neck, jaw, pitch, gleam, dead);
  if (age < 0) core(g, cx, cy, radius, .24 * look, g.rows - 1);
  else {
    const w = round(radius / g.aspect);
    for (let j = -radius; j <= radius; j++) {
      const r = round(w * sqrt(1 - (j / (radius + .3)) ** 2));
      g.line(cx - r, cy + j, cx + r, cy + j, abs(j) === radius ? '=' : ' ', hose);
      g.put(cx - r, cy + j, '(', steel);
      g.put(cx + r, cy + j, ')', steel);
    }
    g.write(cx - 1, cy, '[-]', hose);
    if (age < 1.9) {
      for (let i = 0; i < 9; i++) {
        const u = (age * 1.8 + noise(i, 16)) % 1;
        g.put(cx + w * (noise(i, 35) - .5) * u * 2, cy + radius * (1 + 4 * u * u), u < .3 ? '+' : '.', u < .6 ? amber[2] : red[1]);
      }
    }
  }
  const blink = 1 - ease(age / .18) + ease((age - .34) / .52);
  const lens = max(1, round(radius * .43));
  optic(g, left + rig.blue.x + round(rig.blue.y * tilt), y + rig.blue.y, lens, blue, close ? -look : look, dead ? 0 : blink);
  optic(g, eyeX, eyeY, lens, amber, look, blink * (1 - ease(overload / .48)));
  if (overload > .08 && overload < 1.33) discharge(g, eyeX, eyeY, width * .78, overload);

  // Once released, the origin belongs to the impact frame, not the recoil.
  return { x: anchor - half + socket.x, y: top + socket.y, r: radius };
}
