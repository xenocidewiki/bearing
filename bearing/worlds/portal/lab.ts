import { noise, type Grid, type Site } from '../world.ts';

const { abs, ceil, floor, max, min, round, sin, sqrt } = Math;
const sides = [-1, 1];
const seam = '#213b49',
  strut = '#416170',
  steel = '#7799a6',
  ceramic = '#cce7ef',
  white = '#efffff',
  blue = '#48d9ff',
  orange = '#ff994e',
  gold = '#ffcf76',
  sun = '#fff3bf',
  moss = '#24594c',
  jade = '#449775',
  leaf = '#79cd89',
  mint = '#a1efb0';

// The hinge passes across each tile in turn. The frame and the nameplate stay put.
function counter(g: Grid, x: number, y: number, from: string, to: string, age: number) {
  g.write(x - 11, y - 2, '.====== L O O P ======.', ceramic);
  g.write(x - 11, y - 1, '|.---.---.---.---.---.|', strut);
  g.write(x - 11, y, 'O|   |   |   |   |   |O', steel);
  g.write(x - 11, y + 1, "|'---'---'---'---'---'|", strut);
  g.write(x - 11, y + 2, "'====================='", steel);
  for (let i = 0; i < 5; i++) {
    const cx = x + 4 * (i - 2);
    const a = age - i * 0.075;
    if (a >= 0 && a < 0.16) {
      g.write(cx - 1, y, '===', gold);
      g.put(cx, y + (a < 0.08 ? -1 : 1), a < 0.08 ? from[i] : to[i], steel);
    } else g.put(cx, y, a < 0 ? from[i] : to[i], sun);
  }
}

function aperture(g: Grid, x: number, y: number, rx: number, ry: number, cool: boolean, t: number) {
  const rim = cool ? blue : orange;
  const glow = cool ? '#126286' : '#924b32';
  for (let i = -rx; i <= rx; i++) {
    const dy = round(ry * sqrt(1 - (i / rx) ** 2));
    if (dy) g.line(x + i, y - dy + 1, x + i, y + dy - 1, ' ', seam);
    for (const side of sides) {
      const cy = y + dy * side;
      const edge = !dy ? (i < 0 ? '(' : ')') : dy === ry ? '=' : i * side > 0 ? '/' : '\\';
      const shine = sin(i * 0.32 + side * t * 1.4) > 0.88;
      g.put(x + i, cy + side, dy === ry ? '-' : '.', glow);
      g.put(x + i, cy, edge, shine ? (cool ? white : sun) : rim);
    }
  }
}

// Clip the parcel one row at a time, so its leading face can leave a portal
// while the other half of the same parcel is still falling into the floor.
function parcel(g: Grid, x: number, y: number, r: number, top: number, bottom: number) {
  const dx = round((r + 0.5) / g.aspect);
  for (let i = max(-r, top - y); i <= min(r, bottom - y); i++) {
    const edge = abs(i) === r;
    g.line(x - dx, y + i, x + dx, y + i, edge ? '=' : ' ', i < 0 ? white : ceramic);
    for (const side of sides) {
      g.put(x + side * dx, y + i, edge ? '#' : '|', ceramic);
      if (abs(i) === r - 1) g.put(x + side * (dx - 1), y + i, side * i > 0 ? '/' : '\\', steel);
    }
    if (edge) g.write(x - 1, y + i, '[=]', gold);
    if (!i) g.write(x - 1, y, '(*)', gold);
  }
}

function panels(g: Grid, h: number) {
  const pitch = round(6 / g.aspect);
  for (let y = 0; y < h; y += 6) {
    g.line(0, y, g.cols - 1, y, '-', seam);
    for (let x = 2; x < g.cols; x += pitch) {
      g.put(x, y, '+', strut);
      if (y + 1 < h) g.line(x, y + 1, x, min(y + 5, h - 1), '|', seam);
      if (y + 3 < h && noise(x, y) > 0.81) {
        g.write(x + 2, y + 2, '//////', seam);
        g.write(x + 2, y + 3, '------', seam);
      }
    }
  }
}

