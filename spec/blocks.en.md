# Writing Jiku pages and blocks

[English](blocks.en.md) · [日本語](blocks.jp.md) · [Grammar](grammar.en.md) · [Layer 2 conversion](lowering.en.md) · [Conformance](governance.en.md)

## Your first page

Save this as `INV-001.jiku`. `INV-001` identifies the page. `expiry` identifies its text block, even if you change the heading.

```jiku
[spec INV-001] "Member invitations"
version = 1

[[markdown #expiry]] "Expiration"
body = "An invitation link is valid for seven days after issue."
```

After [setting up Jiku](../README.en.md), run the following command at the repository root. Open `INV-001.html` to compare the page with its source.

```sh
bun run render:spec INV-001.jiku INV-001.html --show-source
```

## Common blocks

Use `markdown` for instructions, `table` to compare roles, and `open_questions` for pending decisions. Start a page with `[spec KEY] "Title"`, then give its metadata and declare blocks using `[[type #id]] "Heading"`. Here the instructions link directly to the permissions table.

```jiku
[spec REV-001] "Specification review"
version = 1
doc_status = active
description = "From sharing the draft to approving it."

[[markdown #overview]] "Start a review"
display.menu_group = "Basics"
body = """markdown
An editor shares a **draft**. Reviewers leave comments on individual sections.
See [roles and actions](spec://REV-001#permissions).
"""

[[table #permissions]] "Roles and actions"
caption = "Permissions within a project"
| "Role" | "Review action" | "May approve" |
| --- | --- | --- |
| "Viewer" | "Read and comment" | "No" |
| "Editor" | "Create and revise drafts" | "No" |
| "Admin" | "Review and approve changes" | "Yes" |
```

Add this block while the answer is pending. Use `validateSpecJiku(source, { allowTbd: true })` to inspect the draft. Resolve the value before rendering HTML.

```jiku
[[open_questions #questions]] "Open questions"

[question] "Who gets notified if the text changes after approval?"
owner = "Product owner"
status = open
interim = ? "Decide at the next product meeting"
```

### Tables and decisions

A table starts with column headings and a separator. It may have zero data rows. A decision table separates conditions from outcomes with `=>` and accepts an optional `reason` on a rule. An empty heading after the arrow denotes a single implicit outcome column. Cells use Jiku values, so delimiters inside strings need no extra escaping. References and TBD values are also valid syntax.

```jiku
[[table #errors]] "Error classes"
| "Class" | "Example" | "Retry" |
| --- | --- | --- |
| "Invalid input" | "400 / 422" | "After correction" |
| "Transient failure" | "503 | Timeout" | "Exponential backoff" |

[[decision_table #approval]] "Approval route"
hit_policy = first
| "Amount" | "Role" => "Approver" | "Notify finance" |
| --- | --- => --- | --- |
| "Under JPY 100,000" | "Employee" => "Team lead" | "No" |
| "JPY 100,000 or more" | "Employee" => "Department head" | "Yes" | { reason = "High-value approval policy" }

[[decision_table #invite]] "Accept an invitation"
| "Expiry" | "Recipient" => |
| --- | --- => --- |
| "Valid" | "Matches" => "Allow" |
| "Expired" | "*" => "Offer reissue" |
```

## Block reference

