import type { Block } from '../planning/itinerary.ts';

type Terrain = Block['kind'] | 'off';
export interface Passage {
  /** Index of the calendar block, or -1 outside working hours. */
  index: number;
  kind: Terrain;
  start: number;
  end: number;
  /** The immediate boundary and the next named stop can differ by a switch buffer. */
  target: Terrain;
  next: number;
}

// Geography belongs to the calendar. Neither starting a timer nor taking a
// break changes the distance already covered, the destination or its ETA.
export function passage(blocks: Block[], t: number): Passage {
  const index = blocks.findIndex((b) => b.start <= t && t < b.end);
  const block = blocks[index];
  const before = t < blocks[0].start;
  const start = block?.start ?? (before ? 0 : blocks[blocks.length - 1].end);
  const end = block?.end ?? (before ? blocks[0].start : start);
  const following = block || before ? index + 1 : blocks.length;
  let next = following;
  while (blocks[next]?.kind === 'gap' || blocks[next]?.kind === 'pad') next++;
  return { index, kind: block?.kind ?? 'off', start, end, target: blocks[following]?.kind ?? 'off', next };
}

export function distance(leg: Passage, t: number) {
  return leg.end <= leg.start ? 1 : Math.max(0, Math.min(1, (t - leg.start) / (leg.end - leg.start)));
}
