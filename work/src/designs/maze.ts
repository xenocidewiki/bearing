import type { Design } from '../design.ts';
import { createMaze } from '../maze.ts';
import { unfold } from '../unfold.ts';
import { blindAlley } from '../blind-alley.ts';
import { spring } from '../rest/spring.ts';
import { vaultMap } from '../atlas-works.ts';
import { maze as lanterns } from '../finale.ts';

const paws = ['   /  >', '   | |_', '   <  \\', '  _| |'];

export const maze: Design = {
  title: 'Labyrinth',
  keywords: 'maze black white corridors Windows 95',
  icon: '|_|',
  ink: '#eee',
  monochrome: true,
  create: createMaze,
  miniature: String.raw`|\__________________/|
| \    ________    / |
| :\  |   /\   |  /: |
| :/  |   \/   |  \: |
|_/___|________|___\_|`,
  palette: {
    bg: '#000',
    pane: '#050505',
    edge: '#363636',
    text: '#fff',
    quiet: '#c6c6c6',
    dim: '#a0a0a0',
    accent: '#fff',
    spark: '#fff',
    danger: '#fff',
    visited: '#bbb',
    work: '#fff',
    meeting: '#ddd',
    hold: '#999',
  },
  description: 'A black-and-white journey through a labyrinth.',
  cue: 'Main tasks lead to the exit. Extras float lanterns on the sea beyond.',
  clock:
    'Focus lifts the crystal. Finished steps grow ivy. Daylight moves across the walls and the candle follows this block.',
  timeline: {
    scenery: 'arcade',
    pin: '#ffffff',
    leg: ['#313131', '#686868', '#cacaca', '#ededed', '#fafafa', '#ffffff'],
    tower: [' +=====+ ', ' /+---+\\ ', '| |   | |', '| | O | |', '| |   | |', '|_|   |_|', '/_/   \\_\\'],
    traveler(g, x, y, t, compact) {
      const beat = Math.floor(t * 4) % 4;
      const ink = '#ffffff';
      const glow = beat % 2 ? '*' : '+';
      if (compact) {
        g.write(x - 2, y - 3, '()_()', ink);
        g.write(x - 2, y - 2, '(o.o)', ink);
        g.write(x - 4, y - 1, '~-/v\\-', ink, true);
        g.put(x + 3, y - 1, glow, ink);
        g.write(x - 2, y, beat % 2 ? '/  >' : '<  \\', ink, true);
        return;
      }
      g.write(x - 3, y - 6, '.-. .-.', ink, true);
      g.write(x - 3, y - 5, '(o-^-o)', ink);
      g.write(x - 2, y - 4, '(o o)', ink);
      g.write(x - 3, y - 3, '=\\.v./=', ink);
      g.write(x - 3, y - 2, '/| V |--o', ink);
      g.write(x - 7, y - 1, '(_.~/_|_|\\', '#cacaca', true);
      g.write(x - 5, y, paws[beat], ink, true);
      g.write(x + 4, y - 1, '[' + glow + ']', ink);
    },
    day: ['#404040', '#767676', '#cbcbcb', '#b4b4b4', '#eeeeee', '#ffffff'],
    landmark: [' ___ ', '| _ |', '|| ||', '|| ||'],
  },
  atlas: { region: 'The vaults', draw: vaultMap },
  blocker: {
    draw: blindAlley,
    caption: 'DEAD END',
    alt: 'A gate slams shut. The rat bounces off the bars and sees stars.',
  },
  rest: {
    draw: spring,
    title: 'The hidden spring',
    alt: 'Moonlight on a pool under an arcade of stone',
    sparks: '#:|.',
    hot: '#eee',
    cool: '#888',
  },
  ending: {
    draw: unfold,
    duration: 9,
    caption: (t) => (t < 3 ? 'The last door' : 'The walls unfold'),
    aftermath: 'You found the exit!',
    resolution:
      'The smiling exit winks. The lock turns, the gate lifts and the walls unfold, revealing steps to a garden above the sea. Extras launch lanterns.',
  },
  wrap: {
    draw: lanterns,
    horizon: String.raw`       ___          ___          ___
 _____| % |________| % |________| % |_____
|  ___|   |   _____|   |___     |   |__   |
| |   |___|  |  _  |___|   |____|___|  |  |
| |__________| | |_______   _________  |  |
|______________|_________|_|___________|__|`,
  },
};
