import { full, small } from './rest/fellowship.ts';
import { noise, type Grid } from './world.ts';

const { abs, ceil, cos, floor, max, min, round, sin } = Math;
const impact = 0.78;
const ice = '#d8ffff',
  silver = '#8bdfef',
  blue = '#4294d0';
const grey = '#96bbdd',
  fold = '#52658e',
  beard = '#daeaff',
  skin = '#ffbd81';
const coals = ['#9f2930', '#db3720', '#ff6923', '#ffae32', '#ffe282', '#fff4b5'];

// Keep the watchfire portraits down to the nose. Below it the pipe is gone,
// the shoulders square up and the wind catches the cloak from the right.
function cut(lines: string[]) {
  return lines.map((text) => ({ text, left: text.search(/\S/) }));
}

const tall = {
  body: cut([
    ...full.gandalf.slice(0, 14).map(({ text }) => '          ' + text),
    ...String.raw`               / ( /\   .-~~--..-~~.  \ \
           _.-' (  (   (/  .----.  \)  ) '-._
         .' .::(   )  /  /   ..  \  \ ( .::#%\
        / .:##/  (  ( | (  |   | )  ) ) \::#%#|
      .'.:###(    )  \|  ) |  (  | / (  /\:##/|
    .' .:##%/ \  (  (  \ | /   ) /   ) /  |#/ |
  .'  .:##/    '-.\  )  ) (  |  / ( / /   /  /|
 / .::##/    .:::::\(  /  |  ) / / / /:  /.-':|
/.-' /'   .:###:.-' \ (  /| / ( / / /:. /##/ :|
    /   .:##:.-'  .::\ )  |/  /  / /:: /%/  /:|
   /  .:#:.-'  .:###::\  ( / /  / /:: /'  .':/|
  /..:-'    .:##::---' \  / / .' /::.'  .' :/ |
 /-'    _.-'##/    .:::.\/ /-' .:::.' .:  .':  \
    _.-' .:#/    .:##%::| V .::::.-' .:  /::|\  \
 .-'  .::#/    .::#%/  /| .::.-'   .:   /::/| \  \
/_.--'  /   ..:##%/  /::|:-'  /  .::   /::/ |  \  \
      .' ..::##%/  /:.-'    /  .::   /::/  |:  \  \
    .'..:##%:-'   .-' /   /  .::   .'::/   |::  \  \
  .'_.--''   _.-'   .:  /  .::   .':::/   /|::.  \  \
 /-'  _..--''   _.-'  .: .::   .'::::/   / |:::.  \  \
    .'____..--''_.--'_.-''--..___..-'--.'__|___..--'--'
              (_____.'                  '---._____)`.split('\n'),
  ]),
  brim: 10,
  chin: 14,
  tip: 27,
  face: 29,
  hand: 58,
  grip: 18,
  lift: 5,
  sleeve: cut(
    String.raw` .--.._______..---.
/  .::..____..-':/|
| .:##::----'  .:||
|.:#%::   .-' .::/|
\:#%: .-'   .:::/ |
 \:.-'   ..::#:/ /
  \   .::###::/ /
   '._.::::.-'.'
      '-----'`.split('\n'),
  ),
  crown: full.staff.slice(0, 5),
};

const middle = {
  body: cut([
    ...small.gandalf.slice(0, 8).map(({ text }) => '      ' + text),
    ...String.raw`         )/  .-~~--~-. \(
       .'(  (/  --  \) ) '-.
      /#%|\ | (|  |) | /|::#|
    .':#| ) \ | (  / ( |:#/'|
  .':#%/ (   )|  )/  ) /#' :|
 /.-'/  .:\  \|  /  /./'  .:|
    / .:#%:\  ) (  / /  .:/ |
  .' .:#/.::'.\|/-' / .::/|  \
 /_.-' /::/ .: V .-' .::/ |:  \
     .'::/ .:-'   / .::/  |::  \
   .'::.-'  /   / .:::/  /|::.  \
 .'.-'  _.-' .:' .:::/  / |:::.  \
/_.---''__..-'---...__.'__|___..--'
        (____.'          '-.____)`.split('\n'),
  ]),
  brim: 5,
  chin: 8,
  tip: 15,
  face: 17,
  hand: 36,
  grip: 11,
  lift: 3,
  sleeve: cut(
    String.raw` .--..___.-.
/ .::--' .:|
|:#: .-' :/|
\:-'  .::/ /
 \..:##/ .'
  '--..-'`.split('\n'),
  ),
  crown: cut(['  .-', ' (|__)', ' / * )', '  \\//']),
};

const short = { ...middle, body: middle.body.slice(0, 16).concat(middle.body.slice(19)) };

