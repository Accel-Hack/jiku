import * as v from "valibot";
import {
  type Block,
  type SpecBlock,
  describeSpecDocumentValidationIssues,
  documentSchema,
  maxSpecJikuLength,
  type PageMetadataKey,
  pageMetadataFields,
  pageMetadataKeys,
  type SpecDocument,
  specDocumentVersion,
} from "../document";
import { blockManifestByType } from "../block-manifest";
import { specKeyPattern } from "../spec-uri";
import { jikuBlockToJs, blockToJikuNode } from "./blocks/generic";
import {
  type JikuBlockDefinition,
  type JikuPackRegistry,
  validatePackBlock,
} from "./pack-registry";
import {
  type JikuRefItem,
  type JikuTbdItem,
  addConvertError,
  applyEntriesAndProperties,
  createConvertContext,
  encodeString,
  encodeSymbolOrString,
  prop,
  recordSpan,
} from "./blocks/shared";
import {
  type JikuOrderedPropertyClassifier,
  type JikuSemanticDiff,
  type MarkdownJikuFence,
  type MarkdownSourceMap,
  diffJikuAst,
  extractEmbeddedJiku,
  formatJikuBlockNode,
  formatJikuCore,
  isMarkdownFilePath,
  parseJikuCore,
  remapJikuAstFromMarkdown,
  remapSpanFromMarkdown,
  replaceMarkdownJikuFences,
  transferJikuComments,
} from "../../core";
import type {
  JikuBlockNode,
  JikuDiagnostic,
  JikuDocumentAst,
  JikuPropertyStatement,
  JikuSpan,
  JikuStatement,
  JikuValue,
} from "../../core/types";

export const JIKU_FORMAT_VERSION = specDocumentVersion;
export const JIKU_FILE_EXTENSION = ".jiku";
export const JIKU_MEDIA_TYPE = "text/vnd.jiku";

export type JikuValidationResult = {
  valid: boolean;
  document?: SpecDocument;
  ast: JikuDocumentAst;
  diagnostics: JikuDiagnostic[];
  tbdItems: JikuTbdItem[];
  references: JikuRefItem[];
  spanMap?: ReadonlyMap<string, JikuSpan>;
};

export type ValidateSpecJikuOptions = {
  allowTbd?: boolean;
  /** Allows headerless Jiku input (used when validating fenced blocks embedded in Markdown). */
  allowMissingHeader?: boolean;
  /** Fallback `spec_key` when `allowMissingHeader` is true and no `[spec ...]` header is present. */
  implicitSpecKey?: string;
  /** Fallback `title` when `allowMissingHeader` is true and no `[spec ...]` header is present. */
  implicitTitle?: string;
  /** Optional `JikuPackRegistry` providing first-class custom block definitions. */
  registry?: JikuPackRegistry;
};

export type MarkdownJikuOptions = {
  allowTbd?: boolean;
  filePath?: string;
  specKey?: string;
  title?: string;
  registry?: JikuPackRegistry;
};

export type FormatSpecJikuOptions = {
  registry?: JikuPackRegistry;
};

/** Derives a valid `spec_key` from a file path (e.g. `docs/shipping-rules.md` -> `shipping-rules`). */
export function deriveSpecKeyFromPath(filePath?: string): string {
  if (!filePath) return "SPEC-DOC";
  const base = filePath.split(/[/\\]/).pop() ?? "";
  const stem = base.replace(/\.(?:md|markdown|jiku)$/i, "");
  const cleaned = stem
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  // Keep the established ASCII keys. Non-ASCII stems used to collapse to
  // the same key. Hash only the stem so moving a file preserves its identity.
  if (/[^\x00-\x7F]/.test(stem)) {
    let hash = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(stem)) {
      hash = Math.imul(hash ^ byte, 0x01000193);
    }
    return `DOC-${(hash >>> 0).toString(16).padStart(8, "0")}`;
  }
  if (!cleaned) return "SPEC-DOC";
  const candidate = /^[A-Za-z]/.test(cleaned) ? cleaned : `S-${cleaned}`;
  return specKeyPattern.test(candidate) ? candidate : "SPEC-DOC";
}

