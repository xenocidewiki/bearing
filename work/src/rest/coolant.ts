import { noise, type Grid } from '../world.ts';

const { abs, atan2, ceil, cos, floor, max, min, round, sin, sqrt } = Math;
const sides = [-1, 1];
const seam = '#222435',
  iron = '#3a4358',
  steel = '#687e90',
  silver = '#b4cfcd',
  rust = '#804133',
  copper = '#ce6737',
  amber = '#ffac51',
  fire = '#ffe2a4',
  deep = '#13405a',
  teal = '#168fa3',
  cyan = '#36e7ee',
  ice = '#d8ffff';

// Project the deck and ceiling onto the same vanishing point. The tank
// interrupts the tracks but its broken reflection reaches the near edge.
function vault(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const axis = (w - 1) / 2;
  for (let y = 0; y < h; y++) {
    const v = y / h,
      floorSide = v > 0.65,
      wall = !floorSide && v >= 0.155,
      depth = wall ? 1 : (floorSide ? 0.23 : 0.265) / abs(v - 0.42);
    for (let x = 0; x < w; x++) {
      const d = abs(x - axis),
        u = d / w,
        n = noise(x, y);
      if (wall) {
        const edge = u > 0.42,
          vertical = x % 7 === 0,
          rivet = y % 6 === 0;
        if (edge) {
          const slot = (floor(u * 100) + y) % 6;
          g.put(x, y, rivet ? '=' : slot < 3 ? '/' : '.', rivet ? steel : slot === 1 ? rust : iron);
        } else if (vertical || rivet) {
          g.put(x, y, vertical ? (rivet ? 'o' : '|') : '-', vertical && rivet ? steel : iron);
        } else if (n < 0.31) g.put(x, y, '.', seam);
        continue;
      }
      const across = u * depth;
      const joint = (depth * 10) % 1 < 0.18;
      const track = abs(across - 0.167),
        brace = abs(across - 0.306);
      const slash = x < axis === floorSide ? '/' : '\\';
      if (floorSide && across < 0.092 + n * 0.034) {
        const shimmer = sin(t * 0.74 + y * 1.7 + d * 0.3) * 0.14 + n - across * 5;
        const reflected = shimmer > 0.72 ? cyan : shimmer > 0.4 ? teal : deep;
        g.put(x, y, shimmer > 0.66 ? '=' : shimmer > 0.31 ? '-' : '.', reflected);
      } else if (track < 0.014) {
        g.put(x, y, joint ? '+' : slash, joint ? steel : track < 0.006 ? (floorSide ? amber : cyan) : iron);
      } else if (brace < 0.028) {
        const painted = (floor(depth * 37) + floor(brace * 83)) % 4 < 2;
        g.put(x, y, painted ? '#' : ':', painted ? (floorSide ? copper : steel) : seam);
      } else if (joint || (across * 14) % 1 < 0.08) {
        g.put(x, y, joint ? '=' : slash, iron);
      } else if (!floorSide || across > 0.21) {
        g.put(x, y, n > 0.8 ? ':' : x % 3 ? ' ' : slash, seam);
      } else if (n > 0.65) g.put(x, y, '.', iron);
    }
  }
}

// Six swept vanes in a bolted circular shroud, lit from the furnace behind.
function blower(g: Grid, cx: number, cy: number, r: number, phase: number) {
  const width = ceil((r + 1) / g.aspect);
  for (let y = -ceil(r); y <= r; y++) {
    for (let x = -width; x <= width; x++) {
      const u = x * g.aspect,
        d = sqrt(u * u + y * y);
      if (d > r + 0.48) continue;
      const a = atan2(y, u);
      const bevel = abs(y) > d * 0.82 ? '=' : abs(u) > d * 0.88 ? '|' : x * y < 0 ? '\\' : '/';
      if (d > r - 0.59) {
        const bolt = cos(a * 12) > 0.82;
        g.put(cx + x, cy + y, bolt ? 'o' : bevel, bolt ? silver : y < 0 ? steel : iron);
      } else if (d < max(0.9, r * 0.2)) {
        g.put(cx + x, cy + y, d < 0.45 ? 'O' : '#', d < 0.45 ? fire : steel);
      } else {
        const blade = sin(a * 6 + phase - (3 * d) / r);
        if (blade < -0.24) g.put(cx + x, cy + y, blade < -0.72 ? ' ' : '.', rust);
        else
          g.put(cx + x, cy + y, blade > 0.8 ? '#' : bevel, blade > 0.8 ? copper : blade > 0.2 ? rust : amber);
      }
    }
  }
}