const little = {
  body: cut(
    String.raw`         _..-.
       .':#.-'
   _.-'--=='--._
  '---/ _  _\---'
     (  o  o )
     / /~--~\ \
   .'| (|  |) |\
 .'#/ \ | (/ /:|
/-'/.:#\| / /:| \
 .'::/  V .'::|  \
/_.-'_.--'--._|_.-'
    (___'   '___)`.split('\n'),
  ),
  brim: 4,
  chin: 5,
  tip: 9,
  face: 9,
  hand: 21,
  grip: 7,
  lift: 2,
  sleeve: cut([' .---.', '/.::/|', '\\:#/ /', " '--'"]),
  crown: cut([' ._', '(* )', ' ))']),
};

function wizard(g: Grid, t: number, staff: number, deck: number, art: typeof tall) {
  const { body, brim, chin, tip, face, hand, grip, lift, sleeve, crown } = art;
  const x = staff - hand,
    y = deck - body.length;
  // The wrist leads. Shear the sleeve from a fixed shoulder, not the whole figure.
  const raised = round(lift * min(1, max(0, (impact - t) / 0.23), 0.35 + t * 1.6));
  const fist = y + grip - raised;
  const top = y + lift - raised;
  const gem = top + (art === little ? 1 : 2);
  const flash = max(0, 1 - abs(t - impact) * 2);
  const rays = round(2 + flash * (lift + 2));
  g.line(staff - rays, gem, staff + rays, gem, '-', silver);
  g.line(staff, gem - rays * 0.55, staff, gem, '|', ice);
  for (let side = -1; side <= 1; side += 2) {
    g.put(staff + side * (rays + 1), gem, '+', ice);
    g.put(staff + side * rays * 0.7, gem - rays * 0.4, side > 0 ? '/' : '\\', silver);
  }
  const width = sleeve[0].text.length;
  for (let i = 0; i < sleeve.length; i++) {
    const { text, left } = sleeve[i];
    for (let j = left; j < text.length; j++) {
      const row = y + grip - 1 + i - round((raised * j) / (width - 1));
      g.put(staff - width + j, row, text[j], i === 0 ? silver : ':#%'.includes(text[j]) ? fold : grey);
    }
  }
  for (let i = 0; i < body.length; i++) {
    const { text, left } = body[i];
    for (let j = left; j < text.length; j++) {
      const ch = text[j];
      const d = abs(j - face);
      let color = ':#%'.includes(ch) ? fold : grey;
      if (i >= brim && i < chin && d <= ceil(face * 0.3)) color = ch === 'o' ? ice : skin;
      else if (i >= brim && i <= tip && d <= min(face * 0.4, tip - i + 1)) color = beard;
      else if (j > face && j >= text.length - 2) color = t < impact ? skin : silver;
      g.put(x + j, y + i, ch, color);
    }
  }
  for (let row = top + crown.length; row <= deck - raised; row++) {
    g.put(staff, row, '|', t < impact ? '#ffc175' : ice);
    if (art !== little) g.put(staff + 1, row, '|', t < impact ? '#a3582e' : blue);
  }
  for (let i = 0; i < crown.length; i++) {
    const { text } = crown[i];
    g.write(staff - (art === little ? 1 : 3), top + i, text, flash > 0.3 ? ice : silver, true);
  }
  g.put(art === tall ? staff + 1 : staff, gem, '*', '#fff7dc');
  if (art === little) g.write(staff - 1, fist, '(=)', skin);
  else {
    g.write(staff - 2, fist - 1, '.--.', skin);
    g.write(staff - 2, fist, '(===)', skin);
    g.write(staff - 2, fist + 1, "'--'", skin);
  }
}

// Faceted piers of the Second Hall, continuing down into the gulf.
function hall(g: Grid, deck: number) {
  for (let i = 0; i < 4; i++) {
    const x = round(g.cols * (0.07 + i * (0.22 - i * 0.027)));
    const r = max(2, round(g.cols * 0.061 * 0.69 ** i));
    const edge = i === 0 ? '#465171' : '#303957';
    const shade = i === 0 ? '#252b46' : '#1b233d';
    for (let y = 0; y < g.rows; y++) {
      const flare = max(0, floor(deck * 0.24) - y);
      const side = r + 2 * flare;
      g.put(x - side, y, flare ? '\\' : '|', shade);
      g.put(x + side, y, flare ? '/' : '|', edge);
      g.put(x + side - 1, y, flare ? '/' : ':', shade);
      g.put(x - floor(r / 2), y, '|', shade);
      if (flare === 1 || flare === 2) g.line(x - side, y, x + side, y, flare === 1 ? '=' : '_', shade);
      if (flare === 0 && r > 3) {
        const cut = abs(y - round(deck * 0.4));
        if (cut < r / 2) {
          g.put(x + cut, y, y < deck * 0.4 ? '/' : '\\', edge);
          g.put(x - cut, y, y < deck * 0.4 ? '\\' : '/', edge);
        }
      }
    }
  }
}

