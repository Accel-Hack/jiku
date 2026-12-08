import type { BlockOf, SpecBlock } from "./document";

export type HtmlFieldIdOccurrence = {
  fieldId: string;
  tagName: string;
  tagStart: number;
  tagEnd: number;
  selfClosing: boolean;
};

export type FieldNumberEntry = {
  id: string;
  label: string;
  name: string;
};

export type FieldNumberingPlan = {
  binderBlockId: string;
  fieldsBlockId: string;
  explicit: boolean;
  labels: ReadonlyMap<string, string>;
  names: ReadonlyMap<string, string>;
  entries: readonly FieldNumberEntry[];
  undefinedFieldIds: readonly string[];
  unplacedFieldIds: readonly string[];
};

export type DocumentFieldNumbering = {
  byBinderId: ReadonlyMap<string, FieldNumberingPlan>;
  byFieldsId: ReadonlyMap<string, FieldNumberingPlan>;
};

const HTML_BADGE_BEFORE_TAGS = new Set([
  "area",
  "audio",
  "base",
  "br",
  "canvas",
  "col",
  "embed",
  "hr",
  "iframe",
  "img",
  "input",
  "link",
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

function isHtmlSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
}

function decodeBasicHtmlEntities(value: string): string {
  return value.replace(
    /&(?:amp|lt|gt|quot|#39|#x27);/gi,
    (entity) => {
      switch (entity.toLowerCase()) {
        case "&amp;":
          return "&";
        case "&lt;":
          return "<";
        case "&gt;":
          return ">";
        case "&quot;":
          return '"';
        default:
          return "'";
      }
    },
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

function findClosingRawTag(
  source: string,
  tagName: string,
  from: number,
): number {
  const pattern = new RegExp(`</${tagName}\\s*>`, "gi");
  pattern.lastIndex = from;
  const match = pattern.exec(source);
  return match ? match.index + match[0].length : source.length;
}

function scanTagEnd(source: string, start: number): {
  tagEnd: number;
  selfClosing: boolean;
  fieldId: string | undefined;
} | null {
  const len = source.length;
  let pos = start;
  let fieldId: string | undefined;
  let selfClosing = false;

  while (pos < len) {
    while (pos < len && isHtmlSpace(source.charCodeAt(pos))) pos++;
    if (pos >= len) return null;
    const ch = source.charCodeAt(pos);
    if (ch === 62) {
      // >
      return { tagEnd: pos + 1, selfClosing, fieldId };
    }
    if (ch === 47) {
      // /
      if (pos + 1 < len && source.charCodeAt(pos + 1) === 62) {
        selfClosing = true;
        return { tagEnd: pos + 2, selfClosing, fieldId };
      }
      pos++;
      continue;
    }
    const nameStart = pos;
    while (pos < len) {
      const c = source.charCodeAt(pos);
      if (
        isHtmlSpace(c) ||
        c === 61 || // =
        c === 62 || // >
        c === 47 || // /
        c === 34 || // "
        c === 39 // '
      ) {
        break;
      }
      pos++;
    }
    if (pos === nameStart) {
      // Stray quote or punctuation; advance one char to guarantee progress.
      pos++;
      continue;
    }
    const attrName = source.slice(nameStart, pos).toLowerCase();
    while (pos < len && isHtmlSpace(source.charCodeAt(pos))) pos++;
    if (pos < len && source.charCodeAt(pos) === 61) {
      pos++;
      while (pos < len && isHtmlSpace(source.charCodeAt(pos))) pos++;
      if (pos >= len) return null;
      const quote = source.charCodeAt(pos);
      let rawValue = "";
      if (quote === 34 || quote === 39) {
        pos++;
        const valStart = pos;
        const closeIdx = source.indexOf(quote === 34 ? '"' : "'", pos);
        if (closeIdx === -1) return null;
        rawValue = source.slice(valStart, closeIdx);
        pos = closeIdx + 1;
      } else {
        const valStart = pos;
        while (pos < len) {
          const c = source.charCodeAt(pos);
          if (isHtmlSpace(c) || c === 62) break;
          if (c === 47 && pos + 1 < len && source.charCodeAt(pos + 1) === 62) {
            break;
          }
          pos++;
        }
        rawValue = source.slice(valStart, pos);
      }
      if (attrName === "data-field-id" && fieldId === undefined) {
        const trimmed = decodeBasicHtmlEntities(rawValue).trim();
        if (trimmed.length > 0) fieldId = trimmed;
      }
    }
  }
  return null;
}

/**
 * Scans HTML source for opening tags carrying a non-empty `data-field-id`
 * attribute, skipping HTML comments and raw `<style>` / `<script>` /
 * `<textarea>` contents (while still capturing `data-field-id` on `<textarea>`
 * itself).
 */
export function extractHtmlFieldIdOccurrences(
  source: string,
): HtmlFieldIdOccurrence[] {
  const occurrences: HtmlFieldIdOccurrence[] = [];
  const len = source.length;
  let pos = 0;

  while (pos < len) {
    const lt = source.indexOf("<", pos);
    if (lt === -1 || lt + 1 >= len) break;

    if (source.startsWith("<!--", lt)) {
      const end = source.indexOf("-->", lt + 4);
      if (end === -1) break;
      pos = end + 3;
      continue;
    }

    const next = source.charCodeAt(lt + 1);
    if (next === 33 || next === 63 || next === 47) {
      // <! ...>, <? ...>, </ ...>
      const end = source.indexOf(">", lt + 2);
      if (end === -1) break;
      pos = end + 1;
      continue;
    }

    if (!isAsciiLetter(next)) {
      pos = lt + 1;
      continue;
    }

    let nameEnd = lt + 2;
    while (nameEnd < len && isTagNameChar(source.charCodeAt(nameEnd))) {
      nameEnd++;
    }
    const tagName = source.slice(lt + 1, nameEnd).toLowerCase();
    const scanned = scanTagEnd(source, nameEnd);
    if (!scanned) break;

    if (tagName === "style" || tagName === "script") {
      pos = scanned.selfClosing
        ? scanned.tagEnd
        : findClosingRawTag(source, tagName, scanned.tagEnd);
      continue;
    }

    if (scanned.fieldId !== undefined) {
      occurrences.push({
        fieldId: scanned.fieldId,
        tagName,
        tagStart: lt,
        tagEnd: scanned.tagEnd,
        selfClosing: scanned.selfClosing,
      });
    }

    if (tagName === "textarea" && !scanned.selfClosing) {
      pos = findClosingRawTag(source, "textarea", scanned.tagEnd);
      continue;
    }

    pos = scanned.tagEnd;
  }

  return occurrences;
}

/** Returns unique `data-field-id` values in first-occurrence order. */
export function extractHtmlFieldIds(source: string): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const occ of extractHtmlFieldIdOccurrences(source)) {
    if (seen.has(occ.fieldId)) continue;
    seen.add(occ.fieldId);
    ids.push(occ.fieldId);
  }
  return ids;
}

function findFirstTableCellInsertOffset(
  source: string,
  from: number,
): number | null {
  const len = source.length;
  let pos = from;
  while (pos < len) {
    const lt = source.indexOf("<", pos);
    if (lt === -1 || lt + 1 >= len) return null;
    if (source.startsWith("<!--", lt)) {
      const end = source.indexOf("-->", lt + 4);
      if (end === -1) return null;
      pos = end + 3;
      continue;
    }
    if (source.charCodeAt(lt + 1) === 47) {
      const end = source.indexOf(">", lt + 2);
      if (end === -1) return null;
      const closing = source.slice(lt + 2, end).trim().toLowerCase();
      if (closing === "tr" || closing === "table") return null;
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
    const scanned = scanTagEnd(source, nameEnd);
    if (!scanned) return null;
    if (tagName === "td" || tagName === "th") {
      return scanned.tagEnd;
    }
    if (tagName === "tr" || tagName === "table") {
      return null;
    }
    pos = scanned.tagEnd;
  }
  return null;
}

/**
 * Injects numbered `.jiku-field-badge` spans for each `data-field-id` element
 * present in `labels`, without requiring scripts inside a sandboxed iframe.
 */
export function injectHtmlFieldBadges(
  source: string,
  labels: ReadonlyMap<string, string>,
  names?: ReadonlyMap<string, string>,
): string {
  if (labels.size === 0) return source;
  const insertions: Array<{ offset: number; order: number; html: string }> = [];
  const occurrences = extractHtmlFieldIdOccurrences(source);

  occurrences.forEach((occ, order) => {
    const label = labels.get(occ.fieldId);
    if (!label) return;
    let offset: number | null;
    if (occ.tagName === "tr") {
      offset = findFirstTableCellInsertOffset(source, occ.tagEnd);
    } else if (occ.selfClosing || HTML_BADGE_BEFORE_TAGS.has(occ.tagName)) {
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

/**
 * Numbers only `id`-bearing rows of a standalone `field_definitions` block
 * sequentially (`"1"`, `"2"`, ...) so rows without an `id` do not create gaps.
 */
export function resolveStandaloneFieldNumbering(
  block: BlockOf<"field_definitions">,
): Map<string, string> {
  const labels = new Map<string, string>();
  let next = 1;
  for (const field of block.fields) {
    if (!field.id) continue;
    labels.set(field.id, String(next++));
  }
  return labels;
}

/**
 * Computes screen-appearance-order field numbering for an `html` block bound to
 * a `field_definitions` block. Duplicate placements share the first number.
 */
export function computeHtmlFieldNumbering(
  htmlBlock: BlockOf<"html">,
  fieldsBlock: BlockOf<"field_definitions">,
  explicit: boolean,
): FieldNumberingPlan {
  const names = new Map<string, string>();
  const definedOrder: string[] = [];
  for (const field of fieldsBlock.fields) {
    if (!field.id) continue;
    names.set(field.id, field.name);
    definedOrder.push(field.id);
  }

  const labels = new Map<string, string>();
  const entries: FieldNumberEntry[] = [];
  const undefinedFieldIds: string[] = [];
  let next = 1;

  for (const fieldId of extractHtmlFieldIds(htmlBlock.source)) {
    const name = names.get(fieldId);
    if (name === undefined) {
      undefinedFieldIds.push(fieldId);
      continue;
    }
    const label = String(next++);
    labels.set(fieldId, label);
    entries.push({ id: fieldId, label, name });
  }

  const unplacedFieldIds = definedOrder.filter((id) => !labels.has(id));
  return {
    binderBlockId: htmlBlock.id,
    fieldsBlockId: fieldsBlock.id,
    explicit,
    labels,
    names,
    entries,
    undefinedFieldIds,
    unplacedFieldIds,
  };
}

/**
 * Resolves a direct `split_view` pairing between an `html` block and a
 * `field_definitions` block. Returns `null` when `linkBy === "none"`, when an
 * explicit `fields` binding points to a different block, or when an unbound
 * `html` block contains no `data-field-id` attributes.
 */
export function resolveSplitPairFieldNumbering(
  left: SpecBlock | undefined,
  right: SpecBlock | undefined,
  linkBy: "annotation_number" | "field_id" | "none" | undefined,
): FieldNumberingPlan | null {
  if (linkBy === "none" || !left || !right) return null;
  let htmlBlock: BlockOf<"html"> | undefined;
  let fieldsBlock: BlockOf<"field_definitions"> | undefined;
  if (left.type === "html" && right.type === "field_definitions") {
    htmlBlock = left;
    fieldsBlock = right;
  } else if (right.type === "html" && left.type === "field_definitions") {
    htmlBlock = right;
    fieldsBlock = left;
  } else {
    return null;
  }
  if (htmlBlock.fields !== undefined) {
    if (htmlBlock.fields !== fieldsBlock.id) return null;
    return computeHtmlFieldNumbering(htmlBlock, fieldsBlock, true);
  }
  if (extractHtmlFieldIds(htmlBlock.source).length === 0) return null;
  return computeHtmlFieldNumbering(htmlBlock, fieldsBlock, false);
}

/**
 * Resolves all `field_id` numbering bindings within one page. Explicit
 * `fields` bindings take precedence over implicit `split_view` pairings; among
 * equals, the first block in document order determines the canonical numbering
 * shown on the `field_definitions` block.
 */
export function resolveDocumentFieldNumbering(
  blocks: readonly SpecBlock[],
): DocumentFieldNumbering {
  const byId = new Map<string, SpecBlock>();
  const fieldsById = new Map<string, BlockOf<"field_definitions">>();
  for (const block of blocks) {
    byId.set(block.id, block);
    if (block.type === "field_definitions") {
      fieldsById.set(block.id, block);
    }
  }

  const implicitFieldsByHtmlId = new Map<string, string>();
  for (const block of blocks) {
    if (block.type !== "split_view" || block.display?.link_by === "none") {
      continue;
    }
    const left = byId.get(block.left);
    const right = byId.get(block.right);
    if (!left || !right) continue;
    if (left.type === "html" && right.type === "field_definitions") {
      if (!implicitFieldsByHtmlId.has(left.id)) {
        implicitFieldsByHtmlId.set(left.id, right.id);
      }
    } else if (right.type === "html" && left.type === "field_definitions") {
      if (!implicitFieldsByHtmlId.has(right.id)) {
        implicitFieldsByHtmlId.set(right.id, left.id);
      }
    }
  }

  const byBinderId = new Map<string, FieldNumberingPlan>();
  const byFieldsId = new Map<string, FieldNumberingPlan>();

  for (const block of blocks) {
    if (block.type !== "html") continue;
    let explicit = false;
    let targetFieldsId: string | undefined;
    if (block.fields !== undefined) {
      explicit = true;
      targetFieldsId = block.fields;
    } else {
      const implicitId = implicitFieldsByHtmlId.get(block.id);
      if (implicitId && extractHtmlFieldIds(block.source).length > 0) {
        targetFieldsId = implicitId;
      }
    }
    if (!targetFieldsId) continue;
    const fieldsBlock = fieldsById.get(targetFieldsId);
    if (!fieldsBlock) continue;
    const plan = computeHtmlFieldNumbering(block, fieldsBlock, explicit);
    byBinderId.set(block.id, plan);
    const existing = byFieldsId.get(fieldsBlock.id);
    if (!existing || (!existing.explicit && plan.explicit)) {
      byFieldsId.set(fieldsBlock.id, plan);
    }
  }

  return { byBinderId, byFieldsId };
}