// A return line curls around each fan. Copper specular stripe, underside
// in shadow, steel saddle clamps and the little relief valves at its feet.
function manifold(g: Grid, side: number, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const x = (i: number) => (side < 0 ? i : w - 1 - i);
  const outer = round(w * 0.073),
    top = round(h * 0.186),
    bottom = round(h * 0.612),
    joint = round(w * 0.305),
    thick = max(1, round(min(h * 0.03, w * aspect * 0.026)));
  const elbow = max(2, round((1.5 * thick) / aspect));
  const feed = round(w * 0.12);
  for (let i = outer; i < w * 0.46; i++) {
    const bend = max(0, elbow - (i - outer));
    const band = i === joint || i === joint - 1 || i === feed;
    for (const level of sides) {
      const y = (level < 0 ? top : bottom) - level * round(bend * aspect);
      for (let j = -thick; j <= thick; j++) {
        const edge = j === -thick;
        const color = band ? (edge ? silver : steel) : edge ? amber : j === thick ? rust : copper;
        g.put(
          x(i),
          y + j,
          band ? (j ? '+' : '|') : bend ? (side === level ? '/' : '\\') : edge ? '_' : '=',
          color,
        );
      }
    }
  }
  const width = round(thick / aspect);
  for (let y = top + round(elbow * aspect); y <= bottom - round(elbow * aspect); y++) {
    const clamp = y % 8 === 0;
    for (let j = -width; j <= width; j++) {
      const color = clamp ? steel : j === 0 ? amber : j < 0 ? rust : copper;
      g.put(x(outer + j), y, clamp ? '=' : j === 0 ? '|' : ':', color);
    }
    if (w > 88) g.put(x(outer - width - 2), y, clamp ? '+' : '|', clamp ? silver : steel);
  }
  const fanX = round(w * 0.197),
    fanY = round(h * 0.397),
    radius = min(w * aspect * 0.091, h * 0.157);
  blower(g, x(fanX), fanY, radius, t * side * 1.85 + side);
  const valve = x(round(w * 0.191));
  g.write(valve - 2, bottom - thick - 1, '-(o)-', amber);
  g.write(valve - 2, bottom, '[=|=]', steel);
  g.write(valve - 2, bottom + thick + 1, "`---'", iron);
}

const water = ['#10314e', '#115070', '#166883', '#1599ac', '#37cdd6'];
const facets = ['#197c9c', '#0cb7d4', '#1be1ec', '#82ffff', ice];

// A crystal suspended in the coolant. Split the crown and keel at their
// widest part and catch the light on a different plane of each half.
function crystal(g: Grid, cx: number, cy: number, rx: number, ry: number) {
  for (let j = -ry; j <= ry; j++) {
    const span = round(rx * (1 - abs(j) / ry));
    for (let i = -span; i <= span; i++) {
      const x = cx + i,
        y = cy + j;
      if (!span) g.put(x, y, j < 0 ? '^' : 'v', ice);
      else if (j === 0) g.put(x, y, i === -span ? '<' : i === span ? '>' : '=', ice);
      else if (abs(i) === span) g.put(x, y, i * j > 0 ? '/' : '\\', cyan);
      else {
        const cut = i / span;
        const plane = cut < -0.4 ? 1 : cut < 0.29 ? 3 : 0;
        const light = j > 0 ? 3 - plane : plane + 1;
        g.put(x, y, light >= 3 ? '@' : light === 2 ? '#' : light === 1 ? '%' : ':', facets[light]);
      }
    }
  }
}

