# Writing Jiku pages and standard blocks (6 blocks)

[English](blocks.en.md) · [日本語](blocks.jp.md) · [Grammar](grammar.en.md) · [Layer 2 conversion](lowering.en.md) · [Conformance](governance.en.md)

## Your first page

Jiku treats **Markdown-embedded ` ```jiku ` fences** and **standalone `.jiku` files** as first-class inputs. Save the following as `ORDER-001.jiku` (or inside a Markdown fence) and run `jiku lint` to verify state machines, decision tables, and acceptance criteria.

```jiku
[spec ORDER-001] "Order and Shipping"
version = 1

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.Tier = ["free", "pro"]
condition_domains."Order Total" = ["< $50", ">= $50"]
| "Tier" | "Order Total" => "Shipping" |
| --- | --- => --- |
| "pro" | "*" => "Free" |
| "free" | ">= $50" => "Free" |
| "free" | "< $50" => "$5" |
```

See [README.en.md](../README.en.md) for installation and CLI usage.

## Common blocks

Start a page with `[spec KEY] "Title"`, optional metadata (`version = 1`, `type`, `group_key`, `parent_key`, `sort_order`, `doc_status`, `source_commit`, `description`, `lang`), and ordered `[[type #id]] "Heading"` declarations for the 6 standard blocks or `x-` extension blocks.

When embedding ` ```jiku ` blocks inside Markdown (`.md` / `.markdown`), the `[spec ...]` header may be omitted and is derived from YAML frontmatter `spec_key` or the filename (see [order-spec.md](../examples/order-spec.md)).

### Decision tables and pipe syntax

- `decision_table` separates condition columns from outcome columns with `=>` and accepts an optional trailing `{ reason = "..." }`. An empty heading after `=>` denotes a single implicit outcome column.
- Numeric and interval predicates (`<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b`) participate in `hit_policy = unique` / `any` conflict checks and `condition_domains` completeness checks.
- Physical `data_model` tables use a 4-column pipe table `| "name" | "type" | "nullable" | "description" |`. Every cell is a strict Jiku value supporting `? "TBD"` and `&SPEC#id`.

```jiku
[[decision_table #approval]] "Approval route"
hit_policy = first
| "Amount" | "Role" => "Approver" | "Notify finance" |
| --- | --- => --- | --- |
| "< 100000" | "Employee" => "Team lead" | "No" |
| ">= 100000" | "Employee" => "Department head" | "Yes" | { reason = "High-value approval policy" }
```

## Block reference

The standard catalog focuses on **2 packs and 6 standard blocks** designed for deterministic verification, behavioral diffs, and test-oracle generation (see [jiku-showcase.jiku](../examples/jiku-showcase.jiku) and the 3-document [expense catalog](../examples/spec-catalog/README.en.md)).

| Pack | Block `type` | Primary Jiku syntax |
| --- | --- | --- |
| **`core`** (4 behavior blocks) | `state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria` | `[flag #id]` / `[axis #id]` / `[state #name]` / `[invariant #id]` / `from -> to : "ev"`, `\| "Condition" => "Outcome" \|`, `[role #id]` + `[action]` + `permissions.<role>`, `[scenario]` + `[case #id]` (`input."Field" = value`) |
| **`contracts`** (2 contract blocks) | `api_operation`, `data_model` | `[param "name"]` / `[request_body]` / `[response "200"]` + `[header "name"]`, `[group #id]` / `[table #name]` (`primary_key` + 4-column pipe table) + `[index #name]` + `[fk]` / `[entity #id]` + `a -- b : "relation"` |

### Choosing blocks

| Purpose | Block | Verification & diff capability |
| --- | --- | --- |
| Lifecycles, multi-axis states, temporal invariants | `state_transitions` (`mode: single \| multi`) | BFS + ROBDD symbolic model checking for deadlocks, unreachable transitions, `forbid`/`precedence`/`eventually`/`irreversible` invariant violations, and shortest counterexample traces |
| Business rules, pricing, approval logic | `decision_table` | Conflict & completeness checks (including intervals), behavioral diff, and test-oracle generation |
| Role × action access control | `permission_matrix` | Duplicate-role detection, role-by-action permission diffs, and permission check export |
| Given-When-Then concrete cases | `acceptance_criteria` | Cross-execution against referenced `decision_table` blocks to catch intra-spec contradictions |
| HTTP API operations & schemas | `api_operation` | Path-placeholder parity, JSON Schema example checks, and OpenAPI drift detection |
| Physical tables & logical ER models | `data_model` (`mode: physical \| logical`) | PK/FK/unique-index checks, SQL DDL conversion & drift detection, large ER ([example](../examples/data-model-large.jiku)) |
| Product-specific blocks & metadata | `x-<org>.<name>` / `JikuBlockPack` | Extensible validation & rendering via plug-in packs while keeping Layer 1/2 syntax and 3-way merge |

Spec links address pages, blocks, items (`spec://PAGE#block.item`), or physical columns (`spec://PAGE#block.table.col`). See [references](references.en.md) for URI rules and resolution.

### Shared schema conventions

- Use `snake_case` for all fixed keys. Use `title` for display labels and `name` for technical identifiers (SQL table/column names, HTTP parameter names, state names).
- Multi-mode blocks use an explicit `mode` discriminator: `data_model` (`physical | logical`) and `state_transitions` (`single | multi`) — 2 blocks.
- Presentation settings live under `display.*` (`menu_group`, `view`). See the [metadata table](lowering.en.md#3-page-metadata-and-shared-constraints) and [JSON Schema](document.schema.json).

| Block | Required & primary fields |
| --- | --- |
| `state_transitions` | `mode` (`single` / `multi`). Single mode takes `transitions` (`from`, `event`, `to`, optional `guard`, `requires`, `set_flags`, `sync`, `decision_ref`, `decision_outcome`, `allowed_roles`, `ref`) and optional `initial`, `terminal`, `states`, `creation_transitions`. Multi mode takes 2–8 `axes` with unique IDs. Both modes accept 1–50 `flags` and 1–50 declared `invariants` (`[invariant #id]`, each declaring exactly one of `forbid`, `precedence`, `eventually`, or `irreversible`). |
| `decision_table` | `conditions` and `rules` (`values`: string, `"*"`, or 2+ distinct strings without `"*"`; `outcomes`; optional `reason`), plus optional `outcome_columns`, `description`, `hit_policy` (`first`, `unique`, `any`, `collect`), and `condition_domains`. |
| `permission_matrix` | 1–50 `roles` (unique `id`, `title`) and 1–200 `actions` (`action`, `permissions` covering all roles, optional `condition`, `ref`). |
| `acceptance_criteria` | 1–200 `scenarios` (`title`, `given`, `when`, `then`, optional `ref`, `cases`). Each `case` has a block-unique `id` addressable as `#<block>.<case>`, 1–200 `inputs`, `expected`, and optional `requirement_ref`. |
| `api_operation` | `method`, slash-prefixed `path`, and 1+ `responses` (`100`–`599` or `default`, `description`, optional `error_ref`, `headers`, `content`), plus optional `description`, `authentication`, `common_response_refs`, `parameters` (path params match placeholders 1:1 and are required), and `request_body`. |
| `data_model` | Physical mode: 1–200 `tables` (SQL `name`, 4-column `columns` pipe table with optional `{ default, check, enum, ref }`, non-nullable `primary_key`, optional `indexes`, `foreign_keys`, `group`, `scope`) and optional 1–50 `groups`. Logical mode: 1–200 `entities` (`id`, `title`, optional `description`, `attributes`, `ref`) and `relations` (`from`, `to`, `title`, `from_count`, `to_count`). |

## Validation and diagnostics

Use `validateSpecJiku` for draft diagnostics and TBD extraction, and `parseSpecJiku` for strict parsing.

| API | Purpose |
| --- | --- |
| `parseSpecJiku(source)` | Strict parse and schema validation across all 6 standard blocks |
| `validateSpecJiku(source, { allowTbd? })` | Returns structured diagnostics (`valid`, `document?`, `ast`, `diagnostics[]`, `tbdItems[]`, `references[]`) |
| `formatSpecJiku(doc)` / `formatBlockJiku(block)` | Deterministic serialization to canonical `.jiku` |
| `diffSpecJiku(before, after)` | AST semantic diff by immutable block `#id` (renames, moves, TBD resolution, impacted refs) |

### Diagnostic codes

Every `JikuDiagnostic` carries `{ code, severity, message, path?, span? }` with 1-based `line`/`col` and 0-based `offset`. Layer 1 lexer (`JIKU_LEX_*`) and parser (`JIKU_PARSE_*`) codes are defined in [grammar section 5](grammar.en.md#5-core-diagnostics).

#### Layer 2: conversion, semantic validation, and schema diagnostics (`JIKU_*`)

| Category | Codes | Summary |
| --- | --- | --- |
| Document limits, TBD & schema | `JIKU_MAX_LENGTH`, `JIKU_MISSING_HEADER`, `JIKU_MAX_DEPTH`, `JIKU_UNRESOLVED_TBD`, `JIKU_SCHEMA_INVALID`, `JIKU_SCHEMA_HINT` (info), `JIKU_EXTENSION_BLOCK` (warning) | Input length limit, missing `[spec KEY]`, nesting depth limit (64), strict unresolved `?`, closed-object schema & invariant validation across all 6 standard blocks |
| Structure, types & modes | `JIKU_DUPLICATE_KEY`, `JIKU_PATH_CONFLICT`, `JIKU_CONFLICTING_ATTR`, `JIKU_INVALID_TYPE`, `JIKU_MODE_MISMATCH`, `JIKU_UNEXPECTED_STATEMENT`, `JIKU_UNEXPECTED_SECTION`, `JIKU_UNKNOWN_SECTION`, `JIKU_RESPONSE_STATUS` | Duplicate keys, path collisions, protected attr conflicts, type mismatches, mode/section mismatches, invalid statements/sections, missing HTTP response status |
| Orphan child sections | `JIKU_ORPHAN_CASE`, `JIKU_ORPHAN_HEADER`, `JIKU_ORPHAN_STATE`, `JIKU_ORPHAN_INDEX`, `JIKU_ORPHAN_FK` | Child section declared without its parent (`[scenario]`, `[response]`, `[axis]`, `[table]`) |
| Graph & edge semantics | `JIKU_STATE_EDGE_FROM`, `JIKU_STATE_EDGE_TO`, `JIKU_STATE_EDGE_EVENT`, `JIKU_DATA_MODEL_RELATION_EDGE` | Invalid edge endpoints or missing event/relation labels in `state_transitions` or logical `data_model` |
| Pipe tables (`decision_table` / `data_model`) | `JIKU_DECISION_PIPE_ARROW`, `JIKU_DECISION_PROPERTY`, `JIKU_DECISION_DUPLICATE_SEP`, `JIKU_DECISION_MISSING_HEADER`, `JIKU_DECISION_HEADER_ROWS`, `JIKU_DECISION_HEADER_ATTRS`, `JIKU_DECISION_SEP_MISMATCH`, `JIKU_DECISION_MISSING_SEP`, `JIKU_DATA_MODEL_COLUMNS_PROPERTY`, `JIKU_DATA_MODEL_COLUMNS_TABLE` | Writing table data as properties, missing/duplicate/mismatched headers or separators, `=>` in `data_model`, missing `=>` or trailing header attributes in `decision_table` |

### Invisible characters

Lexing strips only a leading file BOM (`U+FEFF`). Mid-document invisible characters (`U+FEFF`, `U+200B`, `U+2060`, `U+00AD`, `U+202A`–`U+202E`, `U+2066`–`U+2069`; excluding `U+200C`/`U+200D`) are preserved by the parser and reported by the `invisible_character` design lint rule ([lowering section 6](lowering.en.md#6-design-lint-rules)) with `blockId`, `codePoint`, `path`, `index`, and `count`.
