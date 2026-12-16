/**
 * Zero-React syntax highlighter for Jiku (`.jiku`) and Markdown-embedded Jiku (`.md`)
 * powered by the official Layer 1 lexer (`lexJiku`).
 *
 * Works identically in Node.js 22+, Bun, browsers, and Cloudflare Workers.
 */
import { lexJiku } from "../core";

export type JikuHighlightClass =
  | "jk-hdr"
  | "jk-bracket"
  | "jk-id"
  | "jk-key"
  | "jk-sym"
  | "jk-str"
  | "jk-num"
  | "jk-bool"
  | "jk-op"
  | "jk-ref"
  | "jk-tbd"
  | "jk-comment"
  | "jk-fence"
  | "jk-md-heading"
  | "jk-md-prose";

export type JikuHighlightSpan = {
  start: number;
  end: number;
  cls: JikuHighlightClass;
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Classifies every character range in a Jiku source string using the official
 * Layer 1 lexer (`lexJiku`), returning sorted non-overlapping highlight spans.
 */
export function collectJikuHighlightSpans(source: string): JikuHighlightSpan[] {
  const { tokens, comments } = lexJiku(source);
  const spans: JikuHighlightSpan[] = [];

  for (const comment of comments) {
    spans.push({
      start: comment.span.start.offset,
      end: comment.span.end.offset,
      cls: "jk-comment",
    });
  }

  let bracketDepth = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok.kind === "eof" || tok.kind === "newline") continue;

    const start = tok.span.start.offset;
    const end = tok.span.end.offset;
    if (end <= start) continue;

    const prev = i > 0 ? tokens[i - 1] : undefined;
    const next = i + 1 < tokens.length ? tokens[i + 1] : undefined;

    if (tok.kind === "lbracket") {
      bracketDepth += 1;
      spans.push({ start, end, cls: "jk-bracket" });
      continue;
    }
    if (tok.kind === "rbracket") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      spans.push({ start, end, cls: "jk-bracket" });
      continue;
    }
    if (tok.kind === "string" || tok.kind === "raw_string") {
      spans.push({ start, end, cls: "jk-str" });
      continue;
    }
    if (tok.kind === "number") {
      spans.push({ start, end, cls: "jk-num" });
      continue;
    }
    if (tok.kind === "ref") {
      spans.push({ start, end, cls: "jk-ref" });
      continue;
    }
    if (tok.kind === "question") {
      spans.push({ start, end, cls: "jk-tbd" });
      continue;
    }
    if (
      tok.kind === "arrow" ||
      tok.kind === "fat_arrow" ||
      tok.kind === "dash2" ||
      tok.kind === "dash3" ||
      tok.kind === "pipe" ||
      tok.kind === "star"
    ) {
      spans.push({ start, end, cls: "jk-op" });
      continue;
    }
    if (tok.kind === "hash") {
      if (next && next.kind === "ident") {
        spans.push({ start, end: next.span.end.offset, cls: "jk-id" });
        i += 1;
        continue;
      }
      spans.push({ start, end, cls: "jk-id" });
      continue;
    }
    if (tok.kind === "ident") {
      if (tok.value === "true" || tok.value === "false" || tok.value === "null") {
        spans.push({ start, end, cls: "jk-bool" });
      } else if (bracketDepth > 0 && prev?.kind === "lbracket") {
        spans.push({ start, end, cls: "jk-hdr" });
      } else if (next?.kind === "eq" || next?.kind === "dot" || prev?.kind === "dot") {
        spans.push({ start, end, cls: "jk-key" });
      } else {
        spans.push({ start, end, cls: "jk-sym" });
      }
    }
  }

  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  const merged: JikuHighlightSpan[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    merged.push(span);
    cursor = span.end;
  }
  return merged;
}

/**
 * Highlights raw Jiku source text into inline HTML `<span class="jk-*">` tokens
 * while preserving exact character & newline positions (ideal for live editors).
 */
export function highlightJikuInlineHtml(source: string): string {
  const normalized = source.replace(/\r\n?/g, "\n");
  const spans = collectJikuHighlightSpans(normalized);
  let out = "";
  let pos = 0;
  for (const span of spans) {
    if (span.start > pos) {
      out += escapeHtml(normalized.slice(pos, span.start));
    }
    out += `<span class="${span.cls}">${escapeHtml(normalized.slice(span.start, span.end))}</span>`;
    pos = span.end;
  }
  if (pos < normalized.length) {
    out += escapeHtml(normalized.slice(pos));
  }
  return out;
}

