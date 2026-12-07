import * as v from "valibot";
import {
  documentSchema,
  formatSpecDocumentValidationError,
  type SpecDocument,
} from "./document";
import { availableBlocksHint } from "./block-outline";
import { blockIdFromHeading } from "./importers/markdown";
import { parseSpecMarkdown } from "./markdown-parser";
import type { DocStatus } from "./spec-metadata";
import { specKeyPattern } from "./spec-uri";

export type SpecBlockPatchOp =
  | {
      op: "upsert";
      block: Record<string, unknown>;
      after_block_id?: string | null;
      before_block_id?: string | null;
    }
  | {
      op: "remove";
      block_id: string;
    }
  | {
      op: "move";
      block_id: string;
      after_block_id?: string | null;
      before_block_id?: string | null;
    }
  | {
      op: "replace_text";
      block_id: string;
      old: string;
      new: string;
    }
  | {
      /** Splits a markdown block at its headings; the server moves the text. */
      op: "split";
      block_id: string;
      /** Heading depth to cut at (2-6). Default: the shallowest one in the body. */
      level?: number;
      /** Heading text -> id of the block created for it. */
      ids?: Readonly<Record<string, string>>;
      /**
       * Cuts where the body has no headings: each entry starts a new block at
       * the line that begins with `before`. Not combined with level / ids.
       */
      at?: readonly { before: string; id: string; title: string }[];
    };

export type SpecPagePatch = {
  title?: string;
  description?: string | null;
  /** BCP 47 language tag of the page text; null removes it. */
  lang?: string | null;
  type?: string;
  group_key?: string | null;
  parent_key?: string | null;
  sort_order?: number;
  doc_status?: DocStatus | null;
  source_commit?: string | null;
  block_ops?: readonly SpecBlockPatchOp[];
};

export type SpecBlockPatchChange =
  | { op: "upsert"; block_id: string; action: "added" | "replaced" }
  | { op: "remove"; block_id: string }
  | { op: "move"; block_id: string }
  | {
      op: "replace_text";
      block_id: string;
      /** Text just before the replacement, with a leading "…" when cut. */
      before: string;
      /** The new text; when long, its start and end with "…" in between. */
      replacement: string;
      /** Text just after the replacement, with a trailing "…" when cut. */
      after: string;
      replacement_length: number;
      replacement_truncated?: true;
    }
  | {
      op: "split";
      block_id: string;
      created: { block_id: string; title: string }[];
    };

/** What a patch changed on one page: touched metadata keys and one entry per block op. */
export type SpecPatchChanges = {
  metadata?: string[];
  blocks?: SpecBlockPatchChange[];
};

const patchMetadataKeys = [
  "title",
  "description",
  "lang",
  "type",
  "group_key",
  "parent_key",
  "sort_order",
  "doc_status",
  "source_commit",
] as const satisfies readonly (keyof SpecPagePatch)[];

const EXCERPT_CONTEXT_LENGTH = 40;
const EXCERPT_REPLACEMENT_EDGE_LENGTH = 60;

// Kept as separate fields so a reader can tell the new text from its surroundings,
// and long replacements keep their end, which is where trailing newlines and
// punctuation go wrong.
function replacementExcerpt(text: string, index: number, replacement: string) {
  const start = Math.max(0, index - EXCERPT_CONTEXT_LENGTH);
  const afterStart = index + replacement.length;
  const end = Math.min(text.length, afterStart + EXCERPT_CONTEXT_LENGTH);
  const truncated = replacement.length > EXCERPT_REPLACEMENT_EDGE_LENGTH * 2;
  return {
    before: `${start > 0 ? "…" : ""}${text.slice(start, index)}`,
    replacement: truncated
      ? `${replacement.slice(0, EXCERPT_REPLACEMENT_EDGE_LENGTH)}…${replacement.slice(-EXCERPT_REPLACEMENT_EDGE_LENGTH)}`
      : replacement,
    after: `${text.slice(afterStart, end)}${end < text.length ? "…" : ""}`,
    replacement_length: replacement.length,
    ...(truncated ? { replacement_truncated: true as const } : {}),
  };
}

export class SpecPatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpecPatchError";
  }
}

