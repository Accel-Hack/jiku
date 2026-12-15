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

## Why Jiku in the LLM era?

Now that models can generate pages of Markdown and thousands of lines of code in seconds, the bottleneck is no longer writing text—it is **verifying logic deterministically, reviewing behavioral impact without squinting at raw syntax diffs, and letting multiple people and AI agents edit the same specification concurrently without merge conflicts**.

Asking an LLM to "check this Markdown for contradictions" is probabilistic, burns tokens, and silently misses edge cases. Rather than asking humans to hand-author a brand-new markup language, Jiku acts as a **verifiable intermediate representation (Spec IR)** between natural language, existing contracts (Markdown, OpenAPI, SQL DDL, code), and deterministic tooling:

- **0-token deterministic verification & counterexample replay.** Without embedding a Turing-complete expression language, Jiku runs BFS model checking on single- and multi-axis state machines (catching deadlocks, unreachable transitions, and forbidden `[invariant #id]` violations with shortest counterexample traces), detects decision-table conflicts (`unique`/`any`) and closed-domain coverage gaps, cross-checks acceptance cases, and replays extracted test oracles directly against live code. [Design rationale](spec/rationale.en.md)
- **Easy to render for humans—including visual diffs.** Humans rarely want to read raw text diffs line-by-line. `jiku diff --format html -o diff.html` renders highlighted SVG state-transition diffs (added/removed edges, deadlock and invariant deltas), concrete affected-input tables, and Role × Action permission diff matrices as a self-contained offline HTML report—alongside `jiku diff --format markdown` for PR comments and interactive HTML specs with What-If simulators and counterexample step replay.
- **Easy for AI to author and conflict-free for teams to merge.** Zero-indent framing, one-fact-per-line canonical formatting, one notation per meaning, immutable `#id` anchors, and element-level 3-way merge make it effortless for AI agents to generate accurately and safe for multiple engineers and agents to edit concurrently without whitespace merge conflicts or broken cross-links.
- **Bidirectional bridge with Markdown, OpenAPI, SQL DDL, and code.** No big-bang rewrite required. Embed ```` ```jiku ```` blocks for fragile rules inside existing Markdown files and lift them with `jiku import`; export deterministic OpenAPI 3.1, SQL DDL, and test oracles; and catch contract drift via `jiku drift` and `code://` line-range verification.

### Adopt incrementally from existing Markdown

