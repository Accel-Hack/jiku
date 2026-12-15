import type { SpecBlock } from "../document";
import { validateSpecJiku } from "../jiku/document";
import {
  markdownAssetScheme,
  parseMarkdownAssetUrl,
  specAssetFilenamePattern,
  specAssetMaxFilenameLength,
} from "../markdown-images";
import { parseSpecMarkdown } from "../markdown-parser";
import { blockIdFromHeading, specKeyPattern } from "../spec-uri";
import {
  assertImportSourceLength,
  buildPageMetadata,
  finalizeSpecDocument,
  type ImportSpecOptions,
  nonEmptyString,
  type SpecImportResult,
} from "./shared";

export const maxMarkdownLinkMapEntries = 500;

export type MarkdownImportOptions = ImportSpecOptions & {
  /** Relative link path (as written in the Markdown) to `spec_key`. */
  linkMap?: Readonly<Record<string, string>>;
  /**
   * When true, top-level fenced `jiku` code blocks starting with `[[` are
   * validated and lifted into first-class Jiku blocks alongside surrounding
   * Markdown prose blocks, enabling incremental adoption inside `.md` files.
   */
  extractJikuBlocks?: boolean;
};

type MdNode = ReturnType<typeof parseSpecMarkdown>["children"][number];
type AnyNode = {
  type: string;
  depth?: number;
  lang?: string | null;
  url?: string;
  title?: string | null;
  alt?: string | null;
  value?: string;
  identifier?: string;
  label?: string | null;
  children?: AnyNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
};

type Edit = { start: number; end: number; text: string };

const introBlockId = "intro";
const introBlockTitle = "概要";
const emptyBodyPlaceholder = "（本文なし）";
const maxBlockTitleLength = 200;
const schemePattern = /^[A-Za-z][A-Za-z0-9+.-]*:/;

function offsets(node: AnyNode): { start: number; end: number } | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  return start === undefined || end === undefined ? null : { start, end };
}

function plainText(node: AnyNode): string {
  if (typeof node.value === "string") return node.value;
  if (node.type === "break") return " ";
  if (
    typeof node.alt === "string" &&
    (node.type === "image" || node.type === "imageReference")
  ) {
    return node.alt;
  }
  return (node.children ?? []).map(plainText).join("");
}

/** GitHub-style heading anchor (before de-duplication). */
function headingAnchor(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\p{M}_\- ]/gu, "")
    .replaceAll(" ", "-");
}


function blockTitle(text: string): string {
  return text.replaceAll(/\s+/g, " ").trim().slice(0, maxBlockTitleLength);
}

