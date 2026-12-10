import * as v from "valibot";
import {
  callout,
  checklist,
  codeTabs,
  compare,
  decisionTable,
  diagram,
  disclosure,
  glossary,
  html,
  image,
  links,
  markdown,
  questions,
  splitView,
  table,
} from "./base-blocks";
import { distinctIds } from "./block-fields";
import { eventContract, runbook, sloTargets, useCase } from "./catalog-blocks";
import { apiOperation, dataModel, errorDefinition } from "./contracts";
import {
  architecture,
  crudMatrix,
  dataFlow,
  impactAnalysis,
  jobFlow,
  recordLayout,
  reportLayout,
  requirements,
  swimlane,
} from "./design-blocks";
import { embeddedDiagram } from "./embedded";
import {
  acceptanceCriteria,
  fieldDefinitions,
  screenFlow,
  screenLayout,
  transitions,
} from "./flow-blocks";
import {
  configDefinitions,
  decisionRecord,
  permissionMatrix,
} from "./patterns";
import {
  type ExtensionBlock,
  extensionBlockSchema,
  isExtensionBlockType,
  pageMetadataSchemaEntries,
} from "./protocol";

export { noControlChars } from "../text";
export {
  type CalloutTone,
  type ChecklistKind,
  calloutTones,
  checklistKinds,
  type DecisionHitPolicy,
  type DiagramToneName,
  decisionHitPolicies,
  defaultDiagramTonePrefix,
  diagramToneNames,
  diagramTonePrefixMaxLength,
  diagramTonePrefixPattern,
  type OpenQuestionStatusValue,
  openQuestionStatuses,
} from "./base-blocks";
export { disallowedHtmlMockTagSource } from "./block-fields";
export { type ItemScope, itemScopes } from "./block-fields";
export {
  type CloudServiceCategory,
  type CloudServiceId,
  type CloudServiceMeta,
  type CloudServiceProvider,
  type ConnectionTransport,
  cloudServiceCatalog,
  cloudServiceIds,
  connectionTransportLabels,
  connectionTransports,
  type InfraNodeKind,
  infraNodeKindLabels,
  infraNodeKinds,
  type JobKind,
  jobKindLabels,
  jobKinds,
  tableScopeLabels,
} from "./cloud-services";
export {
  extractApiPathParams,
  maxDataModelGroups,
  maxDataModelTables,
  unconditionalUniqueKeys,
} from "./contracts";
export { maxJobFlowGroups } from "./design-blocks";
export {
  maxScreenFlowGroups,
  maxScreenFlowScreens,
  maxScreenFlowTransitions,
  maxScreenLayoutCols,
  maxScreenLayoutRegions,
  maxScreenLayoutRows,
  orderScreenLayoutRegions,
  type ParsedScreenLayoutAreas,
  parseScreenLayoutAreas,
  type ScreenFlowView,
  type ScreenKind,
  type ScreenLayoutAlignment,
  type ScreenLayoutAreaRect,
  type ScreenLayoutNumberingMode,
  type ScreenLayoutRegionKind,
  type ScreenTransitionTrigger,
  screenFlowViews,
  screenKinds,
  screenLayoutAlignments,
  screenLayoutNumberingModes,
  screenLayoutRegionKinds,
  screenTransitionTriggers,
} from "./flow-blocks";
export {
  specAssetFilenamePattern,
  specAssetMaxFilenameLength,
} from "./markdown-images";
export {
  baseBlockFieldKeys,
  constitutionSpecType,
  contextSpecTypes,
  type DefaultedPageMetadataKey,
  defaultSpecType,
  type ExtensionBlock,
  type ExtensionBlockType,
  extensionBlockSchema,
  extensionBlockTypePattern,
  glossarySpecType,
  hasPageMetadataDefault,
  isExtensionBlockType,
  maxSpecJikuLength,
  type PageMetadataKey,
  pageMetadataFields,
  pageMetadataKeys,
  specDocumentVersion,
  specLangPattern,
  specTypeMaxLength,
} from "./protocol";
export {
  type DocStatus,
  docStatuses,
  docStatusLabels,
  sourceCommitMaxLength,
} from "./spec-metadata";
export { specReference } from "./spec-uri";

export const blockSchema = v.variant("type", [
  markdown,
  table,
  callout,
  links,
  image,
  html,
  diagram,
  embeddedDiagram,
  disclosure,
  checklist,
  questions,
  glossary,
  acceptanceCriteria,
  fieldDefinitions,
  decisionTable,
  apiOperation,
  dataModel,
  errorDefinition,
  eventContract,
  runbook,
  useCase,
  sloTargets,
  permissionMatrix,
  decisionRecord,
  configDefinitions,
  compare,
  codeTabs,
  transitions,
  screenFlow,
  screenLayout,
  splitView,
  requirements,
  architecture,
  swimlane,
  jobFlow,
  impactAnalysis,
  crudMatrix,
  recordLayout,
  dataFlow,
  reportLayout,
]);
export type Block = v.InferOutput<typeof blockSchema>;
export type BlockOf<T extends Block["type"]> = Extract<Block, { type: T }>;
export type SpecBlock = Block | ExtensionBlock;

