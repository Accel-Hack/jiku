import * as v from "valibot";
import {
  base,
  baseWithDisplay,
  distinctIds,
  entries,
  extendedRef,
  groupDefinition,
  hasValidGroupRefs,
  id,
  itemScope,
  nonemptyStrings,
  text,
  titled,
  unique,
} from "./block-fields";

export const maxDataModelTables = 200;
export const maxDataModelGroups = 50;

export const sqlIdentPattern = /^[A-Za-z][A-Za-z0-9_]*$/;
const name = v.pipe(text, v.regex(sqlIdentPattern));
const names = v.pipe(v.array(name), v.minLength(1), v.check(unique));

const columns = v.pipe(
  v.array(
    v.strictObject({
      name,
      type: text,
      nullable: v.boolean(),
      default: v.optional(text),
      check: v.optional(text),
      enum: v.optional(
        v.pipe(
          nonemptyStrings,
          v.check(unique, "列挙値が重複しています。"),
          v.metadata({ uniqueItems: true }),
        ),
      ),
      description: v.optional(text),
    }),
  ),
  v.minLength(1),
  v.check(
    (items) => unique(items.map((c) => c.name)),
    "カラム名が重複しています。",
  ),
);
export const fkActions = [
  "CASCADE",
  "RESTRICT",
  "NO ACTION",
  "SET NULL",
  "SET DEFAULT",
] as const;
export type FkAction = (typeof fkActions)[number];
const fkAction = v.picklist(fkActions);
const tableIndex = v.pipe(
  v.strictObject({
    name,
    description: v.optional(text),
    columns: v.optional(names),
    expression: v.optional(text),
    where: v.optional(text),
    unique: v.optional(v.boolean()),
  }),
  v.check(
    (ix) => Boolean(ix.columns) !== Boolean(ix.expression),
    "索引には columns または expression のいずれか一方のみを指定してください。",
  ),
  v.metadata({
    oneOf: [{ required: ["columns"] }, { required: ["expression"] }],
  }),
);
const table = v.strictObject({
  name,
  group: v.optional(id),
  scope: v.optional(itemScope),
  description: v.optional(text),
  columns,
  primary_key: names,
  indexes: v.optional(v.array(tableIndex)),
  foreign_keys: v.optional(
    v.array(
      v.strictObject({
        columns: names,
        table: name,
        references: names,
        on_update: v.optional(fkAction),
        on_delete: v.optional(fkAction),
      }),
    ),
  ),
});
type DataModelTable = v.InferOutput<typeof table>;
type DataModelForeignKey = NonNullable<DataModelTable["foreign_keys"]>[number];

export function unconditionalUniqueKeys(tableDef: {
  primary_key: readonly string[];
  indexes?: readonly {
    unique?: boolean;
    where?: string;
    columns?: readonly string[];
  }[];
}): readonly (readonly string[])[] {
  return [
    tableDef.primary_key,
    ...(tableDef.indexes ?? []).flatMap((ix) =>
      ix.unique && !ix.where && ix.columns ? [ix.columns] : [],
    ),
  ];
}

export function foreignKeySignature(fk: {
  columns: readonly string[];
  table: string;
  references: readonly string[];
}): string {
  return JSON.stringify([fk.columns, fk.table, fk.references]);
}

function isValidForeignKey(
  fk: DataModelForeignKey,
  byColumn: ReadonlyMap<string, DataModelTable["columns"][number]>,
  byName: ReadonlyMap<string, DataModelTable>,
): boolean {
  const target = byName.get(fk.table);
  if (
    !target ||
    fk.columns.length !== fk.references.length ||
    !fk.columns.every((k) => byColumn.has(k))
  ) {
    return false;
  }
  return unconditionalUniqueKeys(target).some(
    (key) =>
      key.length === fk.references.length &&
      key.every((column) => fk.references.includes(column)),
  );
}

function isValidDataModel(tables: readonly DataModelTable[]): boolean {
  const byName = new Map(tables.map((t) => [t.name, t]));
  if (byName.size !== tables.length) return false;
  return tables.every((t) => {
    const byColumn = new Map(t.columns.map((c) => [c.name, c]));
    return (
      unique((t.indexes ?? []).map((ix) => ix.name)) &&
      unique((t.foreign_keys ?? []).map(foreignKeySignature)) &&
      t.primary_key.every((k) => byColumn.get(k)?.nullable === false) &&
      (t.indexes ?? []).every(
        (ix) => !ix.columns || ix.columns.every((k) => byColumn.has(k)),
      ) &&
      (t.foreign_keys ?? []).every((fk) =>
        isValidForeignKey(fk, byColumn, byName),
      )
    );
  });
}

