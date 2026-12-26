import { noise, type Grid, type Scene, type World } from '../world.ts';

const { abs, ceil, cos, floor, max, min, round, sin, sqrt } = Math;
const ink = '#070e14',
  seam = '#18303c',
  steel = '#365664',
  slate = '#568091',
  glass = '#89afbd',
  ice = '#c2dbe2',
  white = '#f1fcff',
  blue = '#48d9ff',
  amber = '#ff994e',
  mint = '#a1efb0',
  sun = '#ffdc7a';

function unit(x: number) {
  return max(0, min(1, x));
}

function label(g: Grid, x: number, y: number, text: string, color: string) {
  g.write(x - floor(text.length / 2), y, text, color);
}

// A bolted cassette per letter. The old face folds up into the hinge before
// the new face drops. Index the flaps by flight, not by the number of draws.
function indicator(g: Grid, text: string, previous: string, age: number) {
  const mid = floor(g.cols / 2);
  const pitch = g.cols >= 134 ? 6 : g.cols >= 88 ? 4 : 2;
  const x = mid - 4 * pitch;
  const y = g.rows >= 40 ? 3 : g.rows >= 31 ? 2 : 1;
  const h = g.rows >= 40 ? 6 : g.rows >= 31 ? 4 : 2;
  for (let side = -1; side <= 1; side += 2) {
    const post = mid + side * (4 * pitch - 3);
    g.line(post, 0, post, y, '|', glass);
    g.line(post + side, 0, post + side, y, ':', steel);
    g.line(post + 5 * side, y + 1, post + 5 * side, y + h - 1, '#', slate);
  }
  for (let j = 0; j <= h; j++) {
    const frame = j === 0 || j === h;
    g.line(x - 1, y + j, mid * 2 - x + 1, y + j, frame ? '=' : ' ', steel);
  }
  label(g, mid, y, '[ TEST ]', ice);
  const cy = y + h / 2;
  for (let i = 0; i < 8; i++) {
    const left = x + i * pitch;
    const c = left + pitch / 2;
    const turn = age - i * 0.056;
    const moving = previous[i] !== text[i] && turn >= 0 && turn < 0.24;
    g.line(left, y + 1, left, y + h - 1, '|', slate);
    if (h > 2 && pitch > 2) {
      g.line(left + 1, y + 1, left + pitch - 1, y + 1, '_', glass);
      g.line(left + 1, y + h - 1, left + pitch - 1, y + h - 1, '-', steel);
    }
    if (pitch === 6) {
      g.put(left + 1, cy, '-', slate);
      g.put(left + pitch - 1, cy, '-', slate);
    }
    if (moving) g.line(left + 1, cy, left + pitch - 1, cy, turn < 0.12 ? '=' : '_', ice);
    else g.put(c, cy, turn < 0 ? previous[i] : text[i], sun);
  }
  g.line(mid * 2 - x, y + 1, mid * 2 - x, y + h - 1, '|', slate);
}

// The carrying rail is a calendar cue only. The little inspection carriage
// never powers a room, and disappears with the clock.
function shell(g: Grid, deck: number, base: number, s: Scene, focus: boolean) {
  const w = g.cols;
  const corner = round(w * 0.63);
  const light = s.dayProgress === undefined ? ice : abs(s.dayProgress - 0.5) > 0.35 ? sun : white;
  const tile = max(6, round(deck / 3));
  const span = round((tile * 1.35) / g.aspect);
  // Porcelain seams run out to the corner, then recede along the side wall.
  for (let y = deck; y > 1; y -= tile) {
    g.line(0, y, corner, y, y === deck ? '_' : '-', y === deck ? steel : seam);
    g.line(corner, y, w - 1, y + (base - deck) * ((2 * y) / deck - 1), '-', seam);
    for (let x = corner; x >= 0; x -= span) {
      g.line(x, max(1, y - tile + 1), x, y - 1, ':', seam);
      g.put(x, y, '+', steel);
      if (y === deck) g.line(x, y + 1, x + (x - corner / 2) * 0.42, base, x < corner / 2 ? '/' : '\\', seam);
    }
  }
  g.line(corner, 1, corner, deck, '|', steel);
  g.line(0, 0, w - 1, 0, '=', steel);
  for (let side = 0; side < 2; side++) {
    const x = side ? w - 2 : 1;
    g.line(x, 1, x, side ? base : deck, '|', steel);
    const edge = side ? corner + 4 : 4;
    g.line(edge, 1, edge + round(w * 0.08), 1, '=', light);
    g.line(edge, 2, edge + round(w * 0.08), 2, "'", focus ? blue : steel);
  }
  if (s.passage && s.passage.kind !== 'off') label(g, 3 + (w - 7) * s.through, 0, 'o[#]o', amber);
}

