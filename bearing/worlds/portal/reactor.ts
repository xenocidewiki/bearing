import { grabber } from './conduit.ts';
import { core } from './glados.ts';
import { noise, type Grid } from '../world.ts';

const { abs, floor, max, min, round, sin } = Math;
const steel = '#688695',
  silver = '#bedde5',
  red = '#ff4942',
  hot = '#ff932c',
  light = '#ffe396';

function furnace(g: Grid, x: number, lip: number, w: number, age: number) {
  const opening = min(1, max(0, (age + 0.35) * 1.6));
  const gap = round(w * opening);
  for (let i = -w; i <= w; i++) {
    if (abs(i) > gap || !gap) {
      g.put(x + i, lip - 1, abs(i) % 6 < 3 ? '/' : '=', hot);
      g.put(x + i, lip, '#', steel);
      continue;
    }
    const height = round((1 - abs(i) / w) * (1 + noise(i, floor(age * 7)) * 2));
    for (let j = -height; j < g.rows - lip; j++) {
      const f = noise(i, j - floor(age * 10));
      const glyph = j === -height ? '^' : f > 0.65 ? '@' : j < 1 ? '%' : '#';
      g.put(x + i, lip + j, glyph, j < 0 ? red : j > 0 && f > 0.28 ? light : hot);
    }
  }
  for (let dir = -1; dir <= 1; dir += 2) {
    const edge = x + dir * (w + 1);
    g.write(edge - 1, lip - 1, '[#]', silver);
    g.line(edge, lip, edge, g.rows - 1, '|', steel);
  }
}

// The same ceiling gripper that retrieves the parcel now has to catch,
// carry and release the loose core. Impact alone can't end the test.
export const recovery = { caught: 1.15, delivered: 3.15, drop: 3.85, burn: 4.85 };

function ease(t: number) {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

export function releaseCore(g: Grid, socket: { x: number; y: number; r: number }, deck: number, hole: number, age: number) {
  const { x, y } = socket;
  const r = max(socket.r, min(round(g.rows * 0.11), floor(g.cols * g.aspect * 0.07)));
  const w = round(r / g.aspect);
  furnace(g, hole, deck, w + 2, age - recovery.delivered - 0.35);
  if (age < 0 || age >= recovery.burn) return;

  const free = min(1, max(0, age / recovery.caught));
  const carry = ease((age - recovery.caught - 0.18) / (recovery.delivered - recovery.caught - 0.18));
  const fall = max(0, (age - recovery.drop) / (recovery.burn - recovery.drop));
  const catchX = round(g.cols * 0.47);
  const catchY = min(deck - r - 1, round(deck * 0.61));
  const height = min(catchY, y + 1);
  const cx = round(x + (catchX - x) * free + (hole - catchX) * carry);
  const cy = round(y + (catchY - y) * free ** 2 + (height - catchY) * ease(carry * 2.5)
    + (deck + r + 1 - height) * fall ** 2);
  if (age > 0.45) {
    const grip = ease((age - 0.45) / 0.7) * (1 - ease((age - recovery.drop + 0.09) / 0.36));
    const lift = age < recovery.caught ? catchY : age < recovery.drop ? cy : height;
    grabber(g, min(catchX, cx), 2 + (lift - r - 2) * grip, w, r, grip);
  }
  const radius = round(socket.r + (r - socket.r) * ease(free));
  core(g, cx, cy, radius, .32 * sin(free * 6.2 + fall * 5), deck);
}