Every page has a unique key, title, version 1, and at least one ordered block. Each block needs `type`, a page-unique `id`, and `title`. Keys and IDs start with a letter and continue with letters, digits, underscores, or hyphens. Optional page metadata includes `description`, `type`, `group_key`, `parent_key`, `sort_order`, `doc_status`, `source_commit`, and `lang` (content language as a BCP 47 tag). See the [metadata table](lowering.en.md#3-page-metadata-and-shared-constraints), [schema](document.schema.json), and [examples of all 40 types](../examples/authoring-catalog.jiku).

- Use snake_case for keys. Use `title` for a display label and `name` for technical identifiers such as SQL columns or HTTP parameters where the schema specifies it.
- `architecture`, `data_model`, `data_flow`, `state_transitions`, and `embedded_diagram` have a `mode` discriminator. `record_layout` has a `format` discriminator. Each variant has its own schema.
- Group screens, physical tables, and jobs with `groups` and a matching member `group`. Screens and physical tables can use `scope` of `local` (default) or `shared`.
- Put presentation settings in `display`, including `menu_group`, `view`, `ratio`, `link_by`, and `tone_prefix`. Unless stated otherwise, required arrays accept 1–200 items.

### Choosing blocks

Use a constitution page with `requirements` for cross-project invariants and `decision_record` for the rationale behind a choice. For non-goals, use prose or a `compare` block in `do_dont` mode. Describe user instructions in Markdown or express actor actions, system responses, and exceptions as a `use_case`. For email templates use Markdown for wording, HTML for previews, and code tabs to compare variants.

Model a payment exchange as a sequence diagram or use a swimlane for departmental handoffs. For data boundaries use a pipeline, and for field-by-field migration rules use a mapping. Use a logical architecture diagram for system boundaries and an environment diagram to compare deployments. Connect SLO alerts to errors and runbooks. Compare design tokens in a table, or record types and environment values in `config_definitions`. Separate independent state dimensions into axes and represent yes/no flags with `flags`.

Use structured blocks when possible so readers can compare changes and tools can validate them. For screen mockups, prefer `screen_layout` standard regions paired with `field_definitions`; use an inline `kind = custom` slot only when a single region (such as a calendar or chart) needs free-form HTML without rendering a duplicate standalone block, and use `html` when the entire screen is a free-form HTML/CSS mockup. For visual details, aim for at most five images per page. PNG, JPEG, WebP, and SVG are supported, including `.drawio.svg`.

### Text, tables, links, and illustrations

| Block | Input and behavior |
| --- | --- |
| `markdown` | `body` supports headings, paragraphs, task lists, quotes, code, emphasis, links, autolinks, and scrollable GFM tables. An image needs nonempty alt text and a local asset, e.g. `![Approval button](asset:approval.png)`. Put files in `assets/` beside the source. Use dedicated blocks for machine-checked tables, mockups, and annotated images. |
| `table` | One or more string headings in `columns`, and equally wide string arrays in `rows`, which may be empty. Optional `caption`. Cells support inline emphasis, code, links, and glossary links. List-like text and type notation remain literal. Wide tables scroll horizontally. |
| `callout` | Specify `tone` (`info`, `warning`, or `danger`) and Markdown `body`. The renderer identifies the tone with text and color. |
| `links` | One or more `items` with `title`, `href`, and optional `description`. Supports HTTP(S), spec links, and code references. |
| `image` | Local `asset` filename up to 128 characters, `alt`, optional `caption`, and optional 1–200 `annotations`. Each has a unique positive integer `number`, `title`, `ref`, and coordinates `x` and `y` from 0–100 percent measured from the upper left. Selecting a marker follows the reference. The CLI embeds the image in HTML. |
| `html` | Mockup `source` with optional `fields` (ID of a `field_definitions` block on the same page) and `description`. Use inline CSS and embedded images. The renderer uses a sandboxed iframe without scripts (`sandbox=""`). Validation rejects meta and base tags. When bound via `fields` or paired with `field_definitions` in `split_view`, elements with `data-field-id` receive automatic first-occurrence number badges (duplicates share the same number) and a linked chip bar outside the iframe. `data-goto` and `data-spec-ref` produce actions in a separate bar. |
| `split_view` | `left` and `right` name blocks on the same page. Nesting split views is invalid. Optional `description`, `display.ratio` (`equal`, `wide_left`, `wide_right`), `display.link_by` (`annotation_number`, `field_id`, `none`). Match a mockup and field list by hovering either side. |
| `diagram` | Mermaid flowchart, sequence, ER, or Gantt `source` up to 20,000 characters with no `%%{` directives. Optional `description`, `display.tone_prefix`, and keyed `nodes` and `edges` with `summary`, `badge`, `status`, `ref`, and `details`. Inline SVG exposes details on hover or in a drawer. On syntax errors the reader can inspect the source. |
| `disclosure` | One or more items with `title`, Markdown `body`, and optional boolean `open` (closed by default). Multiple items form a single-open FAQ. Click, tap, Enter, or Space toggles the item for the current viewing session. |

Spec links can identify a page, a block, an item, or a physical column, e.g. `spec://DB-001#model.orders.id`. Addressable items include requirements, architecture nodes, entities, fields with IDs, data stages, report fields, axes, flags, and tables. Reference fields generally accept HTTP(S) and repository-relative `code://path#L10-L15` as well. Impact analysis `origin`, `target`, and `via` and decision `superseded_by` require spec links. Only spec links participate in target-existence checks, backlinks, and impact graphs. Static HTML checks same-page targets. Code references appear as inert badges, HTTP(S) links open with `noopener noreferrer`. See [references](references.en.md) for targets and URI rules.

### Requirements, questions, and decisions

| Block | Input and behavior |
| --- | --- |
| `checklist` | 1–100 items with `title` and optional unique `id`, `done`, `category`, `required`, `evidence`, and `ref`. Default `kind = verify` supports Pass/Fail/Blocked and Markdown reports. Required defaults to true in this mode. With `kind = todo`, show work and completion status, also available to project-wide TODO lists. `done` defaults to false. |
| `open_questions` | Each `item` has `question` and `status` (`open`, `in_progress`, or `resolved`), with optional `context`, `interim`, and `owner`. The renderer shows the status with a Japanese label. |
| `glossary_items` | Each item has `term`, `definition`, optional unique `id`, `code_names`, `aliases`, `avoid`, and `avoid_notes`. Keys in the notes map must be terms in `avoid`. |
| `acceptance_criteria` | Each scenario has `title`, `given`, `when`, and `then`, plus optional `ref` and 1–200 cases. A case has a block-unique `id` addressable as `#<block>.<case>`, 1–200 `inputs` with distinct names and JSON values, `expected`, and optional `requirement_ref`. |
| `field_definitions` | Each field has `name`, `type`, and boolean `required`. Optional fields include a block-unique `id`, `region`, `example`, `visible_when`, `editable_when`, `source`, `action`, `constraint`, `error`, and `ref`. Read fields as a table or individually on narrow screens. Standalone tables number only `id`-bearing rows sequentially without gaps; when bound to a `screen_layout` or `html` mockup, numbering follows first appearance order on screen. Match field details with numbered annotations and try input validation. |
| `screen_layout` | Structured wireframe bound to a same-page `field_definitions` block via `fields` (or omitted when paired in `split_view` with `link_by != "none"`). Specify `areas` (1–24 equal-width rows of 1–12 rectangular region IDs or `.` empty cells), matching `regions` (standard: `id`, `title`, `kind` in `header` / `toolbar` / `form` / `table` / `card` / `summary` / `actions` / `sidebar` / `footer`, optional `cols` 1–12, optional `align` in `start` / `center` / `end` / `stretch`, and `items` with `field`, optional `span <= cols`, optional `note`; or local HTML slot: `kind = custom`, `source` rejecting `<meta>`/`<base>`, optional `display.height` 40–2000 px), optional `description`, and `display.numbering` (`flat` default `1, 2, 3...` or `by_region` `1-1, 1-2, 2-1...`). Standard regions render inline DOM/SVG controls quoting labels, types, required flags, and examples from `field_definitions`; `custom` regions render in a `sandbox=""` iframe with automatic `data-field-id` badge injection and an external linked chip bar. Supports bidirectional hover linking in `split_view` and toggling between examples and type/constraint metadata. See [screen-layout example](../examples/screen-layout.jiku). |
| `decision_table` | `conditions` names condition columns. Each rule has the same number of `values` (a string, `"*"`, or a list of 2+ distinct strings without `"*"`) and one outcome per `outcome_columns` entry, or one outcome when headings are implicit. Optional `description`, `hit_policy` (`first`, `unique`, `any`, `collect`), `condition_domains` (closed finite domains per condition column), and rule `reason`. |
| `requirements` | Each item has a unique `id` and `goal`. Use optional `rationale` and recommended `source`, `scope`, `priority`. Optional `design_refs` and `test_refs` each take 1–200 links. Default `display.view = ribbon` shows three columns. Use `table` for a list. Missing verification links appear unassigned. |

The [invitation example](../examples/invitations.jiku) combines fields and acceptance criteria with a Gantt chart, HTML mockup, flowchart, sequence diagram, and ER diagram. Run `bun run render:spec examples/invitations.jiku INV-001.html --show-source`. The displayed source is canonical and omits original comments and quoting choices.

Diagrams follow the document theme. Use the diagram toolbar to change light/dark mode or zoom to actual size and scroll. Print uses the light palette. Standalone HTML includes the rendering resources for offline reading. Color nodes with `jiku-info`, `jiku-success`, `jiku-warning`, `jiku-danger`, `jiku-muted`, or `jiku-accent`. The prefix is resolved from block `display.tone_prefix` first, then renderer `diagramTonePrefix` or CLI `--tone-prefix`, then CSS `--diagram-tone-prefix`, then `jiku`. For example, `display.tone_prefix = acme` enables `acme-warning`. Prefixes start with a letter, contain letters, digits, hyphens, or underscores, and have at most 32 characters. Customize colors with `--diagram-tone-<tone>-{bg,border,ink}`.

### State and screen transitions

**`state_transitions`** generates a diagram, a simulator, and a table. Set `display.view` to `diagram`, `simulator`, or `table`. In single mode give `transitions` with `from`, `event`, and `to` and optional `guard`, `requires`, and `ref`. Optional `initial`, `terminal`, and `states` describe the graph. Terminal names must be unique and the list nonempty when supplied. `creation_transitions` take `event` and `to` plus optional guards, requirements, and refs. Multi mode takes 2–8 axes with unique IDs, titles, optional descriptions, and their own graphs. Both modes accept 1–50 flags with unique ID, title, and optional `default`, `description`, `set_when`, `clear_when`, and `impact`, and 1–50 declared `invariants` (`[invariant #id]`) forbidding specific state/flag combinations. Axis and flag IDs must be distinct across the block.

For each axis the simulator starts at the explicit `initial`. If omitted, a creation transition starts the axis uncreated. Otherwise use the first declared state, then the first transition source, then the first terminal state, in that order of preference. With no candidate the axis starts uncreated.

A transition requirement specifies other axes and their acceptable states, flags and their boolean values, or both. Validation rejects unknown axes, states, or flags, references to the same axis, and `requires.axes` in single mode. Initial, terminal, and declared states must occur in the transitions or creation transitions. State names must be unique, terminal states cannot have outgoing transitions, and states must be reachable from the initial state or creation destinations.

**`screen_flow`** maps screens, transitions, and journeys. Render the [invitation flow](../examples/screen-flow.jiku) with `bun run render:spec examples/screen-flow.jiku INV-FLOW.html`. The [large example](../examples/screen-flow-large.jiku) has 200 screens in 10 groups.

- Define 1–300 screens, 0–1,000 transitions, and optionally 1–50 groups. Both screens and groups need unique IDs and titles. Groups accept descriptions. A screen may specify an existing `group`, `scope` (`local` by default or `shared`), `path`, `kind` (`page`, `modal`, `drawer`, `dialog`), `summary`, `roles`, `ref`, `progress`, a local image `asset`, or plain-text `preview.heading` and `preview.body`. Mock actions have `title` and `goto`, with optional `tone` and paired percentage coordinates.
- An edge has `from`, `condition`, and exactly one of `to` (local screen ID) or `to_ref` (spec, HTTP(S), or code reference). Only an external destination accepts `to_title`. Optional `action` labels the operation. `tone` is `normal`, `error`, or `secondary`. `trigger` is `ui` by default, or `auto`, `timer`, `system`, `external`, or `browser`. Only UI transitions can have a `hotspot` with `x` and `y` percentages and optional `width`, `height`, and `title`. Spec references in external destinations participate in the impact graph.
- `initial` defaults to the first screen. Initial screens, destinations, mock actions, journeys, and groups must resolve. Branches, cycles, terminal screens, multiple conditions between screens, and external destinations are supported. Share a selection with `#screen:blockID:screenID`. Browser history follows selections.
- When several transitions connect the same two screens, journey playback uses the condition of the first matching transition in source order.
- Switch among `overview`, `interactive`, `focus`, and `matrix`. At two or more groups and at least 16 screens, the default is the group overview, otherwise the interactive screen map. Fit the overview to the window or scroll at 100%. Open a group to explore it, select a transition count for its details, or show all groups together. Focus mode connects preview actions and off-screen triggers to destination cards. Replay journeys across groups. At eight screens search by name, ID, path, or group. Shared hubs can be hidden.

### APIs, data models, and errors

The [expense catalog](../examples/spec-catalog/README.en.md) connects an API operation to its database tables, possible errors, and acceptance criteria.

- **`api_operation`** requires `method` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, or `TRACE`), a slash-prefixed `path`, and at least one response. Optional `description`, recommended `authentication`, and 1–200 `common_response_refs` document the operation. Each of 1–200 optional parameters has `name`, `in` (`path`, `query`, `header`, `cookie`), `type`, `required`, and optional `description` and `example`. The pair of location and name must be unique. Header names are case-insensitive. Path parameters are required and must match placeholders exactly, one for one. Empty, nested, whitespace-containing, and duplicate placeholders are invalid.
- A `request_body` has nonempty `content` and optional `description` and `required`. A response key is a status from 100–599 or `default`. Responses require `description` and may include `error_ref`, `content`, and 1–200 `headers` with name, type, and optional description and example. Each media type (`type/subtype`) contains an object or boolean JSON Schema and optional JSON example. OpenAPI fragments can be copied directly. External `$ref` values display as strings. Generated cURL examples prefer `application/json`. If it is absent, select the first media type in ascending UTF-16 code unit order and use its example or schema for the body.
- **`data_model`**, physical mode, supports up to 200 tables, each with `name`, `columns`, and `primary_key`. Tables may have `description`, `group`, and `scope` (`local` or `shared`). Optional 1–50 groups have unique IDs, titles, and optional descriptions. Views include `overview`, `diagram`, `tables`, `ddl`, and `types`. Default to the overview at two or more groups and at least 12 tables. Generate ER diagrams, SQL DDL, and TypeScript from the same dictionary.
- Columns have `name`, `type`, `nullable`, recommended `description`, and optional `default`, `check`, and distinct `enum` values. SQL names start with a letter and allow letters, digits, and underscores. Table names, column names within a table, index names, and foreign-key definitions must be unique in their respective scopes. Primary-key columns are nonnullable. Each index specifies a name and exactly one of `columns` and `expression`, with optional `description`, `where`, and `unique`. A foreign key points to a table in the block. Its `columns` and `references` match in length and order and target a primary key or a column-based unique index without a predicate. Optional `on_update` and `on_delete` accept `CASCADE`, `RESTRICT`, `NO ACTION`, `SET NULL`, and `SET DEFAULT`.
- In logical mode use entities with unique `id`, `title`, and optional `description`, `attributes`, and physical `ref`. Zero or more relations link local entity IDs with `title`, `from_count`, and `to_count`, each of `0..1`, `1`, `0..*`, or `1..*`.
- **`error_definition`** uses the block ID as the error code. Supply `cause`, `message`, and `retry` (`none`, `after_correction`, `after_recovery`). `audience` and `recovery` are recommended. Refer to an error using its page key and block ID. The renderer marks omitted recommended information as unspecified.

