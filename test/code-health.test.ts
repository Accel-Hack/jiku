import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
const pkg = JSON.parse(read("package.json")) as { exports: Record<string, string> };
const entryFiles = new Set(Object.values(pkg.exports).map((p) => p.replace(/^\.\//, "")));

const sourceFiles = [...new Bun.Glob("src/**/*.{ts,tsx}").scanSync(root)].sort();
const allCode = [
  ...sourceFiles,
  ...new Bun.Glob("test/**/*.{ts,tsx}").scanSync(root),
  ...new Bun.Glob("native/test/**/*.ts").scanSync(root),
  ...new Bun.Glob("src/**/*.js").scanSync(root),
  "native/build.rs",
  ...new Bun.Glob("native/src/**/*.rs").scanSync(root),
].map((file) => [file, read(file)] as const);

function exportedNames(text: string): string[] {
  const names = [
    ...text.matchAll(
      /^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm,
    ),
  ].map((m) => m[1]!);
  for (const m of text.matchAll(/^export\s*\{([^}]*)\}\s*;?$/gm)) {
    for (const part of m[1]!.split(",")) {
      const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop();
      if (name) names.push(name);
    }
  }
  return names;
}

// Internal modules export only what another module uses. Public entry points
// (package.json "exports") are the package API and are checked separately.
test("internal modules export nothing that only their own file uses", () => {
  const needless: string[] = [];
  for (const file of sourceFiles) {
    if (entryFiles.has(file)) continue;
    const text = read(file);
    for (const name of exportedNames(text)) {
      const word = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`);
      if (!allCode.some(([other, code]) => other !== file && word.test(code))) {
        needless.push(`${file}: ${name}`);
      }
    }
  }
  expect(needless).toEqual([]);
});

// Clean 4-layer (+ Registry + isolated L3 block packs) architecture:
// - L1 core: syntax-only lexer, parser, formatter, comments, AST diff
// - leaf: zero-dependency text, markdown, image, and graph utilities
// - L2 protocol: page metadata envelope, URI/reference grammar, field primitives, x- extensions
// - L3+ registry: external vocabulary data (cloud service IDs)
// - L3 catalog packs (base / software / embedded): strictly zero cross-pack imports
// - L3 catalog-index: composed standard document schema, block manifest, cross-block analysis & merge
// - adapter: translations between core/external formats and SpecDocument
// - L4 tools / ui / renderer / app: CLI, LSP, UI primitives, HTML/SVG renderer
type Layer =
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
  | "ui"
  | "renderer"
  | "app";

const allowedDependencies: Record<Layer, readonly Layer[]> = {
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
  ui: [],
  renderer: ["catalog-index", "protocol", "registry", "ui", "leaf"],
  app: [
    "renderer",
    "tools",
    "adapter",
    "catalog-index",
    "protocol",
    "core",
    "ui",
    "leaf",
  ],
};

const specFileLayers: Record<string, Layer> = {
  // Pure zero-dependency leaves
  "src/specs/block-outline.ts": "leaf",
  "src/specs/directed-graph.ts": "leaf",
  "src/specs/glossary-text.ts": "leaf",
  "src/specs/image-types.ts": "leaf",
  "src/specs/inline-markdown.ts": "leaf",
  "src/specs/markdown-parser.ts": "leaf",
  // L2 protocol
  "src/specs/block-fields.ts": "protocol",
  "src/specs/group-key.ts": "protocol",
  "src/specs/markdown-images.ts": "protocol",
  "src/specs/protocol.ts": "protocol",
  "src/specs/spec-metadata.ts": "protocol",
  "src/specs/spec-uri.ts": "protocol",
  // L3+ registry
  "src/specs/cloud-services.ts": "registry",
  // L3 isolated packs
  "src/specs/base-blocks.ts": "catalog-base",
  "src/specs/catalog-blocks.ts": "catalog-software",
  "src/specs/contracts.ts": "catalog-software",
  "src/specs/design-blocks.ts": "catalog-software",
  "src/specs/flow-blocks.ts": "catalog-software",
  "src/specs/patterns.ts": "catalog-software",
  // L3 composition & document operations
  "src/specs/asset.ts": "catalog-index",
  "src/specs/block-labels.ts": "catalog-index",
  "src/specs/block-manifest.ts": "catalog-index",
  "src/specs/document-json-schema.ts": "catalog-index",
  "src/specs/document.ts": "catalog-index",
  "src/specs/field-numbering.ts": "catalog-index",
  "src/specs/lint.ts": "catalog-index",
  "src/specs/missing-fields.ts": "catalog-index",
  "src/specs/patch.ts": "catalog-index",
  "src/specs/presentation.ts": "catalog-index",
  "src/specs/public-patterns.ts": "catalog-index",
  "src/specs/references.ts": "catalog-index",
  "src/specs/soft-warnings.ts": "catalog-index",
  "src/specs/spec-link.ts": "catalog-index",
};

function layerOf(file: string): Layer {
  if (file.startsWith("src/core/")) return "core";
  if (file === "src/text.ts" || file === "src/diagram-style.ts") return "leaf";
  if (
    file.startsWith("src/specs/jiku/") ||
    file.startsWith("src/specs/importers/") ||
    file === "src/specs/importers.ts" ||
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
  if (file.startsWith("src/ui/")) return "ui";
  if (file.startsWith("src/renderer/")) return "renderer";
  return "app";
}

const aliasTargets = new Map(
  Object.entries(pkg.exports).map(([key, path]) => [
    `@jiku-lang/jiku${key.slice(1)}`,
    path.replace(/^\.\//, ""),
  ]),
);
const sourceSet = new Set(
  [...new Bun.Glob("src/**/*.{ts,tsx,js}").scanSync(root)].map((f) => f),
);

function resolveImport(from: string, spec: string): string | null {
  if (aliasTargets.has(spec)) return aliasTargets.get(spec)!;
  if (!spec.startsWith(".")) return null;
  const base = resolve(root, from, "..", spec).slice(root.length + 1);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`])
    if (sourceSet.has(candidate)) return candidate;
  return null;
}

function importsOf(file: string, { runtimeOnly = false } = {}): string[] {
  let text = read(file);
  if (runtimeOnly) text = text.replace(/^import\s+type\b[\s\S]*?;$/gm, "");
  const specs = [
    ...text.matchAll(/^\s*(?:import|export)\b[^"';]*?from\s*["']([^"']+)["']/gm),
    ...text.matchAll(/^\s*import\s*["']([^"']+)["']/gm),
  ].map((m) => m[1]!);
  return specs.flatMap((spec) => resolveImport(file, spec) ?? []);
}

test("each layer imports only the layers below it", () => {
  const violations: string[] = [];
  for (const file of sourceFiles) {
    const from = layerOf(file);
    for (const target of importsOf(file)) {
      const to = layerOf(target);
      if (to !== from && !allowedDependencies[from].includes(to))
        violations.push(`${file} (${from}) -> ${target} (${to})`);
    }
  }
  expect(violations).toEqual([]);
});

test("source modules have no circular runtime imports", () => {
  const graph = new Map(
    sourceFiles.map((file) => [file, importsOf(file, { runtimeOnly: true })]),
  );
  const state = new Map<string, "visiting" | "done">();
  const cycles: string[] = [];
  const visit = (file: string, path: string[]) => {
    if (state.get(file) === "done") return;
    if (state.get(file) === "visiting") {
      cycles.push([...path.slice(path.indexOf(file)), file].join(" -> "));
      return;
    }
    state.set(file, "visiting");
    for (const next of graph.get(file) ?? []) visit(next, [...path, file]);
    state.set(file, "done");
  };
  for (const file of sourceFiles) visit(file, []);
  expect(cycles).toEqual([]);
});

// Public entry points stay because downstream packages may use them, so every
// exported function must at least be exercised by a test in this repository.
test("every function exported from a public entry point is used by code or tests", () => {
  const untested: string[] = [];
  for (const file of entryFiles) {
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const text = read(file);
    const functions = [
      ...text.matchAll(/^export\s+(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/gm),
      ...text.matchAll(/^export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/gm),
    ].map((m) => m[1]!);
    for (const name of functions) {
      const word = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`);
      if (!allCode.some(([other, code]) => other !== file && word.test(code)))
        untested.push(`${file}: ${name}`);
    }
  }
  expect(untested).toEqual([]);
});