Keep writing prose in standard Markdown and drop ```` ```jiku ```` blocks only around state machines, decision tables, or permission rules. `jiku import` lifts embedded Jiku blocks into first-class verified blocks alongside your Markdown sections:

```sh
bun x jiku import docs/order-spec.md -o specs/ORDER.jiku             # lift embedded ```jiku blocks from Markdown
bun x jiku lint --check-code-refs specs/                              # 0-token model check, decision-table & code:// check
bun x jiku diff --git main..HEAD --format html -o diff.html specs/    # standalone visual HTML diff (SVG + tables + matrices)
bun x jiku diff --git main..HEAD --format markdown specs/             # PR-ready behavioral diff Markdown with concrete examples
bun x jiku drift --openapi openapi.json specs/                        # detect drift against OpenAPI / SQL DDL
```

### How Jiku fits alongside standard formats

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-formats-mobile.en.png">
  <img src="assets/readme-formats.en.png" width="736" alt="Recording a resubmission rule">
</picture>

<details>
<summary>Roles, bridges, and format specifications</summary>

- **Markdown (Narrative prose & rationale)**<br>
  Best for explaining background and trade-offs, but business logic cannot be mechanically verified. In Jiku, Markdown blocks live side-by-side with formal blocks—and `jiku import` converts existing `.md` files (including embedded ```` ```jiku ```` fences) directly. [CommonMark specification](https://spec.commonmark.org/0.31.2/)
- **OpenAPI & SQL DDL (Runtime API & database contracts)**<br>
  Standard exchange formats consumed by code generators and databases. Jiku imports and exports both and detects contract drift with `jiku drift`.
- **JSON / YAML / TOML (Data exchange & config)**<br>
  Indentation-sensitive merges and implicit coercion (YAML), missing `null` and single-line inline tables (TOML), or lack of comments (JSON) create friction when teams and AI agents edit specifications concurrently. Every Jiku page lowers losslessly to schema-validated JSON at Layer 2. [JSON](https://www.rfc-editor.org/rfc/rfc8259) · [YAML](https://yaml.org/spec/1.2.2/) · [TOML](https://toml.io/en/v1.1.0)
- **Jiku (Verifiable Spec IR)**<br>
  Bridges prose and verifiable contracts—delivering conflict-free concurrent editing, 0-token model checking, concrete behavioral diffs, executable test oracles, and interactive HTML review views from one source. [Block reference](spec/blocks.en.md)

</details>

[Jiku source](examples/readme-tables.en.jiku)

## Installation

```sh
bun add github:Accel-Hack/jiku
```

To pin a revision, use `github:Accel-Hack/jiku#<commit-sha>`.

## Try in 30 seconds: 0-token verification, test oracles & interactive HTML

[verify-quickstart.en.jiku](examples/verify-quickstart.en.jiku) combines Markdown rationale, a closed-domain decision table, a multi-axis state machine with a forbidden-state `[invariant]`, and cross-checked acceptance cases. Remove `requires.axes.payment = [captured]` from `confirmed -> shipped` and the model checker immediately catches the shortest counterexample trace for shipping an unpaid order.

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

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-packages-mobile.en.png">
  <img src="assets/readme-packages.en.png" width="736" alt="Package entry points by task">
</picture>

<details>
<summary>Package names, APIs, and editor setup</summary>

- **Parse, format, or compare syntax trees**<br>
  `parseJikuCore`, `formatJikuCore`, and `diffJikuAst` from `@jiku-lang/jiku/core`, plus the zero-dependency pure Rust crate `native/jiku-core`. [Grammar](spec/grammar.en.md) · [Conformance fixtures](spec/conformance/)
- **Validate a page, write it back, or 3-way merge concurrent edits**<br>
  `validateSpecJiku` and `formatSpecJiku` from `@jiku-lang/jiku/spec-blocks`, and element-level 3-way merge utilities from `@jiku-lang/jiku/merge`. [JSON Schema](spec/document.schema.json)
- **Run declarative logic checks, behavioral diffs, and test oracles**<br>
  `analyzeStateMachine`, `detectDecisionTableConflicts`, `diffSpecBehavior`, and `extractSpecTestOracle` from `@jiku-lang/jiku/logic`, plus `@jiku-lang/jiku/tools/oracle-runner`.
- **Bridge Markdown, OpenAPI 3.1, SQL DDL, and `code://` references**<br>
  `@jiku-lang/jiku/importers` (with embedded ```` ```jiku ```` extraction), `@jiku-lang/jiku/exporters`, `@jiku-lang/jiku/tools/drift`, and `@jiku-lang/jiku/tools/code-refs`.
- **Display interactive verified pages in React**<br>
  Pass the page and resolvers to `DocumentView` from `@jiku-lang/jiku/renderer` (includes model-check summaries, counterexample step replay, What-If simulators, and conflict inspectors).
- **Unified CLI, LSP, and editor setup**<br>
  `jiku lint` / `fmt` / `diff` / `tbd` / `import` / `export` / `drift` / `export-cases` / `build` / `playground` / `lsp`. [Tooling](spec/tooling.en.md) · [Standalone Rust linter](native/README.en.md) · [VS Code & Neovim](editors/README.en.md)

</details>

[Jiku source](examples/readme-tables.en.jiku)

## Development

Install dependencies at the repository root, then run the type checker and tests. See [ARCHITECTURE.en.md](ARCHITECTURE.en.md) for the implementation layers, [spec/layers.en.md](spec/layers.en.md) for the normative 4-layer contract, and [docs/layer-review-guide.en.md](docs/layer-review-guide.en.md) for the PR review guide.

```sh
bun run typecheck
bun run test
```
