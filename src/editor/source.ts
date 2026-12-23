/**
 * Lossless source synchronization helpers for `@jiku-lang/jiku/editor`.
 * Replaces a single block inside standalone `.jiku` (preserving `//` comments) or
 * Markdown-embedded ` ```jiku ` fences (preserving all surrounding Markdown prose
 * and sibling fences byte-for-byte).
 */
import type { SpecBlock, SpecDocument } from "@jiku-lang/jiku/document";
import {
  extractEmbeddedJiku,
  formatBlockJiku,
  formatJikuBlockNode,
  formatJikuCore,
  hasEmbeddedJiku,
  isMarkdownFilePath,
  parseJikuCore,
  replaceMarkdownJikuFences,
  specDocumentToJikuAst,
  validateJikuInput,
  type JikuBlockNode,
  type JikuDiagnostic,
  type JikuValue,
} from "@jiku-lang/jiku/spec-blocks";
import { transferJikuComments } from "@jiku-lang/jiku/core";
import type { JikuPackRegistry } from "../specs/jiku/pack-registry";

export type ReplaceBlockSourceOptions = {
  filePath?: string;
  specKey?: string;
  registry?: JikuPackRegistry;
  baseDocument?: SpecDocument;
};

function shortenLocalRefsInValue(val: JikuValue, specKey: string): void {
  const prefix = `&${specKey}#`;
  switch (val.kind) {
    case "ref":
      if (val.value.startsWith(prefix)) {
        val.value = `&#${val.value.slice(prefix.length)}`;
      }
      return;
    case "list":
    case "tuple":
      for (const item of val.items) shortenLocalRefsInValue(item, specKey);
      return;
    case "object":
      for (const entry of val.entries) shortenLocalRefsInValue(entry.value, specKey);
      return;
    case "predicate":
      shortenLocalRefsInValue(val.value, specKey);
      return;
    default:
      return;
  }
}

function shortenLocalRefsInBlock(block: JikuBlockNode, specKey: string): void {
  const visitStmt = (stmt: JikuBlockNode["statements"][number]) => {
    if (stmt.kind === "property") shortenLocalRefsInValue(stmt.value, specKey);
    else if (stmt.kind === "edge") {
      if (stmt.attrs) shortenLocalRefsInValue(stmt.attrs, specKey);
    } else if (stmt.kind === "pipe_row") {
      for (const c of stmt.cells) shortenLocalRefsInValue(c, specKey);
      for (const o of stmt.outcomes ?? []) shortenLocalRefsInValue(o, specKey);
      if (stmt.attrs) shortenLocalRefsInValue(stmt.attrs, specKey);
    }
  };
  if (block.attrs) shortenLocalRefsInValue(block.attrs, specKey);
  for (const stmt of block.statements) visitStmt(stmt);
  for (const section of block.sections) {
    if (section.attrs) shortenLocalRefsInValue(section.attrs, specKey);
    for (const stmt of section.statements) visitStmt(stmt);
  }
}

/**
 * Wraps a standalone `SpecBlock` (e.g. from ADeT X or a JSON-backed service)
 * into a canonical standalone `.jiku` document so full 0-Token verification,
 * SHA-256 certificates, and CEGIS repairs run identically.
 */
export function synthesizeStandaloneSpecSource(
  block: SpecBlock,
  specKey = "BLOCK-EDIT",
  title?: string,
  registry?: JikuPackRegistry,
  siblingBlocks?: readonly SpecBlock[],
): string {
  const blocks: SpecBlock[] = siblingBlocks
    ? [
        ...siblingBlocks.filter((b) => b.id !== block.id),
        block,
      ]
    : [block];
  const doc: SpecDocument = {
    version: 1,
    spec_key: specKey,
    title: title ?? block.title,
    blocks,
  };
  return formatJikuCore(specDocumentToJikuAst(doc, registry));
}

/**
 * Parses a single canonical Jiku block snippet (e.g. `[[api_operation #id]] ...`)
 * into a validated `SpecBlock`, allowing raw-code fallback editing for any block type.
 */
