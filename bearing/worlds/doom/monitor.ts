import { clock } from '../../desk/workspace.ts';
import type { Grid, Scene } from '../world.ts';

export interface Frame {
  type: 'frame';
  pixels: Uint32Array;
  width: number;
  height: number;
}

const ember = '#ff7443',
  gold = '#ffc573',
  ice = '#85ffdd',
  steel = '#b87b65',
  ash = '#603d38';
const letters = ' .:-=+*oxO%#@';
const ink: string[] = [];

// Only draw a stroke where the cell contains a distinct edge. Flat shadows
// shouldn't read as a wall of type. Use the corners of the same sample box.
function luma(pixel: number) {
  return ((pixel >> 16) & 255) + 2 * ((pixel >> 8) & 255) + (pixel & 255);
}

function stroke(a: number, b: number, c: number, d: number, tone: number) {
  const dx = b + d - a - c;
  const dy = c + d - a - b;
  const across = Math.abs(dx);
  const down = Math.abs(dy);
  if (Math.max(across, down) < 520) return letters[tone];
  if (across > down * 2) return '|';
  if (down > across * 2) return tone > 4 ? '=' : '-';
  return dx * dy > 0 ? '/' : '\\';
}

// Quantize the ink, not the shading. Use bin centers so a frame looks the
// same after a resize or a file switch, independent of the previous demo.
function paint(r: number, green: number, b: number) {
  const key = ((r >> 4) << 8) | ((green >> 4) << 4) | (b >> 4);
  if (ink[key]) return ink[key];
  const peak = Math.max(r >> 4, green >> 4, b >> 4) * 16 + 8;
  const lift = 1 + 104 / (peak + 40);
  const channel = (v: number) => Math.min(255, Math.round(8 + ((v & 240) + 8) * lift));
  ink[key] = `rgb(${channel(r)} ${channel(green)} ${channel(b)})`;
  return ink[key];
}

function screen(g: Grid, frame: Frame, x: number, y: number, w: number, h: number, heat: number) {
  const { pixels, width, height } = frame;
  for (let j = 0; j < h; j++) {
    const top = Math.floor((j * height) / h),
      bottom = Math.max(top + 1, Math.floor(((j + 1) * height) / h));
    const first = top * width, last = (bottom - 1) * width;
    for (let i = 0; i < w; i++) {
      const left = Math.floor((i * width) / w),
        right = Math.max(left + 1, Math.floor(((i + 1) * width) / w));
      let r = 0,
        b = 0,
        green = 0;
      for (let row = top; row < bottom; row++) {
        const offset = row * width;
        for (let k = left; k < right; k++) {
          const c = pixels[offset + k];
          r += (c >> 16) & 255;
          green += (c >> 8) & 255;
          b += c & 255;
        }
      }
      const n = (right - left) * (bottom - top);
      r /= n;
      green /= n;
      b /= n;
      // Follow the emissive material through the recording: copper ribs and
      // vents turn incandescent, while the blue steel keeps its depth.
      if (r > b && heat) {
        const glow = (r - b) * heat;
        if (glow > 0) {
          green = Math.min(255, green + 0.6 * glow);
          b += 0.4 * glow;
        } else {
          r += 0.65 * glow;
          b -= 0.45 * glow;
        }
      }
      const brightness = (r * 3 + green * 5 + b * 2) / 10;
      const tone = Math.min(letters.length - 1, Math.floor(brightness / 15));
      if (!tone) continue;
      const glyph = tone >= 9 ? letters[tone] : stroke(
        luma(pixels[first + left]), luma(pixels[first + right - 1]),
        luma(pixels[last + left]), luma(pixels[last + right - 1]), tone,
      );
      g.put(x + i, y + j, glyph, paint(r, green, b));
    }
  }
}

const kiln = ['| /  |  |   |\\ |', '|<   |  |   | \\|', '| \\  |  |__ |  |'];
const local = ['|  | | |  /\\  |\\ ', '|  | | | /__\\ | |', '|  |_|_|/    \\|/ '];
const labels = {
  work: 'WORK',
  gap: 'OPEN',
  pad: 'SWITCH',
  break: 'BREAK',
  meeting: 'MEETING',
  close: 'WRAP UP',
  off: 'OFF HOURS',
};

