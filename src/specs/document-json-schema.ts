import { toJsonSchema } from "@valibot/to-json-schema";
import { type Block, documentSchema } from "./document";
import { blockSearchTypeLabels } from "./block-labels";

export const documentJsonSchema = toJsonSchema(documentSchema, {
  target: "draft-2020-12",
  // Custom predicates and string normalization run in parseSpecJiku.
  ignoreActions: ["check", "raw_check", "trim"],
});

type JsonSchemaObject = Record<string, unknown>;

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
  const props = (documentJsonSchema as JsonSchemaObject).properties as
    | JsonSchemaObject
    | undefined;
  const blocks = props?.blocks as JsonSchemaObject | undefined;
  const items = blocks?.items as JsonSchemaObject | undefined;
  return Array.isArray(items?.oneOf) ? items.oneOf : [];
}

export const specBlockTypes: readonly Block["type"][] = getBlockVariants()
  .map((variant) => extractVariantBlockType(variant))
  .filter((t): t is Block["type"] => t !== null);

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
