import { noise, type Grid, type Site } from './world.ts';

const { abs, atan2, cos, floor, hypot, max, min, round, sin, sqrt } = Math;

function signals(g: Grid, s: Site, light: string, accent: string, dim: string) {
  const { x, y, selected, done, total } = s;
  if (selected) {
    g.write(x - 11, y, '->', light);
    g.write(x + 10, y, '<-', light);
  }
  if (s.main) g.write(x - 9, y - 3, '-*-', light);
  if (s.active) {
    g.write(x + 6, y - 3, '|>>', accent);
    g.put(x + 6, y - 2, '|', light);
  }
  // One lamp per step until the strand fills. Keep partial progress distinct at both ends.
  const count = min(9, total);
  const lit = done === total ? count : done ? min(count - 1, max(1, round((count * done) / total))) : 0;
  for (let i = 0; i < count; i++) {
    const dx = (i - (count - 1) / 2) * (count <= 6 ? 2 : 1);
    g.put(x + dx, y + 3, i < lit ? '*' : 'o', i < lit ? accent : dim);
  }
}

const worlds = [
  ['.-"""-.', '/~==--.:\\', '|%#~~=--::|', '|--==~~:::|', '\\%*+:..:/', "'-...-'"],
  ['.-"""-.', '/o@%%*::\\', '|@###o%+::|', '|%O%#*::o.|', '\\#%o+::./', "'-...-'"],
  ['.-"""-.', '/##~%*:.\\', '|~@%~~*:::|', '|~=%@%~:..|', '\\~~%#*:./', "'-...-'"],
];

function planet(g: Grid, s: Site, index: number) {
  const { x, y, selected } = s;
  const kind = index % worlds.length;
  const warm = kind === 1;
  const rim = selected ? '#edffff' : warm ? '#f7b793' : '#91dae4';
  const day = selected ? '#63f5ff' : warm ? '#ce806b' : '#4fabbd';
  const night = warm ? '#8a5263' : '#42648a';
  const ring = selected ? '#ffcc9a' : warm ? '#86ccdf' : '#dc987f';
  const slope = kind === 2 ? 1.55 : -1.45;
  // Lay the far arc behind the limb, then bring the near arc across the cloud bands.
  for (let side = -1; side <= 1; side += 2) {
    if (side === 1) {
      for (const [j, row] of worlds[kind].entries()) {
        for (let i = 0; i < row.length; i++) {
          const dx = i - floor(row.length / 2);
          const edge = !i || i === row.length - 1 || !j || j === 5;
          g.put(x + dx, y + j - 3, row[i], edge ? rim : dx + j * 0.5 > 2 ? night : day);
        }
      }
    }
    for (let dx = -9; dx <= 9; dx++) {
      const u = dx / 9;
      const dy = slope * u + side * 1.35 * sqrt(1 - u * u) - 0.45;
      const ch = dx === -9 ? '(' : dx === 9 ? ')' : "'-_"[floor((dy - round(dy) + 0.5) * 3)];
      if (!warm || dx % 2 === 0) g.put(x + dx, y + dy, warm ? '.' : ch, side < 0 ? night : ring);
    }
  }
  g.put(x - 8, y - slope - 1, warm ? 'O' : 'o', ring);
  if (warm) g.put(x + 8, y + 1, 'o', rim);
  signals(g, s, rim, selected ? '#ffd3a0' : '#ffab78', '#557e97');
}

const peach = ['#503449', '#98596a', '#df9578'];
const cyan = ['#243956', '#356b88', '#63b8cd'];

export function starMap(g: Grid, sites: readonly Site[]) {
  const { cols: w, rows: h, aspect } = g;
  // Keep the galactic nucleus in a gap between worlds, not behind a caption.
  let cx = 0,
    cy = 0,
    best = -Infinity;
  for (let y = round(h * 0.33); y <= h * 0.67; y += 2) {
    for (let x = round(w * 0.33); x <= w * 0.67; x += 3) {
      let gap = 10;
      for (const s of sites) gap = min(gap, max((abs(x - s.x) - 12) * aspect, abs(y - s.y - 2) - 6));
      const score = gap - hypot((x - w / 2) * aspect, y - h / 2) * 0.35;
      if (score > best) {
        best = score;
        cx = x;
        cy = y;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x - cx) / (w * 0.52);
      const v = (y - cy + (x - cx) * aspect * 0.19) / (h * 0.47);
      const r = hypot(u, v);
      const phase = atan2(v, u) + r * 4.7 + 0.09 * sin(17 * u - 11 * v);
      const arm = abs(sin(phase));
      const dust = max(0, 1 - arm * 2.4) * max(0, 1.38 - r) + max(0, 1 - r * 3.8);
      const n = noise(x, y);
      if (n < 0.035) {
        g.put(x, y, n < 0.002 ? '+' : n < 0.006 ? '*' : '.', n < 0.005 ? '#a9cfde' : '#537691');
      } else if (n < dust + 0.045) {
        const ink = cos(phase) < 0 ? peach : cyan;
        const z = dust + noise(y, x + 81) * 0.5;
        const ch = z > 1.47 ? '*' : z > 1.14 ? '+' : z > 0.79 ? ':' : '.,`'[floor(3 * n)];
        g.put(x, y, ch, ink[z > 1.1 ? 2 : z > 0.68 ? 1 : 0]);
      }
    }
  }
  g.write(cx - 3, cy, '---*---', '#ffe2c7');
  g.put(cx, cy - 1, '|', '#ffb699');
  g.put(cx, cy + 1, '|', '#ffb699');
  sites.forEach((s, i) => planet(g, s, i));
}

