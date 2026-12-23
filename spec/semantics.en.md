# Jiku Formal Semantics and Verification Certificates

[English](semantics.en.md) · [日本語](semantics.jp.md)

This specification defines the **deterministic, non-Turing-complete formal semantics** of Jiku's declarative blocks and the tamper-evident **SHA-256 Verification Certificate** format. Layer 1 core syntax (4 generic primitives) remains frozen with zero external solver binaries and zero expression language ([rationale](./rationale.en.md), [4-layer architecture](./layers.en.md)).

```mermaid
flowchart LR
  SRC["Jiku / Markdown Spec"]
  L1["Layer 1 Parser<br/>Canonical AST"]
  L3["Layer 3 Lowering<br/>Closed Block Schema"]
  DT["Decision Table Partition Solver<br/>Conflict / Gap / Subsumed / Equiv"]
  SM["State Machine Model Checker<br/>Explicit BFS / Pure Rust ROBDD"]
  XB["Cross-Block Verifier<br/>Guards / Roles / SoD / Enums"]
  CERT["SHA-256 Verification Certificate<br/>verified / failed / incomplete"]
  SRC --> L1
  L1 --> L3
  L3 --> DT
  L3 --> SM
  L3 --> XB
  DT --> CERT
  SM --> CERT
  XB --> CERT
```

| Domain | Mathematical Model | Verified Properties | On Budget Exhaustion |
| --- | --- | --- | --- |
| `decision_table` | Finite elementary partition product & symbolic set algebra | Conflicts, gaps, subsumed/dead rules, equivalence, symbolic diff regions | `truncated = true` (`incomplete`) |
| `state_transitions` | Finite labeled transition system (LTS) & ROBDD | `forbid`, `precedence`, `eventually`, `irreversible`, deadlocks | `truncated = true` (`incomplete`) |
| Cross-block links | Transitions × decision tables × permissions × physical column `ref` | Unsatisfiable guards, permission-dead edges, SoD violations, column enum drift | Unresolved link fails or stays unchecked |
| API contract subtyping | Conservative 3-valued JSON Schema subset check | Sound detection of breaking schema changes | `incomplete` (sound fallback) |
| Verification certificate | FIPS 180-4 SHA-256 over canonical JSON | Deterministic tamper-evident attestation of source, solver, and verdict | No timestamps or non-deterministic fields |

## 1. Scope and Design Principles

Formal verification provides the deterministic machine-checking layer of the **"AI writes, machines verify, humans decide"** workflow. Every verification pass executes deterministically with zero LLM tokens and guaranteed termination.

- **R-1** (**MUST**) Formal verification MUST remain confined to Layer 3 (catalog) and Layer 4 (tooling) and MUST NOT add an expression language, variable bindings, recursion, or general loops to Layer 1 core syntax.
- **R-2** (**MUST**) Given the same specification input and options, native, WASM, and host implementations MUST return the same verdict (`verified`, `failed`, or `incomplete`).

| Principle | Normative Constraint | Purpose |
| --- | --- | --- |
| Guaranteed termination | Every check operates on finite partitions or explicit state/node budgets | Prevents CI, editor, and MCP hangs |
| Sound incompleteness | Budget exhaustion MUST surface `truncated = true` and `complete = false` | Never conflates unchecked space with a proof |
| Counterexample-first | Every detected violation produces a concrete input or shortest trace | Directly drives human review and executable tests |

## 2. Decision Table Symbolic Semantics

For each condition column $c_j$ of a `decision_table`, Jiku constructs a finite partition $P_j = \{r_{j,1}, \dots, r_{j,k_j}\}$ of pairwise-disjoint elementary regions from all literals, numeric intervals (`<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b`), multi-value lists, and declared `condition_domains`.

