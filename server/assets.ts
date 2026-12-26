import { fileURLToPath } from 'node:url';

// Only these public routes may resolve to files. Nothing in the source tree,
// the private home, or the standalone prototype is a web root.
const dist = new URL('../dist/', import.meta.url);
const html = 'text/html; charset=utf-8';
const script = 'text/javascript; charset=utf-8';
const css = 'text/css; charset=utf-8';
const font = 'font/woff2';

function asset(path: string, type: string) {
  return { file: fileURLToPath(new URL(path, dist)), type };
}

export const assets = new Map([
  ['/boards.html', asset('bearing/index.html', html)],
  ['/bearing.js', asset('bearing/bearing.js', script)],
  ['/bearing.css', asset('bearing/bearing.css', css)],
  ['/arcade.js', asset('bearing/arcade.js', script)],
  ['/tasks.schema.json', asset('bearing/tasks.schema.json', 'application/schema+json; charset=utf-8')],
  ['/fonts/geist.woff2', asset('bearing/fonts/geist.woff2', font)],
  ['/fonts/jetbrains-mono.woff2', asset('bearing/fonts/jetbrains-mono.woff2', font)],
  ['/fonts/pixelify-sans.woff2', asset('bearing/fonts/pixelify-sans.woff2', font)],
  ['/roadmap', asset('roadmap/index.html', html)],
  ['/build/roadmap.js', asset('roadmap/build/roadmap.js', script)],
  ['/build/roadmap.css', asset('roadmap/build/roadmap.css', css)],
  ['/build/geist-latin-wght-normal-T72VVCUW.woff2', asset('roadmap/build/geist-latin-wght-normal-T72VVCUW.woff2', font)],
  ['/build/jetbrains-mono-VBS632QH.woff2', asset('roadmap/build/jetbrains-mono-VBS632QH.woff2', font)],
]);
