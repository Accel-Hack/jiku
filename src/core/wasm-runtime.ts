/**
 * Zero-dependency WebAssembly runtime bridge for Jiku's Rust engine (`jiku_wasm.wasm`).
 *
 * - Node.js 22+ and Bun: loads `jiku_wasm.wasm` synchronously on first call via
 *   `process.getBuiltinModule("node:fs")` so all synchronous Jiku APIs stay synchronous
 *   without introducing Node-only static imports into browser bundles.
 * - Browsers: call `await initJikuWasm(urlOrBytes)` once before calling Jiku APIs.
 */

type WasmExports = {
  memory: WebAssembly.Memory;
  jiku_alloc: (len: number) => number;
  jiku_free: (ptr: number, len: number) => void;
  jiku_result_ptr: () => number;
  jiku_result_len: () => number;
  jiku_invoke: (
    opPtr: number,
    opLen: number,
    payloadPtr: number,
    payloadLen: number,
  ) => number;
  jiku_validate: (ptr: number, len: number, allowTbd: number) => number;
  jiku_validate_markdown: (ptr: number, len: number, allowTbd: number) => number;
  jiku_format: (ptr: number, len: number) => number;
  jiku_diff: (
    beforePtr: number,
    beforeLen: number,
    afterPtr: number,
    afterLen: number,
  ) => number;
  jiku_render_svg: (ptr: number, len: number) => number;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

let cachedExports: WasmExports | null = null;
let pendingInit: Promise<void> | null = null;

const SENTINEL = "\uFDD0";
const LONE_SURROGATE_RE = /[\uD800-\uDFFF]/u;

/**
 * Losslessly encodes any unpaired UTF-16 surrogates (or literal U+FDD0) inside a
 * JS string using the `\uFDD0xxxx` sentinel so Rust UTF-8 strings preserve them.
 */
function encodeSurrogatesInString(input: string): string {
  if (!LONE_SURROGATE_RE.test(input) && !input.includes(SENTINEL)) {
    return input;
  }
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0xfdd0) {
      out += "\uFDD0fdd0";
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input.slice(i, i + 2);
        i += 1;
      } else {
        out += `\uFDD0${code.toString(16).padStart(4, "0")}`;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += `\uFDD0${code.toString(16).padStart(4, "0")}`;
    } else {
      out += input[i]!;
    }
  }
  return out;
}

/**
 * Replaces unpaired `\ud800`..`\udfff` JSON escape sequences produced by
 * `JSON.stringify` with `\uFDD0xxxx` sentinels so `serde_json` accepts them as
 * valid UTF-8, while leaving valid surrogate pairs untouched.
 */
function encodeLoneSurrogatesInJson(json: string): string {
  const hasEscapedSurrogate = /\\u[dD][89a-fA-F][0-9a-fA-F]{2}/.test(json);
  const hasSentinel = json.includes(SENTINEL) || /\\u[fF][dD][dD]0/.test(json);
  if (!hasEscapedSurrogate && !hasSentinel) return json;

  let normalized = json
    .replaceAll(SENTINEL, "\uFDD0fdd0")
    .replace(/\\u[fF][dD][dD]0/g, "\uFDD0fdd0");

  // Match either an already-escaped backslash pair `\\`, a valid surrogate pair
  // `\uD800..\uDBFF\uDC00..\uDFFF`, or a lone surrogate `\uD800..\uDFFF`.
  normalized = normalized.replace(
    /\\\\|\\u([dD][89aAbB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})|\\u([dD][89a-fA-F][0-9a-fA-F]{2})/g,
    (match, hi?: string, lo?: string, lone?: string) => {
      if (hi && lo) return match;
      if (lone) return `\uFDD0${lone.toLowerCase()}`;
      return match;
    },
  );
  return normalized;
}

/**
 * Restores `\uFDD0xxxx` sentinels in a JSON string back to JSON `\uxxxx` escapes
 * before `JSON.parse` so JS strings receive exact original UTF-16 code units.
 */
function decodeSurrogatesInJson(json: string): string {
  if (!json.includes(SENTINEL)) return json;
  return json.replace(/\uFDD0(fdd0|d[89a-f][0-9a-f]{2})/gi, (_m, hex: string) => {
    const lower = hex.toLowerCase();
    return lower === "fdd0" ? "\\ufdd0" : `\\u${lower}`;
  });
}

function parseWasmJson<T>(rawJson: string): T {
  const restored = decodeSurrogatesInJson(rawJson);
  const parsed = JSON.parse(restored) as T & { __wasm_error?: string };
  if (
    parsed &&
    typeof parsed === "object" &&
    "__wasm_error" in parsed &&
    typeof parsed.__wasm_error === "string"
  ) {
    throw new Error(`Jiku WASM error: ${parsed.__wasm_error}`);
  }
  return parsed;
}

