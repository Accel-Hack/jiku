/**
 * Thin TypeScript wrapper for Markdown-embedded Jiku extraction & span remapping
 * — backed by Rust+WASM (`native/jiku-core`).
 */
import { invokeWasmJson, invokeWasmRaw } from "./wasm-runtime";
import type { JikuDocumentAst, JikuSpan } from "./types";

export type MarkdownJikuFence = {
  /** 0-based index among extracted `jiku` fences in the Markdown file. */
  index: number;
  /** Fence delimiter character (`` ` `` or `~`). */
  fenceChar: "`" | "~";
  /** Number of delimiter characters in the opening fence (at least 3). */
  fenceLength: number;
  /** Leading spaces (0-3) before the opening fence. */
  indent: string;
  /** 1-based line number of the opening fence line in the original Markdown. */
  openLine: number;
  /** 1-based line number of the first body line in the original Markdown. */
  bodyStartLine: number;
  /** 1-based line number of the closing fence line (or EOF line if unclosed). */
  closeLine: number;
  /** 0-based UTF-16 offset in the original Markdown where the body starts. */
  bodyStartOffset: number;
  /** 0-based UTF-16 offset in the original Markdown where the body ends (before closing fence). */
  bodyEndOffset: number;
  /** Exact raw body inside the fence, normalized to LF for parsing. */
  rawBody: string;
  /** True when the fence explicitly closed before EOF. */
  closed: boolean;
};

export type MarkdownLineMapping = {
  /** 1-based line number in the original Markdown (after optional BOM strip). */
  originalLine: number;
  /** 0-based UTF-16 offset of the start of that line in the normalized original Markdown. */
  originalLineStartOffset: number;
  /** 0-based UTF-16 offset of the start of the corresponding virtual line in `combinedSource`. */
  virtualLineStartOffset: number;
  /** Leading column offset stripped from each body line (0 when unindented). */
  colShift: number;
};

export type MarkdownSourceMap = {
  /** 0-indexed by `(virtualLine - 1)`. */
  lines: readonly MarkdownLineMapping[];
};

export type ExtractedMarkdownJiku = {
  /** True when at least one `jiku` fenced block was found. */
  hasJiku: boolean;
  /** Extracted `jiku` fences in document order. */
  fences: readonly MarkdownJikuFence[];
  /** Virtual concatenated Jiku source (LF-normalized) with fences separated by one blank line. */
  combinedSource: string;
  /** Maps any virtual line/col/offset back to the original Markdown coordinates. */
  sourceMap: MarkdownSourceMap;
  /** Optional `jiku_spec_key` or `spec_key` from leading YAML frontmatter. */
  frontmatterSpecKey?: string;
  /** Optional `title` from leading YAML frontmatter. */
  frontmatterTitle?: string;
  /** Optional first top-level `# Heading` text outside code fences. */
  firstHeading?: string;
};

const MARKDOWN_EXT_RE = /\.(?:md|markdown)$/i;

export function isMarkdownFilePath(filePath: string): boolean {
  return MARKDOWN_EXT_RE.test(filePath);
}

export function extractEmbeddedJiku(markdown: string): ExtractedMarkdownJiku {
  return invokeWasmRaw<ExtractedMarkdownJiku>("core.extract_markdown", markdown);
}

export function hasEmbeddedJiku(markdown: string): boolean {
  if (!markdown.includes("jiku") && !markdown.includes("JIKU") && !markdown.includes("Jiku")) {
    return false;
  }
  return extractEmbeddedJiku(markdown).hasJiku;
}

export function remapSpanFromMarkdown(
  span: JikuSpan,
  map: MarkdownSourceMap,
): JikuSpan {
  return invokeWasmJson<JikuSpan>("core.remap_span", { span, map });
}

export function remapJikuAstFromMarkdown(
  ast: JikuDocumentAst,
  map: MarkdownSourceMap,
): JikuDocumentAst {
  return invokeWasmJson<JikuDocumentAst>("core.remap_ast", { ast, map });
}

export function replaceMarkdownJikuFences(
  markdown: string,
  fences: readonly MarkdownJikuFence[],
  replacements: readonly string[],
): string {
  if (fences.length === 0) return markdown;
  return invokeWasmJson<string>("core.replace_markdown_fences", {
    markdown,
    fences,
    replacements,
  });
}
