# Jiku v1.0 conformance, diff, merge, and operations

[English](governance.en.md) · [日本語](governance.jp.md)

This specification defines conformance, compatibility, diff and merge semantics, security requirements, renderer requirements, and media type information for the Jiku language.

## 1. Conformance

The terms **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT**, and **MAY** have the meanings defined in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

| Document | Normative material | Informative material |
| --- | --- | --- |
| [Grammar](grammar.en.md) | Sections 2–5, including lexical rules, lookahead, limits, canonical formatting, AST, fixtures, and diagnostics | Design principles and Git integration |
| [Layers](layers.en.md) | Sections 1–6: 4-layer + Registry boundaries, pack isolation, admission criteria, and layered conformance (`L-` IDs) | — |
| [Lowering](lowering.en.md) | Sections 1–7, including all block mappings, lint rules, and embedded languages (input files moved to tooling) | — |
| [References](references.en.md) | Sections 1–7: reference syntax, resolution, and projects | — |
| [Tooling](tooling.en.md) | Sections 1–7: exit status, diagnostic output, input sets, formatting, checking, and editor integration | — |
| [I18n](i18n.en.md) | Sections 1–5: specification language, diagnostic codes, source language, UI, and locale independence | — |
| [Rationale](rationale.en.md) | — | All sections (non-goals, features not adopted, design decisions) |
| [CHANGELOG](CHANGELOG.en.md) | — | All sections (record of revisions) |
| [Migration](migration.en.md) | — | All sections (migrating from old notations) |
| [Blocks](blocks.en.md) | Schema constraints, Layer 2 diagnostics, and invisible-character checks | Tutorials, examples, block selection, and HTML presentation |
| This document | Sections 1–7 | Section 8 |

#### Mentions of the reference implementation

The normative text alone defines the required inputs, outputs, and diagnostics. A normative section MUST NOT contain a requirement that can only be settled by reading the TypeScript reference implementation or one of its libraries.

- Notes that start with "Reference implementation:" and function names in parentheses inside normative sections (for example `(diffLineSets)`) are informative. They help locate the code; other implementations need not use the same names or structure.
- Names defined by the specification are normative: lookahead predicates such as `isPropertyLineStart()`, field names of the AST and `SpecDocument`, diagnostic codes, and field names of diff and merge results.
- External standards are cited by name (RFC 8259, ECMAScript `Number::toString`, the WHATWG URL Standard, CommonMark / GFM). A specific library, such as a schema validation library, MUST NOT be the basis of a requirement.
- `test/spec-docs.test.ts` checks that normative sections contain no source paths and no library-specific terms.

#### Requirement IDs

MUST, MUST NOT, and SHOULD requirements carry an ID made of a per-document prefix and a sequence number. Conformance reports and issues refer to requirements by these IDs.

| Prefix | Document |
| --- | --- |
| `R-` | Section 6 of this document (renderer requirements) |
| `T-` | [Tooling](tooling.en.md) |
| `I-` | [I18n](i18n.en.md) |
| `L-` | [Layers](layers.en.md) |

- An ID never changes once assigned. When a requirement is removed, its ID MUST NOT be reused for another requirement. A new requirement takes the next number after the largest in its document.
- Rules of the grammar, conversion, and references are cited by section and rule number (for example references section 7 rule 2).
- `test/spec-docs.test.ts` checks that the Japanese editions of the `T-`, `I-`, and `L-` documents have no MUST or SHOULD sentence without an ID and no duplicate IDs.

### Conformance profiles

