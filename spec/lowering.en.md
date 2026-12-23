# Jiku v1.0 Layer 2 conversion and semantics

[English](lowering.en.md) · [日本語](lowering.jp.md)

Layer 2 converts the [core AST](grammar.en.md) to and from `SpecDocument` JSON. The [schema](document.schema.json) describes the document structure. The [block guide](blocks.en.md) covers authoring and the [conformance specification](governance.en.md) covers compatibility.

## 1. Value conversion and key collisions

```mermaid
flowchart TD
  S["Source text"] --> LEN{"Length <= 1,000,000?"}
  LEN -->|No| E1["JIKU_MAX_LENGTH"]
  LEN -->|Yes| L1["L1 Core Parse<br/>(AST + diagnostics)"]
  L1 --> HDR["Header check &<br/>value lowering (? / &)"]
  HDR --> ERR{"Any prior error?"}
  ERR -->|Yes| STOP["Stop & return diagnostics"]
  ERR -->|No| SCH["Closed Schema &<br/>invariant validation"]
  SCH --> OUT["SpecDocument JSON"]
```

Layer 2 validation first checks the input length in UTF-16 code units before stripping a BOM or normalizing newlines. Above 1,000,000 units, return `JIKU_MAX_LENGTH` without lexing. Carry forward the diagnostics of the Layer 1 parser. A missing `ast.header` produces `JIKU_MISSING_HEADER`. A missing `version` defaults to 1. Stop before schema validation if lexing, parsing, or structural conversion produced any error, including `JIKU_UNRESOLVED_TBD`. Validate every object as closed and report undeclared keys as `JIKU_SCHEMA_INVALID`.

`jikuValueToJs` converts strings, numbers, booleans, and null to their JSON equivalents, symbols to strings, and lists and tuples to arrays. At `depth > 64` report `JIKU_MAX_DEPTH` and return null.

For object entries and property statements, dotted segments expand into nested objects. Every segment, including `__proto__`, `constructor`, and `prototype`, is treated as an own property and MUST NOT change a prototype; closed-object validation then rejects undeclared keys.

| Diagnostic | Condition |
| --- | --- |
| `JIKU_DUPLICATE_KEY` | A second assignment to the same leaf in one object. Apply header attributes before property statements. Document-level `blocks` is reserved for block declarations and cannot be assigned directly. |
| `JIKU_PATH_CONFLICT` | An intermediate segment already holds a scalar, null, or array, as in `a = 1` followed by `a.b = 2`. Dotted assignments under document-level `blocks` also conflict. |
| `JIKU_CONFLICTING_ATTR` | Trailing attributes duplicate a protected field supplied by directive or edge syntax. |

## 2. Unresolved values and references

### TBD values

Record every `?` or `? "note"` in `tbdItems[]` as `{ path, note?, span? }`. Strict validation (`allowTbd: false`, the default for `parseSpecJiku`) adds `JIKU_UNRESOLVED_TBD`. In draft mode (`allowTbd: true`), the converter skips the property assignment or removes the element from its list, tuple, or table row. Removing a required field or a cell needed to match table width can still produce `JIKU_SCHEMA_INVALID`. The caller can read `tbdItems` in either case.

### Reference literals

