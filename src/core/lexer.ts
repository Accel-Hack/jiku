/**
 * Thin TypeScript wrapper for Jiku Layer 1 Lexer — backed by Rust+WASM (`native/jiku-core`).
 */
import { invokeWasmRaw } from "./wasm-runtime";
import type { JikuDiagnostic, JikuSpan } from "./types";

/** Closed set of Layer 1 lexical token kinds. */
export const JIKU_TOKEN_KINDS = [
  "lbracket",
  "rbracket",
  "lbrace",
  "rbrace",
  "lparen",
  "rparen",
  "eq",
  "colon",
  "comma",
  "dot",
  "hash",
  "star",
  "question",
  "amp",
  "pipe",
  "arrow",
  "fat_arrow",
  "dash2",
  "dash3",
  "lt",
  "lte",
  "gt",
  "gte",
  "neq",
  "dotdot",
  "dotdot_lt",
  "string",
  "raw_string",
  "number",
  "ident",
  "ref",
  "newline",
  "eof",
] as const;

export type JikuTokenKind = (typeof JIKU_TOKEN_KINDS)[number];

export type JikuToken = {
  kind: JikuTokenKind;
  value: string;
  lang?: string;
  span: JikuSpan;
};

/** A `//` comment. `text` is everything after `//` with trailing whitespace removed. */
export type JikuComment = {
  text: string;
  span: JikuSpan;
  /** True when no token precedes the comment on its line. */
  ownLine: boolean;
};

export type LexResult = {
  tokens: JikuToken[];
  diagnostics: JikuDiagnostic[];
  comments: JikuComment[];
};

export function lexJiku(source: string): LexResult {
  return invokeWasmRaw<LexResult>("core.lex", source);
}
