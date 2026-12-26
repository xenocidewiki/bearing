import { noise, type Grid } from '../world.ts';

const { abs, floor, max, min, round, sin, sqrt } = Math;
const soot = '#31202d',
  iron = '#67414b',
  steel = '#ad8175',
  brass = '#eda151';
const fire = '#ff6024',
  gold = '#ffda68',
  white = '#fffbd4',
  red = '#ff313b';
const slam = 0.7,
  latch = 1.04;

// Through the shrinking slit: the sun, stacks and a causeway over molten metal.
function foundry(g: Grid, cx: number, cy: number, h: number, gap: number, t: number) {
  const horizon = round(h * 0.24);
  const sun = h * 0.55;
  for (let u = 1 - gap; u < gap; u++) {
    const a = abs(u) * g.aspect;
    const stack = floor((a * 6) / h);
    const roof = horizon - floor(h * (stack < 2 ? 0 : noise(stack, Math.sign(u)) * 0.96));
    for (let v = 1 - h; v < h; v++) {
      const x = cx + u,
        y = cy + v;
      const road = a - (v - horizon) * 1.35;
      const d = a * a + (v + h * 0.26) ** 2;
      if (v > horizon) {
        if (road < -1) g.put(x, y, v % 2 ? '-' : '.', iron);
        else if (road < 0.6) g.put(x, y, u < 0 ? '/' : '\\', gold);
        else g.put(x, y, sin(u + v * 9 - t * 5) > 0 ? '~' : '=', v === horizon + 1 ? gold : fire);
      } else if (v >= roof) {
        if (v === roof) g.put(x, y, '=', brass);
        else if (v === horizon || (v + u) % 4 === 0) g.put(x, y, ':', fire);
      } else if (d < sun * sun) {
        g.put(x, y, d < sun * sun * 0.75 ? '@' : '#', v < 0 ? white : gold);
      } else if (v > -sun || noise(u, v) > 0.74) {
        g.put(x, y, v > -sun ? '-' : '.', v < -sun ? iron : '#c43e27');
      }
    }
  }
}

