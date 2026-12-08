import type { Block } from "./document";

/** Layer 3 block pack classification (zero cross-pack dependencies). */
export const BLOCK_PACKS = ["base", "software", "embedded"] as const;
export type BlockPack = (typeof BLOCK_PACKS)[number];

/** Lowering table categories matching `spec/lowering.{jp,en}.md` section 4. */
export const LOWERING_CATEGORIES = [
  "flat",
  "item_list",
  "nested_map",
  "diagram_matrix",
] as const;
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
 * Single-source-of-truth manifest for all 40 standard Layer 3 blocks.
 * Pack counts: base (15) + software (24) + embedded (1) = 40.
 * Lowering counts: flat (6) + item_list (12) + nested_map (12) + diagram_matrix (10) = 40.
 */
export const blockManifest = [
  // --- base pack (15) ---
  {
    type: "markdown",
    pack: "base",
    loweringCategory: "flat",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "callout",
    pack: "base",
    loweringCategory: "flat",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "html",
    pack: "base",
    loweringCategory: "flat",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "split_view",
    pack: "base",
    loweringCategory: "flat",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "links",
    pack: "base",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "disclosure",
    pack: "base",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "checklist",
    pack: "base",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "open_questions",
    pack: "base",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "glossary_items",
    pack: "base",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "code_tabs",
    pack: "base",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "image",
    pack: "base",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "diagram",
    pack: "base",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "compare",
    pack: "base",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "table",
    pack: "base",
    loweringCategory: "nested_map",
    statements: ["property", "pipe_row", "pipe_sep"],
    elementMerge: "none",
  },
  {
    type: "decision_table",
    pack: "base",
    loweringCategory: "diagram_matrix",
    statements: ["property", "pipe_row", "pipe_sep"],
    elementMerge: "none",
  },

  // --- software pack (24) ---
  {
    type: "error_definition",
    pack: "software",
    loweringCategory: "flat",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "event_contract",
    pack: "software",
    loweringCategory: "flat",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "field_definitions",
    pack: "software",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "runbook",
    pack: "software",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "config_definitions",
    pack: "software",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "requirements",
    pack: "software",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "impact_analysis",
    pack: "software",
    loweringCategory: "item_list",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "record_layout",
    pack: "software",
    loweringCategory: "item_list",
    discriminator: "format",
    variants: ["fixed", "delimited"],
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "acceptance_criteria",
    pack: "software",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "none",
    orderedProperties: [{ sectionKind: "case", prefix: "input" }],
  },
  {
    type: "api_operation",
    pack: "software",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "use_case",
    pack: "software",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "slo_targets",
    pack: "software",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "decision_record",
    pack: "software",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "report_layout",
    pack: "software",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "none",
  },
  {
    type: "screen_layout",
    pack: "software",
    loweringCategory: "nested_map",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "state_transitions",
    pack: "software",
    loweringCategory: "diagram_matrix",
    discriminator: "mode",
    variants: ["single", "multi"],
    statements: ["property", "edge"],
    elementMerge: "all",
  },
  {
    type: "screen_flow",
    pack: "software",
    loweringCategory: "diagram_matrix",
    statements: ["property", "edge"],
    elementMerge: "all",
  },
  {
    type: "data_model",
    pack: "software",
    loweringCategory: "diagram_matrix",
    discriminator: "mode",
    variants: ["physical", "logical"],
    statements: ["property", "edge", "pipe_row", "pipe_sep"],
    elementMerge: "all",
  },
  {
    type: "job_flow",
    pack: "software",
    loweringCategory: "diagram_matrix",
    statements: ["property", "edge"],
    elementMerge: "all",
  },
  {
    type: "crud_matrix",
    pack: "software",
    loweringCategory: "diagram_matrix",
    statements: ["property"],
    elementMerge: "all",
    orderedProperties: [{ sectionKind: "function", prefix: "access" }],
  },
  {
    type: "permission_matrix",
    pack: "software",
    loweringCategory: "diagram_matrix",
    statements: ["property"],
    elementMerge: "all",
  },
  {
    type: "architecture",
    pack: "software",
    loweringCategory: "diagram_matrix",
    discriminator: "mode",
    variants: ["logical", "environments"],
    statements: ["property", "edge"],
    elementMerge: "all",
  },
  {
    type: "swimlane",
    pack: "software",
    loweringCategory: "diagram_matrix",
    statements: ["property", "edge"],
    elementMerge: "all",
  },
  {
    type: "data_flow",
    pack: "software",
    loweringCategory: "diagram_matrix",
    discriminator: "mode",
    variants: ["pipeline", "mapping"],
    statements: ["property", "edge"],
    elementMerge: "partial",
    elementMergeVariants: ["pipeline"],
  },

  // --- embedded pack (1) ---
  {
    type: "embedded_diagram",
    pack: "embedded",
    loweringCategory: "nested_map",
    discriminator: "mode",
    variants: [
      "timing",
      "bits",
      "execution",
      "memory",
      "communication",
    ],
    statements: ["property"],
    elementMerge: "none",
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
