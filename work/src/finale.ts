import { noise, type Grid } from './world.ts';

const { abs, atan2, ceil, cos, floor, max, min, PI, round, sin, sqrt } = Math;
const sides = [-1, 1];
const ivory = '#fff7cf',
  honey = '#ffcf65',
  ember = '#ff792e',
  ice = '#e2ffff',
  blue = '#76cfff';

// A shell climbs during the last part of its cycle. Each spoke leaves its
// previous positions behind it, so the tails bend as the sparks lose lift.
const shells = [
  ['#85472a', ember, honey, ivory],
  ['#285d79', '#49aabb', '#69f6da', ice],
  ['#833749', '#ee6871', '#ffad86', ivory],
];
function bloom(g: Grid, t: number, lane: number, lanes: number) {
  const { cols: w, rows: h, aspect } = g;
  const i = abs(lane),
    cycle = t / 8 + 0.39 + lane * 0.187 + floor(i / 2) * 0.43,
    seed = floor(cycle) + lane * 107,
    p = (cycle - floor(cycle)) / 0.79;
  const x = w * (0.5 + (lane + 0.19 * (noise(seed, 1) - 0.5)) / lanes),
    y = h * (lane ? 0.21 + 0.16 * noise(seed, 2) : 0.274),
    radius = min(h * 0.268, (w * aspect * 0.51) / lanes) * (lane ? 0.62 + noise(seed, 3) * 0.26 : 1);
  const ink = shells[lane ? 1 + ((seed & 1) ^ Number(lane < 0)) : 0];
  if (p > 1) {
    const climb = (1 / 0.79 - p) * 3.76;
    for (let j = 5; j >= 0; j--) {
      const a = climb + (j * 2) / h;
      g.put(x + a * radius * 0.48, y + h * a * 0.47, j ? (j > 2 ? '.' : '|') : '*', ink[max(0, 3 - j)]);
    }
    return;
  }
  const rays = max(9, round(radius * 3.1));
  for (let j = 0; j < rays; j++) {
    const a = (2 * PI * j) / rays + seed * 0.73,
      dx = cos(a),
      dy = sin(a),
      speed = radius * (0.81 + 0.23 * noise(j, seed)),
      life = p + 0.16 * noise(j, seed + 14);
    if (life > 1.03) continue;
    const stroke = abs(dy) < 0.24 ? '-' : abs(dx) < 0.28 ? '|' : dx * dy < 0 ? '/' : '\\';
    for (let k = 4; k >= 0; k--) {
      const age = p - k * 0.052;
      if (age < 0) continue;
      const d = speed * age * (2 - age),
        light = max(0, 3 - ceil(k * 0.66) - floor(max(0, life - 0.53) * 7));
      g.put(
        x + (dx * d) / aspect,
        y + dy * d + radius * 0.64 * age * age,
        light === 0 ? '.' : k === 0 ? (j % 3 ? '*' : '+') : k === 1 && p < 0.57 ? stroke : "'",
        ink[light],
      );
    }
  }
  if (p < 0.52) g.put(x, y, p < 0.3 ? '*' : '+', ink[p < 0.3 ? 3 : 1]);
}

