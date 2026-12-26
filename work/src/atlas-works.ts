import { noise, type Grid, type Site } from './world.ts';

const stone = '#656565',
  shade = '#414141',
  chalk = '#bcbcbc',
  white = '#ffffff';
const iron = '#426362',
  soot = '#303e41',
  rust = '#874937',
  coal = '#512f2b',
  ember = '#ff7443',
  gold = '#ffc573',
  ice = '#85ffdd';

function insignia(g: Grid, s: Site, light: string, dim: string) {
  const { x, y, done, total } = s;
  if (s.main) g.put(x, y - 3, '*', light);
  if (s.active) {
    g.write(x + 6, y - 4, '|>>', light);
    g.put(x + 6, y - 3, '|', light);
  }
  if (s.selected) {
    g.write(x - 12, y, '>>>', light);
    g.write(x + 10, y, '<<<', light);
  }
  // One lamp per step on short jobs. On long ones reserve the last lamp for completion.
  if (!total) return;
  const count = Math.min(9, total);
  const lit = done === total ? count : Math.min(count - 1, Math.ceil((done * count) / total));
  const left = x - Math.floor(count / 2);
  g.put(left - 1, y + 3, '[', dim);
  for (let i = 0; i < count; i++) g.put(left + i, y + 3, i < lit ? '#' : '.', i < lit ? light : dim);
  g.put(left + count, y + 3, ']', dim);
}

// A mirrored branching wall, not a path between projects. Each pier grows either
// north or outwards. Trace both edges so the insides of bends stay hollow.
function north(column: number, row: number) {
  return noise(Math.abs(column), row + 83) < 0.49;
}

function corner(horizontal: boolean, vertical: boolean) {
  return horizontal === vertical ? '+' : horizontal ? '-' : '|';
}

export function vaultMap(g: Grid, sites: readonly Site[]) {
  const pitch = Math.round(5 / g.aspect);
  const center = Math.floor(g.cols / 2);
  const wings = Math.ceil(center / pitch) + 1;
  for (let row = 0, y = -2; y < g.rows; row++, y += 5) {
    for (let i = -wings; i <= wings; i++) {
      const x = center + i * pitch;
      const n = north(i, row),
        s = north(i, row + 1),
        w = !north(i > 0 ? i - 1 : i, row),
        e = !north(i < 0 ? i + 1 : i, row);
      if (e) {
        g.line(x + 2, y, x + pitch - 2, y, '-', stone);
        g.line(x + 2, y + 1, x + pitch - 2, y + 1, '-', shade);
      }
      if (s) {
        g.line(x - 1, y + 2, x - 1, y + 4, '|', stone);
        g.line(x + 1, y + 2, x + 1, y + 4, '|', shade);
      }
      g.put(x - 1, y, corner(w, n), stone);
      g.put(x + 1, y, corner(e, n), n ? shade : stone);
      g.put(x - 1, y + 1, corner(w, s), s ? stone : shade);
      g.put(x + 1, y + 1, corner(e, s), shade);
      if (!n) g.put(x, y, '-', stone);
      if (!s) g.put(x, y + 1, '-', shade);

      const inlay = noise(Math.abs(2 * i + 1), row);
      const mid = x + Math.round(pitch / 2);
      if (inlay < 0.13) {
        g.put(mid, y + 2, '.', stone);
        g.write(mid - 1, y + 3, '<+>', stone);
        g.put(mid, y + 4, "'", stone);
      } else if (inlay < 0.6) g.put(mid, y + 3, '.', shade);
    }
  }

  for (const site of sites) {
    const { x, y, selected } = site;
    const face = selected ? white : chalk;
    g.write(x - 4, y - 3, '.---+---.', face);
    g.write(x - 7, y - 2, '[#]/ .-+-. \\[#]', face);
    g.write(x - 6, y - 1, '|  / /|\\ \\  |', face);
    g.write(x - 8, y, '==O==[ (o) ]==O==', face);
    g.write(x - 6, y + 1, '|  \\ \\|/ /  |', face);
    g.write(x - 7, y + 2, "[#]\\ '-+-' /[#]", face);
    g.write(x - 6, y + 3, "'==========='", selected ? chalk : stone);
    if (site.active) g.put(x, y, '@', white);
    insignia(g, site, white, chalk);
  }
}

