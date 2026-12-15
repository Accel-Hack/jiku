import type {
  JikuBlockNode,
  JikuDocumentAst,
  JikuObjectValue,
  JikuPosition,
  JikuPropertyEntry,
  JikuPropertyStatement,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
  JikuValue,
} from "./types";

/**
 * Layer 1 pure extractor & source-map utilities for embedding `jiku` fenced
 * blocks inside standard Markdown documents (`.md` / `.markdown`).
 * Zero domain knowledge: handles only CommonMark fenced code blocks, optional
 * YAML frontmatter title/key hints, line/offset remapping, and in-place fence
 * replacement while preserving surrounding prose byte-for-byte.
 */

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

type RawLine = {
  /** Line content without trailing CR/LF. */
  text: string;
  /** Raw line ending (`"\r\n"`, `"\n"`, `"\r"`, or `""` at EOF). */
  eol: string;
  /** 0-based UTF-16 offset in the original string (without BOM). */
  rawStartOffset: number;
  /** 0-based UTF-16 offset in LF-normalized string (without BOM). */
  normStartOffset: number;
  /** 1-based line number. */
  lineNumber: number;
};

function splitLinesWithOffsets(source: string): {
  hasBom: boolean;
  lines: RawLine[];
} {
  const hasBom = source.startsWith("\ufeff");
  const body = hasBom ? source.slice(1) : source;
  const lines: RawLine[] = [];
  let i = 0;
  let normOffset = 0;
  let lineNumber = 1;

  while (i < body.length) {
    const start = i;
    while (i < body.length && body[i] !== "\n" && body[i] !== "\r") {
      i += 1;
    }
    const text = body.slice(start, i);
    let eol = "";
    if (body[i] === "\r" && body[i + 1] === "\n") {
      eol = "\r\n";
      i += 2;
    } else if (body[i] === "\n" || body[i] === "\r") {
      eol = body[i]!;
      i += 1;
    }
    lines.push({
      text,
      eol,
      rawStartOffset: start,
      normStartOffset: normOffset,
      lineNumber,
    });
    normOffset += text.length + (eol ? 1 : 0);
    lineNumber += 1;
  }

  return { hasBom, lines };
}

function parseOpeningFence(
  line: string,
): { indent: string; char: "`" | "~"; length: number; info: string } | null {
  const m = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return null;
  const indent = m[1]!;
  const marker = m[2]!;
  const info = m[3]!;
  const char = marker[0] as "`" | "~";
  // CommonMark: backtick fence info strings cannot contain backticks.
  if (char === "`" && info.includes("`")) return null;
  return { indent, char, length: marker.length, info };
}

function isClosingFence(line: string, char: "`" | "~", minLength: number): boolean {
  const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (!m) return false;
  const marker = m[1]!;
  return marker[0] === char && marker.length >= minLength;
}

function stripIndentPrefix(line: string, maxSpaces: number): { text: string; stripped: number } {
  let stripped = 0;
  while (stripped < maxSpaces && stripped < line.length && line[stripped] === " ") {
    stripped += 1;
  }
  return { text: line.slice(stripped), stripped };
}

function parseFrontmatter(
  lines: readonly RawLine[],
): { endIndex: number; specKey?: string; title?: string } {
  if (lines.length < 3 || lines[0]?.text.trimEnd() !== "---") {
    return { endIndex: 0 };
  }
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i]!.text.trimEnd();
    if (trimmed === "---" || trimmed === "...") {
      end = i;
      break;
    }
  }
  if (end < 0) return { endIndex: 0 };
  let specKey: string | undefined;
  let title: string | undefined;
  for (let i = 1; i < end; i += 1) {
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.+?)\s*$/.exec(lines[i]!.text);
    if (!m) continue;
    const key = m[1]!;
    let value = m[2]!;
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key === "jiku_spec_key" || key === "spec_key") {
      specKey = value.trim() || undefined;
    } else if (key === "title") {
      title = value.trim() || undefined;
    }
  }
  return { endIndex: end + 1, specKey, title };
}

/**
 * Extracts all top-level fenced `jiku` code blocks from a Markdown document
 * together with a line/offset source map back to the original Markdown.
 */