// The fracture runs through the joints first. Each block then pivots
// about its own centre and drops, leaving two jagged, stationary abutments.
function bridge(g: Grid, staff: number, deck: number, age: number, left: number, right: number) {
  const span = right - left;
  const width = max(4, round(span / 8));
  const depth = max(2, round(g.rows * 0.085));
  for (let x = 0; x < g.cols; x++) {
    const broken = x >= left && x < right;
    const block = floor((x - left) / width);
    const local = x - left - block * width;
    const crack = age - 0.56 * (x - staff) / span;
    const drop = broken ? max(0, age - 0.19 - 0.56 * block * width / span) : 0;
    const tilt = (block % 2 ? -1 : 1) * min(1, drop * 1.8);
    const y = deck + round(g.rows * drop * drop * 0.68 + tilt * (local - width / 2));
    if (y >= g.rows) continue;
    const column = x - round(tilt * width * 0.4);
    const light = age >= 0 && abs(crack) < 0.08;
    const seam = local === 0;
    const hot = x >= left;
    const edge = hot ? '#efa660' : '#b0c4e7';
    const under = hot ? '#89444b' : '#485a7d';
    g.put(column, y, light ? '*' : seam ? '|' : tilt ? '-' : '=', light ? ice : edge);
    const arch = max(0, abs((x - left) / span - 0.5) - 0.32);
    const height = depth + min(g.rows - deck, floor(arch * arch * g.rows * 1.5));
    for (let dy = 1; dy <= height; dy++) {
      const joint = (local + floor(dy / 2)) % width === 0;
      const split = broken && crack >= 0 && joint;
      const ch = joint ? ((dy + block) % 2 ? '/' : '\\') : dy === height ? '_' : (dy % 2 ? ':' : '-');
      g.put(column, y + dy, ch, split ? silver : light ? blue : under);
    }
  }
  // Chips shear off at the leading edge, before the larger slabs give way.
  if (age < 0) return;
  for (let i = 0; i < span; i++) {
    const u = noise(i, 3);
    const fall = age - 0.55 * u - noise(i, 8) * 0.9;
    if (fall < 0 || fall > 1.2) continue;
    const x = left + span * u + fall * (noise(i, 9) - 0.5) * width * 3;
    const y = deck + fall * (g.rows * fall * 0.78 - noise(i, 4) * deck * 0.74);
    g.put(x, y, "'.:/+*"[i % 6], fall < 0.22 ? ice : i % 2 ? grey : fold);
  }
}

const compact = String.raw`_===_
/#V#V#\
|*@:@*|
_/##=##\_
/%#\_*_/#%\
\##<@>##/
\#/V\#/
|#| |#|
/##| |##\
/___| |___\
`.trim().split('\n');

const basalt = String.raw`_..=.._
/#%#V#%#\
/%#\#|#/#%\
|#\@@:@@/#|
\##-=-##/
__./##V##\.__
/%%#\##*##/#%%\
/##%#\_/#\_/#%##\
\##\#/*@*\#/##/
\##<@@@>##/
\%#\*/#%/
\##V##/
./##/ \##\.
|#%#| |#%#|
/##/   \##\
/%##|   |##%\
/____|   |____\
`.trim().split('\n');

const colossus = String.raw`___...___
_.-#%#V#%#-._
/#%%#\#|#/#%%#\
/##\##%#|#%##/##\
|%##\##\|/##/##%|
|#\#\@@@*@@@/#/#|
\##\__/#\__/##/
\##/#===#\##/
_____/##V###V##\_____
_.-##\#%#\#####/#%#/#-._
/%#%##\###\_V_/_###/##%#%\
/###%##|\###\*/###/|##%###\
\###/#\##\#/*\#/##/#\###/
\#/#%#\#/@@@\#/#%#\#/
\###<#*@@@*#>###/
\%##\#\@@@/#/##%/
\###\#\*/#/###/
\##%#\V/#%##/
./##\##V##/##\.
_/###%#/ \#%###\_
|###V##/   \##V###|
\#%##/     \##%#/
|##%#|     |#%##|
/#/#/       \#\#\
/%###|       |###%\
/###%#|       |#%###\
/______|       |______\
`.trim().split('\n');

const fists = [
  ['/###\\', '|%%%|', '\\===/'],
  ['/#####\\', '|%%%%%|', '\\=====/'],
  ['/#######\\', '|%%%%%%%|', '\\=======/'],
];

