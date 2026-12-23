---
name: jiku-spec-verification
description: Author, verify, format, diff, and export mathematically verifiable specifications in Jiku (.jiku files or Markdown ```jiku fenced blocks). Use whenever designing or editing state machines, decision tables, RBAC permission matrices, acceptance criteria, API contracts, or data models, or when running 0-Token formal verification (symbolic decision proofs, ROBDD/BFS temporal invariants, cross-block SoD/enum/guard proofs, CEGIS repairs, SHA-256 verification certificates, behavioral PR diffs) via the `jiku` CLI or `jiku mcp`.
---

# Jiku Spec Verification Skill

**AI writes. Machines verify. Humans decide.**

Keep the approved source and its expected results as a baseline. Propose the smallest rule change in Markdown or a `.jiku` file. Preserve stable IDs. Ask a human to resolve conflicting expectations. Never silently relax an invariant to make generated code pass.

```mermaid
flowchart LR
  WRITE["1. Write / Edit Spec<br/>.md ```jiku or .jiku"]
  VERIFY["2. Formal Verify<br/>jiku_verify / jiku verify"]
  FIX["3. Apply Minimal Fix<br/>CEGIS repair · deadlocks · invariants · subsumed · SoD"]
  DIFF["4. Review Behavior Diff<br/>jiku_diff / jiku diff"]
  OUT["5. Export & Certify<br/>SHA-256 cert · OpenAPI · SQL · Oracle"]
  WRITE --> VERIFY
  VERIFY -->|warnings or errors| FIX
  FIX --> VERIFY
  VERIFY -->|verified| DIFF
  DIFF --> OUT
```

## 1. Standard 6 Blocks

| Block | Pack | Purpose | 0-Token Formal Verification Checks |
| --- | --- | --- | --- |
| `[[state_transitions #id]]` | `core` | Single- or multi-axis state machine (`[axis]`, `[invariant]`, `[transitions]`) | Unreachable transitions, deadlocks, cycles without terminal, `forbid` / `precedence` / `eventually` / `irreversible` (ROBDD/BFS), cross-block `decision_ref` & `allowed_roles` |
| `[[decision_table #id]]` | `core` | Condition/outcome pipe table (`hit_policy`, `condition_domains.*`) | Symbolic cell partitioning, overlapping rule conflicts (`unique`/`any`), uncovered gaps, subsumed/dead rules (`first`) |
| `[[permission_matrix #id]]` | `core` | Role × action RBAC authorization matrix (`[role]`, `[action]`) | Cross-block separation-of-duties (`SoD`) & dead-transition proofs, privilege escalation/revocation PR diffs |
| `[[acceptance_criteria #id]]` | `core` | Executable `[scenario]` and `[case #id]` specifications (`ref = &SPEC#id`) | Cross-executes `[case]` inputs against referenced `decision_table` to catch stale tests |
| `[[api_operation #id]]` | `contracts` | HTTP API contract (`method`, `path`, `[request_body]`, `[response]`) | Validates JSON `example` payloads against JSON Schema; subtyping breaking-change diff (`anyOf`/`oneOf`/`const`/`pattern`); exports OpenAPI 3.1 |
| `[[data_model #id]]` | `contracts` | Physical (`[table]`, `[index]`, `[fk]`) or logical (`[entity]`, `[relations]`) schema | FK/PK/unique target checks, unused `[group]` lint, physical column `enum` + `ref` state coverage; exports PostgreSQL SQL DDL |

> Domain-specific blocks use the `x-` prefix (e.g. `[[x-screen #checkout]]`) and are preserved cleanly without breaking validation.

## 2. Authoring Rules & Common Pitfalls

| Rule | Correct | Avoid |
| --- | --- | --- |
| Document header | `[spec ORDER] "Order Spec"` + `version = 1` (optional in `.md` — auto-derived from frontmatter or filename) | Missing `version = 1` in standalone `.jiku` |
| Terminal states | `terminal = [shipped, cancelled]` (**singular** `terminal`) | `terminals = [...]` |
| State edge labels | `draft -> paid : "pay"` (inside `[transitions]` for `single` mode, or inside `[axis #id]` for `multi` mode) | Omitting `:` before the event label |
| Multi-axis guards | `confirmed -> shipped : "ship" { requires.axes.payment = [captured] }` | Unstructured prose guards |
| Forbidden invariants | `[invariant #no_unpaid_ship] "No unpaid ship"` + `forbid.axes.order = [shipped]` + `forbid.axes.payment = [unpaid]` | Describing invariants only in comments |
| Temporal invariants | `precedence.target.*` + `precedence.requires.*`, `eventually.from.*` + `eventually.target.*`, `irreversible.when.*` + `irreversible.forbid_after.*` | Adding an invalid `kind = ...` property inside `[invariant]` |
| Cross-block guards | `draft -> approved : "approve" { decision_ref = &ORDER#gate, decision_outcome = "approve", allowed_roles = [reviewer] }` | Unlinked role/decision rules only in prose |
| State-linked DB enum | `\| status \| "varchar(32)" \| false \| "Status" \| { enum = ["draft", "shipped"], ref = &ORDER#lifecycle.order }` | Hardcoding DB enums without `ref` to the state machine |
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
condition_domains.total = [< 50, >= 50]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "free" | >= 50 => "0" |
| "free" | < 50 => "5" |
```
````

## 4. MCP Tools (`jiku mcp`)

When connected to the built-in zero-dependency `jiku mcp` server (stdio JSON-RPC 2.0), prefer calling tools directly before finishing any spec edit:

| Tool | Required / Key Inputs | Purpose |
| --- | --- | --- |
| `jiku_lint` | `source` or `path` (`filename?`, `allow_tbd?`) | Run syntax, schema, and all 17 0-Token logic checks (returns JSON diagnostics & warnings) |
| `jiku_verify` | `source` or `path` (`filename?`, `allow_tbd?`, `include_repairs?`) | Run full formal verification (symbolic decision proofs, ROBDD/BFS temporal proofs, cross-block checks, CEGIS minimal repair hints, and SHA-256 certificate) |
| `jiku_diff` | `before` & `after` (or `before_path` & `after_path`) | Compute semantic & behavioral diff across state machines, decision tables, permissions, and API JSON Schemas |
| `jiku_format` | `source` or `path` (`filename?`) | Return canonically formatted `.jiku` or Markdown with formatted ` ```jiku ` fences |
| `jiku_export` | `source` or `path`, `target`: `"openapi" \| "sql" \| "oracle"`, `format?` | Export OpenAPI 3.1 (YAML/JSON), PostgreSQL SQL DDL, or executable test oracle JSON |
| `jiku_render_svg` | `source` or `path` (`filename?`) | Render standalone inline SVGs for `state_transitions` and `decision_table` blocks with violation/subsumed highlights |

## 5. CLI Fallback Commands

If MCP is not configured, run the Pure Rust `jiku` binary (or the installed Node CLI):

```sh
jiku verify --certificate cert.json docs/order-spec.md  # Formal verification & SHA-256 certificate
jiku lint docs/order-spec.md                            # 0-Token 17-rule logic verification
jiku fmt --check docs/order-spec.md                     # Canonical formatting check
jiku diff --git origin/main..HEAD docs/                 # Behavioral PR diff
jiku export openapi docs/order-spec.md                  # OpenAPI 3.1 export
jiku export sql docs/order-spec.md                      # PostgreSQL SQL DDL export
jiku export-cases docs/order-spec.md                    # Executable test oracle JSON
```

## 6. Verification Checklist Before Completing a Task

1. Run `jiku_verify` (or `jiku verify --certificate`) and `jiku_lint` on every edited `.jiku` / `.md` file; inspect CEGIS minimal repair suggestions (`include_repairs: true`) and resolve all errors and unintended logic warnings (`state_deadlock`, `state_invariant_violation`, `decision_table_conflict`, `decision_table_gap`, `decision_table_subsumed_rule`, `cross_block_unsatisfiable_guard`, `cross_block_sod_violation`, `cross_block_permission_dead_transition`, `cross_block_state_enum_mismatch`, `acceptance_case_mismatch`, `api_example_invalid`).
2. Run `jiku_format` (or `jiku fmt`) so canonical formatting diffs stay minimal in PRs.
3. Run `jiku_diff` (or `jiku diff`) on modified specs and summarize behavioral impacts (new/removed transitions, rule changes, permission escalations/revocations, API schema narrowing) in the PR or reply.
4. Include one changed input and an unaffected example when available. Name every skipped check, truncated search (`inconclusive` verdict), or incomparable table. A warning can accompany a successful exit.
5. Distinguish exported cases from executed tests. Report the functions actually exercised and any mismatches. Leave the business decision to the human reviewer.
