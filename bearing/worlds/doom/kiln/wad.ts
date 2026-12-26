export type Pixel = (x: number, y: number) => number;

// Stream little-endian records; both the lump directory and patch columns use backpatched offsets.
export class Wad {
  private data = new Uint8Array(1 << 20);
  private directory: [string, number][] = [];
  pos = 12;

  byte(n: number) {
    if (this.pos === this.data.length) {
      const more = new Uint8Array(this.pos * 2);
      more.set(this.data);
      this.data = more;
    }
    this.data[this.pos++] = n;
  }

  words(...values: number[]) {
    for (const n of values) {
      this.byte(n);
      this.byte(n >> 8);
    }
  }

  long(n: number) {
    this.words(n, n >> 16);
  }

  private setLong(offset: number, n: number) {
    for (let i = 0; i < 4; i++) this.data[offset + i] = n >> (8 * i);
  }

  name(s: string) {
    for (let i = 0; i < 8; i++) this.byte(s.charCodeAt(i));
  }

  lump(name: string) {
    this.directory.push([name, this.pos]);
  }

  // Negative samples are transparent. Each column contains runs of opaque pixels (posts).
  patch(name: string, width: number, height: number, pixel: Pixel, left = 0, top = 0) {
    this.lump(name);
    const start = this.pos;
    this.words(width, height, left, top);
    for (let x = 0; x < width; x++) this.long(0);
    for (let x = 0; x < width; x++) {
      this.setLong(start + 8 + 4 * x, this.pos - start);
      let length = 0;
      for (let y = 0; y <= height; y++) {
        const color = y < height ? pixel(x, y) : -1;
        if (color >= 0) {
          if (!length) {
            this.byte(y);
            length = this.pos;
            this.words(0);
          }
          this.byte(color);
        } else if (length) {
          this.data[length] = this.pos - length - 2;
          this.byte(0);
          length = 0;
        }
      }
      this.byte(255);
    }
  }

  finish() {
    this.data.set([73, 87, 65, 68]); // IWAD
    this.setLong(4, this.directory.length);
    const end = this.pos;
    this.setLong(8, end);
    for (const [index, [name, offset]] of this.directory.entries()) {
      this.long(offset);
      this.long((this.directory[index + 1]?.[1] ?? end) - offset);
      this.name(name);
    }
    return this.data.subarray(0, this.pos);
  }
}
