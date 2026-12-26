import { noise, type Grid } from '../world.ts';

const { abs, cos, floor, max, min, round, sin, sqrt } = Math;
const turn = Math.PI * 2;
const joint = '#20303c',
  rivet = '#39505c',
  pewter = '#617d8c',
  silver = '#acced9',
  porcelain = '#edffff',
  cream = '#fff3d4',
  butter = '#e8b994',
  cherry = '#ff334f',
  ruby = '#bd1739',
  ember = '#ff8137',
  honey = '#ffcf65';

// Scratched into the panelling, not a caption. The last word has been retraced.
const first = [
  '---- |  | ___    __   /\\   | / ___',
  '  |  |--| |_    /    /__\\  |<  |_',
  '  |  |  | |__   \\__ /    \\ | \\ |__',
];
const last = [
  '___  __      /\\     |   ___ ___',
  ' |  (__     /__\\    |    |  |_',
  '_|_ __)    /    \\   |__ _|_ |__',
];

function scratch(g: Grid, x: number, y: number, rows: string[]) {
  for (let j = 0; j < rows.length; j++) {
    const line = rows[j];
    for (let i = 0; i < line.length; i++) {
      if (line[i] === ' ') continue;
      const faint = noise(i, j) < 0.32;
      const ink = rows === last && i >= 19 ? (faint ? '#df6045' : '#ff8762') : faint ? '#bb987a' : '#f3d4ac';
      g.put(x + i, y + j, line[i], ink);
    }
  }
  if (rows === last) {
    g.write(x + 17, y + 3, "_,=------==--''", '#ce573d');
    g.write(x + 21, y + 3, '___..-', '#fa7651');
  }
}

function tallies(g: Grid, x: number, y: number, groups: number) {
  for (let i = 0; i < groups; i++, x += 7) {
    g.write(x, y, '|||/|', '#8d7866');
    g.write(x, y + 1, '||/||', '#927257');
    g.write(x, y + 2, '|/|||', '#725a49');
  }
}

function wall(g: Grid, horizon: number) {
  const pitch = max(8, round(g.rows / 4)),
    width = round(pitch / g.aspect);
  for (let x = floor(width / 3); x < g.cols; x += width) {
    g.line(x, 0, x, horizon, '|', joint);
    for (let y = pitch - 3; y < horizon; y += pitch) {
      g.put(x + 1, y - 1, 'o', rivet);
      g.put(x - 1, y + 1, 'o', rivet);
      if (noise(x, y) > 0.77) g.write(x + 3, y - 2, '//////', joint);
    }
    const foot = x + (x - g.cols / 2) * 0.22;
    g.line(x, horizon, foot, g.rows - 1, x < foot ? '\\' : '/', joint);
  }
  for (let y = pitch - 3; y < horizon; y += pitch) g.line(0, y, g.cols - 1, y, '-', joint);
  g.line(0, horizon, g.cols - 1, horizon, '=', rivet);
}

// The lab's serving lift exposes just the rows above the deck.
type CakeSurface = Pick<Grid, 'put' | 'write' | 'aspect'>;

function dish(g: CakeSurface, cx: number, cy: number, r: number, depth: number) {
  for (let x = -r; x <= r; x++) {
    const u = x / r,
      d = round(depth * sqrt(1 - u * u));
    for (let y = -d + 1; y < d; y++) {
      const inset = u * u + (y / depth) ** 2;
      g.put(cx + x, cy + y, inset > 0.55 ? '-' : ' ', inset > 0.7 ? pewter : rivet);
    }
    g.put(cx + x, cy - d, '_', pewter);
    g.put(cx + x, cy + d, d ? '=' : x < 0 ? '(' : ')', abs(u + 0.36) < 0.24 ? porcelain : silver);
    if (d) g.put(cx + x, cy + d + 1, d === depth ? '-' : '.', pewter);
  }
}