function lookupNearestSpan(
  spanMap: ReadonlyMap<string, JikuSpan>,
  dotPath: string,
): JikuSpan | undefined {
  let cursor = dotPath;
  while (cursor.length > 0) {
    const found = spanMap.get(cursor);
    if (found) return found;
    const lastDot = cursor.lastIndexOf(".");
    if (lastDot < 0) break;
    cursor = cursor.slice(0, lastDot);
  }
  return spanMap.get("document");
}

export function formatJikuDiagnostic(d: JikuDiagnostic): string {
  const loc = d.span ? `${d.span.start.line}行目${d.span.start.col}列目: ` : "";
  const prefix = d.path ? `${d.path}: ` : "";
  return `${loc}${prefix}${d.message}`;
}

export function validateSpecJiku(
  source: string,
  options?: ValidateSpecJikuOptions,
): JikuValidationResult {
  if (source.length > maxSpecJikuLength) {
    const diag: JikuDiagnostic = {
      code: "JIKU_MAX_LENGTH",
      severity: "error",
      message: "Jiku が 100 万文字を超えています。",
      path: "document",
    };
    return {
      valid: false,
      ast: { properties: [], blocks: [] },
      diagnostics: [diag],
      tbdItems: [],
      references: [],
    };
  }

  const parsed = parseJikuCore(source);
  const ctx = createConvertContext(options?.allowTbd ?? false);
  ctx.diagnostics.push(...parsed.diagnostics);

  // Reserve the array built from block declarations before applying page properties.
  const rawDoc: Record<string, unknown> = { blocks: [] };
  recordSpan(ctx, "document", parsed.ast.header?.span ?? parsed.ast.span);

  if (!parsed.ast.header) {
    if (options?.allowMissingHeader) {
      const implicitKey = options.implicitSpecKey ?? "SPEC-DOC";
      rawDoc.spec_key = implicitKey;
      rawDoc.title = options.implicitTitle ?? implicitKey;
      recordSpan(ctx, "spec_key", parsed.ast.span);
      recordSpan(ctx, "title", parsed.ast.span);
      applyEntriesAndProperties(
        rawDoc,
        undefined,
        parsed.ast.properties,
        ctx,
        "",
      );
    } else {
      addConvertError(
        ctx,
        "JIKU_MISSING_HEADER",
        'ファイル先頭に文書ヘッダ（例: [spec REV-001] "タイトル"）を指定してください。',
        "document",
        parsed.ast.span,
      );
    }
  } else {
    rawDoc.spec_key = parsed.ast.header.specKey;
    rawDoc.title = parsed.ast.header.title;
    recordSpan(ctx, "spec_key", parsed.ast.header.span);
    recordSpan(ctx, "title", parsed.ast.header.span);
    applyEntriesAndProperties(
      rawDoc,
      parsed.ast.header.attrs,
      parsed.ast.properties,
      ctx,
      "",
    );
  }

  if (typeof rawDoc.spec_key === "string" && rawDoc.spec_key.length > 0) {
    ctx.currentSpecKey = rawDoc.spec_key;
  }

  if (rawDoc.version === undefined) {
    rawDoc.version = JIKU_FORMAT_VERSION;
  }

  const registry = options?.registry;
  const rawBlocks = parsed.ast.blocks.map((block, index) =>
    jikuBlockToJs(block, ctx, index, registry),
  );
  rawDoc.blocks = rawBlocks;

  // Stop before Valibot if syntax or structural conversion already produced errors.
  const hasPreErrors = ctx.diagnostics.some((d) => d.severity === "error");
  if (hasPreErrors) {
    return {
      valid: false,
      ast: parsed.ast,
      diagnostics: ctx.diagnostics,
      tbdItems: ctx.tbdItems,
      references: ctx.references,
      spanMap: ctx.spanMap,
    };
  }

  const hasCustomPackBlocks =
    registry !== undefined &&
    rawBlocks.some((blk) => {
      const t = typeof blk.type === "string" ? blk.type : "";
      return registry.has(t) && !blockManifestByType.has(t as Block["type"]);
    });

  if (!hasCustomPackBlocks) {
    const schemaResult = v.safeParse(documentSchema, rawDoc);
    if (!schemaResult.success) {
      const described = describeSpecDocumentValidationIssues(
        schemaResult.issues,
        rawDoc,
      );
      for (const item of described.entries) {
        const span = lookupNearestSpan(ctx.spanMap, item.path);
        ctx.diagnostics.push({
          code: "JIKU_SCHEMA_INVALID",
          severity: "error",
          message: item.message,
          path: item.path,
          ...(span ? { span } : {}),
        });
      }
      if (described.hintLine) {
        ctx.diagnostics.push({
          code: "JIKU_SCHEMA_HINT",
          severity: "info",
          message: described.hintLine,
        });
      }
      return {
        valid: false,
        ast: parsed.ast,
        diagnostics: ctx.diagnostics,
        tbdItems: ctx.tbdItems,
        references: ctx.references,
        spanMap: ctx.spanMap,
      };
    }

    if (registry) {
      const specKey = schemaResult.output.spec_key;
      for (let i = 0; i < schemaResult.output.blocks.length; i += 1) {
        const blk = schemaResult.output.blocks[i]!;
        const def = registry.get(blk.type);
        if (def?.validate) {
          const packRes = validatePackBlock(
            def,
            blk as Record<string, unknown>,
            {
              specKey,
              blockIndex: i,
              basePath: `blocks.${i}`,
              spanMap: ctx.spanMap,
            },
          );
          ctx.diagnostics.push(...packRes.diagnostics);
        }
      }
      if (ctx.diagnostics.some((d) => d.severity === "error")) {
        return {
          valid: false,
          ast: parsed.ast,
          diagnostics: ctx.diagnostics,
          tbdItems: ctx.tbdItems,
          references: ctx.references,
          spanMap: ctx.spanMap,
        };
      }
    }

    return {
      valid: true,
      document: schemaResult.output,
      ast: parsed.ast,
      diagnostics: ctx.diagnostics,
      tbdItems: ctx.tbdItems,
      references: ctx.references,
      spanMap: ctx.spanMap,
    };
  }

  // Mixed or custom-pack-only document: validate built-in blocks & page metadata via
  // documentSchema and custom pack blocks via their registered JikuBlockDefinition.
  const builtInEntries: Array<{ index: number; block: Record<string, unknown> }> = [];
  const packEntries: Array<{
    index: number;
    block: Record<string, unknown>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    def: JikuBlockDefinition<any>;
  }> = [];

  const seenIds = new Set<string>();
  for (let i = 0; i < rawBlocks.length; i += 1) {
    const blk = rawBlocks[i]!;
    const id = typeof blk.id === "string" ? blk.id : "";
    if (id) {
      if (seenIds.has(id)) {
        const path = `blocks.${i}`;
        ctx.diagnostics.push({
          code: "JIKU_SCHEMA_INVALID",
          severity: "error",
          message: "ブロック ID が重複しています。",
          path,
          ...(lookupNearestSpan(ctx.spanMap, path)
            ? { span: lookupNearestSpan(ctx.spanMap, path) }
            : {}),
        });
      } else {
        seenIds.add(id);
      }
    }
    const typeName = typeof blk.type === "string" ? blk.type : "";
    const def = registry?.get(typeName);
    if (def && !blockManifestByType.has(typeName as Block["type"])) {
      packEntries.push({ index: i, block: blk, def });
    } else {
      builtInEntries.push({ index: i, block: blk });
    }
  }

  const metaProbeDoc: Record<string, unknown> = {
    ...rawDoc,
    blocks:
      builtInEntries.length > 0
        ? builtInEntries.map((e) => e.block)
        : [
            {
              type: "x-jiku.probe",
              id: "probe",
              title: "probe",
            },
          ],
  };

  const metaResult = v.safeParse(documentSchema, metaProbeDoc);
  if (!metaResult.success) {
    const described = describeSpecDocumentValidationIssues(
      metaResult.issues,
      metaProbeDoc,
    );
    for (const item of described.entries) {
      const remappedPath = item.path.replace(/^blocks\.(\d+)/, (_, n) => {
        const orig = builtInEntries[Number(n)]?.index;
        return orig !== undefined ? `blocks.${orig}` : `blocks.${n}`;
      });
      const span = lookupNearestSpan(ctx.spanMap, remappedPath);
      ctx.diagnostics.push({
        code: "JIKU_SCHEMA_INVALID",
        severity: "error",
        message: item.message,
        path: remappedPath,
        ...(span ? { span } : {}),
      });
    }
  }

  const specKey =
    typeof rawDoc.spec_key === "string" ? rawDoc.spec_key : "SPEC-DOC";
  const validatedByIndex = new Map<number, SpecBlock>();

  if (metaResult.success && builtInEntries.length > 0) {
    for (let i = 0; i < builtInEntries.length; i += 1) {
      const origIndex = builtInEntries[i]!.index;
      const outBlock = metaResult.output.blocks[i]!;
      validatedByIndex.set(origIndex, outBlock);
      const def = registry?.get(outBlock.type);
      if (def?.validate) {
        const res = validatePackBlock(def, outBlock as Record<string, unknown>, {
          specKey,
          blockIndex: origIndex,
          basePath: `blocks.${origIndex}`,
          spanMap: ctx.spanMap,
        });
        ctx.diagnostics.push(...res.diagnostics);
      }
    }
  }

  for (const entry of packEntries) {
    const res = validatePackBlock(entry.def, entry.block, {
      specKey,
      blockIndex: entry.index,
      basePath: `blocks.${entry.index}`,
      spanMap: ctx.spanMap,
    });
    ctx.diagnostics.push(...res.diagnostics);
    if (res.valid) {
      validatedByIndex.set(entry.index, res.value as unknown as SpecBlock);
    }
  }

  if (
    !metaResult.success ||
    ctx.diagnostics.some((d) => d.severity === "error")
  ) {
    return {
      valid: false,
      ast: parsed.ast,
      diagnostics: ctx.diagnostics,
      tbdItems: ctx.tbdItems,
      references: ctx.references,
      spanMap: ctx.spanMap,
    };
  }

  const assembledBlocks: SpecBlock[] = [];
  for (let i = 0; i < rawBlocks.length; i += 1) {
    const blk = validatedByIndex.get(i);
    if (blk) assembledBlocks.push(blk);
  }

  return {
    valid: true,
    document: {
      ...metaResult.output,
      blocks: assembledBlocks,
    },
    ast: parsed.ast,
    diagnostics: ctx.diagnostics,
    tbdItems: ctx.tbdItems,
    references: ctx.references,
    spanMap: ctx.spanMap,
  };
}

