import { noise, type Grid } from '../world.ts';
import { westGate } from '../west-gate.ts';
import { company } from './company.ts';

const { abs, ceil, floor, max, min, round, sin } = Math;
const moon = '#defafa',
  honey = '#ffca62',
  coal = '#eb4c23';

// Two slopes facing the pass. Snow collects in the grooves on the moonward face.
function pass(g: Grid, t: number, stacked: boolean) {
  const { cols: w, rows: h, aspect } = g;
  const mx = round(w * (stacked ? 0.39 : 0.255)),
    my = round(h * 0.113),
    r = min(h * 0.076, w * aspect * 0.068) * (stacked ? 0.77 : 1);
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const dx = ((x - mx) * aspect) / r;
    for (let y = 0; y < 0.48 * h; y++) {
      const n = noise(x, y + 67),
        dy = (y - my) / r,
        d = dx * dx + dy * dy;
      if (d <= 1) {
        const p = noise(x >> 1, y >> 1) + n * 0.4 + dx * 0.44;
        g.put(
          x,
          y,
          d > 0.88 ? (abs(dy) > 0.8 ? '-' : dx * dy > 0 ? '/' : '\\') : p > 1.27 ? '%' : n > 0.48 ? '@' : '#',
          p > 1.27 ? '#79aaca' : stacked ? '#b4d3df' : p > 1 ? moon : '#fff8de',
        );
      } else if (n > 0.947) {
        const light = sin(t * 1.12 + x * 124 + y * 3);
        g.put(
          x,
          y,
          n > 0.996 ? '+' : n > 0.984 ? '*' : '.',
          light > 0.47 ? moon : light > -0.6 ? '#86aad1' : '#46608d',
        );
      } else if (d < 4 && n > (d - 1) * 0.29) {
        g.put(x, y, d < 1.6 ? ':' : '.', d < 1.6 ? '#447ea4' : '#294b78');
      } else if (abs(y / h + u * 0.34 - 0.36) + n * 0.19 < 0.145) {
        g.put(x, y, n > 0.3 ? '.' : ':', n > 0.12 ? '#253858' : '#3e507f');
      }
    }
  }
  for (let i = 0; i < 6; i++) {
    const u = (i * 0.21 + t * 0.004) % 1.17;
    g.write(w * u - 13, (0.17 + noise(i, 113) * 0.15) * h, i % 2 ? '---..__' : '._..--___..--', '#39547e');
  }
  for (const [peak, top, span] of ridges) {
    const far = top > 0.27;
    for (let x = max(0, floor((peak - span) * w)); x < min((peak + span) * w, w); x++) {
      const u = (x / w - peak) / span;
      const cut = abs(u) * (1 + 0.12 * sin(16 * u) + 0.06 * sin(32 * u));
      const edge = round(h * (top + (0.63 - top) * cut + noise(x, 7) * 0.022));
      for (let y = edge; y < h * 0.64; y++) {
        const z = (y / h - top + 0.04) / (0.66 - top);
        const v = u / z + 0.12 * sin(13 * z),
          n = noise(x, y);
        const light = peak * w < mx ? v > -0.1 : v < 0.1;
        const fold = sin(22 * v + z * 10) + 0.6 * sin(43 * v) + n;
        const snow = z < 0.26 + fold * 0.112 || (y === edge && z < 0.52);
        const slope = u < 0 ? '/' : '\\';
        g.put(
          x,
          y,
          y === edge
            ? slope
            : snow
              ? fold > 1.2
                ? '#'
                : n < 0.5
                  ? '%'
                  : slope
              : fold > 1.24
                ? slope
                : n > 0.56
                  ? ':'
                  : '.',
          snow
            ? far
              ? '#416287'
              : light
                ? '#9bccde'
                : '#4776a5'
            : far
              ? '#233c60'
              : light
                ? '#345882'
                : '#1d3154',
        );
      }
    }
  }
}

const ridges = [
  [0.44, 0.32, 0.21],
  [0.57, 0.28, 0.2],
  [0.81, 0.2, 0.17],
  [0.19, 0.16, 0.27],
  [0.685, 0.115, 0.23],
  [0.3, 0.26, 0.21],
];

