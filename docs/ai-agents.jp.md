# AI コーディングエージェント & MCP ガイド（`jiku mcp` + `SKILL.md`）

Claude Code・Cursor・Codex・Antigravity などの AI エージェントに、`.jiku` や Markdown 埋め込み ```` ```jiku ```` 仕様に対する **0 トークン決定的検証ループ**を組み込みます。

```mermaid
flowchart LR
  AGENT["AI コーディングエージェント<br/>Claude Code / Cursor / Codex"]
  SKILL["SKILL.md<br/>標準 6 ブロック規約"]
  MCP["jiku mcp (stdio)<br/>純 Rust / Node / Bun"]
  ENG["0 トークン検証エンジン<br/>BFS · 区間判定 · Schema"]
  PR["検証済み仕様 &<br/>行動差分レビュー"]
  SKILL -.->|記法ガイド| AGENT
  AGENT -->|JSON-RPC 2.0| MCP
  MCP --> ENG
  ENG -->|診断 · 差分 · SVG · 契約出力| AGENT
  AGENT --> PR
```

## 1. 内蔵 MCP ツール一覧（`jiku mcp`）

`jiku mcp` は外部 SDK やネットワーク通信を一切使わない標準 stdio JSON-RPC 2.0 サーバーです。**純 Rust ネイティブバイナリ**と **`@jiku-lang/jiku`** の両方で同じ 5 ツールを提供します。

| ツール名 | 主な引数 | 出力内容 |
| --- | --- | --- |
| `jiku_lint` | `source` または `path`, `filename?`, `allow_tbd?` | 構文・スキーマ・全 0 トークン論理検証の構造化 JSON（`valid`, `diagnostics`, `warnings`, `tbdItems`） |
| `jiku_diff` | `before` & `after`（または `before_path` & `after_path`） | 状態遷移・判定表・権限昇格／剥奪の意味・行動差分 JSON |
| `jiku_format` | `source` または `path`, `filename?` | 正規形に整形した `.jiku`、または本文を保持した Markdown |
| `jiku_export` | `source` または `path`, `target`: `openapi \| sql \| oracle`, `format?` | OpenAPI 3.1（YAML/JSON）・PostgreSQL SQL DDL・テストオラクル JSON |
| `jiku_render_svg` | `source` または `path`, `filename?` | `state_transitions` / `decision_table` の Zero-React スタンドアロン SVG 配列 |

## 2. MCP クライアントの設定

### 方法 A: 純 Rust ネイティブバイナリ（推奨・Node/Bun 不要）

1 コマンド導入（`curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh`）後、MCP 設定へ追加します。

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

### 方法 B: Node.js 22+ / Bun（`npx`）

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

## 3. 公式エージェントスキル（`SKILL.md`）の導入

[skills/jiku-spec-verification/SKILL.md](../skills/jiku-spec-verification/SKILL.md) を併用すると、エージェントが標準 6 ブロックを最初から正しく記述し、編集完了前に `jiku_lint` を自動で実行します。

| エージェント | 推奨配置先 |
| --- | --- |
| Claude Code | `.claude/skills/jiku-spec-verification/SKILL.md` |
| Cursor | `.cursor/skills/jiku-spec-verification/SKILL.md` |
| Codex / Open Agents | `.agents/skills/jiku-spec-verification/SKILL.md` |
| Antigravity | `.gemini/skills/jiku-spec-verification/SKILL.md` |

## 4. 推奨エージェントワークフロー

1. **Markdown へ直接記述**: 既存の `docs/*.md` や設計書に ```` ```jiku ```` ブロックを埋め込む。
2. **0 トークン自動検証**: 編集ごとに `jiku_lint` を呼び、デッドロック・禁止不変条件・判定表の競合／漏れ・受入基準ズレを決定的に潰す。
3. **整形と行動差分**: `jiku_format` で正規化し、`jiku_diff` の結果を PR 本文の行動影響サマリーへ反映する。
4. **契約エクスポート**: `jiku_export`（`openapi` / `sql` / `oracle`）や `jiku_render_svg` で実装・レビュー資産を生成する。
