import { noise, type Grid } from '../world.ts';

const { abs, ceil, cos, floor, max, min, round, sin, sqrt } = Math;
const ice = '#e0fbff',
  blue = '#6fcfff',
  steel = '#426593',
  shadow = '#243354',
  violet = '#aa9bff',
  peach = '#ffb38e',
  sun = '#fff3c6';
const sides = [-1, 1];

function sky(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const lane = 0.72 - 0.55 * u + 0.035 * sin(14 * u) + 0.018 * sin(31 * u);
    for (let y = 0; y < 0.91 * h; y++) {
      const n = noise(x + 29, y);
      const dust = 1 - 6 * abs(y / h - lane) + 0.35 * noise(x >> 2, y >> 1);
      if (n > 0.966 - max(0, dust) * 0.043) {
        const bright = sin(t * 0.78 + x * 7 + y) > 0.2;
        if (n > 0.9985) {
          g.write(x - 1, y, '-+-', steel);
          g.put(x, y, '*', bright ? ice : blue);
        } else {
          g.put(x, y, n > 0.993 ? '+' : '.', n > 0.985 ? (bright ? blue : violet) : steel);
        }
      } else if (dust > 0 && n < dust * 0.37) {
        g.put(x, y, dust > 0.94 ? ':' : '.', dust > 1 ? '#413f78' : '#26335c');
      }
    }
  }
}

const bands = ['#212347', '#313265', '#42468c', '#536cb1', '#749ae5', '#a5c9ff', '#cfb3ff', '#ffb998', sun];
const clouds = [' .', '.:', ':;', '=-', '=+', '+x', '%#', '#@', '@@'];
const rings = ['#394675', '#6868a1', '#998bd6', '#bfadff', '#e0cdff', '#ffdbc2'];

// Tilt into the ring plane. Its near half passes in front of the globe;
// the far half disappears behind it. The belts follow the same axis.
function giant(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const cx = round(w * 0.456),
    cy = round(h * 0.427),
    r = min(h * 0.337, w * aspect * 0.338, max(h * 0.23, w * aspect * 0.212));
  const tilt = -0.24,
    c = cos(tilt),
    s = sin(tilt),
    pitch = 0.25;
  const dawn = 0.82 + 0.035 * sin(t * 0.11);
  const lx = -cos(dawn),
    ly = -sin(dawn);
  const dx = (2.14 * r) / aspect;
  for (let y = max(0, floor(cy - r * 1.24)); y <= min(h - 1, cy + r * 1.24); y++) {
    const v = (y - cy) / r;
    for (let x = max(0, floor(cx - dx)); x <= min(w - 1, cx + dx); x++) {
      const u = ((x - cx) * aspect) / r;
      const a = u * c + v * s,
        b = v * c - u * s,
        d = u * u + v * v,
        rho = sqrt(a * a + (b / pitch) ** 2);
      const n = noise(x, y);
      const light = lx * u + ly * v;
      if ((b > 0 || d > 1) && rho > 1.19 && rho < 2.12 && (rho < 1.68 || rho > 1.77)) {
        const ridge = sin(61 * rho) + 0.4 * sin(139 * rho);
        const inner = rho < 1.3 || rho > 2.01;
        const shade = a > 0 && b < 0.2 ? 0 : inner ? 1 : rho < 1.68 ? 3 : 2;
        const color = rings[shade + (ridge > 0.3 ? 1 : 0) + (a < -0.9 ? 1 : 0)];
        g.put(x, y, inner ? '.' : ridge < -0.4 ? '-' : ridge > 0.65 ? '=' : '~', color);
      } else if (d <= 1) {
        const z = sqrt(1 - d);
        const latitude = b * 0.968 - pitch * z;
        // A slower countercurrent bends the high cloud tops into streaks.
        const wind = a * 7 + latitude * 13 + t * 0.12;
        const belt = latitude * 23 + sin(wind) * 0.38 + sin(3 * wind - 0.26 * t) * 0.14;
        const cloud = sin(belt) * 0.71 + sin(2.4 * belt) * 0.32 + n * 0.58;
        const limb = d > 1 - 1.3 / r;
        if (limb) {
          const edge =
            abs(v) > 0.86
              ? v < 0
                ? '_'
                : '"'
              : abs(u) > 0.91
                ? u < 0
                  ? '('
                  : ')'
                : u * v > 0
                  ? '/'
                  : '\\';
          g.put(x, y, edge, light > 0.55 ? sun : light > -0.2 ? ice : blue);
        } else {
          const level = max(0, min(8, floor(light * 6.58 - z * 1.65 + 2.15 + cloud)));
          g.put(x, y, clouds[level][n > 0.56 ? 1 : 0], bands[level]);
        }
      } else if (d < 1.5 && n > (d - 1) * 2.2) {
        g.put(x, y, d < 1.18 ? ':' : '.', light > 0.72 ? '#c27991' : '#455da0');
      }
    }
  }

  const sx = round(cx + (r * lx) / aspect),
    sy = round(cy + r * ly);
  const ray = ceil((r * 0.98) / aspect);
  for (let i = -ray; i <= ray; i++) {
    const f = abs(i) / ray;
    g.put(sx + i, sy, f > 0.79 ? '.' : f > 0.26 ? '-' : '=', f > 0.63 ? '#c880a7' : f > 0.25 ? peach : sun);
  }
  for (const side of sides) {
    for (let i = 1; i <= r * 0.32; i++) g.put(sx, sy + side * i, i < 2 ? '|' : ':', i < 2 ? sun : peach);
  }
  g.write(sx - 1, sy, '<*>', '#fffde2');
}