function reservoir(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const cx = floor(w / 2),
    radius = round(min(w * 0.164, max(w * 0.103, (h * 0.302) / aspect))),
    top = round(h * 0.19),
    bottom = round(h * 0.681),
    cap = max(3, round(h * 0.112)),
    collar = max(2, round(radius * 0.24));
  for (let i = -radius - collar; i <= radius + collar; i++) {
    const x = cx + i,
      u = abs(i) / radius,
      curve = sqrt(max(0, 1 - u * u)),
      bow = round(h * 0.052 * curve);
    const lid = top + bow,
      foot = bottom + bow;
    const rib = (i + 2 * radius) % 5;
    // The raised end plates are bowed in the same direction as the glass.
    for (const side of sides) {
      const edge = side < 0 ? lid : foot;
      for (let j = 0; j <= cap; j++) {
        const y = edge + j * side;
        if (u > 1 && (j === 0 || j === cap)) continue;
        if (!j) g.put(x, y, '=', u < 0.85 ? ice : teal);
        else if (j === cap) g.put(x, y, rib ? '=' : '+', side < 0 ? steel : deep);
        else if (j === 1 || (cap > 3 && j === cap - 1))
          g.put(x, y, rib === 0 ? 'o' : '-', rib === 0 ? silver : iron);
        else if (u > 0.36 && u < 0.78) g.put(x, y, rib < 3 ? '/' : ':', rib < 3 ? amber : rust);
        else g.put(x, y, rib === 2 ? '|' : ':', rib === 2 ? steel : seam);
      }
    }
    if (u > 1) {
      const rail = abs(i) - radius;
      for (let y = lid; y <= foot; y++) {
        const clamp = (y - lid) % max(5, floor(h * 0.175)) === 0;
        if (clamp) g.put(x, y, rail === 1 ? 'o' : '=', silver);
        else {
          const color = rail === 1 ? cyan : rail === collar ? steel : iron;
          g.put(x, y, rail === 1 || rail === collar ? '|' : ':', color);
        }
      }
      continue;
    }
    const wave = sin(i * 0.47 + t * 0.91) + sin(i * 0.28 - t * 0.52);
    const surface = lid + round(h * 0.081 + wave * 0.36);
    for (let y = lid + 1; y < foot; y++) {
      const n = noise(x, y);
      if (y === surface) g.put(x, y, wave > 0.4 ? '~' : '=', cyan);
      else if (u > 0.94) g.put(x, y, n > 0.65 ? ':' : '|', teal);
      else if (u > 0.78 && u < 0.86) g.put(x, y, y % 8 < 6 ? '|' : ':', i < 0 ? cyan : teal);
      else if (y < surface) g.put(x, y, n > 0.47 ? '.' : ' ', deep);
      else {
        const ripple = sin(i * 0.33 + y + t * 0.31) * 0.55 + sin(y * 0.49 - i * 0.43 - t * 0.21);
        const k = max(0, min(4, floor(1.4 + ripple * 0.74 + n + u * 0.7)));
        g.put(x, y, '.:;~='[k], water[k]);
      }
    }
  }
  for (let i = 0; i < radius * 1.1; i++) {
    const p = (noise(i, 49) + t * (0.077 + noise(i, 39) * 0.064)) % 1;
    const x = cx + radius * (noise(i, 75) - 0.5) * 1.58 + sin(t + i * 2) * 0.72;
    const y = h * (0.675 - p * 0.34);
    g.put(x, y, i % 5 ? (p < 0.64 ? '.' : 'o') : 'O', p < 0.44 ? teal : cyan);
  }
  crystal(g, cx, round(h * (0.475 + sin(t * 0.62) * 0.019)), round(radius * 0.44), round(h * 0.146));
}

function exhaust(g: Grid, t: number) {
  const { rows: h, cols: w } = g;
  for (const side of sides) {
    const cx = round((w - 1) * (0.5 + side * 0.261));
    const y = round(h * 0.754);
    const half = round(w * 0.052);
    for (let i = -half; i <= half; i++) {
      g.put(cx + i, y, abs(i) === half ? '+' : '=', steel);
      g.put(cx + i, y + 1, i % 2 ? '/' : ' ', iron);
      g.put(cx + i, y + 2, '_', iron);
    }
    for (let i = 0; i < w * 0.27; i++) {
      const p = (noise(i, side * 5) + t * (0.082 + noise(i, 33) * 0.065)) % 1;
      const drift = sin(8 * p + t * 0.62 + side) * p + side * p * 1.3;
      const x = cx + half * (drift + (noise(i, 41) - 0.5) * (0.75 + 1.8 * p));
      const mist = p < 0.21 ? silver : p < 0.5 ? steel : iron;
      g.put(x, y - 1 - p * h * 0.239, p < 0.23 ? '~' : p < 0.56 ? ':' : '.', mist);
    }
    for (let i = 0; i < w * 0.066; i++) {
      const p = (noise(i, side * 22) + t * 0.064) % 1;
      const x = (0.5 + side * (0.25 + noise(i, 48) * 0.22)) * w + 2 * sin(t * 0.59 + i);
      g.put(x, (0.96 - 0.58 * p) * h, i % 4 ? '.' : '*', p < 0.26 ? fire : p < 0.61 ? amber : copper);
    }
  }
}

export function coolant(g: Grid, t: number) {
  vault(g, t);
  for (const side of sides) manifold(g, side, t);
  reservoir(g, t);
  exhaust(g, t);
}
