# AI Coding Agents & MCP Guide (`jiku mcp` + `SKILL.md`)

Give Claude Code, Cursor, Codex, Antigravity, or any MCP-compatible agent a deterministic **0-Token verification loop** over `.jiku` and Markdown-embedded ```` ```jiku ```` specifications.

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
| `jiku_diff` | `before` & `after` (or `before_path` & `after_path`) | Semantic & behavioral diff (state transitions, decision rules, permission escalations/revocations) |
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

### Option B: Node.js 22+ / Bun (`npx`)

```json
{
  "mcpServers": {
    "jiku": {
      "command": "npx",
      "args": ["-y", "@jiku-lang/jiku", "mcp"]
    }
  }
}
```

## 3. Install the Official Agent Skill (`SKILL.md`)

Pair `jiku mcp` with [skills/jiku-spec-verification/SKILL.md](../skills/jiku-spec-verification/SKILL.md) so the agent writes valid 6-block Jiku syntax on the first pass and runs `jiku_lint` before finishing edits.

| Agent | Recommended Skill Path |
| --- | --- |
| Claude Code | `.claude/skills/jiku-spec-verification/SKILL.md` |
| Cursor | `.cursor/skills/jiku-spec-verification/SKILL.md` |
| Codex / Open Agents | `.agents/skills/jiku-spec-verification/SKILL.md` |
| Antigravity | `.gemini/skills/jiku-spec-verification/SKILL.md` |

## 4. Recommended Agent Workflow

1. **Author inside Markdown**: Embed ```` ```jiku ```` blocks directly in `docs/*.md` or PR design documents.
2. **Verify at 0 Tokens**: Call `jiku_lint` after every edit to catch deadlocks, forbidden invariants, decision-table conflicts/gaps, and stale acceptance cases deterministically.
3. **Format & Diff**: Run `jiku_format` for clean canonical diffs and `jiku_diff` to report exact behavioral impact in PR descriptions.
4. **Export Contracts**: Run `jiku_export` (`openapi`, `sql`, `oracle`) or `jiku_render_svg` for downstream code generation and review visuals.