function uniqueId(candidate: string, used: Set<string>): string {
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let suffix = 2;
  while (used.has(`${candidate}-${suffix}`)) suffix += 1;
  const unique = `${candidate}-${suffix}`;
  used.add(unique);
  return unique;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeLinkPath(path: string): string {
  let normalized = safeDecode(path).replaceAll("\\", "/");
  while (normalized.startsWith("./")) normalized = normalized.slice(2);
  return normalized;
}

// Without the GFM extension a one-word footnote parses as a link reference.
function isFootnote(identifier: string): boolean {
  return identifier.startsWith("^");
}

function isExternalUrl(url: string): boolean {
  return schemePattern.test(url) || url.startsWith("//");
}

function linkDestination(url: string, title?: string | null): string {
  const destination = /[\s()<>]/.test(url) ? `<${url}>` : url;
  return title
    ? `${destination} "${title.replaceAll(/(["\\])/g, "\\$1")}"`
    : destination;
}

function linkLabel(text: string): string {
  return text.replaceAll(/([\\[\]])/g, "\\$1");
}

function assetFilename(url: string): string | null {
  const path = normalizeLinkPath(url.split(/[?#]/)[0] ?? "");
  const name = path.split("/").pop() ?? "";
  return name.length <= specAssetMaxFilenameLength &&
    specAssetFilenamePattern.test(name)
    ? name
    : null;
}

function walk(
  nodes: readonly AnyNode[],
  visit: (node: AnyNode, insideLink: boolean, insideCell: boolean) => void,
  insideLink = false,
  insideCell = false,
) {
  for (const node of nodes) {
    visit(node, insideLink, insideCell);
    if (node.children) {
      walk(
        node.children,
        visit,
        insideLink || node.type === "link" || node.type === "linkReference",
        insideCell || node.type === "tableCell",
      );
    }
  }
}

/**
 * Converts one Markdown document into a one-page Jiku draft: the first `#`
 * heading becomes the page title, each `##` heading becomes a `markdown`
 * block, and in-document anchors / mapped relative links become `spec://`.
 */
export function importMarkdownToSpec(
  source: string,
  options: MarkdownImportOptions,
): SpecImportResult {
  assertImportSourceLength(source);
  const text = source.replace(/^\uFEFF/, "").replaceAll(/\r\n?/g, "\n");
  if (text.trim().length === 0) {
    throw new Error("取り込む Markdown が空です。");
  }
  const linkEntries = Object.entries(options.linkMap ?? {});
  if (linkEntries.length > maxMarkdownLinkMapEntries) {
    throw new Error(
      `link_map は ${maxMarkdownLinkMapEntries} 件以内で指定してください。`,
    );
  }
  const linkMap = new Map<string, string>();
  for (const [path, key] of linkEntries) {
    if (!specKeyPattern.test(key)) {
      throw new Error(
        `link_map の値「${key}」は spec_key として使えません（英字始まりの英数字・ハイフン・下線）。`,
      );
    }
    linkMap.set(normalizeLinkPath(path), key);
  }

  const warnings: string[] = [];
  const top = parseSpecMarkdown(text).children as (MdNode & AnyNode)[];

  // --- Sections -----------------------------------------------------------
  const firstH2Index = top.findIndex(
    (node) => node.type === "heading" && node.depth === 2,
  );
  const titleNode = top.find(
    (node, index) =>
      node.type === "heading" &&
      node.depth === 1 &&
      (firstH2Index === -1 || index < firstH2Index),
  );
  const titleRange = titleNode ? offsets(titleNode) : null;
  const headingTitle = titleNode ? blockTitle(plainText(titleNode)) : "";
  if (!nonEmptyString(options.title) && !headingTitle) {
    warnings.push(
      `先頭に # 見出しがないため、ページタイトルを「${options.specKey}」にしました。title で指定できます。`,
    );
  }

  type Section = {
    id: string;
    title: string;
    bodyStart: number;
    bodyEnd: number;
  };
  const sections: Section[] = [];
  const usedIds = new Set<string>();
  const h2Nodes = top.filter(
    (node) => node.type === "heading" && node.depth === 2,
  );
  const firstH2Start = h2Nodes[0] ? (offsets(h2Nodes[0])?.start ?? 0) : null;
  const introEnd = firstH2Start ?? text.length;
  // Reference definitions are inlined and removed, so they are not content.
  const hasIntro = top.some(
    (node, index) =>
      (firstH2Index === -1 || index < firstH2Index) &&
      node !== titleNode &&
      node.type !== "definition",
  );
  if (hasIntro) {
    usedIds.add(introBlockId);
    sections.push({
      id: introBlockId,
      title: introBlockTitle,
      bodyStart: 0,
      bodyEnd: introEnd,
    });
  }
  let fallbackCount = 0;
  h2Nodes.forEach((node, index) => {
    const range = offsets(node);
    if (!range) return;
    const title = blockTitle(plainText(node));
    const slug = blockIdFromHeading(title);
    if (!slug) fallbackCount += 1;
    const nextStart = h2Nodes[index + 1]
      ? (offsets(h2Nodes[index + 1] as AnyNode)?.start ?? text.length)
      : text.length;
    sections.push({
      id: uniqueId(slug ?? `sec-${fallbackCount}`, usedIds),
      title: title || `セクション ${index + 1}`,
      bodyStart: range.end,
      bodyEnd: nextStart,
    });
  });
  if (sections.length === 0) {
    throw new Error(
      "取り込める本文がありません。## 見出しまたは本文を含む Markdown を指定してください。",
    );
  }

  const sectionByBodyStart = new Map(
    sections.map((section) => [section.bodyStart, section]),
  );
  let anchorSectionIndex = 0;
  const sectionAtMonotonic = (offset: number) => {
    while (
      anchorSectionIndex + 1 < sections.length &&
      sections[anchorSectionIndex]!.bodyEnd <= offset
    ) {
      anchorSectionIndex += 1;
    }
    const candidate = sections[anchorSectionIndex];
    return candidate &&
      offset >= candidate.bodyStart &&
      offset < candidate.bodyEnd
      ? candidate
      : null;
  };

  const skippedHeadings = new Set<AnyNode>(h2Nodes);
  if (titleNode) skippedHeadings.add(titleNode);
  const bodyNodes = top.filter((node) => !skippedHeadings.has(node));

  type ExtractedFence = {
    start: number;
    end: number;
    blocks: SpecBlock[];
  };
  const extractedFences: ExtractedFence[] = [];
  const extractedNodes = new Set<AnyNode>();
  const reservedLiftedIds = new Set<string>();
  if (options.extractJikuBlocks) {
    for (const node of top) {
      if (node.type !== "code") continue;
      const lang = node.lang?.trim().split(/\s+/)[0]?.toLowerCase();
      if (lang !== "jiku") continue;
      const rawValue = node.value?.trim() ?? "";
      if (!rawValue.startsWith("[[")) continue;
      const range = offsets(node);
      if (!range) continue;
      const envelope = `[spec ${options.specKey}] "Embedded"\nversion = 1\n\n${rawValue}\n`;
      const res = validateSpecJiku(envelope, { allowTbd: false });
      if (res.valid && res.document && res.document.blocks.length > 0) {
        extractedFences.push({
          start: range.start,
          end: range.end,
          blocks: res.document.blocks,
        });
        extractedNodes.add(node);
        for (const blk of res.document.blocks) {
          reservedLiftedIds.add(blk.id);
        }
      } else {
        const firstErr =
          res.diagnostics.find((d) => d.severity === "error")?.message ??
          "構文またはスキーマが不正です";
        warnings.push(
          `埋め込み jiku ブロックを検証できなかったため Markdown 本文のまま残しました: ${firstErr}`,
        );
      }
    }
  }

  // Pre-compute each section's primary emitted block ID so heading anchors
  // never dangle when a section contains only lifted `jiku` blocks or collides
  // with a lifted block's `#id`.
  const sectionAnchorIds = new Map<Section, string>();
  if (extractedFences.length > 0) {
    const hasProseInRange = (from: number, to: number): boolean =>
      bodyNodes.some((node) => {
        if (extractedNodes.has(node)) return false;
        if (node.type === "definition" && !isFootnote(node.identifier ?? "")) {
          return false;
        }
        const r = offsets(node);
        return r !== null && r.start >= from && r.end <= to;
      });
    const plannedIds = new Set<string>();
    for (const section of sections) {
      const sectionFences = extractedFences.filter(
        (f) => f.start >= section.bodyStart && f.end <= section.bodyEnd,
      );
      if (sectionFences.length === 0) {
        const id = reservedLiftedIds.has(section.id)
          ? uniqueId(`${section.id}-notes`, plannedIds)
          : uniqueId(section.id, plannedIds);
        sectionAnchorIds.set(section, id);
        continue;
      }
      let cursor = section.bodyStart;
      let proseCount = 0;
      let firstId: string | null = null;
      const reserveProse = (from: number, to: number) => {
        if (!hasProseInRange(from, to)) return;
        proseCount += 1;
        const baseId =
          proseCount === 1 && !reservedLiftedIds.has(section.id)
            ? section.id
            : `${section.id}-notes`;
        const id = uniqueId(baseId, plannedIds);
        if (firstId === null) firstId = id;
      };
      for (const fence of sectionFences) {
        reserveProse(cursor, fence.start);
        for (const lifted of fence.blocks) {
          const id = plannedIds.has(lifted.id)
            ? uniqueId(lifted.id, plannedIds)
            : (plannedIds.add(lifted.id), lifted.id);
          if (firstId === null) firstId = id;
        }
        cursor = fence.end;
      }
      reserveProse(cursor, section.bodyEnd);
      sectionAnchorIds.set(section, firstId ?? section.id);
    }
  }

  // --- Heading anchors ----------------------------------------------------
  // GitHub de-duplicates repeated anchors with -1, -2 … in document order.
  const anchorTargets = new Map<string, string>();
  const anchorCounts = new Map<string, number>();
  for (const node of top) {
    if (node.type !== "heading") continue;
    const range = offsets(node);
    if (!range) continue;
    const baseAnchor = headingAnchor(plainText(node));
    const seen = anchorCounts.get(baseAnchor) ?? 0;
    anchorCounts.set(baseAnchor, seen + 1);
    const anchor = seen === 0 ? baseAnchor : `${baseAnchor}-${seen}`;
    let target = `spec://${options.specKey}`;
    if (node !== titleNode) {
      const owner =
        node.depth === 2
          ? (sectionByBodyStart.get(range.end) ?? null)
          : sectionAtMonotonic(range.start);
      if (owner) {
        const targetId = sectionAnchorIds.get(owner) ?? owner.id;
        target = `spec://${options.specKey}#${targetId}`;
      }
    }
    if (!anchorTargets.has(anchor)) anchorTargets.set(anchor, target);
  }

  // --- Links and images ---------------------------------------------------
  const edits: Edit[] = [];
  // Reference-style links are inlined: a definition may end up in another
  // block than its uses once the document is split.
  const definitions = new Map<string, { url: string; title?: string | null }>();
  walk(top, (node) => {
    if (
      node.type === "definition" &&
      node.identifier &&
      !isFootnote(node.identifier) &&
      node.url !== undefined &&
      !definitions.has(node.identifier)
    ) {
      definitions.set(node.identifier, { url: node.url, title: node.title });
    }
  });

  const rewriteLink = (url: string): string | null => {
    if (url.startsWith("#")) {
      const anchor = safeDecode(url.slice(1)).toLowerCase();
      const target = anchorTargets.get(anchor);
      if (target) return target;
      warnings.push(
        `文書内アンカー「${url}」に対応する見出しが見つからないため、リンクを元のまま残しました。`,
      );
      return null;
    }
    if (isExternalUrl(url)) return null;
    const hashIndex = url.indexOf("#");
    const path = hashIndex === -1 ? url : url.slice(0, hashIndex);
    const anchor = hashIndex === -1 ? "" : url.slice(hashIndex + 1);
    const key = linkMap.get(normalizeLinkPath(path));
    if (!key) {
      warnings.push(
        `相対リンク「${url}」は link_map にないため、元のまま残しました。取り込み先の spec_key を link_map で指定するか、取り込み後に spec:// へ書き換えてください。`,
      );
      return null;
    }
    if (anchor) {
      warnings.push(
        `リンク「${url}」を spec://${key} に書き換えました。リンク先のブロック ID が分からないため、アンカー「#${anchor}」は外しています。`,
      );
    }
    return `spec://${key}`;
  };

  const rewriteImage = (
    url: string,
    alt: string,
  ): { url: string; keepImage: boolean } => {
    if (url.startsWith(markdownAssetScheme)) {
      if (parseMarkdownAssetUrl(url)) return { url, keepImage: true };
      warnings.push(
        `画像「${url}」はアセットとして使えないファイル名または形式のため、通常のリンクに変えました（英数字始まりの PNG / JPEG / WebP / SVG、128 文字以内）。`,
      );
      return { url, keepImage: false };
    }
    if (isExternalUrl(url)) {
      warnings.push(
        `外部 URL の画像「${url}」は表示できないため、通常のリンクに変えました。必要なら画像を upload_spec_asset で登録し、asset: 形式で参照してください。`,
      );
      return { url, keepImage: false };
    }
    const filename = assetFilename(url);
    if (!filename) {
      warnings.push(
        `画像「${url}」は対応していないファイル名または形式のため、通常のリンクに変えました（英数字始まりの PNG / JPEG / WebP / SVG、128 文字以内）。`,
      );
      return { url, keepImage: false };
    }
    warnings.push(
      `画像「${url}」は未アップロードです。upload_spec_asset で「${filename}」として登録してください（参照は asset:${filename} に書き換えました）。`,
    );
    if (!alt.trim()) {
      warnings.push(
        `画像「${url}」に代替文がないため、ファイル名を代替文にしました。`,
      );
    }
    return { url: `${markdownAssetScheme}${filename}`, keepImage: true };
  };

  const linkTail = (node: AnyNode, range: { start: number; end: number }) => {
    const children = node.children ?? [];
    const lastChild = children[children.length - 1];
    return lastChild
      ? (offsets(lastChild)?.end ?? range.start + 1)
      : range.start + 1;
  };
  const imageMarkup = (
    url: string,
    alt: string,
    title: string | null | undefined,
    insideLink: boolean,
  ) => {
    const next = rewriteImage(url, alt);
    const label = linkLabel(alt.trim() || assetFilename(url) || "画像");
    // Links cannot nest: inside a link an image that cannot stay an image
    // keeps only its alt text.
    if (!next.keepImage && insideLink) return label;
    return `${next.keepImage ? "!" : ""}[${label}](${linkDestination(next.url, title)})`;
  };

  // Headings that become the page title or a block title lose their markup,
  // so `bodyNodes` (computed above) skips descending into them directly.
  walk(bodyNodes, (node, insideLink, insideCell) => {
    const range = offsets(node);
    if (!range) return;
    const replace = (start: number, markup: string) => {
      edits.push({
        start,
        end: range.end,
        text: insideCell
          ? markup.replaceAll("|", "&#124;").replaceAll("\n", "&#10;")
          : markup,
      });
    };
    switch (node.type) {
      case "link": {
        // Autolinks (`<https://…>`) have no bracket syntax and stay as written.
        if (node.url === undefined || text[range.start] !== "[") return;
        const next = rewriteLink(node.url);
        if (next === null) return;
        replace(
          linkTail(node, range),
          `](${linkDestination(next, node.title)})`,
        );
        return;
      }
      case "linkReference": {
        const definition = definitions.get(node.identifier ?? "");
        if (!definition || text[range.start] !== "[") return;
        const next = rewriteLink(definition.url) ?? definition.url;
        replace(
          linkTail(node, range),
          `](${linkDestination(next, definition.title)})`,
        );
        return;
      }
      case "image": {
        if (node.url === undefined) return;
        const alt = node.alt ?? "";
        if (parseMarkdownAssetUrl(node.url) && alt.trim()) return;
        replace(
          range.start,
          imageMarkup(node.url, alt, node.title, insideLink),
        );
        return;
      }
      case "imageReference": {
        const definition = definitions.get(node.identifier ?? "");
        if (!definition) return;
        replace(
          range.start,
          imageMarkup(
            definition.url,
            node.alt || node.label || "",
            definition.title,
            insideLink,
          ),
        );
        return;
      }
      case "definition":
        if (isFootnote(node.identifier ?? "")) return;
        edits.push({ ...range, text: "" });
        return;
      default:
        return;
    }
  });

  // --- Render -------------------------------------------------------------
  const pending = edits
    .filter(
      (edit) =>
        !titleRange ||
        edit.end <= titleRange.start ||
        edit.start >= titleRange.end,
    )
    .sort((a, b) => a.start - b.start);
  let editIndex = 0;
  const render = (start: number, end: number, skip: typeof titleRange) => {
    let out = "";
    let cursor = start;
    const emit = (to: number) => {
      if (to <= cursor) return;
      if (skip && skip.start >= cursor && skip.end <= to) {
        out += text.slice(cursor, skip.start) + text.slice(skip.end, to);
      } else {
        out += text.slice(cursor, to);
      }
      cursor = to;
    };
    while (editIndex < pending.length && pending[editIndex]!.start < start) {
      editIndex += 1;
    }
    while (editIndex < pending.length) {
      const edit = pending[editIndex]!;
      if (edit.start > end || (edit.start === end && edit.end > end)) break;
      editIndex += 1;
      if (edit.end > end) continue;
      emit(edit.start);
      out += edit.text;
      cursor = edit.end;
    }
    emit(end);
    return out.replace(/^\s*\n/, "").trimEnd();
  };

  const emittedIds = new Set<string>();
  const blocks: Record<string, unknown>[] = [];
  for (const section of sections) {
    const skip = section.id === introBlockId && hasIntro ? titleRange : null;
    const sectionFences = extractedFences.filter(
      (f) => f.start >= section.bodyStart && f.end <= section.bodyEnd,
    );
    if (sectionFences.length === 0) {
      const body = render(section.bodyStart, section.bodyEnd, skip);
      if (!body.trim()) {
        warnings.push(
          `見出し「${section.title}」の本文が空のため、「${emptyBodyPlaceholder}」を入れました。`,
        );
      }
      const id = reservedLiftedIds.has(section.id)
        ? uniqueId(`${section.id}-notes`, emittedIds)
        : uniqueId(section.id, emittedIds);
      blocks.push({
        id,
        type: "markdown",
        title: section.title,
        body: body.trim() ? body : emptyBodyPlaceholder,
      });
      continue;
    }

    let cursor = section.bodyStart;
    let proseCount = 0;
    const emitProse = (from: number, to: number) => {
      const chunk = render(from, to, skip);
      if (!chunk.trim()) return;
      proseCount += 1;
      const baseId =
        proseCount === 1 && !reservedLiftedIds.has(section.id)
          ? section.id
          : `${section.id}-notes`;
      blocks.push({
        id: uniqueId(baseId, emittedIds),
        type: "markdown",
        title: proseCount === 1 ? section.title : `${section.title}（補足）`,
        body: chunk,
      });
    };

    for (const fence of sectionFences) {
      emitProse(cursor, fence.start);
      for (const lifted of fence.blocks) {
        const id = emittedIds.has(lifted.id)
          ? uniqueId(lifted.id, emittedIds)
          : (emittedIds.add(lifted.id), lifted.id);
        if (id !== lifted.id) {
          warnings.push(
            `埋め込み jiku ブロック ID「#${lifted.id}」が重複しているため「#${id}」へリネームしました。`,
          );
        }
        blocks.push({ ...lifted, id });
      }
      cursor = fence.end;
    }
    emitProse(cursor, section.bodyEnd);
  }

  return finalizeSpecDocument(
    {
      ...buildPageMetadata(options, {
        title: headingTitle || options.specKey,
        type: "spec",
      }),
      blocks,
    },
    [...new Set(warnings)],
  );
}
