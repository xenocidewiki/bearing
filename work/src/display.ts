import type { Grid } from './world.ts';

// Composite glyphs in memory, then touch only changed cells on the visible canvas.
// Moving a glider shouldn't re-rasterize an entire mountain range.
export class Display implements Grid {
  cols = 0;
  rows = 0;
  aspect = 0.59;
  private w = 0;
  private h = 0;
  private glyph: string[] = [];
  private ink: string[] = [];
  private painted: string[] = [];
  private colors: string[] = [];
  private readonly ctx: CanvasRenderingContext2D;
  constructor(canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }
  resize(glyphSize?: number) {
    const { canvas } = this.ctx;
    const { clientWidth: width, clientHeight: height } = canvas;
    const scale = Math.min(devicePixelRatio, 2);
    // Preserve detail at phone widths; don't let the stage become a wall of tiny print on a 4K display.
    const size = glyphSize ?? Math.max(8, Math.min(width / 118, height / 29, 18));
    this.w = Math.round(Math.max(4, size * 0.6) * scale);
    this.h = Math.round(this.w / 0.59);
    this.aspect = this.w / this.h;
    this.cols = Math.ceil((width * scale) / this.w);
    this.rows = Math.ceil((height * scale) / this.h);
    canvas.width = this.cols * this.w;
    canvas.height = this.rows * this.h;
    this.ctx.font = `500 ${this.w / 0.6}px JetBrains, monospace`;
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    const capacity = this.cols * this.rows;
    this.glyph.length = this.ink.length = this.painted.length = this.colors.length = capacity;
    this.painted.fill(' ');
  }
  begin() {
    this.glyph.fill(' ');
  }
  put(x: number, y: number, char: string, color: string) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || x >= this.cols || y < 0 || y >= this.rows) return;
    const i = y * this.cols + x;
    this.glyph[i] = char;
    this.ink[i] = color;
  }
  write(x: number, y: number, text: string, color: string, transparent = false) {
    x = Math.round(x);
    for (let i = Math.max(0, -x); i < text.length && x + i < this.cols; i++) {
      if (!transparent || text[i] !== ' ') this.put(x + i, y, text[i], color);
    }
  }
  line(x: number, y: number, x1: number, y1: number, char: string, color: string) {
    const dx = x1 - x,
      dy = y1 - y;
    const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
    this.put(x, y, char, color);
    for (let i = 1; i <= n; i++) this.put(x + (dx * i) / n, y + (dy * i) / n, char, color);
  }
  flush() {
    const { glyph, ink, painted, colors, cols, w, h, ctx } = this;
    // Leave a quarter-pixel gutter on each side for antialiased wide glyphs.
    const advance = w - 0.5;
    let color = '';
    let clippedRow = -1;
    for (let i = 0; i < glyph.length; i++) {
      const ch = glyph[i];
      if (ch === painted[i] && (ch === ' ' || colors[i] === ink[i])) continue;
      const x = (i % cols) * w;
      const y = Math.floor(i / cols) * h;
      // Font hinting can push a slash above its row or a descender below.
      // Clip once per dirty row so an incremental frame matches a fresh draw.
      if (clippedRow !== y) {
        if (clippedRow !== -1) ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, y, cols * w, h);
        ctx.clip();
        clippedRow = y;
        color = '';
      }
      if (painted[i] !== ' ') ctx.clearRect(x, y, w, h);
      if (ch !== ' ') {
        if (color !== ink[i]) ctx.fillStyle = color = ink[i];
        ctx.fillText(ch, x + w / 2, y + h * 0.53, advance);
      }
      painted[i] = ch;
      colors[i] = ink[i];
    }
    if (clippedRow !== -1) ctx.restore();
  }
}
