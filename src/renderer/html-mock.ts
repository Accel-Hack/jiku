import { disallowedHtmlMockTagSource } from "@jiku-lang/jiku/html-mock-policy";
import { extractHtmlFieldIdOccurrences } from "@jiku-lang/jiku/field-numbering";

const disallowedHtmlMockTagStripPattern = new RegExp(
  `<\\s*${disallowedHtmlMockTagSource}\\b[^>]*>`,
  "gi",
);

/**
 * Strips disallowed `<meta>` and `<base>` tags as defense-in-depth before
 * embedding HTML mockup fragments into a sandboxed `iframe` `srcDoc`.
 */
export function sanitizeHtmlMockSource(source: string): string {
  let sanitized = source;
  while (true) {
    const next = sanitized.replace(disallowedHtmlMockTagStripPattern, "");
    if (next === sanitized) return sanitized;
    sanitized = next;
  }
}

const HTML_BADGE_BEFORE_TAGS = new Set([
  "area",
  "audio",
  "base",
  "br",
  "canvas",
  "embed",
  "hr",
  "iframe",
  "img",
  "input",
  "link",
  "math",
  "meta",
  "ol",
  "param",
  "select",
  "source",
  "svg",
  "table",
  "textarea",
  "track",
  "ul",
  "video",
  "wbr",
]);

const HTML_BADGE_SKIP_TAGS = new Set([
  "col",
  "colgroup",
  "noembed",
  "noframes",
  "optgroup",
  "option",
  "plaintext",
  "script",
  "style",
  "title",
  "xmp",
]);

const HTML_TABLE_SECTION_TAGS = new Set(["tbody", "thead", "tfoot"]);

