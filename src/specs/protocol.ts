import * as v from "valibot";
import { base, id, jsonValue, text } from "./block-fields";
import { specGroupKeySchema } from "./group-key";
import { docStatuses, sourceCommitSchema } from "./spec-metadata";

// Integer-like keys are enumerated numerically by JS, losing the original
// row order. Keep lexical order off the wire and out of semantic comparisons.
const sourceOrder = Symbol.for("@jiku-lang/jiku/source-order");
export function rememberKeyOrder(value: object, keys: readonly string[]) {
  if (keys.some(k => /^\d+$/.test(k))) {
    Object.defineProperty(value, sourceOrder, { value: [...new Set(keys)], configurable: true });
  }
}
export function sourceKeys(value: object): string[] {
  const order = (value as { [sourceOrder]?: string[] })[sourceOrder];
  const keys = Object.keys(value);
  if (!order) return keys;
  const rest = new Set(keys);
  return [...order.filter(k => rest.delete(k)), ...rest];
}

export const specTypeMaxLength = 100;
export const defaultSpecType = "spec";
/** The `version` every document carries (governance.md 2.1). */
export const specDocumentVersion = 1;

/**
 * Optional page metadata in canonical `.jiku` order. The `.jiku` conversion,
 * three-way merge and page patches all derive their field lists from here.
 * - `form`: how the value is written in `.jiku`.
 * - `default`: the value an omitted field compares as in merge. A field with a
 *   default may be `null`; a field without one is removed by a `null` patch.
 */
export const pageMetadataFields = {
  type: { form: "symbol", default: defaultSpecType },
  group_key: { form: "symbol", default: null },
  parent_key: { form: "symbol", default: null },
  sort_order: { form: "number", default: 0 },
  doc_status: { form: "symbol", default: null },
  source_commit: { form: "string", default: null },
  description: { form: "string" },
  lang: { form: "string" },
} as const satisfies Record<
  string,
  { form: "symbol" | "string" | "number"; default?: string | number | null }
>;
export type PageMetadataKey = keyof typeof pageMetadataFields;
export const pageMetadataKeys = Object.keys(
  pageMetadataFields,
) as PageMetadataKey[];
/** Metadata keys that have a merge default. */
export type DefaultedPageMetadataKey = {
  [K in PageMetadataKey]: (typeof pageMetadataFields)[K] extends {
    default: unknown;
  }
    ? K
    : never;
}[PageMetadataKey];
export function hasPageMetadataDefault(
  key: PageMetadataKey,
): key is DefaultedPageMetadataKey {
  return "default" in pageMetadataFields[key];
}
export const constitutionSpecType = "constitution";
export const glossarySpecType = "glossary";
export const maxSpecJikuLength = 1_000_000;
export const contextSpecTypes = [
  constitutionSpecType,
  glossarySpecType,
] as const;
export const baseBlockFieldKeys = [
  "type",
  ...(Object.keys(base) as (keyof typeof base)[]),
] as const;

/** `x-` followed by lowercase dotted segments, e.g. `x-gantt` or `x-acme.gantt`. */
export const extensionBlockTypePattern =
  /^x-[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/;
export type ExtensionBlockType = `x-${string}`;

export function isExtensionBlockType(
  value: unknown,
): value is ExtensionBlockType {
  return typeof value === "string" && extensionBlockTypePattern.test(value);
}

const extensionProperties = v.pipe(
  v.record(v.string(), jsonValue),
  v.description("拡張ブロックの属性（検証しない任意の JSON 値）。"),
);

const extensionSection = v.strictObject({
  kind: v.pipe(
    v.string(),
    v.regex(/^[A-Za-z_][A-Za-z0-9_-]*$/),
    v.description("セクションの種類（[kind ...] の kind）。"),
  ),
  id: v.optional(
    v.pipe(
      v.string(),
      v.regex(/^[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*)*$/),
    ),
  ),
  key: v.optional(v.string()),
  title: v.optional(text),
  properties: v.optional(extensionProperties),
});

export const extensionBlockSchema = v.pipe(
  v.strictObject({
    type: v.pipe(
      v.custom<ExtensionBlockType>(
        isExtensionBlockType,
        "拡張ブロックの type は x- で始まる小文字の名前（例: x-acme.gantt）にしてください。",
      ),
      v.description(
        "拡張ブロックの種別（x- 接頭辞、ドット区切りで名前空間を付けられる）。",
      ),
    ),
    id: base.id,
    title: base.title,
    properties: v.optional(extensionProperties),
    sections: v.optional(
      v.pipe(
        v.array(extensionSection),
        v.description("拡張ブロックの子セクション（記載順）。"),
      ),
    ),
  }),
  v.description(
    "標準 40 種以外の拡張ブロック。内容は検証せず保持し、レンダラーは汎用表示する。",
  ),
);
export type ExtensionBlock = v.InferOutput<typeof extensionBlockSchema>;

export function isExtensionBlock<T extends { readonly type: string }>(
  block: T,
): block is T & { readonly type: ExtensionBlockType } {
  return isExtensionBlockType(block.type);
}

/**
 * Well-formed BCP 47 language tag (language, optional script, region and
 * variants). Private-use and grandfathered tags are not accepted.
 */
export const specLangPattern =
  /^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?(?:-(?:[A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*$/;

/** Layer 2 page envelope entries shared across all block catalogs. */
export const pageMetadataSchemaEntries = {
  version: v.pipe(
    v.literal(specDocumentVersion),
    v.description("仕様スキーマのバージョン（1 固定）。"),
  ),
  spec_key: v.pipe(
    id,
    v.description(
      "プロジェクト内でページを一意に識別するキー（spec:// 参照に使用）。",
    ),
  ),
  type: v.optional(
    v.pipe(
      v.string(),
      v.trim(),
      v.minLength(1),
      v.maxLength(specTypeMaxLength),
      v.description(
        "ページ種別（通常は spec、共通用語集は glossary、プロジェクト憲法は constitution、その他任意種別）。",
      ),
    ),
  ),
  group_key: v.optional(
    v.pipe(
      v.nullable(specGroupKeySchema),
      v.description(
        "プロジェクトに登録済みの書類の括りキー（未分類へ戻す場合は null）。",
      ),
    ),
  ),
  parent_key: v.optional(
    v.pipe(
      v.nullable(id),
      v.description("親ページの spec_key（ルートへ戻す場合は null）。"),
    ),
  ),
  sort_order: v.optional(
    v.pipe(
      v.number(),
      v.safeInteger(),
      v.description("同じ親配下での並び順（整数、昇順）。"),
    ),
  ),
  doc_status: v.optional(
    v.pipe(
      v.nullable(v.picklist(docStatuses)),
      v.description(
        "仕様書のライフサイクル状態（draft / proposed / active / on_hold / deprecated / rejected、解除は null）。",
      ),
    ),
  ),
  source_commit: v.optional(
    v.pipe(
      v.nullable(sourceCommitSchema),
      v.description(
        "仕様の基準となるコードのコミット SHA またはタグ（最大100文字、解除は null）。",
      ),
    ),
  ),
  title: v.pipe(text, v.description("ページのタイトル。")),
  description: v.optional(
    v.pipe(text, v.description("ページ冒頭に表示する概要説明。")),
  ),
  lang: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(35, "lang は35文字以内で指定してください。"),
      v.regex(
        specLangPattern,
        "lang には BCP 47 の言語タグ（例: ja、en、zh-Hant-TW）を指定してください。",
      ),
      v.description("本文の自然言語（BCP 47 言語タグ）。表示時の言語指定に使う。"),
    ),
  ),
};
