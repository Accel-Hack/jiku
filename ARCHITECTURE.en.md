# Reference implementation architecture

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

The reference implementation (`src/`) follows the **4-Layer + Block Pack architecture** in [spec/layers.en.md](spec/layers.en.md). `test/code-health.test.ts` and `test/boundaries.test.ts` enforce layer dependencies, pack isolation, and cycle freedom (see [docs/layer-review-guide.en.md](docs/layer-review-guide.en.md) for PR reviews and [AGENTS.md](AGENTS.md) for development & documentation rules).

```mermaid
flowchart TD
  CLI["cli (Layer 4 CLI)"] --> TOOLS["tools (Layer 4 CLI/LSP/Drift)"]
  CLI --> VISUAL["visual (Layer 4 Zero-React SVG/HTML)"]
  TOOLS --> ADAPTER["adapter (L3 ⇔ L1 / OpenAPI & SQL)"]
  ADAPTER --> CORE["core (Layer 1 Syntax, Format, Markdown)"]
  ADAPTER --> INDEX["catalog-index (Layer 3 Assembly & Logic)"]
  VISUAL --> INDEX
  INDEX --> CORE_PACK["catalog-core (4)"]
  INDEX --> CONTRACT_PACK["catalog-contracts (2)"]
  INDEX --> PACKS["packs (JikuBlockPack Extension API)"]
  CORE_PACK --> PROTO["protocol (Layer 2)"]
  CONTRACT_PACK --> PROTO
  PACKS --> PROTO
  PROTO --> LEAF["leaf (Zero-Dep Helpers)"]
```

## Layer Map & Dependencies

| Layer | Spec layer | Location | Role | May depend on |
| --- | --- | --- | --- | --- |
| `core` | Layer 1 | `src/core/` | Lexing, parsing (4 generic statements), canonical form, semantic diff, Markdown extraction | none |
| `leaf` | Shared helpers | `src/text.ts`, `src/specs/{directed-graph,json-schema-check}.ts` | Zero-dependency helpers shared across layers | none |
| `protocol` | Layer 2 | `src/specs/{protocol,block-fields,group-key,spec-metadata,spec-uri}.ts` | Page envelope metadata, shared field primitives, URI rules, `x-` extension contract | `leaf` |
| `catalog-core` | Layer 3 (`core`) | `src/specs/{flow-blocks,patterns,catalog-blocks}.ts` | 4 verifiable behavior blocks (`state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria`) | `protocol`, `leaf` |
| `catalog-contracts` | Layer 3 (`contracts`) | `src/specs/{contracts,data-model-keys}.ts` | 2 contract blocks (`api_operation`, `data_model`) | `protocol`, `leaf` |
| `packs` | Layer 3+ | `src/packs/` | `JikuBlockPack` plug-in registry for domain-specific external packs | `protocol`, `leaf` |
| `catalog-index` | Layer 3 (index) | `src/specs/{document,block-manifest,block-labels,catalog-helpers,document-json-schema,spec-link,references,lint,logic,patch}.ts`, `src/specs/merge/` | `SpecDocument` assembly, single-source-of-truth manifest, references, lint, model checking / behavioral diff / oracles, 3-way merge, patch | `catalog-core`, `catalog-contracts`, `packs`, `protocol`, `leaf` |
| `adapter` | L3 ⇔ L1 / external | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | Conversion between the model and external formats (`.jiku`, Markdown, OpenAPI, SQL DDL) | `catalog-index`, `catalog-contracts`, `protocol`, `core`, `leaf` |
| `tools` | Layer 4 | `src/tools/` | Formatting, checking, behavioral diff, drift, 3-way merge, test-oracle export, and LSP ([spec/tooling.en.md](spec/tooling.en.md)) | `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |
| `visual` | Layer 4 | `src/visual/` | Zero-React SVG diagrams (state machines, decision tables), visual diff HTML, and editor preview | `catalog-index`, `adapter`, `protocol`, `core`, `leaf` |
| `cli` | Layer 4 | `src/cli.ts` | Unified `jiku` CLI | `visual`, `tools`, `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |

## Single Source of Truth

| Fact | Canonical Definition | Automated Guard / Output |
| --- | --- | --- |
| Layer 1 syntax inventories | `JIKU_STATEMENT_KINDS`, `JIKU_EDGE_OPERATORS`, `JIKU_VALUE_KINDS`, `JIKU_TOKEN_KINDS` (`src/core/`) | `test/layer-guards.test.ts` |
| Page metadata fields | `pageMetadataFields`, `specDocumentVersion` (`src/specs/protocol.ts`) | `spec/lowering.jp.md`, `test/spec-docs.test.ts` |
| Standard 6-block metadata | `blockManifest` (`src/specs/block-manifest.ts`) | JSON Schema, 3-way merge, spec docs, SVG renderer |
| Static JSON Schema | Generated from valibot schema (`spec/document.schema.json`) | `test/layer-guards.test.ts` |
| Zero dead code | `tsconfig.json` (`noUnusedLocals`/`noUnusedParameters`) + `test/code-health.test.ts` | Public exports exercised by `test/public-api.test.ts` |

## Test Layers & Coverage

| Layer | Command / Entry | What It Verifies | In CI |
| --- | --- | --- | --- |
| Layer & spec guards | `bun run test` (`test/layer-guards.test.ts`, `test/spec-docs.test.ts`, `test/spec-editions.test.ts`) | L1 4-primitive freeze, zero domain leakage, `blockManifest` parity, JA/EN doc sync, Mermaid SVG rendering | Yes |
| Mutation testing | `bun run test:mutation` (`scripts/mutation.ts`) | Mutates critical parser, merge, reference, and CSP rules one by one to ensure zero silent escapes | Yes |
| Site build & tests | `bun run site:typecheck && bun test ./site/test && bun run site:build` | Zero-React static site, Mermaid SVG renderer, and interactive playground | Yes |
| Editor integrations | `test/editors.test.ts` / `bun scripts/vscode-e2e.ts` | Live LSP + headless Neovim in CI; full VS Code E2E run manually ([editors/README.en.md](editors/README.en.md)) | Neovim only |
| Native Rust | `cargo test` | Pure Rust Layer 1 (`jiku-core`) conformance parity | Yes |
