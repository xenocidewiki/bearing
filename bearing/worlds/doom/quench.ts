import { noise, type Grid, type Scene } from '../world.ts';

function rise(t: number, from: number, to: number) {
  const x = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

// The split bearing is machined into the doors: each half travels with its leaf.
function shutters(g: Grid, t: number, cx: number, cy: number, bore: number) {
  const travel = Math.round((cx + 2) * rise(t, 0.27, 1.05));
  const rim = Math.max(1.7, bore * 0.68);
  const bolt = Math.round((rise(t, 0, 0.31) * rim * 3) / g.aspect);
  const pitch = Math.max(5, Math.round(g.rows / 4));
  for (let x = 0; x < g.cols; x++) {
    const u = Math.abs(x - cx) - travel;
    if (u < 0) continue;
    const dx = u * g.aspect;
    const left = x < cx;
    for (let y = 0; y < g.rows; y++) {
      const dy = y - cy;
      const d = Math.sqrt(dx * dx + dy * dy) - bore;
      if (d < 0) continue;
      const row = (y + pitch - (cy % pitch)) % pitch;
      const rib = (u + Math.floor(Math.abs(dy) * 0.8)) % 17;
      const n = noise(u, y);
      if (d < rim) {
        const tooth = Math.cos(16 * Math.atan2(dy, dx)) > 0.24;
        if (d < 0.55) g.put(x, y, '@', '#ffb947');
        else if (d > rim - 0.52) g.put(x, y, '=', '#d08058');
        else g.put(x, y, tooth ? '#' : 'O', tooth ? '#975451' : '#4c3841');
      } else if (Math.abs(dy) <= 1 && u >= bolt) {
        const lock = u - bolt;
        if (dx < bore + rim + bolt * g.aspect + 2) {
          g.put(x, y, (lock + y * 2) % 6 < 3 ? '/' : '#', '#d88a3d');
        } else g.put(x, y, lock % 9 === 0 ? ']' : '=', dy === -1 ? '#ba7970' : '#593c48');
      } else if (u <= 1) {
        g.put(x, y, u ? 'I' : '|', u ? '#934342' : '#ff833d');
      } else if (dx < bore * 0.75 && Math.abs(dy) < bore + rim + 3) {
        g.put(x, y, left ? '>' : '<', u % 4 === 2 && t > 0.35 ? '#ffe27a' : '#874032');
      } else if (!row || rib <= 1) {
        g.put(x, y, !row ? (rib === 0 ? 'o' : '-') : '|', rib ? '#543940' : '#875350');
      } else if (rib >= 12) {
        g.put(x, y, row % 2 ? '=' : '-', row % 2 ? '#321f31' : '#a83925');
      } else {
        g.put(x, y, n < 0.28 ? '.' : n < 0.7 ? ':' : '+', n < 0.8 ? '#362637' : '#53313b');
      }
    }
  }
}

const { abs, ceil, floor, max, min, round, sin, cos } = Math;
const fire = '#ff6024',
  brass = '#efa05e',
  gold = '#ffda68',
  white = '#fffbd4';
const plasma = '#9aff53',
  arc = '#60e9ff',
  steel = '#7497bb',
  iron = '#71404a';
const firstHit = 2.28,
  interval = 1.46,
  breach = firstHit + 2 * interval;

// Each side is a single casting, from the smokestack to half the jaw.
// The two castings can recoil independently, then shear apart around the sun.
function casting(
  g: Grid,
  t: number,
  cx: number,
  cy: number,
  water: number,
  side: number,
  unit: number,
  height: number,
  hit: number,
) {
  const split = rise(t, breach, breach + 0.86);
  const kick = rise(t, hit, hit + 0.09) - rise(t, hit + 0.09, hit + 0.34);
  const shift = round(unit * (2.6 * split + 0.36 * kick));
  const sink = round((water - cy + 2.6 * height) * rise(t, breach + 0.11, breach + 1.19));
  const broken = t >= hit;
  const bite = max(1, round(height * (0.49 + 0.21 * rise(t, firstHit + interval, breach - 0.9))));
  const pitch = max(3, round(unit * 0.54));
  const slash = side < 0 ? '\\' : '/';
  const bevel = side < 0 ? '/' : '\\';
  const bore = unit * g.aspect * 0.94;
  const dent = round(height * 0.46 * rise(t, hit, hit + 0.42));
  const firing = rise(t, hit - 1.45, hit - 1.23) - rise(t, hit - 1.23, hit - 1.03);
  for (let u = 0; u <= unit * 4.65; u++) {
    const x = cx + side * (u + shift);
    const f = u / unit;
    const cap = -round(height * (2.06 - max(0, f - 1.05) * 0.44));
    const stack = f > 2.04 && f < 2.78;
    const top = stack ? -round(height * 2.32) : -round(height * (1.21 - 0.84 * max(0, f - 3.65)));
    const lid = -round(height * (1.08 + 0.34 * f));
    const eye = f > 0.26 && f < 1.73 ? max(1, round(height * (0.6 - 0.8 * (f - 1) ** 2))) : 0;
    const jaw = bite - round(height * 0.48 * max(0, f - 1.05));
    const dx = (u - 3.51 * unit) * g.aspect;
    if (stack) {
      const heat = (noise(u, side) + t * 1.3) % 1;
      const y = cy + top + sink - 1 - heat * min(cy + top, 1.4 * height);
      if (y < water) g.put(x + side * heat * 2, y, heat > 0.46 ? '.' : '*', heat > 0.46 ? fire : gold);
    }
    for (let j = min(cap, top); j < water - cy - sink; j++) {
      const y = cy + j + sink;
      const v = j / height;
      const plate = 2.12 - 0.69 * max(0, v - 0.15) - 0.24 * max(0, -v - 1.23);
      if (f <= plate && j >= cap && v <= 1.08) {
        if (eye && j >= lid && j < lid + eye) {
          const pupil = abs(u - round(unit)) < unit * 0.105;
          if (pupil) g.put(x, y, '|', '#78202d');
          else g.put(x, y, j === lid ? '@' : '#', j === lid ? white : gold);
        } else if (eye && j === lid - 1) {
          g.put(x, y, slash, '#ff572e');
        } else if (eye && j === lid + eye) {
          g.put(x, y, '_', '#b72c28');
        } else if (f < 1.5 && abs(j) <= jaw) {
          // The last charge retracts the grate. Leave the actual sun visible through it.
          if (abs(j) === jaw) g.put(x, y, j < 0 ? 'V' : 'A', brass);
          else if (u % pitch === floor(pitch / 2) && abs(j) >= bite - round(height * 0.49)) {
            g.put(x, y, '|', '#75323a');
          } else if (f > 0.85 && !shift) g.put(x, y, ' ', iron);
        } else if (broken && u === round(unit * (1.41 + v * 0.43) + sin(j * 2.2))) {
          g.put(x, y, bevel, arc);
        } else if (j === cap || j === round(height * 1.08) || f + 1 / unit > plate) {
          g.put(x, y, j === cap ? '=' : v < 0 ? bevel : slash, brass);
        } else if (f < 0.18 && j < -bite) {
          g.put(x, y, j === -bite - 1 ? 'V' : 'I', brass);
        } else {
          const rivet = j === cap + 1 && u % pitch === 1;
          g.put(x, y, rivet ? 'o' : j < lid ? '#' : '%', rivet ? gold : j < lid ? '#bb5740' : iron);
        }
      } else if (j >= top && f > 1.22 && v <= 1.26) {
        const dy = j - dent;
        const d = Math.hypot(dx, dy) / bore;
        if (d < 0.67) {
          if (broken) g.put(x, y, noise(u, j) > 0.7 ? 'x' : ' ', '#784355');
          else if (d < 0.31 + 0.32 * firing) g.put(x, y, '@', firing ? white : plasma);
          else g.put(x, y, ' ', iron);
        } else if (d <= 1.08) {
          const stud = abs(dx * dy) < 0.53 * bore;
          g.put(
            x,
            y,
            stud ? 'O' : d < 0.86 ? '#' : '%',
            broken ? iron : stud ? gold : d < 0.86 ? fire : brass,
          );
        } else if (stack && v < -1.2) {
          const band = j === top || j === top + 1;
          g.put(x, y, band ? '=' : '|', band ? fire : u % 3 ? iron : brass);
        } else if (j === top || abs(v - 1.1) < 0.5 / height) {
          g.put(x, y, u % 5 ? '=' : 'o', brass);
        } else {
          g.put(x, y, u % 4 ? '#' : 'I', u % 4 ? '#502e40' : '#a1594c');
        }
      } else if (v > 1.08 && f < 2.65) {
        const band = j % pitch === 0;
        g.put(x, y, band ? '=' : u % pitch ? '#' : '|', band || !(u % pitch) ? iron : '#432538');
      }
    }
  }
}

// Two parallel rails widen toward the viewer. The breech drops out of the
// frame on recoil; the moving muzzle positions also anchor the outgoing arcs.
function driver(g: Grid, x: number, y: number, rail: number, live: boolean) {
  const depth = g.rows - y;
  for (let j = 0; j < depth; j++) {
    const v = j / depth;
    const rib = round(rail * (1 + 1.65 * v));
    const edge = rib + round(rail * (0.48 + v * v));
    for (let u = -edge; u <= edge; u++) {
      const d = abs(u);
      if (d === rib) g.put(x + u, y + j, u < 0 ? '/' : '\\', live ? '#e5ffff' : arc);
      else if (d === edge) g.put(x + u, y + j, j ? 'I' : 'O', steel);
      else if (j === 0 && d >= rail - 1) g.put(x + u, y, '=', arc);
      else if (d > rib) g.put(x + u, y + j, j % 3 ? '#' : '=', '#466788');
      else if (v > 0.45) {
        const core = d < rail * 0.74;
        g.put(x + u, y + j, core ? '=' : '%', core ? arc : '#385072');
      } else if (d >= rib - 1) g.put(x + u, y + j, '|', steel);
    }
  }
}

// A widening plasma shot passes the gun on its way out of frame.
function fireball(g: Grid, x: number, y: number, r: number) {
  for (let j = -ceil(r); j <= r; j++) {
    const width = ceil(r / g.aspect);
    for (let u = -width; u <= width; u++) {
      const d = Math.hypot(u * g.aspect, j) / r;
      if (d < 0.45) g.put(x + u, y + j, '@', white);
      else if (d <= 1) g.put(x + u, y + j, d < 0.72 ? '#' : '*', d < 0.72 ? plasma : '#44b956');
    }
  }
}

function shatter(g: Grid, age: number, x: number, y: number, r: number) {
  if (age < 0 || age >= 1) return;
  for (let i = 0; i < 44; i++) {
    const a = i * 2.4;
    const length = (0.23 + age * (2 + 3 * noise(i, 13))) * r;
    const u = (cos(a) * length) / g.aspect;
    const v = sin(a) * length + age * age * r * 3;
    g.put(x + u, y + v, age < 0.25 ? '*' : i % 3 ? '+' : '#', age < 0.25 ? white : i % 3 ? fire : brass);
  }
}

// A paired kill unlocks the arena. The pit wall sinks behind the broken
// cannons, revealing the outside before the last volley hits the jaw.
function pitWall(g: Grid, t: number, water: number) {
  const release = rise(t, firstHit + interval, breach - 0.12);
  if (release === 1) return;
  const width = max(5, round(g.cols / 13));
  for (let x = 0; x < g.cols; x++) {
    const u = x % width;
    const edge = u === 0 || u === width - 1;
    const depth = abs((2 * x) / g.cols - 1);
    const top = round(water - (1 - release) * (0.28 + depth * 0.32) * g.rows);
    for (let y = top; y < water; y++) {
      const v = y - top;
      if (!v) g.put(x, y, edge ? '+' : '=', release ? gold : brass);
      else if (v <= 2) g.put(x, y, (u + v) % 4 < 2 ? '/' : ' ', release ? plasma : '#b77538');
      else if (edge) g.put(x, y, v % 5 ? '|' : 'o', iron);
      else g.put(x, y, v % 4 === 0 ? '-' : noise(x, v) > 0.71 ? '+' : ':', '#412931');
    }
  }
}

function arena(g: Grid, t: number, cx: number, cy: number, water: number) {
  const unit = min(g.cols * 0.098, (g.rows * 0.186) / g.aspect);
  const r = unit * g.aspect;
  const height = min(g.rows * 0.186, r * 1.6);
  const turn = t < firstHit ? 0 : t < firstHit + interval ? 1 : 2;
  const hit = firstHit + turn * interval;
  const age = t - hit;
  const side = turn === 0 ? -1 : turn === 1 ? 1 : 0;
  const target = cx + side * round(3.51 * unit);
  const slide = rise(t, breach + 0.05, breach + 0.75);
  const dodge = rise(age, -1.1, -0.6) - rise(age, -0.5, -0.02);
  const recoil = rise(age, -0.54, -0.41) - rise(age, -0.41, -0.08);
  const gun = cx - side * round(dodge * unit * 1.45);
  const muzzle = g.rows - round(min(g.rows * 0.222, unit * 1.74) * (1 - 0.22 * recoil - slide));
  const rail = max(1, round(unit * 0.56));

  // A foreshortened iron causeway over the melt.
  for (let y = water; y < g.rows; y++) {
    const width = round(unit * (1.54 + (3.5 * (y - water)) / (g.rows - water)) * (1 - slide));
    for (let u = -width; u < width; u++) {
      const d = abs(u);
      if (d >= width - 1) g.put(cx + u, y, u < 0 ? '/' : '\\', brass);
      else if (abs(d - width * 0.72) < 1) g.put(cx + u, y, '=', '#8c4f42');
      else g.put(cx + u, y, y % 3 ? '.' : '-', '#432b3a');
    }
  }
  casting(g, t, cx, cy, water, -1, unit, height, firstHit);
  casting(g, t, cx, cy, water, 1, unit, height, firstHit + interval);
  if (t < breach + 0.75) driver(g, gun, muzzle, rail, age >= -0.54 && age < 0);

  const flight = (age + 1.22) / 0.94;
  if (flight > 0 && flight <= 1) {
    const p = flight * (0.46 + 0.54 * flight);
    for (let s = side || -1; s <= (side || 1); s += 2) {
      const dx = cx + s * unit * (side ? 0.83 : 3.54) - target;
      const dy = g.rows - cy + 1.1 * r;
      const x = target + dx * p;
      const y = cy + dy * p;
      const tail = min(p, 0.18);
      g.line(x - dx * tail, y - dy * tail, x, y, '|', plasma);
      fireball(g, x, y, r * (0.38 + p * 0.87));
    }
  }
  if (age > -0.54 && age < 0) {
    const p = (age + 0.54) / 0.54;
    for (let s = -1; s <= 1; s += 2) {
      const start = gun + s * rail;
      const x = start + (target - start) * p;
      const y = muzzle + (cy - muzzle) * p;
      // A bright core and cool edge distinguish the returning arcs from plasma.
      const stroke = side ? (side < 0 ? '\\' : '/') : '|';
      g.line(start + s, muzzle, x + s, y, stroke, arc);
      g.line(start, muzzle, x, y, stroke, '#e1ffff');
      g.write(start - 2, muzzle, '=*@*=', arc);
      g.write(x - 2, y, '<*@*>', '#e1ffff');
    }
  }
  for (let i = 0; i <= turn; i++) {
    const x = i < 2 ? cx + (2 * i - 1) * round(3.51 * unit) : cx;
    const since = t - firstHit - i * interval;
    shatter(g, since / (i < 2 ? 0.77 : 1.04), x, cy, i < 2 ? r * 0.68 : r * 1.5);
    if (since >= 0 && since < 0.36) {
      g.write(x - 2, cy - 1, '\\ | /', arc);
      g.write(x - 3, cy, '-=<*>=-', white);
      g.write(x - 2, cy + 1, '/ | \\', arc);
    }
  }
  if (t >= 0.84 && t < breach + 0.22) {
    const row = g.rows > 32 ? 1 : 0;
    g.write(cx - 12, row, ' SLAGJAW [--- --- ---] ', brass);
    for (let i = 0; i < 3; i++) {
      if (t < firstHit + i * interval) g.write(cx - 2 + 4 * i, row, '###', i === turn ? gold : fire);
    }
  }
}

// A lifted sun draws a column of melt up behind it. At the crest the
// column collapses, sending a cooling front back out across the works.
function crucible(g: Grid, t: number, cx: number, cy: number, r: number, water: number) {
  const pull = rise(t, breach, 6.35) * (1 - rise(t, 6.45, 7.38));
  const rays = rise(t, breach, 6.42) * (1 - rise(t, 6.62, 8.5));
  const radius = r * (1 + 0.4 * rays);
  const extent = Math.ceil((radius * (2.1 + rays * 1.7)) / g.aspect);
  for (let x = Math.max(0, cx - extent); x <= Math.min(g.cols - 1, cx + extent); x++) {
    const dx = (x - cx) * g.aspect;
    for (let y = 0; y < water; y++) {
      const dy = y - cy;
      const d = Math.sqrt(dx * dx + dy * dy) / radius;
      const n = noise(x, y);
      if (d <= 1) {
        const stripe = (y + 1) % 3 === 0 && dy > 0;
        const heat = dy / radius + 0.18 * n;
        const ink = heat < -0.25 ? '#fffbd4' : heat < 0.4 ? '#ffde76' : '#ff9951';
        g.put(x, y, d > 0.94 ? '+' : stripe ? '=' : n < 0.38 ? '#' : '@', ink);
      } else if (pull && dy > 0 && Math.abs(dx) < radius * pull * (0.38 + (1.8 * d) / water + n * 0.32)) {
        const streak = noise(x, y + Math.floor(t * 13));
        g.put(x, y, streak < 0.3 ? ':' : '|', streak > 0.5 ? '#fff5b0' : '#ff8433');
      } else if (d < 2.1 + 1.7 * rays) {
        const beam = Math.abs(Math.cos(10 * Math.atan2(dy, dx) + rays * 0.6));
        if (d < 1.12 || (beam > 0.91 && d < 1.65 + 1.85 * rays - 0.4 * n)) {
          const slash = dx * dy > 0 ? '\\' : '/';
          const ch =
            Math.abs(dx) < Math.abs(dy) * 0.45 ? '|' : Math.abs(dy) < Math.abs(dx) * 0.55 ? '-' : slash;
          g.put(x, y, d < 1.12 ? '*' : ch, d < 1.5 ? '#ffb13f' : '#bd6535');
        } else if (n > 0.38 * d) {
          g.put(x, y, n < 0.76 ? '.' : ':', d < 1.45 ? '#ae542d' : '#693a35');
        }
      }
    }
  }
}

// A hyperboloid furnace becomes a spillway. Keep the old bronze collars
// and buttresses exposed under the canopy, even after the slag has cooled.
function spillway(
  g: Grid,
  cx: number,
  lip: number,
  foot: number,
  half: number,
  front: number,
  clock: number,
) {
  const h = foot - lip;
  for (let y = lip; y <= foot; y++) {
    const v = (y - lip) / h;
    const width = Math.round(half * (0.68 + 1.78 * (v - 0.42) ** 2));
    const cold = y >= front;
    const band = y === lip || y === foot - 1;
    for (let u = -width; u <= width; u++) {
      const x = cx + u;
      const edge = width - Math.abs(u);
      const n = noise(x, y);
      const channel = Math.abs(u) / half;
      if (y === foot) {
        g.put(x, y, n < 0.5 ? '~' : '^', cold ? '#83dad2' : '#ffa450');
      } else if (v >= 0.19 + channel * channel && channel < 0.34 + v * 0.12) {
        const jet = noise(x, y + Math.floor(clock * 4));
        const lit = jet + (u < 0 ? 0.18 : 0) > 0.58;
        const color = cold ? (lit ? '#b5f9e2' : '#4db6bd') : lit ? '#ffcf54' : '#ff6328';
        g.put(x, y, v < 0.34 ? '=' : jet < 0.2 ? ':' : '|', color);
      } else if (band) {
        g.put(x, y, u % 5 === 0 ? 'o' : '=', cold ? '#cc9c67' : '#dc6740');
      } else if (edge === 0) {
        g.put(x, y, u < 0 === v > 0.42 ? '/' : '\\', cold ? '#78b5a4' : '#d27549');
      } else if (edge === 1 || edge % 4 === 0) {
        g.put(x, y, 'I', cold ? '#3e7678' : '#9a4e42');
      } else {
        g.put(x, y, n < 0.5 ? '%' : '#', cold ? '#294956' : '#5d3540');
      }
    }
  }
}

function grove(g: Grid, cx: number, lip: number, half: number, growth: number, seed: number) {
  const height = growth * lip * 0.72;
  const span = half * growth;
  const fork = Math.round(lip - height * 0.34);
  const lean = span * (seed === 1 ? 0.13 : -0.17);
  const trunk = Math.max(1, Math.round(span * 0.09));
  for (let u = -trunk; u <= trunk; u++) {
    g.line(cx + 2 * u, lip - 1, cx + lean + u, fork, u === trunk ? '/' : '#', u < 0 ? '#805747' : '#c28759');
  }
  for (let i = -2; i <= 2; i++) {
    g.line(cx + lean, fork, cx + span * i * 0.36, lip - height * 0.65, i < 0 ? '\\' : '/', '#c99362');
  }
  for (let u = -Math.floor(span); u <= span; u++) {
    const x = cx + u;
    const f = u / span;
    const crown = Math.sqrt(1 - f * f);
    const ripple = 0.09 * Math.sin(11 * f + seed) + 0.05 * Math.cos(22 * f - seed);
    const top = Math.round(lip - height * (0.57 + 0.45 * crown + ripple + 0.09 * noise(x, seed)));
    const base = Math.round(lip - height * (0.59 - 0.23 * crown + ripple * 0.6));
    for (let y = top; y <= base; y++) {
      const n = noise(x, y);
      const light = (base - y + 1) / (base - top + 1) + 0.57 * n - 0.18 * f;
      const ink = light > 1.31 ? '#ebde76' : light > 0.92 ? '#9fcf68' : light > 0.52 ? '#51ab78' : '#237565';
      g.put(x, y, n < 0.24 ? '&' : n < 0.57 ? '%' : n < 0.91 ? '#' : '*', ink);
    }
    if (Math.abs(f) > 0.43) {
      const vine = height * 0.56 * noise(x, 99 + seed) ** 3;
      for (let j = 1; j <= vine; j++) g.put(x, base + j, j % 2 ? ';' : '|', '#489867');
    }
  }
}

function blossoms(g: Grid, extras: number, water: number) {
  const slots = 2 * Math.floor((g.cols - 7) / 14) + 1;
  const tiers = Math.min(3, Math.floor((g.rows - water - 1) / 2));
  for (let i = 0; i < Math.min(extras, slots * tiers); i++) {
    const tier = Math.floor(i / slots);
    const k = i % slots;
    const side = k % 2 ? -1 : 1;
    const x = Math.floor(g.cols * (0.5 + (side * Math.ceil(k / 2)) / slots));
    const y = g.rows - 1 - tier * 2;
    g.write(x - 2, y, '(_=_)', '#69b485');
    g.write(x - 1, y - 1, '\\*/', '#ff83a5');
    g.put(x, y - 1, '*', '#ffef9c');
  }
}

export function quench(g: Grid, elapsed: number, extras: number, _scene: Scene): void {
  const t = Math.min(elapsed, 9);
  const w = g.cols;
  const h = g.rows;
  const cx = Math.floor(w / 2);
  const water = Math.round(h * 0.73);
  const bore = Math.min(h * 0.158, w * g.aspect * 0.116);
  const axis = Math.round(h * 0.51);
  const sun = axis - rise(t, breach + 0.13, 6.74) * (axis - h * 0.278);
  const front = (1 - rise(t, 6.05, 8.32) * 1.24) * h;
  const lip = Math.round(h * 0.43);
  const tower = Math.floor(w * 0.19);
  const half = Math.max(3, Math.round(Math.min(w * 0.108, (h * 0.19) / g.aspect)));
  const growth = rise(t, 6.82, 8.88);
  if (t > 0.27) {
    // Break up the skyline into foundry blocks and their slender exhausts.
    const block = Math.max(4, Math.round(h * 0.14));
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - cx);
      const district = Math.floor(x / block);
      const stack = x % block <= 1 && district % 3 !== 0;
      const roof = Math.round(water - h * (0.05 + 0.1 * noise(district, 7) + (stack ? 0.11 : 0)));
      const wave = front + 0.09 * h * Math.sin(x * 0.23 + t * 3);
      const cloud = h * (0.23 + 0.13 * Math.sin(x * 0.041 + t * 0.043));
      for (let y = 0; y < h; y++) {
        const n = noise(x, y);
        const cold = y >= wave;
        if (y >= water) {
          const depth = (y - water) / (h - water);
          const ripple = Math.sin(y * 9 + t * 1.5 + x * 0.27) + 1.6 * n;
          const gold = dx * g.aspect < bore * (1.55 - depth) * (0.4 + n) && ripple > 0.62;
          const ink = gold ? '#f4b05a' : cold ? (ripple > 1.25 ? '#418a99' : '#234359') : '#d94b26';
          g.put(x, y, ripple > 1.4 ? '~' : ripple > 0.48 ? '=' : ripple > 0 ? '-' : '.', ink);
        } else if (y >= roof) {
          const lit = !stack && x % 2 && y % 2 && n > 0.48;
          if (lit) g.put(x, y, 'o', cold ? '#dcaa62' : '#ff6630');
          else if (y === roof && growth > 0.5) g.put(x, y, n > 0.4 ? '&' : '%', '#407d67');
          else g.put(x, y, stack ? '|' : n > 0.43 ? '#' : ':', cold ? '#284e60' : '#692e32');
        } else if (y === roof - 1 && stack) {
          g.put(x, y, '=', cold ? '#508676' : '#ff8b32');
        } else if (Math.abs(y - cloud) < h * 0.065 * n || Math.abs(y - cloud - h * 0.28) < h * 0.032 * n) {
          g.put(x, y, n > 0.78 ? '~' : '-', cold ? '#476778' : '#783933');
        } else if (n > 0.94 && !cold) {
          g.put(x, y, n > 0.99 ? '+' : '.', '#be5126');
        }
      }
    }
  }
  crucible(g, t, cx, sun, bore, water);
  if (t > 0.27) {
    for (let side = 0; side <= 1; side++) {
      const x = side ? w - tower - 1 : tower;
      spillway(g, x, lip, water, half, front, t);
      if (growth) grove(g, x, lip, Math.min(w * 0.202, half * 2), growth, side);
    }
  }
  if (t > 0.27) pitWall(g, t, water);
  if (t < breach + 1.19) arena(g, t, cx, axis, water);
  if (t < 1.05) shutters(g, t, cx, axis, bore);
  if (t > 7.34) {
    const drift = (t - 9) * 0.044;
    for (let i = 0; i < 3; i++) {
      const x = w * (0.36 + i * 0.075 + drift);
      const y = h * (0.48 + 0.026 * sin(i * 4 + drift * 30));
      g.write(x, y, i === 1 ? '\\_/' : '\\/', '#f9ca88');
    }
    blossoms(g, extras, water);
  }
}
