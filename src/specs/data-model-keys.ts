/**
 * Layer 3 `software` pack (`data_model` physical mode) table unique-key helper.
 * Kept Valibot-free so renderers and importers can inspect uniqueness without
 * pulling in Valibot schemas.
 */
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
