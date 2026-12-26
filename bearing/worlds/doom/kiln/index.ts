import { foundry, recordings } from './map.ts';
import { lighting, materials } from './materials.ts';
import { panels } from './panels.ts';
import { sprites } from './sprites.ts';
import { Wad } from './wad.ts';

// The mixer resolves these even with -nosound. MUS: one channel, alternating strikes and rests.
function chimes(w: Wad, name: string, notes: number[]) {
  w.lump(name);
  w.words(0x554d, 0x1a53, notes.length * 7 + 1, 18, 1, 0, 1, 0, 0);
  for (const pitch of notes) {
    w.byte(0x90);
    w.byte(128 + pitch);
    w.byte(80);
    w.byte(32);
    w.byte(0x80);
    w.byte(pitch);
    w.byte(20);
  }
  w.byte(0x60);
}

/** Original single-map cartridge for the engine's episode-one rules. */
export function createKiln(): Uint8Array {
  const wad = new Wad();
  lighting(wad);
  materials(wad);
  panels(wad);
  sprites(wad);
  chimes(wad, 'D_INTROA', [39, 46, 53, 54, 51, 46]);
  chimes(wad, 'D_E1M1', [39, 39, 46, 49, 39, 51, 46, 42, 39, 46, 49, 58, 51, 42, 46, 41]);
  foundry(wad);
  recordings(wad);
  return wad.finish();
}
