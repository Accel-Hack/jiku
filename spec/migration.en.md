# Jiku v1.0 migration guide

[English](migration.en.md) · [日本語](migration.jp.md)

This guide shows how to rewrite `.jiku` files written in the notations accepted before the v1.0 public release into v1.0 notation. It is entirely informative. The authoritative list of removed notations is [conformance, one notation](governance.en.md#one-notation). See also the [CHANGELOG](CHANGELOG.en.md).

## 1. Scope

v1.0 does not accept alternative notations for the same meaning ([rationale section 2.4](rationale.en.md#24-alternative-notations-for-the-same-meaning)). Files in old notation fail validation, so the formatter cannot rewrite them. Rewrite them by hand following the sections below, then run `fmt` to reach canonical form.

## 2. Header

| Old notation | v1.0 | Diagnostic after removal |
| --- | --- | --- |
| `[spec #REV-001] "Title"` | `[spec REV-001] "Title"` | `JIKU_PARSE_SPEC_KEY` |

## 3. Tables (`table`)

The old notation wrote columns and rows as arrays. v1.0 uses only pipe tables.

```jiku
// Old notation (v1.0 gives JIKU_TABLE_PROPERTY)
[[table #roles]] "Roles"
columns = ["Role", "Description"]
rows = [
  ["Admin", "Can do everything"],
]
```

```jiku
// Old notation (v1.0 gives JIKU_PARSE_STATEMENT / JIKU_UNKNOWN_SECTION)
[[table #roles]] "Roles"
columns = ["Role", "Description"]

[rows]
row ["Admin", "Can do everything"]
```

```jiku
// v1.0
[[table #roles]] "Roles"
| "Role" | "Description" |
| --- | --- |
| "Admin" | "Can do everything" |
```

- The first pipe row holds the column headings, the second is the separator row (`---` per column), and the rest are data rows.
- Cells hold strict values. Quote strings with `"..."`; `|` and `//` inside a cell need no escaping.

## 4. Decision tables (`decision_table`)

```jiku
// Old notation (v1.0 gives JIKU_DECISION_PROPERTY / JIKU_PARSE_TRAILING_TOKENS)
[[decision_table #discount]] "Discount"
hit_policy = first
conditions = ["Member", "Amount"]
outcome_columns = ["Rate"]

[rules]
["gold", ">= 10000"] => ["10%"]
["*", "*"] => ["0%"]
```

```jiku
// v1.0
[[decision_table #discount]] "Discount"
hit_policy = first
| "Member" | "Amount" => "Rate" |
| --- | --- => --- |
| "gold" | ">= 10000" => "10%" |
| "*" | "*" => "0%" |
```

- Columns left of `=>` are conditions; columns right of it are outcomes. Row order expresses the priority of `hit_policy = first`, so keep the order of the old `rule` lines.
- For a decision table without `outcome_columns`, write the heading row as `| "Member" | "Amount" => |` and the separator row as `| --- | --- => --- |`.

## 5. Section names

| Block | Old notation | v1.0 |
| --- | --- | --- |
| `links` | `[item]` | `[link]` |
| `open_questions` | `[item]` | `[question]` |
| `glossary_items` | `[item]` | `[term]` |
| `config_definitions` | `[item]` | `[config]` |
| `requirements` | `[item]` | `[req]` |
| `api_operation` | `[parameter]` | `[param]` |
| `architecture` | `[environment]` | `[env]` |

A section with an old name gives `JIKU_UNKNOWN_SECTION`. IDs, keys, titles, and bodies stay as they are.

## 6. Removed single-block statements

Layer 1 in v1.0 keeps only generic primitives: properties (`key = value`), edges (`->` / `--`), and pipe tables (`| ... |`). The eight single-block statements (`perm`, `crud`, `state`, `journey`, `col`, `index`, `fk`, and cardinality `--`) and the `pk` alias were removed.

```jiku
// Old notation (v1.0 gives JIKU_PARSE_STATEMENT)
[[permission_matrix #perm]] "Permissions"
[role #admin] "Admin"
[action] "Approve"
perm admin = allow
```

```jiku
// v1.0
[[permission_matrix #perm]] "Permissions"
[role #admin] "Admin"
[action] "Approve"
permissions.admin = allow
```

```jiku
// Old notation (v1.0 gives JIKU_PARSE_STATEMENT)
[[crud_matrix #crud]] "CRUD"
[resource #orders] "Orders"
[function #create] "Create"
crud orders : C
```

```jiku
// v1.0
[[crud_matrix #crud]] "CRUD"
[resource #orders] "Orders"
[function #create] "Create"
access.orders = C
```

```jiku
// Old notation (v1.0 gives JIKU_PARSE_STATEMENT)
[[state_transitions #wf]] "States"
state draft "Draft"
draft -> done : "Done"
```

```jiku
// v1.0
[[state_transitions #wf]] "States"
draft -> done : "Done"

[state #draft] "Draft"
```

```jiku
// Old notation (v1.0 gives JIKU_UNKNOWN_SECTION / JIKU_PARSE_EDGE_ARROW)
[[screen_flow #sf]] "Screens"
[screen #a] "A"
[screen #b] "B"
[transitions]
a -> b : "Next"
[journeys]
journey #main "Main" : a -> b
```

```jiku
// v1.0
[[screen_flow #sf]] "Screens"
[screen #a] "A"
[screen #b] "B"
[transitions]
a -> b : "Next"

[journey #main] "Main" { steps = [a, b] }
```

```jiku
// Old notation (v1.0 gives JIKU_LEX_UNEXPECTED_CHAR / JIKU_PARSE_STATEMENT)
[[data_model #db]] "Physical ER"
[table #orders]
pk = [id]
col id : uuid! "Order ID"
index ix_id (id)
```

```jiku
// v1.0
[[data_model #db]] "Physical ER"
[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Order ID" |

[index #ix_id] { columns = [id] }
```

```jiku
// Old notation (v1.0 gives JIKU_PARSE_EDGE_ARROW)
[[data_model #er]] "Logical ER"
mode = logical
[entity #a] "A"
[entity #b] "B"
[relations]
a (1) -- (0..*) b : "owns"
```

```jiku
// v1.0
[[data_model #er]] "Logical ER"
mode = logical
[entity #a] "A"
[entity #b] "B"
[relations]
a -- b : "owns" { from_count = "1", to_count = "0..*" }
```

## 7. Comments

The old formatter removed `//` comments. The v1.0 formatter keeps them ([grammar section 3.5](grammar.en.md#35-canonical-formatting-rules) rule 8). No rewrite is needed, but `fmt --check` may report files with comments as differing from canonical form, so run `fmt` once.

## 8. Verification steps

1. Check the target directory with the checking tool and list files that report the diagnostic codes in the tables above ([tooling section 6](tooling.en.md#6-checking-lint)).
2. Rewrite them following each section.
3. Run `fmt` to reach canonical form and confirm that `fmt --check` returns exit status `0`.
4. Files in old notation cannot be parsed by v1.0, so semantic diff is not available. Compare HTML output from a display tool with the version before rewriting, and confirm that row order (especially in decision tables and physical column tables) and values are preserved.
