import type { Grid } from '../world.ts';
import { full, guard, small, vanguard } from './fellowship.ts';

const { abs, floor, max, min, round, sin } = Math;
type Cast = typeof full;
type Print = Cast['gandalf'];
type Ink = readonly [string, string, string];
// Line, shadow and fine highlights. Let the ink carry the material, not a
// background fill: every visible mark in the clearing is a terminal glyph.
const grey: Ink = ['#96bbdd', '#52658e', '#c6d9ee'];
const beard: Ink = ['#daeaff', '#94a8c8', '#fff7dc'];
const skin: Ink = ['#ffb678', '#b55c3b', '#ffdc9c'];
const silver: Ink = ['#bfdcf4', '#566c95', '#f4fbff'];
const gold: Ink = ['#ffbd57', '#a3582e', '#fff199'];
const oak: Ink = ['#d78b49', '#81462e', '#ffc175'];
const green: Ink = ['#76ddb2', '#267566', '#bcffbc'];
const flax: Ink = ['#ffdd83', '#cca264', '#fff5c9'];
const chestnut: Ink = ['#c2876a', '#784534', '#fac988'];
const steel: Ink = ['#95a4c7', '#3e4b70', '#ced8ed'];
const russet: Ink = ['#ff8237', '#bb4620', '#ffc467'];
const leather: Ink = ['#c97a56', '#793825', '#ffbb77'];
const wine: Ink = ['#ed5550', '#a33037', '#ff9160'];

// The second drawing has the same costume seams at roughly 3/5 scale.
function gandalf(x: number, y: number) {
  if (y < 10) return grey;
  if (y >= 14 && y <= 16 && x >= (y === 15 ? 20 : 33)) return oak;
  if (y >= 17 && y <= 20 && x >= 31 && x <= 37) return skin;
  if (y >= 11 && y <= 13 && x >= 14 && x <= 26) return skin;
  if (y < 17 || (y < 27 && abs(x - 18) < min(9, 29 - y))) return beard;
  return grey;
}
function legolas(x: number, y: number, ch: string) {
  if (y < 14 && x < 14) return y < 11 || ch === 'X' ? gold : oak;
  if (y >= 4 && y <= 10 && x >= 21 && x <= 36) return skin;
  if (y <= 10 || (y <= 15 && x < 22) || (y <= 16 && x >= 26 && x < 32)) return flax;
  if (ch === '*' || ch === 'T') return gold;
  if (y >= 19 && y <= 22) {
    if (y === 21 && x >= 17 && x <= 22) return skin;
    if (y === 22 || (y >= 20 && (x < 10 || x > 30))) return gold;
  }
  if (x >= 35 && x < 42 && y >= 17 && y < 20) return skin;
  return x > 31 && y >= 20 ? oak : green;
}
function aragorn(x: number, y: number, ch: string) {
  if (y <= 12) return y > 4 && y < 10 && x >= 19 && x <= 32 ? skin : chestnut;
  if (ch === '*') return gold;
  if (y >= 19 && y <= 23) {
    if (x >= 35 && y <= 21) return leather;
    if (x >= 27 && x <= 34) return gold;
    if (x < 27 && y >= 20 && y < 23) return silver;
  }
  return x >= 22 && x <= 29 && y < 20 ? wine : steel;
}
function gimli(x: number, y: number, ch: string) {
  if (x >= 35 && y >= 8 && y <= 12) return x > 43 && x < 48 ? gold : silver;
  if (x >= 44 && y < 26) return oak;
  if (y < 8 || (y < 12 && abs(x - 25) > 7)) return '=<>-'.includes(ch) ? gold : silver;
  if (y <= 10) return skin;
  if (y < 21 && abs(x - 25) <= min(10, 32 - y)) return ch === '=' ? gold : russet;
  if (y < 20) return steel;
  return ch === '=' || ch === '<' || ch === '>' ? gold : leather;
}

type Costume = (x: number, y: number, ch: string) => Ink;
function stamp(
  g: Grid,
  art: Print,
  x: number,
  y: number,
  ink: Costume | Ink,
  facing = 0,
  light = 0,
  blink = -1,
) {
  const stride = facing && art.length > 10 && art.length <= 18 ? 1.75 : 1;
  for (let i = 0; i < art.length; i++) {
    const { text, left } = art[i];
    const row = y + i;
    for (let j = left; j < text.length; j++) {
      const ch = text[j];
      // An opaque face or cloak stops at its inked outline. Separate props
      // never get a backing, including the moving cloth and mug handle.
      if (ch === ' ') {
        if (typeof ink === 'function') g.put(x + j, row, ' ', '');
        continue;
      }
      const dyes = typeof ink === 'function' ? ink(round(j * stride), round(i * stride), ch) : ink;
      const shade = '#:;%'.includes(ch) ? 1 : '.-_=*o'.includes(ch) ? 2 : 0;
      const rim = facing === 1 ? text.length - 1 - j : j - left;
      const glow = facing && i > art.length / 2 && rim < light;
      g.put(x + j, row, blink === i && ch === 'o' ? '-' : ch, glow ? skin[shade] : dyes[shade]);
    }
  }
}