const peaks = [
  ['   /\\', '  /\\/\\', ' /  \\%\\', '/_/\\_\\%\\'],
  ['  /\\', ' /~^\\', '/  \\%\\'],
  [' /\\', '/ \\%'],
];
const keeps = [
  ['     /\\', ' /\\ /==\\ /\\', '/__\\|[]|/__\\', '|[]|_nn_|[]|', '|__|/  \\|__|'],
  ['    |_|_|', ' /\\  |:|  /\\', '/__\\_|_|_/__\\', '|[]|nn_nn|[]|', '|__|__^__|__|'],
  ['     /\\', '    /  \\   )', ' /\\/ /\\ \\ (', '/_/_/  \\_\\ *', '||_|____|_||x'],
];

function settlement(g: Grid, s: Site, index: number) {
  const { x, y, selected } = s;
  const wall = selected ? '#ebffd3' : '#8fc395';
  const roof = selected ? '#ffcf71' : '#d99950';
  const shape = keeps[s.main ? 0 : 1 + (index % 2)];
  for (const [j, row] of shape.entries()) {
    for (let i = 0; i < row.length; i++) {
      const c = row[i];
      if (c === ' ') continue;
      const lit = '[]:*'.includes(c);
      g.put(x - 6 + i, y - 2 + j, c, lit ? '#ffbe58' : j < 3 ? roof : wall);
    }
  }
  g.write(x - 9, y + 2, '._/', wall);
  g.write(x + 7, y + 2, '\\_.', wall);
  signals(g, s, wall, '#ffb640', '#648464');
}

function coastline(u: number, h: number) {
  return h * (0.8 - 0.071 * sin(13 * u) + 0.028 * cos(41 * u));
}

export function rangeMap(g: Grid, sites: readonly Site[]) {
  const { cols: w, rows: h, aspect } = g;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    const east = w * (0.8 + 0.075 * sin(10 * v) + 0.03 * cos(34 * v));
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const south = coastline(u, h);
      const island = min(w * aspect, h) * (0.07 - hypot((u - 0.88) * 1.2, v - 0.81));
      const n = noise(x, y);
      const shore = max(island, min((east - x) * aspect, south - y)) + n * 1.2;
      if (shore < 0) {
        if (n < 0.055 || (shore > -2.2 && n < 0.45)) g.put(x, y, n < 0.018 ? '~' : '.', '#376b69');
      } else if (shore < 1.15) {
        g.put(x, y, n > 0.63 ? "'" : n > 0.28 ? '-' : '.', '#ad925a');
      } else {
        const woods = sin(24 * u + 3 * sin(12 * v)) + cos(22 * v - 5 * u) + sin(41 * u + 9 * v);
        if (woods > 0.85 && n < 0.34) {
          if (n < 0.046 && shore > 2) {
            g.put(x, y - 1, '^', '#81ac64');
            g.write(x - 1, y, '/|\\', '#4a8456');
          } else g.put(x, y, n < 0.12 ? 'A' : '^', n < 0.18 ? '#548853' : '#345b45');
        } else if (n > 0.91) g.put(x, y, n > 0.98 ? '"' : ',', '#425e3d');
      }
    }
  }
  // Two upland streams meet, then broaden into a single tidal channel.
  const fork = round(h * 0.51);
  for (const bank of [-1, 1]) {
    let last = 0;
    for (let y = round(h * 0.12); y <= (bank < 0 ? h : fork); y++) {
      const v = y / h;
      const u = 0.46 + ((bank * max(0, fork - y)) / h) * 0.57 + 0.04 * sin(18 * v) + 0.013 * cos(39 * v);
      if (y > fork && y > coastline(u, h) + 1) break;
      const x = round(w * u);
      if (last) g.line(last, y - 1, x, y, x === last ? '|' : x > last ? '\\' : '/', '#539a93');
      if (y > fork) g.put(x + 1, y, '~', '#386f70');
      last = x;
    }
  }
  // Broken ridgelines; foreground foothills overlap the shaded faces behind them.
  for (const start of [0.03, 0.48]) {
    for (let i = 0; i < w * 0.26; i += 4) {
      const x = round(w * start + i);
      const y = round(h * (0.16 + 0.07 * sin((16 * x) / w)) + 3 * noise(i, 16));
      const peak = peaks[floor(noise(x, 33) * peaks.length)];
      for (const [j, row] of peak.entries()) {
        g.write(x, y + j - peak.length, row, j < 2 ? '#9fa681' : '#677558', true);
      }
    }
  }
  sites.forEach((s, i) => settlement(g, s, i));
}