function candidateWasmUrls(): URL[] {
  const base = import.meta.url;
  return [
    new URL("../../wasm/jiku_wasm.wasm", base),
    new URL("./jiku_wasm.wasm", base),
    new URL("../jiku_wasm.wasm", base),
    new URL("../../jiku_wasm.wasm", base),
    new URL("../wasm/jiku_wasm.wasm", base),
    new URL("../../dist/jiku_wasm.wasm", base),
  ];
}

function loadWasmBytesNodeSync(): Uint8Array | null {
  const proc = (
    globalThis as {
      process?: {
        getBuiltinModule?: (id: string) => unknown;
      };
    }
  ).process;
  if (!proc?.getBuiltinModule) return null;
  const fs = proc.getBuiltinModule("node:fs") as
    | { existsSync?: (p: URL | string) => boolean; readFileSync?: (p: URL | string) => Uint8Array }
    | undefined;
  if (!fs?.existsSync || !fs.readFileSync) return null;

  for (const url of candidateWasmUrls()) {
    try {
      if (fs.existsSync(url)) {
        return fs.readFileSync(url);
      }
    } catch {
      // Try next candidate path.
    }
  }
  return null;
}

function toArrayBuffer(bytes: Uint8Array | ArrayBuffer | ArrayBufferView): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) return bytes;
  const view =
    bytes instanceof Uint8Array
      ? bytes
      : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

function instantiateSync(bytes: Uint8Array | ArrayBuffer | ArrayBufferView): WasmExports {
  const mod = new WebAssembly.Module(toArrayBuffer(bytes));
  const instance = new WebAssembly.Instance(mod, {});
  return instance.exports as unknown as WasmExports;
}

function getExports(): WasmExports {
  if (cachedExports) return cachedExports;
  const bytes = loadWasmBytesNodeSync();
  if (!bytes) {
    throw new Error(
      "Jiku WASM engine is not initialized. In browsers, call `await initJikuWasm(wasmUrl)` before invoking Jiku APIs.",
    );
  }
  cachedExports = instantiateSync(bytes);
  return cachedExports;
}

/** Returns true when the Rust WASM engine is instantiated and ready for synchronous calls. */
export function isJikuWasmReady(): boolean {
  return cachedExports !== null;
}

/**
 * Synchronously initializes the Rust WASM engine from a pre-compiled `WebAssembly.Module`
 * (ideal for Cloudflare Workers static `.wasm` imports) or raw WASM bytes.
 */
export function initJikuWasmSync(
  source: WebAssembly.Module | ArrayBuffer | ArrayBufferView,
): void {
  if (cachedExports) return;
  if (source instanceof WebAssembly.Module) {
    const instance = new WebAssembly.Instance(source, {});
    cachedExports = instance.exports as unknown as WasmExports;
    return;
  }
  cachedExports = instantiateSync(source);
}

function extractWasmExports(
  result: WebAssembly.Instance | WebAssembly.WebAssemblyInstantiatedSource,
): WasmExports {
  const instance = "instance" in result ? result.instance : result;
  return instance.exports as unknown as WasmExports;
}

/**
 * Initializes the Rust WASM engine asynchronously (required in browser environments;
 * optional in Node.js 22+ and Bun where initialization also happens synchronously on demand).
 */
export async function initJikuWasm(
  source?: WebAssembly.Module | string | URL | Response | ArrayBuffer | ArrayBufferView,
): Promise<void> {
  if (cachedExports) return;
  if (pendingInit) return pendingInit;

  pendingInit = (async () => {
    try {
      if (source instanceof WebAssembly.Module) {
        initJikuWasmSync(source);
        return;
      }

      if (source === undefined) {
        const localBytes = loadWasmBytesNodeSync();
        if (localBytes) {
          cachedExports = instantiateSync(localBytes);
          return;
        }
        const defaultUrl = new URL("./jiku_wasm.wasm", import.meta.url);
        const resp = await fetch(defaultUrl);
        if (!resp.ok) {
          throw new Error(`Failed to fetch Jiku WASM from ${defaultUrl}: HTTP ${resp.status}`);
        }
        const bytes = await resp.arrayBuffer();
        const result = await WebAssembly.instantiate(bytes, {});
        cachedExports = extractWasmExports(result);
        return;
      }

      if (typeof source === "string" || source instanceof URL) {
        const resp = await fetch(source);
        if (!resp.ok) {
          throw new Error(`Failed to fetch Jiku WASM from ${String(source)}: HTTP ${resp.status}`);
        }
        if (typeof WebAssembly.instantiateStreaming === "function") {
          try {
            const result = await WebAssembly.instantiateStreaming(resp.clone(), {});
            cachedExports = extractWasmExports(result);
            return;
          } catch {
            // Fall back to ArrayBuffer instantiation if MIME type is not application/wasm.
          }
        }
        const bytes = await resp.arrayBuffer();
        const result = await WebAssembly.instantiate(bytes, {});
        cachedExports = extractWasmExports(result);
        return;
      }

      if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) {
        const result = await WebAssembly.instantiate(toArrayBuffer(source), {});
        cachedExports = extractWasmExports(result);
        return;
      }

      const bytes = await source.arrayBuffer();
      const result = await WebAssembly.instantiate(bytes, {});
      cachedExports = extractWasmExports(result);
    } finally {
      pendingInit = null;
    }
  })();

  return pendingInit;
}

