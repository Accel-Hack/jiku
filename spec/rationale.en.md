# Jiku v1.0 design decisions and non-goals

[English](rationale.en.md) · [日本語](rationale.jp.md)

This document records what Jiku **does not do** and why. Before proposing a change to the specification, check the relevant entry here. A proposal that cannot show that the reason has changed is not adopted ([conformance section 2](governance.en.md#2-versions-compatibility-and-extensions)). This whole document is informative; the normative text for each decision is at the linked locations.

The starting point is the six principles in [grammar section 1](grammar.en.md#1-design-principles). Every decision here protects four core pillars and their 0-token deterministic verification foundation.

| Pillar | Property Protected | Mechanism |
| --- | --- | --- |
| **Easy for AI to author** | Zero ambiguity & repeatability | One canonical notation, strict types, self-contained file |
| **Safe for teams & multi-AI merges** | Conflict-free co-editing | Column-zero layout, 1-fact-per-line, immutable `#id`, canonical form |
| **Easy to render = easy for humans** | Review visuals, not raw source | Deterministic diagrams, simulators, and counterexample replay |
| **Easy to render diffs visually** | Instant impact review | Concrete affected inputs, highlighted state SVGs, role diff matrices |
| **Foundation: 0-token verification** | Deterministic checks | Single-file semantics checked mechanically without LLM tokens |

```mermaid
flowchart TD
  P["Spec change proposal"] --> Q1{"Preserves self-contained<br/>0-token verification?"}
  Q1 -->|No| REJ["Decline<br/>(Use external tools or x-* block)"]
  Q1 -->|Yes| Q2{"Preserves all 4 pillars<br/>(AI / Merge / Render / Diff)?"}
  Q2 -->|No| REJ
  Q2 -->|Yes| OK["Review with normative draft<br/>+ conformance tests"]
```

## 1. Non-goals

| Non-goal | Reason | Use instead |
| --- | --- | --- |
| A general configuration or data-exchange format | The syntax is specialized for specifications (references, unresolved values, relation operators, pipe tables), which adds rules that general data does not need | JSON, TOML, or YAML |
| A programming or template language | Execution or evaluation would stop a file from determining its own meaning | Generate with an external script and commit the resulting `.jiku` |
| Free-form typesetting | Columns, footnotes, and page numbers are not specification content | The `markdown` block (a CommonMark/GFM subset) and display tools |
| User-defined schemas | A schema language would split the meaning of validation per project | Propose a standard block, or use an unvalidated `x-` extension block |
| Embedding runtime values (dates, environment variables) | The same file would no longer give the same result every time | Write fixed values in metadata such as `source_commit` |
| Free-form drawing | Coordinates and colors mean little in a diff review | Write relationships in syntax and leave layout to display tools |
| Full application code generation (MDA / no-code) | Packing every implementation detail into diagrams or specs makes specifications harder to read and diff than code | Write only the domain skeleton and contracts (states, decision tables, permissions, data models, acceptance cases) as declarative data, and verify code against them via lightweight model checking, behavioral diffs, and test oracles |

## 2. Features not adopted

| Section | Omitted Feature | Core Reason | Use Instead |
| --- | --- | --- | --- |
| [2.1](#21-include--import) | `include` / `import` | Remote edits silently change meaning | `spec://` references |
| [2.2](#22-variables-constants-and-macros) | Variables & macros | 1-line edit alters meaning elsewhere | Write inline or `&SPEC#id` |
| [2.3](#23-expressions-conditionals-and-loops) | Expressions / `if` / loops | Bloats semantics & breaks parity | Declarative blocks + model checks |
| [2.4](#24-alternative-notations-for-the-same-meaning) | Alias notations | Harder diff equivalence & parity | One canonical notation |
| [2.5](#25-structure-by-indentation) | Indentation nesting | Moving blocks diffs every line | Column-zero + dotted keys |
| [2.6](#26-implicit-type-conversion) | Implicit coercion | Silent misparsed values pass lint | Explicit quotes & bare symbols |
| [2.7](#27-recursive-directory-collection) | Recursive walking | Pulls artifacts & layout-dependent keys | Explicit args or `jiku.json` |
| [2.8](#28-language-tags-for-parts-of-a-page) | Inline language tags | Adds attributes to every string | Page-level `lang` |

### 2.1 include / import

- **Not done:** syntax that pulls another file's content into a page.
- **Why:** a file would no longer determine its own meaning. Changing the included file would change another page's meaning without showing up in its diff. Rules for cycles and search paths would also be needed.
- **Instead:** connect pages with `spec://` references ([references](references.en.md)). A reference does not import meaning; it is only checked as a link. Put shared terms on a `glossary` page and refer to it.

### 2.2 Variables, constants, and macros

- **Not done:** syntax that names a value for reuse, or text expansion.
- **Why:** changing the value would change the meaning of every place that uses it through a one-line diff. Reviewers would have to reconstruct the expanded result in their heads.
- **Instead:** write the value where it is used. When several places must share one value, give the block or element holding it an ID and refer to it with `&SPEC#id`.

### 2.3 Expressions, conditionals, and loops

- **Not done:** arithmetic, `if`, loops, function calls, and embedded executable code.
- **Why:** they require evaluation-order, type-conversion, and floating-point rules that raise cross-language parity cost and harm diff readability. A specification should state contractual rules and representative input/output cases rather than implementation code.
- **Instead:** write **rules as finite, declarative data**: business conditions in `decision_table`, state changes in `state_transitions`, access rules in `permission_matrix`, and concrete input/output cases in `acceptance_criteria`. On top of this declarative data—without adding an expression language—Jiku provides four layers of executable-logic verification ([lowering section 4](lowering.en.md#diagrams-matrices-and-decision-tables), [section 6](lowering.en.md#6-design-lint-rules)):
  1. **Lightweight model checking:** detect decision-table conflicts (`unique`/`any` violations) and gaps, and explore multi-axis state spaces for unreachable transitions, composite deadlocks, and counterexample traces for forbidden-state invariants.
  2. **Intra-spec cross-execution:** evaluate `acceptance_criteria` cases against referenced `decision_table` blocks to catch mismatches inside the specification itself.
  3. **Behavioral & visual diff:** compare two revisions of a specification to compute concrete inputs whose outcomes changed, added/removed reachable transitions, deadlock or invariant-violation deltas, and permission changes deterministically—and render them as PR Markdown tables or highlighted visual HTML diagrams.
  4. **Test-oracle export:** emit decision-table rules, covering state-machine traces, acceptance cases, and permission matrices as JSON fixtures so implementation test suites can verify code directly against the spec.

### 2.4 Alternative notations for the same meaning

- **Not done:** shorthand, alias keys, and accepting old syntax.
- **Why:** several ways of writing make it harder to judge equivalence in a diff and to verify compatibility across implementations.
- **Normative:** [conformance, one notation](governance.en.md#one-notation).

### 2.5 Structure by indentation

- **Not done:** expressing parent-child relationships by indentation depth.
- **Why:** moving an element to another parent turns every moved line into a diff. Mixing spaces and tabs also causes errors.
- **Instead:** column-zero declarations and dotted keys and IDs express hierarchy ([grammar section 1](grammar.en.md#1-design-principles) principle 1).

### 2.6 Implicit type conversion

- **Not done:** reading `NO` as false, `1.0` as a string, or time-like values as dates.
- **Why:** values that differ from the author's intent would pass validation.
- **Instead:** strings are always `"..."`, symbols are bare identifiers, and booleans are only `true` and `false`.

### 2.7 Recursive directory collection

- **Not done:** descending into subdirectories when a directory is given.
- **Why:** unintended files (build outputs, backups) would enter the project, and `spec_key` duplicates and reference resolution would depend on file layout.
- **Normative:** [tooling section 4.1](tooling.en.md#41-input-set). Name several directories explicitly as arguments.

### 2.8 Language tags for parts of a page

- **Not done:** syntax that changes the language of only part of a page.
- **Why:** it is rarely needed, yet every string would need an attribute for it.
- **Instead:** use the page-level `lang` ([i18n section 3](i18n.en.md#3-language-of-source-documents)). Split multilingual editions into one page per language.

## 3. Key design decisions

| Decision | Adopted | Rejected alternatives and why |
| --- | --- | --- |
| Block types | 6 standard blocks (`core` 4 + `contracts` 2) in the spec; extensions via `JikuBlockPack` / `x-` | Allowing any type leaves display, diff, and merge undefined. Growing product-specific blocks in core bloats the language |
| Unresolved values | A first-class literal `? "note"` | Substituting an empty string or `null` cannot distinguish "no value" from "not decided yet" |
| IDs | Immutable `#id` as syntax | Deriving IDs from headings breaks links and diff correspondence on a rename |
| Tables | Pipe tables with strict values in each cell and no column alignment | Markdown tables have fragile escaping, and adjusting column widths turns every row into a diff |
| Comments | No meaning; kept in the AST and canonical form; not in JSON | Dropping them on formatting loses working notes. Putting them in JSON mixes annotations with data |
| Failed references between pages | An error within a page, a warning across pages | Making all of them errors blocks work while someone else is editing the target page |
| Position unit | UTF-16 code units | Matches the reference implementation and the LSP default. Implementations using another unit state it ([conformance profiles](governance.en.md#conformance-profiles)) |
| Four layers + registry | Separate L1 core syntax, L2 document protocol, isolated L3 block packs (`base`, `software`, `embedded`), L3+ external vocabulary registry, and L4 tooling/renderer ([layers](layers.en.md)) | A single layer could not reuse the parser; a coarse two-layer split still couples protocol, domain packs, and cloud IDs |
| Layer 1 statement primitives | Fix L1 to 4 generic primitives (`property`, `edge` with `->`/`--`, `pipe_row`, `pipe_sep`), reusing every non-`property` kind across >= 2 standard blocks | Single-block directives (`perm`, `crud`, `state`, `journey`, `col`, `index`, `fk`, `relation`) with soft keywords bloat every parser; untyped positional directives hurt readability and canonical clarity |
| Executable-logic verification and testing | Keep expressions and code out of Jiku; equip standard blocks' declarative data with pure evaluation semantics, lightweight model checking, intra-spec cross-execution, behavioral diffs, and test-oracle exports | Embedded expression languages hurt cross-language parity and diff clarity; full MDA code generation makes specs heavier than the code |
| Authoritative language of the specification | Japanese | The main language of the intended users and authors. The English edition is informative ([i18n section 1](i18n.en.md#1-language-of-the-specification)) |

## 4. When to revisit a decision

A proposal to revisit a decision here is accepted if it shows any of the following. The procedure follows [conformance section 2](governance.en.md#2-versions-compatibility-and-extensions).

- A reason given here no longer holds (for example, diff tools can now treat indentation changes semantically).
- There is a concrete specification that the alternatives given here cannot handle.
- Normative draft text and conformance tests show that adopting it preserves the four pillars and deterministic verification above.
