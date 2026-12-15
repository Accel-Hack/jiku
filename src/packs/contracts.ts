import { blockManifestByType } from "../specs/block-manifest";
import type {
  JikuBlockDefinition,
  JikuBlockPack,
} from "../specs/jiku/pack-registry";

/**
 * The 2 Official Contracts blocks enabling API/DB contract drift detection.
 */
export const CONTRACTS_BLOCK_TYPES = ["api_operation", "data_model"] as const;

export type ContractsBlockType = (typeof CONTRACTS_BLOCK_TYPES)[number];

const contractsBlockDefinitions: readonly JikuBlockDefinition[] =
  CONTRACTS_BLOCK_TYPES.map((type) => {
    const manifest = blockManifestByType.get(type);
    return {
      type,
      ...(manifest?.orderedProperties
        ? { orderedProperties: manifest.orderedProperties }
        : {}),
    };
  });

/** Official Jiku Contracts Pack (`api_operation`, `data_model`). */
export const contractsPack: JikuBlockPack = {
  name: "@jiku-lang/pack-contracts",
  version: "1.0.0",
  description:
    "Official contract blocks for OpenAPI and SQL DDL drift verification: api_operation and data_model.",
  blocks: contractsBlockDefinitions,
};
