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

`jikuValueToJs` converts strings, numbers, booleans, and null to their JSON equivalents, symbols to strings, and lists and tuples to arrays. Screen hotspots have an additional tuple mapping below. At `depth > 64` report `JIKU_MAX_DEPTH` and return null.

For object entries and property statements, dotted segments expand into nested objects. Every segment, including `__proto__`, `constructor`, and `prototype`, is treated as an own property and MUST NOT change a prototype; closed-object validation then rejects undeclared keys.

| Diagnostic | Condition |
| --- | --- |
| `JIKU_DUPLICATE_KEY` | A second assignment to the same leaf in one object. Apply header attributes before property statements. Document-level `blocks` is reserved for block declarations and cannot be assigned directly. |
| `JIKU_PATH_CONFLICT` | An intermediate segment already holds a scalar, null, or array, as in `a = 1` followed by `a.b = 2`. Dotted assignments under document-level `blocks` also conflict. |
| `JIKU_CONFLICTING_ATTR` | Trailing attributes duplicate a protected field supplied by directive or edge syntax. |

## 2. Unresolved values and references

### TBD values

Record every `?` or `? "note"` in `tbdItems[]` as `{ path, note?, span? }`. Strict validation (`allowTbd: false`, the default for `parseSpecJiku`) adds `JIKU_UNRESOLVED_TBD`. In draft mode (`allowTbd: true`), the converter returns `TBD_SENTINEL` and skips the property assignment or removes the element from its list, tuple, or table row. An unresolved optional `interim` can therefore be valid. Removing a required field or a cell needed to match table width can still produce `JIKU_SCHEMA_INVALID`. The caller can read `tbdItems` in either case.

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
| `blocks` | At least one block with distinct IDs and valid split-view references | Required |

### Common constraints

- Unless otherwise specified, text fields require `s.trim().length > 0`, and required arrays contain 1–200 entries. Block and item IDs follow the spec key pattern. SQL table, column, and index names start with a letter and use only letters, digits, and underscores.
- Spec links match `^spec://[A-Za-z][A-Za-z0-9_-]*(?:#[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*){0,2})?$`. A fragment identifies a block, an item, or a table column.
- Code links match `^code://([^\s#\\]+)(?:#L([1-9]\d*)(?:-L([1-9]\d*))?)?$`. Limit them to 500 characters. Reject controls, empty path segments, `.`, `..`, a Windows drive letter in the first segment, and encoded `%2e`, `%2f`, `%5c`, or `%00` in any case. Line numbers are positive safe integers and the end must be at least the start.
- HTTP links must start with `http://` or `https://` (case-insensitive), contain no control characters, and satisfy `URL.canParse(href)`.
- Asset filenames have at most 128 characters and match `^[a-zA-Z0-9][\w.-]*\.(?:png|jpe?g|webp|svg)$` with a case-insensitive extension.
- HTML mockups reject `<meta` and `<base` tags irrespective of case. Both `left` and `right` of a `split_view` must identify existing blocks on the same page and neither target may itself be a `split_view`.

## 4. Mappings for the 40 block types

`[[<type> #<id>]] "<title>" [attrs]` builds `{ id, type, title, ...attrs, ...properties }`. Serialize `display.*` properties first. Always quote `display.menu_group`. Other display properties may use bare symbols when possible.

