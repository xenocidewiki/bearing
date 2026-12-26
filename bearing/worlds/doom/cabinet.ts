import { createKiln } from './kiln/index.ts';
import { monitor, type Frame } from './monitor.ts';
import type { World } from '../world.ts';

const host = globalThis as { bearingCabinet?: Blob };
let script: Promise<void> | undefined;
function engine() {
  if (!script)
    script = new Promise<void>((resolve, reject) => {
      const source = document.createElement('script');
      // File tabs have no Cache-Control. Some browsers revalidate bearing.js
      // on reload but reuse an older dynamically inserted engine script.
      source.src = location.protocol === 'file:' ? `arcade.js?${performance.timeOrigin}` : 'arcade.js';
      source.onload = () => resolve();
      source.onerror = () => {
        source.remove();
        script = undefined;
        reject(new Error('Engine unavailable'));
      };
      document.head.append(source);
    });
  return script;
}

type Response = Frame | { type: 'ready' } | { type: 'error'; message: string };

export function createCabinet(redraw: () => void, report: (message: string) => void) {
  let file: File | undefined, worker: Worker | undefined, frame: Frame | undefined;
  let generation = 0,
    busy = false,
    watch = 0,
    last = 0,
    frozen = false;
  let error = '';
  let workerUrl: string | undefined;

  function status() {
    return error || (!frame ? 'Starting engine...' : file ? 'Local IWAD demo' : 'Kiln · custom map');
  }

  function release() {
    generation++;
    clearTimeout(watch);
    worker?.terminate();
    worker = undefined;
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    workerUrl = undefined;
    frame = undefined;
    last = 0;
    error = '';
    busy = false;
  }
  function fail(reason: string) {
    release();
    error = reason;
    report(reason);
    redraw();
  }
  function render(dt: number) {
    busy = true;
    worker!.postMessage({ type: 'frame', dt });
    watch = window.setTimeout(() => fail('Engine stopped responding.'), 5000);
  }
  async function boot() {
    const id = generation;
    busy = true;
    try {
      await engine();
      if (id !== generation) return;
      const iwad = file ? await file.arrayBuffer() : createKiln().buffer;
      if (id !== generation) return;
      // Keep the URL alive until termination. Loading the worker can be
      // asynchronous even when its source is already in memory.
      workerUrl = URL.createObjectURL(host.bearingCabinet!);
      worker = new Worker(workerUrl);
      worker.onerror = (event) => {
        event.preventDefault();
        if (id === generation) fail('Could not start the local engine.');
      };
      worker.onmessage = ({ data }: MessageEvent<Response>) => {
        if (id !== generation) return;
        clearTimeout(watch);
        busy = false;
        if (data.type === 'error') return fail(data.message);
        if (data.type === 'ready') return render(32);
        // Always paint the initial view. Don't advance a paused view for a
        // frame that was already in flight when motion stopped.
        if (frame && frozen) return;
        const first = !frame;
        frame = data;
        if (first) redraw();
      };
      worker.postMessage({ type: 'start', iwad }, [iwad]);
      watch = window.setTimeout(() => fail('This IWAD did not start.'), 8000);
    } catch {
      if (id === generation) fail('Could not load the engine or IWAD.');
    }
  }
  const world: World = {
    draw(g, scene) {
      if (!frame && !busy && !error) void boot();
      frozen = scene.still || scene.phase === 'paused';
      if (!frame || frozen) last = scene.time;
      else if (!busy) {
        const dt = Math.min(200, (scene.time - last) * 1000);
        if (dt >= 28) {
          last = scene.time;
          render(dt);
        }
      }
      monitor(g, scene, frame, !!file, status());
    },
    status,
  };
  return {
    world,
    release,
    load(source?: File) {
      release();
      file = source;
    },
    hasFile: () => !!file,
  };
}