| Property / Operation | Formal Definition | Corresponding Lint Rule |
| --- | --- | --- |
| Rule satisfaction set $\llbracket R_i \rrbracket$ | Cartesian product $\prod_j \{r \in P_j \mid r \models R_{i,j}\}$ | — |
| Conflict | Under `unique`, $\llbracket R_i \rrbracket \cap \llbracket R_k \rrbracket \neq \emptyset$ (under `any`, only when outcomes differ) | `decision_table_conflict` |
| Gap | $\left(\prod_j P_j\right) \setminus \bigcup_i \llbracket R_i \rrbracket \neq \emptyset$ | `decision_table_gap` |
| Subsumed / dead rule | Under `first`, $\llbracket R_i \rrbracket \subseteq \bigcup_{k < i} \llbracket R_k \rrbracket$, or an unsatisfiable row ($\llbracket R_i \rrbracket = \emptyset$) | `decision_table_subsumed_rule` |
| Symbolic equivalence | Identical outcome sets on every elementary region tuple | Equivalence & diff APIs |

- **R-3** (**MUST**) Elementary region partitioning and set subtraction MUST be semantically exact regardless of cell syntax (literal, interval, multi-value list, or wildcard `*`). If the symbolic node budget is exceeded, implementations MUST set `truncated = true` and emit `decision_table_gap_truncated`.
- **R-4** (**MUST**) Under `hit_policy = first`, any rule completely covered by the union of earlier rules, and any rule whose contradictory numeric intervals yield an empty satisfaction set, MUST be reported as `decision_table_subsumed_rule`.

## 3. State-Machine Transition Systems and Temporal Invariants

A `state_transitions` block defines a finite labeled transition system $M = (S, s_0, \Sigma, \to, F)$, where each state $s \in S$ pairs active axis states (using implicit axis ID `main` in single-axis mode) with the set of active boolean flags.

```mermaid
flowchart LR
  S0["Initial State s0"]
  BFS["Explicit BFS<br/>Shortest Counterexample Traces"]
  ROBDD["Pure Rust ROBDD Reachability<br/>Exact Proofs Beyond 2,048 States"]
  INV["Temporal Invariant Checker<br/>forbid / precedence / eventually / irreversible"]
  S0 --> BFS
  BFS -->|Budget exceeded| ROBDD
  BFS --> INV
  ROBDD --> INV
```

| Invariant Kind | Semantics (CTL / LTL Equivalent) | Counterexample Form |
| --- | --- | --- |
| `forbid` | $AG(\neg \varphi)$: no reachable state satisfies forbidden predicate $\varphi$ | Shortest trace from $s_0$ to a state matching $\varphi$ |
| `precedence` | $\neg (\neg \text{requires} \; U \; \text{target})$: `requires` MUST occur before reaching `target` | Shortest trace reaching `target` without ever visiting `requires` |
| `eventually` | $AG(\text{from} \to EF(\text{target}))$: from every `from` state, `target` remains reachable | Trace reaching a trapped `from` state with no path to `target` |
| `irreversible` | $AG(\text{when} \to AG(\neg \text{forbid\_after}))$ (or $AG(\text{when})$ when `forbid_after` is omitted): once `when` is entered, it cannot regress | Trace entering `when` and subsequently transitioning into `forbid_after` (or leaving `when`) |

- **R-5** (**MUST**) The three temporal invariant kinds (`precedence`, `eventually`, `irreversible`) MUST be declarable inside `[invariant #id]` alongside `forbid`, and any violation MUST report `state_invariant_violation` with a concrete counterexample trace.
- **R-6** (**MUST**) When explicit BFS reaches its state limit (default 2,048 states), the verifier MUST automatically fall back to symbolic ROBDD fixed-point reachability to prove invariants exactly within the BDD node budget, reporting `truncated = true` (`state_space_truncated`) only when symbolic exploration also exceeds its budget.

## 4. Cross-Block Verification Semantics

Jiku formally verifies declarative links across standard blocks ([blocks](./blocks.en.md), [lowering & lint](./lowering.en.md)).

