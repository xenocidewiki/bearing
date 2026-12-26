// SPDX-License-Identifier: GPL-2.0-or-later
// The build supplies the MEMFS-only Emscripten factory and its inline WASM.
interface Engine {
  FS: { writeFile(path: string, data: Uint8Array, options: { canOwn: boolean }): void };
  HEAP32: Int32Array<ArrayBuffer>;
  stringToNewUTF8(value: string): number;
  _malloc(size: number): number;
  _kiosko_start(args: number): void;
  _kiosko_set_time(ms: number): void;
  _kiosko_time(): number;
  _kiosko_screen(): number;
  _kiosko_width(): number;
  _kiosko_height(): number;
  _kiosko_state(out: number): void;
  _doomgeneric_Tick(): void;
}

declare function Module(options: {
  wasmBinary: ArrayBuffer;
  print(): void;
  printErr(): void;
}): Promise<Engine>;
declare const encodedWasm: string;

type Request = { type: 'start'; iwad: ArrayBuffer } | { type: 'frame'; dt: number };

const port = self as DedicatedWorkerGlobalScope;

function fail(message: string) {
  port.postMessage({ type: 'error', message });
  port.close();
}

// Never use a supplied filename or command line. Check every directory span
// before handing the file to C, including those after the first map marker.
function identify(view: DataView) {
  if (view.byteLength < 12 || view.getUint32(0) !== 0x49574144) return; // IWAD
  const count = view.getUint32(4, true);
  let offset = view.getUint32(8, true);
  if (offset < 12 || offset + count * 16 > view.byteLength) return;

  let episode = false,
    full = false,
    ultimate = false,
    sequel = false;
  const recordings = ['DEMO1', 'DEMO2', 'DEMO3', 'DEMO4'];
  const demos = [0, 0, 0, 0];
  function named(name: string) {
    for (let i = 0; i < name.length; i++) {
      const c = view.getUint8(offset + 8 + i);
      if ((c >= 97 && c <= 122 ? c - 32 : c) !== name.charCodeAt(i)) return false;
    }
    return view.getUint8(offset + 8 + name.length) === 0;
  }
  for (let i = 0; i < count; i++, offset += 16) {
    const at = view.getUint32(offset, true);
    const size = view.getUint32(offset + 4, true);
    // Empty markers have no payload and their offsets can be arbitrary.
    if (size && at + size > view.byteLength) return;
    if (named('MAP01')) sequel = true;
    else if (named('E1M1')) episode = true;
    else if (named('E3M1')) full = true;
    else if (named('E4M1')) ultimate = true;
    else {
      const recording = recordings.findIndex(named);
      // W_CheckNumForName uses the last matching entry, even if empty.
      if (recording >= 0) demos[recording] = offset;
    }
  }
  if (!sequel && !episode) return;
  const path = sequel ? '/doom2.wad' : full || ultimate ? '/doom.wad' : '/doom1.wad';
  if (sequel || !ultimate) demos.pop();
  return { path, demos };
}

// G_DoPlayDemo only warns on unknown versions, then reads a 13-byte
// header. G_ReadDemoTiccmd walks to a command-aligned marker without a
// length check. Validate the whole autoplay sequence before entering C.
function demoVersion(view: DataView, demos: number[]) {
  let version = 0;
  const invalid = 'Damaged demo recording.';
  for (const entry of demos) {
    if (!entry || !view.getUint32(entry + 4, true)) return 'Incomplete demo set.';
    const start = view.getUint32(entry, true);
    const end = start + view.getUint32(entry + 4, true);
    const code = view.getUint8(start);
    if (code !== 111) {
      if (code < 106 || code > 109 || (version && code !== version)) {
        return 'Unsupported demo version.';
      }
      version = code;
    }
    if (end <= start + 13) return invalid;
    const player = view.getUint8(start + 8);
    if (player >= 4 || !view.getUint8(start + 9 + player)) return invalid;
    let pos = start + 13;
    const stride = code === 111 ? 5 : 4;
    while (pos < end && view.getUint8(pos) !== 128) pos += stride;
    if (pos === start + 13 || pos >= end) return invalid;
  }
  return version || 109;
}