function writeString(exp: WasmExports, text: string): { ptr: number; len: number } {
  const bytes = encoder.encode(text);
  const len = bytes.length;
  if (len === 0) return { ptr: 0, len: 0 };
  const ptr = exp.jiku_alloc(len);
  new Uint8Array(exp.memory.buffer, ptr, len).set(bytes);
  return { ptr, len };
}

function readResult(exp: WasmExports, len: number): string {
  if (len === 0) return "";
  const ptr = exp.jiku_result_ptr();
  return decoder.decode(new Uint8Array(exp.memory.buffer, ptr, len));
}

/** Invokes a Rust WASM RPC operation with a raw text payload and parses its JSON response. */
export function invokeWasmRaw<T>(op: string, rawText: string): T {
  const exp = getExports();
  const safeText = encodeSurrogatesInString(rawText);
  const opBuf = writeString(exp, op);
  const argBuf = writeString(exp, safeText);
  try {
    const outLen = exp.jiku_invoke(opBuf.ptr, opBuf.len, argBuf.ptr, argBuf.len);
    const outJson = readResult(exp, outLen);
    return parseWasmJson<T>(outJson);
  } finally {
    if (opBuf.len > 0) exp.jiku_free(opBuf.ptr, opBuf.len);
    if (argBuf.len > 0) exp.jiku_free(argBuf.ptr, argBuf.len);
  }
}

/** Invokes a Rust WASM RPC operation with a JSON-serialized argument object and parses its JSON response. */
export function invokeWasmJson<T>(op: string, arg: unknown): T {
  const exp = getExports();
  const payload = encodeLoneSurrogatesInJson(JSON.stringify(arg));
  const opBuf = writeString(exp, op);
  const argBuf = writeString(exp, payload);
  try {
    const outLen = exp.jiku_invoke(opBuf.ptr, opBuf.len, argBuf.ptr, argBuf.len);
    const outJson = readResult(exp, outLen);
    return parseWasmJson<T>(outJson);
  } finally {
    if (opBuf.len > 0) exp.jiku_free(opBuf.ptr, opBuf.len);
    if (argBuf.len > 0) exp.jiku_free(argBuf.ptr, argBuf.len);
  }
}

/** Calls the direct single-shot Rust engine C-ABI entry points (`validate`, `validate_markdown`, `format`, `diff`, `render_svg`). */
export function callDirectEngineWasm<T>(
  kind: "validate" | "validate_markdown" | "format" | "render_svg",
  source: string,
  allowTbd = false,
): T {
  const exp = getExports();
  const argBuf = writeString(exp, encodeSurrogatesInString(source));
  try {
    let outLen = 0;
    if (kind === "validate") {
      outLen = exp.jiku_validate(argBuf.ptr, argBuf.len, allowTbd ? 1 : 0);
    } else if (kind === "validate_markdown") {
      outLen = exp.jiku_validate_markdown(argBuf.ptr, argBuf.len, allowTbd ? 1 : 0);
    } else if (kind === "format") {
      outLen = exp.jiku_format(argBuf.ptr, argBuf.len);
    } else {
      outLen = exp.jiku_render_svg(argBuf.ptr, argBuf.len);
    }
    return parseWasmJson<T>(readResult(exp, outLen));
  } finally {
    if (argBuf.len > 0) exp.jiku_free(argBuf.ptr, argBuf.len);
  }
}

export function callDirectDiffWasm<T>(before: string, after: string): T {
  const exp = getExports();
  const bBuf = writeString(exp, encodeSurrogatesInString(before));
  const aBuf = writeString(exp, encodeSurrogatesInString(after));
  try {
    const outLen = exp.jiku_diff(bBuf.ptr, bBuf.len, aBuf.ptr, aBuf.len);
    return parseWasmJson<T>(readResult(exp, outLen));
  } finally {
    if (bBuf.len > 0) exp.jiku_free(bBuf.ptr, bBuf.len);
    if (aBuf.len > 0) exp.jiku_free(aBuf.ptr, aBuf.len);
  }
}
