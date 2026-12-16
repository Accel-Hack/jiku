/**
 * Zero-React syntax highlighter for Jiku (.jiku) and Markdown-embedded Jiku (.md)
 * powered by the official Layer 1 lexer (`lexJiku`) from `@jiku-lang/jiku/core`.
 */
import { lexJiku } from "@jiku-lang/jiku/core";

type HighlightSpan = {
  start: number;
  end: number;
  cls: string;
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function collectJikuHighlightSpans(source: string): HighlightSpan[] {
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

  const merged: HighlightSpan[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    merged.push(span);
    cursor = span.end;
  }
  return merged;
}

/**
 * Highlights raw Jiku source text into inline HTML spans (no line wrappers).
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

/**
 * Renders line-numbered syntax-highlighted code for `.jiku` or Markdown-embedded `.md`
 * (highlighting prose/fences subtly and applying `lexJiku` inside ```jiku blocks).
 */
export function renderHighlightedCodeLines(opts: {
  source: string;
  mode?: "jiku" | "markdown";
  addedLines?: ReadonlySet<number>;
  warnLines?: ReadonlySet<number>;
  showLineNumbers?: boolean;
}): string {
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
      const fenceStart = /^(\s*)(`{3,}|~{3,})\s*jiku\b.*$/.exec(line);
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
