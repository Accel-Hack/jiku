import type { Block } from "./document";

/** Layer 3 block pack classification (zero cross-pack dependencies). */
export const BLOCK_PACKS = ["core", "contracts"] as const;
export type BlockPack = (typeof BLOCK_PACKS)[number];

/** Lowering table categories matching `spec/lowering.{jp,en}.md` section 4. */
export const LOWERING_CATEGORIES = ["nested_map", "diagram_matrix"] as const;
export type LoweringCategory = (typeof LOWERING_CATEGORIES)[number];

/** Layer 1 statement primitive kinds (kept synced with `JIKU_STATEMENT_KINDS`). */
export type BlockStatementKind = "property" | "edge" | "pipe_row" | "pipe_sep";

export type ElementMergeSupport = "none" | "all" | "partial";

export type BlockManifestEntry = {
  readonly type: Block["type"];
  readonly pack: BlockPack;
  readonly loweringCategory: LoweringCategory;
  readonly discriminator?: "mode" | "format";
  readonly variants?: readonly string[];
  readonly statements: readonly BlockStatementKind[];
  readonly elementMerge: ElementMergeSupport;
  readonly elementMergeVariants?: readonly string[];
  readonly orderedProperties?: ReadonlyArray<{
    readonly sectionKind: string;
    readonly prefix: string;
  }>;
};

/**
 * Single-source-of-truth manifest for all 6 standard Layer 3 blocks.
 * Pack counts: core (4) + contracts (2) = 6.
 * Lowering counts: nested_map (2) + diagram_matrix (4) = 6.
 */
export const blockManifest = [
  // --- core pack (4) ---
  {
    type: "decision_table",
    pack: "core",
    loweringCategory: "diagram_matrix",
    statements: ["property", "pipe_row", "pipe_sep"],
    elementMerge: "all",
  },
  {
    type: "acceptance_criteria",
    pack: "core",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "all",
    orderedProperties: [{ sectionKind: "case", prefix: "input" }],
  },
  {
    type: "state_transitions",
    pack: "core",
    loweringCategory: "diagram_matrix",
    discriminator: "mode",
    variants: ["single", "multi"],
    statements: ["property", "edge"],
    elementMerge: "all",
  },
  {
    type: "permission_matrix",
    pack: "core",
    loweringCategory: "diagram_matrix",
    statements: ["property"],
    elementMerge: "all",
  },

  // --- contracts pack (2) ---
  {
    type: "api_operation",
    pack: "contracts",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "data_model",
    pack: "contracts",
    loweringCategory: "diagram_matrix",
    discriminator: "mode",
    variants: ["physical", "logical"],
    statements: ["property", "edge", "pipe_row", "pipe_sep"],
    elementMerge: "all",
  },
] as const satisfies readonly BlockManifestEntry[];

export const blockManifestByType: ReadonlyMap<
  Block["type"],
  BlockManifestEntry
> = new Map(blockManifest.map((entry) => [entry.type, entry]));

export function blockTypesByPack(pack: BlockPack): Block["type"][] {
  return blockManifest
    .filter((entry) => entry.pack === pack)
    .map((entry) => entry.type);
}
