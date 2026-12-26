import type { Design } from '../design.ts';
import { createRoad } from '../road.ts';
import { caldera, cameraTime, flightTime } from '../caldera.ts';
import { stand } from '../stand.ts';
import { camp } from '../rest/camp.ts';
import { campSize } from '../rest/company.ts';
import { rangeMap } from '../atlas-wilds.ts';
import { road as fireworks } from '../finale.ts';

const curls = '#ebb371', skin = '#ffedc4', cloak = '#8fdb94', oak = '#d5a364';
const stride = ['(_/  \\_)', '  L) L_)', '  (_/L_)', ' (_/L)'];

export const road: Design = {
  title: 'Middle-earth',
  keywords: 'Lord of the Rings LOTR Mordor The Shire',
  icon: '/\\',
  ink: '#95dabc',
  palette: {},
  create: createRoad,
  miniature: String.raw`         |>     *
   .     |  /\
     /\ /\/  \   /\
 _/\// \  \ ^ \_/  \_
/  / ^  \  \|  ^  ^  \_`,
  description:
    'From the Shire through Rivendell and the Doors of Durin at Moria. Beyond, Barad-dûr and Mount Doom rise over Mordor. Finished steps light the road.',
  cue: 'Main tasks take Frodo and Sam to Mount Doom. Extras raise victory flags at the Black Gate.',
  clock:
    'A hobbit with a pack and walking stick crosses this block. Focus raises the banner. Finished steps grow wildflowers. The sky follows the day.',
  timeline: {
    scenery: 'wood',
    pin: '#ffcf72',
    leg: ['#28423f', '#467567', '#72c693', '#ffd882', '#ff9674', '#fffae2'],
    tower: ['   /|__  ', '    |_/  ', ' _  |  _ ', '|_|_|_|_|', ' | . . | ', ' | /-\\ | ', ' | | | | '],
    traveler(g, x, y, t, compact) {
      const beat = Math.floor(t * 4) % 4;
      const staff = x + (compact ? 4 : 6);
      g.line(staff, y - (compact ? 3 : 5), staff, y, '|', oak);
      g.put(staff, y - (compact ? 4 : 5), 'Y', oak);
      if (compact) {
        g.write(x - 2, y - 4, '(@@@)', curls);
        g.write(x - 2, y - 3, '(o.o)', skin);
        g.write(x - 4, y - 2, '[]/V\\-o', cloak);
        g.write(x - 3, y - 1, '/__^_\\', cloak);
        g.write(x - 2, y, beat % 2 ? 'L) L)' : '/) (_', skin, true);
        return;
      }
      // Curly hair and ears over a low green traveling cloak. The pack sits
      // behind the shoulder; only the free foot swings past the planted staff.
      g.write(x - 3, y - 6, '.o@@o.', curls);
      g.write(x - 4, y - 5, '(@@@@oo)', curls);
      g.write(x - 3, y - 4, '<(o o)>', skin);
      g.write(x - 6, y - 3, '/==\\', oak);
      g.write(x - 2, y - 3, '\\_u_/', skin);
      g.write(x - 6, y - 2, '[##]', oak);
      g.write(x - 3, y - 2, '/~=V=~\\-', cloak);
      g.put(x, y - 2, 'o', '#ffe479');
      g.put(staff, y - 2, 'o', skin);
      g.write(x - 4, y - 1, beat < 2 ? '/___/\\__\\' : '<___/\\__\\', cloak);
      g.write(x - 3, y, stride[beat], skin, true);
    },
    day: ['#30534f', '#629887', '#8ff7ac', '#ffc180', '#ff886a', '#fff2bf'],
    landmark: ['  ^  ', ' /|\\ ', '//|\\\\', '  |  '],
  },
  atlas: { region: 'The highlands', draw: rangeMap },
  blocker: {
    draw: stand,
    caption: 'YOU SHALL NOT PASS!',
    alt: 'Gandalf strikes the bridge. The arch fractures under an ember giant, sending it and the broken stones into the gorge.',
    stillAt: 2.02,
  },
  rest: {
    draw: camp,
    size: campSize,
    wide: true,
    title: 'The watchfire',
    alt: 'An imagined camp at Moria. Gandalf smokes his pipe, Legolas tends an arrow, Aragorn polishes his sword and Gimli raises a mug by the fire.',
    sparks: "*'^.",
    hot: '#ffbf5a',
    cool: '#ab5831',
  },
  ending: {
    draw: caldera,
    duration: flightTime,
    caption(elapsed) {
      const t = cameraTime(elapsed);
      if (t < 3.34) return 'The Ring falls';
      if (t < 6.84) return 'Barad-dûr falls';
      if (t < 8.6) return 'Black Gate · Victory';
      if (t < 10.74) return 'Eagles fly east';
      if (t < 12.81) return 'Mount Doom erupts';
      return t < 14.8 ? 'Out of the fire' : 'Flying west';
    },
    aftermath: 'Dawn at the Black Gate',
    resolution:
      'An ASCII montage: the Ring melts, Barad-dûr falls and Legolas, Aragorn, Gandalf and Gimli celebrate at the Black Gate. The Eagles fly through the ash to rescue Frodo and Sam. Extras raise flags above the army.',
  },
  wrap: {
    draw: fireworks,
    horizon: String.raw`             +                        %        .
     .             %          *        |
         %         |                  /\\         +
         |        /\\        /\      /  \\
    /\  /\\   /\/   \\_    /  \  __/    \__   /\
 __/  \/   \_/         \__/    \/          \_/  \__`,
  },
};
