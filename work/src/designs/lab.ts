import type { Design } from '../design.ts';
import { createLab } from '../conduit.ts';
import { breakout, breakoutCaption, breakoutTime } from '../lockdown.ts';
import { afterHours, jam, labMap } from '../lab.ts';
import { chamberClock, chamberParcel, chamberSpan } from '../lab-route.ts';
import { cakeLoop } from '../cake.ts';

export const lab: Design = {
  title: 'Portal Lab',
  keywords: 'portals test chamber laboratory GLaDOS boss momentum cake rocket incinerator',
  icon: '(>o<)',
  ink: '#70e5fa',
  create: createLab,
  miniature: String.raw`  .--.         .--.
 /  /  .[*].    \  \
(  (  '     '->  )  )
 \  \           /  /
  '--'         '--'`,
  palette: {
    bg: '#070e14',
    pane: '#101c23',
    edge: '#29414b',
    text: '#f1fbff',
    quiet: '#aec7d0',
    dim: '#86a7af',
    accent: '#52dfff',
    spark: '#ffab62',
    visited: '#8ab4c5',
    work: '#80f1cf',
    meeting: '#ff994e',
    hold: '#a1efb0',
  },
  description: 'Drop through the floor. Fly out of the wall.',
  cue: 'Finish Main to face GLaDOS. Extras light the storeroom.',
  clock: 'The box on the timeline follows this block. Focus lights its flight path in the lab.',
  timeline: {
    scenery: 'custom',
    drawLeg: chamberClock,
    drawSpan: chamberSpan,
    pin: '#ff994e',
    leg: ['#203b49', '#49899f', '#48d9ff', '#ff994e', '#ff987b', '#edfcff'],
    day: ['#234353', '#5f9eab', '#48d9ff', '#a1efb0', '#ff994e', '#edfcff'],
    traveler: chamberParcel,
  },
  atlas: { region: 'Test chambers', draw: labMap },
  blocker: {
    draw: jam,
    caption: 'Infinite loop',
    alt: 'The same parcel keeps falling out of the wrong portal.',
  },
  rest: {
    draw: cakeLoop,
    title: 'Your slice is ready',
    wide: true,
    alt: 'A candlelit chocolate cake. A slice loops through two portals and never reaches the plate. Scrawled on the wall: THE CAKE IS A LIE.',
    sparks: 'o:+.',
    hot: '#48d9ff',
    cool: '#ff994e',
  },
  ending: {
    draw: breakout,
    size: (width, height) => Math.max(7, Math.min(16, height / 69, width / 112)),
    duration: breakoutTime,
    caption: breakoutCaption,
    aftermath: 'There was a cake.',
    resolution:
      'GLaDOS swings down from the ceiling and turns her yellow eye toward the turret. A rocket passes through two portals and knocks her red core free. The gripper drops it into the incinerator. GLaDOS is pulled up in a shower of sparks. A candlelit cake waits in storage. Extras light more bays.',
  },
  wrap: {
    draw: afterHours,
    horizon: String.raw`        %            %             %
     .--|--.      .--|--.       .--|--.
    /   |   \    /   |   \     /   |   \
   (  _ | _  )--(  _ | _  )---(  _ | _  )
   |   \|/   |  |   \|/   |   |   \|/   |
===|====+====|==|====+====|===|====+====|===`,
  },
};