function stand(g: Grid, x: number, top: number, base: number, r: number) {
  dish(g, x, base, r, 1);
  for (let y = top; y < base; y++) {
    const u = (y - top) / (base - top);
    const w = 1 + round((u - 0.55) ** 4 * r * 7);
    g.line(x - w, y, x + w, y, ':', rivet);
    g.put(x - w, y, u < 0.4 ? '\\' : u > 0.75 ? '/' : '|', silver);
    g.put(x + w, y, u < 0.4 ? '/' : u > 0.75 ? '\\' : '|', pewter);
    g.put(x - w + 1, y, '|', porcelain);
  }
  g.write(x - 3, top + 2, '<=====>', pewter);
}

const chocolate = ['#69382f', '#874235', '#a95842', '#cb7750', '#ec9b67'];
const curls = '%@#&/X%$';

function shavings(g: CakeSurface, x: number, y: number, i: number, j: number, light: number) {
  const grain = noise(i, j);
  const tint = min(4, max(0, floor(grain * 3.3 + light)));
  g.put(x, y, curls[floor(grain * curls.length)], chocolate[tint]);
}

// The cut face and the wandering piece have the same sponge, two bands of
// whipped cream and pockets of sour cherries. Texture travels with the slice.
function filling(g: CakeSurface, x: number, y: number, i: number, row: number, h: number) {
  const band = row - (h < 5 ? floor(h / 2) : floor(h * (row < h / 2 ? 0.32 : 0.72)));
  if (band === 0 || (band === 1 && h >= 10)) {
    const fruit = (i + (row < h / 2 ? 2 : 0)) % 6;
    if (fruit === 1 || (fruit === 2 && h >= 8)) g.put(x, y, fruit === 1 ? '@' : 'o', band ? ruby : cherry);
    else g.put(x, y, i % 3 ? '=' : '~', band ? butter : cream);
  } else if (row === 0) g.put(x, y, '~', butter);
  else shavings(g, x, y, i, row, 0.8);
}

// One continuous strip of space: each row crosses the lower lip independently.
function through(y: number, seam: number, span: number) {
  return y < seam ? y : y - span;
}

function rosette(g: CakeSurface, x: number, y: number, size: number, seam = Infinity, span = 0) {
  if (size > 1) {
    g.put(x + 1, through(y - 2, seam, span), '/', '#b48c53');
    g.write(x - 2, through(y, seam, span), '(~*~)', cream);
    g.write(x - 1, through(y - 1, seam, span), '(@)', ruby);
    if (size > 2) {
      g.write(x - 3, through(y + 1, seam, span), '(_^*^_)', butter);
      g.write(x - 1, through(y + 1, seam, span), '^*^', cream);
    }
  } else g.write(x - 1, through(y, seam, span), '(*)', cream);
  g.put(x, through(y - 1, seam, span), '@', cherry);
}

function candle(g: CakeSurface, x: number, base: number, height: number, t: number) {
  const fire = max(2, round(height * 0.43)),
    wick = base - height + fire;
  const breath = sin(2.8 * t) * 0.65 + sin(4.1 * t) * 0.35;
  const lean = sin(t * 1.9) + 0.5 * sin(t * 3.6);
  const wide = height >= 8;
  for (let y = wick + 1; y <= base; y++) {
    const stripe = base - y;
    g.write(x - 1, y, wide ? '|/|' : '||', cream);
    if (wide) g.put(x - 1 + (stripe % 3), y, '/', cherry);
    else g.put(x - (stripe % 2), y, '/', cherry);
  }
  if (height >= 7) {
    for (let i = 0; i < 12; i++) {
      const a = (i * turn) / 12,
        d = 1.1 * fire + (i % 2) + breath * 0.5;
      g.put(x + (cos(a) * d) / g.aspect, wick - fire / 2 + sin(a) * d, i % 3 ? '.' : '+', '#a55932');
    }
  }
  const length = fire + (fire >= 4 && breath < -0.45 ? -1 : 0);
  for (let j = 0; j < length; j++) {
    const u = j / (length - 1);
    const dx = round(lean * u * u);
    const radius = round((0.31 * fire + breath * 0.3) * sqrt(1 - (1.45 * u - 0.45) ** 2));
    for (let i = -radius; i <= radius; i++) {
      const edge = abs(i) === radius;
      const glyph = !radius ? '^' : edge ? (i < 0 ? '(' : ')') : j ? '#' : 'o';
      g.put(x + dx + i, wick - j, glyph, edge ? (u > 0.75 ? honey : ember) : j ? honey : cream);
    }
  }
}