// A cut through the supply gallery. Each arch serves a step; long lists
// share arches, with the length of powered conduit showing partial banks.
function gallery(g: Grid, top: number, s: Scene) {
  const count = max(1, s.steps);
  const bays = max(1, min(count, floor(g.cols / 10)));
  const base = g.rows - 1;
  const width = g.cols / bays;
  g.line(0, top, g.cols - 1, top, '=', slate);
  for (let i = 0; i < bays; i++) {
    const left = floor(i * width);
    const right = floor((i + 1) * width) - 1;
    const x = floor((left + right) / 2);
    const first = floor((i * count) / bays);
    const last = floor(((i + 1) * count) / bays);
    const active = s.step >= first && s.step < last;
    const lit = s.done >= last;
    const power = lit ? mint : active && !s.parked ? ice : steel;
    const arch = min(floor(width * 0.36), max(3, base - top + 1));
    g.line(left, top + 1, left, base, '|', slate);
    g.line(left + 1, top, right, top, '-', steel);
    if (s.done > first) {
      const amount = unit((s.done - first) / (last - first));
      g.line(left + 1, top, left + ceil((right - left) * amount), top, '=', mint);
    }
    g.line(x - arch, top + 1, x - arch, base, '|', power);
    g.line(x + arch, top + 1, x + arch, base, '|', power);
    if (base - top >= 3) {
      g.line(x - arch + 1, top + 1, x + arch - 1, top + 1, '_', power);
      g.line(x - arch + 1, top + 2, x - arch + 1, base, ':', steel);
      g.line(x + arch - 1, top + 2, x + arch - 1, base, ':', steel);
      g.line(left + 1, base, right, base, '_', steel);
    }
    const center = top + ceil((base - top) / 2);
    for (let side = -1; side <= 1; side += 2) {
      const inlet = x + side * (arch + 1);
      const span = side === -1 ? inlet - left : right - inlet;
      if (span < 2) continue;
      const stop = inlet + side * (span - 1);
      g.line(inlet, center, stop, center, '=', lit ? '#54c591' : steel);
      for (let k = 2; k < span; k += 12) {
        const post = inlet + side * k;
        g.put(post, center, '#', power);
        if (base - top >= 4 && k + 4 < span) {
          g.line(post, top + 1, post + side * 4, center - 1, side > 0 ? '\\' : '/', steel);
          g.line(post, base - 1, post + side * 4, center + 1, side > 0 ? '/' : '\\', steel);
        }
      }
    }
    label(g, x, center, lit ? '[#]' : active ? '[o]' : '[-]', power);
    if (active) g.put(x, top, 'v', amber);
  }
  for (let i = 0; i < s.todayDone && 3 * i + 2 < g.cols; i++) g.put(3 * i + 2, base, '*', mint);
}

const cold = ['#103052', '#155eb2', '#079af9', '#37dfff', '#b2faff'];
const hot = ['#522313', '#ac3c0e', '#ff690a', '#ffa12b', '#ffe490'];