// A walking furnace: the core is visible through cracks in the stone.
function giant(g: Grid, t: number, deck: number, left: number, right: number) {
  const span = right - left;
  const body = deck >= 31 && span >= 66 ? colossus : deck >= 19 && span >= 40 ? basalt : compact;
  const height = body.length;
  const age = t - impact;
  const fall = max(0, age - 0.45);
  const recoil = min(1, max(0, (age - 0.18) * 3));
  const mid = round(left + span * (0.55 - 0.09 * min(t / impact, 1) + 0.052 * recoil));
  const top = deck - height + round(g.rows * 0.46 * fall ** 2);
  if (top - height * 0.52 >= g.rows) return;

  // Ragged plumes rise behind the shoulders and stream up as the body falls.
  for (let i = -4; i <= 4; i++) {
    const base = top + height * (0.32 + 0.054 * abs(i));
    const pitch = height * 0.16;
    const phase = i * 5.1 + t * 6;
    const plume = height * (0.5 + 0.1 * sin(phase) + fall * 0.26);
    for (let j = 0; j < plume; j++) {
      const u = j / plume;
      const x = mid + pitch * (i + u * sin(phase - u * 5));
      const r = round(pitch * (1 - u));
      for (let a = -r; a <= r; a++) {
        const heat = floor((1 - u) * 3 + (1 - abs(a) / (r + 1)) * 1.9);
        g.put(x + a, base - j, u > 0.84 ? '^' : '.:*%#'[heat], coals[heat]);
      }
    }
  }

  // Both arms reach for purchase as the feet lose contact with the deck.
  const shoulder = top + round(height * 0.42);
  const reach = min(height * 1.06, span * 0.41);
  for (let side = -1; side <= 1; side += 2) {
    const lift = recoil * (0.93 + 0.16 * sin(7 * t + side));
    const elbow = mid + side * reach * 0.75;
    const bend = shoulder + height * (0.18 - 0.32 * lift);
    const hand = mid + side * reach * (1 - 0.12 * lift);
    const wrist = shoulder + height * (0.34 - 0.75 * lift);
    const thickness = max(1, round(height * 0.105));
    for (let k = -thickness; k <= thickness; k++) {
      const color = k === -thickness ? coals[3] : k === thickness ? coals[0] : coals[1];
      g.line(mid + side * height * 0.27, shoulder + k, elbow, bend + k, k ? '#' : '%', color);
      g.line(elbow + k, bend, hand + k, wrist, k ? '#' : ':', color);
    }
    const fist = fists[thickness - 1];
    g.write(hand - thickness - 1, wrist - 1, fist[0], coals[2]);
    g.write(hand - thickness - 1, wrist, fist[1], coals[3]);
    g.write(hand - thickness - 1, wrist + 1, fist[2], coals[1]);
  }
  for (let row = 0; row < height; row++) {
    const line = body[row];
    const x = mid - floor(line.length / 2) + round((row / height - 0.5) * recoil * 4);
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === ' ') continue;
      const color = ch === '@' ? coals[5] : ch === '*' ? coals[4]
        : ch === '#' ? coals[0] : ch === '%' ? coals[1] : ch === 'V' ? coals[3] : coals[2];
      g.put(x + j, top + row, ch, color);
    }
  }
}

export function stand(g: Grid, t: number) {
  const { cols, rows } = g;
  const art = rows >= 46 && cols >= 128 ? tall
    : rows >= 30 && cols >= 82 ? middle : rows >= 26 && cols >= 78 ? short : little;
  const deck = max(art.body.length + 1, round(rows * 0.68));
  const staff = max(art.hand + 1, floor(cols * 0.4));
  const left = staff + max(4, round((cols - staff) * 0.09));
  const right = cols - round(cols * 0.09);
  const age = t - impact;
  hall(g, deck);
  for (let i = 0; i < cols * 0.46; i++) {
    const h = (noise(i, 62) + t * (0.2 + 0.25 * noise(i, 17))) % 1;
    const x = left + (right - left) * (noise(i, 21) - h * 0.16);
    const y = deck - h * deck + rows * max(0, age - 0.65) * 0.56;
    g.put(x, y, i % 4 ? '.' : "'", i % 3 ? coals[2] : coals[4]);
  }
  bridge(g, staff, deck, age, left, right);
  giant(g, t, deck, left, right);
  wizard(g, t, staff, deck, art);
  if (age < 0) return;
  const burst = max(0, 1 - age * 1.65);
  for (let i = 0; i < 24; i++) {
    const v = age * (1.1 + noise(i, 71));
    if (v >= 1) continue;
    const angle = i * 2.4;
    const r = deck * v * 0.62;
    g.put(
      staff + (cos(angle) * r) / g.aspect,
      deck + sin(angle) * r,
      v < 0.45 ? '+' : '.',
      v < 0.7 ? ice : blue,
    );
  }
  if (!burst) return;
  const ray = 2 + burst * deck * 0.48;
  g.line(staff - ray, deck, staff + ray, deck, '-', silver);
  g.line(staff, deck, staff + ray * 0.67, deck - ray * 0.48, '/', ice);
  g.put(staff, deck, '*', ice);
}