function findBlockIndexById(
  blocks: readonly unknown[],
  targetId: string,
): number {
  return blocks.findIndex(
    (b) =>
      b !== null &&
      typeof b === "object" &&
      (b as { id?: unknown }).id === targetId,
  );
}

function resolveInsertionIndex(
  blocks: readonly unknown[],
  afterBlockId: string | null | undefined,
  beforeBlockId: string | null | undefined,
  defaultIndex: number,
  label: string,
  // The page as it was before the op took its own block out, for the hint.
  pageBlocks: readonly unknown[] = blocks,
): number {
  if (afterBlockId !== undefined && beforeBlockId !== undefined) {
    throw new SpecPatchError(
      `${label}: after_block_id と before_block_id は同時に指定できません。`,
    );
  }
  if (afterBlockId !== undefined) {
    if (afterBlockId === null) return 0;
    const idx = findBlockIndexById(blocks, afterBlockId);
    if (idx === -1) {
      throw new SpecPatchError(
        `${label}: after_block_id "${afterBlockId}" がページ内に見つかりません。${availableBlocksHint(pageBlocks)}`,
      );
    }
    return idx + 1;
  }
  if (beforeBlockId !== undefined) {
    if (beforeBlockId === null) return blocks.length;
    const idx = findBlockIndexById(blocks, beforeBlockId);
    if (idx === -1) {
      throw new SpecPatchError(
        `${label}: before_block_id "${beforeBlockId}" がページ内に見つかりません。${availableBlocksHint(pageBlocks)}`,
      );
    }
    return idx;
  }
  return defaultIndex;
}

function countOccurrences(text: string, search: string): number {
  let count = 0;
  for (
    let index = text.indexOf(search);
    index !== -1;
    index = text.indexOf(search, index + 1)
  )
    count++;
  return count;
}

// Visits every string value in a block except ids at any depth and the block's own type:
// ids are reference targets and type selects the block schema, so both change only through upsert.
function mapBlockStrings(
  value: unknown,
  map: (text: string) => string,
  top = true,
): unknown {
  if (typeof value === "string") return map(value);
  if (Array.isArray(value))
    return value.map((item) => mapBlockStrings(item, map, false));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        key === "id" || (top && key === "type")
          ? item
          : mapBlockStrings(item, map, false),
      ]),
    );
  return value;
}

/**
 * How many times `text` occurs in the string values replace_text can edit
 * (everything except ids and the block's own type), compared exactly.
 */
export function countBlockTextOccurrences(block: unknown, text: string) {
  if (!text) return 0;
  let count = 0;
  mapBlockStrings(block, (value) => {
    count += countOccurrences(value, text);
    return value;
  });
  return count;
}

export function hasSpecPatchChanges(patch: SpecPagePatch): boolean {
  return (
    patch.title !== undefined ||
    patch.description !== undefined ||
    patch.lang !== undefined ||
    patch.type !== undefined ||
    patch.group_key !== undefined ||
    patch.parent_key !== undefined ||
    patch.sort_order !== undefined ||
    patch.doc_status !== undefined ||
    patch.source_commit !== undefined ||
    (patch.block_ops !== undefined && patch.block_ops.length > 0)
  );
}

const maxSplitTitleLength = 200;

function blockIdOf(block: unknown): string | null {
  return block &&
    typeof block === "object" &&
    "id" in block &&
    typeof block.id === "string"
    ? block.id
    : null;
}

type MarkdownNode = {
  type: string;
  depth?: number;
  value?: string;
  alt?: string | null;
  children?: MarkdownNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
};

function headingText(node: MarkdownNode): string {
  if (typeof node.value === "string") return node.value;
  if (node.type === "image") return node.alt ?? "";
  return (node.children ?? []).map(headingText).join("");
}

// Only heading lines and the blank lines around them are dropped; spaces on
// content lines stay as written.
function trimSection(text: string): string {
  return text.replace(/^(?:[ \t]*\r?\n)+/, "").replace(/(?:\r?\n[ \t]*)+$/, "");
}

/**
 * Cuts a markdown block at its top-level headings of one depth. The original
 * block keeps its id and the text before the first heading; every heading
 * becomes a new block. Throws instead of producing an empty block.
 */
