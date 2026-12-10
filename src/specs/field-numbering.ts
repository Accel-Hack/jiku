import type { BlockOf, SpecBlock } from "./document";
import { orderScreenLayoutRegions } from "./screen-layout-areas";

export type HtmlFieldIdOccurrence = {
  fieldId: string;
  tagName: string;
  tagStart: number;
  tagEnd: number;
  selfClosing: boolean;
  /** Start offset of the outermost enclosing `<svg>` or `<math>` tag when inside foreign content. */
  foreignRootStart?: number;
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
  regionNumbers?: ReadonlyMap<string, number>;
  entries: readonly FieldNumberEntry[];
  undefinedFieldIds: readonly string[];
  unplacedFieldIds: readonly string[];
};

export type DocumentFieldNumbering = {
  byBinderId: ReadonlyMap<string, FieldNumberingPlan>;
  byFieldsId: ReadonlyMap<string, FieldNumberingPlan>;
};

const HTML_RAW_SKIP_ALL_TAGS = new Set(["style", "script"]);
const HTML_RAW_TEXT_CONTENT_TAGS = new Set([
  "iframe",
  "noembed",
  "noframes",
  "textarea",
  "title",
  "xmp",
]);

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

function safeCodePoint(codePoint: number): string {
  if (
    !Number.isFinite(codePoint) ||
    codePoint <= 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return "\uFFFD";
  }
  return String.fromCodePoint(codePoint);
}

function decodeHtmlAttributeEntities(value: string): string {
  return value.replace(
    /&(?:#x([0-9a-f]+);|#([0-9]+);|(amp|lt|gt|quot|apos);)/gi,
    (entity, hex?: string, dec?: string, named?: string) => {
      if (hex !== undefined) return safeCodePoint(Number.parseInt(hex, 16));
      if (dec !== undefined) return safeCodePoint(Number.parseInt(dec, 10));
      switch (named?.toLowerCase()) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default:
          return entity;
      }
    },
  );
}

const closingRawTagRegexCache = new Map<string, RegExp>();

function findClosingRawTag(
  source: string,
  tagName: string,
  from: number,
): number {
  let pattern = closingRawTagRegexCache.get(tagName);
  if (!pattern) {
    pattern = new RegExp(`</${tagName}(?=[\\s/>])[^>]*>`, "gi");
    closingRawTagRegexCache.set(tagName, pattern);
  }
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
          pos++;
        }
        rawValue = source.slice(valStart, pos);
      }
      if (attrName === "data-field-id" && fieldId === undefined) {
        const trimmed = decodeHtmlAttributeEntities(rawValue).trim();
        if (trimmed.length > 0) fieldId = trimmed;
      }
    }
  }
  return null;
}

/**
 * Scans HTML source for opening tags carrying a non-empty `data-field-id`
 * attribute, skipping HTML comments (including abruptly closed `<!-->` /
 * `<!--->`) and RCDATA / RAWTEXT / PLAINTEXT element bodies while still
 * capturing `data-field-id` on opening tags such as `<textarea>` and tracking
 * foreign-content roots (`<svg>` / `<math>`).
 */
