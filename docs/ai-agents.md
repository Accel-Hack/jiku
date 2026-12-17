# AI Coding Agents & MCP Guide (`jiku mcp` + `SKILL.md`)

**AI writes. Machines verify. Humans decide.**

```mermaid
flowchart LR
  AGENT["AI Coding Agent<br/>Claude Code / Cursor / Codex"]
  SKILL["SKILL.md<br/>6-block syntax & rules"]
  MCP["jiku mcp (stdio)<br/>Pure Rust or Node/Bun"]
  ENG["0-Token Engine<br/>BFS · Intervals · Schema"]
  PR["Verified Spec &<br/>Behavioral Diff"]
  SKILL -.->|guides authoring| AGENT
  AGENT -->|JSON-RPC 2.0| MCP
  MCP --> ENG
  ENG -->|diagnostics · diff · SVG · exports| AGENT
  AGENT --> PR
```

## 1. Built-in MCP Tools (`jiku mcp`)

`jiku mcp` speaks standard MCP JSON-RPC 2.0 over stdio (zero external SDK or network calls) in both the **Pure Rust native binary** and **`@jiku-lang/jiku`**.

| Tool | Inputs | Output |
| --- | --- | --- |
| `jiku_lint` | `source` or `path`, `filename?`, `allow_tbd?` | Structured JSON (`valid`, `diagnostics`, `warnings`, `tbdItems`) covering all 0-Token checks |
| `jiku_diff` | `before` & `after` (or `before_path` & `after_path`) | Semantic & behavioral diff (state transitions, decision rules, permission escalations/revocations) . Read `structuredContent` for `before` and `after` validation, `diff`, in-scope completion (`complete`) and exclusions (`unchecked`) |
| `jiku_format` | `source` or `path`, `filename?` | Canonically formatted `.jiku` or Markdown with formatted ```` ```jiku ```` fences |
| `jiku_export` | `source` or `path`, `target`: `openapi \| sql \| oracle`, `format?` | OpenAPI 3.1 (YAML/JSON), PostgreSQL SQL DDL, or executable test oracle JSON |
| `jiku_render_svg` | `source` or `path`, `filename?` | Standalone zero-React inline SVG diagrams for `state_transitions` and `decision_table` |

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

### Option B · Node.js 22+ and the release package

Install the release in the project root. Use an absolute path if your MCP client starts in a different directory.

```sh
curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-lang-jiku.tgz -o /tmp/jiku.tgz
npm install -D /tmp/jiku.tgz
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