function gateau(g: CakeSurface, x: number, top: number, end: number, room: number, t: number, whole = false) {
  const height = end - top;
  const r = max(6, min(floor(room * 0.43), whole ? floor(height * 0.84) : height));
  const depth = max(1, round(r * (whole ? 0.14 : 0.19)));
  const h = max(4, min(round(r * 0.53), floor(height * 0.41)));
  const plate = r + max(1, round(r * 0.12));
  const foot = end - depth - 2;
  const cy = foot - h;
  dish(g, x, foot, plate, depth + 1);
  for (let i = -r; i <= r; i++) {
    const u = i / r,
      back = round(depth * sqrt(1 - u * u));
    // The missing wedge runs from the near rim to the far right of the cake.
    const cut = !whole && u > 0.14;
    const front = cut ? -round(back * 0.42 * u) : back;
    for (let j = -back; j < front; j++) {
      shavings(g, x + i, cy + j, i, j, 1.45 - abs(u + 0.15));
    }
    const drip = floor(noise(i, 96) ** 4 * h * 0.34);
    for (let j = 0; j < h; j++) {
      const y = cy + front + j;
      if (cut) filling(g, x + i, y, i, j, h);
      else if (whole && j === floor(h * 0.56)) filling(g, x + i, y, i + r, 1, 3);
      else if (j === 0) g.put(x + i, y, i % 3 ? '~' : 'v', '#e08a54');
      else if (j <= drip) g.put(x + i, y, j === drip ? 'U' : '|', '#864636');
      else if (j === h - 1) g.put(x + i, y, i % 2 ? 'o' : '@', '#b16342');
      else shavings(g, x + i, y, i, j, 0.9 - abs(u + 0.38) * 1.75);
    }
  }
  const size = r >= 27 ? 3 : r >= 15 ? 2 : 1;
  const ring = round(r * 0.81);
  const rise = max(1, round(depth * 0.77));
  rosette(g, x - round(ring * 0.61), cy - rise, size);
  rosette(g, x + round(ring * 0.52), cy - rise, size);
  rosette(g, x - ring, cy, size);
  rosette(g, x + ring, cy - 1, size);
  candle(g, x - round(r * 0.1), cy, cy - top, t);
  rosette(g, x - round(ring * 0.6), cy + rise, size);
  rosette(g, x, cy + rise + 1, size);
}