// A suspended grate with a handrail, cantilevered trusses and a return pipe.
function gantry(g: Grid, x: number, y: number, span: number) {
  const end = x + span;
  g.line(x, y - 1, end, y - 1, '_', iron);
  for (let i = x; i <= end; i += 4) g.put(i, y - 1, '|', iron);
  g.line(x, y, end, y, '=', iron);
  for (let i = 0; i < 4; i++) {
    g.put(x + i + 1, y + i + 1, '\\', soot);
    g.put(end - i - 1, y + i + 1, '/', soot);
  }
  g.line(x + 5, y + 1, x + 5, y + 5, '|', soot);
  g.line(end - 5, y + 1, end - 5, y + 5, '|', soot);
  g.line(x + 6, y + 2, end - 6, y + 2, '-', soot);
  g.write(x + 4, y + 2, '(+)', iron);
  g.write(end - 6, y + 2, '(+)', iron);
  g.write(end - 3, y + 1, '[!]', rust);
}

function forge(g: Grid, x: number, y: number, rise: number) {
  const lip = y - rise;
  g.write(x - 1, lip - 3, '. ~ )', soot);
  g.write(x - 2, lip - 2, '(  ~', soot);
  g.write(x - 1, lip - 1, '` )', soot);
  g.write(x - 2, lip, '[===]', iron);
  for (let j = lip + 1; j < y - 3; j++) g.write(x - 1, j, j === lip + 2 ? '[/]' : '|:|', rust);
  g.write(x - 3, y - 3, '._|_|_.', iron);
  g.write(x - 4, y - 2, '/=,---,=\\', iron);
  g.write(x - 5, y - 1, '[_|     |_]', iron);
  g.write(x - 2, y - 1, '/^^^\\', '#c5653c');
  g.write(x - 2, y, '#####', rust);
}

export function foundryMap(g: Grid, sites: readonly Site[]) {
  const pitch = Math.round(22 / g.aspect);
  const floor = g.rows - 1;
  for (let x = 0; x < g.cols; x++) {
    // Broken rock at the roof and light reflected off the slag pool below.
    const depth = 1 + Math.floor(2 * noise(Math.floor(x / 5), 7) + 2 * noise(x, 4));
    for (let y = 0; y < depth; y++) g.put(x, y, y === depth - 1 ? 'v' : '#', soot);
    const heat = noise(x, 12);
    g.put(x, floor, heat < 0.4 ? '=' : '~', heat < 0.2 ? ember : rust);
    g.put(x, floor - 1, heat > 0.65 ? '~' : '_', coal);
    if (heat > 0.84) g.put(x, floor - 2 - Math.floor(5 * noise(x, 5)), "'", rust);
  }

  // Stagger the decks. Tall coolant risers disappear into the roof and the pool.
  for (let x = Math.floor(pitch / 3); x < g.cols; x += pitch) {
    for (let y = 0; y < floor - 1; y++) {
      g.write(x, y, y % 8 === 3 ? '[=]' : '| |', soot);
      if (y % 8 === 3) g.put(x + 1, y, '+', iron);
    }
    const bend = Math.floor(g.rows * (0.2 + noise(x, 1) * 0.6));
    g.write(x - 9, bend, '.==[o]===| |', iron);
    g.write(x - 9, bend + 1, '| .======| |', iron);
    g.write(x - 9, bend + 2, '[=]', rust);
    g.put(x - 8, bend + 3, '!', rust);
  }
  for (let row = 0, y = 11; y < floor; row++, y += 17) {
    for (let x = (-row % 2) * Math.floor(pitch / 2); x < g.cols; x += pitch) {
      const deck = y + Math.floor(5 * noise(x, row + 25));
      const span = Math.floor(pitch * (0.58 + 0.24 * noise(x, row + 71)));
      const stack = x + (noise(x, row + 7) < 0.5 ? 6 : span - 6);
      gantry(g, x, deck, span);
      forge(g, stack, deck, 7 + Math.floor(4 * noise(stack, row)));
    }
  }

  for (const site of sites) {
    const { x, y, selected } = site;
    const rim = selected ? ice : '#75b5a6';
    const flame = selected ? '#fff2b8' : gold;
    g.write(x - 7, y - 3, '[=]', rim);
    g.put(x, y - 3, '^', ember);
    g.write(x - 7, y - 2, '|:|  ./=\\.  [=]', rim);
    g.write(x - 8, y - 1, '_|:|_/  .  \\_|:|_', rim);
    g.write(x - 8, y, '(@)=|  )|(  |=(@)', rim);
    g.write(x - 7, y + 1, '||[|       |]||', rim);
    g.write(x - 8, y + 2, '/==+\\_______/+==\\', rim);
    g.write(x - 6, y + 3, "`==========='", rim);
    g.put(x, y - 1, '.', gold);
    g.write(x - 1, y, ')|(', ember);
    g.write(x - 2, y + 1, '(\\#/)', flame);
    g.write(x - 1, y + 2, '\\V/', ember);
    insignia(g, site, flame, rim);
  }
}