export function jam(g: Grid, t: number) {
  const h = g.rows - 2;
  const stacked = h > g.cols * 0.51;
  const x = round(g.cols * (stacked ? 0.5 : 0.33));
  const height = h - (stacked ? 8 : 0);
  const ry = max(1, min(4, round(height * 0.07)));
  const rx = min(round(g.cols * 0.19), round((7 * ry) / g.aspect));
  const top = h - height + ry + 1;
  const bottom = h - ry - 2;
  const bx = stacked ? x : round(g.cols * 0.755);
  const by = stacked ? 3 : floor(h * 0.44);
  panels(g, h);
  for (const side of sides) {
    const rail = x + side * (rx + 2);
    g.line(rail, top, rail, bottom, ':', strut);
    for (let y = top; y <= bottom; y += 4) g.put(rail, y, 'v', steel);
    g.write(rail - 1, top, '[=]', blue);
    g.write(rail - 1, bottom, '[=]', orange);
    g.line(bx + side * 8, 0, bx + side * 8, by - 2, '|', steel);
  }
  aperture(g, x, top, rx, ry, true, t);
  aperture(g, x, bottom, rx, ry, false, t);
  const laps = 0.46 + t / 1.33;
  const span = bottom - top;
  const y = top + floor(span * (laps % 1));
  const r = min(5, max(2, round(height * 0.111)));
  for (let i = 1; i <= r; i++) {
    const trail = top + ((y - r - i - top + span) % span);
    g.write(x - 2, trail, '|   |', i === 1 ? steel : strut, true);
  }
  parcel(g, x, y, r, top, bottom - 1);
  if (y + r >= bottom) parcel(g, x, y - span, r, top, bottom - 1);
  if (y - r < top) parcel(g, x, y + span, r, top, bottom - 1);
  if (laps < 2) counter(g, bx, by, 'ONCE.', 'TWICE', (laps - 1) * 1.33);
  else counter(g, bx, by, 'TWICE', 'AGAIN', (laps - 2) * 1.33);
}

function sky(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const cx = round(w * 0.72);
  const cy = round(h * 0.215);
  const r = min(h * 0.105, w * aspect * 0.086);
  for (let y = 0; y < h * 0.69; y++) {
    const dy = (y - cy) / r;
    for (let x = 0; x < w; x++) {
      const dx = ((x - cx) * aspect) / r;
      const d = dx * dx + dy * dy;
      const n = noise(x, y);
      if (d <= 1) {
        if ((dx - 0.48) ** 2 + (dy + 0.29) ** 2 < 0.84) continue;
        const edge = abs(dy) > 0.77 ? '-' : dx * dy > 0 ? '/' : '\\';
        g.put(x, y, d > 0.81 ? edge : n < 0.72 ? '#' : '@', white);
      } else if (d < 4 && n > (d - 1) * 0.33) {
        g.put(x, y, d < 1.6 ? ':' : '.', '#345074');
      } else if (n > 0.959) {
        const glint = sin(t * 0.7 + 82 * x + y);
        g.put(x, y, n > 0.996 ? '+' : '.', glint > 0.76 ? ceramic : glint < -0.75 ? strut : steel);
      }
    }
  }
  for (let i = 0; i < w / 19; i++) {
    const x = (noise(i, 73) * (w + 20) + t * 0.58) % (w + 20);
    const y = (0.27 + noise(i, 49) * 0.25) * h;
    g.write(x - 19, y, i % 2 ? '.__..---____...' : '--..____..--', seam);
  }
}

function plant(g: Grid, x: number, soil: number, height: number, t: number, bloom: boolean) {
  const sway = sin(x * 3 + t * 0.61) * min(1.4, height * 0.1);
  const width = min(6, floor(height * 0.55));
  for (let i = 0; i < height; i++) {
    const cx = x + round((sway * i) / height);
    g.put(cx, soil - i, '|', jade);
    if (i % 2 || i >= height - 2) continue;
    for (const side of sides) {
      const reach = min(width, height - i - 1);
      for (let j = 1; j <= reach; j++) {
        const rise = ceil((j + (side > 0 ? 1 : 0)) / 3);
        const edge = j === reach;
        g.put(cx + side * j, soil - i - rise, edge ? (side < 0 ? '(' : ')') : '_', i ? leaf : jade);
        g.put(cx + side * j, soil - i - rise + 1, side < 0 ? '\\' : '/', i ? jade : moss);
      }
    }
  }
  const tip = x + round(sway);
  if (!bloom) g.write(tip - 1, soil - height, '\\|/', mint);
  else if (height < 5) g.put(tip, soil - height, '*', gold);
  else {
    g.write(tip - 2, soil - height - 1, '(_|_)', gold);
    g.write(tip - 2, soil - height, '(_@_)', sun);
    g.write(tip - 1, soil - height + 1, '(_)', orange);
  }
}

function border(g: Grid, t: number, y: number, depth: number) {
  for (let x = 1; x < g.cols; x += 5) {
    const n = noise(x, 12);
    plant(g, x, y, max(2, round(depth * (0.42 + n * 0.58))), t, noise(x, 8) > 0.65);
  }
}