// The cake is glimpsed in a dark storeroom, not delivered to the player.
// The first extra wakes the nearest dark bay. Light more from the center out.
export function storeroom(g: Grid, seconds: number, extras: number) {
  const w = g.cols,
    h = g.rows,
    x = floor(w / 2);
  const base = h - max(1, round(h * 0.12));
  const room = min(round(w * 0.57), h * 2);
  const pitch = max(7, min(round(w * 0.12), round(h * 0.52)));
  const step = max(4, round(pitch * 0.53));
  const count = Math.ceil((w - room) / (2 * pitch));
  const t = min(seconds, 3.2);
  let n = 0,
    unlit = 0;
  for (let row = base - step; row >= 1; row -= step) {
    g.line(0, row + floor(step / 2), w - 1, row + floor(step / 2), '=', joint);
    for (let col = 0; col < count; col++) {
      for (const side of [-1, 1]) {
        const cx = x + side * (floor(room / 2) + 2 + floor(pitch * 0.26) + col * pitch);
        if (cx < 2 || cx >= w - 2) continue;
        const powered = n % 5 === 4 || n === 1;
        const on = powered ? t > 0.36 + noise(col, row) * 1.45 : unlit++ < extras;
        const r = floor((pitch - 2) / 2);
        for (let j = -floor(step * 0.34); j <= floor(step * 0.34); j++) {
          const extent = round(r * sqrt(1 - (j / (step * 0.4)) ** 2));
          g.line(cx - extent, row + j, cx + extent, row + j, j ? ':' : '-', j < 0 ? '#2c4150' : '#1c303d');
          g.put(cx - extent, row + j, '(', rivet);
          g.put(cx + extent, row + j, ')', rivet);
        }
        g.write(cx - 1, row, on ? '(*)' : '( )', on ? (powered ? honey : '#8af6c3') : pewter);
        if (on) g.put(cx, row, '@', powered ? cream : porcelain);
        n++;
      }
    }
  }
  const r = floor(room * 0.51);
  g.line(x - r, base, x + r, base, '=', silver);
  for (const side of [-1, 1])
    g.line(x + side * floor(r * 0.8), base + 1, x + side * floor(r * 0.8), h - 1, '|', pewter);
  gateau(g, x, max(1, base - 1 - round(min(h * 0.77, room * 0.69))), base - 1, room, t, true);
}

const cold = ['#145172', '#118dc6', '#19d5ff', '#b2ffff'];
const hot = ['#763722', '#d05821', '#ff962c', '#ffe6a1'];

function portal(g: Grid, x: number, y: number, r: number, depth: number, cool: boolean, t: number) {
  const ink = cool ? cold : hot;
  for (let i = -r; i <= r; i++) {
    const u = i / r,
      curve = sqrt(1 - u * u);
    const lip = round(depth * curve);
    // Shallow edge-on arcs at top and bottom, thick foreshortened ends.
    for (let j = -lip - 1; j <= lip + 1; j++) {
      const v = j / depth,
        d = u * u + v * v;
      const rim = abs(j) === lip || (d > 0.84 && abs(j) < lip);
      if (rim) {
        const glint = sin(4 * u + (j < 0 ? t : -t) * 1.7);
        const stroke = abs(u) > 0.85 ? '@' : abs(u) > 0.57 ? '#' : '=';
        g.put(x + i, y + j, stroke, ink[glint > 0.46 ? 3 : 2]);
      } else if (abs(j) > lip) {
        if (i % 3) g.put(x + i, y + j, lip === depth ? '-' : '.', ink[0]);
      } else if (d > 0.54) {
        g.put(x + i, y + j, d > 0.7 ? '+' : ':', ink[d > 0.7 ? 1 : 0]);
      } else g.put(x + i, y + j, ' ', joint);
    }
  }
  for (let i = 0; i < 9; i++) {
    const a = (i * turn) / 9 + (cool ? t : -t) * 0.54;
    const reach = 1.3 + 1.2 * sin(i + t);
    g.put(x + (r + reach * 2) * cos(a), y + (depth + reach) * sin(a), i % 3 ? '.' : '*', ink[1]);
  }
}