### Business operations

| Block | Fields and constraints |
| --- | --- |
| `event_contract` | `event_name`, `producer`, `consumer`. Recommended `delivery_guarantee` (`at_least_once`, `at_most_once`, `exactly_once`), `ordering` (`ordered`, `unordered`, `per_key`), and `idempotency_key`. Optional `deduplication`, `out_of_order`, `retry_policy`, `recovery_ref`, and `payload` (schema and example as in an API). |
| `runbook` | 1–50 steps, each with unique `id`, `title`, and `action`. Recommended `trigger`. Optional nonempty string array `prerequisites`. A step may have `command`, `output`, `verify`, `caution`, `rollback`, `on_fail_step`, or `on_fail_ref`. A failure step must identify another step in the block. |
| `use_case` | `actor` and 1–50 `main_flow` steps with unique IDs and at least one of `actor` and `system` per step. Recommended `preconditions` and `postconditions` are nonempty string arrays when supplied. Optional 1–50 `extensions` with `id`, `at_step`, `condition`, `outcome`, and optional `error_ref`. IDs must be unique across both flows and `at_step` identifies a main step. Choose `timeline` or `table` display. |
| `slo_targets` | Each target has `category` (`performance`, `availability`, `reliability`, `security`, `audit`, `operability`), `title`, `objective`, recommended `measurement`, and optional `monitoring`, `runbook_ref`, and 1–200 `alerts` with `metric`, `threshold`, `duration`, `severity`, `notify`, and optional `runbook_ref`. |