// The distant runners drift more slowly than the little salvage tender.
const tender = ['    ___/|__', ' __/[]_===/--.', '<_____/==[###]', "  `-o-----o-'"];
function traffic(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  for (let i = 0; i < 8; i++) {
    const p = (noise(i, 672) + t * (0.003 + i * 0.0012)) % 1;
    const x = w * (p * 1.12 - 0.06),
      y = h * (0.16 + 0.58 * noise(i, 21) - p * 0.075);
    if (i < 2) {
      g.write(x, y, '-<>.', steel);
      g.put(x + 1, y, '<', blue);
    } else {
      g.put(x, y, '/-\\|'[floor(t * 0.46 + i) % 4], i % 3 ? steel : '#9b83b1');
    }
  }
  const p = (t * 0.017 + 0.298) % 1;
  const x = round((w + 30) * (1 - p)) - 21,
    y = round(h * (0.682 - p * 0.18) + sin(t * 0.38));
  if (w < 82 || h < 29) {
    g.write(x + 1, y, '_/|_', steel);
    g.write(x, y + 1, '<__[]=~', blue);
    g.put(x + 2, y + 1, '=', peach);
  } else {
    for (let i = 0; i < tender.length; i++)
      g.write(x, y + i, tender[i], i === 0 ? blue : i === 1 ? '#a5b5dc' : steel, true);
    g.write(x + 4, y + 1, '[]', sun);
    g.write(x + 10, y + 2, '##]==-', blue);
    g.put(x + 11, y + 2, '#', ice);
    g.put(x + 15, y + 2, '.', steel);
  }
}

// Successive bevels of the windshield, with a recessed bank of lamps in
// the sill. Work in distance from the nearer edge so both sides join.
function canopy(g: Grid) {
  const { cols: w, rows: h, aspect } = g;
  const lip = max(2, round(h * 0.073));
  for (let x = 0; x < w; x++) {
    const left = x < w / 2,
      i = left ? x : w - 1 - x,
      u = i / w;
    const corner = max(0, 1 - u / 0.19);
    const top = round(h * (0.021 + corner ** 2 * 0.21 + max(0, u - 0.39) * 0.31));
    const sill = round(h * (0.86 - 0.19 * corner - max(0, u - 0.34) * 0.23));
    const slash = left ? '/' : '\\';
    for (let y = 0; y <= top; y++) {
      const d = top - y;
      if (!d) g.put(x, y, corner > 0.46 ? slash : '_', corner > 0.55 ? blue : steel);
      else if (d === 1) g.put(x, y, i % 8 === 2 ? 'o' : '=', i % 8 === 2 ? steel : shadow);
      else g.put(x, y, (i + y) % 5 ? ':' : slash, shadow);
    }
    for (let y = sill; y < h; y++) {
      const d = y - sill;
      if (!d) g.put(x, y, corner > 0.14 ? (left ? '\\' : '/') : '_', u < 0.34 ? blue : violet);
      else if (d === 1) g.put(x, y, i % 7 ? '=' : '+', steel);
      else if (u > 0.433) {
        const inset = round((0.5 - u) * w) + d;
        g.put(x, y, inset % 3 ? ' ' : slash, d < lip ? steel : shadow);
      } else if (d === lip && u > 0.1 && u < 0.42) {
        const slot = i % 12;
        g.put(x, y, slot < 5 ? '|' : slot < 7 ? ' ' : '.', slot < 2 ? ice : slot < 5 ? blue : steel);
      } else if (d > lip && u < 0.18) {
        g.put(x, y, (i + y) % 4 ? slash : ' ', shadow);
      } else g.put(x, y, d === lip + 1 ? '-' : i % 9 ? ' ' : ':', shadow);
    }
  }
  for (const side of sides) {
    const rail = max(3, round(min(w * 0.049, (0.084 * h) / aspect)));
    for (let y = 0; y < h; y++) {
      const v = y / h;
      const inside = round(rail * (0.65 + 2.3 * abs(v - 0.41)));
      const edge = side < 0 ? inside : w - 1 - inside;
      const joint = y % 9 === 2;
      for (let d = 0; d <= inside; d++) {
        const x = edge + d * side;
        if (!d) g.put(x, y, joint ? '+' : '|', joint ? ice : steel);
        else if (d === 1) g.put(x, y, joint ? '=' : ':', shadow);
        else if (d === 2 && y % 9 < 2) g.put(x, y, '#', side < 0 ? peach : blue);
        else g.put(x, y, joint ? '=' : d === 3 ? '|' : ' ', shadow);
      }
    }
  }
}

export function orbit(g: Grid, t: number) {
  sky(g, t);
  giant(g, t);
  traffic(g, t);
  canopy(g);
}
