import { noise, type Grid } from '../world.ts';

const { abs, atan2, floor, max, min, round, sin, sqrt } = Math;
const white = '#ffffff',
  silver = '#c2c2c2',
  pearl = '#898989',
  ash = '#595959',
  slate = '#373737',
  soot = '#212121';
const horizon = 0.364,
  vault = 1.86,
  floorLine = 1.53,
  far = 0.124,
  bay = 1.55;

// A half elliptical barrel vault over two straight walls. Looking down its axis,
// the radius of a projected cross-section is proportional to inverse distance.
function hall(g: Grid) {
  const { cols: w, rows: h } = g;
  const centre = (w - 1) / 2;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h - horizon,
      rise = max(0, -v / vault);
    for (let x = 0; x < w / 2; x++) {
      const u = (centre - x) / w;
      const r = sqrt(u * u + rise * rise);
      if (r < far || v > r * floorLine) continue;
      let a = far;
      while (a * bay < r) a *= bay;
      const z = (1 - a / r) / (1 - 1 / bay);
      const n = noise(x, y);
      let ch: string, color: string;
      if (v < 0) {
        // Wedge stones have radial seams. The mouldings between them recede
        // along the length of the nave, meeting at the eye of the vault.
        const theta = atan2(u, rise),
          block = theta * 8.9;
        const joint = block % 1 < 0.07 / (r * 3);
        if (z < 0.46) {
          const edge = z < 0.115 || z > 0.39;
          ch = edge ? (theta < 0.47 ? '_' : theta > 1.26 ? '|' : '/') : joint ? '\\' : n < 0.6 ? '%' : '#';
          color =
            z < 0.115
              ? silver
              : z > 0.39
                ? ash
                : joint
                  ? slate
                  : theta < 0.13
                    ? white
                    : n < 0.6
                      ? pearl
                      : ash;
        } else {
          const rib = (theta * 3.2 + 0.5) % 1;
          ch =
            abs(rib - 0.5) < 0.065
              ? theta < 0.4
                ? '|'
                : '\\'
              : joint
                ? ':'
                : z > 0.92
                  ? '='
                  : n > 0.52
                    ? '.'
                    : ' ';
          color = z < 0.56 ? soot : abs(rib - 0.5) < 0.065 ? ash : slate;
        }
      } else {
        const elevation = v / r;
        // Narrow openings cut into the return walls of each bay.
        const dx = (z - 0.73) / 0.206,
          dy = min(0, elevation - 0.54) / 0.46;
        const arch = dx * dx + dy * dy;
        if (arch < 1 && elevation < 1.21) {
          ch = abs(dx) < 0.12 ? '|' : n > 0.95 ? '*' : n > 0.73 ? '.' : ' ';
          color = abs(dx) < 0.12 ? slate : silver;
        } else if (arch < 1.55 && elevation < 1.29) {
          ch = dy < -0.78 ? '-' : dy < -0.32 ? (dx < 0 ? '\\' : '/') : '|';
          color = dx > 0 ? pearl : ash;
        } else {
          const course = elevation * 5.5;
          ch = course % 1 < 0.16 ? '=' : (z * 4 + floor(course) * 0.5) % 1 < 0.1 ? '|' : n < 0.5 ? ':' : '.';
          color = elevation > 1.32 ? ash : n > 0.7 ? slate : soot;
        }
      }
      g.put(x, y, ch, color);
      g.put(w - x - 1, y, ch === '/' ? '\\' : ch === '\\' ? '/' : ch, color);
    }
  }
}

// The square abaci and plinths project over the aisles on either side.
function columns(g: Grid) {
  const { cols: w, rows: h } = g;
  const top = round(horizon * h);
  for (let r = far; r < 0.5; r *= bay) {
    const foot = round((horizon + r * 1.09 * floorLine) * h);
    const width = max(3, round(r * w * 0.2)),
      lip = max(1, round(width * 0.19));
    const base = max(1, round((foot - top) * 0.094));
    for (const side of [-1, 1]) {
      const inset = round((w - 1) / 2 - r * w);
      const x0 = side < 0 ? inset : w - 1 - inset;
      for (let y = top - 1; y <= foot; y++) {
        const cap = y - top,
          step = foot - y;
        const trim = cap <= base || step <= base;
        const ledge = cap <= 0 || step === 0 || cap === base || step === base;
        const over = ledge ? lip : 0;
        for (let i = -over; i < width + over; i++) {
          const x = x0 + i * side,
            u = i / (width - 1);
          if (trim) {
            const ch = ledge
              ? cap === -1 || step === base
                ? '_'
                : '='
              : i === 0 || i === width - 1
                ? '+'
                : cap <= base
                  ? 'V'
                  : '#';
            g.put(x, y, ch, y === top || step === base ? silver : u < 0.5 ? pearl : ash);
          } else {
            const band = (y - top - base) / (foot - top - 2 * base);
            const joint = abs(band * 3 - round(band * 3)) < 0.048;
            const ch = joint ? '-' : !i ? '|' : i % 2 ? ':' : '|';
            g.put(
              x,
              y,
              ch,
              !i ? silver : joint ? slate : u < 0.36 ? pearl : u > 0.8 ? slate : i % 2 ? soot : ash,
            );
          }
        }
      }
    }
  }
}

