import type { Wad } from './wad.ts';

// South to north. The high nave rises to a lock; the north gallery holds its key.
const hall = [
  '##...##...###',
  '#..~....~.###',
  '#...##....#..',
  '..#~#..#~.#..',
  '==========D=*',
  '..#~#..#~.#..',
  '#...##....#..',
  '#..~....~.###',
  '##...##...###',
];
const width = hall[0].length;
const height = hall.length;
const stride = width + 1;

export function foundry(w: Wad) {
  w.lump('E1M1');
  w.lump('THINGS');
  function place(x: number, y: number, id: number, angle = 180, skills = 7) {
    w.words(64 + x * 128, 64 + y * 128, angle, id, skills);
  }
  place(0, 4, 1, 0);
  place(1, 4, 2002); // Auto driver
  place(2, 2, 2018);
  place(2, 6, 2012);
  place(6, 4, 2007);
  place(9, 1, 2012);
  place(9, 7, 5);
  place(9, 6, 2007);
  place(9, 3, 2007);
  place(12, 4, 2013);
  place(3, 4, 3004);
  place(5, 4, 3001);
  place(8, 4, 3004);
  for (const y of [1, 7]) {
    place(4, y, 3004);
    place(7, y, 3001);
    place(8, y, 3004, 180, 6);
    place(11, y === 1 ? 3 : 5, 3001, y === 1 ? 90 : 270);
  }

  const lines: number[][] = [];
  const sides: [number, string, boolean][] = [];
  const segs: number[][] = [];
  const sectors: [number, number, string][] = [];
  const borders = new Map<number, number>();
  const grid = new Map<number, number>();
  const blocks: number[][] = Array.from({ length: (width + 2) * (height + 2) }, () => []);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = hall[y][x];
      if (tile === '#') continue;
      const id = sectors.length;
      sectors.push([x, y, tile]);
      const v = y * stride + x;
      grid.set(v, id);
      // Clockwise around the cell: the interior is always on a seg's right.
      const corners = [v, v + stride, v + stride + 1, v + 1, v];
      const neighbors = [hall[y][x - 1], hall[y + 1]?.[x], hall[y][x + 1], hall[y - 1]?.[x]];
      for (let d = 0; d < 4; d++) {
        const a = corners[d],
          b = corners[d + 1];
        const other = neighbors[d];
        const solid = !other || other === '#';
        const key = Math.min(a, b) * 2 + (d & 1);
        let line = borders.get(key);
        const back = line !== undefined;
        if (line === undefined) {
          line = lines.length;
          borders.set(key, line);
          lines.push([a, b, solid ? 1 : 4, other === 'D' ? 32 : 0, 0, sides.length, -1]);
        } else lines[line][6] = sides.length;
        const wall =
          other === 'D'
            ? 'LOCK'
            : !solid
              ? 'TRIM'
              : x === 12 && d === 2
                ? 'SOLAR'
                : tile === '~' || x === 0
                  ? 'VENT'
                  : (x + y + d) % 3 === 0
                    ? 'RIBS'
                    : 'BEAM';
        sides.push([id, wall, solid]);
        segs.push([a, b, (1 - d) * 16384, line, Number(back), 0]);
        blocks[(y + 1) * (width + 2) + x + 1].push(line);
      }
    }
  }

  w.lump('LINEDEFS');
  for (const row of lines) w.words(...row);
  w.lump('SIDEDEFS');
  for (const [id, wall, solid] of sides) {
    w.words(0, 0);
    w.name(solid ? '-' : wall);
    w.name(solid ? '-' : 'TRIM');
    w.name(solid ? wall : '-');
    w.words(id);
  }
  w.lump('VERTEXES');
  for (let y = 0; y <= height; y++) {
    for (let x = 0; x <= width; x++) w.words(128 * x, 128 * y);
  }
  w.lump('SEGS');
  for (const row of segs) w.words(...row);
  w.lump('SSECTORS');
  for (let i = 0; i < sectors.length; i++) w.words(4, 4 * i);
  w.lump('NODES');
  let count = 0;
  // Split on grid lines, emitting children first. Bit 15 denotes a convex leaf.
  function split(l: number, b: number, r: number, t: number): number {
    if (r - l === 1 && t - b === 1) {
      const id = grid.get(b * stride + l);
      return id === undefined ? -1 : 0x8000 | id;
    }
    const vertical = r - l > t - b;
    const x = (l + r) >> 1,
      y = (b + t) >> 1;
    const front = vertical ? split(x, b, r, t) : split(l, b, r, y);
    const back = vertical ? split(l, b, x, t) : split(l, y, r, t);
    if (front === -1) return back;
    if (back === -1) return front;
    if (vertical)
      w.words(128 * x, 0, 0, 128, 128 * t, 128 * b, 128 * x, 128 * r, 128 * t, 128 * b, 128 * l, 128 * x);
    else w.words(0, 128 * y, 128, 0, 128 * y, 128 * b, 128 * l, 128 * r, 128 * t, 128 * y, 128 * l, 128 * r);
    w.words(front, back);
    return count++;
  }
  split(0, 0, width, height);
  w.lump('SECTORS');
  for (const [x, y, tile] of sectors) {
    const hot = tile === '~';
    const floor = Math.min(3, Math.max(0, x - 4)) * 16 - (hot ? 16 : 0);
    const nave = y === 4 || x >= 11;
    w.words(floor, tile === 'D' ? floor : floor + (nave ? 192 : x % 2 ? 128 : 160));
    w.name(hot ? 'LAVA1' : nave ? 'TRACK' : 'DECK');
    w.name(nave ? 'SPINE' : 'FLOOR7_2');
    w.words(hot ? 248 : nave ? 216 : 168 + 16 * (x % 3), hot ? 8 : tile === '*' ? 9 : 0, 0);
  }
  w.lump('REJECT');
  for (let i = 0; i < sectors.length ** 2; i += 8) w.byte(0);
  w.lump('BLOCKMAP');
  w.words(-128, -128, width + 2, height + 2);
  let offset = 4 + blocks.length;
  for (const block of blocks) {
    w.words(offset);
    offset += block.length + 2;
  }
  for (const block of blocks) w.words(0, ...block, -1);
}

