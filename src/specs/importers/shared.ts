import { formatSpecJiku, parseSpecJiku } from "../jiku/document";
import {
  maxSpecJikuLength,
  parseSpecDocument,
  type SpecDocument,
} from "../document";
import type { DocStatus } from "../spec-metadata";

export type ImportSpecOptions = {
  specKey: string;
  title?: string;
  description?: string;
  type?: string;
  groupKey?: string | null;
  parentKey?: string | null;
  sortOrder?: number;
  docStatus?: DocStatus | null;
  sourceCommit?: string | null;
};

export type OpenApiImportOptions = ImportSpecOptions & {
  defaultAuth?: string;
};

export type SqlDdlImportOptions = ImportSpecOptions & {
  blockId?: string;
  blockTitle?: string;
};

export type SpecImportResult = {
  document: SpecDocument;
  jiku: string;
  warnings: string[];
};

export const maxImportSourceLength = maxSpecJikuLength;

export function assertImportSourceLength(source: string): void {
  if (source.length > maxImportSourceLength) {
    throw new Error("入力が 100 万文字を超えています。");
  }
}

export function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function makeUniqueId(
  raw: string,
  used: Set<string>,
  prefix: string,
  replacePattern: RegExp,
): string {
  let candidate = raw
    .trim()
    .replaceAll(replacePattern, "_")
    .replaceAll(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!candidate || !/^[A-Za-z]/.test(candidate)) {
    candidate = `${prefix}${candidate ? `_${candidate}` : ""}`;
  }
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let suffix = 2;
  while (used.has(`${candidate}_${suffix}`)) suffix += 1;
  const unique = `${candidate}_${suffix}`;
  used.add(unique);
  return unique;
}

export function buildPageMetadata(
  options: ImportSpecOptions,
  defaults: { title: string; type: string; description?: string },
): Record<string, unknown> {
  const title = nonEmptyString(options.title) ?? defaults.title;
  const description =
    nonEmptyString(options.description) ?? defaults.description;
  const type = nonEmptyString(options.type) ?? defaults.type;
  return {
    version: 1,
    spec_key: options.specKey,
    type,
    title,
    ...(description !== undefined ? { description } : {}),
    ...(options.groupKey !== undefined ? { group_key: options.groupKey } : {}),
    ...(options.parentKey !== undefined
      ? { parent_key: options.parentKey }
      : {}),
    ...(options.sortOrder !== undefined
      ? { sort_order: options.sortOrder }
      : {}),
    ...(options.docStatus !== undefined
      ? { doc_status: options.docStatus }
      : {}),
    ...(options.sourceCommit !== undefined
      ? { source_commit: options.sourceCommit }
      : {}),
  };
}

export function finalizeSpecDocument(
  raw: Record<string, unknown>,
  warnings: string[],
): SpecImportResult {
  const document = parseSpecDocument(raw);
  const jiku = formatSpecJiku(document);
  // Verify generated Jiku always passes strict parseSpecJiku.
  parseSpecJiku(jiku);
  return { document, jiku, warnings };
}