export function extractEmbeddedJiku(markdown: string): ExtractedMarkdownJiku {
  const { lines } = splitLinesWithOffsets(markdown);
  const fm = parseFrontmatter(lines);
  const fences: MarkdownJikuFence[] = [];
  let firstHeading: string | undefined;

  let i = fm.endIndex;
  while (i < lines.length) {
    const line = lines[i]!;
    const open = parseOpeningFence(line.text);
    if (open) {
      const lang = open.info.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
      const bodyStartIdx = i + 1;
      let closeIdx = lines.length;
      let closed = false;
      for (let j = bodyStartIdx; j < lines.length; j += 1) {
        if (isClosingFence(lines[j]!.text, open.char, open.length)) {
          closeIdx = j;
          closed = true;
          break;
        }
      }
      if (lang === "jiku") {
        const bodyLines = lines.slice(bodyStartIdx, closeIdx);
        const bodyStartOffset =
          bodyStartIdx < lines.length
            ? lines[bodyStartIdx]!.rawStartOffset
            : line.rawStartOffset + line.text.length + line.eol.length;
        const bodyEndOffset =
          closeIdx < lines.length
            ? lines[closeIdx]!.rawStartOffset
            : markdown.startsWith("\ufeff")
              ? markdown.length - 1
              : markdown.length;
        const strippedLines = bodyLines.map(
          (l) => stripIndentPrefix(l.text, open.indent.length).text,
        );
        fences.push({
          index: fences.length,
          fenceChar: open.char,
          fenceLength: open.length,
          indent: open.indent,
          openLine: line.lineNumber,
          bodyStartLine: bodyStartIdx < lines.length ? lines[bodyStartIdx]!.lineNumber : line.lineNumber + 1,
          closeLine: closed ? lines[closeIdx]!.lineNumber : (lines.at(-1)?.lineNumber ?? line.lineNumber),
          bodyStartOffset,
          bodyEndOffset,
          rawBody: strippedLines.join("\n"),
          closed,
        });
      }
      i = closed ? closeIdx + 1 : lines.length;
      continue;
    }

    if (firstHeading === undefined) {
      const h1 = /^ {0,3}#\s+(.+?)\s*#*\s*$/.exec(line.text);
      if (h1?.[1]) firstHeading = h1[1].trim();
    }
    i += 1;
  }

  // Build combined virtual source and 1:1 line mapping back to original Markdown.
  const combinedLines: string[] = [];
  const lineMappings: MarkdownLineMapping[] = [];
  let virtualOffset = 0;

  for (let fIdx = 0; fIdx < fences.length; fIdx += 1) {
    const fence = fences[fIdx]!;
    if (fIdx > 0) {
      // Insert one virtual separator blank line anchored to the next fence's opening line.
      const anchorLine = lines[fence.openLine - 1]!;
      combinedLines.push("");
      lineMappings.push({
        originalLine: anchorLine.lineNumber,
        originalLineStartOffset: anchorLine.normStartOffset,
        virtualLineStartOffset: virtualOffset,
        colShift: 0,
      });
      virtualOffset += 1;
    }
    const startLineIdx = fence.bodyStartLine - 1;
    const bodyRawLines = fence.rawBody === "" && fence.bodyStartOffset === fence.bodyEndOffset
      ? []
      : fence.rawBody.split("\n");
    for (let k = 0; k < bodyRawLines.length; k += 1) {
      const text = bodyRawLines[k]!;
      const origLine = lines[startLineIdx + k] ?? lines[fence.openLine - 1]!;
      const { stripped } = stripIndentPrefix(origLine.text, fence.indent.length);
      combinedLines.push(text);
      lineMappings.push({
        originalLine: origLine.lineNumber,
        originalLineStartOffset: origLine.normStartOffset,
        virtualLineStartOffset: virtualOffset,
        colShift: stripped,
      });
      virtualOffset += text.length + 1;
    }
  }

  const combinedSource =
    combinedLines.length > 0 ? `${combinedLines.join("\n")}\n` : "";

  return {
    hasJiku: fences.length > 0,
    fences,
    combinedSource,
    sourceMap: { lines: lineMappings },
    ...(fm.specKey ? { frontmatterSpecKey: fm.specKey } : {}),
    ...(fm.title ? { frontmatterTitle: fm.title } : {}),
    ...(firstHeading ? { firstHeading } : {}),
  };
}

/** Fast check whether a Markdown document contains at least one fenced `jiku` block. */
export function hasEmbeddedJiku(markdown: string): boolean {
  if (!markdown.includes("jiku") && !markdown.includes("JIKU") && !markdown.includes("Jiku")) {
    return false;
  }
  return extractEmbeddedJiku(markdown).hasJiku;
}

function remapPosition(pos: JikuPosition, map: MarkdownSourceMap): JikuPosition {
  if (map.lines.length === 0) return pos;
  const idx = Math.min(Math.max(pos.line - 1, 0), map.lines.length - 1);
  const entry = map.lines[idx]!;
  const col = pos.col + entry.colShift;
  return {
    line: entry.originalLine,
    col,
    offset: entry.originalLineStartOffset + (col - 1),
  };
}

/** Maps a Layer 1/2 span in virtual combined Jiku source back to the original Markdown coordinates. */
export function remapSpanFromMarkdown(
  span: JikuSpan,
  map: MarkdownSourceMap,
): JikuSpan {
  return {
    start: remapPosition(span.start, map),
    end: remapPosition(span.end, map),
  };
}

function remapOptSpan(
  span: JikuSpan | undefined,
  map: MarkdownSourceMap,
): JikuSpan | undefined {
  return span ? remapSpanFromMarkdown(span, map) : undefined;
}

function remapValue(val: JikuValue, map: MarkdownSourceMap): JikuValue {
  const span = remapOptSpan(val.span, map);
  switch (val.kind) {
    case "predicate":
      return {
        ...val,
        value: remapValue(val.value, map) as typeof val.value,
        ...(span ? { span } : {}),
      };
    case "list":
      return {
        ...val,
        items: val.items.map((item) => remapValue(item, map)),
        ...(span ? { span } : {}),
      };
    case "tuple":
      return {
        ...val,
        items: val.items.map((item) => remapValue(item, map)),
        ...(span ? { span } : {}),
      };
    case "object":
      return remapObject(val, map);
    default:
      return span ? { ...val, span } : val;
  }
}

