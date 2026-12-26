import { noise, type Grid } from '../world.ts';

// The two trees, seven stars, crown, anvil and rayed star are cut at cell
// resolution. Shrinking the large engraving would lose the fine strokes.
const doors = [
  [
    '_.--^--._',
    ".-'    *    '-.",
    ".-'   *    .    *   '-.",
    ".'   *     .-^-.     *   '.",
    '/  *     .\\  |  /.     *  \\',
    '/    _.   \\__W__/   ._    \\',
    "/  .-' /)     .     (\\ '-.  \\",
    '/   /| /  .   ___   .  \\ |\\   \\',
    '/  .\\ | /.    _|_    .\\ | /.  \\',
    "|  `-.Y.-'   \\_____/   `-.Y.-'  |",
    '||  ()|()     /___\\     ()|()  ||',
    '||   (|)        .        (|)   ||',
    '||   /|\\        |        /|\\   ||',
    '||   )|(     \\  |  /     )|(   ||',
    '||   (|)   ----<*>----   (|)   ||',
    '||   )|(     /  |  \\     )|(   ||',
    '||   (|)        |        (|)   ||',
    '||  / | \\       :       / | \\  ||',
    '||_/_/ \\_\\______|______/_/ \\_\\_||',
  ],
  [
    '_.--^--._',
    ".-'    *    '-.",
    ".'   *   .   *   '.",
    '/  *    .\\|/.    *  \\',
    '/  *    \\__W__/    *  \\',
    '/  .v.     ___     .v.  \\',
    '|| .\\|/.   _|_   .\\|/. ||',
    "||`->Y<-' \\___/ `->Y<-'||",
    '||  (|)     .     (|)  ||',
    '||  )|(   \\ | /   )|(  ||',
    '||  (|) -- <*> -- (|)  ||',
    '||  )|(   / | \\   )|(  ||',
    '||_/ | \\____|____/ | \\_||',
  ],
  [
    '.-*-.',
    ".' * * '.",
    '/ *  W  * \\',
    '| * _|_ * |',
    '| Y \\_/ Y |',
    '||{ \\|/ }||',
    '||} <*> {||',
    '||{ /|\\ }||',
    '|/|\\ | /|\\|',
  ],
  ['.-*-.', '/. W .\\', '|Y = Y|', '|| * ||', '|A | A|'],
];

export function westGate(g: Grid, t: number, x: number, base: number, width: number, height: number) {
  let cut = doors[doors.length - 1];
  for (const art of doors) {
    if (art.length > height || art[art.length - 1].length > width) continue;
    cut = art;
    break;
  }
  const r = cut[cut.length - 1].length >> 1;
  const top = base - cut.length;
  // Recess the silver lines into black rock. The wave is slow enough that
  // the entire design is legible even on a still frame.
  const shine = Math.sin(t * 0.59) * (r + 5);
  for (let i = 0; i < cut.length; i++) {
    const row = cut[i];
    const span = row.length >> 1;
    const y = top + i;
    const edge = span + Math.min(4, Math.round(r * 0.28));
    for (let dx = -edge; dx <= edge; dx++) {
      const ch = row[dx + span];
      if (!ch) {
        const d = Math.abs(dx) - span;
        const stone = noise(dx + x, y);
        g.put(x + dx, y, d === 1 ? ' ' : stone < 0.6 ? ':' : '/', d < 3 ? '#122435' : '#24405b');
      } else {
        const bright = Math.abs(dx - shine + i * 0.32) < 2.5;
        const ink = ch === '*' ? '#fffde4' : bright ? '#f1ffff' : i < 5 || dx === 0 ? '#b4f9ff' : '#70ccf8';
        g.put(x + dx, y, ch, ink);
      }
    }
  }
  g.line(x - r - 1, base, x + r + 1, base, '=', '#74acbf');
}
