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
import { jikuBlockToJs, blockToJikuNode } from "./blocks/generic";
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
  diffJikuAst,
  formatJikuBlockNode,
  formatJikuCore,
  parseJikuCore,
  transferJikuComments,
} from "../../core";
import type {
  JikuDiagnostic,
  JikuDocumentAst,
  JikuPropertyStatement,
  JikuSpan,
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
  options?: { allowTbd?: boolean },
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
    addConvertError(
      ctx,
      "JIKU_MISSING_HEADER",
      'ファイル先頭に文書ヘッダ（例: [spec REV-001] "タイトル"）を指定してください。',
      "document",
      parsed.ast.span,
    );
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

  if (rawDoc.version === undefined) {
    rawDoc.version = JIKU_FORMAT_VERSION;
  }

  rawDoc.blocks = parsed.ast.blocks.map((block, index) =>
    jikuBlockToJs(block, ctx, index),
  );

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

function validateForFormat(source: string) {
  const result = validateSpecJiku(source, { allowTbd: false });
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

export function parseSpecJiku(source: string): SpecDocument {
  return validateForFormat(source).document;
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

export function specDocumentToJikuAst(doc: SpecDocument): JikuDocumentAst {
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
    blocks: doc.blocks.map(blockToJikuNode),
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
export function formatSpecJiku(doc: SpecDocument): string {
  return formatCanonicalAst(specDocumentToJikuAst(doc));
}

/**
 * Canonical `.jiku` for a source file, keeping its `//` comments. This is what
 * `jiku fmt` writes.
 */
export function formatSpecJikuSource(source: string): string {
  const { document, ast } = validateForFormat(source);
  const canonical = specDocumentToJikuAst(document);
  transferJikuComments(ast, canonical);
  return formatCanonicalAst(canonical);
}

export function formatBlockJiku(block: SpecBlock): string {
  return formatJikuBlockNode(blockToJikuNode(block));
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
): JikuSemanticDiff {
  const before = parseJikuCore(beforeSource);
  const after = parseJikuCore(afterSource);
  return diffJikuAst(before.ast, after.ast, {
    orderedPropertyGroup: orderedSpecPropertyGroup,
  });
}