/**
 * Thrown when a page cannot be read as a Layer 2 document. `diagnostics`
 * holds the error diagnostics with their codes; the message is the text form.
 */
export class JikuSpecError extends Error {
  readonly diagnostics: JikuDiagnostic[];
  constructor(diagnostics: JikuDiagnostic[], shown = diagnostics) {
    super(shown.map(formatJikuDiagnostic).join("\n"));
    this.name = "JikuSpecError";
    this.diagnostics = diagnostics;
  }
}

function validateForFormat(source: string, registry?: JikuPackRegistry) {
  const result = validateSpecJiku(source, {
    allowTbd: false,
    ...(registry ? { registry } : {}),
  });
  if (!result.valid || !result.document || !result.ast) {
    throw new JikuSpecError(
      result.diagnostics.filter((d) => d.severity === "error"),
      result.diagnostics.filter(
        (d) =>
          d.severity === "error" ||
          (d.severity === "info" && d.code === "JIKU_SCHEMA_HINT"),
      ),
    );
  }
  return { document: result.document, ast: result.ast };
}

export function parseSpecJiku(
  source: string,
  options?: FormatSpecJikuOptions,
): SpecDocument {
  return validateForFormat(source, options?.registry).document;
}

function encodePageMetadata(key: PageMetadataKey, value: unknown): JikuValue {
  if (value === null) return { kind: "null" };
  switch (pageMetadataFields[key].form) {
    case "number":
      return { kind: "number", value: value as number };
    case "symbol":
      return encodeSymbolOrString(value as string);
    case "string":
      return encodeString(value as string);
  }
}