function road(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const groups = max(1, ceil(((w * aspect) / h - 0.86) / 1.7)),
    towers = 2 * groups + 1,
    shore = round(h * 0.83);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h * 0.62; y++) {
      const n = noise(x, y + 6);
      if (n > 0.968) {
        const lit = sin(x + y * 7 + t * 0.69) > 0.5;
        g.put(x, y, n > 0.997 ? '+' : '.', lit ? '#a7e0ed' : '#477d9c');
      } else if (n + y / h > 1.33) g.put(x, y, '.', '#244966');
    }
  }
  for (let i = -groups; i <= groups; i++) bloom(g, t, i, towers);

  // Cut the snowy range into fans of rock. A darker ridge in front carries
  // the watchfires, each on its own crest above the water.
  for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w,
      peak = u * (towers + 3) + 0.24,
      face = peak - round(peak),
      summit = 0.398 + noise(round(peak), 11) * 0.137,
      edge = round(h * (summit + 0.38 * abs(face) + 0.035 * noise(x, 3)));
    const bay = u * towers,
      slope = 2 * (bay - floor(bay)) - 1,
      base = h * (0.76 - 0.173 * abs(2 * u - 1)),
      crest = round(base + h * abs(slope) * (0.125 + 0.04 * noise(x, 4)));
    for (let y = edge; y < shore; y++) {
      const n = noise(x, y);
      if (y < crest) {
        const z = y / h - summit + 0.045,
          fold = sin((face * 7) / z + z * 8) + n,
          sun = face < z * (fold - 0.6) * 0.4;
        const snow = y === edge || z < 0.095 + fold * 0.053;
        g.put(
          x,
          y,
          snow ? (face < 0 ? '/' : '\\') : fold > 0.96 ? '%' : n > 0.52 ? ':' : '.',
          snow ? (sun ? '#b1e4eb' : '#558eab') : sun ? '#376985' : '#233c5d',
        );
      } else {
        const lit = abs(slope) + ((y - crest) / h) * 3 + 0.2 * n < 0.38;
        g.put(x, y, y === crest ? '^' : n > 0.57 ? ':' : '.', lit ? '#986145' : '#12303b');
      }
    }
    for (let y = shore; y < h; y++) {
      const v = (y - shore) / h,
        wave = noise(x >> 1, y) + 0.18 * sin(y * 3 + t + x * 0.51),
        gleam = wave - abs(slope) / (0.23 + v * 2);
      if (abs(u - 0.5) > 0.45 - 1.39 * v + wave * 0.043) {
        g.put(x, y, wave > 0.8 ? '"' : ':', '#13343d');
      } else {
        g.put(
          x,
          y,
          wave > 0.68 ? '=' : wave > 0.32 ? '-' : '.',
          gleam > 0.59 ? honey : gleam > 0.15 ? '#bc6640' : wave > 0.73 ? '#4a8c9e' : '#244359',
        );
      }
    }
  }
  for (let i = 0; i < towers; i++) {
    const u = (i + 0.5) / towers,
      x = round(u * w - 0.5),
      y = round(h * (0.76 - 0.173 * abs(2 * u - 1))),
      tall = h >= 19 && (i === 0 || i === towers - 1),
      top = y - (tall ? round(h * 0.108) : 1);
    if (tall) {
      for (let j = top + 1; j <= y; j++) g.write(x - 2, j, '|#:#|', '#746052');
      g.put(x, top + 2, '|', honey);
      g.write(x - 3, top, '\\_===_/', '#be703c');
      g.write(x - 2, top - 1, '({@})', ember);
      g.put(x + sin(t * 1.7 + i), top - 3, "'", honey);
    } else g.write(x - 1, top, '\\=/', ember);
    g.put(x, top - 1, '*', ivory);
    g.put(x + 0.57 * sin(t * 1.46 + i), top - 2, tall ? '^' : "'", honey);
  }
  // Dark, close firs frame the strip of reflected light.
  for (const side of sides) {
    for (let i = 0; i < w * 0.16; i += 3) {
      const x = side < 0 ? i : w - 1 - i,
        height = ceil(h * (0.12 + 0.21 * noise(i, side)) * (1 - (4 * i) / w));
      for (let j = 0; j < height; j++) {
        const spread = floor(j * 0.54 * (j % 3 ? 1 : 0.63));
        for (let k = -spread; k <= spread; k++) {
          g.put(
            x + k,
            h - height + j,
            k < 0 ? '/' : k > 0 ? '\\' : '^',
            abs(k) === spread ? '#327078' : '#0c2027',
          );
        }
      }
    }
  }
}

const curtain = ['#282854', '#4c3b8a', '#8c60cb', '#a798fe', '#5bcdf8', '#4feddf', '#b5ffdb'];
const flagship = [
  '   ._',
  '    \\ `-.._',
  '  ___\\     `--.__',
  '<:====:==((@))====>',
  "  `--/_____..--'",
  "    /_.-'",
];
const escort = ['  \\`-.._', '<:==(@)==>', "  /_.-'"];
const swift = ['  ._', '<=(@)>', "  '-"];