### Permissions, decisions, settings, comparisons, and code

See the [reusable patterns example](../examples/patterns.jiku). Run `bun run render:spec examples/patterns.jiku PAT-001.html --show-source` to compare the input and the result.

| Block | Fields and constraints |
| --- | --- |
| `permission_matrix` | 1–20 roles with unique `id`, `title`, and optional `description`. 1–100 actions with `action` and exactly one `permissions` entry per role. Levels are `allow`, `conditional`, or `deny`. Optional `resource`, shared `condition`, `role_conditions`, and `ref`. Role-specific conditions may name only conditional roles. Each conditional role needs a shared or role-specific explanation. |
| `decision_record` | `status` (`proposed`, `accepted`, `deprecated`, `superseded`) and `decision`. Recommended `context` and `consequences` (a nonempty string array for consequences). Optional `date`, `alternatives`, and `superseded_by`. A superseded decision requires a successor spec link. Each of 1–20 alternatives needs `option` and `reason` and may include `pros` and `cons`. |
| `config_definitions` | 1–100 items with distinct `key`, `kind` (`env`, `flag`, `setting`), `type`, and `required`. Recommended `description`. Optional `default`, nonempty environment `values` map, `secret`, `restart_required`, and `impact`. Defaults and map values are strings, even for numbers or booleans. Secret entries disallow both defaults and values. |
| `compare` | `mode` (`before_after`, `do_dont`, or `side_by_side`) and `left` and `right`, each with `title` and Markdown `body`. Spec links in both sides are checked. |
| `code_tabs` | 1–10 tabs with unique `title` and `code`. Optional `language` and `caption`. Language identifiers accept letters, digits, and `_+#.-`. |