[References section 2](references.en.md#2-writing-references-and-resolving-them-to-uris) defines how a literal resolves to a URI, how it is recorded in `references[]`, and when canonical output writes a literal or a JSON string.

## 3. Page metadata and shared constraints

| Field | Constraint | When absent |
| --- | --- | --- |
| `spec_key` | Header key matching `^[A-Za-z][A-Za-z0-9_-]*$` | Required |
| `title` | Nonblank header string | Required |
| `version` | Exactly 1 | Insert 1 and always serialize |
| `type` | Trimmed string, 1–100 characters. Recognized meanings include `spec`, `constitution`, and `glossary`. | Unset, merge default `"spec"` |
| `group_key` | Trimmed identifier, 1–64 characters, matching the spec key pattern, or null | Unset, merge default null |
| `parent_key` | Spec key or null | Unset, merge default null |
| `sort_order` | Safe integer | Unset, merge default 0 |
| `doc_status` | `draft`, `proposed`, `active`, `on_hold`, `deprecated`, `rejected`, or null | Unset, merge default null |
| `source_commit` | Trimmed string of 1–100 characters without control characters, or null | Unset, merge default null |
| `description` | Nonblank string | Unset |
| `lang` | BCP 47 language tag (language, optional script, region, and variants; at most 35 characters; no private-use tags), for example `ja`, `en-US`, `zh-Hant-TW` | Unset (content language unknown, [i18n section 3](i18n.en.md#3-language-of-source-documents)) |
| `blocks` | At least one block with distinct IDs | Required |

### Common constraints

- Unless otherwise specified, text fields require `s.trim().length > 0`, and required arrays contain 1–200 entries. Block and item IDs follow the spec key pattern. SQL table, column, and index names start with a letter and use only letters, digits, and underscores.
- Spec links match `^spec://[A-Za-z][A-Za-z0-9_-]*(?:#[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*){0,2})?$`. A fragment identifies a block, an item, or a table column.
- Code links match `^code://([^\s#\\]+)(?:#(?:L([1-9]\d*)(?:-L([1-9]\d*))?|symbol:([A-Za-z_$][A-Za-z0-9_$.-]*)))?$`. Limit them to 500 characters. Reject controls, empty path segments, `.`, `..`, a Windows drive letter in the first segment, and encoded `%2e`, `%2f`, `%5c`, or `%00` in any case.
- HTTP links must start with `http://` or `https://` (case-insensitive), contain no control characters, and satisfy `URL.canParse(href)`.
- Asset filenames have at most 128 characters and match `^[a-zA-Z0-9][\w.-]*\.(?:png|jpe?g|webp|svg)$` with a case-insensitive extension.

<a name="4-mappings-for-the-40-block-types"></a>

## 4. Mappings for the 6 standard block types

`[[<type> #<id>]] "<title>" [attrs]` builds `{ id, type, title, ...attrs, ...properties }`. Serialize `display.*` properties first. Always quote `display.menu_group`. Other display properties may use bare symbols when possible.

The headings `[transitions]` and `[relations]` group edge statements. An ID, key, title, or attribute on one of these headings produces `JIKU_UNEXPECTED_SECTION`. Put edge attributes on the individual edge statement. For standard blocks, a section ID, key, or title with no destination field produces `JIKU_UNEXPECTED_SECTION`; two heading components supplying the same field produce `JIKU_DUPLICATE_KEY`; invalid collection types give `JIKU_INVALID_TYPE`; unknown sections yield `JIKU_UNKNOWN_SECTION`.

### 4.1 Nested sections and maps (`nested_map`, 2 blocks)

| Type | Mapping and constraints |
| --- | --- |
| `acceptance_criteria` | `[scenario] "title"` adds to `scenarios`. `[case #id]` appends to the preceding scenario's `cases` or reports `JIKU_ORPHAN_CASE`. In a case, `input.<name> = <val>` with at least two key segments appends `{ name, value }` after existing `inputs`. |
| `api_operation` | `[param]` appends to `parameters`. `[request_body] "description"` creates `request_body`. `[response "status"] "description"` creates `responses[status]`, allowing an ID in place of the key. A missing status gives `JIKU_RESPONSE_STATUS`. `[header]` appends to the preceding response or yields `JIKU_ORPHAN_HEADER`. Supply a parameter or header name once, as a key, ID, or title. A duplicate response status or second request body, even when mixed with property syntax, yields `JIKU_DUPLICATE_KEY`. Write media bodies as `content."type/subtype".schema` or `.example`. |

<a name="diagrams-matrices-and-decision-tables"></a>

### 4.2 Diagrams, matrices, and decision tables (`diagram_matrix`, 4 blocks)

| Type | Mode, sections, and mapping | Protected keys |
| --- | --- | --- |
| `data_model` | Infer `logical` when entities or relations exist and tables and groups are empty. Otherwise use `physical`. Physical groups and tables accept titles or descriptions. A table takes a name as ID or key, `primary_key`, and a 4-column pipe table `\| "name" \| "type" \| "nullable" \| "description" \|` (use `null` when `description` is omitted; optional trailing `{ default, check, enum }`). Writing `columns` as a property gives `JIKU_DATA_MODEL_COLUMNS_PROPERTY`; invalid headers, separators, column counts, or `=>` give `JIKU_DATA_MODEL_COLUMNS_TABLE`. `[index #name \| "name"]` and `[fk]` attach to the preceding `[table]` (`[fk]` takes no ID, key, or title: `JIKU_UNEXPECTED_SECTION`; missing parent gives `JIKU_ORPHAN_INDEX` or `JIKU_ORPHAN_FK`; non-array target gives `JIKU_INVALID_TYPE`). Preserve explicitly empty `indexes` and `foreign_keys`. Logical models accept `[entity #id]` and undirected `--` edges (`from -- to : "title" { from_count = "1", to_count = "0..*" }`) inside entities, directly, or in `[relations]` (`->` gives `JIKU_UNEXPECTED_STATEMENT`; invalid endpoints or missing label give `JIKU_DATA_MODEL_RELATION_EDGE`). Mode conflicts give `JIKU_MODE_MISMATCH`. | Column row: `name`, `type`, `nullable`, `description`. Edge: `from`, `to`, `title`. |
| `decision_table` | Accept only block-level pipe rows and separators (no sections). Writing `conditions`, `outcome_columns`, or `rules` as properties gives `JIKU_DECISION_PROPERTY`. Optional `condition_domains.<column> = [...]` declares a closed domain per condition column. An empty outcome heading after `=>` leaves `outcome_columns` unset. A named heading sets it explicitly. Map the left of `=>` in a rule row to `values` (single string, interval predicate, `"*"`, or list of 2+ distinct strings without `"*"`) and the right to `outcomes`. Write a pipe table. | `values`, `outcomes` |
| `permission_matrix` | `[role #id] "title"` and `[action] "action"` define roles and actions. Within an action, `permissions.<role> = <level>` sets `permissions[role]`. Defining the same role twice in one action, including across `permissions = { ... }` or inline header attributes, gives `JIKU_DUPLICATE_KEY`. | — |
| `state_transitions` | Infer `multi` with one or more `[axis]` sections, otherwise `single`. `[flag #id] "title"` and `[axis #id] "title"` populate `flags` and `axes`. `[state #name \| "name"] "description"` adds to `states` in single mode or to the preceding `[axis]` in multi mode (missing axis gives `JIKU_ORPHAN_STATE`). `[invariant #id] "description"` populates `invariants`, each specifying exactly one of `forbid`, `precedence` (`target`, `requires`), `eventually` (`from`, `target`), or `irreversible` (`when`, `forbid_after`), where each condition clause specifies `states` / `flags` in single mode or `axes.<axis>` / `flags` in multi mode. Axes accept edges; single mode accepts edges directly or in `[transitions]`. A wildcard source adds to `creation_transitions`, other edges to `transitions` (with optional `set_flags` and `sync`). Missing event labels give `JIKU_STATE_EDGE_EVENT`. Incompatible mode gives `JIKU_MODE_MISMATCH`. | Creation: `to`, `event`. Transition: `from`, `to`, `event`. |

When evaluating a decision table, trim condition cells and input values using the whitespace set for `text` in section 3. The condition cell `"*"` matches every input. Interval predicates (`<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b`) match numeric inputs mathematically. A list cell of two or more strings matches when any element equals the input (case-sensitive). Collect rows that match every column in source order.

- `first` (the default) selects the first matching row.
- `unique` reports a violation for multiple matches. `any` permits multiple matches if all outcome arrays are equal, including column order.
- `collect` returns every matching outcome in source order, retaining duplicates.
- For every policy, zero matches leave the outcome undefined.

Beyond decision tables, `state_transitions` (single- and multi-axis with `flags`, `set_flags`, `sync`, `requires`, and `invariants`), `permission_matrix`, and `acceptance_criteria` support deterministic evaluation as declarative data without an expression language ([rationale section 2.3](rationale.en.md#23-expressions-conditionals-and-loops)):
- **Symbolic state-machine model checking (BFS + ROBDD):** explore reachable composite states from initial states while honoring `requires.axes`, `requires.flags`, `set_flags`, and `sync` (automatically promoting beyond 2,048 explicit states to ROBDD symbolic fixpoints), reporting unreachable transitions, composite deadlocks, and shortest counterexample traces for `forbid`, `precedence`, `eventually`, and `irreversible` invariants.
- **Intra-spec cross-execution:** when an `acceptance_criteria` scenario or case references a `decision_table` via `ref` / `requirement_ref` and supplies all condition columns in `inputs`, evaluate the target table to detect uncovered inputs, policy conflicts, or mismatches against `expected`.
- **Behavioral diff:** compare two spec documents by immutable block `#id` to report decision-table input combinations whose outcomes changed, state-machine reachable-state/transition/deadlock changes, and permission-matrix cell changes.
- **Test-oracle export:** emit decision-table rules, state-machine covering traces and negative transition cases, structured acceptance cases, and permission checks as deterministic JSON for implementation test suites.

<a name="extension-blocks-x-"></a>

### 4.3 Extension blocks (`x-`)

A block whose type starts with `x-` ([conformance, extension blocks](governance.en.md#extension-blocks-x-)) maps as follows.

| `.jiku` | `SpecDocument` |
| --- | --- |
| Header attributes and property statements of the block | `properties` (dotted paths expand to nested objects; values are JSON values) |
| `[kind #id \| "key"] "title"` and the property statements under it | `{ kind, id?, key?, title?, properties? }` in `sections[]`, in source order |

- Reference literals `&...` resolve to strings by the [reference resolution rules](references.en.md#2-writing-references-and-resolving-them-to-uris) but are not recorded as references. Canonical output writes them as JSON strings.
- Omit `properties` and `sections` when empty, and write attributes as property statements in canonical output.

<a name="5-built-in-service-ids"></a>

## 5. Block packs and external registries

Domain vocabularies beyond the 6 standard blocks (such as screen flows, architecture diagrams, or cloud service ID catalogs) are kept outside the core catalog as pluggable block packs (`JikuBlockPack`) or `x-<org>.<name>` extension blocks.

- The standard catalog ships only two packs: **`core` (4 blocks)** and **`contracts` (2 blocks)**.
- External packs reuse Layer 1's 4 statement primitives and Layer 2's page envelope while registering domain-specific schemas, lint rules, and 3-way merge strategies.

## 6. Design lint rules

After schema validation, the design lint returns nonblocking warnings containing `rule`, `blockId`, `blockTitle`, `blockType`, optional `targetId`, and `message`. Invisible-character reports also contain `codePoint`, `path`, `index`, and `count`. Multi-page linting tools additionally report cross-page `acceptance_case_mismatch` and cross-block verification warnings.

- `targetId` is the ID of the element that triggered the warning: the `id` of the group, the state name for `state_deadlock`, the 1-based rule row pair `"<rowA>-<rowB>"` for `decision_table_conflict`, `"gap"` for `decision_table_gap`, `"gap_truncated"` for `decision_table_gap_truncated`, the 1-based rule row `"<row>"` for `decision_table_subsumed_rule`, the transition key `"<axisId>:<from>-><to>:<event>"` (with `"*"` for creation transitions and `"main"` for single-mode axes) for `state_unreachable_transition`, `cross_block_unsatisfiable_guard`, and `cross_block_permission_dead_transition`, `"<roleId>:<transitionKey>"` for `cross_block_sod_violation`, `"<table>.<column>"` for `cross_block_state_enum_mismatch`, the invariant `id` for `state_invariant_violation`, `"truncated"` for `state_space_truncated`, the case `id` for `acceptance_case_mismatch`, and `"request_body:<media>"` / `"response:<code>:<media>"` for `api_example_invalid`. For `state_cycle_without_terminal` it is the first state name of the cycle in ascending UTF-16 order, with one warning per cycle. `invisible_character` has no `targetId`.
- `message` is for people and is not normative. Warning order is not specified.

| Rule | Condition |
| --- | --- |
| `unused_group` | A group in a physical `data_model` has no member tables. |
| `state_deadlock` | An initial state or a destination of a creation or ordinary transition is nonterminal and has no exit. Check each axis separately. |
| `state_cycle_without_terminal` | With at least one terminal, a strongly connected component containing a cycle (including a self-loop) cannot reach any terminal. |
| `state_unreachable_transition` | In a multi-axis `state_transitions` block, a creation or ordinary transition can never fire along any reachable path from the initial snapshot while honoring `requires.axes`, `requires.flags`, `set_flags`, and `sync`. |
| `state_invariant_violation` | A declared `[invariant #id]` (`forbid`, `precedence`, `eventually`, or `irreversible`) in a `state_transitions` block is violated by a reachable path from the initial snapshot. |
| `state_space_truncated` | State-space exploration in a `state_transitions` block (automatically promoted to ROBDD symbolic search past 2,048 explicit states) hit the ROBDD node budget (65,536 nodes) or step budget (256 steps) and stopped early. |
| `decision_table_conflict` | In a `decision_table`, two rule rows can match a common input (accounting for `"*"` wildcards, multi-value list cells, and interval predicates) under `hit_policy = unique`, or under `hit_policy = any` with differing `outcomes`. |
| `decision_table_gap` | In a `decision_table` declaring `condition_domains` for every condition column, symbolic region partitioning finds at least one combination in the declared domain matching no rule row. |
| `decision_table_gap_truncated` | In a `decision_table` declaring `condition_domains` for every condition column, symbolic region partitioning exceeded the node budget (16,384 nodes) and stopped early. |
| `decision_table_subsumed_rule` | A `decision_table` rule row has an empty (unsatisfiable) condition or, under `hit_policy = first`, is completely subsumed by the union of earlier rows and can never fire. |
| `cross_block_unsatisfiable_guard` | A `state_transitions` edge declaring `decision_ref` and `decision_outcome` can never be satisfied because no active (non-subsumed, non-empty) rule in the referenced `decision_table` produces that outcome. |
| `cross_block_permission_dead_transition` | A `state_transitions` edge bound to a `permission_matrix` (via `allowed_roles` or `action.ref`) has zero roles permitted to execute it. |
| `cross_block_sod_violation` | A single role in a coupled `permission_matrix` can execute separated `allowed_roles` transitions end-to-end, or is granted access to a reachable transition excluded by its `allowed_roles`. |
| `cross_block_state_enum_mismatch` | A physical `data_model` column referencing a `state_transitions` block or axis via `ref` declares an `enum` that omits at least one reachable state. |
| `acceptance_case_mismatch` | In an `acceptance_criteria` block whose scenario or case references a `decision_table` (same-page, or cross-page in project lint) via `ref` / `requirement_ref`, a case whose `inputs` supply all condition columns of that table yields no matching rule, a `unique`/`any` conflict, or outcomes that do not strictly match `expected`. |
| `api_example_invalid` | An `example` payload in `api_operation` (`request_body.content.*` / `responses.*.content.*`) violates its paired JSON Schema (`schema`). |
| `invisible_character` | A block string contains U+FEFF, U+200B, U+2060, U+00AD, U+202A–U+202E, or U+2066–U+2069. Exclude U+200C/U+200D. Group occurrences by field and code point. |

<a name="7-input-files-and-embedded-languages"></a>

## 7. Input files and embedded Jiku

### Input files and encoding

[Tooling section 4](tooling.en.md#4-input-set-and-reading-files) defines how the input set is built from `.jiku` and Markdown files, deduplication, and strict UTF-8 reading. [References section 7](references.en.md#7-projects-and-resolution-rules) defines projects and reference resolution.

### Markdown-embedded extraction rules

- Tools extract fenced ` ```jiku ` blocks from `.md` / `.markdown` files in source order and assemble them into a virtual Jiku document.
- When `[spec KEY]` is omitted inside a Markdown file, tools synthesize the page header from YAML frontmatter (`spec_key` / `title`) or the filename.
- All syntax, schema, and lint diagnostic spans are mapped back to 1-based line numbers in the original Markdown file.
