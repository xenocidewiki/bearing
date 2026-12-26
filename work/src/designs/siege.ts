import type { Design } from '../design.ts';
import { createSiege } from '../siege.ts';
import { bridgeAlert } from '../bridge-alert.ts';
import { fracture, sortieCaption, sortieTime } from '../fracture.ts';
import { orbit } from '../rest/orbit.ts';
import { starMap } from '../atlas-wilds.ts';
import { siege as homecoming } from '../finale.ts';

// Banked overhead view: a crescent drive at the stern, a radar dish,
// separated forward mandibles and an offset cockpit.
const hull = [
  '    _o__',
  "  .-'|  `-.____",
  ' /::/ \\__/_/__/',
  '(|==(@)===<',
  ' \\::\\_/--\\_\\__\\',
  '  `-.|_.-\\_____>',
  '         \\=[o]',
];
const scout = ['  _o_', ' /-+\\___', '(=@=<_-\'', ' \\_+/_\\_>', '     \\o]'];
const exhaust = ['..=', '-==', '..~', '.-='];

export const siege: Design = {
  title: 'Death Star',
  keywords: 'Star Wars TIE fighter X-wing Endor space trap',
  icon: '|-o-|',
  ink: '#8acadf',
  create: createSiege,
  miniature: String.raw`    *     .----.    +
  .    .-'  .:::'.
     .'    .::::::\ .
 ---/---==-------==\---
   '     :::::::::::'`,
  palette: {
    bg: '#080b15',
    pane: '#101423',
    edge: '#273048',
    text: '#edeff9',
    quiet: '#aab9d0',
    dim: '#92a0bf',
    accent: '#77e4ff',
    spark: '#ff9973',
    visited: '#80a8df',
    work: '#75d8fc',
    meeting: '#ff866f',
    hold: '#caadff',
  },
  description: 'Intercept TIEs over Yavin. Busier hours bring more fighters.',
  cue: 'Main tasks bring the exhaust port into range. Extras launch shuttles through the wreckage.',
  clock:
    'The Millennium Falcon leads the squadron toward the Imperial fleet across this block. Finished steps trace constellations. Sunlight follows the day.',
  timeline: {
    scenery: 'space',
    pin: '#ffcf72',
    leg: ['#283456', '#476991', '#63dfff', '#c6afff', '#ff8c77', '#f6ffff'],
    tower: ['     i i     ', '    [===]    ', '    _|#|_    ', '  _/==+==\\_  ', '<___==#==___>', "   `-----'   "],
    traveler(g, x, bottom, t, compact) {
      const frame = compact ? scout : hull;
      const beat = Math.floor(4 * t) % 4;
      const left = x - (compact ? 4 : 7);
      const top = bottom + 1 - frame.length;
      const engine = beat === 1 ? '#d3faff' : '#60e6ff';
      for (let i = 0; i < frame.length; i++)
        g.write(left, top + i, frame[i], i === 0 ? '#adc9ec' : '#f6ffff', true);
      const mid = top + (compact ? 2 : 3);
      g.put(left, mid, '(', engine);
      g.put(left + 1, mid - 1, '/', engine);
      g.put(left + 1, mid + 1, '\\', engine);
      g.write(left - 3, mid, exhaust[beat], engine);
      if (compact) return;
      // The bright drives from the pursuit shot trail the Falcon, staggered
      // below the distant ships. Keep them clear of the clock's white pin.
      const wing = x - 15 - Math.round(Math.sin(t * 1.6));
      g.write(wing - 2, mid + 1, '>-+-<', '#c6afff');
      g.put(wing - 2, mid + 1, '*', '#ff756e');
      g.put(wing + 2, mid + 1, '*', '#ff756e');
      g.write(wing - 10, mid - 2, '*=o=*', '#ffbe76');
    },
    day: ['#2e3b60', '#6589ae', '#73dfff', '#ceb0fb', '#ff885f', '#ecffff'],
    landmark: [' .-. ', '*-+-*', " `-' "],
  },
  atlas: { region: 'The spiral arm', draw: starMap },
  blocker: {
    draw: bridgeAlert,
    duration: 4.35,
    captionAt: .77,
    stillAt: 1.3,
    alt: 'Close-up of Admiral Ackbar turning and calling out as fighters cross the window. The Falcon banks toward the fleet, followed by the squadron.',
    caption: "IT'S A TRAP!",
    captionArt: `### ##### #  ####    ###    ##### ####   ###  ####  #
 #    #   ' #       #   #     #   #   # #   # #   # #
 #    #      ###    #####     #   ####  ##### ####  #
 #    #         #   #   #     #   #  #  #   # #
###   #     ####    #   #     #   #   # #   # #     #`,
  },
  rest: {
    draw: orbit,
    title: 'Quiet orbit',
    alt: 'A planet rising beyond the flight deck',
    sparks: '+:-*',
    hot: '#8beaff',
    cool: '#9673bc',
  },
  ending: {
    draw: fracture,
    duration: sortieTime,
    caption: sortieCaption,
    aftermath: 'Great shot, kid!',
    resolution:
      'Two proton torpedoes turn down. Their trails disappear beneath the rim of the exhaust shaft, one after the other. The fighter clears the intact station before the distant blast. Four ships head back to Yavin. Extra tasks launch shuttles.',
  },
  wrap: {
    draw: homecoming,
    horizon: String.raw`  .                .   __..---..__             *
        +           .-'  _..---.._'-.
              .   .'   .::::::::::::::::.    +
      %..........%.................%......
....-======---=----===+======----====-----=---....
  .             (   .:::::::::::::::::::::   *`,
  },
};
