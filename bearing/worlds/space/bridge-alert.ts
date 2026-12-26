import { wings } from './siege.ts';
import { noise, type Grid } from '../world.ts';

const { abs, cos, floor, max, min, round, sin, sqrt } = Math;
const dark = '#242c48', steel = '#566988', blue = '#8aabd4', light = '#c5dcf8', ice = '#f0fbff';
const scarlet = '#ff4559', amber = '#ffbc71';
const sides = [-1, 1];
const metal = [dark, '#34425f', steel, '#7188ae', blue, light, ice];
const skin = ['#7e2d32', '#a43931', '#ca5032', '#e76c3d', '#fa8750', '#ffa568', '#ffc18b', '#ffe7bc'];
const grain = [':i;', 'i;=', 'sx+', 'oXO', 'X%8', '8#%', '8#M', 'MW@'];
const ease = (t: number, a: number, b: number) => {
  const u = max(0, min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

function stars(g: Grid, pan: number) {
  for (let i = 0; i < g.cols * g.rows / 16; i++) {
    const x = (noise(i, 82) * g.cols + pan) % g.cols;
    g.put(x, noise(i, 24) * g.rows, i % 17 ? '.' : '+', i % 7 ? steel : light);
  }
}

// A bank of windows, rim light from camera right and ships passing *behind*
// the close-up. The two streaks cross at different heights and speeds.
const passing = ['     ____', '  __/##/==', '<___=====[]', '    `--\\'];
function windowView(g: Grid, t: number) {
  const { cols: w, rows: h } = g;
  stars(g, t * .7);
  for (let i = 0; i < 3; i++) {
    const u = 1.04 - (t - i * .81) * .90;
    if (u < -.2 || u > 1) continue;
    const x = round(w * u), y = round(h * (.20 + .59 * u));
    for (let j = 0; j < passing.length; j++) g.write(x, y + j, passing[j], j === 2 ? light : steel, true);
    g.write(x + 9, y + 1, '*--', amber);
    g.write(x + 9, y + 2, '*--', scarlet);
  }
  const side = round(w * (.175 - .33 * t));
  g.line(side - 3, h * .52, side + 4, h * .31, '/', light);
  g.line(side - 2, h * .35, side + 2, h * .48, '\\', steel);
  g.line(side + 1, h * .31, side + 5, h * .44, '\\', blue);
  const arch = round(.16 * h);
  for (let x = 0; x < w; x++) {
    const top = arch + round(h * .036 * sin(4.25 * x / w));
    for (let y = 0; y <= top; y++) {
      const seam = y === top || y === round(.33 * top);
      g.put(x, y, seam ? '=' : y < 2 ? '_' : ':', seam ? blue : steel);
    }
  }
  for (let y = 0; y < h; y++) {
    const offset = floor(w * (.64 + .32 * sqrt(y / h)));
    for (let x = offset; x < w; x++) {
      const bevel = x - offset;
      g.put(x, y, bevel < 2 ? '\\' : bevel < 5 ? '#' : bevel % 9 ? ':' : '|', bevel < 2 ? light : bevel < 5 ? steel : blue);
    }
  }
  g.write(w * .77, 0, '[####]', t > .64 && t < 1.46 ? scarlet : '#753449');
}

// Half-widths from crown to chin. One section per twentieth of the head;
// the brow, snout and jaw move independently of the high, rounded cranium.
const profile = [.085, .153, .202, .259, .295, .324, .34, .344, .337, .32, .31,
  .301, .289, .281, .278, .273, .265, .243, .202, .155, .054];

function tunic(g: Grid, cx: number, top: number, size: number, alarm: boolean) {
  const scale = size / g.aspect;
  const neck = top + size * .64;
  // The curved stem and receiver on the back of the command chair.
  g.line(cx - .35 * scale, neck, cx - .49 * scale, neck - .07 * size, '#', steel);
  g.line(cx - .49 * scale, neck - .07 * size, cx - .50 * scale, neck - .22 * size, '|', blue);
  for (let y = round(neck); y < g.rows; y++) {
    const v = (y - neck) / size;
    const width = .25 + .66 * sqrt(max(0, v));
    for (let x = -floor((width + .28 * v) * scale); x < (width - .27 * v) * scale; x++) {
      const u = x / scale;
      const collar = (u + .015) ** 2 + (v - .07) ** 2;
      const n = noise(x, y);
      const fold = abs(u + .49 + v * .19) < .018;
      const intensity = min(6, max(2, floor(5.1 + u * 3 + n + .5 * sin(8 * u))));
      const ink = collar < .09 ? steel : collar < .122 ? ice : fold ? blue : alarm && u < -.22 ? '#e6928f' : metal[intensity];
      g.put(cx + x, y, collar < .122 ? '=' : fold ? '\\' : n < .4 ? '#' : 'M', ink);
    }
  }
  g.write(cx + scale * .095, top + 1.17 * size, '[#|:]', amber);
}

// Heavy sloping lids over dark, side-facing eyes. Foreshorten the far eye
// as the head turns; keep a glint and a pale lower crescent at phone sizes.
function eye(g: Grid, x: number, y: number, size: number, side: number, turn: number) {
  const rx = max(3, size * (.132 - side * turn * .031) / g.aspect);
  const ry = max(2, size * (.151 - side * turn * .014));
  for (let j = -round(ry * 1.25); j <= ry * 1.25; j++) {
    for (let i = -round(rx); i <= rx; i++) {
      const u = i / rx, v = j / ry + .34 * u;
      const rim = u * u + v * v;
      if (rim > 1.06) continue;
      let ink: string, c: string;
      const lens = ((u - .065) / .71) ** 2 + ((v - .19) / .58) ** 2;
      if (v >= -.045 && lens < 1.08) {
        if (lens > .55 && v > .26) { c = 'O'; ink = '#ffdeab'; }
        else if (lens > .38) { c = 'o'; ink = '#d69044'; }
        else { c = '@'; ink = '#201720'; }
      } else if (rim > .80) {
        c = u * side > 0 ? ')' : '(';
        ink = v > 0 ? skin[2] : skin[6];
      } else if (v < -.08) {
        const pleat = floor((v + .18 * u * u) * 11);
        c = v > -.34 ? '=' : side < 0 ? '\\' : '/';
        ink = skin[pleat % 3 ? 4 : 2];
      } else { c = '%'; ink = skin[1]; }
      g.put(x + i * side, y + j, c, ink);
    }
  }
  g.put(x + .32 * rx * side, y, '*', ice);
}

function ackbar(g: Grid, t: number) {
  windowView(g, t);
  // Look right, articulate the two beats of the warning, close, then turn
  // sharply left. Keep the white shoulders planted while the face pivots.
  const turn = .94 * ease(t, .64, .96) - .85 * ease(t, 1.46, 1.68) - 1.12 * ease(t, 1.71, 2.02);
  const jaw = .65 * (ease(t, .73, .90) - ease(t, .94, 1.08)) + ease(t, 1.09, 1.25) - ease(t, 1.39, 1.59);
  const { cols: w, rows: h, aspect } = g;
  const size = min(h * .70, w * aspect * .77);
  const scale = size / aspect;
  const cx = round(.421 * w);
  const top = max(1, round(h * .058 + sin(t * 4) * .021 * size - turn * turn * size * .023));
  tunic(g, cx, top, size, t > .72 && t < 1.46);
  for (let j = 0; j < size; j++) {
    const v = j / size;
    const k = floor(v * 20);
    const r = profile[k] + (profile[k + 1] - profile[k]) * (v * 20 - k);
    const shift = turn * (.10 * v - .046);
    const nose = turn * .109 * ease(v, .25, .65);
    for (let i = -floor(r * scale); i <= r * scale; i++) {
      const u = i / scale;
      const x = cx + round(shift * scale) + i;
      const y = top + j;
      const depth = sqrt(max(0, 1 - (u / r) ** 2));
      const s = u - nose, a = abs(s);
      const n = noise(i, j);
      const ridge = .08 + .042 * sin(v * 5) - turn * .04;
      const high = 1.66 * depth + 1.54 * n + (u > ridge ? 1.4 : 0);
      let tone = min(6, max(0, floor(1.2 + high + u * 2 - 1.42 * v)));
      let c = grain[tone][floor(n * 3)];
      const edge = r - abs(u);
      const crease = abs(a - (.132 + (v - .49) * .34));
      if (edge * scale < 1.1) {
        c = (i < 0) === (v < .35) ? '/' : '\\';
        tone = v < .36 || u > 0 ? 6 : 2;
      } else if (v < .45 && abs(u + .24 + (v - .33) * .55) < .016) {
        c = '/'; tone = 6;
      } else if (v > .452 && v < .703 && crease < .049) {
        c = s < 0 ? '/' : '\\';
        tone = crease < .021 ? 0 : s < 0 ? 7 : 5;
      } else if (v > .72 && a < .24) {
        const fold = sin((v - .52 * a + .025 * cos(s * 39)) * 79 + n);
        tone = max(0, min(6, floor(2.9 + fold * 1.75 + 7 * u - v)));
        c = a < .066 ? (fold > 0 ? 'x' : ':') : fold > .16 ? '=' : s > 0 ? '/' : '\\';
      }
      g.put(x, y, c, skin[tone]);
    }
  }
  for (const side of sides) {
    eye(g, round(cx + scale * (side * (.343 - turn * turn * .037) + turn * .016)),
      round(top + size * (.525 - side * turn * .043)), size, side, turn);
  }

  // The upper lip is a single high arch. Only the lower jaw drops; the
  // diagonal gill folds and paired nostril slits stay anchored to the snout.
  const middle = cx + round(scale * turn * .125);
  const reach = max(3, round(scale * (.195 - .024 * turn * turn)));
  for (let i = -reach; i <= reach; i++) {
    const u = i / reach;
    const lip = top + round(size * (.649 + .104 * u * u - turn * u * .036 - jaw * .035));
    const gap = round(jaw * size * .125 * (1 - u * u));
    g.put(middle + i, lip - 1, abs(u) < .44 ? '=' : u < 0 ? '/' : '\\', skin[6]);
    for (let j = 0; j <= gap; j++)
      g.put(middle + i, lip + j, j === 0 ? '=' : '#', j === gap && gap > 1 ? '#8f302c' : '#290f18');
    g.put(middle + i, lip + gap + 1, abs(u) > .75 ? (u < 0 ? '(' : ')') : '~', skin[jaw > .2 ? 6 : 4]);
  }
}

const interceptors = [
  wings('\\    ', ' `(@/', '   [#', ' .(@\\', '/    '),
  wings('|        ^', '`==--(@)/A', '     --=[#', '.==--(@)\\V', '|         '),
  wings(' |              ', '-+-.            ', '  `===.__      ^', '       `==(@) /A', '          \\===[#', '          /===|_', '       .==(@) \\V', '  .===`         ', '-+-`            '),
];
const bombers = [
  [' |       |', '[@]--^--[@]', ' |  (o)  |'],
  wings(' _!_     ', '/###\\  .^', '[(@)]===#', '\\###/  `V', ' `!`     '),
  wings('   |          ', ' .-+-.        ', '/#===#\\      ^', '|#(@)#|=====[#', '\\#===#/     \\V', ' `-+-`        ', '   |          '),
];
const destroyer = ['       _|_', '   ___/[]\\___', '<==============>'];
function flyby(g: Grid, t: number) {
  const { cols: w, rows: h, aspect } = g;
  stars(g, -t * .7);
  for (let i = 0; i < 15; i++) {
    const x = w * (.50 + .48 * noise(i, 69) - t * .08);
    const y = h * (.08 + .26 * noise(i, 22));
    g.write(x - 1, y, i % 3 ? '-^-' : '<=>', i % 4 ? steel : blue);
  }
  for (let j = 0; j < destroyer.length; j++) g.write(w * (.844 - t * .08) - 7, h * .195 + j, destroyer[j], j === 2 ? light : blue, true);

  // The Falcon crosses the lens from the left, banked so we see the oval
  // hull edge-on. The bright engine strip follows the rim, not a bounding box.
  const p = max(.005, t / 2.25);
  const cx = w * (.68 - .86 / (1 + p * 10));
  const cy = h * (.30 + .25 / (1 + p * 4));
  const radius = max(1.4, h * .99 / (1 + 21 * p));
  const angle = .73 - .44 * p, c = cos(angle), s = sin(angle);
  for (let y = max(0, floor(cy - radius)); y <= min(h - 1, cy + radius); y++) {
    for (let x = max(0, floor(cx - radius / aspect)); x <= min(w - 1, cx + radius / aspect); x++) {
      const dx = (x - cx) * aspect / radius, dy = (y - cy) / radius;
      const u = dx * c - dy * s, v = (dy * c + dx * s) * 2.7;
      const r = u * u + v * v;
      if (r > 1 || (u > .7 && abs(v) < .18)) continue;
      const engine = v < -.1 && r > .42;
      const k = floor(noise(round(u * 32), round(v * 10)) * 3);
      g.put(x, y, engine ? '@' : r > .8 ? '/' : 'x=#'[k], engine ? ice : metal[k + 2]);
    }
  }
  if (radius < 3) g.write(cx - 1, cy, '/@>', ice);

  // Stagger the pursuing fighters. Let the background show through every
  // space between foils, even on the large first frame of a close pass.
  for (let i = 0; i < 6; i++) {
    const age = t - 1.08 - i * .115;
    if (age < 0) continue;
    const near = 1 / (1 + 7 * age);
    const side = i % 2 ? 1 : -1;
    const x = w * (.70 + side * (.034 + .48 * near) - .032 * i);
    const y = h * (.19 + .68 * near + (i % 3) * .081);
    const heavy = i % 3 === 1;
    const glow = heavy ? amber : scarlet;
    if (near < .155) {
      g.write(x - 2, y, '*-+-*', glow);
      continue;
    }
    const size = near < .29 || w < 76 ? 0 : near < .49 || w < 112 ? 1 : 2;
    const craft = (heavy ? bombers : interceptors)[size];
    for (let j = 0; j < craft.length; j++) {
      const row = craft[j];
      for (let k = 0; k < row.length; k++) {
        const ch = row[k];
        if (ch === ' ') continue;
        const dx = k - floor(row.length / 2);
        const b = y + j - floor(craft.length / 2) + round(side * near * dx * .48);
        const engine = ch === '@' || ch === '(' || ch === ')';
        g.put(x + dx, b, ch, engine ? glow : j < craft.length / 2 ? light : blue);
      }
    }
  }
}

// Open on Ackbar and cut to the squadron as he finishes turning.
export function bridgeAlert(g: Grid, t: number) {
  if (t < 2.1) ackbar(g, t);
  else flyby(g, t - 2.1);
}