const dataModelPhysical = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      view: v.optional(
        v.pipe(
          v.picklist(["overview", "diagram", "tables", "ddl", "types"]),
          v.description(
            "初期表示モード（overview / diagram / tables / ddl / types）。",
          ),
        ),
      ),
    }),
    type: v.literal("data_model"),
    mode: v.literal("physical"),
    groups: v.optional(
      v.pipe(
        entries(groupDefinition, maxDataModelGroups),
        v.description("テーブルをドメイン単位でまとめるグループ定義一覧。"),
      ),
    ),
    tables: v.pipe(
      v.array(table),
      v.minLength(1),
      v.maxLength(maxDataModelTables),
      v.description("物理テーブル定義一覧（主キー・索引・外部キーを含む）。"),
    ),
  }),
  v.description("物理データモデル（テーブル定義・ER 図・DDL・型定義を生成）。"),
  v.check(
    ({ tables }) => isValidDataModel(tables),
    "テーブル名、主キー・索引のカラム、外部キーと参照先の一意キーを確認してください。",
  ),
  v.check(
    ({ groups, tables }) => hasValidGroupRefs(groups, tables),
    "グループ ID の重複または未定義グループの参照を確認してください。",
  ),
);

const cardinality = v.picklist(["0..1", "1", "0..*", "1..*"]);
const dataModelLogical = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("data_model"),
    mode: v.literal("logical"),
    entities: v.pipe(
      entries(
        v.strictObject({
          ...titled,
          description: v.optional(text),
          attributes: v.optional(nonemptyStrings),
          ref: v.optional(extendedRef),
        }),
      ),
      v.description("概念エンティティ一覧。"),
    ),
    relations: v.pipe(
      v.array(
        v.strictObject({
          from: id,
          to: id,
          title: text,
          from_count: cardinality,
          to_count: cardinality,
        }),
      ),
      v.description("エンティティ間の関連と多重度。"),
    ),
  }),
  v.description("論理 ER 図（概念エンティティと多重度の関連を記述）。"),
  v.check((b) => {
    const ids = new Set(b.entities.map((e) => e.id));
    return (
      distinctIds(b.entities) &&
      b.relations.every((r) => ids.has(r.from) && ids.has(r.to))
    );
  }, "エンティティ ID と関連先を確認してください。"),
);

export const dataModel = v.variant("mode", [
  dataModelPhysical,
  dataModelLogical,
]);

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isJsonValue(input: unknown, parents = new Set<object>()): boolean {
  if (input === null || typeof input === "boolean" || typeof input === "string")
    return true;
  if (typeof input === "number") return Number.isFinite(input);
  if (typeof input !== "object" || parents.has(input)) return false;
  if (!Array.isArray(input) && !isPlainObject(input)) return false;
  parents.add(input);
  const valid = Object.values(input).every((value) =>
    isJsonValue(value, parents),
  );
  parents.delete(input);
  return valid;
}

export const jsonValue = v.pipe(
  v.unknown(),
  v.check(
    (value) => isJsonValue(value),
    "JSON で表現できる値を指定してください。",
  ),
);
export const media = v.strictObject({
  schema: v.pipe(
    jsonValue,
    v.description("ペイロード構造を表す JSON Schema。"),
    v.check(
      (value) =>
        typeof value === "boolean" ||
        (value !== null && typeof value === "object" && !Array.isArray(value)),
      "JSON Schema はオブジェクトか真偽値で指定してください。",
    ),
    v.metadata({ type: ["object", "boolean"] }),
  ),
  example: v.optional(
    v.pipe(jsonValue, v.description("JSON 等の具体的なペイロード例。")),
  ),
});
export const mediaTypePattern =
  /^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/;
const content = v.pipe(
  v.record(v.pipe(text, v.regex(mediaTypePattern)), media),
  v.minEntries(1),
);
const header = v.strictObject({
  name: text,
  type: text,
  description: v.optional(text),
  example: v.optional(text),
});
export const httpMethods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
  "TRACE",
] as const;
export const apiParameterLocations = [
  "path",
  "query",
  "header",
  "cookie",
] as const;
export type ApiParameterLocation = (typeof apiParameterLocations)[number];
export function apiParameterKey(param: { in: string; name: string }): string {
  return JSON.stringify([
    param.in,
    param.in === "header" ? param.name.toLowerCase() : param.name,
  ]);
}

