---
name: jiku-spec-verification
description: Author, verify, format, diff, and export mathematically verifiable specifications in Jiku (.jiku files or Markdown ```jiku fenced blocks). Use whenever designing or editing state machines, decision tables, RBAC permission matrices, acceptance criteria, API contracts, or data models, or when running 0-Token verification (deadlocks, forbidden invariants, decision-table conflicts/gaps, acceptance cross-execution, behavioral PR diffs) via the `jiku` CLI or `jiku mcp`.
---

# Jiku Spec Verification Skill

**AI writes. Machines verify. Humans decide.**

Keep the approved source and its expected results as a baseline. Propose the smallest rule change in Markdown or a `.jiku` file. Preserve stable IDs. Ask a human to resolve conflicting expectations. Never silently relax an invariant to make generated code pass.

```mermaid
flowchart LR
  WRITE["1. Write / Edit Spec<br/>.md ```jiku or .jiku"]
  LINT["2. Verify modeled rules<br/>jiku_lint / jiku lint"]
  FIX["3. Fix Findings<br/>deadlock · invariant · conflict · gap"]
  DIFF["4. Review Behavior Diff<br/>jiku_diff / jiku diff"]
  OUT["5. Export Contracts<br/>OpenAPI · SQL DDL · Test Oracle"]
  WRITE --> LINT
  LINT -->|warnings or errors| FIX
  FIX --> LINT
  LINT -->|clean| DIFF
  DIFF --> OUT
```

## 1. Standard 6 Blocks

| Block | Pack | Purpose | 0-Token Verification Checks |
| --- | --- | --- | --- |
| `[[state_transitions #id]]` | `core` | Single- or multi-axis state machine (`[axis]`, `[invariant]`, `[transitions]`) | Unreachable transitions, deadlocks, cycles without terminal, reachable `forbid` invariants (BFS) |
| `[[decision_table #id]]` | `core` | Condition/outcome pipe table (`hit_policy`, `condition_domains.*`) | Overlapping rule conflicts (`unique`/`any`), uncovered domain gaps, interval & wildcard overlap |
| `[[permission_matrix #id]]` | `core` | Role × action RBAC authorization matrix (`[role]`, `[action]`) | Privilege escalation & revocation behavioral diff across PRs |
| `[[acceptance_criteria #id]]` | `core` | Executable `[scenario]` and `[case #id]` specifications (`ref = &SPEC#id`) | Cross-executes `[case]` inputs against referenced `decision_table` to catch stale tests |
| `[[api_operation #id]]` | `contracts` | HTTP API contract (`method`, `path`, `[request_body]`, `[response]`) | Validates JSON `example` payloads against paired JSON Schema; exports OpenAPI 3.1 |
| `[[data_model #id]]` | `contracts` | Physical (`[table]`, `[index]`, `[fk]`) or logical (`[entity]`, `[relations]`) schema | FK/PK/unique target checks, unused `[group]` lint; exports PostgreSQL SQL DDL |

> Domain-specific blocks use the `x-` prefix (e.g. `[[x-screen #checkout]]`) and are preserved cleanly without breaking validation.

## 2. Authoring Rules & Common Pitfalls

| Rule | Correct | Avoid |
| --- | --- | --- |
| Document header | `[spec ORDER] "Order Spec"` + `version = 1` (optional in `.md` — auto-derived from frontmatter or filename) | Missing `version = 1` in standalone `.jiku` |
| Terminal states | `terminal = [shipped, cancelled]` (**singular** `terminal`) | `terminals = [...]` |
| State edge labels | `draft -> paid : "pay"` (inside `[transitions]` for `single` mode, or inside `[axis #id]` for `multi` mode) | Omitting `:` before the event label |
| Multi-axis guards | `confirmed -> shipped : "ship" { requires.axes.payment = [captured] }` | Unstructured prose guards |
| Forbidden invariants | `[invariant #no_unpaid_ship] "No unpaid ship"` + `forbid.axes.order = [shipped]` + `forbid.axes.payment = [unpaid]` | Describing invariants only in comments |
| Decision table completeness | `hit_policy = unique` + `condition_domains."tier" = ["pro", "free"]` | Omitting `condition_domains.*` when gap detection is expected |
| Cross-references | `ref = &ORDER#shipping` or `spec://ORDER#shipping` | Broken `#id` anchors (caught by `JIKU_REF_NOT_FOUND`) |
| Unresolved items | Use explicit `?` or `?"confirm SLA with PM"` | Leaving `"TBD"` strings invisible to `jiku tbd --strict` |

## 3. Markdown-Embedded Pattern (Recommended for Existing Repos)

Embed ` ```jiku ` directly inside existing `README.md`, `docs/*.md`, or PR design docs — prose stays untouched while every fenced block is parsed, linted, formatted, and diffed:

````markdown
---
spec_key: ORDER
---

# Order Specification

```jiku
[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= 50", "< 50"]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "free" | ">= 50" => "0" |
| "free" | "< 50" => "5" |
```
````

## 4. MCP Tools (`jiku mcp`)

When connected to the built-in zero-dependency `jiku mcp` server (stdio JSON-RPC 2.0), prefer calling tools directly before finishing any spec edit:

| Tool | Required / Key Inputs | Purpose |
| --- | --- | --- |
| `jiku_lint` | `source` or `path` (`filename?`, `allow_tbd?`) | Run syntax, schema, and all 0-Token logic checks (returns JSON diagnostics & warnings) |
| `jiku_verify` | `source` or `path` (`filename?`, `allow_tbd?`, `include_repairs?`) | Run full formal verification (symbolic decision proofs, ROBDD/BFS temporal proofs, cross-block checks, and CEGIS minimal repair hints) |
| `jiku_diff` | `before` & `after` (or `before_path` & `after_path`) | Compute semantic & behavioral diff across state machines, decision tables, and permissions |
| `jiku_format` | `source` or `path` (`filename?`) | Return canonically formatted `.jiku` or Markdown with formatted ` ```jiku ` fences |
| `jiku_export` | `source` or `path`, `target`: `"openapi" \| "sql" \| "oracle"`, `format?` | Export OpenAPI 3.1 (YAML/JSON), PostgreSQL SQL DDL, or executable test oracle JSON |
| `jiku_render_svg` | `source` or `path` (`filename?`) | Render standalone inline SVGs for `state_transitions` and `decision_table` blocks |

## 5. CLI Fallback Commands

If MCP is not configured, run the Pure Rust `jiku` binary (or the installed Node CLI):

```sh
jiku lint docs/order-spec.md                      # 0-Token logic verification
jiku fmt --check docs/order-spec.md               # Canonical formatting check
jiku diff --git origin/main..HEAD docs/           # Behavioral PR diff
jiku export openapi docs/order-spec.md   # OpenAPI 3.1 export
jiku export sql docs/order-spec.md       # PostgreSQL SQL DDL export
jiku export-cases docs/order-spec.md    # Executable test oracle JSON
```

## 6. Verification Checklist Before Completing a Task

1. Run `jiku_lint` (or `jiku lint`) on every edited `.jiku` / `.md` file and resolve all errors and unintended logic warnings (`state_deadlock`, `state_invariant_violation`, `decision_table_conflict`, `decision_table_gap`, `acceptance_case_mismatch`, `api_example_invalid`).
2. Run `jiku_format` (or `jiku fmt`) so canonical formatting diffs stay minimal in PRs.
3. Run `jiku_diff` (or `jiku diff`) on modified specs and summarize behavioral impacts (new/removed transitions, rule changes, permission escalations/revocations) in the PR or reply.
4. Include one changed input and an unaffected example when available. Name every skipped check, truncated search or incomparable table. A warning can accompany a successful exit.
5. Distinguish exported cases from executed tests. Report the functions actually exercised and any mismatches. Leave the business decision to the human reviewer.
