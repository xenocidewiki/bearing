import { grain } from './materials.ts';
import type { Wad } from './wad.ts';

// Five-bit scan lines, top to bottom, in the panel's square-cut lettering.
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.:!/?%+_,<>[]()=\\"\'#$&*;@^';
const glyphs = (
  'ehvhh uhuhu fgggf uhhhu vgugv vgugg fgnhf hhvhh e444e 711he ikoki ggggv hrlhh ' +
  'hpljh ehhhe uhugg ehhjf uhuki fge1u v4444 hhhhe hhha4 hhlrh ha4ah ha444 v248v ' +
  'ehhhe 4c44e u1egv u161u hhv11 vgu1u eguhe v1248 ehehe ehf1e ' +
  '00v00 00004 04040 44404 1248g e1604 h248h 04v40 0000v 00048 24842 84248 e888e e222e ' +
  '48884 42224 0v0v0 g8421 aa000 44000 avava 4fgu4 ckujd 0aea0 04048 evngf 4ah00'
)
  .replaceAll(' ', '')
  .split('')
  .map((c) => parseInt(c, 32));

function text(label: string, x: number, y: number, scale = 1) {
  if (y < 0 || y >= 5 * scale || x < 0 || x >= label.length * 6 * scale) return false;
  x = Math.floor(x / scale);
  const i = letters.indexOf(label[(x / 6) | 0]);
  return i >= 0 && (glyphs[5 * i + Math.floor(y / scale)] & (16 >> x % 6)) !== 0;
}

