import type { Design } from '../design.ts';
import { quench } from '../quench.ts';
import { deadbolt } from '../deadbolt.ts';
import { coolant } from '../rest/coolant.ts';
import { foundryMap } from '../atlas-works.ts';
import { kiln as compass } from '../finale.ts';

const helm = [
  '   .-===-.',
  '  /__|#|__\\',
  ' [_/-----\\_]',
  ' [|=======|]',
  '  \\__/^\\__/',
  '  [|:###:|]',
  '   \\_[=]_/',
];
const helmIcon = [' .-===-.', '/__|#|__\\', '[|=====|]', ' \\_/#\\_/', '  [:=:]'];

export const kiln: Design = {
  title: 'DOOM engine',
  keywords: 'ascii fps autoplay kiln iwad',
  icon: '+[-]+',
  ink: '#eeab7a',
  create: 'cartridge',
  miniature: String.raw`    ____[]________
  +/____||____  |   .
   ||   ||   |  U  /|
 __||___||_ .:. __/ |
|## [] ## |/###\|# #|`,
  palette: {
    bg: '#100b0e',
    pane: '#1b1214',
    edge: '#46312e',
    text: '#fff1d6',
    quiet: '#c5b7af',
    dim: '#b29a95',
    accent: '#ff9a65',
    spark: '#8efbe1',
    visited: '#cb946b',
    work: '#ffab6e',
    meeting: '#ff7662',
    hold: '#8ee8d9',
  },
  description:
    'DoomGeneric plays recorded inputs. Kiln is an original map with its own art, not the retail game.',
  cue: 'Kiln is a custom map. Load WAD plays your local demos. The boss ending is Bearing’s own animation.',
  clock:
    'An armored helmet crosses the foundry with this block. Pausing focus freezes the demo. Finished tasks light furnaces. The crane tracks the day.',
  timeline: {
    scenery: 'foundry',
    pin: '#8efbe1',
    leg: ['#4a292e', '#894d42', '#ff9950', '#78e5d1', '#ff6664', '#fff7d9'],
    tower: ['|v|===|v|', '| |///| |', '|=+===+=|', '|/| ! |/|', '| | + | |', '|/|___|/|', '+#|---|#+'],
    traveler(g, x, y, t, compact) {
      const mask = compact ? helmIcon : helm;
      const left = x - (compact ? 4 : 6);
      const glass = y - (compact ? 2 : 3);
      const gleam = Math.floor(t * 5) % 12;
      for (let i = 0; i < mask.length; i++) {
        const ink = i === 0 ? '#eefbb7' : i === 1 || i === mask.length - 1 ? '#b9d079' : '#94ad73';
        g.write(left, y - mask.length + i + 1, mask[i], ink, true);
      }
      const span = compact ? 2 : 3;
      g.write(x - span, glass, compact ? '=====' : '=======', '#ff914b');
      if (gleam <= span * 2) g.put(x - span + gleam, glass, '/', '#fff3ab');
      g.write(x - 1, y - (compact ? 0 : 1), compact ? ':=:' : '|||', '#ede3ce');
    },
    day: ['#542f36', '#bd6245', '#ffa866', '#86e7d7', '#ff5756', '#fff0bd'],
    landmark: [' .=. ', ' |!| ', ' |#| ', '/|#|\\'],
  },
  atlas: { region: 'The foundry', draw: foundryMap },
  blocker: {
    draw: deadbolt,
    caption: 'YOU NEED A RED KEY',
    alt: 'A steel blast door slams shut. Twin pistons lock a red keyhole.',
  },
  rest: {
    draw: coolant,
    title: 'Cooling chamber',
    alt: 'A foundry cooling down around a glowing tank',
    sparks: '/*:.',
    hot: '#8efbe1',
    cool: '#ed8249',
  },
  ending: {
    draw: quench,
    duration: 9,
    caption: (t) => (t < 5.55 ? 'Kiln: Slagjaw' : 'The sun breaks free'),
    aftermath: 'Slagjaw defeated',
    resolution:
      'An original ASCII ending, not WAD footage. Slagjaw fires green plasma. Both cannons go down, the arena walls sink and a final volley splits the jaw. The sun rises over the cooling foundry. Extras grow lotuses.',
  },
  wrap: {
    draw: compass,
    horizon: String.raw`        _[]______________[]___          .
       /__||______||_____||___\     *
   /|\    ||      ||     ||      /|\
 __| |____||___   U   ___||______| |__
| /---\ | /---\ | /---\ | /---\ | /---\ |
||  %  |||:::::|||  %  |||:::::|||  %  ||`,
  },
};
