import type { Project } from './workspace.ts';

// Small silhouettes stay out of the reading column. The full-sized journal and
// the world picker have their own artwork instead.
const signs: Record<string, string> = {
  board: ` .----. .----. .----.
 | >> | | -- | |  x |
 :----: '----' :----:
 '----'        '----'`,
  work: `      |>       .
  .   |    /\\
  /\\ /\\  /  \\  /\\
_/  V  \\/    \\/  \\_`,
  inbox: `        @   .
    .  /|\\  ))
      /_|_\\
 ..--'  |  '--..`,
  plan: `    \\  |  /
  .  .---.  .
 ---(     )---
_____'---'_____`,
  priorities: `  |> 01 ====.
  |  02 === '
  '  03 ==`,
  pomodoro: `      _[]_
    .'  | '.
   (    '-> )
    '.___.'`,
  discover: `        .--< ?
  >----+
        '--> !`,
  tool: `      /\\    .
  .  /  \\ /\\
_/\\_/ ^  V  \\__`,
};

export function sign(view: string) {
  const image = signs[view];
  return image ? `<pre aria-hidden="true" class="insignia">${image.replaceAll('<', '&lt;')}</pre>` : '';
}

// A local cross-section, not a percent complete. Centre long routes on the
// current step. Arrows mean there are more known steps on that side.
export function ridge(p: Project) {
  const visible = Math.min(7, p.steps.length);
  const start = Math.max(0, Math.min(p.current - 3, p.steps.length - visible));
  const width = 50;
  const rows = Array.from({ length: 7 }, () => Array<string>(width).fill(' '));
  const put = (x: number, y: number, glyph: string, style = '') => {
    rows[y][x] = style ? `<i class="${style}">${glyph}</i>` : glyph;
  };
  const backdrop = [
    '      +                  .               *        ',
    '            .    /\\             /\\               ',
    '   /\\          /  \\     /\\    /  \\       /\\     ',
    '__/  \\_/\\_/\\__/    \\___/  \\__/    \\_/\\__/  \\____',
    '     ^    ^      ^   ^     ^    ^          ^   ^   ',
    '   ^ |  ^ |   ^  |   |     |  ^ |    ^   ^ |   |   ',
    ' ..|..,,|.....|..,,~~,,....,,,|..,,,,|,,,|..,,,.. ',
  ];
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < width; x++) rows[y][x] = backdrop[y][x] ?? ' ';
  }
  let lastX = 0,
    lastY = 0;
  for (let n = 0; n < visible; n++) {
    const index = start + n;
    const step = p.steps[index];
    const x = visible === 1 ? 25 : Math.round(4 + (41 * n) / (visible - 1));
    const y = 5 - ((n * 2) % 3);
    const selected = index === p.current && !step.done;
    if (n) {
      for (let col = lastX + 2; col < x - 1; col++) {
        const row = lastY + Math.round(((y - lastY) * (col - lastX)) / (x - lastX));
        const reached = !!p.steps[index - 1].done;
        put(col, row, reached ? '=' : '.', reached ? 'reached' : 'ahead');
      }
    }
    const style = selected ? 'located' : step.done ? 'reached' : 'ahead';
    put(x - 1, y, '[', style);
    put(x, y, step.done ? 'x' : selected ? '@' : ' ', style);
    put(x + 1, y, ']', style);
    if (selected) {
      put(x, y - 2, '|', style);
      put(x + 1, y - 2, '>', style);
      put(x, y - 1, '|', style);
    }
    lastX = x;
    lastY = y;
  }
  if (start) put(0, 5, '&lt;', 'ahead');
  if (start + visible < p.steps.length) put(width - 1, lastY, '>', 'ahead');
  return `<pre class="ridge" aria-hidden="true">${rows.map((row) => row.join('')).join('\n')}</pre>`;
}
