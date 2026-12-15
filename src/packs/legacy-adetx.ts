import { blockManifestByType } from "../specs/block-manifest";
import type {
  JikuBlockDefinition,
  JikuBlockPack,
} from "../specs/jiku/pack-registry";

/**
 * The 34 legacy ADeT X documentation, design, and embedded blocks scheduled
 * to move to `@adetx/spec-packs` in Jiku v2.0 (Phase 4).
 */
export const LEGACY_ADETX_BLOCK_TYPES = [
  // base documentation & layout blocks (14)
  "markdown",
  "callout",
  "html",
  "split_view",
  "links",
  "disclosure",
  "checklist",
  "open_questions",
  "glossary_items",
  "code_tabs",
  "image",
  "diagram",
  "compare",
  "table",
  // software design & enterprise catalog blocks (19)
  "error_definition",
  "event_contract",
  "field_definitions",
  "runbook",
  "config_definitions",
  "requirements",
  "impact_analysis",
  "record_layout",
  "use_case",
  "slo_targets",
  "decision_record",
  "report_layout",
  "screen_layout",
  "screen_flow",
  "job_flow",
  "crud_matrix",
  "architecture",
  "swimlane",
  "data_flow",
  // embedded hardware diagram block (1)
  "embedded_diagram",
] as const;

export type LegacyAdetxBlockType = (typeof LEGACY_ADETX_BLOCK_TYPES)[number];

const legacyAdetxBlockDefinitions: readonly JikuBlockDefinition[] =
  LEGACY_ADETX_BLOCK_TYPES.map((type) => {
    const manifest = blockManifestByType.get(type);
    return {
      type,
      ...(manifest?.orderedProperties
        ? { orderedProperties: manifest.orderedProperties }
        : {}),
    };
  });

/**
 * Legacy ADeT X Block Pack (34 blocks).
 * @deprecated Migrates to `@adetx/spec-packs` in Jiku v2.0.
 */
export const legacyAdetxPack: JikuBlockPack = {
  name: "@jiku-lang/pack-legacy-adetx",
  version: "1.0.0",
  description:
    "Legacy 34 documentation, UI design, architecture, and embedded blocks kept for v1 compatibility ahead of ADeT X migration.",
  blocks: legacyAdetxBlockDefinitions,
};
