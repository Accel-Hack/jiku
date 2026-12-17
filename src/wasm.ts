/**
 * Public entry point (`@jiku-lang/jiku/wasm`) for initializing the Rust+WASM engine
 * (required in browsers, optional in Node.js 22+ / Bun) and invoking direct engine APIs.
 */
import {
  callDirectDiffWasm,
  callDirectEngineWasm,
  initJikuWasm,
  initJikuWasmSync,
  invokeWasmJson,
  isJikuWasmReady,
} from "./core/wasm-runtime";

export { initJikuWasm, initJikuWasmSync, isJikuWasmReady };

export type WasmLocale = "en" | "ja";

export type WasmDiagnostic = {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  span?: {
    start: { line: number; col: number; offset: number };
    end: { line: number; col: number; offset: number };
  };
  path?: string;
};

export type WasmValidationResult = {
  valid: boolean;
  document?: Record<string, unknown>;
  diagnostics: WasmDiagnostic[];
  warnings: Array<{
    rule: string;
    block_id: string;
    block_title: string;
    block_type: string;
    target_id?: string;
    message: string;
  }>;
  tbd_items: Array<{ path: string; note?: string }>;
};

export type WasmFormatResult = {
  ok: boolean;
  formatted?: string;
  diagnostics: WasmDiagnostic[];
};

export type WasmBehaviorDiffResult = {
  review: {
    impact: "impact" | "breaking" | "incomplete" | "unchanged";
    complete: boolean; unchecked: string[]; approvals: string[];
    findings: { impact: string; reason: string; blockId: string; example: string; trace?: import("./specs/logic").StateMachineTraceStep[] }[];
  };
  ast_summary: string;
  has_changes: boolean;
  decision_tables: unknown[];
  state_machines: unknown[];
  permission_matrices: unknown[];
};

export type WasmSvgOutput = {
  block_id: string;
  block_type: string;
  title: string;
  svg: string;
};

/** Validates standalone `.jiku` source directly in Rust+WASM (`jiku-engine`). */
export function validateJikuWasm(
  source: string,
  allowTbd = false,
  locale?: WasmLocale,
): WasmValidationResult {
  if (locale) {
    return invokeWasmJson<WasmValidationResult>("engine.validate", {
      source,
      allowTbd,
      locale,
    });
  }
  return callDirectEngineWasm<WasmValidationResult>("validate", source, allowTbd);
}

/** Validates Markdown-embedded ` ```jiku ` blocks directly in Rust+WASM (`jiku-engine`). */
export function validateMarkdownJikuWasm(
  markdown: string,
  allowTbd = false,
  locale?: WasmLocale,
  filename?: string,
): WasmValidationResult {
  if (locale || filename) {
    return invokeWasmJson<WasmValidationResult>("engine.validate_markdown", {
      markdown,
      allowTbd,
      ...(locale ? { locale } : {}),
      ...(filename ? { filename } : {}),
    });
  }
  return callDirectEngineWasm<WasmValidationResult>("validate_markdown", markdown, allowTbd);
}

/** Formats `.jiku` source canonically directly in Rust+WASM (`jiku-engine`). */
export function formatJikuWasm(source: string): WasmFormatResult {
  return callDirectEngineWasm<WasmFormatResult>("format", source);
}

/** Computes semantic + behavioral diff directly in Rust+WASM (`jiku-engine`). */
export function diffJikuWasm(before: string, after: string): WasmBehaviorDiffResult {
  return callDirectDiffWasm<WasmBehaviorDiffResult>(before, after);
}

/** Renders standalone SVGs directly in Rust+WASM (`jiku-engine`). */
export function renderSvgWasm(source: string): WasmSvgOutput[] {
  return callDirectEngineWasm<WasmSvgOutput[]>("render_svg", source);
}