function moonwell(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const cx = (w - 1) / 2,
    cy = 0.306 * h,
    radius = min(h * 0.077, w * aspect * 0.058);
  for (let y = floor(h * 0.14); y < h * 0.53; y++) {
    const dy = y - cy;
    for (let x = floor(w * 0.385); x < w * 0.615; x++) {
      const dx = (x - cx) * aspect,
        d = sqrt(dx * dx + dy * dy) / radius;
      const n = noise(x, y + 11);
      if (d <= 1) {
        const mark = noise(x >> 1, y >> 1) + 0.3 * n + (dx / radius) * 0.4;
        g.put(
          x,
          y,
          d > 0.9
            ? abs(dy) > radius * 0.72
              ? '-'
              : dx * dy > 0
                ? '/'
                : '\\'
            : mark > 1.14
              ? '%'
              : n > 0.5
                ? '#'
                : '@',
          mark > 1.14 ? silver : white,
        );
      } else if (abs(d - 1.44) * radius < 0.31) {
        const glint = sin(atan2(dy, dx) * 4 - t * 0.84);
        g.put(x, y, glint > 0.91 ? '+' : '.', glint > 0.91 ? white : pearl);
      } else if (abs(dx) < radius * 0.93 && dy > 0) {
        const pulse = sin(y * 1.46 - t * 3.4 + x * 7);
        if (pulse > -0.44) g.put(x, y, pulse > 0.85 ? '|' : ':', abs(dx) < radius * 0.36 ? silver : ash);
      } else if (n > 0.94) {
        g.put(x, y, n > 0.99 ? '+' : '.', sin(x + t) > 0.47 ? silver : ash);
      }
    }
  }
}

function pool(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  for (let y = 0; y < h; y++) {
    const r = ((y + 0.5) / h - horizon) / floorLine;
    if (r < far) continue;
    const z = (r - far) / (0.416 - far);
    const light = sin(27 * z - 1.7 * t) * 0.043 + sin(44 * z + 1.16 * t) * 0.041;
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5) / w - 0.5,
        u = abs(dx) / r;
      if (u > 1) continue;
      const n = noise(x, y);
      if (u > 0.78) {
        const joint = (1.6 / r) % 1;
        const rim = u < 0.884;
        const ch =
          u < 0.81
            ? dx > 0
              ? '\\'
              : '/'
            : joint < 0.18
              ? '-'
              : rim
                ? joint < 0.31
                  ? '+'
                  : '='
                : n > 0.58
                  ? '.'
                  : ':';
        g.put(x, y, ch, u < 0.81 ? silver : joint < 0.18 ? slate : rim ? pearl : ash);
        continue;
      }
      // Reflection broken into short wavelets; the expanding rings share the
      // centre of the falling water, not the vanishing point of the floor.
      const d = sqrt(dx * dx * 13 + (z - 0.31) ** 2);
      const ripple = sin(d * 36 - t * 3.1 + 0.6 * sin(48 * dx + t));
      const wave = sin(73 * dx + 1.8 * t + 4 * y) + sin(33 * z - t * 2.2 + dx * 30);
      const reflection = abs(dx + light * r + wave * 0.009);
      const beam = max(0, 1 - reflection / (0.044 + 0.052 * z));
      const pillar = abs(u + wave * 0.048 - 0.64) < 0.065;
      const l = beam * 0.86 + (pillar ? 0.35 : 0) + wave * 0.11 + n * 0.24 + (ripple > 0.83 ? 0.48 : 0);
      if (l > 0.095) {
        const ch = l > 1.18 ? '*' : l > 0.81 ? '=' : ripple > 0.83 ? '~' : l > 0.37 ? '-' : '.';
        g.put(x, y, ch, l > 1.11 ? white : l > 0.84 ? silver : l > 0.57 ? pearl : l > 0.32 ? ash : slate);
      }
    }
  }
}

function fountain(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const cx = (w - 1) / 2,
    lip = round(h * 0.51),
    fall = round(h * 0.697);
  const width = round(min(w * 0.102, h * 0.34)),
    depth = max(2, round(h * 0.079));
  for (let x = -width; x <= width; x++) {
    const u = x / width,
      curve = sqrt(1 - u * u);
    const edge = round(depth * 0.29 * curve),
      bottom = round(depth * curve);
    for (let i = -edge; i <= bottom; i++) {
      const rim = i === edge || i === -edge;
      const ch = rim
        ? abs(u) > 0.94
          ? u < 0
            ? '('
            : ')'
          : '='
        : i < edge
          ? '~'
          : i === bottom
            ? '_'
            : x % 3 === 0
              ? 'V'
              : '#';
      g.put(
        cx + x,
        lip + i,
        ch,
        rim ? white : i < edge ? pearl : i === bottom ? ash : x % 3 === 0 ? silver : slate,
      );
    }
  }
  // The inverted finial catches a bead of light before letting it drop.
  const tip = lip + depth + 1;
  g.write(cx - 2, tip - 1, '\\=O=/', silver);
  g.write(cx - 1, tip, '\\V/', pearl);
  const bead = (t * 0.62) % 1;
  g.put(cx, tip + 1 + bead * bead * (fall - tip - 1), bead < 0.3 ? 'o' : '*', white);
  for (const side of [-1, 1]) {
    for (let stream = 0; stream < 3; stream++) {
      const start = lip + (stream === 0 ? 0 : 1);
      const end = fall + (stream === 0 ? -1 : 0);
      for (let y = start; y <= end; y++) {
        const p = (y - start) / (end - start);
        const dx = width * (0.96 - stream * 0.26 + 0.25 * sqrt(p));
        const drop = sin(1.48 * y - t * (4.2 + stream * 0.32) + side * stream);
        g.put(
          cx + side * dx,
          y,
          drop > 0.42 ? '|' : drop > -0.37 ? ':' : '.',
          drop > 0.42 ? white : drop > -0.37 ? silver : pearl,
        );
        if (y === end) g.write(cx + side * dx - 1, y, drop > 0 ? '-*~' : '~=-', silver);
      }
    }
  }
}

export function spring(g: Grid, t: number) {
  hall(g);
  pool(g, t);
  columns(g);
  moonwell(g, t);
  fountain(g, t);
}
