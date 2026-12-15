[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="170">
  </picture>
</p>

<p align="center">Jiku is an open-source verifiable specification format (Spec IR) that pairs natural-language rationale with declarative business rules—delivering <strong>0-token deterministic verification, interactive review views, and conflict-free concurrent editing</strong> for teams and AI agents.</p>

<p align="center">
  <a href="https://jiku-lang.com/en/">Official Site & Playground</a> ·
  <a href="spec/grammar.en.md">Language specification</a> ·
  <a href="spec/layers.en.md">Layer architecture</a> ·
  <a href="spec/blocks.en.md">Writing blocks</a> ·
  <a href="spec/lowering.en.md">Lowering & catalog</a> ·
  <a href="spec/references.en.md">References</a> ·
  <a href="spec/tooling.en.md">Tooling</a> ·
  <a href="spec/i18n.en.md">Internationalization</a> ·
  <a href="spec/rationale.en.md">Design decisions</a> ·
  <a href="spec/CHANGELOG.en.md">Specification changelog</a> ·
  <a href="spec/migration.en.md">Migration guide</a> ·
  <a href="spec/governance.en.md">Conformance</a> ·
  <a href="docs/layer-review-guide.en.md">Review guide</a> ·
  <a href="examples/spec-catalog/README.en.md">Example catalog</a>
</p>

## Overview

Jiku is a verifiable specification intermediate representation (Spec IR) that connects natural-language prose and existing contracts (Markdown, OpenAPI, SQL, code) to **0-token deterministic verification** and **visual review output**.

```mermaid
flowchart LR
  IN1["Markdown<br/>(embedded jiku blocks)"] --> IR
  IN2["AI / Team Co-Editing<br/>(1-fact-per-line, 3-way merge)"] --> IR
  IN3["OpenAPI / SQL DDL"] --> IR
  IR["Jiku Spec IR (.jiku)<br/>40 blocks, immutable #id"]
  IR --> OUT1["0-Token Verification<br/>Deadlocks, conflicts, drift"]
  IR --> OUT2["Interactive HTML Spec<br/>Counterexample replay, What-If"]
  IR --> OUT3["Visual Diff HTML<br/>State SVG, inputs, permissions"]
  IR --> OUT4["Contracts & Tests<br/>OpenAPI, SQL, test oracles"]
```

## Four Design Pillars & Foundation

| Pillar | Problem Solved | How Jiku Delivers |
| --- | --- | --- |
| **Easy for AI to author** | LLM formatting drift & syntax errors | Zero-indent framing, 1-fact-per-line, one canonical syntax |
| **Safe for teams & multi-AI merges** | Whitespace conflicts & broken links on rename | Immutable `#id` anchors, element-level 3-way merge, canonical format |
| **Easy to render = easy for humans** | Fatigue from reading raw spec source | Renders state diagrams, What-If decision simulators, and counterexample replay |
| **Visual diff rendering** | Line diffs hide behavioral impact | `jiku diff --format html` highlights SVG state diffs, concrete inputs, and Role × Action matrices |
| **Foundation: 0-token verification** | Probabilistic LLM checks miss edge cases | BFS model checking, decision-table conflict/gap detection, `jiku drift`, test oracles |

See [Design decisions & non-goals](spec/rationale.en.md) for trade-offs and deliberate omissions.

### Common Commands (Incremental Adoption to CI)

| Goal | Command |
| --- | --- |
| Import existing Markdown (including embedded `jiku` fences) | `bun x jiku import docs/order-spec.md -o specs/ORDER.jiku` |
| Run 0-token checks (model checking, decision tables, `code://`) | `bun x jiku lint --check-code-refs specs/` |
| Generate standalone offline visual diff HTML | `bun x jiku diff --git main..HEAD --format html -o diff.html specs/` |
| Generate PR-ready behavioral diff Markdown | `bun x jiku diff --git main..HEAD --format markdown specs/` |
| Detect contract drift against OpenAPI / SQL DDL | `bun x jiku drift --openapi openapi.json specs/` |

### Role Alongside Existing Formats

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-formats-mobile.en.png">
  <img src="assets/readme-formats.en.png" width="736" alt="Recording a resubmission rule">
</picture>

| Format | Best For | Limitation for Specs | Bridge with Jiku |
| --- | --- | --- | --- |
| **Markdown** ([CommonMark](https://spec.commonmark.org/0.31.2/)) | Rationale, context, trade-offs | Cannot verify contradictions or gaps | Lives inside `markdown` blocks; lifted via `jiku import` |
| **OpenAPI / SQL** | Runtime API & DB contracts | Hard to unify state, rules, and roles | Bidirectional import/export + `jiku drift` |
| **JSON / YAML / TOML** ([JSON](https://www.rfc-editor.org/rfc/rfc8259) / [YAML](https://yaml.org/spec/1.2.2/) / [TOML](https://toml.io/en/v1.1.0)) | Config & machine exchange | Indent conflicts, missing comments, noisy diffs | Lossless Layer 2 lowering to JSON Schema-validated JSON |
| **Jiku** ([Block reference](spec/blocks.en.md)) | Prose + verifiable rules + visuals | Not a general-purpose programming language | Spec IR bridging existing formats, humans, and CI |

[Jiku source](examples/readme-tables.en.jiku)

## Installation

```sh
bun add github:Accel-Hack/jiku
```

Pin a revision with `github:Accel-Hack/jiku#<commit-sha>`.

## Try in 30 seconds: 0-token verification, test oracles & interactive HTML

[verify-quickstart.en.jiku](examples/verify-quickstart.en.jiku) combines rationale, a closed-domain decision table, a multi-axis state machine with `[invariant]`, and cross-checked acceptance cases (remove `requires.axes.payment = [captured]` to trigger the shortest counterexample trace).

```jiku
[spec VERIFY-QUICKSTART-EN] "Verifiable Order & Shipping Specification"
version = 1

[[markdown #background]] "Rationale"
body = """markdown
Keep human context in Markdown while encoding fragile business logic—shipping rules and cross-axis order/payment invariants—as declarative blocks that Jiku verifies in 0 tokens.
"""

[[decision_table #shipping]] "Shipping Fee Rules"
hit_policy = unique
condition_domains.Tier = ["pro", "free"]
condition_domains."Order Total" = [">= $50", "< $50"]
| "Tier" | "Order Total" => "Shipping" |
| --- | --- => --- |
| "pro" | "*" => "Free" |
| "free" | ">= $50" => "Free" |
| "free" | "< $50" => "$5" |

[[state_transitions #lifecycle]] "Order & Payment Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "Confirm order"
confirmed -> shipped : "Ship order" { requires.axes.payment = [captured] }

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "Capture payment" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "Never ship an unpaid order"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]

[[acceptance_criteria #ac]] "Acceptance Criteria (Cross-Checked)"

[scenario] "Shipping fee by tier and order total"
given = "Customer tier and order total are known"
when = "Shipping fee is evaluated"
then = "Outcome matches the shipping decision table"
ref = &VERIFY-QUICKSTART-EN#shipping

[case #AC-1]
input.Tier = "pro"
input."Order Total" = "< $50"
expected = "Free"

[case #AC-2]
input.Tier = "free"
input."Order Total" = "< $50"
expected = "$5"
```

With Bun 1.4.3, run the following commands to verify the spec, extract test oracles, and render an offline interactive HTML page with What-If simulators and counterexample replay (for a minimal flowchart example, see [hello-jiku.en.jiku](examples/hello-jiku.en.jiku)):

```sh
git clone https://github.com/Accel-Hack/jiku.git
cd jiku
bun install --frozen-lockfile
bun run jiku lint examples/verify-quickstart.en.jiku
bun run jiku export-cases examples/verify-quickstart.en.jiku
bun run jiku render examples/verify-quickstart.en.jiku verify-quickstart.html --show-source
```

## Verify specs and replay test oracles in TypeScript

```ts
import { extractSpecTestOracle } from "@jiku-lang/jiku/logic";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { assertSpecOraclePassed, runSpecOracleSuite } from "@jiku-lang/jiku/tools/oracle-runner";

const source = await Bun.file("examples/verify-quickstart.en.jiku").text();
const page = parseSpecJiku(source);
const oracle = extractSpecTestOracle(page);

assertSpecOraclePassed(
  runSpecOracleSuite(oracle, {
    decisionTables: {
      shipping: ([tier, amount]) => (tier === "pro" || amount === ">= $50" ? ["Free"] : ["$5"]),
    },
  }),
);
```

The [authoring catalog](examples/authoring-catalog.jiku) shows all 40 block types, [WF-001.jiku](examples/spec-catalog/WF-001.jiku) demonstrates a 12-document cross-linked catalog, [spec/lowering.en.md](spec/lowering.en.md) describes how blocks map to JSON, and [spec/governance.en.md](spec/governance.en.md) defines compatibility.

## Packages & Entry Points

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-packages-mobile.en.png">
  <img src="assets/readme-packages.en.png" width="736" alt="Package entry points by task">
</picture>

| Task | Package / Tool | Key APIs & Specs |
| --- | --- | --- |
| Parse, format, AST diff | `@jiku-lang/jiku/core`, `native/jiku-core` | `parseJikuCore`, `formatJikuCore`, `diffJikuAst` ([Grammar](spec/grammar.en.md) · [Conformance](spec/conformance/)) |
| Validate, format, 3-way merge | `@jiku-lang/jiku/spec-blocks`, `@jiku-lang/jiku/merge` | `validateSpecJiku`, `formatSpecJiku` ([JSON Schema](spec/document.schema.json)) |
| Logic verification, diffs, oracles | `@jiku-lang/jiku/logic`, `@jiku-lang/jiku/tools/oracle-runner` | `analyzeStateMachine`, `detectDecisionTableConflicts`, `diffSpecBehavior`, `extractSpecTestOracle` |
| Markdown / OpenAPI / SQL / Code bridge | `@jiku-lang/jiku/importers`, `exporters`, `tools/drift`, `tools/code-refs` | Bidirectional import/export, embedded `jiku` extraction, drift & line-range checks |
| Interactive HTML & visual diff views | `@jiku-lang/jiku/renderer`, `@jiku-lang/jiku/diff-report` | `DocumentView`, `SpecVisualDiffView`, `buildSpecDiffHtml` |
| CLI, LSP & editors | `jiku` CLI (`lint`/`fmt`/`diff`/`tbd`/`import`/`export`/`drift`/`build`/`lsp`) | [Tooling](spec/tooling.en.md) · [Rust linter](native/README.en.md) · [VS Code & Neovim](editors/README.en.md) |

[Jiku source](examples/readme-tables.en.jiku)

## Development

See [AGENTS.md](AGENTS.md) for documentation and authoring guidelines, [ARCHITECTURE.en.md](ARCHITECTURE.en.md) for implementation layers, [spec/layers.en.md](spec/layers.en.md) for the 4-layer contract, and [docs/layer-review-guide.en.md](docs/layer-review-guide.en.md) for the PR review guide.

```sh
bun run typecheck
bun run test
```