function siege(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  const sun = 0.799 * w,
    radius = min(0.132 * h, 0.088 * w * g.aspect),
    dawn = round(h * 0.743);
  for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w,
      bend = u * 12 + 0.34 * t,
      fold = bend + 1.1 * sin(bend + 0.21 * t),
      hem = h * (0.285 + 0.128 * sin(fold) + 0.09 * cos(2.2 * fold) + 0.041 * sin(39 * u - t * 0.18)),
      shaft = noise(x, 23) * 0.28 + 0.086 * cos(8 * fold - 0.23 * t),
      limb = round(h * (0.686 + 0.79 * (u - 0.46) ** 2)),
      dx = ((x - sun) * g.aspect) / radius;
    for (let y = 0; y < h; y++) {
      const n = noise(x, y),
        d = y - limb,
        glow = abs(dx) + 0.113 * d;
      if (d >= 0) {
        if (d < 2) {
          g.put(x, y, d ? '~' : '=', glow < 1.28 ? ivory : d ? '#419cef' : ice);
          continue;
        }
        // Wind shears long banks of cloud above the amber archipelagos.
        const sea = sin(21 * u + 0.34 * d) + 0.59 * sin(44 * u - 1.5 * d) + n;
        const cloud = sin(d * 2.7 + 1.6 * sin(u * 15 + t * 0.052)) + noise(x >> 2, y);
        if (sea > 1.23 && n > 0.74) g.put(x, y, n > 0.94 ? '*' : '.', n > 0.88 ? honey : '#bd766b');
        else if (cloud > 0.93)
          g.put(x, y, cloud > 1.5 ? '=' : '-', glow < 1.4 ? '#ff9791' : d < 5 ? '#707eda' : '#414782');
        else g.put(x, y, sea > 0.83 ? ':' : '.', d < 4 ? '#3654a2' : '#212c55');
        continue;
      }
      const r2 = dx * dx + ((y - dawn) / radius) ** 2;
      if (r2 < 1) {
        g.put(x, y, r2 > 0.8 ? '%' : '@', y < dawn ? ivory : '#ffcb87');
      } else if (y === dawn && abs(dx) < 2.8) {
        g.put(x, y, '-', '#ff94be');
      } else if (r2 < 2.7 && n > (r2 - 1) * 0.52) {
        g.put(x, y, r2 < 1.56 ? ':' : '.', '#c36591');
      } else if (n > 0.974) {
        g.put(x, y, n > 0.997 ? '*' : '.', sin(x * 5 + y + t) > 0.45 ? ice : blue);
      } else if (d === -1) {
        g.put(x, y, '-', '#786de0');
      } else {
        const rise = (hem - y) / h,
          light = 0.76 + shaft - (rise < 0 ? -rise * 16 : rise * 3.2) + 0.11 * n;
        if (light > 0) {
          const i = min(6, floor(light * 6.3));
          g.put(x, y, i === 6 ? '~' : i > 3 ? '|' : i > 1 ? ':' : '.', curtain[i]);
        }
      }
    }
  }

  // Fly in echelon. Anchor the little swept wings at their engine nozzles.
  const count = w >= 83 && h >= 20 ? 2 : 1;
  for (let i = -count; i <= count; i++) {
    const row = abs(i),
      hull = !row && w >= 82 && h >= 17 ? flagship : row === 2 || (row && w < 82) ? swift : escort,
      x = round(w * (0.54 - 0.145 * row + 0.024 * sin(t * 0.32 - row * 0.71))),
      y = round(h * (0.353 + 0.142 * i) + 0.65 * sin(t * 0.7 + row));
    for (let k = 1; k <= x; k++) {
      const age = k / w,
        v = y + h * age * (0.16 + 0.13 * sin(age * 9 - t * 0.35 + i));
      g.put(x - k, v, k < 5 ? '=' : age > 0.24 ? '.' : '-', k < 4 ? ice : k < 9 ? '#38edff' : '#5085d1');
    }
    for (let j = 0; j < hull.length; j++) {
      const line = hull[j],
        dy = j - floor(hull.length / 2);
      for (let k = 0; k < line.length; k++) {
        const ch = line[k];
        if (ch === ' ') continue;
        g.put(x + k, y + dy, ch, ch === '@' ? honey : ch === ':' ? '#38edff' : dy > 0 ? '#8297ff' : ice);
      }
    }
  }
}

const white = '#ffffff',
  silver = '#bcbcbc',
  stone = '#777777',
  ash = '#454545',
  soot = '#232323';

