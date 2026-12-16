# Jiku Spec Verification Skill (`skills/jiku-spec-verification`)

Portable Agent Skill + zero-dependency MCP setup for **Claude Code**, **Cursor**, **Codex**, **Antigravity**, and any MCP-compatible AI coding assistant.

## 1. Install the Skill

Copy `skills/jiku-spec-verification` into your agent's skills directory:

| Agent / Tool | Destination Path |
| --- | --- |
| Claude Code | `.claude/skills/jiku-spec-verification/SKILL.md` (or `~/.claude/skills/jiku-spec-verification/SKILL.md`) |
| Cursor | `.cursor/skills/jiku-spec-verification/SKILL.md` |
| Codex / Agents standard | `.agents/skills/jiku-spec-verification/SKILL.md` |
| Antigravity | `.gemini/skills/jiku-spec-verification/SKILL.md` |

## 2. Connect the Built-in MCP Server (`jiku mcp`)

Using the Pure Rust native binary (zero Node/Bun runtime required):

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

Or via `npx` (Node.js 22+ / Bun):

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

See [docs/ai-agents.md](../../docs/ai-agents.md) for the full tool reference and workflow guide.