export function deadbolt(g: Grid, t: number) {
  const { cols, rows, aspect } = g;
  const cx = floor(cols / 2);
  const strike = t - (t < latch ? slam : latch);
  const recoil = strike >= 0 ? sin(strike * 30) * max(0, 1 - strike * 4) : 0;
  const cy = floor((rows - 2) / 2) + round(recoil * max(1, rows * 0.035));
  const push = min(1, t / latch);
  const zoom = push * push * (3 - 2 * push);
  const w = round(cols * (0.27 + 0.11 * zoom));
  const h = round((rows - 2) * (0.29 + 0.14 * zoom));
  const shut = max(0, (t - 0.22) / (slam - 0.22));
  const gap = round(w * 0.48 * max(0, 1 - shut * shut));
  if (gap) foundry(g, cx, cy, h, gap, t);

  // Both leaves carry half the same octagonal casting. The lock is a void
  // through the hot face, not a smaller glyph painted on top of it.
  const r = max(3, round(min(h * 0.66, w * aspect * 0.4)));
  const rim = max(1, round(r * 0.16));
  const socket = round((r + rim) / aspect);
  const throwAt = min(1, max(0, (t - 0.74) / (latch - 0.74)));
  const tip = w - round((w - socket) * throwAt ** 2);
  const shaft = max(1, round(h * 0.16));
  const cap = shaft + max(1, round(shaft * 0.64));
  const collar = max(2, round(w * 0.076));
  const stripe = max(3, round(h * 0.36));
  const band = max(2, round(h * 0.19));
  const pulse = (t - latch) % 1.28;
  const live = t >= latch;
  const glow = live && pulse < 0.27;
  const flash = strike >= 0 && strike < 0.1;

  function pair(u: number, y: number, left: string, color: string, right = left) {
    g.put(cx - u, y, left, color);
    if (u) g.put(cx + u, y, right, color);
  }

  for (let y = 0; y < rows; y++) {
    const v = y - cy,
      b = abs(v);
    const aperture = sqrt(max(0, (0.45 * r) ** 2 - (v + 0.33 * r) ** 2));
    const keyway = max(aperture, v >= 0 && v <= 0.69 * r ? 0.085 * r + v * 0.46 : 0);
    const rail = round((b * w) / h);
    for (let u = b >= h ? 0 : gap; u <= cx; u++) {
      const edge = u - w;
      const p = u - gap;
      const a = p * aspect;
      const bevel = max(a, b, (a + b) * 0.69);
      const bolt = u - tip;
      if (u > rail && edge > 0) {
        // Fire behind louvres on the side walls; the bands recede to eye level.
        const rib = (edge - 1) % (collar * 3);
        const slat = round((v * w) / u);
        if (rib === 0 || rib === collar) pair(u, y, '|', rib ? steel : iron);
        else if (rib < collar) pair(u, y, slat % 4 ? 'I' : 'o', slat % 4 ? soot : brass);
        else if (abs(slat) === h - 1 || abs(slat) === shaft + 1) pair(u, y, '=', steel);
        else if (abs(slat) <= shaft) pair(u, y, ':', iron);
        else if (slat % 3) pair(u, y, '/', slat % 3 === 1 ? brass : fire, '\\');
      } else if (b > h) {
        const track = abs(u - round(rail * 0.48));
        if (u >= rail - 2 || track <= 1) {
          pair(u, y, v > 0 ? '/' : '\\', track === 0 ? fire : iron, v > 0 ? '\\' : '/');
        } else if (u > rail * 0.48 || b % 3 === 0) pair(u, y, '-', soot);
      } else if (b === h) {
        pair(u, y, u % (2 * stripe) === 1 ? 'o' : '=', v < 0 ? steel : brass);
      } else if (u >= w - collar && b <= cap + 1) {
        if (b === cap + 1) pair(u, y, '=', steel);
        else if (u === w - collar) pair(u, y, ']', steel, '[');
        else if (b === cap) pair(u, y, 'o', brass);
        else pair(u, y, '|', u === w ? iron : steel);
      } else if (bolt >= 0 && b <= cap && (bolt <= stripe * 2 || b <= shaft)) {
        // A striped ram head and the polished piston feeding it from the jamb.
        if (bolt === 0 || bolt === stripe * 2) pair(u, y, ']', flash ? white : steel, '[');
        else if (bolt < stripe * 2) {
          const lit = (bolt + cap - b) % stripe !== 0;
          pair(u, y, '>', lit ? (live ? red : brass) : soot, '<');
        } else if (b === shaft) pair(u, y, '=', v < 0 ? steel : iron);
        else if (v === 0) {
          const glint = live && abs(bolt - pulse * w) < stripe;
          pair(u, y, glint ? '=' : '-', glint ? white : brass);
        } else pair(u, y, bolt % stripe ? '-' : '|', v < 0 ? brass : iron);
      } else if (bevel <= r + rim + 0.2) {
        if (bevel > r + 0.2) {
          const stud = abs(a - b) < 0.55;
          pair(u, y, stud ? 'O' : bevel < r + 0.95 ? ':' : '#', stud ? gold : v < 0 ? steel : iron);
        } else if (a >= keyway) {
          const lip = bevel > r - 0.66;
          const bright = glow && abs(bevel - pulse * r * 5) < 1.5;
          const face = live ? (bright || lip ? '#ff7960' : red) : flash ? fire : '#af2034';
          pair(u, y, lip ? '#' : '@', face);
        }
      } else if (p < 2) {
        pair(u, y, '|', p ? iron : flash ? white : fire);
      } else if (h - b <= band) {
        const lit = (p + v + h) % (2 * stripe) < stripe;
        pair(u, y, lit ? '/' : '#', lit ? brass : soot, lit ? '\\' : '#');
      } else if (h - b === band + 1 || b === cap + 1) {
        const rivet = p % (stripe * 2) === 1;
        pair(u, y, rivet ? 'o' : '-', rivet ? steel : iron);
      } else {
        const rib = (p + b) % (stripe * 4);
        if (rib < 2) pair(u, y, v < 0 ? '\\' : '/', rib ? iron : steel, v < 0 ? '/' : '\\');
        else if (rib < stripe || noise(p, v) > 0.65) pair(u, y, rib < stripe ? '=' : '.', soot);
      }
    }
  }

  // The seam spits vertically first; then both piston shoes shed hot swarf.
  for (let i = 0; i < cols; i++) {
    const shoe = i % 3 !== 0;
    const age = t - (shoe ? latch : slam) - noise(i, 1) * 0.14;
    if (age < 0 || age > 0.95) continue;
    const side = i % 2 ? 1 : -1;
    const x = (shoe ? socket : 0) + age * w * (0.18 + noise(i, 2));
    const start = shoe ? shaft : r + rim;
    const y = (i % 5 < 3 ? -start : start) + h * age * (1.95 * age - noise(i, 3) * 2.1);
    if (y * y + (aspect * x) ** 2 < r * r) continue;
    const spark = age < 0.18 ? '*' : age < 0.46 ? '+' : '.';
    g.put(cx + side * x, cy + y, spark, age < 0.18 ? white : age < 0.46 ? gold : fire);
  }
}
