# AI Coding Agents & MCP Guide (`jiku mcp` + `SKILL.md`)

**AI writes. Machines verify. Humans decide.**

```mermaid
flowchart LR
  AGENT["AI Coding Agent<br/>Claude Code / Cursor / Codex"]
  SKILL["SKILL.md<br/>6-block syntax & rules"]
  MCP["jiku mcp (stdio)<br/>Pure Rust or Node/Bun"]
  ENG["0-Token Engine<br/>ROBDD · Symbolic · CEGIS · SHA-256"]
  PR["Verified Spec &<br/>Behavioral Diff"]
  SKILL -.->|guides authoring| AGENT
  AGENT -->|JSON-RPC 2.0| MCP
  MCP --> ENG
  ENG -->|diagnostics · certs · repairs · diff · SVG| AGENT
  AGENT --> PR
```

## 1. Built-in MCP Tools (`jiku mcp`)

`jiku mcp` speaks standard MCP JSON-RPC 2.0 over stdio (zero external SDK or network calls) in both the **Pure Rust native binary** and **`@jiku-lang/jiku`**, exposing the same 6 tools.

| Tool | Inputs | Output |
| --- | --- | --- |
| `jiku_lint` | `source` or `path`, `filename?`, `allow_tbd?` | Structured JSON (`valid`, `diagnostics`, `warnings`, `tbdItems`) covering all 0-Token checks |
| `jiku_verify` | `source` or `path`, `filename?`, `allow_tbd?`, `include_repairs?`, `mbt_trials?` | Unified formal verification summary (symbolic decision tables, ROBDD temporal invariants, cross-block checks), verified CEGIS repair hints, stateful MBT trace shrinking, and SHA-256 verification certificate |
| `jiku_diff` | `before` & `after` (or `before_path` & `after_path`) | Semantic & behavioral diff (state transitions, decision rules, permission escalations/revocations) . Read `structuredContent` for `before` and `after` validation, `diff`, in-scope completion (`complete`) and exclusions (`unchecked`) |
| `jiku_format` | `source` or `path`, `filename?` | Canonically formatted `.jiku` or Markdown with formatted ```` ```jiku ```` fences |
| `jiku_export` | `source` or `path`, `target`: `openapi \| sql \| oracle`, `format?` | OpenAPI 3.1 (YAML/JSON), PostgreSQL SQL DDL, or executable test oracle JSON |
| `jiku_render_svg` | `source` or `path`, `filename?` | Standalone zero-React inline SVG diagrams for `state_transitions` and `decision_table` with violation/subsumed/conflict highlights |

## 2. Configure Your MCP Client

### Option A: Pure Rust Native Binary (Recommended — Zero Node/Bun Runtime)

Install once (`curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh`), then add to your MCP config:

```json
{
  "mcpServers": {
    "jiku": {
      "command": "jiku",
      "args": ["mcp"]
    }
  }
}
```

### Option B · Node.js 22+ and npm

Install Jiku in the project root with npm. Use an absolute path if your MCP client starts in a different directory.

```sh
npm install -D @jiku-lang/jiku
```

```json
{
  "mcpServers": {
    "jiku": {
      "command": "node",
      "args": ["node_modules/@jiku-lang/jiku/dist/cli.js", "mcp"]
    }
  }
}
```

## 3. Install the Official Agent Skill (`SKILL.md`)

Find the bundled skill at `node_modules/@jiku-lang/jiku/skills/jiku-spec-verification/SKILL.md`. For older releases, use the repository link below.

Pair `jiku mcp` with [skills/jiku-spec-verification/SKILL.md](../skills/jiku-spec-verification/SKILL.md) to guide authors through all six blocks and the review steps below.

| Agent | Recommended Skill Path |
| --- | --- |
| Claude Code | `.claude/skills/jiku-spec-verification/SKILL.md` |
| Cursor | `.cursor/skills/jiku-spec-verification/SKILL.md` |
| Codex / Open Agents | `.agents/skills/jiku-spec-verification/SKILL.md` |
| Antigravity | `.gemini/skills/jiku-spec-verification/SKILL.md` |

## 4. Recommended Agent Workflow

| Owner | Action | Evidence for review |
| --- | --- | --- |
| AI | Keep an approved baseline and edit the requested rule | Intent and constraints that must remain true |
| Tools | Run `jiku_lint`, `jiku_diff` and connected implementation checks | Counterexamples, changed inputs and coverage gaps |
| Human | Review affected customers and forbidden outcomes | Approve, revise or defer |

Keep approved expectations independent of generated code. Exporting a test oracle leaves implementation verification pending until its cases run.

**Try this prompt** “Raise the free shipping threshold from $50 to $60. Compare a $55 order for each tier, including unchanged outcomes. Leave approval to me.”

### Generate regression tests from changes

`jiku_diff` accepts an optional `change_reason`. The response preserves this author-supplied context as `authorReason` without using it to decide impact. Each entry in `actions` provides evidence, a trace when available, a suggested fix and an approval flag.

| Generated Node.js case | Value returned by your `evaluate(input)` adapter |
| --- | --- |
| `decision` | Result rows for `inputs`, or `[]` when uncovered |
| `permission` | Access level for `role`, `action` and `resource`, or `null` if absent |
| `trace` | Whether replaying `steps` reaches the forbidden state. The expected value is `false` |

`jiku diff` preserves approved expectations. Incomplete comparisons and empty suites fail generation. Check API compatibility and other findings separately. The example adapter covers shipping. Connect your own function to check the implementation.

Findings without a generated test appear on stderr and as skipped tests. Use `--format test --require-all` to fail before writing a suite if any finding lacks a test. This covers reported findings, not the entire implementation.

In the Playground comparison view, choose **Download regression tests** to save `review.test.mjs` locally. The button is disabled for incomplete comparisons or changes with no executable examples.

```sh
npx jiku diff node_modules/@jiku-lang/jiku/examples/review/approved/shipping.md node_modules/@jiku-lang/jiku/examples/review/proposed/shipping.md --format test -o review.test.mjs
JIKU_ADAPTER=./shipping.mjs node --test review.test.mjs
```

```js
// shipping.mjs
export function evaluate({ inputs }) {
  return [[inputs.tier === "pro" || Number(inputs.total) >= 50 ? "free" : "$5"]];
}
```

### Connect the suite to your implementation

Use the shipping suite generated above. Copy the templates out of `@jiku-lang/jiku` and replace `quote` with your own function.

| Adapter | Requires | Expected interface |
| --- | --- | --- |
| TypeScript | Node.js 22.18 or later | `shipping.mts` returns decision rows as nested arrays |
| Python | `python3` | `shipping.py` reads one case from stdin and returns the actual result as JSON |
| HTTP | An explicit test endpoint | Accept `POST` with ${"tier":"free","total":55}` and return ${"fee":"free"}` |

The HTTP adapter sends inputs to the chosen URL. Use a test service and data that you can share with it. Redirects, error responses and requests exceeding five seconds fail the test.

```sh
cp -R node_modules/@jiku-lang/jiku/examples/review/adapters ./jiku-adapters
JIKU_ADAPTER=./jiku-adapters/shipping.mts node --test review.test.mjs
JIKU_ADAPTER=./jiku-adapters/python.mjs node --test review.test.mjs
JIKU_QUOTE_URL=http://127.0.0.1:8080/quote JIKU_ADAPTER=./jiku-adapters/http.mjs node --test review.test.mjs
```