// One half of a processional court, reflected about the exact cell or cell
// boundary at the centre. Each successive bay gains both width and height.
function maze(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const axis = (w - 1) / 2,
    sill = round((h - 1) * 0.68),
    spring = round(h * 0.414),
    r = min(h * 0.154, w * aspect * 0.113),
    start = (r * 1.65) / aspect,
    span = max(1, axis - start),
    bays = max(1, round(span / max(8, 0.33 * h)));
  for (let x = 0; x <= axis; x++) {
    const distance = axis - x,
      u = distance * aspect,
      across = max(0, (distance - start) / span),
      index = min(bays - 1, floor(((sqrt(0.36 + 1.6 * across) - 0.6) * bays) / 0.8)),
      depth = index / bays,
      width = (span * (0.6 + 0.8 * depth + 0.4 / bays)) / bays,
      offset = distance - start - span * depth * (0.6 + 0.4 * depth),
      shaft = abs(offset / width - 0.63),
      cap = round(h * (0.239 - depth * 0.26)),
      foot = round(h * (0.693 + depth * 0.306)),
      trim = max(1, round((foot - cap) * 0.094));
    for (let y = 0; y < h; y++) {
      const n = noise(x, y),
        v = (y - sill) / max(1, h - 1 - sill),
        stair = distance - (start * 0.83 + v * (0.382 * w - start * 0.83));
      let ch = ' ',
        color = soot;
      if (y >= sill && stair <= 1.5) {
        // Gradually open the treads towards the viewer. Light runs down
        // the polished centre, leaving a dark inlaid border on either side.
        const tread = floor((y - sill) * (1 - 0.31 * v)),
          lit = sin(4 * v - t * 0.76) * 0.15 + n * 0.18 - distance / (start + v * w * 0.44);
        if (stair > -0.7) {
          ch = '/';
          color = stair > 0.6 ? ash : silver;
        } else {
          ch = y === sill || tread % 2 === 0 ? '=' : '-';
          color = lit > -0.15 ? white : lit > -0.42 ? silver : tread % 2 ? ash : stone;
        }
      } else if (y > sill && (distance < start || y > foot)) {
        const joint = (distance / (v + 0.32)) % 9;
        ch = joint < 1 ? '/' : n > 0.75 ? '_' : '.';
        color = joint < 1 ? stone : ash;
      } else if (distance < start) {
        const rise = max(0, spring - y),
          d = sqrt(u * u + rise * rise) / r,
          angle = atan2(u, rise),
          seam = abs(sin(10 * angle));
        if (d < 1) {
          const mist = sin(y * 0.74 + u * 0.3 + t * 0.61) * 0.1 + n * 0.13 + d;
          ch = mist < 0.62 ? '@' : mist < 0.89 ? '#' : '%';
          color = mist < 1.02 ? white : silver;
        } else if (d < 1.13 || (d > 1.39 && d < 1.53)) {
          ch = angle < 0.48 ? '_' : angle < 1.11 ? '/' : '|';
          color = d < 1.13 ? white : silver;
        } else if (d < 1.39) {
          ch = rise ? (seam < 0.27 ? '\\' : '#') : y % 3 ? ':' : '=';
          color = seam < 0.27 ? stone : ash;
        } else if (rise && seam < 0.28) {
          ch = angle < 0.34 ? '|' : angle < 1.15 ? '\\' : '-';
          color = d < 1.96 ? silver : d < 2.4 ? stone : ash;
        } else if (n > 0.87) ch = '.';
      } else {
        const band = min(y - cap, foot - y);
        if (band < 0) {
          ch = y === cap - 1 ? '=' : y % 3 ? ':' : '-';
          color = y === cap - 1 ? stone : soot;
        } else if (band < trim && shaft < 0.38 - (0.11 * band) / trim) {
          ch = band === 0 ? '=' : band === 1 ? 'o' : '-';
          color = band === 0 ? silver : band === 1 ? stone : ash;
        } else if (shaft < 0.228) {
          const flute = round(offset - width * 0.41);
          ch = flute % 2 ? ':' : '|';
          color = flute === 0 ? silver : flute % 2 ? ash : stone;
        } else if (abs(offset - width * 0.13) <= 0.49 && y < cap + (foot - cap) * 0.43) {
          const drop = ceil(cap + (foot - cap) * 0.43) - y;
          ch = drop === 1 ? '*' : drop === 2 ? '+' : ':';
          color = drop === 1 ? white : drop === 2 ? silver : ash;
        } else {
          const dust = noise(x + 73, floor(y + t * (0.36 + depth * 0.38)));
          if (dust > 0.94) {
            ch = '.';
            color = dust > 0.985 ? silver : stone;
          }
        }
      }
      if (ch !== ' ') {
        g.put(x, y, ch, color);
        g.put(w - 1 - x, y, ch === '/' ? '\\' : ch === '\\' ? '/' : ch, color);
      }
    }
  }
}

const brass = ['#793326', '#bf5526', '#f58b2f', '#ffc544', '#ffe790', '#fff9db'];