async function loadEngine() {
  const binary = atob(encodedWasm);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  // Engine output can contain strings from the uploaded file. Never relay it.
  return Module({ wasmBinary: bytes.buffer, print() {}, printErr() {} });
}

function play(engine: Engine) {
  const width = engine._kiosko_width();
  // The native 320x200 view reserves the bottom 32 lines for the player's HUD.
  const height = engine._kiosko_height() - 32;
  const screen = engine._kiosko_screen();
  const state = engine._malloc(16 * 4);
  const index = state >>> 2;
  engine._kiosko_state(state);

  // The port advances its own virtual clock during wipes and sleeps. Schedule
  // from the resulting clock, on exact 35 Hz boundaries relative to t=1 ms.
  // Its single-player command queue can buffer at most three tics at a time.
  function tick(tics: number) {
    const now = Math.floor(((engine._kiosko_time() - 1) * 35) / 1000);
    engine._kiosko_set_time(1 + Math.ceil(((now + tics) * 1000) / 35));
    engine._doomgeneric_Tick();
    engine._kiosko_state(state);
  }

  // D_DoAdvanceDemo owns the sequence. Fast-forward over title/credit cards
  // (up to 11 s each), never using -playdemo, which exits after one replay.
  function seekDemo() {
    for (let steps = 0; steps < 280; steps++) {
      if (engine.HEAP32[index] === 0 && engine.HEAP32[index + 1]) return;
      tick(3);
    }
    throw new Error('No demo gameplay');
  }

  let pending = 0;
  function frame(dt: number) {
    pending += dt * 35;
    while (pending >= 1000) {
      const tics = Math.min(3, Math.floor(pending / 1000));
      pending -= tics * 1000;
      tick(tics);
      seekDemo();
    }
    // The heap itself cannot be transferred. Reacquire views after possible
    // memory growth and copy the engine's native 0x00RRGGBB words once.
    const pixels = new Uint32Array(engine.HEAP32.buffer, screen, width * height).slice();
    port.postMessage({ type: 'frame', pixels, width, height }, [pixels.buffer]);
  }

  seekDemo();
  port.onmessage = ({ data }: MessageEvent<Request>) => {
    try {
      if (data?.type === 'frame' && Number.isFinite(data.dt) && data.dt >= 0 && data.dt <= 200) {
        frame(data.dt);
      } else {
        fail('Invalid engine command.');
      }
    } catch {
      fail('Demo playback stopped.');
    }
  };
  port.postMessage({ type: 'ready' });
}

port.onmessage = async ({ data }: MessageEvent<Request>) => {
  port.onmessage = () => fail('The engine is already starting.');
  if (data?.type !== 'start' || !(data.iwad instanceof ArrayBuffer)) {
    return fail('Invalid engine startup request.');
  }
  const view = new DataView(data.iwad);
  const wad = identify(view);
  if (!wad) return fail('Not a supported classic IWAD.');
  const version = demoVersion(view, wad.demos);
  if (typeof version === 'string') return fail(version);
  // Keep automatic episode/edition selection for 1.9 and longtics.
  const options = version < 109 ? `\n-gameversion\n${['1.666', '1.7', '1.8'][version - 106]}` : '';

  if (typeof WebAssembly === 'undefined') return fail('WebAssembly unavailable. Try another browser.');
  let engine: Engine;
  try {
    engine = await loadEngine();
  } catch (error) {
    if (error instanceof WebAssembly.CompileError) {
      return fail('WebAssembly blocked or unsupported. Check browser policy.');
    }
    return fail('Could not initialize the local engine runtime.');
  }
  try {
    engine.FS.writeFile(wad.path, new Uint8Array(data.iwad), { canOwn: true });
    engine._kiosko_set_time(1); // fix the nonzero I_GetTime basetime
    engine._kiosko_start(engine.stringToNewUTF8(`-iwad\n${wad.path}\n-nosound${options}`));
  } catch {
    return fail('IWAD incomplete or incompatible with the classic engine.');
  }
  try {
    play(engine);
  } catch {
    fail('Demo failed to start.');
  }
};

export {};