const HTML_BADGE_STYLE =
  `<style data-jiku-field-badges="">` +
  `.jiku-field-badge{display:inline-flex;align-items:center;justify-content:center;min-width:1.45em;height:1.45em;padding:0 .3em;margin-right:.32em;border-radius:999px;background:#1f5d3a;color:#fff;font:700 11px/1 system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;vertical-align:middle;box-shadow:0 0 0 1.5px #fff;user-select:none;white-space:nowrap}` +
  `@media (prefers-color-scheme:dark){.jiku-field-badge{background:#4ca973;color:#0b1a12;box-shadow:0 0 0 1.5px #141916}}` +
  `@media print{.jiku-field-badge{-webkit-print-color-adjust:exact;print-color-adjust:exact}}` +
  `</style>`;

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isTagNameChar(code: number): boolean {
  return (
    isAsciiLetter(code) ||
    (code >= 48 && code <= 57) ||
    code === 45 || // -
    code === 58 // :
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function skipCommentEnd(source: string, lt: number): number | null {
  if (source.startsWith("<!-->", lt)) return lt + 5;
  if (source.startsWith("<!--->", lt)) return lt + 6;
  const end = source.indexOf("-->", lt + 4);
  return end === -1 ? null : end + 3;
}

function skipOpeningTagEnd(source: string, start: number): number | null {
  const len = source.length;
  let pos = start;
  while (pos < len) {
    const ch = source.charCodeAt(pos);
    if (ch === 62) return pos + 1; // >
    if (ch === 34 || ch === 39) {
      const closeIdx = source.indexOf(ch === 34 ? '"' : "'", pos + 1);
      if (closeIdx === -1) return null;
      pos = closeIdx + 1;
      continue;
    }
    pos++;
  }
  return null;
}

function findFirstTableCellInsertOffset(
  source: string,
  from: number,
  containerTag: string,
): number | null {
  const len = source.length;
  const isSection = HTML_TABLE_SECTION_TAGS.has(containerTag);
  let pos = from;
  while (pos < len) {
    const lt = source.indexOf("<", pos);
    if (lt === -1 || lt + 1 >= len) return null;
    if (source.startsWith("<!--", lt)) {
      const end = skipCommentEnd(source, lt);
      if (end === null) return null;
      pos = end;
      continue;
    }
    if (source.charCodeAt(lt + 1) === 47) {
      const end = source.indexOf(">", lt + 2);
      if (end === -1) return null;
      const closing = source
        .slice(lt + 2, end)
        .trim()
        .split(/[\s/>]/, 1)[0]!
        .toLowerCase();
      if (
        closing === containerTag ||
        closing === "table" ||
        (!isSection && HTML_TABLE_SECTION_TAGS.has(closing))
      ) {
        return null;
      }
      pos = end + 1;
      continue;
    }
    if (!isAsciiLetter(source.charCodeAt(lt + 1))) {
      pos = lt + 1;
      continue;
    }
    let nameEnd = lt + 2;
    while (nameEnd < len && isTagNameChar(source.charCodeAt(nameEnd))) {
      nameEnd++;
    }
    const tagName = source.slice(lt + 1, nameEnd).toLowerCase();
    const tagEnd = skipOpeningTagEnd(source, nameEnd);
    if (tagEnd === null) return null;
    if (tagName === "td" || tagName === "th") {
      return tagEnd;
    }
    if (
      tagName === "table" ||
      HTML_TABLE_SECTION_TAGS.has(tagName) ||
      (!isSection && tagName === "tr")
    ) {
      return null;
    }
    pos = tagEnd;
  }
  return null;
}

/**
 * Injects numbered `.jiku-field-badge` spans for each `data-field-id` element
 * present in `labels`, without requiring scripts inside a sandboxed iframe.
 *
 * Descendants inside foreign content (`<svg>` / `<math>`) place their badges
 * immediately before the outermost foreign root tag so the HTML parser never
 * breaks out of `<svg>` or `<math>` when encountering `<span>`.
 */
export function injectHtmlFieldBadges(
  source: string,
  labels: ReadonlyMap<string, string>,
  names?: ReadonlyMap<string, string>,
): string {
  if (labels.size === 0) return source;
  const insertions: Array<{ offset: number; order: number; html: string }> = [];
  const seenForeignBadges = new Set<string>();
  const occurrences = extractHtmlFieldIdOccurrences(source);

  occurrences.forEach((occ, order) => {
    const label = labels.get(occ.fieldId);
    if (!label) return;
    let offset: number | null;
    if (occ.foreignRootStart !== undefined) {
      const key = `${occ.foreignRootStart}:${occ.fieldId}`;
      if (seenForeignBadges.has(key)) return;
      seenForeignBadges.add(key);
      offset = occ.foreignRootStart;
    } else if (HTML_BADGE_SKIP_TAGS.has(occ.tagName)) {
      offset = null;
    } else if (
      occ.tagName === "tr" ||
      HTML_TABLE_SECTION_TAGS.has(occ.tagName)
    ) {
      offset = findFirstTableCellInsertOffset(source, occ.tagEnd, occ.tagName);
    } else if (occ.selfClosing || HTML_BADGE_BEFORE_TAGS.has(occ.tagName)) {
      if (occ.tagName === "svg" || occ.tagName === "math") {
        seenForeignBadges.add(`${occ.tagStart}:${occ.fieldId}`);
      }
      offset = occ.tagStart;
    } else {
      offset = occ.tagEnd;
    }
    if (offset === null) return;
    const fieldName = names?.get(occ.fieldId);
    const title = fieldName ? `${label} ${fieldName}` : label;
    const html =
      `<span class="jiku-field-badge" data-jiku-field-badge="${escapeHtml(occ.fieldId)}" ` +
      `title="${escapeHtml(title)}" aria-hidden="true">${escapeHtml(label)}</span>`;
    insertions.push({ offset, order, html });
  });

  if (insertions.length === 0) return source;

  // Apply right-to-left while keeping ties in original document order.
  insertions.sort((a, b) => b.offset - a.offset || b.order - a.order);
  let out = source;
  for (const ins of insertions) {
    out = out.slice(0, ins.offset) + ins.html + out.slice(ins.offset);
  }
  return `${HTML_BADGE_STYLE}${out}`;
}