### Design diagrams and matrices

- **`architecture`** shares node and connection definitions across `logical` and `environments` modes. Each node has a unique `id` and `title`. Optional `parent` identifies another node in the same scope and must not form a cycle. Other fields are `zone`, `kind` (`service`, `compute`, `queue`, `topic`, `dlq`, `database`, `cache`, `storage`, `gateway`, `worker`, `batch`, `external`, `network`), built-in `service` icon, image `asset`, `responsibility` (recommended in logical mode), `spec`, positive integer `instances`, `status` (`current`, `planned`, `deprecated`), and `ref`. Logical connections require `from`, `to`, and `title`. Each environment has a unique title and its own nodes and connections, with `protocol` required on connections. Other connection fields include `transport` (`sync`, `async`, `event`, `dlq`), `port`, positive integer `order`, `ref`, and optional protocol or title as applicable. Compare deployments or view the topology and connection table. [Service IDs](lowering.en.md#5-built-in-service-ids)
- **`swimlane`** steps have unique `id`, `title`, and `actor`. Zero or more handoffs connect local steps with `from`, `to`, `deliverable`, and optional `condition`.
- **`job_flow`** supports a standalone scheduled batch or a job dependency graph. Define 1–200 jobs with unique IDs and titles. Optional 1–50 groups have unique IDs, titles, and optional description and schedule. Use defined group IDs. Job options include `kind` (`batch`, `queue`, `worker`, `event`, `dlq`), `service`, `schedule`, `timezone`, `start_time` (`HH:MM`), `duration_min` (1–1440), `cron`, `sla`, `target`, `inputs`, `outputs`, `dependencies`, `run_key`, `idempotency`, `monitoring`, and `error_ref`, `runbook_ref`, or `ref`. Optional steps (1–200) have unique IDs, titles, inputs, outputs, commit units, restart keys, and exit codes. A standalone job with details and no triggers displays a batch card and 24-hour timeline.
- Use 0–400 triggers with distinct `target`, `match` (`all` or `any`), and `after` entries with `job` and `exit`. All IDs resolve locally. Dependencies form a DAG. A reported cycle includes an actual path through the jobs. For `all`, the same job cannot appear twice. For `any`, the same job/exit pair cannot appear twice. Views are `overview`, `timeline`, `diagram`, `focus`, and `table`. At two or more phases and at least 12 jobs, the default is `overview`.
- **`crud_matrix`** defines resources and functions, both with unique IDs, titles, and optional refs. Each function has zero or more `access` entries. Each resource appears at most once per function, with a nonempty selection of distinct `C`, `R`, `U`, and `D` operations. A dash in the matrix means no access.
- **`impact_analysis`** has an `origin` spec link and findings with `target` spec link, `relation`, `status` (`affected`, `unaffected`, `unverified`), `reason`, optional `action` and `test_ref`. Optional `via` contains 1–200 spec links in order from the origin.
- **`record_layout`** requires `format` and `encoding`. Optional `null_value` may be empty, and `sample` gives a record. Fixed layouts require `unit` (`bytes` or `characters`) and fields with unique names, types, positive one-based starts, positive lengths, and nonoverlapping ranges. Delimited layouts require nonempty `delimiter` and fields with unique names and types. Optional `quote` controls quoting. Both field variants accept descriptions.
- **`data_flow`**, pipeline mode, defines stages with unique `id`, `title`, `kind` (`input`, `api`, `transform`, `store`, `queue`, `external`, `output`), and optional `format`, `summary`, `fields`, `transforms`, boolean `pii` and `encrypted`, JSON `sample`, and `ref`. Zero or more flows connect local stages and optionally have `title`, `protocol`, `condition`, and `tone` (`normal`, `error`, `async`). Optional `entity` and `display.view` (`diagram` by default or `table`). Mapping mode gives each mapping one or more `sources`, a `target`, a `transform`, recommended `on_missing` and `verify`, and optional `before`, `after`, 1–200 `source_refs`, and `target_ref`. Views are `flow` (default) and `table`.
- **`report_layout`** defines sections of `kind` (`header`, `detail`, `summary`, `footer`) with a title and fields. Each field has a block-unique `id`, `title`, `source`, recommended `example`, and optional `format`, `aggregate`, and `ref`. Use optional `page_break` for pagination. Readers can select numbered fields, switch between examples and source paths, and preview CSV output.

### Worked examples

Use `* -> state` for creation and `from -> to` for ordinary transitions. In multi-axis models, use `requires.axes.<id>` and `requires.flags.<id>` to specify prerequisites. Screen edges can point to another page and UI edges can include coordinate hotspots.

```jiku
[[state_transitions #order_states]] "Order and payment states"
display.view = simulator
mode = multi

[flag #fraud_checked] "Fraud check complete"
default = false

[axis #order] "Order status"
initial = draft
terminal = [completed, cancelled]
* -> draft : "Create order" { guard = "Cart contains at least one item" }
draft -> confirmed : "Confirm" { requires.flags.fraud_checked = true }
confirmed -> completed : "Delivery complete" { requires.axes.payment = [captured] }
confirmed -> cancelled : "Cancel"

[state #draft] "Draft"
[state #confirmed] "Order confirmed"

[axis #payment] "Payment status"
initial = unauthorized
terminal = [refunded, voided]
unauthorized -> authorized : "Authorize"
authorized -> captured : "Capture payment" { requires.axes.order = [confirmed] }
authorized -> voided : "Void authorization" { requires.axes.order = [cancelled] }
captured -> refunded : "Refund complete"

[[screen_flow #checkout_flow]] "Checkout screens"
initial = cart

[group #shop] "Checkout"
[screen #cart] "Cart" { group = shop, kind = page, path = "/cart" }
[screen #confirm] "Review order" { group = shop, kind = page, asset = &asset:confirm.png }
[screen #done] "Complete" { group = shop, scope = shared }

[transitions]
cart -> confirm : "Go to checkout" { action = "Next", trigger = ui, hotspot = (80, 90, 18, 8) }
confirm -> done : "Place order" { action = "Confirm order", trigger = ui }
confirm -> &ERR-001#TIMEOUT : "Timeout" { to_title = "Expired session", trigger = timer, tone = error }

[journey #happy] "Successful checkout" { steps = [cart, confirm, done] }
```

A physical table writes `primary_key` and a 4-column pipe table `| "name" | "type" | "nullable" | "description" |` (use `null` when `description` is omitted), followed by `[index #name]` and `[fk]` sections. A logical ER diagram uses entity IDs and undirected `--` edges with `from_count` and `to_count`.

```jiku
[[data_model #physical_er]] "Physical database model"
display.view = overview
mode = physical

[group #core] "Shared master data"
[group #order] "Orders"

[table #tenants] { group = core, scope = shared }
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Tenant ID" |

[table #orders] { group = order }
primary_key = [tenant_id, id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| tenant_id | uuid | false | "Tenant ID" |
| id | uuid | false | "Order ID" |
| status | "varchar(32)" | false | "Order state" | { default = "'draft'", enum = ["draft", "confirmed", "completed"] }
| total_amount | "numeric(12, 2)" | false | "Total amount" | { check = "total_amount >= 0" }
| confirmed_at | timestamptz | true | "Confirmation timestamp" |

[index #idx_orders_status] { columns = [tenant_id, status], where = "confirmed_at IS NOT NULL" }
[fk] { columns = [tenant_id], table = tenants, references = [id], on_delete = RESTRICT, on_update = CASCADE }

[[data_model #logical_er]] "Logical ER diagram"
mode = logical

[entity #tenant] "Tenant" { ref = &DB-001#physical_er.tenants }
[entity #order] "Order" { ref = &DB-001#physical_er.orders }

[relations]
tenant -- order : "owns orders" { from_count = "1", to_count = "0..*" }
```

Use dotted step IDs to name the parent job. In triggers, join all predecessors with `&` or any predecessor with a pipe. An omitted exit condition means `success`. The canonical job flow also omits an explicit `:success`.

```jiku
[[job_flow #nightly_jobs]] "Nightly batch pipeline"
display.view = timeline

[group #collect] "01. Extract" { schedule = "Daily 01:00–01:45" }
[group #dlq] "02. Failure queue"

[job #extract_orders] "Extract orders"
group = collect
kind = batch
service = aws.ecs
start_time = "01:00"
duration_min = 20
cron = "0 1 * * *"

[step #extract_orders.dump] "Daily dump"
inputs = "orders table"
outputs = "S3 staging"
commit_unit = "Per tenant"
restart_key = "Business date and tenant ID"
exit_codes = ["0 Success", "8 Extraction failed"]

[job #extract_payments] "Extract payments" { group = collect, kind = batch, service = aws.ecs, start_time = "01:05", duration_min = 20 }
[job #reconcile] "Reconcile sales" { group = collect, kind = batch, service = aws.stepfunctions, start_time = "01:30", duration_min = 25 }
[job #sales_dlq] "Failure DLQ" { group = dlq, kind = dlq, service = generic.dlq }

[triggers]
extract_orders & extract_payments -> reconcile
extract_orders:failure | extract_payments:failure | reconcile:failure -> sales_dlq
```

A CRUD matrix maps each resource with `access.<resource_id> = <C|R|U|D>`, one resource per line.

```jiku
[[crud_matrix #order_crud]] "CRUD matrix for order operations"

[resource #tenants] "Tenant" { ref = &DB-001#physical_er.tenants }
[resource #orders] "Order headers" { ref = &DB-001#physical_er.orders }

[function #create_order] "Create order" { ref = &UI-001#checkout_flow }
access.tenants = R
access.orders = C

[function #confirm_order] "Order confirmed"
access.tenants = R
access.orders = RU
```

### Embedded firmware diagrams

[Sensor firmware example](../examples/embedded-sensor.jiku)

**`embedded_diagram` / `timing`** — Use a named `[signal]` per lane. Binary waveforms start with 0 or 1, then use 0, 1 or a dot to hold the level. All lanes have the same 1–128 ticks. Positive integer `step` uses ns, us or ms. Named `[interval]` endpoints are signal names and zero-based tick indices. Give an inclusive min, max or both in the same unit. An out-of-bounds duration is displayed as a failed design constraint.

**`embedded_diagram` / `bits`** — Number bits from zero (LSB), display high bits first in groups of 16. Named `[field]` ranges are inclusive, disjoint and within `width` (1–512). Register fields may specify access and a hexadecimal reset value fitting their width. Frames use whole bytes and require byte_order; optional covers.first_byte/last_byte are inclusive offsets from the start of transmission.

**`embedded_diagram` / `execution`** — Each named `[lane]` describes one task or ISR activation on one core. Its contiguous half-open spans (running, ready or blocked) run from release to completion; the last span is running. Running spans cannot overlap between lanes. Optional deadlines are absolute times in the chart unit. Finishing at the deadline meets it.

**`embedded_diagram` / `memory`** — Map one 32-bit address space per block. Supply base_address and each region start as hexadecimal strings; sizes are positive byte counts. Named `[region]` entries may be adjacent or separated by gaps. They cannot overlap or extend beyond the bank. Tables show the inclusive end and optional preserve/replace update policy.

**`embedded_diagram` / `communication`** — Declare tasks/ISRs with `[actor]` and directed resources with `[channel]`. Every writer and reader must name a declared actor. Queues require a positive capacity and a full policy; ISR producers cannot block. Shared buffers require a synchronization rule. Notifications carry a described event.

## Validation and diagnostics

| API in `@jiku-lang/jiku/spec-blocks` | Result |
| --- | --- |
| `parseSpecJiku(source)` | Strict parse and validation for all 40 block types. Reports syntax, unresolved values, and domain errors with locations, paths, and hints as available. |
| `validateSpecJiku(source, { allowTbd? })` | Returns `valid`, optional `document`, `ast`, `diagnostics`, `tbdItems`, and `references`. Draft mode skips and records unresolved values. Missing required fields or cells can still fail validation. [TBD rules](lowering.en.md#tbd-values) |
| `formatSpecJiku(doc)`, `formatBlockJiku(block)` | Deterministically serialize a document or block to canonical Jiku. |
| `diffSpecJiku(before, after)` | Match stable IDs to report added, removed, renamed, moved, and changed blocks, section and row edits, added/updated/resolved TBDs, and affected references. [Diff semantics](governance.en.md#3-ast-semantic-diff) |

### Diagnostic codes

A diagnostic contains `code`, `severity`, `message`, and optional `path` and `span`. Lines and columns start at 1, offsets at 0. The reference implementation counts UTF-16 units. The [core diagnostics](grammar.en.md#5-core-diagnostics) cover lexing and parsing.

| Layer 2 condition | Codes |
| --- | --- |
| Document bounds, missing header, depth, unresolved values, schema errors, informational hints, and extension-block warnings | `JIKU_MAX_LENGTH`, `JIKU_MISSING_HEADER`, `JIKU_MAX_DEPTH`, `JIKU_UNRESOLVED_TBD`, `JIKU_SCHEMA_INVALID`, `JIKU_SCHEMA_HINT`, `JIKU_EXTENSION_BLOCK` |
| Duplicate or conflicting keys, bad types, incompatible modes, unexpected structures, response statuses, hotspot tuples, direct `access` or `regions` property assignment | `JIKU_DUPLICATE_KEY`, `JIKU_PATH_CONFLICT`, `JIKU_CONFLICTING_ATTR`, `JIKU_INVALID_TYPE`, `JIKU_MODE_MISMATCH`, `JIKU_UNEXPECTED_STATEMENT`, `JIKU_UNEXPECTED_SECTION`, `JIKU_UNKNOWN_SECTION`, `JIKU_RESPONSE_STATUS`, `JIKU_HOTSPOT_TUPLE`, `JIKU_CRUD_ACCESS_PROPERTY`, `JIKU_SCREEN_LAYOUT_REGIONS_PROPERTY` |
| Child section without its required parent | `JIKU_ORPHAN_CASE`, `JIKU_ORPHAN_HEADER`, `JIKU_ORPHAN_ALERT`, `JIKU_ORPHAN_REPORT_FIELD`, `JIKU_ORPHAN_MOCK_ACTION`, `JIKU_ORPHAN_JOB_STEP`, `JIKU_ORPHAN_ENV_NODE`, `JIKU_ORPHAN_ENV_CONN`, `JIKU_ORPHAN_STATE`, `JIKU_ORPHAN_INDEX`, `JIKU_ORPHAN_FK` |
| Invalid edge source, destination, or event | `JIKU_STATE_EDGE_FROM`, `JIKU_STATE_EDGE_TO`, `JIKU_STATE_EDGE_EVENT`, `JIKU_SCREEN_EDGE_FROM`, `JIKU_SCREEN_EDGE_TO`, `JIKU_JOB_TRIGGER_FROM`, `JIKU_JOB_TRIGGER_TO`, `JIKU_ARCH_EDGE`, `JIKU_SWIMLANE_EDGE`, `JIKU_DATAFLOW_EDGE`, `JIKU_DATA_MODEL_RELATION_EDGE` |
| Tables written as properties, missing, duplicate, or mismatched pipe headers or separators, disallowed attributes and malformed arrows | `JIKU_TABLE_PIPE_ARROW`, `JIKU_TABLE_PIPE_ATTRS`, `JIKU_TABLE_PROPERTY`, `JIKU_TABLE_DUPLICATE_SEP`, `JIKU_TABLE_MISSING_HEADER`, `JIKU_TABLE_HEADER_ROWS`, `JIKU_TABLE_SEP_MISMATCH`, `JIKU_TABLE_MISSING_SEP`, `JIKU_DECISION_PIPE_ARROW`, `JIKU_DECISION_PROPERTY`, `JIKU_DECISION_DUPLICATE_SEP`, `JIKU_DECISION_MISSING_HEADER`, `JIKU_DECISION_HEADER_ROWS`, `JIKU_DECISION_HEADER_ATTRS`, `JIKU_DECISION_SEP_MISMATCH`, `JIKU_DECISION_MISSING_SEP`, `JIKU_DATA_MODEL_COLUMNS_PROPERTY`, `JIKU_DATA_MODEL_COLUMNS_TABLE` |

### Invisible characters

The parser removes only one BOM at the start of a file. Invisible characters within string values survive parsing. To discuss them in a specification, write a code point such as `U+FEFF` or a textual escape. The nonblocking `invisible_character` lint examines every string value in every block, including titles, cells, and structured fields.

| Character | Code points |
| --- | --- |
| Embedded BOM | U+FEFF |
| Zero-width space | U+200B |
| Word joiner | U+2060 |
| Soft hyphen | U+00AD |
| Bidirectional controls | U+202A–U+202E and U+2066–U+2069 |

Group findings by field and code point. Each warning includes `blockId`, `codePoint`, `path` (e.g. `rows[0][1]`), zero-based first `index`, and occurrence `count`. Exclude ZWJ (U+200D) and ZWNJ (U+200C), which appear in writing systems and emoji. [All ten lint rules](lowering.en.md#6-design-lint-rules)