function fir(g: Grid, x: number, base: number, height: number, near: boolean) {
  const side = x < g.cols / 2 ? 1 : -1;
  g.line(x, base - height, x, base, '|', near ? '#65403a' : '#1b3749');
  for (let i = 0; i < height * 0.91; i++) {
    const y = base - height + i;
    const radius = floor((i * 0.46 + 0.6) * (0.8 + (i % 4) * 0.12));
    for (let j = -radius; j <= radius; j++) {
      const n = noise(j + x, y),
        tip = abs(j) === radius;
      if (tip && radius > 2 && n < 0.18) continue;
      const lit = j * side > radius * (0.52 + n * 0.4);
      const ch = !i ? '^' : tip ? (j < 0 ? '/' : '\\') : !j ? '|' : n > 0.72 ? 'Y' : n > 0.25 ? 'A' : 'v';
      g.put(
        x + j,
        y,
        ch,
        near ? (lit ? (y > g.rows * 0.52 ? '#854935' : '#24726f') : '#0d2b30') : lit ? '#255266' : '#112c40',
      );
    }
  }
}

// The fire sits on the near bank. Broken reflections carry the silver
// from the far doors down to the orange light of the clearing.
function westPool(g: Grid, t: number, stacked: boolean) {
  const { cols: w, rows: h } = g;
  const cx = floor(w / 2);
  const bank = round(h * (stacked ? 0.38 : 0.445));
  westGate(g, t, cx, bank, w * (stacked ? 0.23 : 0.31), floor(h * (stacked ? 0.23 : 0.32)));
  const deep = round((stacked ? 0.11 : 0.16) * h);
  for (let dy = 1; dy <= deep; dy++) {
    const span = round(w * (0.23 + 0.1 * sin((dy / deep) * Math.PI)));
    for (let dx = -span; dx <= span; dx++) {
      const n = noise(dx, dy);
      const shimmer = sin(t * 1.33 - dy * 1.2 + 0.21 * dx);
      const glint = abs(dx + 2 * shimmer) < 0.11 * w && n + shimmer * 0.23 > 0.55;
      g.put(
        cx + dx,
        bank + dy,
        glint ? (shimmer > 0.31 ? '~' : '-') : n < 0.3 ? ' ' : '.',
        glint ? (n > 0.87 ? '#97dfe4' : '#458ab9') : '#1c405c',
      );
    }
  }
}

function clearing(g: Grid, t: number, stacked: boolean) {
  const { cols: w, rows: h } = g;
  const edgeY = stacked ? 0.49 : 0.61;
  for (let x = 0; x < w; x++) {
    const dx = abs(x / w - 0.5);
    for (let y = floor((edgeY - dx * 0.14) * h); y < h; y++) {
      const n = noise(x, y),
        dy = y / h - 0.8;
      const d = dx * dx + dy * dy * 2.7;
      const light = n * 0.34 + 0.06 * sin(t * 3 + x * 0.16) - d * 4;
      const tuft = n > 0.87 && (d > 0.13 || y > h * 0.94);
      g.put(
        x,
        y,
        tuft ? (n > 0.94 ? 'v' : '/') : n < 0.32 ? ' ' : n < 0.75 ? '.' : n < 0.93 ? '-' : '=',
        light > 0.14
          ? '#da6328'
          : light > -0.05
            ? '#88391f'
            : light > -0.26
              ? '#522b25'
              : tuft
                ? '#22605a'
                : '#16383a',
      );
    }
  }
  for (let x = 0; x < w; x += 3) {
    if (abs(x / w - 0.5) < 0.212) continue;
    const edge = abs((2 * x) / w - 1);
    fir(
      g,
      x,
      round(h * (edgeY + 0.025 - 0.04 * edge)),
      round(h * (0.075 + noise(x, 11) * 0.14 + edge * 0.12)),
      false,
    );
  }
  for (const side of [-1, 1]) {
    for (let i = 3; i >= 0; i--) {
      const x = round(w * (0.5 + side * (0.48 - i * 0.052)));
      const height = edgeY + 0.08 - i * 0.135 + noise(x, 71) * 0.12;
      fir(g, x, round(h * (edgeY + 0.08 - i * 0.022)), round(h * height), true);
    }
  }
}

