/**
 * Thin TypeScript wrapper for Jiku Layer 1 Canonical Formatter — backed by Rust+WASM (`native/jiku-core`).
 */
import { invokeWasmJson, invokeWasmRaw } from "./wasm-runtime";
import type {
  JikuBlockNode,
  JikuDocumentAst,
  JikuObjectValue,
  JikuStatement,
  JikuValue,
} from "./types";

export function isBareIdent(value: string): boolean {
  return invokeWasmRaw<boolean>("core.is_bare_ident", value);
}

export function formatJikuValue(
  val: JikuValue,
  options: { indent?: number; inline?: boolean } = {},
): string {
  return invokeWasmJson<string>("core.format_value", {
    value: val,
    indent: options.indent ?? 0,
    inline: options.inline ?? false,
  });
}

export function formatJikuObject(
  val: JikuObjectValue,
  options: { indent?: number; inline?: boolean } = {},
): string {
  return invokeWasmJson<string>("core.format_object", {
    value: val,
    indent: options.indent ?? 0,
    inline: options.inline ?? false,
  });
}

export function formatJikuStatement(stmt: JikuStatement): string {
  return invokeWasmJson<string>("core.format_statement", { stmt });
}

export function formatJikuBlockNode(block: JikuBlockNode): string {
  return invokeWasmJson<string>("core.format_block", block);
}

export function formatJikuCore(ast: JikuDocumentAst): string {
  return invokeWasmJson<string>("core.format", ast);
}