/**
 * Extracts unique `{param}` placeholder names from an API path template.
 * Returns `null` when braces are unmatched, nested, empty, contain invalid
 * whitespace/slash characters, or repeat the same parameter name.
 */
export function extractApiPathParams(path: string): string[] | null {
  const names: string[] = [];
  const seen = new Set<string>();
  let i = 0;
  while (i < path.length) {
    const ch = path[i];
    if (ch === "}") return null;
    if (ch === "{") {
      const close = path.indexOf("}", i + 1);
      if (close === -1) return null;
      const name = path.slice(i + 1, close);
      if (!name || /[{}\s/]/.test(name) || seen.has(name)) return null;
      seen.add(name);
      names.push(name);
      i = close + 1;
      continue;
    }
    i += 1;
  }
  return names;
}

function hasConsistentApiPathParams(
  path: string,
  parameters: readonly { in: ApiParameterLocation; name: string }[] | undefined,
): boolean {
  const templateNames = extractApiPathParams(path);
  if (templateNames === null) return false;
  const declaredPathNames = (parameters ?? [])
    .filter((p) => p.in === "path")
    .map((p) => p.name);
  if (templateNames.length !== declaredPathNames.length) return false;
  const declaredSet = new Set(declaredPathNames);
  return templateNames.every((name) => declaredSet.has(name));
}

export const responseStatusPattern = /^(?:[1-5][0-9]{2}|default)$/;
export const apiOperation = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("api_operation"),
    description: v.optional(v.pipe(text, v.description("API の概要説明。"))),
    method: v.pipe(v.picklist(httpMethods), v.description("HTTP メソッド。")),
    path: v.pipe(
      text,
      v.startsWith("/"),
      v.description(
        "スラッシュ始まりのエンドポイントパス（{param} は parameters の in: path と一致させる）。",
      ),
    ),
    authentication: v.optional(
      v.pipe(text, v.description("必要な認証方式・認可条件。")),
    ),
    common_response_refs: v.optional(
      v.pipe(
        entries(extendedRef),
        v.description("共通エラー・応答定義への参照一覧。"),
      ),
    ),
    parameters: v.optional(
      v.pipe(
        entries(
          v.strictObject({
            ...header.entries,
            in: v.picklist(apiParameterLocations),
            required: v.boolean(),
          }),
        ),
        v.description("パス・クエリ・ヘッダー・Cookie パラメータ定義一覧。"),
        v.check(
          (params) =>
            params.every((p) => p.in !== "path" || p.required) &&
            unique(params.map(apiParameterKey)),
          "パラメータが重複しているか、パス引数が必須になっていません。",
        ),
      ),
    ),
    request_body: v.optional(
      v.pipe(
        v.strictObject({
          description: v.optional(text),
          required: v.optional(v.boolean()),
          content,
        }),
        v.description("リクエストボディのメディアタイプ別スキーマと例。"),
      ),
    ),
    responses: v.pipe(
      v.record(
        v.pipe(v.string(), v.regex(responseStatusPattern)),
        v.strictObject({
          description: text,
          content: v.optional(content),
          headers: v.optional(entries(header)),
          error_ref: v.optional(extendedRef),
        }),
      ),
      v.minEntries(1, "応答を1件以上指定してください。"),
      v.description("HTTP ステータスコード（または default）ごとの応答仕様。"),
    ),
  }),
  v.description(
    "REST / HTTP API エンドポイント仕様（メソッド・パス・入出力・応答コード）。",
  ),
  v.check(
    (op) => hasConsistentApiPathParams(op.path, op.parameters),
    "path 内の {パラメータ} と parameters（in: path）の定義を過不足なく一致させてください。",
  ),
);
export const errorRetryValues = [
  "none",
  "after_correction",
  "after_recovery",
] as const;
export type ErrorRetry = (typeof errorRetryValues)[number];
export const errorDefinition = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("error_definition"),
    cause: v.pipe(text, v.description("エラーが発生する条件・原因。")),
    message: v.pipe(text, v.description("利用者または呼び出し元へ返す文言。")),
    audience: v.optional(
      v.pipe(text, v.description("通知対象（利用者・管理者・開発者等）。")),
    ),
    retry: v.pipe(
      v.picklist(errorRetryValues),
      v.description("再試行可否（none / after_correction / after_recovery）。"),
    ),
    recovery: v.optional(v.pipe(text, v.description("復旧・対処手順。"))),
  }),
  v.description("エラーコード仕様（発生条件・文言・再試行方針・対処）。"),
);