const bronze: Ink = ['#ffbd81', '#ae714b', '#ffdaae'];
const mail: Ink = ['#c5d7f6', '#8295c1', '#e6f4ff'];
const ranger: Costume = (x, row, c) => {
  if (row < 9) return row >= 3 && row <= 6 && x >= 7 && x <= 13 ? skin : bronze;
  if (c === '*' || c === '+' || c === '=') return gold;
  return x >= 8 && x <= 12 && row < 14 ? wine : mail;
};
const archer: Costume = (x, row, c) => {
  if (row >= 7 && x < 4) return oak;
  if (row >= 3 && row <= 6 && x >= 7 && x <= 13) return skin;
  if (row < 9 || (row < 13 && (x === 6 || x === 15))) return flax;
  return c === '*' || c === '=' ? gold : green;
};
const dwarfLord: Costume = (x, row, c) => {
  if (row < 4 || (row < 7 && abs(x - 10) > 5)) return c === '=' || c === '+' ? gold : silver;
  if (row < 7) return skin;
  if (c === '=') return gold;
  return abs(x - 10) <= (row < 12 ? 6 : 2) ? russet : steel;
};
const smallRanger: Costume = (_, row, c) => row < 5 ? (c === 'o' ? skin : bronze) : c === '*' ? gold : mail;
const smallArcher: Costume = (_, row) => row < 5 ? flax : green;
const smallWizard: Costume = (_, row) => row < 5 ? grey : beard;
const smallDwarf: Costume = (_, row) => row < 3 ? silver : russet;

// One slot per portrait, with the weapon on the outer side of its shoulder.
// Draw the arms over the cloaks, then the weapons and finally their grips.
export function salute(g: Grid, reveal: number, t: number, home: boolean) {
  const tall = g.cols >= 114 && g.rows >= (home ? 34 : 23);
  const cast = tall ? guard : vanguard;
  const pitch = min(tall ? 36 : 20, floor(g.cols / 4));
  const left = floor((g.cols - 4 * pitch) / 2);
  const height = cast.gandalf.length;
  const y = g.rows - 1 + round((1 - reveal) * (height + 3));
  const top = y - height + 1;
  const middle = floor(pitch / 2);
  const elf = left + middle + 1;
  const king = elf + pitch;
  const mage = left + 2 * pitch + middle - 1;
  const dwarf = mage + pitch - 1;
  const lift = round((tall ? 3 : 2) * (0.5 + 0.5 * sin(t * 2.9)));
  const edge = y - (tall ? 5 : 2);
  const grip = edge - floor(lift / 2);
  const bow = left + 1;
  const blade = left + pitch + 2;
  const staff = left + 3 * pitch - 2;
  const axe = left + 4 * pitch - 3;
  const shoulder = tall ? 9 : 4;
  const hilt = edge - lift - (tall ? 2 : 1);
  const tip = top - lift;
  const crown = top + 2 - lift;

  stamp(g, cast.legolas, elf - (tall ? 10 : 5), y - cast.legolas.length + 1, tall ? archer : smallArcher);
  stamp(g, cast.aragorn, king - (tall ? 10 : 5), y - cast.aragorn.length + 1, tall ? ranger : smallRanger);
  stamp(g, cast.gandalf, mage - (tall ? 11 : 5), top, tall ? gandalf : smallWizard, tall ? 1 : 0);
  stamp(g, cast.gimli, dwarf - (tall ? 10 : 5), y - cast.gimli.length + 1, tall ? dwarfLord : smallDwarf);

  g.line(bow, grip, elf - shoulder, edge + 1, '=', green[0]);
  g.line(blade + 1, hilt + 1, king - shoulder, edge, '\\', mail[2]);
  g.line(blade + 1, hilt + 2, king - shoulder, edge + 1, '#', steel[0]);
  g.line(staff, edge, mage + shoulder, edge + 1, '/', beard[1]);
  g.line(axe, grip, dwarf + shoulder, edge + 1, '/', steel[0]);

  const half = tall ? 6 : 3;
  for (let j = -half; j <= half; j++) {
    const row = grip - 1 + j;
    const curve = round((tall ? 3 : 2) * (j / half) ** 2);
    g.put(bow + (tall ? 3 : 2), row, '|', oak[2]);
    g.put(bow + curve, row, !j ? '}' : j < 0 ? '/' : '\\', gold[2]);
  }
  g.write(bow - 1, grip, '(#)', leather[2]);

  for (let row = tip + 1; row < hilt; row++) {
    if (tall) {
      g.put(blade - 1, row, '|', silver[0]);
      g.put(blade, row, ' ', '');
    }
    g.put(tall ? blade + 1 : blade, row, '|', silver[2]);
  }
  g.write(blade - 1, tip, '/^\\', silver[2]);
  g.write(blade - 2, hilt, '<=+=>', gold[0]);
  g.write(blade - 1, hilt + 1, '(#)', leather[2]);
  g.put(blade, hilt + 2, 'o', gold[0]);

  g.line(staff, top + 1, staff, y, '|', oak[2]);
  g.write(staff - 1, top, '\\|/', silver[2]);
  g.write(staff - 1, top + 1, '(*)', gold[2]);
  g.put(staff, top + 2, 'V', silver[2]);
  g.write(staff - 1, edge, '(#)', leather[2]);

  g.line(axe, crown, axe, y, '|', oak[0]);
  g.write(axe - 2, crown, '/   \\', silver[0], true);
  g.write(axe - 2, crown + 1, '#=*=#', silver[2]);
  g.write(axe - 2, crown + 2, '\\   /', silver[0], true);
  g.write(axe - 1, grip, '(#)', leather[2]);
}