function nacelle(g: Grid, edge: number, y: number, height: number, direction: number, fraction: number, braced: boolean) {
  const depth = Math.min(7, Math.floor(height / 4));
  const bottom = y + height - 1;
  for (let j = 0; j < height; j++) {
    const bevel = Math.min(j, height - 1 - j);
    const d = Math.max(0, depth - bevel);
    g.put(edge, y + j, j === 0 || j === height - 1 ? '+' : '|', steel);
    g.put(
      edge + direction * (d + 2),
      y + j,
      d > 0 ? (j * 2 < height === direction > 0 ? '/' : '\\') : '|',
      ash,
    );
    if (bevel >= depth && j % 3 !== 2) {
      const color = j >= (1 - fraction) * height ? (braced ? gold : ember) : ash;
      g.write(edge + (direction < 0 ? -5 : 3), y + j, braced ? 'XXX' : '///', color);
    }
  }
  for (const top of [y, bottom]) {
    for (let i = 1; i < depth + 2; i++) g.put(edge + direction * i, top, '=', i < 4 ? gold : ash);
  }
}

// The travelling crane belongs to the workday; only completed steps can fire the kilns.
function foundry(g: Grid, scene: Scene, left: number, top: number, width: number, height: number) {
  const rail = Math.max(0, top - 2);
  const bottom = top + height;
  for (let i = 0; i < width; i++) {
    g.put(left + i, rail, '|\\/\\/'[i % 5], ash);
  }
  if (scene.dayProgress !== undefined) {
    const x = left + Math.round((width - 7) * scene.dayProgress);
    g.write(x, rail, top - rail > 1 ? 'o[=#=]o' : 'o[|J|]o', gold);
    if (top - rail > 1) g.write(x + 1, rail + 1, '\\_J_/', ice);
  }

  const count = Math.max(1, Math.floor(width / 8));
  const center = left + Math.floor((width - count * 8) / 2);
  const newest = (scene.todayDone - 1) % count;
  const tall = bottom + 1 < g.rows;
  for (let i = 0; i < count; i++) {
    // Fire from the hearth outwards, alternating banks. The brightest mouth
    // still changes with each step when all the chambers are alight.
    const slot = Math.floor((count - 1) / 2) + (i % 2 ? (i + 1) / 2 : -i / 2);
    const x = center + slot * 8;
    const lit = i < scene.todayDone;
    if (tall) g.write(x + 2, bottom, lit ? '(())' : '.--.', lit ? ember : steel);
    const y = tall ? bottom + 1 : bottom;
    g.write(x, y, '_/|__|\\_', steel);
    if (lit) g.write(x + 3, y, i === newest ? '@@' : '##', i === newest ? gold : ember);
  }
}

export function monitor(g: Grid, scene: Scene, frame: Frame | undefined, own: boolean, message: string) {
  const rim = g.rows < 3 ? 0 : g.rows < 28 ? 1 : 2;
  const rows = g.rows - rim * 2;
  // DOS 320x200 was displayed at 4:3 (pixels 5:6). The worker removes
  // the 32-row status bar, so the remaining picture is wider than 4:3.
  const ratio = ((frame?.width ?? 320) * 5) / ((frame?.height ?? 168) * 6);
  const width = Math.min(g.cols, Math.max(1, Math.round((rows * ratio) / g.aspect)));
  const height = Math.min(rows, Math.max(1, Math.round((width * g.aspect) / ratio)));
  const left = Math.floor((g.cols - width) / 2),
    top = Math.floor((g.rows - height) / 2);
  const middle = Math.floor(g.rows / 2),
    center = Math.floor(g.cols / 2);
  const progress = scene.steps ? scene.done / scene.steps : 0;
  if (frame) {
    const cooling = scene.phase === 'paused' || scene.phase === 'break';
    screen(g, frame, left, top, width, height, own ? 0 : cooling ? -1 : progress);
  } else g.write(center - Math.floor(message.length / 2), middle, message, gold);
  if (rim) foundry(g, scene, left, top, width, height);
  if (left >= 8) {
    const braced = scene.parked || scene.phase === 'paused';
    nacelle(g, left - 1, top, height, -1, progress, braced);
    nacelle(g, left + width, top, height, 1, scene.through, braced);
  }
  if (left < 28 && top < 11) return;
  const side = left >= 28;
  const a = side ? Math.floor((left - 7) / 2) : Math.floor(g.cols / 4);
  const b = g.cols - 1 - a;
  const y = side ? middle - 2 : top - 9;
  const name = own ? local : kiln;
  const print = (x: number, row: number, value: string, color: string) =>
    g.write(x - Math.floor(value.length / 2), row, value, color);
  name.forEach((s, j) => print(a, y + 1 + j, s, j === 0 ? gold : ember));
  const leg = scene.passage;
  if (leg && leg.end > leg.start) {
    print(b, y, labels[leg.kind], ice);
    const index = Math.min(13, Math.floor(scene.through * 14));
    print(b, y + 2, `[${'='.repeat(index)}>${'.'.repeat(13 - index)}]`, gold);
    print(b, y + 4, `${clock(leg.end)} / ${labels[leg.target]}`, steel);
  }
}