function hearth(g: Grid, cx: number, y: number, radius: number) {
  const depth = max(2, round(radius * 0.28));
  // Foreshorten the far half of the stone ring behind the crossed logs.
  const count = round(radius * 1.65);
  for (let i = 0; i < count; i++) {
    const angle = (i * 2 * Math.PI) / count;
    const x = cx + radius * 1.14 * Math.cos(angle),
      z = sin(angle);
    const row = y + depth * (0.8 + 1.08 * z);
    g.write(x - 1, row, z < 0 ? '(#)' : '(_)', z < 0 ? '#873e2a' : '#94573c');
    g.put(x, row - 1, '_', z < 0 ? '#bf5a26' : '#ff9a43');
  }
  for (const side of [-1, 1]) {
    for (let j = -radius; j <= radius; j++) {
      const base = y + round((j / radius) * depth * 0.55);
      for (let i = 0; i < depth; i++) {
        const n = noise(j, i + side);
        g.put(
          cx + side * j,
          base + i,
          !i ? '=' : n < 0.24 ? '/' : n > 0.7 ? '#' : '-',
          !i ? '#ff962e' : n < 0.24 ? coal : n > 0.7 ? '#8c4126' : '#55251f',
        );
      }
    }
    const end = cx + side * radius,
      row = y + round(depth * 0.55);
    if (depth < 4) {
      g.write(end - 1, row, '._.', honey);
      g.write(end - 1, row + 1, '(@)', '#d57939');
    } else {
      g.write(end - 2, row, '.---.', honey);
      for (let i = 1; i < depth - 1; i++) g.write(end - 2, row + i, i === 1 ? '/(@)\\' : '|(%)|', '#de803c');
      g.write(end - 2, row + depth - 1, '`---`', '#ad572e');
    }
  }
}

const profile: number[] = [];
// Each plume travels up the draught in its own phase. The hottest plume at a
// cell wins, leaving slivers of dark between the tips instead of a solid cone.
function fire(g: Grid, t: number, cx: number, y: number, radius: number) {
  const height = min(g.rows * 0.35, radius * 2.05);
  for (let i = ceil(height); i >= 0; i--) {
    const v = i / height,
      wind = 0.19 * v * v + 0.07 * sin(t * 2 - v * 7);
    profile.length = 2 * radius + 1;
    profile.fill(-1);
    for (let k = -2; k <= 2; k++) {
      const length = 0.9 - 0.2 * abs(k) + 0.09 * sin(t * (2.6 + 0.21 * k) + 5 * k);
      const p = v / length;
      if (p > 1) continue;
      const offset = wind + k * (0.3 - v * 0.16) + (0.045 + p * 0.1) * sin(10 * v - t * 3.6 + k * 2);
      for (let j = -radius; j <= radius; j++) {
        profile[j + radius] = max(profile[j + radius], 1 - p - abs(j / radius - offset) / 0.34);
      }
    }
    for (let j = -radius; j <= radius; j++) {
      const heat = profile[j + radius],
        n = noise(j, i);
      if (heat < -0.16) {
        if (heat > -0.31 && n > 0.54) g.put(cx + j, y - i, '.', '#aa351b');
        continue;
      }
      const ch =
        heat < 0
          ? j < wind * radius
            ? '('
            : ')'
          : heat < 0.23
            ? n > 0.5
              ? '}'
              : '{'
            : heat < 0.54
              ? n > 0.5
                ? '&'
                : '%'
              : '@';
      g.put(
        cx + j,
        y - i,
        ch,
        heat < 0 ? coal : heat < 0.2 ? '#ff7b1e' : heat < 0.4 ? honey : heat < 0.66 ? '#ffeb85' : '#fffbd9',
      );
    }
  }
  for (let i = 0; i < 2 * radius; i++) {
    const p = (noise(i, 23) + t * (0.18 + noise(i, 2) * 0.13)) % 1;
    const dx = (noise(i, 12) - 0.5) * 1.55 + p * (0.55 + 0.25 * sin(8 * p + i));
    const rise = height * (0.26 + p * (0.7 + noise(i, 45) * 0.55));
    g.put(
      cx + dx * radius,
      y - rise,
      p < 0.2 ? '*' : p < 0.62 ? "'" : '.',
      p < 0.38 ? honey : p < 0.69 ? '#ff8128' : '#b94127',
    );
  }
  hearth(g, cx, y, radius);
}

export function camp(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const cx = floor(w / 2);
  const radius = round(min(w * 0.087, h * 0.29));
  const stacked = w < 122 || w < h * 2.35;
  pass(g, t, stacked);
  westPool(g, t, stacked);
  clearing(g, t, stacked);
  for (const side of [-1, 1]) {
    for (let i = 0; i < w * 0.12; i++) {
      const x = cx + side * (w * 0.492 - i * 1.55);
      const y = h - 1 - round(noise(i, side) * (h * 0.13 - i * 0.37));
      g.write(x - 1, y, i % 3 ? '\\|/' : '\\v/', i % 2 ? '#20534d' : '#2f7161');
      if (i % 4 === 1) g.put(x, y - 1, '*', '#b08045');
    }
  }
  company(g, t, radius, stacked);
  fire(g, t, cx, round(h * 0.77), radius);
}