Implementations declare conformance per profile. The fixtures for each profile live in `spec/conformance/`; their format is defined in [grammar section 4.2](grammar.en.md#conformance-fixtures).

1. **Layer 1 Core Parser.** Implementations MUST satisfy grammar sections 2–5, parse every [core/valid.json](conformance/core/valid.json) case into the expected AST without errors, and report each expected code, starting line, and starting column in [core/invalid.json](conformance/core/invalid.json). Recovery MAY yield additional diagnostics. Invalid input, including excessive nesting, MUST NOT cause an uncaught exception or stack overflow. The reference implementation counts UTF-16 code units. An implementation using UTF-8 bytes or Unicode scalar values MUST document its units.
2. **Layer 1 Canonical Formatter.** Output MUST match the `canonical` fixture byte for byte and satisfy `format(parse(format(doc))) === format(doc)` for every valid document.
3. **Layer 1 AST Semantic Diff.** The whole diff result (`JikuSemanticDiff`) MUST equal the expected value of every case in [core/diff.json](conformance/core/diff.json), following section 3. Array order is compared too.
4. **Layer 2/3 Spec Validator.** In addition to the core parser profile, the implementation MUST satisfy the lowering rules, schema, invariants, and both [catalog/valid.json](conformance/catalog/valid.json) and [catalog/invalid.json](conformance/catalog/invalid.json) suites. With `allowTbd: false` it MUST reject `?` with `JIKU_UNRESOLVED_TBD`.
5. **Layer 2 3-way Merge.** In addition to the Spec Validator, the canonical `.jiku` of the merge result and the conflict list (including order) MUST equal the expected values of every case in [protocol/merge.json](conformance/protocol/merge.json), following section 4.
6. **Layer 3 Design Lint.** In addition to the Spec Validator, the set of warnings MUST equal the expected set of every case in [catalog/lint.json](conformance/catalog/lint.json), following [lowering section 6](lowering.en.md#6-design-lint-rules). Warning order and `message` text are not compared.
7. **Renderer.** In addition to the Spec Validator, a renderer MUST satisfy every MUST requirement of [section 6](#6-renderer-requirements). The reference implementation checks them in `test/renderer-profile.test.tsx`.
8. **Tooling.** In addition to the Spec Validator, a tool MUST satisfy every MUST requirement of the [tooling specification](tooling.en.md). A formatting tool also conforms to the Layer 1 Canonical Formatter profile and a checking tool to the Layer 3 Design Lint profile. The reference implementation checks them in `test/tools-fmt.test.ts`, `test/tools-lint.test.ts`, and the native lint compatibility test `native/test/compatibility.ts`.

## 2. Versions, compatibility, and extensions

The language version (`specVersion: "1.0"` in the fixtures) identifies the grammar, canonical form, AST, and conformance contract. The document version (`version = 1`, `JIKU_FORMAT_VERSION`) identifies the stored data model. The TypeScript library, renderer, and CLI use the independent semantic version in `package.json`, including during the `0.x` series.

A v1.x revision can add optional fields, new block types, service IDs, and lint warnings while retaining document version 1. Rejecting previously valid syntax, changing canonical output incompatibly, or changing mandatory schema requirements MUST increment both major language and document versions. The Layer 2 validator MUST reject `version !== 1` with `JIKU_SCHEMA_INVALID`.

### One notation

Version 1.0 has no alternative notations kept for input compatibility. Several ways of writing the same thing make it harder to judge equivalence in diff review and to verify compatibility across implementations. The formatter normalizes non-canonical layout such as aligned pipe tables or extra whitespace, but a tool MUST NOT accept a notation with a different syntax or structure.

The following notations, accepted before the public release, have been removed.

| Removed notation | Write instead | Diagnostic after removal |
| --- | --- | --- |
| `[spec #KEY]` | `[spec KEY]` | `JIKU_PARSE_SPEC_KEY` |
| `table` with `columns = [...]`, `rows = [...]`, `row [...]`, or `[rows]` | Pipe table with a separator row | `JIKU_TABLE_PROPERTY` / `JIKU_PARSE_STATEMENT` / `JIKU_UNKNOWN_SECTION` |
| `decision_table` with `conditions = [...]`, `outcome_columns = [...]`, `[...] => [...]`, or `[rules]` | Pipe decision table with `=>` | `JIKU_DECISION_PROPERTY` / `JIKU_PARSE_TRAILING_TOKENS` / `JIKU_UNKNOWN_SECTION` |
| `[item]` aliases in links, questions, glossary, settings, and requirements | `[link]`, `[question]`, `[term]`, `[config]`, or `[req]` | `JIKU_UNKNOWN_SECTION` |
| `[parameter]` or `[environment]` | `[param]` or `[env]` | `JIKU_UNKNOWN_SECTION` |
| `perm role = level` (`permission_matrix`) | `permissions.<role> = <level>` | `JIKU_PARSE_STATEMENT` |
| `crud res : CRU` (`crud_matrix`) | `access.<resource> = CRU` | `JIKU_PARSE_STATEMENT` |
| `state name "desc"` (`state_transitions`) | `[state #name \| "name"] "desc"` | `JIKU_PARSE_STATEMENT` |
| `[journeys]` / `journey #id "title" : a -> b` (`screen_flow`) | `[journey #id] "title" { steps = [a, b] }` | `JIKU_UNKNOWN_SECTION` / `JIKU_PARSE_EDGE_ARROW` |
| `col`, `index`, `fk`, `pk` (physical `data_model`) | 4-column pipe table, `[index #name]`, `[fk]`, `primary_key` | `JIKU_PARSE_STATEMENT` / `JIKU_PARSE_EDGE_ARROW` / `JIKU_LEX_UNEXPECTED_CHAR` / `JIKU_SCHEMA_INVALID` |
| `a (1) -- (0..*) b : "title"` (logical `data_model`) | `a -- b : "title" { from_count = "1", to_count = "0..*" }` | `JIKU_PARSE_EDGE_ARROW` |

The [migration guide](migration.en.md) shows how to rewrite old sources. A future change of notation will switch with a major release (`v2.0`) instead of keeping old and new side by side.

Layer 1 MUST accept arbitrary block types, sections, and property keys, allowing domain-specific languages on top of the core. Layer 2 MUST validate every object as closed (no undeclared keys) and reject unknown block types, sections, and properties with `JIKU_SCHEMA_INVALID`, `JIKU_UNKNOWN_SECTION`, or `JIKU_UNEXPECTED_SECTION`.

### Extension blocks (`x-`)

A block outside the standard set can use a type name starting with `x-`, optionally namespaced by organization or project with dots (for example `[[x-acme.gantt #plan]]`). The type name MUST match `^x-[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$`.

- Layer 2 does not validate an extension block's content. It keeps attributes as `properties` and child sections as `sections` in the JSON ([lowering, extension blocks](lowering.en.md#extension-blocks-x-)). It MUST report one `JIKU_EXTENSION_BLOCK` warning per extension block.
- An extension block may contain only property statements and sections with a kind (`[kind ...]`). Any other statement gives `JIKU_UNEXPECTED_STATEMENT`, and a section without a kind gives `JIKU_UNEXPECTED_SECTION`.
- Values in an extension block are not references or assets. They are excluded from reference existence checks, impact analysis, lint, and element-level merge (merge treats the whole block as one unit for conflicts).
- A renderer MUST NOT omit an extension block ([section 6](#6-renderer-requirements) R-2). Without a dedicated view it shows the heading and the content as written.
- Avoiding namespace collisions is the author's responsibility. An extension block that becomes widely used is promoted to a standard block by the [revision process](#revision-process).

### Revision process

Revisions of the language specification go through three stages: proposal, review, and adoption. Each revision is recorded in the [CHANGELOG](CHANGELOG.en.md).

#### Kinds of revision and versions

| Kind | Examples | Version |
| --- | --- | --- |
| Documentation | Fixing typos, adding explanations or examples | Unchanged |
| Addition | Adding optional fields, standard blocks, `service` IDs, lint rules, or diagnostic codes | Minor version (`1.0` → `1.1`); the document `version = 1` stays |
| Change | Clarifying normative text, changing a diagnostic's severity | Minor version. A change that rejects existing valid documents is treated as breaking |
| Breaking change | Removing or replacing syntax, changing canonical form, adding required fields | Major version (`2.0`) and the document `version` |

Before the public release (a version marked "unreleased" in the [CHANGELOG](CHANGELOG.en.md)), breaking changes may happen within the same version.

#### Proposal

Proposals are filed as repository issues (template "仕様の改訂提案", specification change proposal). A proposal MUST include:

1. Motivation: a concrete source example that the current specification cannot express or that is easy to get wrong.
2. Relation to the [rationale](rationale.en.md): if it touches a non-goal or a rejected alternative, why it meets the conditions for revisiting the decision (rationale section 4).
3. The kind of revision (table above) and the impact on existing documents and implementations.
4. Draft normative text and an outline of the conformance tests to add.

#### Review and adoption

- Adoption MUST bring the normative text, the conformance tests (`spec/conformance/`), the reference implementation, and the CHANGELOG entry together in **one change (pull request)**. A change missing any of them is not adopted.
- When only normative text changes without touching the reference implementation, show that the reference implementation passes the new conformance tests.
- Review confirms that the normative text can be settled without reading the reference implementation (section 1) and that diagnostic codes follow [i18n section 2](i18n.en.md#2-diagnostic-codes-and-messages).

#### Adding a standard block

A change that adds a standard block MUST include all of:

- Pack assignment (`base`, `software`, `embedded`, etc.) per [layers section 4](layers.en.md#4-layer-3-block-catalog-and-pack-isolation) with zero Layer 1 syntax changes (reference implementation: register in `src/specs/block-manifest.ts`)
- How to write it, its schema constraints, and its diagnostic codes in [blocks](blocks.en.md)
- Its mapping in [lowering section 4](lowering.en.md#4-mappings-for-the-40-block-types), including the updated block count
- The anchor target table in [references section 3](references.en.md#3-spec-uris), if its elements have IDs
- Whether it takes part in element-level merge (section 4)
- A regenerated static JSON Schema and conformance cases in `catalog/valid.json` and `catalog/invalid.json`
- Display by the reference renderer that satisfies R-2

Adding a `service` ID includes updating the table in [lowering section 5](lowering.en.md#5-built-in-service-ids) and the conformance tests.

#### Promoting an extension block

Promoting an `x-` extension block to a standard block requires, in addition to the steps above:

- The standard type name is the name without `x-` and the namespace.
- After promotion, the original `x-` block remains valid as an extension block (the `x-` rules do not change).
- The CHANGELOG records the migration steps (how the `x-` block's attributes correspond to the standard block's fields).

## 3. AST semantic diff

The diff computes a deterministic `JikuSemanticDiff` from the before and after ASTs. Reference implementation: `diffJikuAst` / `diffSpecJiku`.

```ts
type JikuSemanticDiff = {
  headerChanged: boolean;
  headerChanges: string[];
  blockOrderChanged: boolean;
  blockChanges: JikuBlockDiff[];
  tbdChanges: JikuTbdChange[];
  impactedRefs: string[];
};

type JikuBlockDiff = {
  id: string;
  type: string; // the after type (the before type for removed)
  action: "added" | "removed" | "modified";
  renamed?: { from: string; to: string };
  typeChanged?: { from: string; to: string };
  moved?: { fromIndex: number; toIndex: number };
  statementChanges: string[];
  sectionChanges: JikuSectionDiff[];
};

type JikuSectionDiff = {
  key: string; // the section identity below
  action: "added" | "removed" | "modified" | "renamed";
  fromTitle?: string;
  toTitle?: string;
  moved?: { fromIndex: number; toIndex: number };
  statementChanges: string[];
};

type JikuTbdChange = {
  path: string;
  action: "added" | "resolved" | "updated";
  fromNote?: string;
  toNote?: string;
  resolvedValue?: string;
};
```

An optional field without a value is omitted together with its key (never written as `null` or `undefined`).

- **Header.** `headerChanges` records `spec_key: <old> -> <new>`, `title: "<old>" -> "<new>"`, and normalized attribute-line changes. Inline header attributes and top-level properties form one set. `headerChanged` is true when the list is nonempty.
- **Blocks.** Match stable `block.id` values in deduplicated order from the new ID list followed by the old list. `blockOrderChanged` compares both length and position. Report `added` or `removed` for IDs present on one side. For matched IDs report `modified` when the title (`renamed`), type (`typeChanged`), zero-based position (`moved`), statements, or sections change. Include block and section attributes as a synthetic `@attrs = <inline object>` statement.
- **Statements.** Normalize statements within each block or section. At Layer 1 (`diffJikuAst`), compare `property` statements and the synthetic `@attrs` line as multisets, emitting `- <line>` for decreases and `+ <line>` for increases. Compare sequence-forming statements in source order within separate groups, emitted in this order: pipe rows (`pipe_row` and `pipe_sep`), wildcard-origin edges (`* ->` / `* --`), and other edges (`->` / `--`). At Layer 3 (`diffSpecJiku`), dotted properties that lower into ordered arrays—`input.*` inside `acceptance_criteria` `[case]` sections and `access.*` inside `crud_matrix` `[function]` sections—are also compared in source order in separate groups ordered by ascending UTF-16 prefix. For each sequence, trim the common prefix and suffix. If the remaining ranges have equal length, drop matching lines at the same position. Emit old lines as `- <line>`, then new lines as `+ <line>`.
- **Sections.** Take `kind = section.kind ?? "item"`. Use the first available identity in the order `kind#id`, `kind[key]`, `kind:"title"`, `kind<attrs>` (the canonical inline attributes, e.g. `fk{ columns = [tenant_id], table = tenants, references = [id] }`), `kind@index` (zero-based). Append `#2`, `#3`, etc. to repeated identities within a block. For each matched section whose zero-based index in the block changes, include `moved: { fromIndex, toIndex }` with action `modified`, including shifts from insertion or deletion. This tracks source order for every section kind, including the execution order of runbook steps. Report matched and removed sections in old order, then additions in new order. A title-only change at the same position with zero statement changes is `renamed`. Other modifications are `modified`.
- **TBD paths.** Use `document.<key>`, `#<blockId>.<key>`, or `#<blockId>.<sectionKey>.<key>`. Other statements use `<prefix>.<stmt.kind>[<stmtIdx>]`. Append `[<ci>]` for row cells, including pipe rows without an arrow. Rules and pipe rows with an arrow use `.conditions[<ci>]` and `.outcomes[<oi>]`. Append `.<attrKey>` for trailing attributes, `[<idx>]` for lists and tuples, and `.<key>` for objects. Match property and object keys segment by segment, keeping sequence indices distinct. Render each key segment with the canonical property-key quoting rules, e.g. `#form."a.b"` for one key and `#form.a.b` for nested keys.
- **TBD changes.** A path present only afterward is `added` with `toNote`. A path present only before is `resolved` with `fromNote` and, when available, its inline canonical `resolvedValue`. A changed note at a shared path is `updated` with both notes.
- **Affected references.** `impactedRefs` contains distinct `ref` values from both sides of added, removed, or modified blocks, without the leading `&`. Sort them in ascending UTF-16 code unit order.

## 4. Three-way merge

The merge compares documents as JSON with the keys of every non-array object sorted. Before comparison, fill missing page fields with `type = "spec"`, `group_key = null`, `sort_order = 0`, `parent_key = null`, `doc_status = null`, and `source_commit = null`. Values diverge when all three pairwise comparisons differ. Reference implementation: `mergeSpecDocuments(base, proposal, current)`.

Apply early exits in order.

1. If current exists and equals proposal, return current without conflicts.
2. If base equals current, return proposal without conflicts.
3. If current is null, return proposal. Report `page-removed` if base differs from proposal.
4. If base or current violates the schema, return proposal with `invalid-source`.
5. If base is null and both sides created the page, report `page-created`.

For `title` followed by the optional page metadata of [lowering section 3](lowering.en.md#3-page-metadata-and-shared-constraints) in canonical output order (`type`, `group_key`, `parent_key`, `sort_order`, `doc_status`, `source_commit`, `description`, `lang`), report `{ kind: <field> }` on divergence, in that order. Select current when proposal equals base, otherwise select proposal.

Compare the surviving common keys in order. Report `{ kind: "order" }` when both sides reorder them differently from base and each other, or insert the same key at different insertion anchors. Use the proposal order when it reorders existing elements, otherwise use current. Insert additions from the secondary order immediately after their previous surviving neighbor in that order.

If all three blocks have the same type, mode, and format, attempt a keyed array or record merge for the following 21 types: `data_model`, `screen_flow`, `screen_layout` (`regions` keyed by `id`, `items` keyed by `field`), `api_operation`, `job_flow`, `field_definitions`, `architecture`, `requirements`, `runbook`, `use_case`, `crud_matrix`, `permission_matrix`, `config_definitions`, `glossary_items`, `checklist`, `state_transitions`, `swimlane`, `data_flow`, `record_layout`, `code_tabs`, and `diagram`.

Validate the merged block with `specBlockIssues(merged)`. If it fails schema or cross-element validation, the implementation MUST return the proposed block and report `{ kind: "block", blockId, detail? }`. Divergent edits to the remaining 19 types, including `embedded_diagram`, or conflicting type, mode, or format changes produce a whole-block conflict and use the proposal.

Validate the entire candidate on every return path, including early exits. If the result is invalid (for example, no blocks survive or a split view loses its target), retain the candidate for repair and append one page-level `{ kind: "invalid-result" }` after existing conflicts. An invalid candidate cannot be selected with `use_result`.

`hasOutsideConflictEdits` detects edits outside reported conflicts, allowed block IDs, and schema repair targets. `availableMergeActions` returns the safe subset of `use_result`, `keep_proposal`, and `keep_current`.

## 5. Security considerations

| Area | Requirement or reference behavior |
| --- | --- |
| Property assignment | Expanding dotted keys MUST NOT change an inherited object or prototype, even for keys such as `__proto__`, `constructor`, and `prototype`. Closed-object validation rejects these keys with `JIKU_SCHEMA_INVALID`. |
| Resource limits | Enforce the 64-level core and Layer 2 limits (`JIKU_PARSE_MAX_DEPTH` and `JIKU_MAX_DEPTH`) and the 1,000,000-unit input limit (`JIKU_MAX_LENGTH`). These limits are mandatory. `diagram.source` allows up to 20,000 characters. |
| HTML mockups | Validation MUST reject `<meta>` and `<base>`. The renderer MUST use a sandboxed iframe without script privileges. |
| Mermaid | Validators MUST reject the `%%{` directive. |
| Images | Markdown images and `image`, `screen_flow`, and `architecture` assets MUST use a local filename of up to 128 characters satisfying the [asset filename rule](lowering.en.md#common-constraints). External URLs and data URIs are invalid. Services sharing or uploading SVGs SHOULD inspect script elements. |
| Code references | Code references MUST enforce the 500-character limit, reject control characters, empty segments, `.`, `..`, drive letters, and encoded `%2e`, `%2f`, `%5c`, or `%00`. |
| Invisible characters | The `invisible_character` lint flags embedded BOMs, zero-width spaces, word joiners, soft hyphens, and bidi controls at U+202A–U+202E and U+2066–U+2069. Parsing preserves the input text. |
| File decoding | Readers MUST NOT silently replace malformed UTF-8 with U+FFFD. Decode strictly at the file boundary and report an error. |
| OpenAPI YAML | The OpenAPI importer SHOULD refuse YAML aliases and stop `$ref` expansion at depth 16 and 5,000 nodes. |
| External links | Render HTTP(S) links with `target="_blank" rel="noopener noreferrer"` (SHOULD). |

## 6. Renderer requirements

These are the minimum requirements for an implementation that turns a spec page into HTML or another display form (a renderer). Appearance, colors, layout, and interaction are up to the implementation. This section only ensures that readers do not misread the specification and that display is safe.

### 6.1 Faithful content

- **R-1 Unresolved values.** When a source with unresolved `?` values is displayed, the unresolved items MUST NOT be dropped silently. The renderer either refuses to display the source or MUST show each unresolved item's path and note to the reader. The reference implementation refuses.
- **R-2 All blocks, in order.** Every block of `SpecDocument.blocks` MUST be shown in array order with its `title`. A block type the renderer cannot draw MUST still appear with its title and a note that it is not supported.
- **R-3 Decision table rows.** `decision_table` rows MUST appear in source order, because row order decides the result under `hit_policy = first`.

### 6.2 Links and anchors

- **R-4 Block anchors.** Each block MUST carry an anchor reachable by a fragment identical to the block `id`, so `spec://KEY#block` points to the same place after rendering.
- **R-5 Item anchors.** Elements that `#block.item` references can target (screens, state axes, items, and so on) SHOULD carry anchors too.
- **R-6 Page references.** A `spec://` reference MUST be shown as a followable link or as readable text with the target page key and anchor. Even when the target cannot be resolved, the link text MUST NOT be empty.
- **R-7 External links.** An `http(s)://` link opened in a new tab SHOULD carry `rel="noopener noreferrer"`.
- **R-8 `code://`.** A `code://` reference to a repository path MUST NOT become a link that opens a local file. The reference implementation shows an inert badge.

### 6.3 Safety

- **R-9 HTML mockups.** An `html` block MUST be isolated, for example in an `iframe` whose `sandbox` lacks `allow-scripts` and `allow-same-origin`; scripts in the mockup MUST NOT run. A Content Security Policy that blocks outbound requests SHOULD be applied.
- **R-10 Diagrams.** Drawing Mermaid or other diagrams MUST NOT execute or interpret scripts or HTML labels from the source. The reference implementation runs Mermaid with `securityLevel: "strict"` and `htmlLabels: false`.
- **R-11 External resources.** Display MUST NOT load images or scripts from external URLs based on the source. Images come only from files under `assets/` ([lowering section 7](references.en.md#5-https-uris-and-assets)).

### 6.4 Accessibility

- **R-12 Alternative text.** Images MUST pass the alternative text written in the source to assistive technology, for example through `alt`.
- **R-13 Diagram alternatives.** A diagram SHOULD offer an alternative for readers who cannot see it: a heading, a tabular view of the source, or the source itself.
- **R-14 Cues beyond color.** Errors, warnings, and similar distinctions SHOULD NOT be conveyed by color alone; use labels or symbols as well.
- **R-15 Content language.** When a page has `lang`, the element containing the page content MUST carry that language (the `lang` attribute in HTML). The display tool's own UI language is specified separately ([i18n section 4](i18n.en.md#4-user-interface-of-display-tools)).

## 7. Media type

The specification proposes `text/vnd.jiku` as an unregistered vendor-tree media type. It has no required parameters. The optional `charset` parameter allows only UTF-8. The encoding is 8bit UTF-8. Canonical files use LF and omit the BOM. The extension is `.jiku`. There is no magic number. After optional comments and blank lines a page usually begins with `[spec <KEY>] "<title>"`.

Fragments follow the `spec://` convention: `#<block_id>`, `#<block_id>.<item_id>`, or `#<block_id>.<table_name>.<column_name>`. Each segment matches `[A-Za-z][A-Za-z0-9_-]*`. See section 5 for security and the [grammar](grammar.en.md) and [lowering rules](lowering.en.md) for the published format.

## 8. Glossary

| Term | Meaning |
| --- | --- |
| Spec page | The document represented by one `.jiku` file or one `SpecDocument` JSON object. |
| Spec key | A project-unique identifier starting with a letter, such as `REV-001`. It forms the host part of a `spec://` link. |
| Block | A page element declared as `[[type #id]] "Title"` with a stable page-unique ID. |
| Section | A child declared at column zero inside a block, such as `[kind #id] "Title"` or `[kind "key"] "Title"`. |
| Statement | One of the 4 generic line-oriented primitives (`property`, `edge` with `->`/`--`, `pipe_row`, `pipe_sep`) listed in the [grammar](grammar.en.md). Layer 1 has no single-block statements or soft keywords. |
| Raw fence | Three or more double quotes delimit multiline text with an optional language hint. |
| Reference literal | `&` followed by a token starting with a letter or underscore. |
| TBD literal | `?` or `? "note"` records an unresolved value. Draft validation collects it and strict validation reports an error. |
| Canonical form | The deterministic, idempotent output of `formatJikuCore` or `formatSpecJiku`. |
| Layer 1 (Core Syntax) | Dependency-free, schema-agnostic lexer, parser, AST, canonical formatter, and semantic diff ([layers](layers.en.md)). |
| Layer 2 (Document Protocol) | Page envelope metadata, shared field primitives, URI references, unresolved `?`, `x-` extension blocks, and page-level three-way merge. |
| Layer 3 (Block Catalog) | The 40 standard block types partitioned into isolated packs (`base`, `software`, `embedded`) with strict `SpecDocument` JSON validation. |
| Layer 3+ Registry | Independently evolving external vocabulary data such as the 60 built-in cloud `service` IDs. |
| Layer 4 (Tooling & Renderer) | Consumers of Layers 1–3 such as CLI, LSP, editors, HTML/SVG renderer, and native linter. |
| Lowering | Conversion of AST blocks, sections, and generic statements to `SpecDocument` JSON. |
| Soft warning | A nonblocking diagnostic about recommended fields or design quality after schema validation. |