export function specDocumentToJikuAst(
  doc: SpecDocument,
  registry?: JikuPackRegistry,
): JikuDocumentAst {
  const properties: JikuPropertyStatement[] = [
    prop("version", { kind: "number", value: doc.version }),
  ];
  for (const key of pageMetadataKeys) {
    const value = doc[key];
    if (value !== undefined) properties.push(prop(key, encodePageMetadata(key, value)));
  }

  return {
    header: {
      specKey: doc.spec_key,
      title: doc.title,
    },
    properties,
    blocks: doc.blocks.map((block) => blockToJikuNode(block, registry)),
  };
}

function formatCanonicalAst(ast: JikuDocumentAst): string {
  const source = formatJikuCore(ast);
  if (source.length > maxSpecJikuLength) {
    throw new JikuSpecError([
      {
        code: "JIKU_MAX_LENGTH",
        severity: "error",
        message: "正規形の Jiku が 100 万文字を超えています。",
      },
    ]);
  }
  return source;
}

/** Canonical `.jiku` for a document. `SpecDocument` has no comments. */
export function formatSpecJiku(
  doc: SpecDocument,
  options?: FormatSpecJikuOptions,
): string {
  return formatCanonicalAst(specDocumentToJikuAst(doc, options?.registry));
}

/**
 * Canonical `.jiku` for a source file, keeping its `//` comments. This is what
 * `jiku fmt` writes.
 */