function pipe(g: Grid, t: number, x: number, y: number) {
  g.put(x, y, '*', sin(t * 2.8) > 0 ? '#ffa633' : '#e55626');
  // A puff tightens into a ring, then breaks into two drifting arcs.
  const p = (t % 7) / 7;
  const dx = x + round(5 * p + sin(p * 8.5));
  const dy = y - 1 - round(9 * p);
  if (p < 0.3) {
    g.put(dx, dy, p < 0.12 ? '.' : 'o', beard[0]);
  } else if (p < 0.78) {
    const color = p < 0.56 ? grey[2] : grey[0];
    g.write(dx - 2, dy, '(   )', color, true);
    g.write(dx - 1, dy - 1, '.-.', color);
    g.write(dx - 1, dy + 1, "'-'", color);
  } else if (p < 0.95) {
    g.write(dx - 3, dy, '(    .', grey[1], true);
    g.write(dx, dy - 1, "'-.", grey[1]);
  }
}

// Ask for whole-pixel cells. Short landscapes need the compact cut even if
// they're wide; a tall phone has enough rows for two separate banks.
export function campSize(width: number, height: number) {
  const across = width >= height * 1.4;
  const large = across ? width >= 1000 && height >= 365 : width >= 630 && height >= 540;
  const cols = across ? (large ? 206 : 126) : large ? 132 : 78;
  const rows = across ? (large ? 45 : 30) : large ? 72 : 45;
  return max(4, min(12, floor(width / cols), floor((height * 0.59) / rows))) / 0.6;
}

function fletching(g: Grid, t: number, cast: Cast, x: number, y: number, glow: number) {
  const tiny = cast === small;
  const top = y - cast.legolas.length + 1;
  const left = x - (tiny ? 14 : 26);
  stamp(g, cast.legolas, left, top, legolas, 1, glow, t % 6.7 > 6.45 ? (tiny ? 4 : 6) : -1);
  // Legolas turns a fletched arrow in the light above the bow on his knees.
  const turn = (t + 3) % 12;
  const angle = turn < 3 ? sin((turn * Math.PI) / 3) : 0;
  const hand = left + (tiny ? 12 : 21);
  const arrow = top + (tiny ? 10 : 18) - round(2 * angle);
  const tip = hand + (tiny ? 10 : 19);
  g.line(hand - (tiny ? 5 : 8), arrow, tip, arrow, '-', oak[2]);
  g.write(hand - (tiny ? 6 : 9), arrow, angle > 0.5 ? '///' : '\\\\\\', flax[2]);
  g.put(tip, arrow, '>', silver[2]);
  g.write(hand - 1, arrow, tiny ? '(n)' : '(nn)', skin[0]);
  if (angle > 0.24) g.line(hand, arrow + 1, hand - 3, top + (tiny ? 11 : 19), '/', green[0]);
}

function whetstone(g: Grid, t: number, cast: Cast, x: number, y: number, glow: number) {
  const tiny = cast === small;
  const top = y - cast.aragorn.length + 1;
  const left = x - (tiny ? 14 : 25);
  stamp(g, cast.aragorn, left, top, aragorn, -1, glow, (t + 1) % 5.3 < 0.19 ? (tiny ? 4 : 6) : -1);
  // Aragorn's gauntlet carries a cloth down the blade and back.
  const p = min(1, (t % 13) / 4.8);
  const hand = left + round((tiny ? 4 : 7) + ((tiny ? 6 : 12) * (1 + Math.cos(p * 2 * Math.PI))) / 2);
  const edge = top + (tiny ? 12 : 21);
  g.line(left + (tiny ? 8 : 13), edge - (tiny ? 3 : 4), hand, edge - 1, '#', steel[0]);
  stamp(g, cast.polish, hand - (tiny ? 2 : 4), edge - (tiny ? 1 : 2), leather);
  if (p < 0.5) g.put(hand - (tiny ? 2 : 4), edge, '*', silver[2]);
}

