/**
 * Single source of truth for Jiku's 4-layer (+ Registry + isolated L3 block packs)
 * reference-implementation classification and allowed dependency DAG.
 * Shared by `test/code-health.test.ts` and `test/layer-guards.test.ts`.
 */

// Clean 4-layer (+ Registry + isolated L3 block packs) architecture:
// - L1 core: syntax-only lexer, parser, formatter, comments, AST diff
// - leaf: zero-dependency text, markdown, image, and graph utilities
// - L2 protocol: page metadata envelope, URI/reference grammar, field primitives, x- extensions
// - L3+ registry: external vocabulary data (cloud service IDs)
// - L3 catalog packs (base / software / embedded): strictly zero cross-pack imports
// - L3 catalog-index: composed standard document schema, block manifest, cross-block analysis & merge
// - adapter: translations between core/external formats and SpecDocument
// - L4 tools / ui / renderer / app: CLI, LSP, UI primitives, HTML/SVG renderer
export type Layer =
  | "core"
  | "leaf"
  | "protocol"
  | "registry"
  | "catalog-base"
  | "catalog-software"
  | "catalog-embedded"
  | "catalog-index"
  | "adapter"
  | "tools"
  | "visual"
  | "ui"
  | "renderer"
  | "app";

export const allowedDependencies: Record<Layer, readonly Layer[]> = {
  core: [],
  leaf: [],
  registry: [],
  protocol: ["leaf"],
  "catalog-base": ["protocol", "leaf"],
  "catalog-software": ["protocol", "registry", "leaf"],
  "catalog-embedded": ["protocol", "leaf"],
  "catalog-index": [
    "catalog-base",
    "catalog-software",
    "catalog-embedded",
    "protocol",
    "registry",
    "leaf",
  ],
  adapter: ["catalog-index", "catalog-software", "protocol", "core", "leaf"],
  tools: ["adapter", "catalog-index", "protocol", "core", "leaf"],
  visual: ["tools", "adapter", "catalog-index", "protocol", "core", "leaf"],
  ui: [],
  renderer: ["catalog-index", "protocol", "registry", "ui", "leaf"],
  app: [
    "renderer",
    "visual",
    "tools",
    "adapter",
    "catalog-index",
    "protocol",
    "core",
    "ui",
    "leaf",
  ],
};

export const specFileLayers: Record<string, Layer> = {
  // Pure zero-dependency leaves
  "src/specs/block-outline.ts": "leaf",
  "src/specs/directed-graph.ts": "leaf",
  "src/specs/glossary-text.ts": "leaf",
  "src/specs/image-types.ts": "leaf",
  "src/specs/inline-markdown.ts": "leaf",
  "src/specs/json-schema-check.ts": "leaf",
  "src/specs/markdown-parser.ts": "leaf",
  // L2 protocol
  "src/specs/block-fields.ts": "protocol",
  "src/specs/group-key.ts": "protocol",
  "src/specs/html-mock-policy.ts": "protocol",
  "src/specs/markdown-images.ts": "protocol",
  "src/specs/protocol.ts": "protocol",
  "src/specs/spec-metadata.ts": "protocol",
  "src/specs/spec-uri.ts": "protocol",
  // L3+ registry
  "src/specs/cloud-services.ts": "registry",
  // L3 isolated packs
  "src/specs/base-blocks.ts": "catalog-base",
  "src/specs/diagram-tones.ts": "catalog-base",
  "src/specs/catalog-blocks.ts": "catalog-software",
  "src/specs/contracts.ts": "catalog-software",
  "src/specs/data-model-keys.ts": "catalog-software",
  "src/specs/design-blocks.ts": "catalog-software",
  "src/specs/flow-blocks.ts": "catalog-software",
  "src/specs/patterns.ts": "catalog-software",
  "src/specs/screen-layout-areas.ts": "catalog-software",
  // L3 composition & document operations
  "src/specs/asset.ts": "catalog-index",
  "src/specs/block-labels.ts": "catalog-index",
  "src/specs/block-manifest.ts": "catalog-index",
  "src/specs/catalog-helpers.ts": "catalog-index",
  "src/specs/document-json-schema.ts": "catalog-index",
  "src/specs/document.ts": "catalog-index",
  "src/specs/field-numbering.ts": "catalog-index",
  "src/specs/lint.ts": "catalog-index",
  "src/specs/logic.ts": "catalog-index",
  "src/specs/missing-fields.ts": "catalog-index",
  "src/specs/patch.ts": "catalog-index",
  "src/specs/presentation.ts": "catalog-index",
  "src/specs/public-patterns.ts": "catalog-index",
  "src/specs/references.ts": "catalog-index",
  "src/specs/soft-warnings.ts": "catalog-index",
  "src/specs/spec-link.ts": "catalog-index",
};

export function layerOf(file: string): Layer {
  if (file.startsWith("src/core/")) return "core";
  if (file === "src/text.ts" || file === "src/diagram-style.ts") return "leaf";
  if (
    file.startsWith("src/packs/") ||
    file.startsWith("src/specs/jiku/") ||
    file.startsWith("src/specs/importers/") ||
    file.startsWith("src/specs/exporters/") ||
    file === "src/specs/importers.ts" ||
    file === "src/specs/exporters.ts" ||
    file === "src/specs/markdown.ts"
  )
    return "adapter";
  if (file.startsWith("src/specs/embedded/")) return "catalog-embedded";
  if (file.startsWith("src/specs/merge/")) return "catalog-index";
  if (file.startsWith("src/specs/")) {
    const mapped = specFileLayers[file];
    if (!mapped) throw new Error(`Unclassified module in src/specs/: ${file}`);
    return mapped;
  }
  if (file.startsWith("src/tools/")) return "tools";
  if (file.startsWith("src/visual/")) return "visual";
  if (file.startsWith("src/ui/")) return "ui";
  if (file.startsWith("src/renderer/")) return "renderer";
  return "app";
}