/**
 * Highlights a Markdown document containing fenced ` ```jiku ` or ` ~~~jiku `
 * blocks into inline HTML while preserving exact 1-to-1 line/character alignment.
 */
export function highlightMarkdownJikuInlineHtml(source: string): string {
  const normalized = source.replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  const outLines: string[] = [];

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i]!;
    const fenceStart = /^(\s*)(`{3,}|~{3,})\s*jiku\b.*$/i.exec(line);
    if (fenceStart) {
      const fenceChars = fenceStart[2]!;
      outLines.push(`<span class="jk-fence">${escapeHtml(line)}</span>`);
      i += 1;
      const blockStart = i;
      while (i < rawLines.length && !rawLines[i]!.trim().startsWith(fenceChars)) {
        i += 1;
      }
      const jikuBody = rawLines.slice(blockStart, i).join("\n");
      if (i > blockStart) {
        outLines.push(highlightJikuInlineHtml(jikuBody));
      }
      if (i < rawLines.length) {
        outLines.push(`<span class="jk-fence">${escapeHtml(rawLines[i]!)}</span>`);
        i += 1;
      }
      continue;
    }
    if (/^\s*#{1,6}\s+/.test(line)) {
      outLines.push(`<span class="jk-md-heading">${escapeHtml(line)}</span>`);
    } else if (line.length === 0) {
      outLines.push("");
    } else {
      outLines.push(`<span class="jk-md-prose">${escapeHtml(line)}</span>`);
    }
    i += 1;
  }

  return outLines.join("\n");
}

/**
 * Auto-detects standalone `.jiku` vs Markdown-embedded ` ```jiku ` input and
 * returns inline highlighted HTML preserving exact character positions.
 */
export function highlightJikuAutoHtml(source: string, mode?: "jiku" | "markdown"): string {
  const effective =
    mode ?? (/(?:^|\n)\s*(?:`{3,}|~{3,})\s*jiku\b/i.test(source) ? "markdown" : "jiku");
  return effective === "markdown"
    ? highlightMarkdownJikuInlineHtml(source)
    : highlightJikuInlineHtml(source);
}

function renderJikuLineSlices(source: string): string[] {
  const normalized = source.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const spans = collectJikuHighlightSpans(normalized);

  const rendered: string[] = [];
  let offset = 0;
  let spanIdx = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx]!;
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    offset = lineEnd + 1;

    while (spanIdx < spans.length && spans[spanIdx]!.end <= lineStart) {
      spanIdx += 1;
    }

    let html = "";
    let cursor = lineStart;
    let scan = spanIdx;
    while (scan < spans.length && spans[scan]!.start < lineEnd) {
      const sp = spans[scan]!;
      const segStart = Math.max(sp.start, lineStart);
      const segEnd = Math.min(sp.end, lineEnd);
      if (segStart > cursor) {
        html += escapeHtml(normalized.slice(cursor, segStart));
      }
      if (segEnd > segStart) {
        html += `<span class="${sp.cls}">${escapeHtml(normalized.slice(segStart, segEnd))}</span>`;
      }
      cursor = segEnd;
      if (sp.end <= lineEnd) {
        scan += 1;
      } else {
        break;
      }
    }
    if (cursor < lineEnd) {
      html += escapeHtml(normalized.slice(cursor, lineEnd));
    }
    rendered.push(html || " ");
  }

  return rendered;
}

export type HighlightLinesOptions = {
  source: string;
  mode?: "jiku" | "markdown";
  addedLines?: ReadonlySet<number>;
  warnLines?: ReadonlySet<number>;
  showLineNumbers?: boolean;
};

/**
 * Renders line-numbered syntax-highlighted code for `.jiku` or Markdown-embedded `.md`
 * (highlighting prose/fences subtly and applying `lexJiku` inside ` ```jiku ` blocks).
 */
export function renderHighlightedCodeLines(opts: HighlightLinesOptions): string {
  const normalized = opts.source.replace(/\r\n?/g, "\n");
  const mode = opts.mode ?? "jiku";
  const showLineNumbers = opts.showLineNumbers ?? true;

  let lineHtmlList: string[];

  if (mode === "jiku") {
    lineHtmlList = renderJikuLineSlices(normalized);
  } else {
    const rawLines = normalized.split("\n");
    lineHtmlList = new Array<string>(rawLines.length);
    let i = 0;
    while (i < rawLines.length) {
      const line = rawLines[i]!;
      const fenceStart = /^(\s*)(`{3,}|~{3,})\s*jiku\b.*$/i.exec(line);
      if (fenceStart) {
        const fenceChars = fenceStart[2]!;
        lineHtmlList[i] = `<span class="jk-fence">${escapeHtml(line)}</span>`;
        i += 1;
        const blockStart = i;
        while (i < rawLines.length && !rawLines[i]!.trim().startsWith(fenceChars)) {
          i += 1;
        }
        const jikuBody = rawLines.slice(blockStart, i).join("\n");
        const jikuLines = jikuBody.length > 0 ? renderJikuLineSlices(jikuBody) : [];
        for (let k = 0; k < jikuLines.length; k += 1) {
          lineHtmlList[blockStart + k] = jikuLines[k]!;
        }
        if (i < rawLines.length) {
          lineHtmlList[i] = `<span class="jk-fence">${escapeHtml(rawLines[i]!)}</span>`;
          i += 1;
        }
        continue;
      }
      if (/^\s*#{1,6}\s+/.test(line)) {
        lineHtmlList[i] = `<span class="jk-md-heading">${escapeHtml(line)}</span>`;
      } else if (line.trim().length === 0) {
        lineHtmlList[i] = " ";
      } else {
        lineHtmlList[i] = `<span class="jk-md-prose">${escapeHtml(line)}</span>`;
      }
      i += 1;
    }
  }

  return lineHtmlList
    .map((lineHtml, idx) => {
      const lineNo = idx + 1;
      const isAdded = opts.addedLines?.has(lineNo) ?? false;
      const isWarn = opts.warnLines?.has(lineNo) ?? false;
      const cls = isAdded
        ? "jk-line is-added"
        : isWarn
          ? "jk-line is-warn"
          : "jk-line";
      const gutter = showLineNumbers
        ? `<span class="jk-ln" aria-hidden="true">${isAdded ? "+" : isWarn ? "!" : lineNo}</span>`
        : "";
      return `<span class="${cls}">${gutter}<span class="jk-code-text">${lineHtml}</span></span>`;
    })
    .join("");
}

/**
 * Default dark-surface Cobalt token palette CSS for `.jk-*` classes emitted by
 * `@jiku-lang/jiku/highlight`. Safe to inline into docs, playgrounds, and web apps.
 */
export const JIKU_HIGHLIGHT_CSS = `
.jk-code{display:block;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-variant-ligatures:none}
.jk-line{display:flex;align-items:baseline;padding:0 14px 0 0;min-height:1.66em}
.jk-line.is-added{background:rgba(16,185,129,.14);box-shadow:inset 2.5px 0 0 #34d399}
.jk-line.is-warn{background:rgba(245,158,11,.16);box-shadow:inset 2.5px 0 0 #fbbf24}
.jk-ln{flex:0 0 38px;padding-right:12px;text-align:right;color:#4f6282;user-select:none;font-size:11.5px}
.jk-line.is-added .jk-ln{color:#34d399;font-weight:700}
.jk-line.is-warn .jk-ln{color:#fbbf24;font-weight:700}
.jk-code-text{white-space:pre;min-width:0}
.jk-hdr{color:#7dd3fc;font-weight:600}
.jk-bracket{color:#64748b}
.jk-id{color:#fda4af;font-weight:600}
.jk-key{color:#cbd5e1}
.jk-sym{color:#f8fafc}
.jk-str{color:#86efac}
.jk-num{color:#fbbf24}
.jk-bool{color:#f9a8d4;font-weight:600}
.jk-op{color:#38bdf8;font-weight:600}
.jk-ref{color:#93c5fd;text-decoration:underline;text-underline-offset:2px}
.jk-tbd{color:#fb923c;font-weight:700}
.jk-comment{color:#64748b;font-style:italic}
.jk-fence{color:#60a5fa;font-weight:600}
.jk-md-heading{color:#f8fafc;font-weight:700}
.jk-md-prose{color:#94a3b8}
`.trim();
