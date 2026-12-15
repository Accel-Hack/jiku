import { lexJiku } from "@jiku-lang/jiku/core";
import type { ReactNode } from "react";

type HighlightSpan = {
  start: number;
  end: number;
  cls: string;
};

/**
 * Classifies every character range in a Jiku source string using the official
 * Layer 1 lexer (`lexJiku`), yielding non-overlapping highlight spans.
 */
function collectHighlightSpans(source: string): HighlightSpan[] {
  const { tokens, comments } = lexJiku(source);
  const spans: HighlightSpan[] = [];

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
      tok.kind === "pipe"
    ) {
      spans.push({ start, end, cls: "jk-op" });
      continue;
    }
    if (tok.kind === "hash") {
      if (next && next.kind === "ident") {
        spans.push({
          start,
          end: next.span.end.offset,
          cls: "jk-id",
        });
        i += 1;
        continue;
      }
      spans.push({ start, end, cls: "jk-id" });
      continue;
    }
    if (tok.kind === "ident") {
      if (
        tok.value === "true" ||
        tok.value === "false" ||
        tok.value === "null"
      ) {
        spans.push({ start, end, cls: "jk-bool" });
      } else if (bracketDepth > 0 && prev?.kind === "lbracket") {
        spans.push({ start, end, cls: "jk-hdr" });
      } else if (
        next?.kind === "eq" ||
        next?.kind === "dot" ||
        prev?.kind === "dot"
      ) {
        spans.push({ start, end, cls: "jk-key" });
      } else {
        spans.push({ start, end, cls: "jk-sym" });
      }
      continue;
    }
    if (tok.kind === "star") {
      spans.push({ start, end, cls: "jk-op" });
    }
  }

  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  const merged: HighlightSpan[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    merged.push(span);
    cursor = span.end;
  }
  return merged;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Highlights Jiku source code to an HTML string (used inside `<pre><code>`).
 */
export function highlightJikuHtml(source: string): string {
  const spans = collectHighlightSpans(source);
  let out = "";
  let pos = 0;
  for (const span of spans) {
    if (span.start > pos) {
      out += escapeHtml(source.slice(pos, span.start));
    }
    out += `<span class="${span.cls}">${escapeHtml(source.slice(span.start, span.end))}</span>`;
    pos = span.end;
  }
  if (pos < source.length) {
    out += escapeHtml(source.slice(pos));
  }
  return out;
}

/**
 * Renders Jiku source line-by-line with line numbers and optional diff markers.
 */
export function JikuCodeBlock({
  source,
  highlightAddedLines,
  showLineNumbers = true,
}: {
  source: string;
  highlightAddedLines?: ReadonlySet<number>;
  showLineNumbers?: boolean;
}): ReactNode {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const spans = collectHighlightSpans(source.replace(/\r\n/g, "\n"));

  // Map spans onto line slices
  const lineNodes: ReactNode[] = [];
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

    const parts: ReactNode[] = [];
    let cursor = lineStart;
    let scan = spanIdx;
    while (scan < spans.length && spans[scan]!.start < lineEnd) {
      const sp = spans[scan]!;
      const segStart = Math.max(sp.start, lineStart);
      const segEnd = Math.min(sp.end, lineEnd);
      if (segStart > cursor) {
        parts.push(source.slice(cursor, segStart));
      }
      if (segEnd > segStart) {
        parts.push(
          <span className={sp.cls} key={`${lineIdx}:${segStart}`}>
            {source.slice(segStart, segEnd)}
          </span>,
        );
      }
      cursor = segEnd;
      if (sp.end <= lineEnd) {
        scan += 1;
      } else {
        break;
      }
    }
    if (cursor < lineEnd) {
      parts.push(source.slice(cursor, lineEnd));
    }
    if (parts.length === 0) {
      parts.push(" ");
    }

    const lineNumber = lineIdx + 1;
    const isAdded = highlightAddedLines?.has(lineNumber) ?? false;
    lineNodes.push(
      <span
        key={lineNumber}
        className={isAdded ? "jk-line jk-line-added" : "jk-line"}
      >
        {showLineNumbers && (
          <span className="jk-ln" aria-hidden="true">
            {isAdded ? "+" : lineNumber}
          </span>
        )}
        <span className="jk-code-text">{parts}</span>
      </span>,
    );
  }

  return <code className="jk-code">{lineNodes}</code>;
}
