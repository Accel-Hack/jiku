# Jiku v1.0 Layer Architecture Specification (4 Layers + Registry)

[English](layers.en.md) · [日本語](layers.jp.md)

[Architecture](#1-four-layers-and-registry) · [Layer 1: Core Syntax](#2-layer-1-core-syntax) · [Layer 2: Document Protocol](#3-layer-2-document-protocol) · [Layer 3: Block Catalog](#4-layer-3-block-catalog-and-pack-isolation) · [Registry and Layer 4](#5-layer-3-registry-and-layer-4-tooling-and-renderer) · [Admission and Conformance](#6-admission-criteria-and-layered-conformance) · [Review guide](../docs/layer-review-guide.en.md)

This specification divides Jiku into **four layers (Layers 1–4) plus an external vocabulary registry (Layer 3+ Registry)**, defining each layer's responsibilities, allowed dependency directions, and admission rules. Requirement IDs use the `L-` prefix ([conformance section 1.1](governance.en.md#requirement-ids)). For practical PR review workflows and NG/OK examples, see the [Layer Boundary Review Guide](../docs/layer-review-guide.en.md).

---

## 1. Four layers and registry

To balance **broad adoption as a clean text syntax** with **Git diff review, AI editing, and dedicated diagram rendering**, Jiku avoids a monolithic DSL and separates concerns by rate of change and stability.

```mermaid
flowchart TB
  L4["Layer 4: Tooling & Renderer (CLI / LSP / HTML & SVG / native lint)"]
  L3I["Layer 3: Catalog Index (SpecDocument assembly, manifest, lint, element merge)"]
  L3B["L3 Pack: base (15 blocks)"]
  L3S["L3 Pack: software (24 blocks)"]
  L3E["L3 Pack: embedded (1 block / 5 modes)"]
  REG["Layer 3+ Registry (60 cloud service IDs)"]
  L2["Layer 2: Document Protocol (page envelope, URIs, ? TBD, x- extensions)"]
  L1["Layer 1: Core Syntax (4 generic statements, lexer, canonical form, AST diff)"]

  L4 --> L3I
  L4 --> L2
  L4 --> L1
  L4 --> REG
  L3I --> L3B
  L3I --> L3S
  L3I --> L3E
  L3I --> L2
  L3I --> REG
  L3B --> L2
  L3S --> L2
  L3S --> REG
  L3E --> L2
```

| Layer | Name | Primary specs | Change rate | Allowed dependencies |
| --- | --- | --- | --- | --- |
| **Layer 1** | Core Syntax | [grammar.en.md](grammar.en.md), [governance.en.md §3](governance.en.md#3-ast-semantic-diff) | Very low (breaking changes require `v2.0`) | none |
| **Layer 2** | Document Protocol | [lowering.en.md §1–3, §4.5](lowering.en.md), [references.en.md](references.en.md), [governance.en.md §2.3, §4](governance.en.md) | Low | none (only syntax adapters bridge Layer 1) |
| **Layer 3** | Block Catalog (packs) | [blocks.en.md](blocks.en.md), [lowering.en.md §4, §6, §7](lowering.en.md), [document.schema.json](document.schema.json) | Medium (additive in `v1.x`) | Layer 2 (`software` pack may also use Registry) |
| **Layer 3+** | Registry (external vocabularies) | [lowering.en.md §5](lowering.en.md#5-built-in-service-ids) | Evolves independently | none |
| **Layer 4** | Tooling & Renderer | [tooling.en.md](tooling.en.md), [governance.en.md §6](governance.en.md#6-renderer-requirements), [i18n.en.md](i18n.en.md) | High | Layers 1–3, Registry |

- **L-1** The dependency graph of both the specification and the reference implementation MUST remain a strict directed acyclic graph (DAG) following the table above; upward dependencies and cycles are forbidden (**MUST NOT**).
- **L-2** Every new specification module added to the reference implementation MUST be explicitly assigned to its layer rather than falling into a silent default catch-all (**MUST**).

Reference implementation: layer assignments and the dependency DAG are enforced by `test/code-health.test.ts`; package-boundary imports are checked by `test/boundaries.test.ts`.

---

## 2. Layer 1: Core Syntax

Layer 1 is a minimal syntactic kernel small enough to grasp in 30 seconds and re-implement cleanly in any language. Its mental model consists of three parts:

- **Outline**: `[spec KEY] "title"` (header), `[[type #id]] "title"` (block), `[kind #id | "key"] "title"` (child section)
- **4 statement primitives**: `property` (`key = value`), `edge` (directed `->` / undirected `--`), `pipe_row` (`| ... |`), `pipe_sep` (`| --- |`)
- **10 value literals**: `string` (single-line or `"""lang` raw text fence), `number`, `boolean`, `null`, `tbd` (`?`), `ref` (`&...`), `symbol`, `list`, `tuple`, `object`

- **L-3** Layer 1 statement primitives in `v1.0` MUST remain fixed to the 4 kinds `property`, `edge` (operators `->` and `--`), `pipe_row`, and `pipe_sep` (**MUST**). Single-block statements and soft-keyword lookaheads MUST NOT be added (**MUST NOT**).
- **L-4** Every non-`property` statement primitive MUST be reused across **at least two distinct standard blocks** (**MUST**). In `v1.0`, `edge` is shared by 7 standard blocks and `pipe_row` / `pipe_sep` are shared by 3.
- **L-5** Layer 1 lexing, parsing, canonical formatting, and AST semantic diff MUST be completely schema-agnostic (**MUST**). They MUST NOT reference standard block type names, cloud service IDs, or `spec://` / `code://` URI schemes (**MUST NOT**), and they MUST accept, idempotently format, and diff arbitrary `[[custom_type #id]]` and `[[x-org.name #id]]` blocks (**MUST**).
- **L-6** Layer 1 parsing MUST operate purely on the token stream; raw source-string slicing recovery and calling the lexer from the canonical formatter are forbidden (**MUST NOT**).

Reference implementation: the frozen inventories (26 tokens, 10 values, 4 statements, 2 edge operators) and zero domain pollution under `src/core/` are verified by `test/layer-guards.test.ts`.

---

## 3. Layer 2: Document Protocol

Layer 2 defines the page envelope, referencing, unresolved-value, and extension rules shared by every Jiku specification page regardless of domain pack.

- **Page envelope**: `version = 1`, `spec_key`, `title`, 8 optional metadata fields (`type`, `group_key`, `parent_key`, `sort_order`, `doc_status`, `source_commit`, `description`, `lang`), and ordered `blocks[]`
- **Shared primitives**: `id`, `text`, `markdownBody`, `percent`, `jsonValue`, and rejection of reserved keys (`__proto__`, `prototype`, `constructor`)
- **References and assets**: resolution of `&...` literals (`spec://`, `code://`, `http(s)://`, `asset:`) and asset filename rules ([references.en.md](references.en.md))
- **Unresolved `?`**: rejected with `JIKU_UNRESOLVED_TBD` when `allowTbd: false` (default); collected into `tbdItems[]` with optional fields omitted when `allowTbd: true`
- **Extension blocks (`x-`)**: types matching `^x-[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$` are preserved unvalidated as `properties` / `sections` with warning `JIKU_EXTENSION_BLOCK`

- **L-7** Layer 2 protocol definitions MUST NOT depend on any specific standard block type (Layer 3) or external vocabulary registry (Layer 3+ Registry) (**MUST NOT**).
- **L-8** Page-level three-way merge (metadata conflicts, block ordering, creation/removal/invalid-source/invalid-result conflicts) MUST operate as a Layer 2 rule, falling back to whole-block conflict reporting for blocks without element-level merge strategies and for `x-` extension blocks (**MUST**).
- **L-9** The page metadata field list and canonical output order MUST be derived from a single source of truth shared across conversion, merge, patch, and [lowering section 3.1](lowering.en.md#3-page-metadata-and-shared-constraints) (**MUST**).

Reference implementation: `src/specs/protocol.ts`, `src/specs/block-fields.ts`, `src/specs/html-mock-policy.ts`, `src/specs/spec-uri.ts`, `src/specs/spec-metadata.ts`, `src/specs/group-key.ts`, and `src/specs/markdown-images.ts` belong to Layer 2.

---

## 4. Layer 3: Block Catalog and pack isolation

Layer 3 provides the 40 standard block vocabularies built on top of Layer 1's 4 statement primitives and Layer 2's page envelope. To prevent domain bloat and coupling, blocks are partitioned into three packs:

| Pack | Blocks | Domain | Included block `type` values |
| --- | --- | --- | --- |
| **`base`** | 15 | Domain-neutral prose, tables, decision tables, media | `markdown`, `callout`, `html`, `split_view`, `links`, `disclosure`, `checklist`, `open_questions`, `glossary_items`, `code_tabs`, `image`, `diagram`, `compare`, `table`, `decision_table` |
| **`software`** | 24 | Software systems, APIs, databases, flows, operations | `error_definition`, `event_contract`, `field_definitions`, `runbook`, `config_definitions`, `requirements`, `impact_analysis`, `record_layout`, `acceptance_criteria`, `api_operation`, `use_case`, `slo_targets`, `decision_record`, `report_layout`, `screen_layout`, `state_transitions`, `screen_flow`, `data_model`, `job_flow`, `crud_matrix`, `permission_matrix`, `architecture`, `swimlane`, `data_flow` |
| **`embedded`** | 1 (5 modes) | Embedded firmware and hardware diagrams | `embedded_diagram` (`timing` / `bits` / `execution` / `memory` / `communication`) |

- **L-10** Layer 3 block packs (`base`, `software`, `embedded`) MUST NOT directly depend on one another (**MUST NOT**). Any shared field type or predicate MUST be placed in Layer 2 (**MUST**). Where a `base` block carries an optional same-page block ID field that targets another pack's block type (such as `html.fields`), the pack itself stays free of cross-pack schema dependencies and target-type validation lives in the catalog assembly layer.
- **L-11** Every standard block MUST satisfy these schema hygiene rules (**MUST**):
  1. All fixed property keys use `snake_case` (`/^[a-z][a-z0-9_]*$/`).
  2. All fixed-property objects are closed (unknown keys are rejected).
  3. Multi-shape blocks are discriminated unions with an explicit `mode` or `format` discriminator (`architecture`, `data_model`, `data_flow`, `state_transitions`, `embedded_diagram`, `record_layout` — 6 blocks).
  4. Presentation controls are separated from data under `display.*`.
  5. No alias keys, alias section kinds, or shorthand notations for the same meaning ([conformance, one notation](governance.en.md#one-notation)).
- **L-12** Adding a new standard block MUST NOT alter Layer 1 syntax; it MUST be expressed using the existing 4 statement primitives, `[section]` headers, and dotted property paths (**MUST**).
- **L-13** Metadata for all standard blocks (pack, lowering category `6 + 12 + 12 + 10 = 40`, discriminator and variant literals, Layer 1 statement kinds used, and the 21 element-merge blocks) MUST live in a single block manifest kept in sync with the JSON Schema, merge strategies, labels, examples, [blocks.en.md](blocks.en.md), and [lowering.en.md](lowering.en.md) (**MUST**).

Reference implementation: the manifest is `src/specs/block-manifest.ts`; packs live in `src/specs/{base-blocks,diagram-tones}.ts` (`base`), `src/specs/{catalog-blocks,contracts,data-model-keys,design-blocks,flow-blocks,patterns,screen-layout-areas}.ts` (`software`), and `src/specs/embedded/` (`embedded`).

---

## 5. Layer 3+ Registry and Layer 4 (Tooling and Renderer)

External service catalogs change on external schedules unrelated to language grammar or document protocol. Tools and renderers consume the specification contract and must never override its meaning.

- **L-14** External vocabularies such as built-in cloud service IDs ([lowering section 5](lowering.en.md#5-built-in-service-ids), 60 IDs) MUST be isolated in Layer 3+ Registry with zero internal imports (**MUST NOT**). Layer 1, Layer 2, the `base` pack, and the `embedded` pack MUST NOT reference the registry (**MUST NOT**).
- **L-15** Layer 4 (CLI, LSP, editors, HTML/SVG renderer, native linter) MUST NOT introduce private syntax, alias recovery, or implicit fallback semantics that bypass Layers 1–3 (**MUST NOT**). Renderers MUST render every standard block with a dedicated component rather than falling back to the unknown/extension generic view (**MUST NOT**), and transient UI state (collapse, zoom, active tab) MUST NOT leak into required Layer 3 fields (**MUST NOT**).

Reference implementation: Registry is `src/specs/cloud-services.ts`; Layer 4 consists of `src/tools/`, `src/ui/`, `src/renderer/`, and `src/render.tsx`.

---

## 6. Admission criteria and layered conformance

Conformance fixtures are partitioned by layer so independent implementations can certify Layer 1 parsing alone, protocol merge, or the full standard catalog separately.

| Directory | `layer` value | Suites | Scope |
| --- | --- | --- | --- |
| `spec/conformance/core/` | `"L1-core"` | `valid.json`, `invalid.json`, `diff.json` | Layer 1 lexing, parsing, canonical form, AST semantic diff |
| `spec/conformance/protocol/` | `"L2-protocol"` | `merge.json` | Layer 2 page envelope, ordering, three-way merge |
| `spec/conformance/catalog/` | `"L3-catalog"` | `valid.json`, `invalid.json`, `lint.json`, `decision.json`, `logic.json` | Layer 3 lowering, validation, design lint, decision-table evaluation, declarative logic verification (model checking, cross-execution, behavioral diff, test oracle) |

- **L-16** Every JSON fixture under `spec/conformance/` MUST declare a `layer` field (`"L1-core"`, `"L2-protocol"`, or `"L3-catalog"`) matching its directory in addition to `specVersion` (**MUST**). Fixtures under `core/` MUST NOT rely on standard block schema validation (**MUST NOT**).

### Placement and versioning matrix

| Proposed change | Target layer | Version impact | Required evidence |
| --- | --- | --- | --- |
| New statement primitive, operator, or token | Layer 1 | Major (`v2.0`) | Reused by >= 2 standard blocks, proof that `property` + `[section]` is insufficient, [rationale.en.md](rationale.en.md) update |
| New page metadata field or URI scheme | Layer 2 | Minor (optional) or `v2.0` | Universal across all domains and packs |
| Project-specific experimental block | `x-` extension | None | Namespaced `x-<org>.<name>` |
| Domain-neutral standard block (prose / table) | Layer 3 `base` | Minor (`v1.x`) | Zero domain-specific vocabulary; zero L1 changes |
| Domain-specific standard block | Layer 3 `software` / `embedded` / new pack | Minor (`v1.x`) | Zero cross-pack imports; zero L1 changes; manifest, docs, examples, fixtures, and renderer updated together |
| New cloud `service` ID | Layer 3+ Registry | Minor (`v1.x`) | Update `lowering` section 5 table and SVG icon together |
| Styling, search, or simulator improvements | Layer 4 | Implementation package only | Must not alter document schema or canonical form (optional `display.*` only if persisted) |
