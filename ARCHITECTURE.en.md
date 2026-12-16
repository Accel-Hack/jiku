# Reference implementation architecture

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

The reference implementation (`src/`) follows the **4-Layer + Block Pack architecture** in [spec/layers.en.md](spec/layers.en.md). `test/code-health.test.ts` and `test/boundaries.test.ts` enforce layer dependencies, pack isolation, and cycle freedom (see [docs/layer-review-guide.en.md](docs/layer-review-guide.en.md) for PR reviews and [AGENTS.md](AGENTS.md) for development & documentation rules).

| Principle | Implementation responsibility |
| --- | --- |
| AI-Native | Extract Markdown rules and preserve stable IDs and canonical form |
| Verifiable | Apply deterministic checks and report incomplete searches |
| Reviewable | Show people changed outcomes and counterexamples |
| Executable | Compare expected results to existing functions and report missing adapters |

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
| `core` | Layer 1 | `src/core/` (`wasm/jiku_wasm.wasm` ← `native/jiku-core`) | Thin typed WASM wrappers over Pure Rust `jiku-core` (lexing, parsing, canonical form, comments, AST diff, Markdown extraction) | none (`src/core/wasm-runtime.ts`) |
| `leaf` | Shared helpers | `src/text.ts`, `src/core/wasm-runtime.ts`, `src/specs/{directed-graph,json-schema-check}.ts` | Zero-dependency helpers & WASM runtime bridge shared across layers | none |
| `protocol` | Layer 2 | `src/specs/{protocol,block-fields,group-key,spec-metadata,spec-uri}.ts` | Page envelope metadata, shared field primitives, URI rules, `x-` extension contract | `leaf` |
| `catalog-core` | Layer 3 (`core`) | `src/specs/{flow-blocks,patterns,catalog-blocks}.ts` | 4 verifiable behavior blocks (`state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria`) | `protocol`, `leaf` |
| `catalog-contracts` | Layer 3 (`contracts`) | `src/specs/{contracts,data-model-keys}.ts` | 2 contract blocks (`api_operation`, `data_model`) | `protocol`, `leaf` |
| `packs` | Layer 3+ | `src/packs/` | `JikuBlockPack` plug-in registry for domain-specific external packs | `protocol`, `leaf` |
| `catalog-index` | Layer 3 (index) | `src/specs/{document,block-manifest,block-labels,catalog-helpers,document-json-schema,spec-link,references,lint,logic,patch}.ts`, `src/specs/merge/` | `SpecDocument` assembly, manifest, references, lint, 3-way merge, patch, and thin WASM wrappers over Rust `jiku-engine` logic/oracles | `catalog-core`, `catalog-contracts`, `packs`, `protocol`, `leaf` |
| `adapter` | L3 ⇔ L1 / external | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | Conversion between the model and external formats (`.jiku`, Markdown, OpenAPI, SQL DDL) | `catalog-index`, `catalog-contracts`, `protocol`, `core`, `leaf` |
| `tools` | Layer 4 | `src/tools/` | Formatting, checking, behavioral diff, drift, 3-way merge, test-oracle export, and LSP ([spec/tooling.en.md](spec/tooling.en.md)) | `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |
| `visual` | Layer 4 | `src/visual/` | Zero-React SVG diagrams (state machines, decision tables), visual diff HTML, and editor preview | `catalog-index`, `adapter`, `protocol`, `core`, `leaf` |
| `cli` | Layer 4 | `src/cli.ts`, `src/wasm.ts` | Unified `jiku` CLI & `@jiku-lang/jiku/wasm` public WASM bridge | `visual`, `tools`, `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |

## Single Source of Truth

| Fact | Canonical Definition | Automated Guard / Output |
| --- | --- | --- |
| Core parser, logic, JSON Schema engine | Pure Rust (`native/jiku-core`, `native/jiku-engine`) compiled to `wasm/jiku_wasm.wasm` | `test/wasm-ssot.test.ts` (enforces thin TS wrapper line budgets) + `cargo test --workspace` |
| Layer 1 syntax inventories | `JIKU_STATEMENT_KINDS`, `JIKU_EDGE_OPERATORS`, `JIKU_VALUE_KINDS`, `JIKU_TOKEN_KINDS` (`src/core/`) | `test/layer-guards.test.ts` |
| Page metadata fields | `pageMetadataFields`, `specDocumentVersion` (`src/specs/protocol.ts`) | `spec/lowering.jp.md`, `test/spec-docs.test.ts` |
| Standard 6-block metadata | `blockManifest` (`src/specs/block-manifest.ts`) | JSON Schema, 3-way merge, spec docs, SVG renderer |
| Static JSON Schema | Generated from valibot schema (`spec/document.schema.json`) | `test/layer-guards.test.ts` |
| Zero dead code | `tsconfig.json` (`noUnusedLocals`/`noUnusedParameters`) + `test/code-health.test.ts` | Public exports exercised by `test/public-api.test.ts` |

## Test Layers & Coverage

| Layer | Command / Entry | What It Verifies | In CI |
| --- | --- | --- | --- |
| Layer & spec guards | `bun run test` (`test/layer-guards.test.ts`, `test/spec-docs.test.ts`, `test/wasm-ssot.test.ts`) | L1 4-primitive freeze, thin TS WASM wrappers, `blockManifest` parity, JA/EN doc sync, Mermaid SVG rendering | Yes |
| Mutation testing | `bun run test:mutation` / `bun run test:mutation:rust` (`scripts/mutation.ts`) | Mutates critical TS & Rust SSOT rules one by one to ensure zero silent escapes | Yes |
| Site build & tests | `bun run site:typecheck && bun test ./site/test && bun run site:build` | Zero-React static site, Mermaid SVG renderer, and WASM-powered playground | Yes |
| Editor integrations | `test/editors.test.ts` / `bun scripts/vscode-e2e.ts` | Live LSP + headless Neovim in CI; full VS Code E2E run manually ([editors/README.en.md](editors/README.en.md)) | Neovim only |
| Native Rust & WASM | `bun run build:wasm && cargo test --workspace --manifest-path native/Cargo.toml` | Pure Rust `jiku-core` / `jiku-engine` / `jiku-wasm` / native CLI parity | Yes |
