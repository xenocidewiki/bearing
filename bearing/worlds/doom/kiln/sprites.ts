import { grain } from './materials.ts';
import type { Wad } from './wad.ts';

// Symmetric, hovering machines. A charge pulls the outriggers back, then opens the iris.
function sentry(x: number, y: number, frame: number, heavy: boolean) {
  const death = frame - (heavy ? 8 : 7);
  const heat = heavy ? 32 : 96;
  if (death >= 0) {
    const age = death % 5;
    const r = Math.hypot(x, y - 32);
    if (age < 3 && Math.abs(r - age * 11) < 10 - age + grain(x, y)) return 63 - age * 5;
    if (y < 5 + grain(x, y) && x < 21) return x % 9 === 0 ? 55 : 5 + grain(x, y);
    return -1;
  }
  const firing = frame === (heavy ? 6 : 5);
  const open = frame >= 4 && frame < (heavy ? 7 : 6);
  const dy = y - 32 + (frame < 4 ? [0, 2, 0, -2][frame] : 0);
  const a = Math.abs(dy);
  const edge = heavy ? Math.max(x, a) + 0.4 * Math.min(x, a) : x + a * 0.8;
  if (edge <= 19) {
    const r = Math.hypot(x, dy);
    if (r < (open ? 9 : 6)) return r < 3 ? 255 : heat + 29;
    if (r < 10) return 1;
    if (edge < 15) return heat + (dy > 3 ? 23 : 13);
    return edge < 17 ? 26 : 3;
  }
  const arm = x - (open ? 24 : 20) + (heavy ? 0.12 : -0.21) * dy;
  if (Math.abs(arm) < 5 && a < 22 - Math.abs(arm)) {
    if (a > 14) return heat + 28;
    if (firing) return 255;
    return arm < -2 ? 23 : a % 7 < 2 ? 4 : 13;
  }
  if (x < 22 && a < 3) return 16;
  if (x < 6 && y < 18 && y > 5 + x + grain(x, y)) return 60 - x;
  if (frame === (heavy ? 7 : 6) && x + a < 32) return 63;
  return -1;
}

// The driver is drawn in perspective, looking down the tapering rails at a ceramic sight.
function driver(x: number, y: number, frame: number, auto: boolean) {
  if (y < 0) return -1;
  const spread = 1 + y / 42;
  const a = x / spread;
  if (y < 5) return x < 2 || (x > 8 && x < 11) ? 93 : -1;
  if (a < 12) {
    if (a > 10 || y < 7) return 1;
    if (y < 28) return a < 5 ? (y % 7 < 3 ? 19 : 4) : a < 7 ? 92 : 10;
    if (y < 32) return 22;
    if (a > 8) return 8;
    if (a > 6.5 || y < 36) return 145;
    if (y < 55) return a < 4.5 && (y + 3 * frame) % 6 < 3 ? 91 : 1;
    return y < 59 ? 16 : 6 + grain(x, y);
  }
  if (y < (auto ? 8 : 21) || a > (auto ? 22 : 18)) return -1;
  if (a < 14 || a > 20) return 2;
  if (y < 15 || y > 43) return y % 14 < 3 ? 21 : 10;
  return (y + 4 * frame) % 10 < 6 ? 56 : 135;
}

export function sprites(w: Wad) {
  w.lump('S_START');
  function sequence(
    name: string,
    count: number,
    width: number,
    height: number,
    pixel: (x: number, y: number, frame: number) => number,
    top = height,
  ) {
    const center = width >> 1;
    for (let f = 0; f < count; f++) {
      // Negative top marks a first-person overlay, whose anchor is the left of the 320px view.
      w.patch(
        name + String.fromCharCode(65 + f) + '0',
        width,
        height,
        (x, y) => pixel(Math.abs(x - center), height - 1 - y, f),
        top < 0 ? center - 160 : center,
        top,
      );
    }
  }
  for (const heavy of [true, false]) {
    sequence(heavy ? 'TROO' : 'POSS', 21, 63, 60, (x, y, f) => sentry(x, y, f, heavy));
  }
  for (const auto of [false, true]) {
    sequence(
      auto ? 'CHGG' : 'PISG',
      auto ? 2 : 3,
      143,
      86,
      (x, y, f) => driver(x, 85 - y - 3 * f, f, auto),
      -96,
    );
    sequence(
      auto ? 'CHGF' : 'PISF',
      auto ? 2 : 1,
      111,
      48,
      (x, y, f) => {
        const r = Math.hypot(x, y - 16);
        const ray = Math.sin(11 * Math.atan2(y - 16, x) + f * 2);
        if (r < 10) return 255;
        if (r < 13 + 19 * ray ** 8 + grain(x, y)) return 63 - r / 2;
        return -1;
      },
      -64,
    );
  }
  sequence(
    'PUNG',
    4,
    81,
    83,
    (x, y, f) => {
      const a = x - y * 0.15;
      if (y > 48 + 10 * f || Math.abs(a) > 17) return -1;
      return y % 12 < 3 ? 90 : a < 8 ? 8 : 21;
    },
    -88,
  );
  sequence(
    'BAL1',
    5,
    37,
    37,
    (x, y, f) => {
      const r = Math.hypot(x, y - 18);
      if (f < 2) return r < 5 ? 255 : r < 9 + f * 2 ? 59 : -1;
      return Math.abs(r - f * 4) < 3 + grain(x, y) ? 62 - f * 3 : -1;
    },
    18,
  );
  for (const name of ['BLUD', 'PUFF']) {
    sequence(
      name,
      name === 'PUFF' ? 4 : 3,
      29,
      29,
      (x, y, f) => {
        const r = Math.hypot(x, y - 14);
        return Math.abs(r - f * 4) < 2 && grain(x, y) > f / 2 ? 62 - f * 4 : -1;
      },
      14,
    );
  }
  sequence('BKEY', 2, 31, 37, (x, y, f) => {
    const r = x + Math.abs(y - 22);
    if (r > 13) return -1;
    return r > 11 || x < 2 ? 255 : 82 + f * 9;
  });
  sequence('SOUL', 4, 49, 56, (x, y, f) => {
    const r = Math.hypot(x, y - 31);
    return r < 12 ? 63 - r / 2 : Math.abs(r - 16 - f * 2) < 1.3 ? 94 : -1;
  });
  sequence('ARM1', 2, 29, 27, (x, y, f) => (x > 12 || y < x || y > 24 ? -1 : y < x + 4 ? 94 : 76 + f * 5));
  sequence('MEDI', 1, 29, 19, (x, y) => (x < 3 || Math.abs(y - 9) < 3 ? 255 : 108));
  sequence('CLIP', 1, 17, 16, (x, y) => (y > 11 ? 59 : x % 5 < 2 ? 16 : 5));
  sequence('MGUN', 1, 47, 24, (x, y) => {
    if (y < 3 || y > 20 - x / 3) return -1;
    return x < 9 ? (y % 6 < 3 ? 92 : 1) : x < 13 ? 20 : 55;
  });
  w.lump('S_END');
}