// Vanilla 1.9 tic commands at 35 Hz: duration, thrust, strafe, turn (1/256 rev), buttons.
export function recordings(w: Wad) {
  function record(name: string, ...moves: number[][]) {
    w.lump(name);
    for (const byte of [109, 2, 1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0]) w.byte(byte);
    for (const [duration, forward, side = 0, turn = 0, buttons = 1] of moves) {
      for (let i = 0; i < duration; i++) {
        w.byte(forward);
        w.byte(side);
        w.byte(turn);
        w.byte(buttons);
      }
    }
    w.byte(128);
  }
  record(
    'DEMO1',
    [28, 25],
    [35, 14],
    [14, 0],
    [42, 25],
    [16, 10, 0, 2],
    [12, 20, 0, 2],
    [40, 25],
    [16, 0, 0, 4],
    [32, 15],
  );
  // Take the north gallery, use the key, wait for clearance, then dash for the core.
  record(
    'DEMO2',
    [16, 25],
    [16, 0, 0, 4, 0],
    [38, 30, 0, 0, 0],
    [16, 0, 0, -4, 0],
    [26, 6],
    [40, 15],
    [44, 23],
    [20, 0],
    [46, 30],
    [16, 0, 0, -4, 0],
    [41, 30],
    [16, 0, 0, 4, 0],
    [8, 20, 0, 0, 0],
    [4, 0, 0, 0, 2],
    [28, 0, 0, 0, 0],
    [12, 0],
    [41, 25],
    [16, 0, 0, 0, 0],
  );
  record(
    'DEMO3',
    [16, 25],
    [16, 0, 0, -4, 0],
    [38, 30, 0, 0, 0],
    [16, 0, 0, 4, 0],
    [48, 20],
    [20, -7],
    [56, 30],
    [24, 0],
    [16, 0, 0, 4, 0],
    [48, 25],
    [16, 0, 0, 4, 0],
  );
}