export { isExtensionBlock } from "./protocol";

/** Standard blocks are checked by their variant; `x-` types by the extension schema. */
export const specBlockSchema = v.lazy((input: unknown) =>
  input !== null &&
  typeof input === "object" &&
  isExtensionBlockType((input as { type?: unknown }).type)
    ? extensionBlockSchema
    : blockSchema,
);

function hasValidSplitViews(blocks: readonly SpecBlock[]): boolean {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  for (const block of blocks) {
    if (block.type !== "split_view") continue;
    const left = byId.get(block.left);
    const right = byId.get(block.right);
    if (!left || !right) return false;
    if (left.type === "split_view" || right.type === "split_view") return false;
  }
  return true;
}

function hasValidFieldBindings(blocks: readonly SpecBlock[]): boolean {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const splitPairedWithFields = new Set<string>();
  for (const block of blocks) {
    if (block.type !== "split_view" || block.display?.link_by === "none") {
      continue;
    }
    const left = byId.get(block.left);
    const right = byId.get(block.right);
    if (!left || !right) continue;
    if (left.type === "field_definitions") splitPairedWithFields.add(right.id);
    if (right.type === "field_definitions") splitPairedWithFields.add(left.id);
  }
  for (const block of blocks) {
    if (
      (block.type === "html" || block.type === "screen_layout") &&
      block.fields !== undefined
    ) {
      const target = byId.get(block.fields);
      if (!target || target.type !== "field_definitions") return false;
    } else if (
      block.type === "screen_layout" &&
      !splitPairedWithFields.has(block.id)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Returns whether a single block passes both its block schema and all
 * page-level cross-block checks (`hasValidSplitViews`, `hasValidFieldBindings`)
 * when placed alone in a document. Kept next to those checks as SSOT.
 */
export function isIndependentlyValidSpecBlock(block: SpecBlock): boolean {
  if (
    block.type === "split_view" ||
    block.type === "screen_layout" ||
    (block.type === "html" && block.fields !== undefined)
  ) {
    return false;
  }
  return specBlockIssues(block).length === 0;
}

const documentEntries = {
  ...pageMetadataSchemaEntries,
  blocks: v.pipe(
    v.array(specBlockSchema),
    v.minLength(1),
    v.description(
      "ページを構成する本文ブロック一覧（標準 40 種と x- 拡張ブロック、記載順に表示）。",
    ),
    v.check((blocks) => distinctIds(blocks), "ブロック ID が重複しています。"),
    v.check(
      (blocks) => hasValidSplitViews(blocks),
      "split_view の left・right には同一ページ内の split_view 以外のブロック ID を指定してください。",
    ),
    v.check(
      (blocks) => hasValidFieldBindings(blocks),
      "fields には同一ページ内の field_definitions ブロック ID を指定してください（screen_layout で省略する場合は split_view で field_definitions と対にしてください）。",
    ),
  ),
};

/**
 * Only for generating the static JSON Schema: the standard block variant is
 * converted here and the `x-` extension definition is appended afterwards.
 */
export const standardBlocksDocumentSchema = v.pipe(
  v.strictObject({
    ...documentEntries,
    blocks: v.pipe(
      v.array(blockSchema),
      v.minLength(1),
      v.description(
        "ページを構成する本文ブロック一覧（標準 40 種と x- 拡張ブロック、記載順に表示）。",
      ),
    ),
  }),
  v.title("Jiku 仕様スキーマ (v1)"),
  v.description(
    "Jiku の仕様書1ページを定義するスキーマ（version: 1、40 種のコアブロックと x- 拡張ブロック。Jiku .jiku および JSON 表現で共通）。",
  ),
);

export const documentSchema = v.pipe(
  v.strictObject(documentEntries),
  v.title("Jiku 仕様スキーマ (v1)"),
  v.description(
    "Jiku の仕様書1ページを定義するスキーマ（version: 1、40 種のコアブロックと x- 拡張ブロック。Jiku .jiku および JSON 表現で共通）。",
  ),
);
export type SpecDocument = v.InferOutput<typeof documentSchema>;

type RuntimeSchemaNode = {
  type?: string;
  getter?: (input: unknown) => RuntimeSchemaNode;
  pipe?: readonly RuntimeSchemaNode[];
  wrapped?: RuntimeSchemaNode;
  item?: RuntimeSchemaNode;
  value?: RuntimeSchemaNode;
  entries?: Record<string, RuntimeSchemaNode>;
  key?: string;
  literal?: unknown;
  options?: readonly RuntimeSchemaNode[];
};

function unwrapSchemaNode(
  node: RuntimeSchemaNode | undefined,
): RuntimeSchemaNode | undefined {
  let cur = node;
  while (cur) {
    if (cur.pipe && cur.pipe.length > 0) {
      cur = cur.pipe[0];
    } else if (cur.wrapped) {
      cur = cur.wrapped;
    } else {
      break;
    }
  }
  return cur;
}

function variantLiteralValue(
  option: RuntimeSchemaNode,
  discriminatorKey: string,
): unknown {
  const unwrapped = unwrapSchemaNode(option);
  if (!unwrapped) return undefined;
  if (unwrapped.entries?.[discriminatorKey]) {
    return unwrapSchemaNode(unwrapped.entries[discriminatorKey])?.literal;
  }
  if (unwrapped.type === "variant" && unwrapped.options?.[0]) {
    return variantLiteralValue(unwrapped.options[0], discriminatorKey);
  }
  return undefined;
}

function selectVariantOption(
  node: RuntimeSchemaNode,
  value: unknown,
): RuntimeSchemaNode | undefined {
  if (node.type !== "variant" || !node.key || !node.options) return node;
  if (!value || typeof value !== "object") return undefined;
  const disc = (value as Record<string, unknown>)[node.key];
  if (disc === undefined) return undefined;
  for (const opt of node.options) {
    if (variantLiteralValue(opt, node.key) === disc) {
      return unwrapSchemaNode(opt);
    }
  }
  return undefined;
}

function resolveObjectEntriesAtParent(
  rootSchema: RuntimeSchemaNode,
  rawInput: unknown,
  segments: readonly (string | number)[],
): {
  entries?: Record<string, RuntimeSchemaNode>;
  variantKey?: string;
  variantLiterals?: string[];
} {
  const collectIntersectEntries = (
    node: RuntimeSchemaNode,
  ): Record<string, RuntimeSchemaNode> | undefined => {
    if (node.type !== "intersect" || !node.options?.length) return undefined;
    const merged: Record<string, RuntimeSchemaNode> = {};
    for (const opt of node.options) {
      const unwrapped = unwrapSchemaNode(opt);
      if (unwrapped?.entries) {
        Object.assign(merged, unwrapped.entries);
      }
    }
    return Object.keys(merged).length > 0 ? merged : undefined;
  };
  let schema = unwrapSchemaNode(rootSchema);
  let value: unknown = rawInput;
  for (const seg of segments) {
    if (!schema) return {};
    while (schema?.type === "lazy" && schema.getter) {
      schema = unwrapSchemaNode(schema.getter(value));
    }
    while (schema?.type === "variant") {
      const next = selectVariantOption(schema, value);
      if (!next) {
        const literals = (schema.options ?? [])
          .map((opt) => variantLiteralValue(opt, schema?.key ?? ""))
          .filter((val): val is string => typeof val === "string");
        return { variantKey: schema.key, variantLiterals: literals };
      }
      schema = next;
    }
    if (typeof seg === "number") {
      schema = unwrapSchemaNode(schema?.item);
      value = Array.isArray(value) ? value[seg] : undefined;
    } else {
      const entriesMap =
        schema?.entries ??
        (schema ? collectIntersectEntries(schema) : undefined);
      if (entriesMap && Object.hasOwn(entriesMap, seg)) {
        schema = unwrapSchemaNode(entriesMap[seg]);
      } else if (schema?.type === "record" && schema.value) {
        schema = unwrapSchemaNode(schema.value);
      } else {
        schema = undefined;
      }
      value =
        value && typeof value === "object" && Object.hasOwn(value, seg)
          ? (value as Record<string, unknown>)[seg]
          : undefined;
    }
  }
  while (schema?.type === "lazy" && schema.getter) {
    schema = unwrapSchemaNode(schema.getter(value));
  }
  while (schema?.type === "variant") {
    const next = selectVariantOption(schema, value);
    if (!next) {
      const literals = (schema.options ?? [])
        .map((opt) => variantLiteralValue(opt, schema?.key ?? ""))
        .filter((val): val is string => typeof val === "string");
      return { variantKey: schema.key, variantLiterals: literals };
    }
    schema = next;
  }
  const finalEntries =
    schema?.entries ?? (schema ? collectIntersectEntries(schema) : undefined);
  return finalEntries ? { entries: finalEntries } : {};
}

function extractKnownBlockType(
  rawInput: unknown,
  blockIndex: number,
): string | null {
  if (!rawInput || typeof rawInput !== "object") return null;
  const blocks = (rawInput as { blocks?: unknown }).blocks;
  if (!Array.isArray(blocks)) return null;
  const candidate = blocks[blockIndex];
  if (!candidate || typeof candidate !== "object") return null;
  const typeVal = (candidate as { type?: unknown }).type;
  if (typeof typeVal !== "string") return null;
  const blockOptions =
    (blockSchema as unknown as RuntimeSchemaNode).options ?? [];
  const exists = blockOptions.some(
    (opt) => variantLiteralValue(opt, "type") === typeVal,
  );
  return exists ? typeVal : null;
}

export function describeSpecDocumentValidationIssues(
  issues: readonly v.BaseIssue<unknown>[],
  rawInput: unknown,
  schema: RuntimeSchemaNode = documentSchema as unknown as RuntimeSchemaNode,
): { entries: { path: string; message: string }[]; hintLine?: string } {
  const hintedBlockTypes = new Set<string>();
  const entries = issues.map((issue) => {
    const dotPath = v.getDotPath(issue) ?? "document";
    const pathSegments = (issue.path ?? [])
      .map((item) => item.key)
      .filter(
        (key): key is string | number =>
          typeof key === "string" || typeof key === "number",
      );
    if (pathSegments[0] === "blocks" && typeof pathSegments[1] === "number") {
      const bt = extractKnownBlockType(rawInput, pathSegments[1]);
      if (bt) hintedBlockTypes.add(bt);
    }

    let hint = "";
    if (
      pathSegments.length > 0 &&
      (issue.expected === "never" ||
        issue.received === "undefined" ||
        issue.type === "strict_object" ||
        issue.type === "variant")
    ) {
      const parentSegments = pathSegments.slice(0, -1);
      const info = resolveObjectEntriesAtParent(
        schema,
        rawInput,
        parentSegments,
      );
      if (info.entries) {
        const allowedKeys = Object.keys(info.entries);
        if (allowedKeys.length > 0 && allowedKeys.length <= 20) {
          hint = `（許可キー: ${allowedKeys.join(", ")}）`;
        }
      } else if (info.variantKey && info.variantLiterals?.length) {
        hint = `（${info.variantKey} は ${info.variantLiterals.map((l) => `"${l}"`).join(" | ")} のいずれかを指定）`;
      }
    }
    return { path: dotPath, message: `${issue.message}${hint}` };
  });

  const hintLine =
    hintedBlockTypes.size > 0
      ? `ヒント: ブロック定義の詳細は spec/blocks.md または filterDocumentJsonSchema([${[...hintedBlockTypes].map((t) => `"${t}"`).join(", ")}]) で確認できます。`
      : undefined;
  return { entries, hintLine };
}

export function formatSpecDocumentValidationError(
  issues: readonly v.BaseIssue<unknown>[],
  rawInput: unknown,
  schema: RuntimeSchemaNode = documentSchema as unknown as RuntimeSchemaNode,
): string {
  const { entries, hintLine } = describeSpecDocumentValidationIssues(
    issues,
    rawInput,
    schema,
  );
  const lines = entries.map((entry) => `${entry.path}: ${entry.message}`);
  if (hintLine) lines.push(hintLine);
  return lines.join("\n");
}

// Earlier releases allowed arbitrary strings in the stored page type.
const storedDocumentSchema = v.strictObject({
  ...documentEntries,
  type: v.optional(v.string()),
});

export function parseSpecDocument(input: unknown): SpecDocument {
  return v.parse(storedDocumentSchema, input);
}

export function specDocumentIssues(input: unknown) {
  const result = v.safeParse(storedDocumentSchema, input);
  return (
    result.issues?.map((issue) => ({
      path: v.getDotPath(issue) ?? "document",
      message: issue.message,
    })) ?? []
  );
}

export function specBlockIssues(input: unknown) {
  const result = v.safeParse(specBlockSchema, input);
  return (
    result.issues?.map((issue) => ({
      path: v.getDotPath(issue) ?? "block",
      message: issue.message,
    })) ?? []
  );
}

const structuralBlockIssueTypes = new Set([
  "variant",
  "strict_object",
  "object",
  "record",
  "intersect",
  "tuple",
  "array",
  "string",
  "number",
  "boolean",
  "literal",
  "picklist",
  "never",
  "union",
]);

export function specBlockStructuralIssues(input: unknown) {
  const result = v.safeParse(specBlockSchema, input);
  return (
    result.issues
      ?.filter((issue) => structuralBlockIssueTypes.has(issue.type))
      .map((issue) => ({
        path: v.getDotPath(issue) ?? "block",
        message: issue.message,
      })) ?? []
  );
}