function splitMarkdownBlock(
  specKey: string,
  block: unknown,
  op: Extract<SpecBlockPatchOp, { op: "split" }>,
  usedIds: Set<string>,
): {
  kept: Record<string, unknown>;
  created: { id: string; type: "markdown"; title: string; body: string }[];
} {
  const label = `${specKey} (split ${op.block_id})`;
  if (
    !block ||
    typeof block !== "object" ||
    !("type" in block) ||
    block.type !== "markdown" ||
    !("body" in block) ||
    typeof block.body !== "string"
  ) {
    throw new SpecPatchError(
      `${label}: split は markdown ブロックにだけ使えます。`,
    );
  }
  if (
    op.level !== undefined &&
    (!Number.isInteger(op.level) || op.level < 2 || op.level > 6)
  ) {
    throw new SpecPatchError(`${label}: level は 2〜6 で指定してください。`);
  }
  const body = block.body;
  if (op.at !== undefined) {
    if (op.level !== undefined || op.ids !== undefined) {
      throw new SpecPatchError(
        `${label}: at は level・ids と同時に指定できません。`,
      );
    }
    return splitMarkdownBlockAt(label, block, body, op.at, usedIds);
  }
  const nodes = parseSpecMarkdown(body).children as MarkdownNode[];
  // Blocks render separately, so a reference definition would stop resolving
  // for the uses that land in another block.
  if (nodes.some((node) => node.type === "definition")) {
    throw new SpecPatchError(
      `${label}: 本文に参照式リンクや脚注の定義（[名前]: URL の行）があるため分割できません。分割すると、定義と別のブロックになったリンクが解決できなくなります。インラインのリンクに直してから分割してください。`,
    );
  }
  const headings = nodes.filter(
    (node) => node.type === "heading" && (node.depth ?? 0) >= 2,
  );
  const level =
    op.level ?? Math.min(...headings.map((node) => node.depth ?? 6));
  const cuts = headings.flatMap((node) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    return node.depth === level && start !== undefined && end !== undefined
      ? [
          {
            start,
            end,
            title: headingText(node)
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, maxSplitTitleLength),
          },
        ]
      : [];
  });
  if (cuts.length === 0) {
    throw new SpecPatchError(
      `${label}: ${op.level === undefined ? "" : `深さ ${op.level} の`}見出しが本文にありません。`,
    );
  }
  const intro = trimSection(body.slice(0, cuts[0]?.start));
  if (!intro) {
    throw new SpecPatchError(
      `${label}: 最初の見出しより前に本文がないため、元のブロックが空になります。見出しの前に概要を書くか、upsert で構成を変えてください。`,
    );
  }

  // A Map, so headings such as "constructor" are not looked up on Object.prototype.
  const ids = new Map(Object.entries(op.ids ?? {}));
  const titles = new Set(cuts.map((cut) => cut.title));
  const unknown = [...ids.keys()].filter((title) => !titles.has(title));
  if (unknown.length) {
    throw new SpecPatchError(
      `${label}: ids に本文にない見出しがあります（${unknown.join("、")}）。本文の見出し: ${[...titles].join("、")}`,
    );
  }
  const used = new Set(usedIds);
  let fallback = 0;
  const created = cuts.map((cut, index) => {
    if (!cut.title) {
      throw new SpecPatchError(`${label}: 文言のない見出しがあります。`);
    }
    const sectionBody = trimSection(
      body.slice(cut.end, cuts[index + 1]?.start ?? body.length),
    );
    if (!sectionBody) {
      throw new SpecPatchError(
        `${label}: 見出し「${cut.title}」の本文が空です。`,
      );
    }
    let id: string;
    const requested = ids.get(cut.title);
    if (requested !== undefined) {
      if (!specKeyPattern.test(requested)) {
        throw new SpecPatchError(
          `${label}: ids の値「${requested}」はブロック ID として使えません（英字始まりの英数字・ハイフン・下線）。`,
        );
      }
      if (used.has(requested)) {
        throw new SpecPatchError(
          `${label}: ブロック ID「${requested}」はすでに使われています。`,
        );
      }
      id = requested;
    } else {
      const slug = blockIdFromHeading(cut.title);
      if (!slug) fallback += 1;
      const candidate = slug ?? `${op.block_id}-${fallback}`;
      id = candidate;
      for (let suffix = 2; used.has(id); suffix += 1) {
        id = `${candidate}-${suffix}`;
      }
    }
    used.add(id);
    return {
      id,
      type: "markdown" as const,
      title: cut.title,
      body: sectionBody,
    };
  });
  return { kept: { ...block, body: intro }, created };
}

