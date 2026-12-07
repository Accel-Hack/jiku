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

- Formatters that accept isolated surrogates preserve their values across a UTF-8 file round trip by using JSON quoting for affected fences.

- Reject non-array list fields in single-list blocks and duplicate diagram annotation IDs within each map before formatting.

- Acceptance cases can be referenced as `&SPEC#block.case`. Give each case a distinct ID in documents that previously reused case IDs across scenarios in the same block.

- Decision table conditions use `"*"` for a wildcard. If an existing table relied on words such as `"any"`, `"任意"`, `"該当なし"` or dashes matching every input in the simulator, change those cells to `"*"`.

- Removed alternative notations. `[spec #KEY]`, the array forms of `table` and `decision_table` with `row` and `rule` statements, and section aliases such as `[item]` are no longer accepted ([conformance, one notation](governance.en.md#one-notation)).
- `//` comments are now kept in the AST and canonical form, which changes the canonical form of documents with comments ([grammar section 3.5](grammar.en.md#35-canonical-formatting-rules) rule 8).

### Added

- `embedded_diagram` / `communication` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `memory` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `execution` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `bits` ([sensor firmware example](../examples/embedded-sensor.jiku)).

- TBD diffs distinguish literal keys containing dots or brackets from nested paths and list indices.

- Semantic diffs report changes to the declaration order of physical table columns.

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

### Documentation

- Corrected the list-block and API conversion tables to match the removal of section aliases.

- Removed internal terms of the reference implementation from normative sections ([conformance section 1](governance.en.md#1-conformance)).
- Added the internationalization policy ([i18n](i18n.en.md)) and design decisions and non-goals ([rationale](rationale.en.md)).
- Added the migration guide from old notations ([migration](migration.en.md)) and requirement IDs (`R-`, `T-`, `I-`; [conformance, requirement IDs](governance.en.md#requirement-ids)).
- Added `$id` to the static JSON Schema.