| Block Pair | Verified Property | Corresponding Lint Rule |
| --- | --- | --- |
| `state_transitions` × `decision_table` | Transition `decision_ref` / `decision_outcome` guard is satisfiable by the referenced table | `cross_block_unsatisfiable_guard` |
| `state_transitions` × `permission_matrix` | Intersection of `allowed_roles` and permitted roles in `permission_matrix` is non-empty | `cross_block_permission_dead_transition` |
| `state_transitions` × permissions (SoD) | No single role can violate Segregation of Duties or reach restricted transitions alone | `cross_block_sod_violation` |
| `data_model` × `state_transitions` | Physical column `ref` targeting a state axis covers all declared states in its enum values | `cross_block_state_enum_mismatch` |

- **R-7** (**MUST**) Cross-block inconsistencies (unsatisfiable guards, permission-dead transitions, Segregation of Duties violations, and physical column enum drift) MUST be reported deterministically in both single-document and multi-document verification.

## 5. API Contract Subtyping Semantics

JSON Schema subtyping $A \sqsubseteq B$ (whether every JSON value accepted by schema $A$ is also accepted by schema $B$) is defined over the 3-valued logic `{true, false, incomplete}`.

| Result | Meaning | Covered Constructs |
| --- | --- | --- |
| `true` | $A \sqsubseteq B$ is mathematically proved (non-breaking) | Boolean schemas, union `type` arrays, `const`, `enum`, numeric/string/array/object bounds, `additionalProperties`, `allOf` / `anyOf` / `oneOf` |
| `false` | Counterexample exists in $A \setminus B$ (breaking change) | Newly required properties, tightened bounds, removed types, narrower enum/length constraints |
| `incomplete` | Undecided or unsupported constraint; conservatively withheld | Modular arithmetic (`multipleOf`), unresolved external `$ref` |

- **R-8** (**MUST**) Contract subtyping MUST be **sound**: it MUST return `true` only when $A \sqsubseteq B$ is mathematically guaranteed, and MUST return `incomplete` rather than falsely claiming `true` for unsupported or undecidable constraints.

## 6. Verification Certificates and Completeness Contract

The `jiku verify` command and certificate APIs emit a tamper-evident JSON **Verification Certificate (v1)** capturing the deterministic proof result ([tooling](./tooling.en.md)).

| Field | Type | Meaning |
| --- | --- | --- |
| `certificate_version` | `integer` (`1`) | Certificate schema version |
| `jiku_version` | `string` | Jiku engine version that produced the proof |
| `spec_key` | `string?` | Target document `spec_key` (omitted when syntax fails before header parsing) |
| `source_sha256` | `string` (64 hex) | FIPS 180-4 SHA-256 digest of the raw UTF-8 specification source |
| `verdict` | `"verified" \| "failed" \| "incomplete"` | Overall verdict (`failed` on any error/violation; `incomplete` if clean yet truncated; `verified` only on complete proof) |
| `complete` | `boolean` | `true` iff `unchecked` is empty and no exploration was truncated |
| `valid` | `boolean` | `true` iff syntax, schema, and strict TBD checks passed |
| `solver` | `object` | Solver identifiers (`decision_engine`, `state_engine`, `cross_block_engine`) |
| `decision_tables` / `state_machines` | `array` | Per-block proof method (`symbolic_partition`, `explicit_bfs`, `symbolic_bdd`), domain/state counts, and proved invariants |
| `cross_block_findings` / `checked_*` | `integer` | Cross-block violation count and counts of verified guards, permissions, and enums |
| `unchecked` | `string[]` | Items left unverified due to truncation or invalid input |
| `certificate_sha256` | `string` (64 hex) | SHA-256 digest of the canonical JSON payload excluding `certificate_sha256` |

- **R-9** (**MUST**) The hashed payload of a verification certificate MUST NOT include non-deterministic fields such as wall-clock timestamps, hostnames, absolute filesystem paths, or random nonces. Given identical input bytes, `source_sha256` and `certificate_sha256` MUST match bit-for-bit across native, WASM, and OS runtimes.
- **R-10** (**MUST**) The `jiku verify` CLI subcommand MUST exit with status `0` if and only if every verified input yields `verdict = "verified"` (`complete = true`, `valid = true`, zero errors/warnings); MUST exit with status `1` on any `failed`, `incomplete`, or I/O error; and MUST exit with status `2` (writing nothing to stdout) on invalid CLI usage.
