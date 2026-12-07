# Jiku Layer Boundary Review Guide — Keeping the Language Philosophy Intact in PR Reviews

[English](layer-review-guide.en.md) · [日本語](layer-review-guide.jp.md)

[30-Second Mental Model](#1-the-30-second-mental-model) · [Placement Flowchart](#2-where-does-this-change-belong) · [NG vs OK Examples](#3-ng-vs-ok-pr-diff-examples) · [Historical Lessons](#4-why-single-block-statements-were-removed) · [Red Flags](#5-seven-red-flags-in-pr-review) · [Checklist & Guard Tests](#6-layer-review-checklist--automated-guard-tests) · [Four Gates for L1](#7-if-you-truly-need-new-layer-1-syntax)

> **Purpose of this article**
> Jiku aims to combine **a small, broadly adoptable text syntax** with **a specification DSL built for Git diff review, AI editing, and dedicated diagram rendering**. That balance rests on the **4-Layer + Registry architecture ([spec/layers.en.md](../spec/layers.en.md))**.
> Use this guide — whether you are a human reviewer or an AI coding agent — to judge unambiguously whether a pull request respects every layer boundary.

---

## 1. The 30-second mental model

Jiku's Core Syntax (Layer 1) rests on just **three pillars**:

```text
Outline      : [spec KEY] "title"  /  [[type #id]] "title"  /  [kind #id | "key"] "title"
4 statements : property (=)  /  edge (-> and --)  /  pipe_row (| ... |)  /  pipe_sep (| --- |)
Values       : "string" / """lang / number / true·false / null / ? / &ref / symbol / [...] / (...) / {...}
```

Remember one rule of thumb:

- Writing **data** → `=` (`property`)
- Writing **relationships** → `->` (directed) or `--` (undirected) (`edge`)
- Writing **tables** → `| |` and `| --- |` (`pipe_row` / `pipe_sep`)
- Grouping **items** → `[[block #id]]` and `[section]`

If you feel tempted to add a **fifth statement kind or a dedicated keyword for a single block**, 99% of the time you are crossing a layer boundary.

---

## 2. Where does this change belong?

Before editing or approving a PR, pick **exactly one target layer** using this flowchart:

```mermaid
flowchart TD
  Q1{"Execution, macros, include,<br/>or alias shorthand?"} -->|Yes| REJECT["Do not adopt<br/>(spec/rationale.en.md)"]
  Q1 -->|No| Q2{"Visual styling, search, simulator,<br/>or CLI/LSP only?"}
  Q2 -->|Yes| L4["Layer 4: Tooling / Renderer<br/>(src/tools/, src/renderer/)"]
  Q2 -->|No| Q3{"External service ID or<br/>icon vocabulary addition?"}
  Q3 -->|Yes| REG["Layer 3+ Registry<br/>(src/specs/cloud-services.ts)"]
  Q3 -->|No| Q4{"Project-specific or<br/>experimental block?"}
  Q4 -->|Yes| EXT["x- extension block<br/>([[x-org.name #id]])"]
  Q4 -->|No| Q5{"New block type or<br/>block-level field?"}
  Q5 -->|Yes| Q6{"Domain-neutral prose<br/>or table block?"}
  Q6 -->|Yes| BASE["Layer 3: base pack<br/>(src/specs/base-blocks.ts)"]
  Q6 -->|No| DOMAIN["Layer 3: software / embedded / new pack<br/>(zero cross-pack imports)"]
  Q5 -->|No| Q7{"Envelope, URI, or ? rule shared<br/>by all pages and packs?"}
  Q7 -->|Yes| L2["Layer 2: Document Protocol<br/>(src/specs/protocol.ts, etc.)"]
  Q7 -->|No| L1["Layer 1: Core Syntax<br/>(v2.0 only — see Section 7)"]
```

### Quick lookup

| What you want to change | Right layer | Layers you must NOT touch |
| --- | --- | --- |
| How permission matrices or DB models are authored | Layer 3 (`software`) + adapter | `src/core/` (L1) |
| A new embedded diagram mode | Layer 3 (`embedded`) | `base` / `software` / `cloud-services.ts` / `src/core/` |
| A new cloud icon such as `aws.bedrock` | Layer 3+ Registry + `lowering` §5 + `cloud-icons.ts` | `src/core/` / L2 / `base` / `embedded` |
| Page-level metadata (e.g., `lang`) | Layer 2 (`protocol.ts`) | `src/core/` |
| HTML folding, zoom, or print layout | Layer 4 (`src/renderer/`) | Required fields in L1–L3 schemas |
| A team-specific schedule chart | `[[x-team.gantt #plan]]` | Standard 39-block schema |

---

## 3. NG vs OK PR diff examples

### Example 1: Adding a block-specific keyword statement (L3 leaking into L1)

```diff
- // NG: adding a single-block statement in src/core/types.ts
- | { kind: "route"; method: string; path: string; handler: string }
-
- // NG: introducing a soft-keyword line in source documents
- route GET "/users" => list_users
```

```jiku
// OK: zero lines changed in Layer 1 — express it with [section] and property
[route #list_users] "List users"
method = GET
path = "/users"
```

**Why NG**: A single soft keyword forces special cases into every independent parser, formatter, editor grammar, and AST differ — and creates lookahead ambiguity whenever `route` is used as a normal property key.

---

### Example 2: Adding an alias "for convenience" (violating One Notation)

```diff
- // NG: accepting pk as an alias for primary_key
- const pk = tbl.primary_key ?? tbl.pk;
```

```jiku
// OK: accept only primary_key; reject unknown keys with JIKU_SCHEMA_INVALID
[table #orders] "Orders"
primary_key = [id]
```

**Why NG**: When humans and AI agents mix alternate spellings, `git diff` fills with meaningless churn. Jiku **normalizes whitespace/layout**, never alternate keywords or field aliases ([governance.en.md §2.2](../spec/governance.en.md#one-notation)).

---

### Example 3: Leaking cloud service IDs into L1, L2, or `base` (Registry leak)

```diff
- // NG: referencing cloud IDs from src/specs/block-fields.ts (L2) or spec/grammar.en.md (L1)
- import { cloudServiceIds } from "./cloud-services";
```

```ts
// OK: only the software pack, catalog-index, and renderer may import cloud-services.ts.
// Even grammar examples use neutral dotted symbols like `http.get` instead of `aws.s3`.
```

**Why NG**: New AWS/GCP services must never force revisions to the core grammar or document protocol.

---

### Example 4: Cross-pack imports inside Layer 3 (horizontal coupling)

```diff
- // NG: importing a software-pack file from src/specs/embedded/communication.ts
- import { jsonValue } from "../contracts";
```

```ts
// OK: lift genuinely shared primitives into Layer 2 (src/specs/block-fields.ts)
import { jsonValue } from "../block-fields";
```

**Why NG**: Someone consuming only `embedded` should not pull in `software` (DB, API, cloud icons). `test/code-health.test.ts` fails immediately on any import between `catalog-base`, `catalog-software`, and `catalog-embedded`.

---

### Example 5: Pushing renderer UI state into block data (L4 leaking into L3)

```diff
- // NG: mixing view knobs directly into top-level block fields
- [[screen_flow #checkout]] "Checkout flow"
- default_zoom = 1.2
- collapsed_sidebar = true
```

```jiku
// OK: isolate persisted presentation options under optional display.*
// Keep transient UI state (zoom level, sidebar toggle) inside the renderer.
[[screen_flow #checkout]] "Checkout flow"
display.view = overview
```

**Why NG**: Reviewers must be able to tell at a glance whether a diff changes **what the system does** or merely **how it is displayed**.

---

## 4. Why single-block statements were removed

During the pre-v1.0 redesign (Plan A), Jiku removed **8 single-block statements** (`perm`, `crud`, `state`, `journey`, `col`, `index`, `fk`, `relation`), **7 soft-keyword lookaheads**, 2 specialized tokens (`..`, `!`), raw source-string slicing in the parser, and the `columns` ordering special-case in `diff.ts`.

| Before (single-block L1 syntax) | v1.0 (4 generic primitives) | L1 primitive used |
| --- | --- | --- |
| `perm admin = allow` | `permissions.admin = allow` | `property` |
| `crud orders : CRU` | `access.orders = CRU` | `property` |
| `state pending "Pending"` | `[state #pending] "Pending"` | `[section]` |
| `[journeys]` + `journey #main "Main" : a -> b` | `[journey #main] "Main" { steps = [a, b] }` | `[section]` + `property` |
| `col id : uuid pk` | 4-column pipe table `\| "id" \| "uuid" \| false \| "ID" \|` | `pipe_row` / `pipe_sep` |
| `index idx (email) unique` / `fk (uid) -> users(id)` | `[index #idx]` / `[fk]` | `[section]` + `property` |
| `a (1) -- (0..*) b : "owns"` | `a -- b : "owns" { from_count = "1", to_count = "0..*" }` | `edge` (undirected `--`) |

What this achieved:

1. **Leaner core**: ~1,000 lines deleted in `src/core/`; `parser.ts` is purely token-stream driven and `formatter.ts` no longer imports `lexer.ts`.
2. **No diff hacks**: Because physical table columns are now `pipe_row` statements, ordered column diffs work automatically with zero column-specific code in `diff.ts`.
3. **100% preserved JSON model**: All 27 example documents lowered to byte-identical `SpecDocument` JSON — zero breakage across renderers, simulators, importers, LSP, or three-way merge.
4. **Proof by example**: `embedded_diagram` (5 modes) was already added without touching a single character of Layer 1, needing only a compact ~60-line adapter. Every future standard block follows that template.

---

## 5. Seven red flags in PR review

Pause before approving whenever a PR diff exhibits any of the following:

1. **`src/core/` appears in a block-addition PR** — new blocks belong solely in Layer 3 (`L-12`).
2. **`tok.kind === "ident" && tok.value === "..."` appears in `parser.ts`** — returning soft keywords (`L-3`).
3. **`source.slice(...)` in `parser.ts` or `from "./lexer"` in `formatter.ts`** — raw-source coupling (`L-6`).
4. **`??` alias fallbacks described as "for convenience" or "for compatibility"** — breaks One Notation (`L-11`).
5. **`camelCase` keys or open objects (`additionalProperties: true`) in schemas** — breaks schema hygiene (`L-11`).
6. **A new block PR omits any of `block-manifest.ts`, `spec/blocks.*`, `spec/lowering.*`, `examples/`, or `spec/conformance/catalog/`** — breaks single-source-of-truth adoption (`L-13`, `governance §2.4`).
7. **Library terms (`Valibot`, `v.variant`, `strictObject`) or unannotated `src/...` paths in normative `spec/*.md` prose** — breaks implementation neutrality (`governance §1.1`).

---

## 6. Layer review checklist × automated guard tests

Jiku enforces every mechanical invariant in CI rather than relying on reviewer memory. During review, verify CI is green **and** inspect the judgment calls listed on the right:

| Layer | Req IDs | Automated guard (CI) | What human / AI reviewers verify |
| --- | --- | --- | --- |
| **Overall DAG** | `L-1`, `L-2` | `test/code-health.test.ts` (layer DAG, zero cycles, explicit classification of every `src/specs/` file, zero unused exports), `test/boundaries.test.ts` | Does the new module's layer match its actual responsibility (not dumped into `catalog-index` or `leaf`)? |
| **Layer 1** | `L-3`–`L-6` | `test/layer-guards.test.ts` (frozen `JIKU_*_KINDS`, zero domain vocabulary, multi-block reuse `>= 2`, unknown-block round-trip, `formatter` independent of `lexer`), `test/jiku-conformance.test.ts` (`core/` covering all 46 reachable diagnostic codes) | Are diagnostics clear, positioned accurately, and well-behaved on non-ASCII text? |
| **Layer 2** | `L-7`–`L-9` | `test/layer-guards.test.ts` (zero block/registry refs in L2), `test/spec-docs.test.ts` (`pageMetadataKeys` order), `protocol/merge.json` | Is the rule genuinely universal across every domain and pack? |
| **Layer 3** | `L-10`–`L-13` | `test/code-health.test.ts` (zero cross-pack imports), `test/layer-guards.test.ts` (manifest ⇔ schema / pack files / `lowering` §4 tables & sum formula / `blocks` summary & discriminators / `block-merge.ts` 20 cases / labels / all 39 example round-trips & observed AST statement kinds / `snake_case` & closed objects) | Can an existing block or `x-` extension handle this instead? Are human labels `title` and technical IDs `name`? |
| **Registry** | `L-14` | `test/layer-guards.test.ts` (zero internal imports, 60 `cloudServiceIds` ⇔ `lowering` §5 table) | Is `<provider>.<short>` naming consistent and is the SVG icon legible? |
| **Layer 4** | `L-15` | `test/layer-guards.test.ts` (no standard block hits `LegacyBlockFallback` or `ExtensionBlockView`), `test/renderer-profile.test.tsx`, `scripts/browser-e2e.ts`, `native/test/compatibility.ts` | Desktop & mobile readability, keyboard accessibility, and zero undocumented fallback semantics? |
| **Specs & Tests** | `L-16` | `test/spec-docs.test.ts` (no library terms, valid links, full & zero-orphan diagnostic codes, `conformance/**/*.json` `layer` field, unique `T-`/`I-`/`L-` IDs, live migration examples), `test/spec-editions.test.ts` (JP/EN parity), `scripts/mutation.ts` (all 24 mutants caught) | Can another language implement the rule from the spec alone without reading TypeScript? |

---

## 7. If you truly need new Layer 1 syntax

Any future `v2.0` proposal to add a Layer 1 statement primitive or operator must clear **all four gates**:

1. **Insufficiency of the 4 primitives**: Demonstrate real examples written with `property` (including dotted paths), `edge` (`->` / `--`), `pipe_row` / `pipe_sep`, and `[section]` proving that diff clarity or error prevention suffers fundamentally.
2. **Multi-block reuse (`L-4`)**: Show natural reuse across at least two distinct standard blocks (ideally across packs) with zero domain-specific keywords in the grammar.
3. **One-line, column-0, token-driven discipline (`L-6`)**: No indentation sensitivity, no soft keywords, no raw source slicing, and a unique canonical form.
4. **Full ecosystem update**: Ship updates to `spec/grammar.{jp,en}.md`, `spec/layers.{jp,en}.md`, `spec/rationale.{jp,en}.md`, `spec/conformance/core/`, the reference implementation, native lint, editor integrations (VS Code / Neovim), and `test/layer-guards.test.ts` together as a `v2.0` release.

> **When in doubt**: Prototype first as an `x-<org>.<name>` extension block using `property` and `[section]`. Only structures proven in real specifications deserve promotion to a Layer 3 standard block — and rarer still, to Layer 1.