The JSON quoting fallback in [grammar section 3.5](./grammar.en.md#35-canonical-formatting-rules) also applies to every fenced field below.

The headings `[transitions]`, `[triggers]`, `[connections]`, `[relations]`, `[handoffs]`, and `[flows]` group edge statements. An ID, key, title, or attribute on one of these headings produces `JIKU_UNEXPECTED_SECTION`. Put edge attributes on the individual edge statement.

For standard blocks, a section ID, key, or title with no destination field produces `JIKU_UNEXPECTED_SECTION`. The `embedded_diagram` block reports `JIKU_UNKNOWN_SECTION` for a malformed element heading. Two heading components that supply the same field produce `JIKU_DUPLICATE_KEY`.

### Blocks without child sections

A child section produces `JIKU_UNEXPECTED_SECTION`.

| Type | Fields and canonical output |
| --- | --- |
| `markdown` | `body` in a `"""markdown` fence |
| `callout` | `tone` and `body`, fenced for multiline text |
| `html` | `source` in an HTML fence (`<meta`/`<base` tags rejected), optional `fields` (when set, MUST identify an existing `field_definitions` block on the same page; missing or non-`field_definitions` targets fail validation), optional `description` |
| `split_view` | `left` and `right`, optional `description`, `display.ratio`, and `display.link_by` |
| `error_definition` | `cause`, `message`, `retry`, optional `audience` and `recovery` |
| `event_contract` | `event_name`, `producer`, `consumer`, optional `delivery_guarantee`, `ordering`, `idempotency_key`, `deduplication`, `out_of_order`, `retry_policy`, `recovery_ref`, `payload.schema`, and `payload.example` |

### Single-list blocks

When a section or statement extends an array property, retain its existing entries first. Report `JIKU_INVALID_TYPE` for a non-array collection or a non-object entry in a list of records. Report the same error when extending a non-object map. Unknown sections yield `JIKU_UNKNOWN_SECTION`. A key falls back to the section ID. For `record_layout`, explicitly set `format` to `fixed` or `delimited`.

| Type | Array | Section kinds | ID field | Key field | Title field |
| --- | --- | --- | --- | --- | --- |
| `links` | `items` | `link` | — | — | `title` |
| `disclosure` | `items` | `item` | — | — | `title` |
| `checklist` | `items` | `item` | `id` | — | `title` |
| `open_questions` | `items` | `question` | — | — | `question` |
| `glossary_items` | `items` | `term` | `id` | — | `term` |
| `field_definitions` | `fields` | `field` | `id` | — | `name` |
| `runbook` | `steps` | `step` | `id` | — | `title` |
| `config_definitions` | `items` | `config` | — | `key` | — |
| `code_tabs` | `tabs` | `tab` | — | — | `title` |
| `requirements` | `items` | `req` | `id` | — | — |
| `impact_analysis` | `findings` | `finding` | — | — | — |
| `record_layout` | `fields` | `field` | — | — | `name` |

### Nested sections, maps, and tables

| Type | Mapping and constraints |
| --- | --- |
| `image` | `[annotation] "title"` adds to `annotations[]`. Leave the field unset when no sections exist. |
| `embedded_diagram` | Named sections map to the corresponding ordered collection in the mode schema. The title supplies the row name, attributes and properties supply the remaining fields. Write collections as sections. |
| `diagram` | `[node "ID"] "summary"` and `[edge "ID"] "summary"` populate `nodes[ID]` and `edges[ID]`. An ID may also use `#ID`. Within each of the two maps, repeating an ID (including after a property declaration) gives `JIKU_DUPLICATE_KEY` at the second declaration. Adding a section to an explicit non-object map gives `JIKU_PATH_CONFLICT`. A missing ID gives `JIKU_UNKNOWN_SECTION`. Write `source` in a Mermaid fence. `display.tone_prefix` controls theme classes such as `<prefix>-info`. It follows the ID pattern, is at most 32 characters, and defaults to `jiku`. |
| `acceptance_criteria` | `[scenario] "title"` adds to `scenarios`. `[case #id]` appends to the preceding scenario's `cases` or reports `JIKU_ORPHAN_CASE`. In a case, `input.<name> = <val>` with at least two key segments appends `{ name, value }` after existing `inputs`. |
| `api_operation` | `[param]` appends to `parameters`. `[request_body] "description"` creates `request_body`. `[response "status"] "description"` creates `responses[status]`, allowing an ID in place of the key. A missing status gives `JIKU_RESPONSE_STATUS`. `[header]` appends to the preceding response or yields `JIKU_ORPHAN_HEADER`. Supply a parameter or header name once, as a key, ID, or title. A duplicate response status or second request body, even when mixed with property syntax, yields `JIKU_DUPLICATE_KEY`. Write media bodies as `content."type/subtype".schema` or `.example`. |
| `use_case` | `[step #id]` appends to `main_flow`. `[extension #id]` appends to `extensions`. Omit an empty extensions field. |
| `slo_targets` | `[target] "title"` appends to `targets`. `[alert]` appends to the preceding target or produces `JIKU_ORPHAN_ALERT`. |
| `decision_record` | `[alternative] "option"` appends to `alternatives`. Omit the field if no sections are present. |
| `compare` | `[left] "title"` and `[right] "title"` set the corresponding sides. The last declaration for a side wins. |
| `report_layout` | `[section] "title"` appends to `sections`. `[field #id] "title"` adds to the preceding section's `fields` or gives `JIKU_ORPHAN_REPORT_FIELD`. A non-array `fields` gives `JIKU_INVALID_TYPE`. |
| `screen_layout` | `[region #id] "title"` builds `regions`; writing `regions` directly as a property fails with `JIKU_SCREEN_LAYOUT_REGIONS_PROPERTY`. `areas` defines 1–24 equal-width rows of 1–12 contiguous rectangular region IDs (or `.`), rejecting CSS reserved keywords (`auto`, `span`, `inherit`, `initial`, `unset`, `revert`, `revert-layer`, `default`, `none`, case-insensitive) and matching `regions[].id` 1:1. `flat` and `by_region` numbering order regions by visual `(rowStart, colStart)` in `areas`. Standard region `items` without `span`/`note` MUST be written as bare field IDs (rejecting `{ field = id }` alone, non-arrays, and invalid elements with `JIKU_INVALID_TYPE`; canonical output uses bare symbols). Regions with `kind = custom` accept only `source` (HTML fence, rejecting `<meta>`/`<base>`) and optional `display.height` (40–2000 integer px), disallowing `items`/`cols`/`align`/`height`. When `fields` is set, it MUST identify an existing same-page `field_definitions` block; when omitted, the block MUST be paired with `field_definitions` in a `split_view` (`link_by != "none"`). |
| `table` | Accept only block-level pipe rows and separators (no sections). A separator takes the preceding row as `columns` and the following rows as `rows`. Writing `columns` or `rows` as properties gives `JIKU_TABLE_PROPERTY`. Arrows and trailing attributes in pipe rows yield `JIKU_TABLE_PIPE_ARROW` and `JIKU_TABLE_PIPE_ATTRS`. Always serialize as a pipe table. |

### Diagrams, matrices, and decision tables

| Type | Mode, sections, and mapping | Protected keys |
| --- | --- | --- |
| `decision_table` | Accept only block-level pipe rows and separators (no sections). Writing `conditions`, `outcome_columns`, or `rules` as properties gives `JIKU_DECISION_PROPERTY`. Optional `condition_domains.<column> = [...]` declares a closed domain per condition column (rules in that column must stay within the domain or use `"*"`). An empty outcome heading after `=>` leaves `outcome_columns` unset. A named heading sets it explicitly. Map the left of `=>` in a rule row to `values` (single string, `"*"`, or list of 2+ distinct strings without `"*"`) and the right to `outcomes`. Write a pipe table. | `values`, `outcomes` |
| `state_transitions` | Infer `multi` with one or more `[axis]` sections, otherwise `single`. `[flag #id] "title"` and `[axis #id] "title"` populate `flags` and `axes`. `[state #name \| "name"] "description"` adds to `states` in single mode or to the preceding `[axis]` in multi mode (missing axis gives `JIKU_ORPHAN_STATE`). `[invariant #id] "description"` populates `invariants` (`forbid.states` / `forbid.flags` in single mode, `forbid.axes.<axis>` / `forbid.flags` in multi mode). Axes accept edges; single mode accepts edges directly or in `[transitions]`. A wildcard source adds to `creation_transitions`, other edges to `transitions`. Missing event labels give `JIKU_STATE_EDGE_EVENT`. Incompatible mode gives `JIKU_MODE_MISMATCH`. | Creation: `to`, `event`. Transition: `from`, `to`, `event`. |
| `screen_flow` | `[group #id]` and `[screen #id]` accept titles. Edges may appear directly, inside a screen, or in `[transitions]`. `[journey #id] "title"` adds to `journeys` with `steps` and optional `description` (canonical output writes inline attributes when `description` is omitted and `steps` has at most 8 items, otherwise body properties). `[mock_action]` belongs to the preceding screen or gives `JIKU_ORPHAN_MOCK_ACTION`. Map a node target to `to` and a reference target to `to_ref`. A hotspot tuple holds `(x, y)`, optionally width and height, then optionally title. Lengths other than 2, 4, or 5 give `JIKU_HOTSPOT_TUPLE`. | Edge: `from`, `to`, `to_ref`, `condition`. |
| `data_model` | Infer `logical` when entities or relations exist and tables and groups are empty. Otherwise use `physical`. Physical groups and tables accept titles or descriptions. A table takes a name as ID or key, `primary_key`, and a 4-column pipe table `\| "name" \| "type" \| "nullable" \| "description" \|` (use `null` when `description` is omitted; optional trailing `{ default, check, enum }`). Writing `columns` as a property gives `JIKU_DATA_MODEL_COLUMNS_PROPERTY`; invalid headers, separators, column counts, or `=>` give `JIKU_DATA_MODEL_COLUMNS_TABLE`. `[index #name \| "name"]` and `[fk]` attach to the preceding `[table]` (`[fk]` takes no ID, key, or title: `JIKU_UNEXPECTED_SECTION`; missing parent, including another section such as `[group]` in between, gives `JIKU_ORPHAN_INDEX` or `JIKU_ORPHAN_FK`; non-array target gives `JIKU_INVALID_TYPE`). An index title sets `description`. Assigning it again in attributes or the body gives `JIKU_DUPLICATE_KEY`. Canonical output writes the `description` attribute. Preserve explicitly empty `indexes` and `foreign_keys`. Logical models accept `[entity #id]` and undirected `--` edges (`from -- to : "title" { from_count = "1", to_count = "0..*" }`) inside entities, directly, or in `[relations]` (`->` gives `JIKU_UNEXPECTED_STATEMENT`; invalid endpoints or missing label give `JIKU_DATA_MODEL_RELATION_EDGE`). Mode conflicts give `JIKU_MODE_MISMATCH`. | Column row: `name`, `type`, `nullable`, `description`. Edge: `from`, `to`, `title`. |
| `job_flow` | Groups, jobs, and steps accept IDs and titles. Attach `[step #job_id.step_id]` to a previously declared job, or a bare step ID to the preceding job. Missing parent gives `JIKU_ORPHAN_JOB_STEP`. Accept edges in jobs, at block level, or in `[triggers]`. Join with `&` for `all` or a pipe for `any`. With multiple predecessors, a contradictory explicit `match` gives `JIKU_CONFLICTING_ATTR`. A matching value is accepted. A single predecessor defaults to `all` and allows either explicit match. Default exit is `success`. | `target`, `match`, `after` |
| `crud_matrix` | `[resource #id]` and `[function #id]` accept titles. Inside a function, `access.<resource> = CRU` maps to `{ resource, operations: ["C","R","U"] }`. Duplicate resources give `JIKU_DUPLICATE_KEY`, direct `access = ...` gives `JIKU_CRUD_ACCESS_PROPERTY`, deeper paths give `JIKU_PATH_CONFLICT`, and non-string values give `JIKU_INVALID_TYPE`. | — |
| `permission_matrix` | `[role #id] "title"` and `[action] "action"` define roles and actions. Within an action, `permissions.<role> = <level>` sets `permissions[role]`. Defining the same role twice in one action, including across `permissions = { ... }` or inline header attributes, gives `JIKU_DUPLICATE_KEY`. | — |
| `architecture` | Infer `environments` with `[env]`, otherwise `logical`. Supply an environment name as either `[env] "title"` or `[env "title"]`. Both modes accept nodes and connections. In logical mode an edge label sets `title`. In environments mode it sets `protocol`. Missing environment parents give `JIKU_ORPHAN_ENV_NODE` or `JIKU_ORPHAN_ENV_CONN`. A mode conflict gives `JIKU_MODE_MISMATCH`. | `from`, `to` |
| `swimlane` | Accept `[step #id] "title"`, edges in steps, `[handoffs]`, and block-level edges. Edge label maps to `deliverable`. | `from`, `to` |
| `data_flow` | Infer `mapping` with mappings and no stages or flows, otherwise `pipeline`. Pipeline accepts `[stage #id]`, edges within stages, `[flows]`, and block-level edges with label mapped to `title`. `[mapping]` appends to `mappings`. Mode conflicts give `JIKU_MODE_MISMATCH`. | `from`, `to` |

When evaluating a decision table, trim condition cells and input values using the whitespace set for `text` in section 3.2. The condition cell `"*"` matches every input. A list cell of two or more strings matches when any element equals the input (case-sensitive). Single-string cells use case-sensitive exact string equality. Collect rows that match every column in source order. A simulator ignores unselected columns when filtering. When `condition_domains` is declared for a column, candidate choices start with the declared domain values.

- `first` (the default) selects the first matching row.
- `unique` reports a violation for multiple matches. `any` permits multiple matches if all outcome arrays are equal, including column order. Identify the rows involved in a violation.
- `collect` returns every matching outcome in source order, retaining duplicates.
- For every policy, zero matches leave the outcome undefined.

Beyond decision tables, `state_transitions` (single- and multi-axis with `flags`, `requires`, and `invariants`), `permission_matrix`, and `acceptance_criteria` support deterministic evaluation as declarative data without an expression language ([rationale section 2.3](rationale.en.md#23-expressions-conditionals-and-loops)):
- **Lightweight state-machine model checking:** explore reachable composite states via breadth-first search (BFS) from initial states (each axis's `initial` or `null` when creation transitions exist) while honoring `requires.axes`, reporting unreachable transitions, composite deadlocks, and shortest counterexample traces for declared or caller-supplied forbidden-state invariants.
- **Intra-spec cross-execution:** when an `acceptance_criteria` scenario or case references a `decision_table` via `ref` / `requirement_ref` and supplies all condition columns in `inputs`, evaluate the target table to detect uncovered inputs, policy conflicts, or mismatches against `expected`.
- **Behavioral diff:** compare two spec documents by immutable block `#id` to report decision-table input combinations whose outcomes changed, state-machine reachable-state/transition/deadlock changes, and permission-matrix cell changes.
- **Test-oracle export:** emit decision-table rules, state-machine covering traces and negative transition cases, structured acceptance cases, and permission checks as deterministic JSON for implementation test suites.

### Extension blocks (`x-`)

A block whose type starts with `x-` ([conformance, extension blocks](governance.en.md#extension-blocks-x-)) maps as follows.

| `.jiku` | `SpecDocument` |
| --- | --- |
| Header attributes and property statements of the block | `properties` (dotted paths expand to nested objects; values are JSON values) |
| `[kind #id \| "key"] "title"` and the property statements under it | `{ kind, id?, key?, title?, properties? }` in `sections[]`, in source order |

- Reference literals `&...` resolve to strings by the [reference resolution rules](references.en.md#2-writing-references-and-resolving-them-to-uris) but are not recorded as references. Canonical output writes them as JSON strings.
- Omit `properties` and `sections` when empty.
- Canonical output writes attributes as property statements, not in the header.

## 5. Built-in service IDs

Use these IDs on architecture nodes and jobs.

| Provider | Count | IDs |
| --- | --- | --- |
| **AWS** | 24 | `aws.cloudfront`, `aws.route53`, `aws.waf`, `aws.alb`, `aws.apigw`, `aws.ecs`, `aws.eks`, `aws.lambda`, `aws.ec2`, `aws.sqs`, `aws.sns`, `aws.eventbridge`, `aws.stepfunctions`, `aws.kinesis`, `aws.rds`, `aws.aurora`, `aws.dynamodb`, `aws.elasticache`, `aws.s3`, `aws.opensearch`, `aws.cognito`, `aws.kms`, `aws.cloudwatch`, `aws.vpc` |
| **GCP** | 21 | `gcp.cdn`, `gcp.dns`, `gcp.armor`, `gcp.lb`, `gcp.apigw`, `gcp.cloudrun`, `gcp.gke`, `gcp.functions`, `gcp.gce`, `gcp.pubsub`, `gcp.tasks`, `gcp.eventarc`, `gcp.workflows`, `gcp.dataflow`, `gcp.cloudsql`, `gcp.spanner`, `gcp.firestore`, `gcp.memorystore`, `gcp.gcs`, `gcp.bigquery`, `gcp.vpc` |
| **Generic** | 15 | `generic.browser`, `generic.mobile`, `generic.api`, `generic.queue`, `generic.topic`, `generic.dlq`, `generic.worker`, `generic.batch`, `generic.kafka`, `generic.rabbitmq`, `generic.postgres`, `generic.redis`, `generic.storage`, `generic.external`, `generic.vpc` |

## 6. Design lint rules

After schema validation, the design lint returns nonblocking warnings containing `rule`, `blockId`, `blockTitle`, `blockType`, optional `targetId`, and `message`. Invisible-character reports also contain `codePoint`, `path`, `index`, and `count`. Multi-page linting tools additionally report cross-page `acceptance_case_mismatch` and `glossary_avoid_term` warnings.

- `targetId` is the ID of the element that triggered the warning: the `id` of the group, screen, node, job, stage, or step, the state name for `state_deadlock`, the `field_id` for `undefined_field_id` and `unplaced_field_id`, the 1-based rule row pair `"<rowA>-<rowB>"` for `decision_table_conflict`, `"gap"` for `decision_table_gap`, `"gap_truncated"` for `decision_table_gap_truncated`, the transition key `"<axisId>:<from>-><to>:<event>"` (with `"*"` for creation transitions) for `state_unreachable_transition`, the invariant `id` for `state_invariant_violation`, `"truncated"` for `state_space_truncated`, the case `id` for `acceptance_case_mismatch`, `"request_body:<media>"` / `"response:<code>:<media>"` / `"payload"` for `api_example_invalid`, and the matched forbidden term for `glossary_avoid_term`. For `state_cycle_without_terminal` it is the first state name of the cycle in ascending UTF-16 order, with one warning per cycle. `invisible_character` and `oversized_markdown` have no `targetId`.
- `message` is for people and is not normative. Implementations choose its wording and language freely.
- Warning order is not specified.

| Rule | Condition |
| --- | --- |
| `unused_group` | A group in a screen flow, physical data model, or job flow has no members. |
| `isolated_screen` | With at least two screens and a transition, a non-initial screen appears in no transition or mock action. |
| `isolated_node` | With at least two architecture nodes and a connection, a node participates in no connection and has no children. Check each environment separately. |
| `isolated_job` | With at least two jobs and a trigger, a job appears in no trigger and has no `schedule`, `start_time`, or `cron`. |
| `isolated_stage` | With at least two pipeline stages and a flow, a stage has no flow. |
| `isolated_step` | When handoffs exist, a swimlane step participates in none. |
| `state_deadlock` | An initial state or a destination of a creation or ordinary transition is nonterminal and has no exit. Check each axis separately. |
| `state_cycle_without_terminal` | With at least one terminal, a strongly connected component containing a cycle (including a self-loop) cannot reach any terminal. |
| `state_unreachable_transition` | In a multi-axis `state_transitions` block, a creation or ordinary transition can never fire along any reachable path from the initial snapshot while honoring `requires.axes` constraints. |
| `state_invariant_violation` | A declared `[invariant #id]` forbidden state combination (including `forbid.flags`) in a `state_transitions` block is reachable from the initial snapshot. |
| `state_space_truncated` | BFS state-space exploration in a `state_transitions` block hit the state limit (2,048 states) and stopped early. |
| `decision_table_conflict` | In a `decision_table`, two rule rows can match a common input (accounting for `"*"` wildcards and multi-value list cells) under `hit_policy = unique`, or under `hit_policy = any` with differing `outcomes`. |
| `decision_table_gap` | In a `decision_table` declaring `condition_domains` for every condition column (up to 64 combinations), at least one combination in the declared domain matches no rule row. |
| `decision_table_gap_truncated` | In a `decision_table` declaring `condition_domains` for every condition column, the Cartesian product exceeded the limit (64 combinations) and gap analysis stopped early. |
| `acceptance_case_mismatch` | In an `acceptance_criteria` block whose scenario or case references a `decision_table` (same-page, or cross-page in project lint) via `ref` / `requirement_ref`, a case whose `inputs` supply all condition columns of that table yields no matching rule, a `unique`/`any` conflict, or outcomes that do not strictly match `expected`. |
| `api_example_invalid` | An `example` payload in `api_operation` (`request_body.content.*` / `responses.*.content.*`) or `event_contract` (`payload`) violates its paired JSON Schema (`schema`). |
| `glossary_avoid_term` | A prose block (`markdown`, `callout`, `disclosure`, `compare`, `requirements`, `use_case`, `decision_record`, excluding fenced/inline code) uses a forbidden `avoid` term defined in `glossary_items` (same-page, or cross-page in project lint). |
| `undefined_field_id` | A `data-field-id` attribute in a bound `html` block or a `screen_layout` `kind = custom` region `source` (decoded for basic named and decimal/hex numeric character references, ignoring comments and `style`/`script`/`textarea`/`title`/`xmp`/`iframe`/`noembed`/`noframes`/`plaintext` inner text), or an `items[].field` in `screen_layout`, does not match any `id` in the referenced `field_definitions` block. |
| `unplaced_field_id` | An `id`-bearing field in the referenced `field_definitions` block does not appear in a bound `html` block (`data-field-id`) or `screen_layout` block (`items[].field` or `kind = custom` `data-field-id`). |
| `invisible_character` | A block string contains U+FEFF, U+200B, U+2060, U+00AD, U+202A–U+202E, or U+2066–U+2069. Exclude U+200C/U+200D. Group occurrences by field and code point. |
| `oversized_markdown` | Markdown `body.length > 8000` UTF-16 code units. |

## 7. Input files and embedded languages

### Input files and encoding

[Tooling section 4](tooling.en.md#4-input-set-and-reading-files) defines how the input set is built from files and directories, deduplication, strict UTF-8 reading, and where `assets/` lives. [References section 7](references.en.md#7-projects-and-resolution-rules) defines projects and reference resolution.

### Embedded languages

- **Markdown bodies** use CommonMark plus GFM tables, task lists, and autolink literals. Ignore cells beyond the header width, including for image and link checks. Images require nonempty alt text and an `asset:<filename>` target. Resolve reference-style image definitions before applying the same checks. External and data URLs are invalid.
- **Inline Markdown** in table cells splits CRLF, CR, or LF lines. Disable block syntax, including quotes, code blocks, definitions, headings, HTML flow, lists, and thematic breaks. Interpret strong, emphasis, inline code, and links. Preserve raw HTML as text and extract only the alt text of images.
- **Mermaid** supports flowcharts (`flowchart` or `graph`), sequence diagrams, ER diagrams, and Gantt charts. Limit `diagram.source` to 20,000 characters and reject `%%{` directives.
- **HTML mockups** reject `<meta>` and `<base>`. Render them in sandboxed iframes without script privileges.
