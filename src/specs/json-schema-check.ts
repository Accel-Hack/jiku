/**
 * Thin TypeScript wrapper for Jiku's deterministic JSON Schema subset validator
 * — backed by Rust+WASM (`native/jiku-engine/src/json_schema.rs`).
 */
import { invokeWasmJson } from "../core/wasm-runtime";

/**
 * Validates a JSON example value against a JSON Schema (subset) and returns
 * deterministic validation error strings (empty array when valid).
 */
export function validateJsonSchemaExample(
  schema: unknown,
  value: unknown,
  rootPath = "$",
  locale?: "en" | "ja",
): string[] {
  return invokeWasmJson<string[]>("schema.validate", {
    schema: schema ?? null,
    value: value ?? null,
    rootPath,
    ...(locale ? { locale } : {}),
  });
}