function serving(g: Grid, x: number, upper: number, lower: number, r: number, t: number) {
  const span = lower - upper;
  const phase = (0.43 + t / 4.8) % 1;
  // Keep the same velocity on both sides of the seam. Linger in free fall.
  const fall = phase + sin(turn * phase) * 0.075;
  const w = max(3, min(round(0.58 * r), floor(span * 0.78)));
  const size = w >= 8 && span >= 13 ? 2 : 1;
  const depth = max(1, round(w * 0.2));
  const h = max(3, min(round(w * 0.69), round(span * 0.72) - depth - size));
  const height = h + depth + size;
  const start = upper + ((round(fall * span - height / 2) + span) % span);
  const cx = x + round(sin(t * 1.7) * w * 0.08);
  for (let i = -w; i <= w; i++) {
    const u = (i + w) / (2 * w);
    const back = round(depth * abs(u - 0.78));
    const front = depth - round(depth * max(0, u - 0.8) * 2.5);
    for (let j = back; j < front + h; j++) {
      const y = through(start + size + j, lower, span);
      if (j < front || u > 0.82) shavings(g, cx + i, y, i, j, j < front ? 1.45 : 0.45);
      else filling(g, cx + i, y, i + w, j - front, h);
    }
  }
  rosette(g, cx + round(w * 0.46), start + size, size, lower, span);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? -1 : 1;
    const y = upper + (round(fall * span + i * 1.7 + span - height * 0.8) % span);
    g.put(cx + side * (w + 1 + (i % 3)), y, i % 3 ? '.' : '*', chocolate[(i % 3) + 1]);
  }
  // The fork lunges just *after* the last bite has dropped out of reach.
  if (span >= 12 && r >= 11) {
    const lunge = ((1 + cos(turn * (phase - 0.12))) / 2) ** 4;
    const tip = x + w + 2 - round(lunge * (w + 1));
    const y = lower - max(4, round(span * 0.39));
    g.line(tip + 5, y, g.cols - 1, y, '=', pewter);
    g.write(tip, y - 1, '----.', silver);
    g.write(tip, y, '----)===', porcelain);
    g.write(tip, y + 1, "----'", silver);
  }
}

export function cakeLoop(g: Grid, t: number): void {
  const { cols: w, rows: h } = g;
  const wide = w >= 128 && w >= h * 4.3;
  const stacked = w < h * 1.44 && h >= 44;
  const horizon = h - max(4, round(h * 0.18));
  wall(g, horizon);

  let top = 0;
  if (wide) {
    const x = round(w * 0.145),
      y = floor((h - 9) / 2);
    scratch(g, x - 17, y, first);
    scratch(g, x - 14, y + 4, last);
    tallies(g, x - 14, y + 9, 3);
    if (y >= 6) tallies(g, x - 17, y - 5, 2);
  } else if (w >= 76 && h >= 24) {
    scratch(g, floor(w / 2) - 34, 1, first);
    scratch(g, floor(w / 2) + 3, 1, last);
    top = 6;
  } else if (w >= 40 && h >= 32) {
    scratch(g, floor(w / 2) - 19, 1, first);
    scratch(g, floor(w / 2) - 13, 5, last);
    top = 10;
  } else {
    g.write(round(w * 0.27) - 8, 0, 'THE CAKE IS A LIE', '#ffad85');
    top = 2;
  }

  const room = round(w * (wide ? 0.39 : stacked ? 0.72 : 0.55));
  const cake = wide ? round(w * 0.47) : floor(room / 2);
  const end = stacked ? round(h * 0.55) : min(h - 1, top + round(room * 0.71));
  if (h - end >= 5) stand(g, cake, end, h - 3, round(room * 0.22));
  if (stacked) tallies(g, round(w * 0.74), top + 4, 2);
  gateau(g, cake, top, end, room, t);

  const x = round(w * (wide ? 0.83 : stacked ? 0.71 : 0.745));
  const r = max(5, min(round(w * (wide ? 0.13 : stacked ? 0.21 : 0.17)), round(h * 0.86)));
  const start = stacked ? end + 1 : top;
  const depth = max(1, min(round(r * 0.23), floor((h - start) * 0.14)));
  const plate = max(1, round(r * 0.105));
  const upper = start + depth + (h >= 22 ? 1 : 0);
  const lower = h - plate - depth - 3;
  dish(g, x, h - plate - 2, round(r * 1.14), plate);
  portal(g, x, upper, r, depth, false, t);
  portal(g, x, lower, r, depth, true, t);
  serving(g, x, upper, lower, r, t);
}