export function parseEditableBlockFromText(
  blockSource: string,
  options?: { specKey?: string; title?: string; registry?: JikuPackRegistry },
): { block?: SpecBlock; diagnostics: JikuDiagnostic[] } {
  const trimmed = blockSource.trim();
  const hasHeader = /^\s*(?:\/\/[^\n]*\n)*\s*\[spec\s+/.test(trimmed);
  const full = hasHeader
    ? trimmed
    : `[spec ${options?.specKey ?? "BLOCK-EDIT"}] ${JSON.stringify(options?.title ?? "Block")}\nversion = 1\n\n${trimmed}\n`;
  const validated = validateJikuInput(full, {
    allowTbd: true,
    ...(options?.registry ? { registry: options.registry } : {}),
  });
  return {
    block: validated.document?.blocks[0],
    diagnostics: validated.diagnostics,
  };
}

/**
 * Replaces a single block (`#blockId`) inside `.jiku` or Markdown-embedded `.md` source:
 * - For `.jiku`: preserves `//` comments via `transferJikuComments` and emits canonical form.
 * - For `.md`: updates ONLY the fence containing `#blockId`, preserving surrounding
 *   Markdown prose, headings, frontmatter, and all other ` ```jiku ` fences untouched.
 */
export function replaceBlockInSource(
  source: string,
  blockId: string,
  nextBlock: SpecBlock,
  options?: ReplaceBlockSourceOptions,
): string {
  const isMd =
    (options?.filePath !== undefined && isMarkdownFilePath(options.filePath)) ||
    hasEmbeddedJiku(source);

  const validated = validateJikuInput(source, {
    allowTbd: true,
    ...(options?.filePath ? { filePath: options.filePath } : {}),
    ...(options?.specKey ? { specKey: options.specKey } : {}),
    ...(options?.registry ? { registry: options.registry } : {}),
  });

  const baseDoc = validated.document ?? options?.baseDocument;
  if (!baseDoc) {
    throw new Error(
      `Cannot replace block #${blockId}: source failed validation (${validated.diagnostics[0]?.message ?? "invalid source"})`,
    );
  }

  const idx = baseDoc.blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) {
    throw new Error(`Block #${blockId} not found in document ${baseDoc.spec_key}`);
  }

  const updatedBlocks = [...baseDoc.blocks];
  updatedBlocks[idx] = nextBlock;
  const updatedDoc: SpecDocument = {
    ...baseDoc,
    blocks: updatedBlocks,
  };

  if (!isMd) {
    const nextAst = specDocumentToJikuAst(updatedDoc, options?.registry);
    if (validated.ast) transferJikuComments(validated.ast, nextAst);
    return formatJikuCore(nextAst);
  }

  // Markdown-embedded mode: locate the exact fence owning #blockId and update ONLY that block.
  const extracted = extractEmbeddedJiku(source);
  if (!extracted.hasJiku) {
    return formatBlockJiku(nextBlock, { registry: options?.registry });
  }

  const nextAst = specDocumentToJikuAst(updatedDoc, options?.registry);
  const nextBlockNode = nextAst.blocks[idx];
  if (!nextBlockNode) return source;

  const hasExplicitHeader = validated.ast?.header !== undefined;
  if (!hasExplicitHeader) {
    shortenLocalRefsInBlock(nextBlockNode, updatedDoc.spec_key);
  }

  const replacements = extracted.fences.map((fence) => {
    const parsedFence = parseJikuCore(fence.rawBody);
    const blockIdxInFence = parsedFence.ast.blocks.findIndex((b) => b.id === blockId);
    if (blockIdxInFence < 0) {
      return fence.rawBody;
    }
    const oldNode = parsedFence.ast.blocks[blockIdxInFence]!;
    const mergedAst = {
      ...parsedFence.ast,
      blocks: parsedFence.ast.blocks.map((b, i) => (i === blockIdxInFence ? nextBlockNode : b)),
    };
    transferJikuComments(
      { header: parsedFence.ast.header, properties: parsedFence.ast.properties, blocks: [oldNode] },
      { header: mergedAst.header, properties: mergedAst.properties, blocks: [nextBlockNode] },
    );
    if (mergedAst.header || mergedAst.properties.length > 0) {
      return formatJikuCore(mergedAst).replace(/\n$/, "");
    }
    return mergedAst.blocks.map((b) => formatJikuBlockNode(b)).join("\n\n");
  });

  return replaceMarkdownJikuFences(source, extracted.fences, replacements);
}
