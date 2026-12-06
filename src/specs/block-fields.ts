import * as v from "valibot";
import {
  hasOnlyValidMarkdownImages,
  specAssetFilenamePattern,
  specAssetMaxFilenameLength,
} from "./markdown-images";
import { isExtendedReference, specKeyPattern, specReference } from "./spec-uri";

const maxBlockEntries = 200;

export const text = v.pipe(
  v.string(),
  v.nonEmpty("空の文字列は使えません。"),
  v.check((s) => s.trim().length > 0),
);
export const markdownBody = v.pipe(
  text,
  v.check(
    (body) => hasOnlyValidMarkdownImages(body),
    "Markdown 内の画像はアップロード済みアセット（![代替文](asset:ファイル名.png) 形式、空でない代替文、128 文字以内の PNG/JPEG/WebP/SVG）のみ指定できます。",
  ),
);
export const specAssetFilename = v.pipe(
  text,
  v.description(
    "アップロード済み画像アセットのファイル名（英数字始まりの .png / .jpg / .jpeg / .webp / .svg、128 文字以内）。",
  ),
  v.maxLength(
    specAssetMaxFilenameLength,
    `画像ファイル名は ${specAssetMaxFilenameLength} 文字以内で指定してください。`,
  ),
  v.regex(
    specAssetFilenamePattern,
    "画像ファイル名は英数字始まりの .png / .jpg / .jpeg / .webp / .svg を指定してください。",
  ),
);
export const id = v.pipe(
  text,
  v.description("英字始まりの識別子（半角英数字・ハイフン・下線）。"),
  v.regex(specKeyPattern, "ID は英字で始まる英数字・ハイフン・下線です。"),
);
export const specRef = v.pipe(
  text,
  v.description(
    "同一プロジェクト内の spec://ページキー[#ブロック[.項目]] 参照。",
  ),
  v.regex(
    specReference,
    "spec://ページキー またはブロック・項目を含む spec:// 参照 を指定してください。",
  ),
);
export const extendedRef = v.pipe(
  text,
  v.description(
    "spec://ページキー[#ブロック[.項目]]、http(s)://URL、または code://相対パス[#L開始[-L終了]] の参照。",
  ),
  v.check(
    isExtendedReference,
    "spec://・http(s)://・code:// のいずれかの参照を指定してください。",
  ),
);
export const strings = v.array(text);
export const nonemptyStrings = v.pipe(strings, v.minLength(1));
export const positiveInteger = v.pipe(v.number(), v.integer(), v.minValue(1));

export function unique<T>(values: readonly T[]) {
  return new Set(values).size === values.length;
}
export function distinctIds(items: readonly { id: string }[]) {
  return unique(items.map((item) => item.id));
}

export const itemScopes = ["local", "shared"] as const;
export type ItemScope = (typeof itemScopes)[number];
export const itemScope = v.pipe(
  v.picklist(itemScopes),
  v.description(
    "要素のスコープ（local: グループ内固有 / shared: 複数グループ共通）。",
  ),
);

export const groupDefinition = v.pipe(
  v.strictObject({
    id,
    title: v.pipe(text, v.description("グループの表示名。")),
    description: v.optional(
      v.pipe(text, v.description("グループの概要説明。")),
    ),
  }),
  v.description("図表内の要素を束ねるグループ定義。"),
);

export function hasValidGroupRefs(
  groups: readonly { id: string }[] | undefined,
  items: readonly { group?: string }[],
): boolean {
  if (!groups) return items.every((item) => item.group === undefined);
  if (!distinctIds(groups)) return false;
  const ids = new Set(groups.map((g) => g.id));
  return items.every((item) => !item.group || ids.has(item.group));
}

export const baseDisplayFields = {
  menu_group: v.optional(
    v.pipe(
      text,
      v.description("ページ内目次で同じ見出しの下にまとめるグループ名。"),
    ),
  ),
};

export const baseDisplaySchema = v.optional(
  v.pipe(
    v.strictObject(baseDisplayFields),
    v.description("目次グループや初期ビューなどの表示制御オプション。"),
  ),
);

export const base = {
  id: v.pipe(
    id,
    v.description(
      "ページ内で一意の不変ブロック ID（リンク先アンカーに使用）。",
    ),
  ),
  title: v.pipe(
    text,
    v.description("ブロックの見出し（読者に表示される名称）。"),
  ),
  display: baseDisplaySchema,
};

export function baseWithDisplay<const T extends v.ObjectEntries>(extra: T) {
  return {
    id: base.id,
    title: base.title,
    display: v.optional(
      v.pipe(
        v.strictObject({ ...baseDisplayFields, ...extra }),
        v.description("目次グループや初期ビューなどの表示制御オプション。"),
      ),
    ),
  };
}

export const titled = {
  id,
  title: v.pipe(text, v.description("項目の表示名。")),
};

export function entries<T extends v.GenericSchema>(
  schema: T,
  maxLength = maxBlockEntries,
) {
  return v.pipe(v.array(schema), v.minLength(1), v.maxLength(maxLength));
}
