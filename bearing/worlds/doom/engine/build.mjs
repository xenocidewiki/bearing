// SPDX-License-Identifier: GPL-2.0-or-later
// npm run build:engine -- [path/to/doom.mjs]
// To build from the accompanying C source instead of fetching the pinned binary:
//   tar -xzf bearing/worlds/doom/engine/doomgeneric-src.tar.gz -C "$tmp"
//   sh "$tmp/engine/build.sh"   # upstream Emscripten 4.0.20 Docker build
//   npm run build:engine -- "$tmp/engine/build/doom.mjs"
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { transform } from "esbuild";
import ts from "typescript";

const ref = "abedb91da2502361be5d4c05659e666b7f8f2d6e";
const url = `https://raw.githubusercontent.com/kiosko-lcd/kiosko-plugin-doom/${ref}/engine/build/doom.mjs`;
const sha256 = "9feff1c9f18218e5c64c3ff20bf6c55cb53ca3e41072da6f305f767280523c0c";

async function upstream() {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Engine download failed: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("Engine checksum mismatch");
  return bytes.toString("utf8");
}

// Emscripten SINGLE_FILE encodes bytes in one JS string literal. Lex the
// literal without evaluating or importing any part of the upstream module.
let glue = process.argv[2] ? await readFile(process.argv[2], "utf8") : await upstream();
const literal = glue.indexOf("return binaryDecode(") + "return binaryDecode(".length;
const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, glue.slice(literal));
if (scanner.scan() !== ts.SyntaxKind.StringLiteral) throw new Error("Expected inline WASM");
const wasm = Uint8Array.from(scanner.getTokenValue(), char => {
  const c = char.charCodeAt(0);
  return (~c >> 8) & c; // Emscripten binaryDecode
});
if (!WebAssembly.validate(wasm)) throw new Error("Invalid WASM");

// These anchors are specific to the pinned compiler output. Leave MEMFS,
// virtual devices, libc and the WebAssembly bytes unchanged. Remove Node's
// loader, NODEFS, stdin, preloads and lazy XHR files, not just their callers.
function replaceUntil(start, end, replacement = "") {
  const from = glue.indexOf(start);
  const to = glue.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Unexpected engine glue at ${start}`);
  glue = glue.slice(0, from) + replacement + glue.slice(to);
}
// Instantiate the bundled bytes directly. The upstream loader wraps compile
// failures (including CSP blocks) in a generic runtime abort.
replaceUntil("var wasmBinaryFile;", "function getWasmImports");
replaceUntil('if(Module["instantiateWasm"])', "var exports=receiveInstantiationResult", "var result=await WebAssembly.instantiate(wasmBinary,info);");
replaceUntil("var isFileURI=", "var readyPromiseResolve");
replaceUntil("var ENVIRONMENT_IS_WORKER=", "var arguments_=");
replaceUntil("var _scriptName=", "var out=console.log");
replaceUntil("var initRandomFill=", "return view=>crypto", "var initRandomFill=()=>{");
replaceUntil("var FS_stdin_getChar=", "var TTY=", "var FS_stdin_getChar=()=>null;");
replaceUntil("var ERRNO_CODES=", "var FS={root:", "const runDependencies=0;var dependenciesFulfilled;");
replaceUntil(",forceLoadFile(obj)", "var UTF8ToString=", "};");
replaceUntil("FS.createPreloadedFile=", 'if(Module["print"])', "FS.staticInit();{");
replaceUntil('Module["NODEFS"]=', "var _free,");
glue = glue.replace("{MEMFS,NODEFS}", "{MEMFS}").replace("export default Module;", "");
if (/\b(?:NODEFS|process|require|Buffer|readAsync|readBinary|XMLHttpRequest|fetch|eval|Function|import)\b/.test(glue)) {
  throw new Error("Unexpected host capability in engine glue");
}

const worker = await readFile(new URL("worker.ts", import.meta.url), "utf8");
// The optional sidecar must also start offline in workers without gzip streams.
const encoded = Buffer.from(wasm.buffer).toString("base64");
const { code } = await transform(`${glue}\nconst encodedWasm = "${encoded}";\n${worker}`, {
  loader: "ts", format: "iife", target: "es2022", minify: true,
});
const sidecar = `/*! DoomGeneric + Kiosko | GNU GPL v2 | No game data or warranty.
 * Source, licenses and regeneration: engine/ (build.mjs, worker.ts, doomgeneric-src.tar.gz).
 */
globalThis.bearingCabinet = new Blob([${JSON.stringify(code)}], { type: "text/javascript" });
`;
await writeFile(new URL("../arcade.js", import.meta.url), sidecar);
