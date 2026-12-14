# Reference implementation architecture

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

The reference implementation (`src/`) follows the **4-Layer + Registry architecture** defined in [spec/layers.en.md](spec/layers.en.md). Each layer imports only the layers listed under "May depend on". Every file under `src/specs/` is explicitly classified; `test/code-health.test.ts` and `test/boundaries.test.ts` enforce dependency rules, pack isolation, and the absence of import cycles. For PR review guidance, see [docs/layer-review-guide.en.md](docs/layer-review-guide.en.md).

| Layer | Spec layer | Location | Role | May depend on |
| --- | --- | --- | --- | --- |
| `core` | Layer 1 | `src/core/` | Lexing, parsing (4 generic statements), canonical form, semantic diff, comments | none |
| `leaf` | Shared helpers | `src/text.ts`, `src/diagram-style.ts`, `src/specs/{block-outline,directed-graph,glossary-text,image-types,inline-markdown,markdown-parser}.ts` | Zero-dependency helpers shared across layers | none |
| `protocol` | Layer 2 | `src/specs/{protocol,block-fields,group-key,html-mock-policy,markdown-images,spec-metadata,spec-uri}.ts` | Page envelope metadata, shared field primitives, URI rules, `x-` extension contract | `leaf` |
| `registry` | Layer 3+ | `src/specs/cloud-services.ts` | External vocabulary registry (60 built-in cloud `service` IDs) | none |
| `catalog-base` | Layer 3 (`base`) | `src/specs/{base-blocks,diagram-tones}.ts` | 15 domain-neutral prose, table, and diagram blocks | `protocol`, `leaf` |
| `catalog-software` | Layer 3 (`software`) | `src/specs/{catalog-blocks,contracts,data-model-keys,design-blocks,flow-blocks,patterns,screen-layout-areas}.ts` | 24 software design blocks | `protocol`, `registry`, `leaf` |
| `catalog-embedded` | Layer 3 (`embedded`) | `src/specs/embedded/` | 1 embedded diagram block (5 modes) | `protocol`, `leaf` |
| `catalog-index` | Layer 3 (index) | `src/specs/{document,block-manifest,block-labels,catalog-helpers,document-json-schema,asset,spec-link,references,field-numbering,lint,logic,missing-fields,presentation,soft-warnings,patch}.ts`, `src/specs/merge/` | `SpecDocument` assembly, single-source-of-truth manifest, references, field numbering, lint, declarative logic evaluation/model checking/behavioral diff/test oracles, merge, patch | `catalog-base`, `catalog-software`, `catalog-embedded`, `protocol`, `registry`, `leaf` |
| `adapter` | L3 ⇔ L1 / external | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | Conversion between the model and external formats (`.jiku`, Markdown, OpenAPI, SQL DDL) | `catalog-index`, `catalog-software`, `protocol`, `core`, `leaf` |
| `tools` | Layer 4 | `src/tools/` | Formatting, checking, conversion, test-oracle case export, and LSP ([spec/tooling.en.md](spec/tooling.en.md)) | `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |
| `ui` | Layer 4 | `src/ui/` | Generic UI components | none |
| `renderer` | Layer 4 | `src/renderer/` | HTML / SVG display | `catalog-index`, `protocol`, `registry`, `ui`, `leaf` |
| `app` | Layer 4 | `src/render.tsx` | Display CLI | `renderer`, `tools`, `adapter`, `catalog-index`, `protocol`, `core`, `ui`, `leaf` |

## One definition per fact

The same knowledge is not written in several places; it is derived from one definition. The main ones:

- Layer 1 syntax inventories: `JIKU_STATEMENT_KINDS`, `JIKU_EDGE_OPERATORS`, `JIKU_VALUE_KINDS`, `JIKU_TOKEN_KINDS` (`src/core/`)
- Page metadata list and handling: `pageMetadataFields` and `specDocumentVersion` (`src/specs/protocol.ts`, re-exported from `src/specs/document.ts`)
- Standard 40-block packs, lowering categories, discriminators, statement kinds, and element-merge support: `blockManifest` (`src/specs/block-manifest.ts`)
- Static JSON Schema: generated from the valibot schema (`spec/document.schema.json` is generated)
- Specification parity and layer boundaries: checked mechanically by `test/layer-guards.test.ts`, `test/spec-docs.test.ts`, and `test/spec-editions.test.ts`

## No unused code

`noUnusedLocals` and `noUnusedParameters` in `tsconfig.json`, together with the checks in `test/code-health.test.ts` (internal modules export only names used elsewhere), keep unused code out. Functions of the public entry points (`exports` in `package.json`) stay because downstream packages use them, but tests such as `test/public-api.test.tsx` must exercise each of them (also checked by `test/code-health.test.ts`).

## Test strength

`test/layer-guards.test.ts` mechanically locks Layer 1's four statement primitives, zero domain vocabulary pollution, multi-block reuse (`>= 2`), Layer 2 and Registry isolation, full parity between `blockManifest` and the JSON Schema / pack source files / `block-merge.ts` / `spec/lowering.*.md` / `spec/blocks.*.md` / all 40 example round-trips and dedicated renderer components, as well as `snake_case` keys and closed objects across the schema.

`bun run test:mutation` (`scripts/mutation.ts`) breaks one important rule of the specification at a time (undirected edge lookahead, directed edge enforcement, rejection of direct `columns` / `access` properties, reference existence, merge divergence, unresolved values, comments in canonical form, display safety, and so on) in a scratch copy and runs the tests there, failing if any change goes unnoticed. CI runs it too. If refactoring moves a mutated snippet, `test/mutation.test.ts` reports it in the ordinary test run.

`bun run test:e2e` (`scripts/browser-e2e.ts`) renders every example to HTML and opens it in headless Chrome at a desktop width (1280px) and a phone width (390px), checking for script errors, CSP violations, horizontal overflow, blocks that are not rendered, and images that fail to load. Screenshots go to `.work/e2e/`. Set `CHROME_PATH` to choose the browser. CI runs it too.

`test/editors.test.ts` checks the editor integrations in `editors/` against the real language server, including a headless Neovim that CI installs. `bun scripts/vscode-e2e.ts` runs the VS Code extension in a real VS Code. It is not part of CI because of the download size ([editors/README.en.md](editors/README.en.md)).
