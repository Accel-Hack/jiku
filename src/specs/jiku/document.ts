import * as v from "valibot";
import {
  type Block,
  type SpecBlock,
  describeSpecDocumentValidationIssues,
  documentSchema,
  maxSpecJikuLength,
  type SpecDocument,
} from "../document";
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
} from "../../core/types";

export const JIKU_FORMAT_VERSION = 1;
export const JIKU_FILE_EXTENSION = ".jiku";
export const JIKU_MEDIA_TYPE = "text/vnd.jiku";

export type JikuValidationResult = {
  valid: boolean;
  document?: SpecDocument;
  ast: JikuDocumentAst;
  diagnostics: JikuDiagnostic[];
  tbdItems: JikuTbdItem[];
  references: JikuRefItem[];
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
    };
  }

  return {
    valid: true,
    document: schemaResult.output,
    ast: parsed.ast,
    diagnostics: ctx.diagnostics,
    tbdItems: ctx.tbdItems,
    references: ctx.references,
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

export function specDocumentToJikuAst(doc: SpecDocument): JikuDocumentAst {
  const properties: JikuPropertyStatement[] = [
    prop("version", { kind: "number", value: doc.version }),
  ];

  if (doc.type !== undefined) {
    properties.push(prop("type", encodeSymbolOrString(doc.type)));
  }
  if (doc.group_key !== undefined) {
    properties.push(
      prop(
        "group_key",
        doc.group_key === null
          ? { kind: "null" }
          : encodeSymbolOrString(doc.group_key),
      ),
    );
  }
  if (doc.parent_key !== undefined) {
    properties.push(
      prop(
        "parent_key",
        doc.parent_key === null
          ? { kind: "null" }
          : encodeSymbolOrString(doc.parent_key),
      ),
    );
  }
  if (doc.sort_order !== undefined) {
    properties.push(
      prop("sort_order", { kind: "number", value: doc.sort_order }),
    );
  }
  if (doc.doc_status !== undefined) {
    properties.push(
      prop(
        "doc_status",
        doc.doc_status === null
          ? { kind: "null" }
          : encodeSymbolOrString(doc.doc_status),
      ),
    );
  }
  if (doc.source_commit !== undefined) {
    properties.push(
      prop(
        "source_commit",
        doc.source_commit === null
          ? { kind: "null" }
          : encodeString(doc.source_commit),
      ),
    );
  }
  if (doc.description !== undefined) {
    properties.push(prop("description", encodeString(doc.description)));
  }
  if (doc.lang !== undefined) {
    properties.push(prop("lang", encodeString(doc.lang)));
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

export function diffSpecJiku(
  beforeSource: string,
  afterSource: string,
): JikuSemanticDiff {
  const before = parseJikuCore(beforeSource);
  const after = parseJikuCore(afterSource);
  return diffJikuAst(before.ast, after.ast);
}
