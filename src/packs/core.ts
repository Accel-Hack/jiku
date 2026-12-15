import { blockManifestByType } from "../specs/block-manifest";
import type {
  JikuBlockDefinition,
  JikuBlockPack,
} from "../specs/jiku/pack-registry";

/**
 * The 4 Core Behavior blocks that form the minimal, verifiable heart of Jiku.
 */
export const CORE_BLOCK_TYPES = [
  "state_transitions",
  "decision_table",
  "permission_matrix",
  "acceptance_criteria",
] as const;

export type CoreBlockType = (typeof CORE_BLOCK_TYPES)[number];

const coreBlockDefinitions: readonly JikuBlockDefinition[] =
  CORE_BLOCK_TYPES.map((type) => {
    const manifest = blockManifestByType.get(type);
    return {
      type,
      ...(manifest?.orderedProperties
        ? { orderedProperties: manifest.orderedProperties }
        : {}),
    };
  });

/** Official Jiku Core Behavior Pack (4 verifiable behavior blocks). */
export const corePack: JikuBlockPack = {
  name: "@jiku-lang/pack-core",
  version: "1.0.0",
  description:
    "Core verifiable behavioral blocks: state_transitions, decision_table, permission_matrix, and acceptance_criteria.",
  blocks: coreBlockDefinitions,
};
