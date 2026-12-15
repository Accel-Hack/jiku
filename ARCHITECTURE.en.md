# Reference implementation architecture

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

The reference implementation (`src/`) follows the **4-Layer + Registry architecture** in [spec/layers.en.md](spec/layers.en.md). `test/code-health.test.ts` and `test/boundaries.test.ts` enforce layer dependencies, pack isolation, and cycle freedom (see [docs/layer-review-guide.en.md](docs/layer-review-guide.en.md) for PR reviews and [AGENTS.md](AGENTS.md) for development & documentation rules).

```mermaid
flowchart TD
  APP["app (Layer 4 CLI)"] --> TOOLS["tools (Layer 4 CLI/LSP)"]
  APP --> RENDERER["renderer (Layer 4 HTML/SVG)"]
  TOOLS --> ADAPTER["adapter (L3 ⇔ L1 / Bridges)"]
  ADAPTER --> CORE["core (Layer 1 Syntax & Format)"]
  ADAPTER --> INDEX["catalog-index (Layer 3 Assembly & Logic)"]
  RENDERER --> INDEX
  RENDERER --> UI["ui (Layer 4 Primitives)"]
  INDEX --> BASE["catalog-base (15)"]
  INDEX --> SW["catalog-software (24)"]
  INDEX --> EMB["catalog-embedded (1)"]
  BASE --> PROTO["protocol (Layer 2)"]
  SW --> PROTO
  SW --> REG["registry (60 Cloud IDs)"]
  EMB --> PROTO
  PROTO --> LEAF["leaf (Zero-Dep Helpers)"]
```

## Layer Map & Dependencies

| Layer | Spec layer | Location | Role | May depend on |
| --- | --- | --- | --- | --- |
| `core` | Layer 1 | `src/core/` | Lexing, parsing (4 generic statements), canonical form, semantic diff, comments | none |
| `leaf` | Shared helpers | `src/text.ts`, `src/diagram-style.ts`, `src/specs/{block-outline,directed-graph,glossary-text,image-types,inline-markdown,markdown-parser}.ts` | Zero-dependency helpers shared across layers | none |
| `protocol` | Layer 2 | `src/specs/{protocol,block-fields,group-key,html-mock-policy,markdown-images,spec-metadata,spec-uri}.ts` | Page envelope metadata, shared field primitives, URI rules, `x-` extension contract | `leaf` |
| `registry` | Layer 3+ | `src/specs/cloud-services.ts` | External vocabulary registry (60 built-in cloud `service` IDs) | none |
| `catalog-base` | Layer 3 (`base`) | `src/specs/{base-blocks,diagram-tones}.ts` | 15 domain-neutral prose, table, and diagram blocks | `protocol`, `leaf` |
| `catalog-software` | Layer 3 (`software`) | `src/specs/{catalog-blocks,contracts,data-model-keys,design-blocks,flow-blocks,patterns,screen-layout-areas}.ts` | 24 software design blocks | `protocol`, `registry`, `leaf` |
| `catalog-embedded` | Layer 3 (`embedded`) | `src/specs/embedded/` | 1 embedded diagram block (5 modes) | `protocol`, `leaf` |
| `catalog-index` | Layer 3 (index) | `src/specs/{document,block-manifest,block-labels,catalog-helpers,document-json-schema,asset,spec-link,references,field-numbering,lint,logic,missing-fields,presentation,soft-warnings,patch}.ts`, `src/specs/merge/` | `SpecDocument` assembly, single-source-of-truth manifest, references, numbering, lint, model checking / behavioral diff / oracles, merge, patch | `catalog-base`, `catalog-software`, `catalog-embedded`, `protocol`, `registry`, `leaf` |
| `adapter` | L3 ⇔ L1 / external | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | Conversion between the model and external formats (`.jiku`, Markdown, OpenAPI, SQL DDL) | `catalog-index`, `catalog-software`, `protocol`, `core`, `leaf` |
| `tools` | Layer 4 | `src/tools/` | Formatting, checking, conversion, test-oracle export, and LSP ([spec/tooling.en.md](spec/tooling.en.md)) | `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |
| `ui` | Layer 4 | `src/ui/` | Generic UI components | none |
| `renderer` | Layer 4 | `src/renderer/` | HTML / SVG rendering and visual diff views | `catalog-index`, `protocol`, `registry`, `ui`, `leaf` |
| `app` | Layer 4 | `src/render.tsx`, `src/diff-report.tsx` | HTML rendering & standalone visual diff report CLI / API | `renderer`, `tools`, `adapter`, `catalog-index`, `protocol`, `core`, `ui`, `leaf` |

## Single Source of Truth

| Fact | Canonical Definition | Automated Guard / Output |
| --- | --- | --- |
| Layer 1 syntax inventories | `JIKU_STATEMENT_KINDS`, `JIKU_EDGE_OPERATORS`, `JIKU_VALUE_KINDS`, `JIKU_TOKEN_KINDS` (`src/core/`) | `test/layer-guards.test.ts` |
| Page metadata fields | `pageMetadataFields`, `specDocumentVersion` (`src/specs/protocol.ts`) | `spec/lowering.jp.md`, `test/spec-docs.test.ts` |
| Standard 40-block metadata | `blockManifest` (`src/specs/block-manifest.ts`) | JSON Schema, 3-way merge, spec docs, renderer |
| Static JSON Schema | Generated from valibot schema (`spec/document.schema.json`) | `test/layer-guards.test.ts` |
| Zero dead code | `tsconfig.json` (`noUnusedLocals`/`noUnusedParameters`) + `test/code-health.test.ts` | Public exports exercised by `test/public-api.test.tsx` |

## Test Layers & Coverage

| Layer | Command / Entry | What It Verifies | In CI |
| --- | --- | --- | --- |
| Layer & spec guards | `bun run test` (`test/layer-guards.test.ts`, `test/spec-docs.test.ts`, `test/spec-editions.test.ts`) | L1 4-primitive freeze, zero domain leakage, `blockManifest` parity, JA/EN doc sync, Mermaid SVG rendering | Yes |
| Mutation testing | `bun run test:mutation` (`scripts/mutation.ts`) | Mutates critical parser, merge, reference, and CSP rules one by one to ensure zero silent escapes | Yes |
| Browser E2E | `bun run test:e2e` (`scripts/browser-e2e.ts`) | Opens every rendered example + visual diff HTML in headless Chrome (1280px & 390px) checking errors, CSP, overflow, and SVGs (`.work/e2e/`) | Yes |
| Editor integrations | `test/editors.test.ts` / `bun scripts/vscode-e2e.ts` | Live LSP + headless Neovim in CI; full VS Code E2E run manually ([editors/README.en.md](editors/README.en.md)) | Neovim only |
| Native Rust | `cargo test` / `native/test/compatibility.ts` | Pure Rust Layer 1 (`jiku-core`) and `jiku-lint` conformance parity | Yes |
