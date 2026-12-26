import type { Design } from './design.ts';
import { road } from './middle-earth/design.ts';
import { siege } from './space/design.ts';
import { maze } from './maze/design.ts';
import { kiln } from './doom/design.ts';
import { lab } from './portal/design.ts';

// Append a Design here. Keys persist in saved days; order drives the gallery,
// daily rotation, cycling, command search and the first nine number keys.
const catalog = { road, siege, maze, kiln, lab } satisfies Record<string, Design>;
export type WorldName = keyof typeof catalog;
export const designs: Readonly<Record<WorldName, Design>> = catalog;
export const worldNames = Object.keys(catalog) as WorldName[];
export const cartridgeWorld = worldNames.find((name) => designs[name].create === 'cartridge');

export function worldKey(index: number) {
  return index < 9 ? String(index + 1) : undefined;
}

// Compare local calendar dates, not instants: DST cannot re-roll a day.
export function dailyWorld(day: string): WorldName {
  const ordinal = Date.parse(day) / 86400000;
  return worldNames[((ordinal % worldNames.length) + worldNames.length) % worldNames.length];
}