// Streams of hot filings peel off the rim in long ballistic arcs. The two
// sprays have different seeds, but share the same points of contact.
function sparks(g: Grid, t: number, r: number) {
  const { cols: w, rows: h, aspect } = g;
  for (const side of sides) {
    for (let i = 0; i < w * 1.1; i++) {
      const seed = i * side,
        p = (noise(seed, 3) + t * (0.091 + noise(seed, 8) * 0.092)) % 1,
        high = i % 3 !== 0,
        rise = (high ? 0.22 : 0.09) + noise(seed, 14) * (high ? 0.3 : 0.14),
        reach = (0.22 + 0.37 * noise(seed, 17)) * w,
        x = (w - 1) / 2 + side * ((r * 0.77) / aspect + p * reach),
        y = h * ((high ? 0.39 : 0.86) + p * (high ? 0.54 : 0.23) - 4 * p * (1 - p) * rise),
        light = min(5, floor((1 - p) * 4.3 + noise(seed, 21) * 1.9));
      if (i % 6 === 0) {
        const down = p > 0.37 ? 1 : -1;
        g.put(x - side, y - down * 0.56, side === down ? '\\' : '/', brass[max(0, light - 2)]);
      }
      g.put(x, y, i % 11 === 0 ? '*' : i % 4 === 0 ? '+' : '.', brass[light]);
    }
  }
}

function kiln(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  const r = min(h * 0.414, w * aspect * 0.242),
    wing = w * 0.467 - (r * 0.82) / aspect;
  sparks(g, t, r);
  for (let x = 0; x < w; x++) {
    const dx = x - (w - 1) / 2,
      u = (dx * aspect) / r,
      a = abs(u),
      span = (abs(dx) - (r * 0.82) / aspect) / wing;
    for (let y = 0; y < h; y++) {
      const v = (y - (h - 1) / 2) / r,
        b = abs(v),
        d = sqrt(a * a + b * b),
        shine = cos(u * 4 - v * 2 - t * 0.6) > 0.65 ? 1 : 0;
      if (d > 1.08) {
        // Four overlapping, swept plates, chamfered along the upper edge.
        const plate = (v + 0.41 + span * 0.59) / 0.32,
          j = floor(plate),
          bevel = plate - j,
          tip = 1 - 0.118 * j - bevel * 0.18;
        if (span < 0 || j < 0 || j > 3 || span > tip || bevel > 0.87) continue;
        if (bevel > 0.7) {
          g.put(x, y, '=', span > tip - 0.14 ? '#56ebf2' : '#23768a');
        } else {
          const edge = bevel < 0.23 || span > tip - 0.025,
            cut = span < 0.22 - 0.11 * bevel;
          g.put(x, y, edge ? '=' : cut ? '#' : dx < 0 ? '\\' : '/', brass[shine + (edge ? 4 : cut ? 1 : 2)]);
        }
        continue;
      }
      const angle = atan2(b, a),
        tooth = cos(24 * angle),
        contour = a < d * 0.43 ? '=' : b < d * 0.43 ? '|' : u * v < 0 ? '\\' : '/';
      if (d > 0.97) {
        if (tooth > -0.12) g.put(x, y, '#', tooth > 0.84 ? '#78949b' : '#445566');
      } else if (d > 0.772) {
        const rim = d > 0.913 || d < 0.816,
          stud = !rim && tooth > 0.81;
        g.put(x, y, rim ? contour : stud ? 'o' : '#', brass[shine + (rim ? 4 : stud ? 3 : v < 0 ? 2 : 1)]);
      } else {
        // Eight facets: four long compass points and four shorter diagonals.
        const axial = max(a, b) + 3.6 * min(a, b),
          diagonal = (a + b + 2.8 * abs(a - b)) * 0.93,
          cut = min(axial, diagonal);
        if (a + b < 0.226) g.put(x, y, d < 0.115 ? '@' : '*', ivory);
        else if (cut < 0.776) {
          const lit = axial < diagonal ? (a > b ? v < 0 : u < 0) : b > a;
          g.put(x, y, cut > 0.64 ? contour : lit ? '#' : '%', brass[shine + (cut > 0.64 ? 4 : lit ? 3 : 1)]);
        } else {
          g.put(x, y, tooth > 0.81 ? ':' : '.', tooth > 0.81 ? '#aa4931' : '#46272b');
        }
      }
    }
  }
}

export { road, siege, maze, kiln };