export function panels(w: Wad) {
  function label(name: string, title: string, scale = 2, color = 255) {
    w.patch(name, title.length * 6 * scale, 6 * scale, (x, y) => (text(title, x, y, scale) ? color : -1));
  }
  function poster(name: string, title: string, sub: string, hint: string) {
    const scale = title === 'KILN' ? 9 : 3;
    w.patch(name, 320, 200, (x, y) => {
      const u = x - 160,
        a = Math.abs(u);
      const dx = u + ((title.length * 6 - 1) * scale) / 2;
      const dy = y - 76 + Math.floor((5 * scale) / 2);
      if (text(title, dx, dy, scale)) return dy < scale * 3 ? 255 : 63;
      if (text(title, dx - 3, dy - 4, scale)) return 0;
      if (text(sub, u + sub.length * 6, y - 125, 2)) return 94;
      if (text(hint, u + hint.length * 3, y - 167)) return 255;
      if (y > 185 && (x + y) % 27 < 11) return 138;
      if (y > 146 && a < 72) return 3;
      if (a > 88 && y > 12 + (51 * grain(a >> 4, 1)) / 2) {
        if (a % 16 < 3 && y % 16 < 10) return 80;
        return a % 16 === 15 ? 22 : 4;
      }
      const r = Math.hypot(u, y - 72);
      if (Math.abs(r - 63) < 1 || Math.abs(r - 66) < 0.6) return 56;
      if (r < 58 && y % 8 !== 0) return 53 - y / 9;
      return y < 141 ? 2 + y / 10 + grain(x, y) : 3;
    });
  }
  w.lump('ENDOOM');
  for (let y = 0; y < 25; y++) {
    for (let x = 0; x < 80; x++) {
      const mark = text('KILN', x - 17, y - 7, 2);
      w.byte(mark ? 219 : y === 19 ? 'THE FOUNDRY IS COLD'.charCodeAt(x - 30) || 32 : 32);
      w.byte(mark ? 0x1e : 0x1b);
    }
  }
  poster('TITLEPIC', 'KILN', 'THE FOUNDRY', 'CLEAR THE HALL  /  RECLAIM THE SUN');
  poster('CREDIT', 'THE NORTH GALLERY', 'HOLDS THE BLUE KEY', 'USE IT ON THE DIAMOND GATE');
  poster('HELP2', 'ARC DRIVER', 'TAKE THE TWIN RAILS', 'DODGE THE SENTRIES  /  RECOVER THE CORE');
  poster('HELP1', 'THE CORE', 'PAST THE BLUE GATE', 'COLLECT THE GOLD SUN TO COMPLETE THE RUN');

  for (let n = 33; n <= 95; n++) label('STCFN' + String(n).padStart(3, '0'), String.fromCharCode(n), 1);
  for (let i = 0; i < 10; i++) {
    label('STTNUM' + i, String(i), 2, 94);
    label('STYSNUM' + i, String(i), 1, 62);
    label('AMMNUM' + i, String(i), 1);
    if (i >= 2 && i <= 7) label('STGNUM' + i, String(i), 1, 15);
    if (i < 6) w.patch('STKEYS' + i, 8, 5, (x, y) => (x + y < 2 ? -1 : [91, 58, 112][i % 3]));
  }
  label('STTMINUS', '-');
  label('STTPRCNT', '%');
  w.patch('STBAR', 320, 32, (x, y) => {
    if (text('CHARGE', x - 9, y - 20) || text('HULL', x - 64, y - 20) || text('SHIELD', x - 188, y - 20))
      return 62;
    if (
      x > 245 &&
      y >= 5 &&
      y < 29 &&
      text(['PIN', 'RNG', 'ION', 'GAS'][((y - 5) / 6) | 0], x - 251, (y - 5) % 6)
    )
      return 84;
    if (y < 2 || y > 29) return 18;
    return x === 49 || x === 103 || x === 180 || x === 236 || x === 248 ? 15 : 2 + grain(x, y);
  });
  w.patch('STARMS', 39, 32, (x, y) => (text('DRIVE', x - 6, y - 23) ? 58 : 7));
  w.patch('STFB0', 32, 32, (x, y) => 7 + grain(x, y));
  function dial(name: string, stage: number, shift = 0) {
    w.patch('STF' + name, 32, 32, (x, y) => {
      const r = Math.hypot(x - 16, y - 16);
      if (r < 4) return 255;
      if (r > 13 || r < 7) return 2;
      if (y - 16 > 13 - stage * 5) return 9;
      return Math.sin(Math.atan2(y - 16, x - 16) * 8 + shift) < 0 ? 20 : stage < 3 ? 91 : 53;
    });
  }
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 3; j++) dial(`ST${i}${j}`, i, j * 2);
    for (const state of ['TR', 'TL']) dial(state + i + '0', i, state === 'TR' ? 1 : -1);
    for (const state of ['OUCH', 'EVL', 'KILL']) dial(state + i, state === 'OUCH' ? 4 : i, 3);
  }
  dial('GOD0', 0);
  dial('DEAD0', 6);
  label('M_PAUSE', 'HOLD');
  label('M_DOOM', 'KILN', 5, 62);
  const menu = {
    NGAME: 'START',
    OPTION: 'OPTIONS',
    LOADG: 'LOAD',
    SAVEG: 'SAVE',
    RDTHIS: 'BRIEFING',
    QUITG: 'QUIT',
    EPISOD: 'SECTOR',
    EPI1: 'FOUNDRY',
    EPI2: 'LOCKED',
    EPI3: 'LOCKED',
    NEWG: 'START',
    SKILL: 'HEAT',
    JKILL: 'EMBER',
    ROUGH: 'SPARK',
    HURT: 'BLAZE',
    ULTRA: 'PLASMA',
    NMARE: 'SUPERNOVA',
    OPTTTL: 'OPTIONS',
    ENDGAM: 'END RUN',
    MESSG: 'MESSAGES',
    MSGON: 'ON',
    MSGOFF: 'OFF',
    DETAIL: 'DETAIL',
    GDHIGH: 'HIGH',
    GDLOW: 'LOW',
    SCRNSZ: 'SCREEN',
    MSENS: 'SENSITIVITY',
    SVOL: 'VOLUME',
    SFXVOL: 'EFFECTS',
    MUSVOL: 'MUSIC',
  };
  for (const [key, title] of Object.entries(menu)) label('M_' + key, title);
  for (const key of ['SKULL1', 'SKULL2']) label('M_' + key, '>', 3, key === 'SKULL1' ? 91 : 63);
  for (const part of ['THERML', 'THERMM', 'THERMR', 'THERMO', 'LSLEFT', 'LSCNTR', 'LSRGHT', 'CELL1', 'CELL2']) {
    w.patch('M_' + part, 8, 8, (_, y) => (part === 'THERMO' ? 62 : y === 4 ? 82 : -1));
  }
  for (const part of ['T', 'B', 'L', 'R', 'TL', 'TR', 'BL', 'BR']) {
    w.patch('BRDR_' + part, 8, 8, (x, y) => (x === 0 || y === 0 ? 18 : 3));
  }
}