// Cut a hole in the tiles. Inside, the smaller, foreshortened far lip and
// converging seams belong to the other wall, not the one carrying this rim.
export function aperture(
  g: Grid,
  x: number,
  y: number,
  rx: number,
  ry: number,
  wall: boolean,
  orange: boolean,
  t: number,
  wake: number,
) {
  const colors = orange ? hot : cold;
  const far = orange ? cold : hot;
  const shear = wall ? 0.32 : -0.78;
  const spin = t * (orange ? -1.9 : 1.9);
  const a = cos(spin);
  const b = sin(spin);
  const extent = rx + 4;
  for (let j = -ry - 2; j <= ry + 2; j++) {
    const v = j / ry;
    const shift = shear * j;
    const left = round(shift) - extent;
    const right = round(shift) + extent;
    for (let i = left; i <= right; i++) {
      const u = (i - shift) / rx;
      const q = u * u + v * v;
      // Convert implicit distance to screen rows along the ellipse normal.
      // A constant normalized width would leave gaps at the narrow ends.
      const nx = u / (rx * g.aspect);
      const ny = v / ry - (shear * u) / rx;
      const d = q ? (q - sqrt(q)) / sqrt(nx * nx + ny * ny) : -ry;
      const px = x + i;
      const py = y + j;
      if (d > 2) continue;
      if (d < -1.2) {
        let glyph = ' ';
        let color = ink;
        const dx = wall ? u / 0.67 : (u - 0.27) / 0.22;
        const dy = wall ? (v - 0.32) / 0.19 : v / 0.72;
        const rim = abs(dx * dx + dy * dy - 1);
        if (rim < (wall ? 0.68 : 0.58)) {
          glyph = wall ? '=' : abs(dy) > 0.75 ? '-' : dx < 0 ? '(' : ')';
          color = far[2];
        } else if (abs(v - (wall ? 0.05 : 0.36)) < 0.5 / ry) {
          glyph = '-';
          color = steel;
        } else if (abs(abs(u) - (wall ? 0.5 : 0.66) + v * 0.24) < 0.6 / rx) {
          glyph = i < 0 ? '\\' : '/';
          color = slate;
        } else if (d > -2.1) {
          glyph = '.';
          color = colors[1];
        }
        g.put(px, py, glyph, color);
        continue;
      }
      const distance = abs(d);
      const flash = abs(u * a + v * b);
      const side = abs(nx) > abs(ny);
      if (distance <= 0.58) {
        const peak = flash > 0.93 - wake * 0.22;
        g.put(px, py, peak ? '@' : '#', peak ? colors[4] : colors[3]);
      } else if (distance <= 1.22) {
        g.put(px, py, side ? (u < 0 ? '(' : ')') : '=', colors[flash > 0.8 ? 3 : 2]);
      } else {
        g.put(px, py, side ? ':' : d > 1.68 ? '.' : '-', colors[d > 1.68 ? 0 : 1]);
      }
    }
  }
  // Loose incandescent fragments travel around the rim, then fly off
  // along the new axis as the payload passes.
  for (let k = 0; k < 16; k++) {
    const angle = k * 2.4 + spin * 0.53;
    const f = (t * 1.8 + noise(k, 37)) % 1;
    const h = 1.3 + f * (1.4 + 2 * wake);
    const dy = sin(angle) * (ry + h);
    const dx = cos(angle) * (rx + h / g.aspect) + dy * shear;
    g.put(
      x + dx - (wall ? f * wake * rx : 0),
      y + dy - (wall ? 0 : f * wake * ry),
      f < 0.24 ? '*' : '.',
      colors[f < 0.4 ? 3 : 2],
    );
  }
}

// The gold seal is visible on both faces. Clip every mark, including
// corners and hinges, to the entry row or the exit column.
export function parcel(
  g: Grid,
  cx: number,
  cy: number,
  r: number,
  h: number,
  bottom: number,
  right = g.cols - 1,
) {
  const x = round(cx);
  const y = round(cy);
  const badge = h > 2 ? 2 : 1;
  for (let j = -h; j <= h && y + j <= bottom; j++) {
    for (let i = -r; i <= r && x + i <= right; i++) {
      const u = abs(i);
      const v = abs(j);
      const edge = u === r || v === h;
      const corner = u >= r - 1 && v >= h - 1;
      let glyph = ' ';
      let color = ink;
      if (corner) {
        glyph = edge ? '#' : i * j > 0 ? '\\' : '/';
        color = edge ? white : slate;
      } else if (edge) {
        glyph = u === r ? '|' : '=';
        color = ice;
      } else if (j === 0 && u <= badge) {
        glyph = u === badge ? (i < 0 ? '(' : ')') : !i ? '*' : '-';
        color = !i ? white : sun;
      } else if (v === 1 && u < badge) {
        glyph = j < 0 ? '_' : '-';
        color = sun;
      } else if (!i || !j) {
        glyph = i ? '-' : ':';
        color = slate;
      } else if (u === r - 1) {
        glyph = ':';
        color = steel;
      }
      g.put(x + i, y + j, glyph, color);
    }
  }
}

// The ceiling jaws meet the parcel on the descending leg and lift it
// back to the drop height. Nothing under the box obscures the floor.
export function grabber(g: Grid, x: number, top: number, r: number, h: number, grip: number) {
  const bar = round(top - 1);
  const jaw = r + 1 + round(3 * (1 - grip));
  for (let side = -1; side <= 1; side += 2) {
    const cable = x + side * (r - 1);
    const tip = x + side * jaw;
    if (bar > 1) g.line(cable, 1, cable, bar, '|', slate);
    g.put(cable, 1, 'O', glass);
    if (grip > 0) {
      const end = bar + round(grip * (h + 1));
      g.line(tip, bar, tip, end, '|', glass);
      g.put(tip, end, side < 0 ? '[' : ']', grip === 1 ? sun : ice);
    }
  }
  g.line(x - jaw, bar, x + jaw, bar, '=', slate);
  label(g, x, bar, '[#]', grip === 1 ? mint : glass);
}

// Horizontal at the wall, then curve down to the catch. A tall viewport
// gives the hoist a longer cable, not the launch a steeper angle.
function flightY(wall: number, landing: number, u: number) {
  return wall + u * u * (landing - wall);
}