function wizard(g: Grid, t: number, cast: Cast, x: number, y: number, glow: number) {
  const tiny = cast === small;
  const top = y - cast.gandalf.length + 1;
  const left = x - (tiny ? 14 : 19);
  stamp(g, cast.gandalf, left, top, gandalf, 1, glow, (t + 1) % 10 > 7.2 ? (tiny ? 6 : 11) : -1);
  const staff = left - (tiny ? 3 : 4);
  g.line(staff, top + 3, staff, y, '|', oak[0]);
  if (!tiny) g.line(staff + 1, top + 9, staff + 1, y, '|', oak[1]);
  stamp(g, cast.staff, staff - (tiny ? 1 : 3), top + 1, oak);
  g.put(staff + (tiny ? 0 : 1), top + (tiny ? 2 : 3), '*', silver[2]);
  pipe(g, t, left + (tiny ? 21 : 40), top + (tiny ? 8 : 14));
}

function toast(g: Grid, t: number, cast: Cast, x: number, y: number, glow: number) {
  const tiny = cast === small;
  const top = y - cast.gimli.length + 1;
  const left = x - (tiny ? 13 : 25);
  const p = min(1, max(0, ((t % 17) - 7) / 4));
  const lift = min(1, sin(Math.PI * p) * 1.4);
  const eyes = lift === 1 || t % 5.7 > 5.5 ? (tiny ? 5 : 9) : -1;
  stamp(g, cast.gimli, left, top, gimli, -1, glow, eyes);
  const mugX = left - 1 + round((tiny ? 9 : 17) * lift);
  const mugY = top + (tiny ? 8 : 14) - round((tiny ? 2 : 3) * lift);
  g.line(
    left + (tiny ? 5 : 11),
    top + (tiny ? 10 : 18),
    mugX + (tiny ? 6 : 13),
    mugY + (tiny ? 2 : 4),
    '=',
    steel[0],
  );
  stamp(g, cast.mug, mugX, mugY, gold);
  stamp(g, cast.grip, mugX + (tiny ? 6 : 12), mugY + (tiny ? 1 : 3), leather);
}

// Exposed roots and a single fallen trunk put both rear figures on the same
// bank, rather than suspending two separate silhouettes above the water.
function windfall(g: Grid, cx: number, foot: number, half: number, tiny: boolean) {
  const depth = tiny ? 2 : 3;
  for (let dx = -half; dx <= half; dx++) {
    const x = cx + dx;
    const z = abs(dx) / half;
    const top = foot - depth + round(z * z * 2);
    g.put(x, top, '_', z < 0.55 ? '#cc6f37' : '#805039');
    for (let j = 1; j <= depth; j++) {
      const split = (dx + j) % 11 === 0;
      g.put(
        x,
        top + j,
        split ? '/' : j === depth ? '-' : dx % 4 ? '=' : ':',
        z < 0.51 ? '#804024' : '#482b2a',
      );
    }
  }
  for (const side of [-1, 1]) {
    const x = cx + side * half;
    g.write(x - 1, foot + 1, '(@)', '#975330');
    g.write(x - 2, foot + 2, "'---'", '#603829');
  }
}

export function company(g: Grid, t: number, radius: number, stacked: boolean) {
  const { cols: w, rows: h } = g;
  const cx = floor(w / 2);
  const large = stacked ? w >= 128 && h >= 70 : w >= 205 && h >= 44;
  const cast = large ? full : small;
  const tiny = !large;
  const near = h - 3;
  const far = max(
    cast.aragorn.length,
    stacked ? min(round(h * 0.565), near - cast.gandalf.length) : round(h * 0.71),
  );
  const span = min(w, tiny ? 165 : 270);
  const inner = stacked ? round(w * 0.22) : max(round(span * 0.18), radius + (tiny ? 10 : 19));
  const outer = min(cx - (tiny ? 20 : 35), stacked ? round(w * 0.3) : inner + (tiny ? 21 : 36));
  const light = 2.4 + 0.65 * sin(t * 2.6) + 0.5 * sin(t * 3.6 + 2);
  windfall(g, cx, far, min(cx - 4, inner + (tiny ? 13 : 24)), tiny);
  fletching(g, t, cast, cx - inner, far, light);
  whetstone(g, t, cast, cx + inner, far, light);
  wizard(g, t, cast, cx - outer, near, light);
  toast(g, t, cast, cx + outer, near, light);
}