export function formatSpecJikuSource(
  source: string,
  options?: FormatSpecJikuOptions,
): string {
  const { document, ast } = validateForFormat(source, options?.registry);
  const canonical = specDocumentToJikuAst(document, options?.registry);
  transferJikuComments(ast, canonical);
  return formatCanonicalAst(canonical);
}

export function formatBlockJiku(
  block: SpecBlock,
  options?: FormatSpecJikuOptions,
): string {
  return formatJikuBlockNode(blockToJikuNode(block, options?.registry));
}

const orderedSpecPropertyGroup: JikuOrderedPropertyClassifier = (
  context,
  stmt,
) => {
  if (context.sectionKind === undefined || stmt.key.length < 2) return undefined;
  const rules = blockManifestByType.get(context.blockType as Block["type"])
    ?.orderedProperties;
  if (!rules) return undefined;
  const prefix = stmt.key[0];
  return rules.some(
    (rule) =>
      rule.sectionKind === context.sectionKind && rule.prefix === prefix,
  )
    ? prefix
    : undefined;
};

export function diffSpecJiku(
  beforeSource: string,
  afterSource: string,
  options?: FormatSpecJikuOptions,
): JikuSemanticDiff {
  const before = parseJikuCore(beforeSource);
  const after = parseJikuCore(afterSource);
  if (!options?.registry) {
    return diffJikuAst(before.ast, after.ast, {
      orderedPropertyGroup: orderedSpecPropertyGroup,
    });
  }
  const registry = options.registry;
  const classifier: JikuOrderedPropertyClassifier = (context, stmt) => {
    const builtIn = orderedSpecPropertyGroup(context, stmt);
    if (builtIn !== undefined) return builtIn;
    if (context.sectionKind === undefined || stmt.key.length < 2) return undefined;
    const rules = registry.get(context.blockType)?.orderedProperties;
    if (!rules) return undefined;
    const prefix = stmt.key[0];
    return rules.some(
      (rule) =>
        rule.sectionKind === context.sectionKind && rule.prefix === prefix,
    )
      ? prefix
      : undefined;
  };
  return diffJikuAst(before.ast, after.ast, {
    orderedPropertyGroup: classifier,
  });
}

