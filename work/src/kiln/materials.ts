import type { Pixel, Wad } from './wad.ts';

// Eight light ramps. Keep the tips emissive, even at the far end of the hall.
export function lighting(w: Wad) {
  const ramps = [
    [0x050812, 0x425773, 0xe3f4ff],
    [0x200813, 0xff5607, 0xfff5ae],
    [0x021329, 0x04bccc, 0xd2fffe],
    [0x19071d, 0xd42144, 0xffbea1],
    [0x100d17, 0x92542e, 0xffc36b],
    [0x031525, 0x316374, 0x97cede],
    [0x070722, 0x673e98, 0xffa0d5],
    [0x140f1b, 0xaf9387, 0xfffbee],
  ];
  w.lump('PLAYPAL');
  for (let p = 0; p < 14; p++) {
    const tint = p === 13 ? 0x14f48e : p > 8 ? 0xffb330 : 0xff3012;
    const amount = p === 13 ? 0.32 : p > 8 ? (p - 8) / 16 : p / 11;
    for (const ramp of ramps) {
      for (let shade = 0; shade < 32; shade++) {
        const base = shade < 16 ? 0 : 1;
        const f = base ? (shade - 16) / 15 : shade / 16;
        for (let shift = 16; shift >= 0; shift -= 8) {
          const a = (ramp[base] >> shift) & 255,
            b = (ramp[base + 1] >> shift) & 255;
          w.byte((a + f * (b - a)) * (1 - amount) + ((tint >> shift) & 255) * amount);
        }
      }
    }
  }
  w.lump('COLORMAP');
  for (let level = 0; level < 34; level++) {
    for (let i = 0; i < 256; i++) {
      const tone = i & 31;
      const lit = tone >= 28 && i >> 5 !== 0;
      w.byte(level === 32 ? 31 - tone : lit ? i : (i & 224) + tone * (1 - level / 38));
    }
  }
}

export function grain(x: number, y: number) {
  const n = Math.imul(x * 167 + y * 65537, 0x764b5d91);
  return ((n >> 15) ^ (n >> 8)) & 3;
}

export function materials(w: Wad) {
  w.lump('F_START');
  function flat(name: string, pixel: Pixel) {
    w.lump(name);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) w.byte(pixel(x, y));
    }
  }
  flat('F_SKY1', (_, y) => 64 + (y >> 2));
  flat('FLOOR7_2', (x, y) => (x % 8 === 1 || y % 16 === 1 ? 12 : 4 + grain(x, y)));
  flat('DECK', (x, y) => (x % 32 === 0 || y % 32 === 0 ? 2 : 166 + ((x + y) % 5) + grain(x, y)));
  flat('TRACK', (x, y) => {
    const rail = Math.min(y, 63 - y);
    if (rail < 7) return rail < 2 ? 2 : rail < 4 ? 92 : 19;
    if (x < 2 || rail === 8) return 4;
    if (rail < 14) return (x - rail) & 8 ? 148 : 2;
    return (x < 4 ? 20 : 12) + grain(x, y);
  });
  flat('SPINE', (x, y) => (x < 9 ? 3 : y < 4 ? 91 : y < 10 ? 80 : 6 + grain(x, y)));
  for (let f = 0; f < 4; f++) {
    flat(`LAVA${f + 1}`, (x, y) => {
      const flow = Math.sin((x * Math.PI) / 16 + Math.sin((y * Math.PI) / 8) + (f * Math.PI) / 2);
      return 49 + 10 * flow + grain(x, y);
    });
  }
  w.lump('F_END');

  const names: string[] = [];
  function wall(name: string, pixel: Pixel) {
    names.push(name);
    w.patch(name, 128, 128, pixel);
  }
  wall('SKY1', (x, y) => 32 + Math.min(31, Math.floor(y / 4) + grain(x, y)));
  wall('TRIM', (x, y) => {
    if (y % 16 < 3) return y % 16 === 0 ? 22 : 2;
    if (y % 16 < 7) return x % 32 < 26 ? 61 : 3;
    return 7 + ((x + y) % 16 < 7 ? 5 : 0);
  });
  wall('RIBS', (x, y) => {
    const a = x % 32,
      b = y % 64;
    if (b < 8) return b < 2 ? 19 : 4;
    if (a < 7) return a < 4 ? 1 : 82;
    if (b < 14 && a < 24) return 58;
    return 132 + Math.floor(15 * Math.sin((a * Math.PI) / 32)) + grain(x, y);
  });
  wall('BEAM', (x, y) => {
    const edge = Math.min(x, 127 - x),
      h = Math.min(y, 127 - y);
    if (h < 10) return h < 3 ? 2 : edge % 28 < 4 ? 21 : 11;
    const pillar = edge - Math.max(0, 30 - h);
    if (pillar < 0) return 7;
    if (pillar < 4) return 20;
    if (pillar < 13) return pillar < 8 ? 94 : 78;
    if (pillar < 20 || h < 16) return 2;
    if (edge < 38) return 11 + grain(x, y);
    if (h < 23 || edge < 42) return 21;
    if (edge < 48 || y % 13 < 3) return 4;
    return 43 + grain(x, y);
  });
  wall('VENT', (x, y) => {
    const dx = x - 64,
      dy = y - 64,
      r = Math.hypot(dx, dy);
    if (r > 59) return x % 16 < 2 ? 2 : 10 + grain(x, y);
    if (r < 15 || (r > 50 && r < 55)) return 60;
    const blade = Math.sin(14 * Math.atan2(dy, dx) + r / 6);
    return r < 22 || r > 48 ? 4 : blade > 0.7 ? 48 : 10 + 9 * blade;
  });
  wall('LOCK', (x, y) => {
    const a = Math.abs(x - 64),
      b = Math.abs(y - 64);
    if (a + b < 21) return a < 4 && y > 51 && y < 72 ? 0 : 94;
    if (a + b < 28 || a < 2) return 0;
    if (a > 48) return ((a + y) & 16) === 0 ? 87 : 4;
    return (y % 16 < 2 ? 3 : 12) + grain(x, y);
  });
  wall('SOLAR', (x, y) => {
    const r = Math.hypot(x - 64, y - 64);
    return r < 32 ? 62 - r / 4 : r < 38 || r > 61 ? 2 : r < 41 ? 94 : 147 + grain(x, y);
  });

  w.lump('PNAMES');
  w.long(names.length);
  for (const name of names) w.name(name);
  // This port eagerly looks up every episode-one switch pair. Share two material patches.
  const textures = names.map((name, patch) => ({ name, patch }));
  const off = names.indexOf('LOCK'),
    on = names.indexOf('SOLAR');
  const switches =
    'BRCOM BRN1 BRN2 BRNGN BROWN COMM COMP DIRT EXIT GRAY GRAY1 METAL PIPE SLAD STARG STON1 STON2 STONE STRTN';
  for (const suffix of switches.split(' ')) {
    textures.push({ name: 'SW1' + suffix, patch: off }, { name: 'SW2' + suffix, patch: on });
  }
  w.lump('TEXTURE1');
  w.long(textures.length);
  for (let i = 0; i < textures.length; i++) w.long(4 + textures.length * 4 + 32 * i);
  for (const { name, patch } of textures) {
    w.name(name);
    w.words(0, 0, 128, 128, 0, 0, 1, 0, 0, patch, 0, 0);
  }
}