export function extractHtmlFieldIdOccurrences(
  source: string,
): HtmlFieldIdOccurrence[] {
  const occurrences: HtmlFieldIdOccurrence[] = [];
  const foreignStack: Array<{ tagName: "svg" | "math"; start: number }> = [];
  const len = source.length;
  let pos = 0;

  while (pos < len) {
    const lt = source.indexOf("<", pos);
    if (lt === -1 || lt + 1 >= len) break;

    if (source.startsWith("<!--", lt)) {
      if (source.startsWith("<!-->", lt)) {
        pos = lt + 5;
        continue;
      }
      if (source.startsWith("<!--->", lt)) {
        pos = lt + 6;
        continue;
      }
      const end = source.indexOf("-->", lt + 4);
      if (end === -1) break;
      pos = end + 3;
      continue;
    }

    const next = source.charCodeAt(lt + 1);
    if (next === 47) {
      // </ ...>
      const end = source.indexOf(">", lt + 2);
      if (end === -1) break;
      if (foreignStack.length > 0 && lt + 2 < end && isAsciiLetter(source.charCodeAt(lt + 2))) {
        let closeEnd = lt + 3;
        while (closeEnd < end && isTagNameChar(source.charCodeAt(closeEnd))) {
          closeEnd++;
        }
        const closeName = source.slice(lt + 2, closeEnd).toLowerCase();
        if (closeName === "svg" || closeName === "math") {
          for (let i = foreignStack.length - 1; i >= 0; i--) {
            if (foreignStack[i]!.tagName === closeName) {
              foreignStack.length = i;
              break;
            }
          }
        }
      }
      pos = end + 1;
      continue;
    }
    if (next === 33 || next === 63) {
      // <! ...>, <? ...>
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

    const inForeign = foreignStack.length > 0;
    if (HTML_RAW_SKIP_ALL_TAGS.has(tagName)) {
      pos =
        inForeign && scanned.selfClosing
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
        ...(inForeign ? { foreignRootStart: foreignStack[0]!.start } : {}),
      });
    }

    if (!inForeign) {
      if (tagName === "plaintext") {
        break;
      }
      if (HTML_RAW_TEXT_CONTENT_TAGS.has(tagName)) {
        pos = findClosingRawTag(source, tagName, scanned.tagEnd);
        continue;
      }
    }

    if ((tagName === "svg" || tagName === "math") && !scanned.selfClosing) {
      foreignStack.push({ tagName, start: lt });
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
 * Computes screen-appearance-order field numbering (`flat` or `by_region`) for
 * a `screen_layout` block bound to a `field_definitions` block. Duplicate
 * placements reuse the first assigned number.
 */
export function computeScreenLayoutFieldNumbering(
  layoutBlock: BlockOf<"screen_layout">,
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

  const mode = layoutBlock.display?.numbering ?? "flat";
  const labels = new Map<string, string>();
  const regionNumbers = new Map<string, number>();
  const entries: FieldNumberEntry[] = [];
  const undefinedFieldIds: string[] = [];
  const seenUndefined = new Set<string>();
  let flatNext = 1;

  orderScreenLayoutRegions(layoutBlock.areas, layoutBlock.regions).forEach(
    (region, regionIndex) => {
      const regionNum = regionIndex + 1;
      regionNumbers.set(region.id, regionNum);
      let regionNext = 1;
      const fieldIds =
        region.kind === "custom"
          ? extractHtmlFieldIds(region.source)
          : region.items.map((item) => item.field);
      for (const fieldId of fieldIds) {
      const name = names.get(fieldId);
      if (name === undefined) {
        if (!seenUndefined.has(fieldId)) {
          seenUndefined.add(fieldId);
          undefinedFieldIds.push(fieldId);
        }
        continue;
      }
      if (labels.has(fieldId)) continue;
      const label =
        mode === "by_region"
          ? `${regionNum}-${regionNext++}`
          : String(flatNext++);
      labels.set(fieldId, label);
      entries.push({ id: fieldId, label, name });
    }
  });

  const unplacedFieldIds = definedOrder.filter((id) => !labels.has(id));
  return {
    binderBlockId: layoutBlock.id,
    fieldsBlockId: fieldsBlock.id,
    explicit,
    labels,
    names,
    regionNumbers,
    entries,
    undefinedFieldIds,
    unplacedFieldIds,
  };
}

function isFieldBinder(
  block: SpecBlock,
): block is BlockOf<"html"> | BlockOf<"screen_layout"> {
  return block.type === "html" || block.type === "screen_layout";
}

/**
 * Resolves a direct `split_view` pairing between an `html` or `screen_layout`
 * block and a `field_definitions` block. Returns `null` when
 * `linkBy === "none"`, when an explicit `fields` binding points to a different
 * block, or when an unbound `html` block contains no `data-field-id` attributes.
 */
export function resolveSplitPairFieldNumbering(
  left: SpecBlock | undefined,
  right: SpecBlock | undefined,
  linkBy: "annotation_number" | "field_id" | "none" | undefined,
): FieldNumberingPlan | null {
  if (linkBy === "none" || !left || !right) return null;
  let binder: BlockOf<"html"> | BlockOf<"screen_layout"> | undefined;
  let fieldsBlock: BlockOf<"field_definitions"> | undefined;
  if (isFieldBinder(left) && right.type === "field_definitions") {
    binder = left;
    fieldsBlock = right;
  } else if (isFieldBinder(right) && left.type === "field_definitions") {
    binder = right;
    fieldsBlock = left;
  } else {
    return null;
  }
  if (binder.fields !== undefined) {
    if (binder.fields !== fieldsBlock.id) return null;
    return binder.type === "screen_layout"
      ? computeScreenLayoutFieldNumbering(binder, fieldsBlock, true)
      : computeHtmlFieldNumbering(binder, fieldsBlock, true);
  }
  if (binder.type === "screen_layout") {
    return computeScreenLayoutFieldNumbering(binder, fieldsBlock, false);
  }
  if (extractHtmlFieldIds(binder.source).length === 0) return null;
  return computeHtmlFieldNumbering(binder, fieldsBlock, false);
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

  const implicitFieldsByBinderId = new Map<string, string>();
  for (const block of blocks) {
    if (block.type !== "split_view" || block.display?.link_by === "none") {
      continue;
    }
    const left = byId.get(block.left);
    const right = byId.get(block.right);
    if (!left || !right) continue;
    if (isFieldBinder(left) && right.type === "field_definitions") {
      if (!implicitFieldsByBinderId.has(left.id)) {
        implicitFieldsByBinderId.set(left.id, right.id);
      }
    } else if (isFieldBinder(right) && left.type === "field_definitions") {
      if (!implicitFieldsByBinderId.has(right.id)) {
        implicitFieldsByBinderId.set(right.id, left.id);
      }
    }
  }

  const byBinderId = new Map<string, FieldNumberingPlan>();
  const byFieldsId = new Map<string, FieldNumberingPlan>();

  for (const block of blocks) {
    if (!isFieldBinder(block)) continue;
    let explicit = false;
    let targetFieldsId: string | undefined;
    if (block.fields !== undefined) {
      explicit = true;
      targetFieldsId = block.fields;
    } else {
      const implicitId = implicitFieldsByBinderId.get(block.id);
      if (
        implicitId &&
        (block.type === "screen_layout" ||
          extractHtmlFieldIds(block.source).length > 0)
      ) {
        targetFieldsId = implicitId;
      }
    }
    if (!targetFieldsId) continue;
    const fieldsBlock = fieldsById.get(targetFieldsId);
    if (!fieldsBlock) continue;
    const plan =
      block.type === "screen_layout"
        ? computeScreenLayoutFieldNumbering(block, fieldsBlock, explicit)
        : computeHtmlFieldNumbering(block, fieldsBlock, explicit);
    byBinderId.set(block.id, plan);
    const existing = byFieldsId.get(fieldsBlock.id);
    if (!existing || (!existing.explicit && plan.explicit)) {
      byFieldsId.set(fieldsBlock.id, plan);
    }
  }

  return { byBinderId, byFieldsId };
}