function remapValidationResultFromMarkdown(
  result: JikuValidationResult,
  sourceMap: MarkdownSourceMap,
): JikuValidationResult {
  const remappedSpanMap = result.spanMap
    ? new Map(
        [...result.spanMap.entries()].map(([k, span]) => [
          k,
          remapSpanFromMarkdown(span, sourceMap),
        ]),
      )
    : undefined;
  return {
    ...result,
    ast: remapJikuAstFromMarkdown(result.ast, sourceMap),
    diagnostics: result.diagnostics.map((d) =>
      d.span ? { ...d, span: remapSpanFromMarkdown(d.span, sourceMap) } : d,
    ),
    tbdItems: result.tbdItems.map((item) =>
      item.span
        ? { ...item, span: remapSpanFromMarkdown(item.span, sourceMap) }
        : item,
    ),
    references: result.references.map((ref) =>
      ref.span
        ? { ...ref, span: remapSpanFromMarkdown(ref.span, sourceMap) }
        : ref,
    ),
    ...(remappedSpanMap ? { spanMap: remappedSpanMap } : {}),
  };
}

function resolveImplicitMarkdownIdentity(
  extracted: ReturnType<typeof extractEmbeddedJiku>,
  options?: MarkdownJikuOptions,
): { specKey: string; title: string } {
  const explicitKey = options?.specKey ?? extracted.frontmatterSpecKey;
  const specKey =
    explicitKey && specKeyPattern.test(explicitKey)
      ? explicitKey
      : deriveSpecKeyFromPath(options?.filePath);
  const title =
    options?.title ??
    extracted.frontmatterTitle ??
    extracted.firstHeading ??
    specKey;
  return { specKey, title };
}

/**
 * Extracts and validates all fenced `jiku` code blocks in a Markdown document.
 * All returned spans (diagnostics, AST, references, spanMap) map directly to
 * the original Markdown line/column/offset coordinates.
 */
export function validateMarkdownJiku(
  markdown: string,
  options?: MarkdownJikuOptions,
): JikuValidationResult {
  const extracted = extractEmbeddedJiku(markdown);
  if (!extracted.hasJiku) {
    return {
      valid: false,
      ast: { properties: [], blocks: [] },
      diagnostics: [
        {
          code: "JIKU_MARKDOWN_NO_JIKU",
          severity: "error",
          message: "Markdown ファイル内に ```jiku コードブロックが見つかりません。",
          path: "document",
        },
      ],
      tbdItems: [],
      references: [],
    };
  }
  const { specKey, title } = resolveImplicitMarkdownIdentity(extracted, options);
  const rawResult = validateSpecJiku(extracted.combinedSource, {
    allowTbd: Boolean(options?.allowTbd),
    allowMissingHeader: true,
    implicitSpecKey: specKey,
    implicitTitle: title,
    ...(options?.registry ? { registry: options.registry } : {}),
  });
  return remapValidationResultFromMarkdown(rawResult, extracted.sourceMap);
}

function shortenLocalRefsInValue(val: JikuValue, specKey: string): void {
  const prefix = `${specKey}#`;
  switch (val.kind) {
    case "ref":
      if (val.value.startsWith(prefix)) {
        val.value = val.value.slice(specKey.length);
      }
      break;
    case "list":
    case "tuple":
      for (const item of val.items) shortenLocalRefsInValue(item, specKey);
      break;
    case "object":
      for (const entry of val.entries) shortenLocalRefsInValue(entry.value, specKey);
      break;
  }
}