// Across the roof, only a few labs still have their bench lights on.
function skyline(g: Grid, base: number) {
  const pitch = round(7 / g.aspect);
  for (let x = -2; x < g.cols; x += pitch) {
    const roof = base - round(g.rows * (0.1 + noise(x, 27) * 0.26));
    const far = noise(x, 33) > 0.56;
    const edge = far ? seam : strut;
    g.line(x, roof, x + pitch - 2, roof, '=', edge);
    if (noise(x, 5) > 0.52) {
      g.write(x + 2, roof - 1, '.-|-..', edge);
      g.put(x + 4, roof - 2, '!', steel);
      g.put(x + 4, roof - 3, '.', orange);
    } else g.write(x + 2, roof - 1, '[////]', edge);
    for (let y = roof + 1; y <= base; y++) {
      g.put(x, y, '|', edge);
      g.put(x + pitch - 2, y, '|', edge);
      for (let i = 2; i < pitch - 3; i++) {
        const light = noise(x + floor(i / 3), y);
        const lit = (y - roof) % 2 && i % 3 && light > 0.58;
        g.put(x + i, y, lit ? '#' : ' ', lit && far ? '#8a735e' : light > 0.92 ? ceramic : gold);
      }
    }
  }
}

export function afterHours(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const roof = round(h * 0.76);
  const x = floor(w * 0.42);
  const r = max(2, min(5, round(h * 0.081)));
  sky(g, t);
  skyline(g, roof);
  g.line(0, roof - 2, w - 1, roof - 2, '_', steel);
  for (let i = 1; i < w; i += 12) g.write(i, roof - 1, '||', steel);
  g.line(0, roof, w - 1, roof, '=', ceramic);
  g.line(0, roof + 1, w - 1, roof + 1, ':', strut);
  border(g, t, roof - 1, round(h * 0.25));
  for (const side of sides) {
    plant(g, x + side * r * 3, roof, round(h * 0.24), t, false);
    plant(g, x + side * r * 1.5, roof - r, round(h * 0.29), t, true);
  }
  plant(g, x, roof - r * 2, round(h * 0.3), t, true);
  parcel(g, x, roof - r, r, 0, roof);
  border(g, t, h - 1, max(2, h - roof - 3));
  for (let i = 0; i < w / 7; i++) {
    const p = (noise(i, 57) + t * 0.032) % 1;
    const light = p < 0.15 || p > 0.84 ? jade : sin(t + i) > 0.56 ? sun : mint;
    const cx = noise(i, 44) * w + 3 * sin(0.44 * t + i);
    g.put(cx, (0.82 - p * 0.59) * h, i % 3 ? '.' : '*', light);
  }
}

export function labMap(g: Grid, sites: readonly Site[]) {
  panels(g, g.rows);
  for (let y = 4; y < g.rows; y += 18) {
    g.line(0, y, g.cols - 1, y, '=', strut);
    for (let x = (y * 3) % 29; x < g.cols; x += 29) g.write(x, y, '[::=::]', steel);
  }
  for (const site of sites) {
    const { x, y, active, main, selected, done, total } = site;
    const face = selected ? white : steel;
    g.write(x - 6, y - 3, '.-----------.', selected ? blue : '#277ca7');
    g.write(x - 7, y - 2, '(...._____....)', selected ? blue : '#277ca7');
    g.write(x - 8, y - 1, '|    .=====.    |', face);
    g.write(x - 8, y, ':    | (*) |    :', face);
    g.write(x - 8, y + 1, "v    '====='    v", face);
    g.write(x - 8, y + 2, '(----._____.----)', selected ? orange : '#ae6947');
    g.put(x, y, '*', active ? mint : gold);
    if (main) g.put(x, y - 3, '*', gold);
    if (active) {
      g.write(x + 9, y - 4, '|>>', mint);
      g.put(x + 9, y - 3, '|', mint);
    }
    if (selected) {
      g.write(x - 12, y, '>>', white);
      g.write(x + 11, y, '<<', white);
    }
    if (!total) continue;
    const count = min(9, total);
    const lit = done === total ? count : min(count - 1, ceil((done * count) / total));
    const left = x - floor(count / 2);
    g.put(left - 1, y + 3, '[', steel);
    for (let i = 0; i < count; i++) g.put(left + i, y + 3, i < lit ? '#' : '.', i < lit ? mint : steel);
    g.put(left + count, y + 3, ']', steel);
  }
}