/**
 * Cuts a markdown block at given lines, for bodies without headings. Nothing
 * but the blank lines around each cut changes.
 */
function splitMarkdownBlockAt(
  label: string,
  block: Record<string, unknown>,
  body: string,
  at: readonly { before: string; id: string; title: string }[],
  usedIds: Set<string>,
) {
  if (at.length === 0) {
    throw new SpecPatchError(`${label}: at に分ける位置がありません。`);
  }
  const nodes = parseSpecMarkdown(body).children as MarkdownNode[];
  if (nodes.some((node) => node.type === "definition")) {
    throw new SpecPatchError(
      `${label}: 本文に参照式リンクや脚注の定義（[名前]: URL の行）があるため分割できません。分割すると、定義と別のブロックになったリンクが解決できなくなります。インラインのリンクに直してから分割してください。`,
    );
  }
  // Code blocks at any depth: a fence inside a list item or a quote must not
  // be cut either.
  const fences: { start: number; end: number }[] = [];
  const collectFences = (node: MarkdownNode) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (node.type === "code" && start !== undefined && end !== undefined) {
      fences.push({ start, end });
    }
    for (const child of node.children ?? []) collectFences(child);
  };
  for (const node of nodes) collectFences(node);
  const used = new Set(usedIds);
  const cuts = at.map((entry, index) => {
    const where = `${label}: at[${index}]`;
    if (!entry.before) {
      throw new SpecPatchError(`${where} の before が空です。`);
    }
    const start = body.indexOf(entry.before);
    if (start === -1) {
      throw new SpecPatchError(
        `${where} の before に一致する文字列が本文に見つかりません。空白・改行を含めて完全に一致する文字列を指定してください。`,
      );
    }
    if (body.indexOf(entry.before, start + 1) !== -1) {
      throw new SpecPatchError(
        `${where} の before が本文の複数箇所に一致します。1 箇所だけに一致するよう、前後の文字を含めて指定してください。`,
      );
    }
    if (start > 0 && body[start - 1] !== "\n") {
      throw new SpecPatchError(
        `${where} の before は行の先頭から始めてください（行の途中では分けられません）。`,
      );
    }
    if (fences.some((fence) => start > fence.start && start < fence.end)) {
      throw new SpecPatchError(
        `${where} の位置はコードブロックの中です。コードブロックの途中では分けられません。`,
      );
    }
    const title = entry.title.replace(/\s+/g, " ").trim();
    if (!title) {
      throw new SpecPatchError(`${where} の title が空です。`);
    }
    if (title.length > maxSplitTitleLength) {
      throw new SpecPatchError(
        `${where} の title は ${maxSplitTitleLength} 文字以内で指定してください。`,
      );
    }
    if (!specKeyPattern.test(entry.id)) {
      throw new SpecPatchError(
        `${where} の id「${entry.id}」はブロック ID として使えません（英字始まりの英数字・ハイフン・下線）。`,
      );
    }
    if (used.has(entry.id)) {
      throw new SpecPatchError(
        `${where}: ブロック ID「${entry.id}」はすでに使われています。`,
      );
    }
    used.add(entry.id);
    return { start, id: entry.id, title };
  });
  for (const [index, cut] of cuts.entries()) {
    const previous = cuts[index - 1];
    if (previous && cut.start <= previous.start) {
      throw new SpecPatchError(
        `${label}: at は本文に現れる順に並べてください（at[${index}] が at[${index - 1}] より前にあります）。`,
      );
    }
  }
  const intro = trimSection(body.slice(0, cuts[0]?.start));
  if (!intro) {
    throw new SpecPatchError(
      `${label}: 最初の位置より前に本文がないため、元のブロックが空になります。`,
    );
  }
  const created = cuts.map((cut, index) => {
    const sectionBody = trimSection(
      body.slice(cut.start, cuts[index + 1]?.start),
    );
    // Only when `before` matched blank lines.
    if (!sectionBody) {
      throw new SpecPatchError(
        `${label}: at[${index}] から始まる部分の本文が空です。before には本文のある行を指定してください。`,
      );
    }
    return {
      id: cut.id,
      type: "markdown" as const,
      title: cut.title,
      body: sectionBody,
    };
  });
  return { kept: { ...block, body: intro }, created };
}

