# Jiku language specification changelog

[English](CHANGELOG.en.md) · [日本語](CHANGELOG.jp.md)

This document records revisions of the language specification (under `spec/`). Versioning and the revision process follow [conformance section 2](governance.en.md#2-versions-compatibility-and-extensions). Changes to the reference implementation package are not recorded here.

Entries in each version use these kinds.

- **Breaking changes**: changes that reject existing valid documents or change canonical form (only in a major version)
- **Added**: syntax, blocks, fields, or diagnostics that do not break existing valid documents
- **Changed**: clarified normative text, or changed diagnostic severity or decisions
- **Removed**: removed syntax, fields, or diagnostics
- **Documentation**: explanations added or corrected without normative effect

## [1.0] - Unreleased

Before the public release of v1.0, gaps in the specification were filled and alternative notations were removed.

### Breaking changes

- **Slimmed Layer 1 core syntax to 4 generic primitives (Plan A):** Removed 8 single-block statements (`perm`, `crud`, `state`, `journey`, `col`, `index`, `fk`, `relation`), 7 soft-keyword lookaheads, 2 specialized tokens (`..`, `!`), the `pk` alias, and the `[journeys]` wrapper. Layer 1 now has only `property`, `edge` (`->` / `--`), `pipe_row`, and `pipe_sep`. See [migration section 6](migration.en.md) for updating the 5 affected blocks (`permission_matrix`, `crud_matrix`, `state_transitions`, `screen_flow`, `data_model`). The `SpecDocument` JSON model is unchanged.
- **Layered conformance directories:** Split `spec/conformance/` into `core/` (`L1-core`), `protocol/` (`L2-protocol`), and `catalog/` (`L3-catalog`), renaming `layer2-valid.json` / `layer2-invalid.json` to `catalog/valid.json` / `catalog/invalid.json` and requiring a matching `layer` field in every suite ([layers section 6](layers.en.md#6-admission-criteria-and-layered-conformance)).

- Formatters that accept isolated surrogates preserve their values across a UTF-8 file round trip by using JSON quoting for affected fences.

- Reject non-array list fields in single-list blocks and duplicate diagram annotation IDs within each map before formatting.

- Acceptance cases can be referenced as `&SPEC#block.case`. Give each case a distinct ID in documents that previously reused case IDs across scenarios in the same block.

- Decision table conditions use `"*"` for a wildcard. If an existing table relied on words such as `"any"`, `"任意"`, `"該当なし"` or dashes matching every input in the simulator, change those cells to `"*"`.

- Removed alternative notations. `[spec #KEY]`, the array forms of `table` and `decision_table` with `row` and `rule` statements, and section aliases such as `[item]` are no longer accepted ([conformance, one notation](governance.en.md#one-notation)).
- `//` comments are now kept in the AST and canonical form, which changes the canonical form of documents with comments ([grammar section 3.5](grammar.en.md#35-canonical-formatting-rules) rule 8).

### Added

- Added declarative state-machine invariants (`[invariant #id]` / `forbid` on `state_transitions`), finite condition domains (`condition_domains`) and multi-value condition list cells on `decision_table`, four new design lint rules (`state_invariant_violation`, `decision_table_gap`, `api_example_invalid`, `glossary_avoid_term`; 19 total), and cross-page project linting for `acceptance_case_mismatch` and `glossary_avoid_term` ([lowering](lowering.en.md#6-design-lint-rules)).
- Added declarative executable-logic verification (lightweight model checking, intra-spec cross-execution, behavioral diff, and test-oracle export over `decision_table`, `state_transitions`, `permission_matrix`, and `acceptance_criteria` without adding an expression language), three new design lint rules (`decision_table_conflict`, `state_unreachable_transition`, `acceptance_case_mismatch`), and the `spec/conformance/catalog/logic.json` conformance suite ([rationale](rationale.en.md#23-expressions-conditionals-and-loops), [lowering](lowering.en.md#6-design-lint-rules)).
- Added the `kind = custom` local HTML slot to `screen_layout` `[region]` sections (`source = """html ... """` with optional `display.height` in `40..2000` px). It shares `<meta>`/`<base>` rejection, `sandbox=""` iframe isolation, and CSP enforcement with `html`, while participating in unified `flat`/`by_region` `data-field-id` auto-numbering, badge injection, external linked chip bar, lint checks, Markdown fenced HTML output, and 3-way merge alongside standard regions ([example](../examples/screen-layout.jiku), [blocks](blocks.en.md), [lowering](lowering.en.md)).
- Added the `screen_layout` block (`software` pack, 40th standard block): CSS Grid-style `areas`, `[region #id]` sections, and `items` (with optional `span` and `note`) rendered as inline DOM/SVG wireframes, with `flat` / `by_region` automatic numbering from `field_definitions`, `split_view` bidirectional hover linking, Markdown output, element-level 3-way merge, and `undefined_field_id` / `unplaced_field_id` lint checks ([example](../examples/screen-layout.jiku), [blocks](blocks.en.md), [lowering](lowering.en.md)).
- Added optional `fields` binding on `html` blocks (plus implicit `split_view` pairing), `sandbox=""`-safe `data-field-id` automatic number badge injection with an external linked chip bar, and `undefined_field_id` / `unplaced_field_id` lint rules ([blocks](blocks.en.md), [lowering](lowering.en.md)).
- Undirected edge operator `--` (`op: "->" | "--"`) on Layer 1 `edge` statements ([grammar](grammar.en.md)).
- Normative 4-Layer + Registry specification ([layers](layers.en.md), requirement IDs `L-1`–`L-16`) defining isolated Layer 3 packs (`base`: 15, `software`: 23, `embedded`: 1) and Layer 3+ Registry separation.

- `embedded_diagram` / `communication` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `memory` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `execution` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `bits` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- TBD diffs distinguish literal keys containing dots or brackets from nested paths and list indices.

- Semantic diffs report changes to the declaration order of physical table columns (handled directly via ordered `pipe_row` diffing after Plan A).

- Page merges retain invalid candidates for repair and report an `invalid-result` conflict.

- Section diffs record changes of position, including reordered runbook steps.

- `embedded_diagram` / `timing` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- Extension blocks `x-<name>` (namespaced as `x-<org>.<name>`) and the warning `JIKU_EXTENSION_BLOCK` ([conformance, extension blocks](governance.en.md#extension-blocks-x-)).
- Page metadata `lang` (BCP 47) and renderer requirement R-15 ([i18n](i18n.en.md)).
- The references and name resolution specification ([references](references.en.md)).
- Renderer requirements R-1 to R-14 and the Renderer profile ([conformance section 6](governance.en.md#6-renderer-requirements)).
- The tooling specification (exit status, diagnostic output, input sets, LSP integration) and the Tooling profile ([tooling](tooling.en.md)).
- Conformance suites `merge.json` and `lint.json`, and whole-value comparison of expected diffs ([grammar, conformance fixtures](grammar.en.md#conformance-fixtures)).
- The revision process and criteria for adding standard blocks ([conformance, revision process](governance.en.md#revision-process)).

### Changed

- **Compatibility note — gap-free standalone `field_definitions` numbering:** Standalone numbering now counts only `id`-bearing rows (`1, 2, 3…`) instead of `rowIndex + 1`. Existing documents that pair a `field_definitions` block containing un-ID'd rows with an `image` via `split_view` (`display.link_by = annotation_number`) should update subsequent `[annotation]` numbers to match the contiguous `id`-bearing row numbers ([blocks](blocks.en.md)).
- Semantic diffs match attributed sections without an ID, key, or title (such as `[fk] { ... }`) by their canonical attributes instead of position, so inserting or removing an earlier section no longer pairs unrelated foreign keys ([governance](governance.en.md)).

### Documentation

- Added the PR [Layer Boundary Review Guide](../docs/layer-review-guide.en.md) and updated `ARCHITECTURE.md`, `README.md`, and `rationale.md` for the 4-layer + Registry architecture.
- Fixed the section 4 sum formula in `lowering.jp.md` (`6 + 12 + 11 + 10 = 39`) and added `embedded_diagram` to the summary table and 6-block discriminator list in `blocks.{jp,en}.md`.

- Corrected the list-block and API conversion tables to match the removal of section aliases.

- Removed internal terms of the reference implementation from normative sections ([conformance section 1](governance.en.md#1-conformance)).
- Added the internationalization policy ([i18n](i18n.en.md)) and design decisions and non-goals ([rationale](rationale.en.md)).
- Added the migration guide from old notations ([migration](migration.en.md)) and requirement IDs (`R-`, `T-`, `I-`, `L-`; [conformance, requirement IDs](governance.en.md#requirement-ids)).
- Added `$id` to the static JSON Schema.
