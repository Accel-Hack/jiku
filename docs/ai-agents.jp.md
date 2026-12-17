# AI コーディングエージェント & MCP ガイド（`jiku mcp` + `SKILL.md`）

**AIが書き、機械が検証し、人が決める。**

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
| `jiku_diff` | `before` & `after`（または `before_path` & `after_path`） | 状態遷移・判定表・権限昇格／剥奪の意味・行動差分 JSON 。`structuredContent` から `before`・`after` の検証結果、`diff`、検査対象内の完了フラグ `complete`、未検証範囲 `unchecked` を取得 |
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

### 方法 B：Node.js 22+ と配布パッケージ

GitHub Release から取得したパッケージをプロジェクト直下にインストールします。MCP クライアントの作業ディレクトリが異なる場合は絶対パスを指定します。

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

## 3. 公式エージェントスキル（`SKILL.md`）の導入

同梱ファイルは `node_modules/@jiku-lang/jiku/skills/jiku-spec-verification/SKILL.md` です。旧版では下記のリポジトリから取得できます。

[skills/jiku-spec-verification/SKILL.md](../skills/jiku-spec-verification/SKILL.md) を使って標準 6 ブロックの記法とレビュー手順を共有します。

| エージェント | 推奨配置先 |
| --- | --- |
| Claude Code | `.claude/skills/jiku-spec-verification/SKILL.md` |
| Cursor | `.cursor/skills/jiku-spec-verification/SKILL.md` |
| Codex / Open Agents | `.agents/skills/jiku-spec-verification/SKILL.md` |
| Antigravity | `.gemini/skills/jiku-spec-verification/SKILL.md` |

## 4. 推奨エージェントワークフロー

| 担当 | 作業 | レビューに残すもの |
| --- | --- | --- |
| AI | 承認済みの版を保存し、依頼されたルールだけを編集 | 変更理由と変えてはいけない条件 |
| 検査ツール | `jiku_lint` と `jiku_diff`、必要なら実装照合を実行 | 反例、結果が変わる入力、比較不能・未検査の範囲 |
| 人 | 影響を受ける顧客と禁止条件を確認 | 採用、修正、保留の判断 |

実装に合わせて承認済みの期待値を自動で書き換えないでください。テストケースを出力しただけでは実装は未検査です。

**依頼例**　「無料配送の下限を 50 ドルから 60 ドルに変更してください。会員区分ごとに 55 ドルの注文の送料を比較し、変わらない例も示してください。承認は私が行います。」
