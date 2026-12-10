import { toJsonSchema } from "@valibot/to-json-schema";
import {
  type Block,
  extensionBlockTypePattern,
  standardBlocksDocumentSchema,
} from "./document";
import { blockSearchTypeLabels } from "./block-labels";

type JsonSchemaObject = Record<string, unknown>;

/**
 * Stable identifier of the `version = 1` document schema. A breaking change
 * (`version = 2`) gets a new file and identifier (governance.md 2.1).
 */
export const documentJsonSchemaId =
  "https://raw.githubusercontent.com/Accel-Hack/jiku/main/spec/document.schema.json";

const extensionPropertiesJsonSchema = {
  type: "object",
  additionalProperties: {},
  description: "拡張ブロックの属性（検証しない任意の JSON 値）。",
};

/** JSON Schema of `x-` extension blocks (see spec/governance.md 2.3). */
export const extensionBlockJsonSchema: JsonSchemaObject = {
  type: "object",
  properties: {
    type: {
      type: "string",
      pattern: extensionBlockTypePattern.source,
      description:
        "拡張ブロックの種別（x- 接頭辞、ドット区切りで名前空間を付けられる）。",
    },
    id: {
      type: "string",
      pattern: "^[A-Za-z][A-Za-z0-9_-]*$",
      description: "ページ内で一意の不変ブロック ID（リンク先アンカーに使用）。",
    },
    title: {
      type: "string",
      minLength: 1,
      description: "ブロックの見出し（読者に表示される名称）。",
    },
    properties: extensionPropertiesJsonSchema,
    sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", pattern: "^[A-Za-z_][A-Za-z0-9_-]*$" },
          id: { type: "string" },
          key: { type: "string" },
          title: { type: "string", minLength: 1 },
          properties: extensionPropertiesJsonSchema,
        },
        required: ["kind"],
        additionalProperties: false,
      },
      description: "拡張ブロックの子セクション（記載順）。",
    },
  },
  required: ["type", "id", "title"],
  additionalProperties: false,
  description:
    "標準 40 種以外の拡張ブロック。内容は検証せず保持し、レンダラーは汎用表示する。",
};

function buildDocumentJsonSchema(): JsonSchemaObject {
  const schema = toJsonSchema(standardBlocksDocumentSchema, {
    target: "draft-2020-12",
    // Custom predicates and string normalization run in parseSpecJiku.
    ignoreActions: ["check", "raw_check", "trim"],
  }) as JsonSchemaObject;
  const blocks = (schema.properties as JsonSchemaObject).blocks as JsonSchemaObject;
  const items = blocks.items as JsonSchemaObject;
  (items.oneOf as unknown[]).push(extensionBlockJsonSchema);
  return {
    $id: documentJsonSchemaId,
    ...schema,
  };
}

let cachedDocumentJsonSchema: JsonSchemaObject | undefined;

export function getDocumentJsonSchema(): JsonSchemaObject {
  if (!cachedDocumentJsonSchema) {
    cachedDocumentJsonSchema = buildDocumentJsonSchema();
  }
  return cachedDocumentJsonSchema;
}

export const documentJsonSchema: JsonSchemaObject = new Proxy(
  {} as JsonSchemaObject,
  {
    get(_target, prop, receiver) {
      return Reflect.get(getDocumentJsonSchema(), prop, receiver);
    },
    has(_target, prop) {
      return Reflect.has(getDocumentJsonSchema(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(getDocumentJsonSchema());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(getDocumentJsonSchema(), prop);
    },
    getPrototypeOf() {
      return Reflect.getPrototypeOf(getDocumentJsonSchema());
    },
  },
);

function extractVariantBlockType(variant: unknown): Block["type"] | null {
  if (!variant || typeof variant !== "object") return null;
  const obj = variant as JsonSchemaObject;
  const props = obj.properties as JsonSchemaObject | undefined;
  const direct = (props?.type as JsonSchemaObject | undefined)?.const;
  if (typeof direct === "string") return direct as Block["type"];
  const nested = obj.oneOf as unknown[] | undefined;
  if (Array.isArray(nested) && nested.length > 0) {
    return extractVariantBlockType(nested[0]);
  }
  return null;
}

function getBlockVariants(): unknown[] {
  const props = getDocumentJsonSchema().properties as
    | JsonSchemaObject
    | undefined;
  const blocks = props?.blocks as JsonSchemaObject | undefined;
  const items = blocks?.items as JsonSchemaObject | undefined;
  return Array.isArray(items?.oneOf) ? items.oneOf : [];
}

export const specBlockTypes: readonly Block["type"][] = Object.keys(
  blockSearchTypeLabels,
) as Block["type"][];

const specBlockTypeSet = new Set<string>(specBlockTypes);

export function isKnownSpecBlockType(value: string): value is Block["type"] {
  return specBlockTypeSet.has(value);
}

export function listSpecBlockTypeSummaries(): {
  type: Block["type"];
  label: string;
}[] {
  return specBlockTypes.map((type) => ({
    type,
    label: blockSearchTypeLabels[type],
  }));
}

export function filterDocumentJsonSchema(blockTypes: readonly string[]): {
  schema: JsonSchemaObject;
  included_block_types: Block["type"][];
  unknown_block_types: string[];
} {
  const requested = new Set<string>();
  const unknown: string[] = [];
  for (const raw of blockTypes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (specBlockTypeSet.has(trimmed)) {
      requested.add(trimmed);
    } else if (!unknown.includes(trimmed)) {
      unknown.push(trimmed);
    }
  }

  const allVariants = getBlockVariants();
  const filteredVariants = allVariants.filter((variant) => {
    const bt = extractVariantBlockType(variant);
    return bt !== null && requested.has(bt);
  });
  const includedTypes = filteredVariants
    .map((variant) => extractVariantBlockType(variant))
    .filter((t): t is Block["type"] => t !== null);

  const root = documentJsonSchema as JsonSchemaObject;
  const rootProps = (root.properties ?? {}) as JsonSchemaObject;
  const blocksSchema = (rootProps.blocks ?? {}) as JsonSchemaObject;
  const itemsSchema = (blocksSchema.items ?? {}) as JsonSchemaObject;

  const { oneOf: _ignoredOneOf, ...restItemsSchema } = itemsSchema;
  const schema: JsonSchemaObject = {
    ...root,
    properties: {
      ...rootProps,
      blocks: {
        ...blocksSchema,
        items:
          filteredVariants.length > 0
            ? {
                ...restItemsSchema,
                oneOf: filteredVariants,
              }
            : {
                ...restItemsSchema,
                not: {},
              },
      },
    },
  };

  return {
    schema,
    included_block_types: includedTypes,
    unknown_block_types: unknown,
  };
}