function shortenLocalRefsInStatement(stmt: JikuStatement, specKey: string): void {
  const prefix = `${specKey}#`;
  switch (stmt.kind) {
    case "property":
      shortenLocalRefsInValue(stmt.value, specKey);
      break;
    case "edge":
      if (stmt.from.kind === "ref" && stmt.from.value.startsWith(prefix)) {
        stmt.from.value = stmt.from.value.slice(specKey.length);
      }
      if (stmt.to.kind === "ref" && stmt.to.value.startsWith(prefix)) {
        stmt.to.value = stmt.to.value.slice(specKey.length);
      }
      if (stmt.attrs) shortenLocalRefsInValue(stmt.attrs, specKey);
      break;
    case "pipe_row":
      for (const cell of stmt.cells) shortenLocalRefsInValue(cell, specKey);
      if (stmt.outcomes) {
        for (const cell of stmt.outcomes) shortenLocalRefsInValue(cell, specKey);
      }
      if (stmt.attrs) shortenLocalRefsInValue(stmt.attrs, specKey);
      break;
    case "pipe_sep":
      break;
  }
}

function shortenLocalRefsInBlock(block: JikuBlockNode, specKey: string): void {
  if (block.attrs) shortenLocalRefsInValue(block.attrs, specKey);
  for (const stmt of block.statements) shortenLocalRefsInStatement(stmt, specKey);
  for (const section of block.sections) {
    if (section.attrs) shortenLocalRefsInValue(section.attrs, specKey);
    for (const stmt of section.statements) {
      shortenLocalRefsInStatement(stmt, specKey);
    }
  }
}

function findFenceIndexForLine(
  fences: readonly MarkdownJikuFence[],
  line: number | undefined,
): number {
  if (line === undefined || fences.length === 0) return 0;
  for (let i = 0; i < fences.length; i += 1) {
    const f = fences[i]!;
    if (line >= f.openLine && line <= f.closeLine) return i;
  }
  let best = 0;
  for (let i = 0; i < fences.length; i += 1) {
    if (fences[i]!.openLine <= line) best = i;
  }
  return best;
}

/**
 * Formats every fenced `jiku` block inside a Markdown document in-place while
 * leaving all surrounding Markdown prose, frontmatter, and headings untouched.
 */