function facility(g: Grid, s: Scene) {
  const w = g.cols;
  const h = g.rows;
  const entry = round(w * 0.23);
  const exit = round(w * 0.82);
  const galleryTop = h - max(3, round(h * 0.145));
  const ry = max(2, min(round(h * 0.135), floor(w * 0.056)));
  const rx = max(4, min(round(w * 0.19), ry * 7));
  const plane = galleryTop - ry - 2;
  const wall = round((galleryTop - 1) * 0.46);
  const tall = max(2, min(wall - 2, round(w * 0.15)));
  const wide = max(2, min(round(w * 0.115), round(tall * 1.2)));
  const half = max(1, min(round(h * 0.1), floor(w * 0.04), 5));
  const r = round((half + 0.5) / g.aspect - 0.5);
  const held = s.parked || s.phase === 'paused' || s.phase === 'break';
  const focus = !held && s.phase === 'focus';
  const victory = s.time - s.victory;
  const powered = !held && victory >= 0 && victory < 2.6;
  const t = held ? 0 : s.time;

  // Use box heights as the common unit. The free fall accelerates to
  // exactly the rate at which the left edge comes out of the wall.
  const release = half + 3;
  const drop = max(1, plane - release - half - 0.5);
  const size = half * 2 + 1;
  const start = exit - r - 0.5;
  const reach = (start - entry) * g.aspect;
  const landing = max(wall + 1, release, min(plane - half - 1, wall + reach * 0.34));
  const run = ((start - entry) * size) / (2 * r + 1);
  const speed = (2 * drop + size + run) / 5.6;
  const air = run / speed;
  const letGo = air + 1.8;
  const fall = (2 * drop) / speed;
  const contact = letGo + fall;
  const period = contact + size / speed;
  const clock = held ? letGo - 0.1 : (t + letGo + fall * 0.7) % period;
  const falling = clock >= letGo;
  const flying = clock < air;
  const crossing = clock >= contact;
  const sideward = flying || crossing;
  shell(g, max(2, plane - ry - 1), galleryTop - 1, s, focus);

  const descent = unit((clock - letGo) / fall);
  const split = unit(((clock - contact) * speed) / size);
  const wake = held ? 0 : flying ? unit(1 - clock / 0.65) : descent ** 4;
  aperture(g, exit, wall, wide, tall, true, true, t, wake);
  aperture(g, entry, plane, rx, ry, false, false, t, wake);
  gallery(g, galleryTop, s);

  const age = sideward ? clock - contact + (flying ? period : 0) : clock - (falling ? letGo : air);
  const stage = sideward ? 'SIDEWAYS' : falling ? 'FALLING ' : 'RETURN  ';
  const previous = sideward ? 'FALLING ' : falling ? 'RETURN  ' : 'SIDEWAYS';
  const text = held ? 'ON HOLD ' : powered ? 'POWER ON' : stage;
  indicator(g, text, powered ? stage : previous, held ? 1 : powered ? victory : age);

  const lift = unit((clock - air - 0.18) / 1.22);
  const hoist = landing + (release - landing) * lift * lift * (3 - 2 * lift);
  const grip = unit((clock - air + 0.5) * 2) * unit(1 - (clock - letGo) * 4);
  grabber(g, entry, 2 + (hoist - half - 2) * grip, r, half, grip);

  if (flying) {
    const u = clock / air;
    const x = start + (entry - start) * u;
    const y = flightY(wall, landing, u);
    for (let i = -1; i <= 1; i++) {
      const trail = min(exit - x - r - 1, ((0.13 - abs(i) * 0.045) * run) / g.aspect);
      if (trail < 1) continue;
      const offset = i * (half - 1);
      const tail = flightY(wall, landing, max(0, u - trail / (start - entry))) + offset;
      g.line(x + r + 1, y + offset, x + r + trail, tail, i ? '-' : '=', i ? '#bd6331' : amber);
      g.put(x + r + trail + 2, tail, '.', sun);
    }
    parcel(g, x, y, r, half, plane);
  } else if (falling) {
    const y = release + drop * descent * descent + size * split;
    for (let i = -1; i <= 1; i++) {
      const x = entry + i * (r - 1);
      const end = y - half - 1;
      const length = min(end - 3, descent * (half * 2 - abs(i)) * (1 - split));
      if (length >= 1) g.line(x, end - length + 1, x, end, i ? ':' : '|', i ? cold[2] : blue);
    }
    parcel(g, entry, y, r, half, plane);
    if (crossing) parcel(g, exit + (r + 0.5) * (1 - 2 * split), wall, r, half, plane, exit);
  } else {
    parcel(g, entry, hoist, r, half, plane);
  }
  if (held) return s.parked ? 'Test on hold' : 'Test paused';
  if (powered) return 'Chamber powered';
  if (sideward) return 'Momentum conserved';
  if (falling) return 'Free fall';
  return 'Resetting the drop';
}

export function createLab(): World {
  let caption = '';
  return {
    draw(g, s) {
      caption = facility(g, s);
    },
    status: () => caption,
  };
}
