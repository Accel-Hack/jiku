/**
 * Single source of truth for Jiku's clean 4-layer architecture
 * (Core -> Protocol -> Catalog -> Tools / Visual / App).
 * Shared by `test/code-health.test.ts` and `test/layer-guards.test.ts`.
 */

export type Layer =
  | "core"
  | "leaf"
  | "protocol"
  | "catalog-base"
  | "catalog-software"
  | "catalog-index"
  | "adapter"
  | "tools"
  | "visual"
  | "app";

export const allowedDependencies: Record<Layer, readonly Layer[]> = {
  core: ["leaf"],
  leaf: [],
  protocol: ["leaf"],
  "catalog-base": ["protocol", "leaf"],
  "catalog-software": ["protocol", "leaf"],
  "catalog-index": [
    "catalog-base",
    "catalog-software",
    "protocol",
    "leaf",
  ],
  adapter: ["catalog-index", "catalog-software", "protocol", "core", "leaf"],
  tools: ["adapter", "catalog-index", "protocol", "core", "leaf"],
  visual: ["tools", "adapter", "catalog-index", "protocol", "core", "leaf"],
  app: [
    "visual",
    "tools",
    "adapter",
    "catalog-index",
    "protocol",
    "core",
    "leaf",
  ],
};

export const specFileLayers: Record<string, Layer> = {
  // Pure zero-dependency leaves
  "src/specs/directed-graph.ts": "leaf",
  "src/specs/json-schema-check.ts": "leaf",
  // L2 protocol
  "src/specs/block-fields.ts": "protocol",
  "src/specs/group-key.ts": "protocol",
  "src/specs/protocol.ts": "protocol",
  "src/specs/spec-metadata.ts": "protocol",
  "src/specs/spec-uri.ts": "protocol",
  // L3 isolated packs
  "src/specs/base-blocks.ts": "catalog-base",
  "src/specs/contracts.ts": "catalog-software",
  "src/specs/data-model-keys.ts": "catalog-software",
  "src/specs/flow-blocks.ts": "catalog-software",
  "src/specs/patterns.ts": "catalog-software",
  // L3 composition & document operations
  "src/specs/block-labels.ts": "catalog-index",
  "src/specs/block-manifest.ts": "catalog-index",
  "src/specs/catalog-helpers.ts": "catalog-index",
  "src/specs/document-json-schema.ts": "catalog-index",
  "src/specs/document.ts": "catalog-index",
  "src/specs/formal.ts": "catalog-index",
  "src/specs/lint.ts": "catalog-index",
  "src/specs/logic.ts": "catalog-index",
  "src/specs/public-patterns.ts": "catalog-index",
  "src/specs/references.ts": "catalog-index",
  "src/specs/soft-warnings.ts": "catalog-index",
  "src/specs/spec-link.ts": "catalog-index",
};

export function layerOf(file: string): Layer {
  if (
    file === "src/text.ts" ||
    file === "src/core/wasm-runtime.ts" ||
    file === "src/wasm.ts"
  ) {
    return "leaf";
  }
  if (file.startsWith("src/core/")) return "core";
  if (
    file.startsWith("src/packs/") ||
    file.startsWith("src/specs/jiku/") ||
    file.startsWith("src/specs/importers/") ||
    file.startsWith("src/specs/exporters/") ||
    file === "src/specs/importers.ts" ||
    file === "src/specs/exporters.ts"
  )
    return "adapter";
  if (file.startsWith("src/specs/merge/")) return "catalog-index";
  if (file.startsWith("src/specs/")) {
    const mapped = specFileLayers[file];
    if (!mapped) throw new Error(`Unclassified module in src/specs/: ${file}`);
    return mapped;
  }
  if (file.startsWith("src/tools/") || file === "src/i18n.ts") return "tools";
  if (file.startsWith("src/visual/") || file.startsWith("src/editor/")) return "visual";
  return "app";
}