function remapEntry(
  entry: JikuPropertyEntry,
  map: MarkdownSourceMap,
): JikuPropertyEntry {
  const span = remapOptSpan(entry.span, map);
  return {
    ...entry,
    value: remapValue(entry.value, map),
    ...(span ? { span } : {}),
  };
}

function remapObject(
  obj: JikuObjectValue,
  map: MarkdownSourceMap,
): JikuObjectValue {
  const span = remapOptSpan(obj.span, map);
  return {
    ...obj,
    entries: obj.entries.map((entry) => remapEntry(entry, map)),
    ...(span ? { span } : {}),
  };
}

function remapStatement(
  stmt: JikuStatement,
  map: MarkdownSourceMap,
): JikuStatement {
  const span = remapOptSpan(stmt.span, map);
  switch (stmt.kind) {
    case "property":
      return {
        ...stmt,
        value: remapValue(stmt.value, map),
        ...(span ? { span } : {}),
      };
    case "edge":
      return {
        ...stmt,
        ...(stmt.attrs ? { attrs: remapObject(stmt.attrs, map) } : {}),
        ...(span ? { span } : {}),
      };
    case "pipe_row":
      return {
        ...stmt,
        cells: stmt.cells.map((c) => remapValue(c, map)),
        ...(stmt.outcomes
          ? { outcomes: stmt.outcomes.map((c) => remapValue(c, map)) }
          : {}),
        ...(stmt.attrs ? { attrs: remapObject(stmt.attrs, map) } : {}),
        ...(span ? { span } : {}),
      };
    case "pipe_sep":
      return span ? { ...stmt, span } : stmt;
  }
}

function remapSection(
  section: JikuSectionNode,
  map: MarkdownSourceMap,
): JikuSectionNode {
  const span = remapOptSpan(section.span, map);
  return {
    ...section,
    ...(section.attrs ? { attrs: remapObject(section.attrs, map) } : {}),
    statements: section.statements.map((s) => remapStatement(s, map)),
    ...(span ? { span } : {}),
  };
}

function remapBlock(
  block: JikuBlockNode,
  map: MarkdownSourceMap,
): JikuBlockNode {
  const span = remapOptSpan(block.span, map);
  return {
    ...block,
    ...(block.attrs ? { attrs: remapObject(block.attrs, map) } : {}),
    statements: block.statements.map((s) => remapStatement(s, map)),
    sections: block.sections.map((s) => remapSection(s, map)),
    ...(span ? { span } : {}),
  };
}

/** Remaps all spans in a Layer 1 AST parsed from `combinedSource` back to original Markdown coordinates. */
export function remapJikuAstFromMarkdown(
  ast: JikuDocumentAst,
  map: MarkdownSourceMap,
): JikuDocumentAst {
  const span = remapOptSpan(ast.span, map);
  return {
    ...ast,
    ...(ast.header
      ? {
          header: {
            ...ast.header,
            ...(ast.header.attrs
              ? { attrs: remapObject(ast.header.attrs, map) }
              : {}),
            ...(ast.header.span
              ? { span: remapSpanFromMarkdown(ast.header.span, map) }
              : {}),
          },
        }
      : {}),
    properties: ast.properties.map(
      (p) => remapStatement(p, map) as JikuPropertyStatement,
    ),
    blocks: ast.blocks.map((b) => remapBlock(b, map)),
    ...(span ? { span } : {}),
  };
}

/**
 * Replaces each extracted `jiku` fence body in `markdown` in-place while
 * preserving all surrounding prose, line endings, and leading BOM byte-for-byte.
 */
export function replaceMarkdownJikuFences(
  markdown: string,
  fences: readonly MarkdownJikuFence[],
  replacements: readonly string[],
): string {
  if (fences.length === 0) return markdown;
  const hasBom = markdown.startsWith("\ufeff");
  const body = hasBom ? markdown.slice(1) : markdown;
  const dominantEol = body.includes("\r\n") ? "\r\n" : "\n";

  let out = "";
  let cursor = 0;
  for (let i = 0; i < fences.length; i += 1) {
    const fence = fences[i]!;
    const rawReplacement = replacements[i] ?? fence.rawBody;
    out += body.slice(cursor, fence.bodyStartOffset);
    const trimmed = rawReplacement.endsWith("\n")
      ? rawReplacement.slice(0, -1)
      : rawReplacement;
    if (trimmed.length > 0) {
      const indented = fence.indent
        ? trimmed
            .split("\n")
            .map((line) => (line.length > 0 ? `${fence.indent}${line}` : line))
            .join(dominantEol)
        : trimmed.replaceAll("\n", dominantEol);
      out += `${indented}${dominantEol}`;
    }
    cursor = fence.bodyEndOffset;
  }
  out += body.slice(cursor);
  return hasBom ? `\ufeff${out}` : out;
}
