/**
 * Thin TypeScript wrapper for Jiku Layer 1 Parser — backed by Rust+WASM (`native/jiku-core`).
 */
import { invokeWasmRaw } from "./wasm-runtime";
import type { JikuParseResult } from "./types";

export function parseJikuCore(source: string): JikuParseResult {
  return invokeWasmRaw<JikuParseResult>("core.parse", source);
}
