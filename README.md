[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="170">
  </picture>
</p>

<p align="center"><strong>Jiku — The Specification Language for the AI Era</strong></p>

# See what changes. Catch what breaks.

Review an AI-generated change with the people who own the rule. See who pays more or which sequence allows an unpaid shipment. Start with one rule in your existing Markdown.

**AI writes. Machines verify. Humans decide.**

<p align="center">
  <a href="https://jiku-lang.com/en/">Official Site & Playground</a> ·
  <a href="spec/grammar.en.md">Language specification</a> ·
  <a href="spec/layers.en.md">Layer architecture</a> ·
  <a href="spec/blocks.en.md">6 Standard blocks</a> ·
  <a href="spec/lowering.en.md">Lowering & lint</a> ·
  <a href="spec/semantics.en.md">Formal semantics</a> ·
  <a href="spec/references.en.md">References</a> ·
  <a href="spec/tooling.en.md">Tooling</a> ·
  <a href="spec/governance.en.md">Conformance</a> ·
  <a href="docs/ci-integration.en.md">CI & GitHub Action</a> ·
  <a href="native/README.en.md">Pure Rust & WASM</a>
</p>

## Review a shipping change

The [proposal](examples/review/proposed/shipping.md) raises the [approved](examples/review/approved/shipping.md) free shipping threshold from $50 to $60. Which customers start paying shipping?

| Customer | Order | Before | After |
| --- | --- | --- | --- |
| Free member | $55 | Free | **$5** |
| Pro member | $55 | Free | Free |

[Paste and compare two versions](https://jiku-lang.com/en/playground/?compare=shipping) · [Use an AI agent](docs/ai-agents.en.md) · [Review a PR](docs/ci-integration.en.md)

From a checkout with Bun installed, run the following to see representative inputs whose outcomes changed.

```sh
bun install --frozen-lockfile
bun src/cli.ts diff examples/review/approved/shipping.md examples/review/proposed/shipping.md --format markdown
```

| Principle | Review question | Mechanism |
| --- | --- | --- |
| **AI-Native** | Can we trace a proposed edit? | Markdown fences, stable IDs, one fact per line, canonical format |
| **Verifiable** | Can a forbidden state be reached? | Deterministic state exploration and decision checks without an LLM |
| **Reviewable** | Whose outcome changes? | Concrete inputs, permission changes and counterexample traces |
| **Executable** | Does the implementation agree? | Exported test cases and adapters for existing functions |

Checks cover the rules you model. Prose and unconnected code stay outside their scope. Review incomplete searches and incomparable inputs before approving the business decision.

### Read a change review

Run `jiku demo` to see the shipping change and a path to an unpaid shipment. Rust, Node.js and Bun expose the review in `jiku diff --format json`. The GitHub Action reports the same impact levels.

| `review.impact` | What to check |
| --- | --- |
| `breaking` | Lost coverage, revoked rights, new violations, lost API routes or responses, or newly required parameters |
| `impact` | A changed result or definition requiring human review |
| `incomplete` | Invalid inputs, changed columns, unresolved values or bounded searches |
| `unchanged` | No modeled change detected |

Check `review.complete` independently because a break and an incomplete check can coexist. The Action options `fail-on-breaking` and `require-comparable` are opt-in. These checks do not prove full API compatibility.

## Standard 6 Blocks + Pluggable Packs

| Pack | Blocks | What Jiku Verifies |
| --- | --- | --- |
| **`core`** (4 behavior blocks) | `state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria` | BFS model checking (`set_flags`, `sync`, `[invariant]`, deadlocks), interval decision-table conflict/gap detection (`<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b`), role×action diffs, cross-checked acceptance cases |
| **`contracts`** (2 contract blocks) | `api_operation`, `data_model` | Path placeholder parity, JSON Schema example checks, PK/FK/index integrity, OpenAPI & SQL DDL bidirectional sync + drift detection |
| **Extensions** | `x-<org>.<name>` / `JikuBlockPack` | Domain-specific custom blocks & packs registered via `@jiku-lang/jiku/plugin` without bloating core |

[Chart a table with `x-chart`](docs/charts.en.md) · [One table, three charts](examples/charts.jiku)

## Try in 1 Command

Pick the runtime you already have—no `git clone` required.

| Channel | Requirement | 1-Command Quick Start |
| --- | --- | --- |
| **Native Pure Rust CLI** | Linux / macOS (zero Node/Bun/Rust) | `curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh \| sh` |
| **[npm](https://www.npmjs.com/package/@jiku-lang/jiku)** | Node.js 22+ | `npm install -D @jiku-lang/jiku && npx jiku --version` |
| **VS Code** | VS Code 1.75+ (`code`) | `curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-vscode.vsix -o /tmp/jiku-vscode.vsix && code --install-extension /tmp/jiku-vscode.vsix` |
| **GitHub Action (PR Diff)** | GitHub Actions | `uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2` |
| **Browser Playground** | Browser only (WASM) | [jiku-lang.com/en/](https://jiku-lang.com/en/) |

> Windows binaries (`jiku-x86_64-pc-windows-msvc.zip`), standalone `jiku_wasm.wasm`, and `SHA256SUMS.txt` are published on [GitHub Releases](https://github.com/Accel-Hack/jiku/releases/latest).

### Commands for Node.js 22+ or Bun

| Goal | Command |
| --- | --- |
| Lint standalone `.jiku` & Markdown-embedded specs | `jiku lint docs/order-spec.md specs/` |
| Run formal verification & emit SHA-256 certificate | `jiku verify --certificate cert.json specs/` |
| Switch CLI output language (`en` default / `ja`) | `jiku lint --locale ja specs/` |
| Generate standalone zero-React visual diff HTML | `jiku diff --git main..HEAD --format html -o diff.html specs/` |
| Post PR behavioral diff via GitHub Action | `uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2` |
| Detect contract drift against OpenAPI / SQL DDL | `jiku drift --openapi openapi.json specs/` |
| Export deterministic JSON test oracles | `jiku export-cases specs/order.jiku` |

## Find a counterexample and check an implementation

[verify-quickstart.en.jiku](examples/verify-quickstart.en.jiku) combines a closed-domain decision table, a multi-axis state machine with `[invariant]`, and cross-checked acceptance cases (remove `requires.axes.payment = [captured]` to trigger the shortest counterexample trace).

```jiku
[spec VERIFY-QUICKSTART-EN] "Verifiable Order & Shipping Specification"
version = 1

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

Verify both `.jiku` and Markdown-embedded specs ([order-spec.md](examples/order-spec.md)) right after installing `jiku`:

```sh
curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
jiku lint examples/verify-quickstart.en.jiku examples/order-spec.md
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
      shipping: (input) =>
        input.Tier === "pro" || input["Order Total"] === ">= $50" ? ["Free"] : ["$5"],
    },
  }),
);
```

The [showcase](examples/jiku-showcase.jiku) shows all 6 standard block types plus `x-` extensions, [API-001.jiku](examples/spec-catalog/API-001.jiku) demonstrates a cross-linked catalog, [order-spec.md](examples/order-spec.md) shows Markdown-embedded Jiku, [spec/lowering.en.md](spec/lowering.en.md) describes how blocks map to JSON, and [spec/governance.en.md](spec/governance.en.md) defines compatibility.

## Packages & Entry Points

| Task | Package / Tool | Key APIs & Specs |
| --- | --- | --- |
| Parse, format, AST diff, Markdown bridge | `@jiku-lang/jiku/core`, `native/jiku-core` | `parseJikuCore`, `formatJikuCore`, `diffJikuAst`, `extractEmbeddedJiku` ([Grammar](spec/grammar.en.md) · [Conformance](spec/conformance/)) |
| Validate, format, 3-way merge, packs | `@jiku-lang/jiku`, `@jiku-lang/jiku/merge`, `@jiku-lang/jiku/plugin` | `validateSpecJiku`, `formatSpecJiku`, `createPackRegistry` ([JSON Schema](spec/document.schema.json)) |
| Formal verification, diffs, oracles, certificates | `@jiku-lang/jiku/logic`, `@jiku-lang/jiku/oracle` | `analyzeStateMachineSymbolic`, `verifyCrossBlock`, `suggestSpecRepairs`, `verifySpecCertificate`, `extractSpecTestOracle` ([Formal semantics](spec/semantics.en.md)) |
| Pure Rust engine & WASM | `native/jiku-engine`, `native/jiku-wasm` | Zero-QuickJS validation, BFS/ROBDD model checker, symbolic decision solver, SHA-256 certificates, SVG & C-ABI WASM ([Native README](native/README.en.md)) |
| Zero-React visual diff & SVG | `@jiku-lang/jiku/visual`, `@jiku-lang/jiku/diff-report` | `renderStateMachineSvg`, `renderDecisionTableSvg`, `renderVisualDiffHtml` |
| CLI, i18n, LSP & GitHub Action | `jiku` CLI (`--locale en\|ja`), `.github/actions/jiku-diff` | [Tooling](spec/tooling.en.md) · [CI Guide](docs/ci-integration.en.md) · [VS Code & Neovim](editors/README.en.md) |
| AI Coding Agents & MCP | `jiku mcp`, `skills/jiku-spec-verification/SKILL.md` | Zero-dependency stdio MCP (6 tools incl. `jiku_verify`) & portable agent skill ([AI Agents Guide](docs/ai-agents.en.md)) |

## Development

See [AGENTS.md](AGENTS.md) for documentation guidelines, [ARCHITECTURE.en.md](ARCHITECTURE.en.md) for implementation layers, [spec/layers.en.md](spec/layers.en.md) for the 4-layer contract, and [docs/layer-review-guide.en.md](docs/layer-review-guide.en.md) for PR reviews.

```sh
bun run typecheck
bun run build
bun run test
cargo test --workspace --manifest-path native/Cargo.toml
```