export function formatMarkdownJikuSource(
  markdown: string,
  options?: Omit<MarkdownJikuOptions, "allowTbd">,
): string {
  const extracted = extractEmbeddedJiku(markdown);
  if (!extracted.hasJiku) return markdown;

  const { specKey, title } = resolveImplicitMarkdownIdentity(extracted, options);
  const rawResult = validateSpecJiku(extracted.combinedSource, {
    allowTbd: false,
    allowMissingHeader: true,
    implicitSpecKey: specKey,
    implicitTitle: title,
    ...(options?.registry ? { registry: options.registry } : {}),
  });
  if (!rawResult.valid || !rawResult.document) {
    const remapped = remapValidationResultFromMarkdown(
      rawResult,
      extracted.sourceMap,
    );
    throw new JikuSpecError(
      remapped.diagnostics.filter((d) => d.severity === "error"),
      remapped.diagnostics.filter(
        (d) =>
          d.severity === "error" ||
          (d.severity === "info" && d.code === "JIKU_SCHEMA_HINT"),
      ),
    );
  }

  const canonical = specDocumentToJikuAst(
    rawResult.document,
    options?.registry,
  );
  transferJikuComments(rawResult.ast, canonical);

  const hasExplicitHeader = rawResult.ast.header !== undefined;
  if (!hasExplicitHeader) {
    for (const block of canonical.blocks) {
      shortenLocalRefsInBlock(block, rawResult.document.spec_key);
    }
  }

  const remappedAst = remapJikuAstFromMarkdown(
    rawResult.ast,
    extracted.sourceMap,
  );
  const headerFenceIdx = hasExplicitHeader
    ? findFenceIndexForLine(extracted.fences, remappedAst.header?.span?.start.line)
    : -1;

  const blocksByFence: JikuBlockNode[][] = extracted.fences.map(() => []);
  for (let i = 0; i < canonical.blocks.length; i += 1) {
    const fIdx = findFenceIndexForLine(
      extracted.fences,
      remappedAst.blocks[i]?.span?.start.line,
    );
    blocksByFence[fIdx]!.push(canonical.blocks[i]!);
  }

  // Only include explicitly written top-level properties when header is omitted.
  const propsByFence: JikuPropertyStatement[][] = extracted.fences.map(() => []);
  if (!hasExplicitHeader && remappedAst.properties.length > 0) {
    const canonicalPropByKey = new Map(
      canonical.properties.map((p) => [p.key.join("."), p]),
    );
    for (const srcProp of remappedAst.properties) {
      const matched = canonicalPropByKey.get(srcProp.key.join("."));
      if (!matched) continue;
      const fIdx = findFenceIndexForLine(
        extracted.fences,
        srcProp.span?.start.line,
      );
      propsByFence[fIdx]!.push(matched);
    }
  }

  const lastFenceIdx = extracted.fences.length - 1;
  const replacements = extracted.fences.map((fence, fIdx) => {
    const isHeaderFence = fIdx === headerFenceIdx;
    const fenceBlocks = blocksByFence[fIdx]!;
    const fenceProps = isHeaderFence
      ? canonical.properties
      : propsByFence[fIdx]!;
    const trailing =
      fIdx === lastFenceIdx ? canonical.trailingComments : undefined;

    if (
      !isHeaderFence &&
      fenceProps.length === 0 &&
      fenceBlocks.length === 0 &&
      !trailing?.length
    ) {
      return fence.rawBody;
    }

    return formatJikuCore({
      ...(isHeaderFence && canonical.header ? { header: canonical.header } : {}),
      properties: fenceProps,
      blocks: fenceBlocks,
      ...(trailing ? { trailingComments: trailing } : {}),
    });
  });

  return replaceMarkdownJikuFences(markdown, extracted.fences, replacements);
}

/** Validates either a `.jiku` file or a Markdown file with embedded ` ```jiku ` blocks based on `filePath`. */
export function validateJikuInput(
  source: string,
  options?: MarkdownJikuOptions,
): JikuValidationResult {
  if (options?.filePath && isMarkdownFilePath(options.filePath)) {
    return validateMarkdownJiku(source, options);
  }
  return validateSpecJiku(source, {
    allowTbd: Boolean(options?.allowTbd),
    ...(options?.registry ? { registry: options.registry } : {}),
  });
}

/** Strictly parses either a `.jiku` file or a Markdown file with embedded ` ```jiku ` blocks. */
export function parseJikuInput(
  source: string,
  options?: Omit<MarkdownJikuOptions, "allowTbd">,
): SpecDocument {
  const result = validateJikuInput(source, { ...options, allowTbd: false });
  if (!result.valid || !result.document) {
    throw new JikuSpecError(
      result.diagnostics.filter((d) => d.severity === "error"),
      result.diagnostics.filter(
        (d) =>
          d.severity === "error" ||
          (d.severity === "info" && d.code === "JIKU_SCHEMA_HINT"),
      ),
    );
  }
  return result.document;
}

/** Formats either a `.jiku` file or the embedded ` ```jiku ` blocks of a Markdown file. */
export function formatJikuInput(
  source: string,
  options?: Omit<MarkdownJikuOptions, "allowTbd">,
): string {
  if (options?.filePath && isMarkdownFilePath(options.filePath)) {
    return formatMarkdownJikuSource(source, options);
  }
  return formatSpecJikuSource(
    source,
    options?.registry ? { registry: options.registry } : undefined,
  );
}