export function applySpecPatch(
  current: SpecDocument,
  patch: SpecPagePatch,
): SpecDocument {
  return applySpecPatchWithChanges(current, patch).document;
}

export function applySpecPatchWithChanges(
  current: SpecDocument,
  patch: SpecPagePatch,
): { document: SpecDocument; changes: SpecPatchChanges } {
  const metadata = patchMetadataKeys.filter((key) => patch[key] !== undefined);
  const blockChanges: SpecBlockPatchChange[] = [];
  if (!hasSpecPatchChanges(patch)) {
    throw new SpecPatchError(
      `${current.spec_key}: メタデータまたは block_ops の変更を 1 つ以上指定してください。`,
    );
  }

  const next: Record<string, unknown> = structuredClone(current);
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.description !== undefined) {
    if (patch.description === null) {
      delete next.description;
    } else {
      next.description = patch.description;
    }
  }
  if (patch.lang !== undefined) {
    if (patch.lang === null) delete next.lang;
    else next.lang = patch.lang;
  }
  if (patch.type !== undefined) next.type = patch.type;
  if (patch.group_key !== undefined) next.group_key = patch.group_key;
  if (patch.parent_key !== undefined) next.parent_key = patch.parent_key;
  if (patch.sort_order !== undefined) next.sort_order = patch.sort_order;
  if (patch.doc_status !== undefined) next.doc_status = patch.doc_status;
  if (patch.source_commit !== undefined)
    next.source_commit = patch.source_commit;

  const blocks: unknown[] = Array.isArray(next.blocks) ? next.blocks : [];

  for (const op of patch.block_ops ?? []) {
    const pageBlocks = [...blocks];
    switch (op.op) {
      case "upsert": {
        const block = structuredClone(op.block);
        const blockId = typeof block.id === "string" ? block.id.trim() : "";
        if (!blockId) {
          throw new SpecPatchError(
            `${current.spec_key}: upsert するブロックには文字列の id が必要です。`,
          );
        }
        block.id = blockId;
        const existingIdx = findBlockIndexById(blocks, blockId);
        const hasExplicitPos =
          op.after_block_id !== undefined || op.before_block_id !== undefined;
        blockChanges.push({
          op: "upsert",
          block_id: blockId,
          action: existingIdx === -1 ? "added" : "replaced",
        });
        if (existingIdx !== -1 && !hasExplicitPos) {
          blocks[existingIdx] = block;
        } else {
          if (existingIdx !== -1) {
            if (
              op.after_block_id === blockId ||
              op.before_block_id === blockId
            ) {
              throw new SpecPatchError(
                `${current.spec_key}: ブロック "${blockId}" 自身を基準位置に指定できません。`,
              );
            }
            blocks.splice(existingIdx, 1);
          }
          const insertIdx = resolveInsertionIndex(
            blocks,
            op.after_block_id,
            op.before_block_id,
            blocks.length,
            `${current.spec_key} (upsert ${blockId})`,
            pageBlocks,
          );
          blocks.splice(insertIdx, 0, block);
        }
        break;
      }
      case "remove": {
        const idx = findBlockIndexById(blocks, op.block_id);
        if (idx === -1) {
          throw new SpecPatchError(
            `${current.spec_key}: 削除対象のブロック "${op.block_id}" が見つかりません。${availableBlocksHint(blocks)}`,
          );
        }
        blocks.splice(idx, 1);
        blockChanges.push({ op: "remove", block_id: op.block_id });
        break;
      }
      case "move": {
        if (
          op.after_block_id === undefined &&
          op.before_block_id === undefined
        ) {
          throw new SpecPatchError(
            `${current.spec_key} (move ${op.block_id}): after_block_id または before_block_id を指定してください。`,
          );
        }
        if (
          op.after_block_id === op.block_id ||
          op.before_block_id === op.block_id
        ) {
          throw new SpecPatchError(
            `${current.spec_key}: ブロック "${op.block_id}" 自身を移動基準に指定できません。`,
          );
        }
        const idx = findBlockIndexById(blocks, op.block_id);
        if (idx === -1) {
          throw new SpecPatchError(
            `${current.spec_key}: 移動対象のブロック "${op.block_id}" が見つかりません。${availableBlocksHint(blocks)}`,
          );
        }
        const [moved] = blocks.splice(idx, 1);
        if (!moved) break;
        const insertIdx = resolveInsertionIndex(
          blocks,
          op.after_block_id,
          op.before_block_id,
          blocks.length,
          `${current.spec_key} (move ${op.block_id})`,
          pageBlocks,
        );
        blocks.splice(insertIdx, 0, moved);
        blockChanges.push({ op: "move", block_id: op.block_id });
        break;
      }
      case "replace_text": {
        const label = `${current.spec_key} (replace_text ${op.block_id})`;
        if (!op.old) {
          throw new SpecPatchError(
            `${label}: old には空でない文字列を指定してください。`,
          );
        }
        if (op.old === op.new) {
          throw new SpecPatchError(`${label}: old と new が同じです。`);
        }
        const idx = findBlockIndexById(blocks, op.block_id);
        if (idx === -1) {
          throw new SpecPatchError(
            `${current.spec_key}: 置換対象のブロック "${op.block_id}" が見つかりません。${availableBlocksHint(blocks)}`,
          );
        }
        let matches = 0;
        mapBlockStrings(blocks[idx], (text) => {
          matches += countOccurrences(text, op.old);
          return text;
        });
        if (matches === 0) {
          throw new SpecPatchError(
            `${label}: old に一致する文字列がブロック内に見つかりません。get_branch で現在の本文を確認し、空白・改行を含めて完全に一致する文字列を指定してください（Jiku のエスケープ表記ではなく、取得した JSON の文字列値と照合します。id・ブロックの type・オブジェクトのキーは対象外のため、それらの変更には upsert を使用してください）。`,
          );
        }
        if (matches > 1) {
          throw new SpecPatchError(
            `${label}: old がブロック内の ${matches} 箇所に一致します。前後の文字を含めて 1 箇所だけに一致する文字列を指定してください（同じ値が複数の項目にあり絞り込めない場合は upsert でブロックを置き換えてください）。`,
          );
        }
        let excerpt = replacementExcerpt("", 0, "");
        blocks[idx] = mapBlockStrings(blocks[idx], (text) => {
          const at = text.indexOf(op.old);
          if (at === -1) return text;
          const replaced = text.replace(op.old, () => op.new);
          excerpt = replacementExcerpt(replaced, at, op.new);
          return replaced;
        });
        blockChanges.push({
          op: "replace_text",
          block_id: op.block_id,
          ...excerpt,
        });
        break;
      }
      case "split": {
        const idx = findBlockIndexById(blocks, op.block_id);
        if (idx === -1) {
          throw new SpecPatchError(
            `${current.spec_key}: 分割対象のブロック "${op.block_id}" が見つかりません。${availableBlocksHint(blocks)}`,
          );
        }
        const { kept, created } = splitMarkdownBlock(
          current.spec_key,
          blocks[idx],
          op,
          new Set(blocks.flatMap((block) => blockIdOf(block) ?? [])),
        );
        blocks.splice(idx, 1, kept, ...created);
        blockChanges.push({
          op: "split",
          block_id: op.block_id,
          created: created.map((block) => ({
            block_id: block.id,
            title: block.title,
          })),
        });
        break;
      }
    }
  }

  if (blocks.length < 1) {
    throw new SpecPatchError(
      `${current.spec_key}: ページには最低 1 つのブロックが必要です。`,
    );
  }

  next.blocks = blocks;
  const parsed = v.safeParse(documentSchema, next);
  if (!parsed.success) {
    throw new SpecPatchError(
      `${current.spec_key}: ${formatSpecDocumentValidationError(parsed.issues, next)}`,
    );
  }
  return {
    document: parsed.output,
    changes: {
      ...(metadata.length > 0 ? { metadata } : {}),
      ...(blockChanges.length > 0 ? { blocks: blockChanges } : {}),
    },
  };
}
