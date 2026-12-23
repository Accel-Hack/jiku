# AI コーディングエージェント & MCP ガイド（`jiku mcp` + `SKILL.md`）

**AIが書き、機械が検証し、人が決める。**

```mermaid
flowchart LR
  AGENT["AI コーディングエージェント<br/>Claude Code / Cursor / Codex"]
  SKILL["SKILL.md<br/>標準 6 ブロック規約"]
  MCP["jiku mcp (stdio)<br/>純 Rust / Node / Bun"]
  ENG["0 トークン検証エンジン<br/>ROBDD · 記号分割 · CEGIS · SHA-256"]
  PR["検証済み仕様 &<br/>行動差分レビュー"]
  SKILL -.->|記法ガイド| AGENT
  AGENT -->|JSON-RPC 2.0| MCP
  MCP --> ENG
  ENG -->|診断 · 証明書 · 修復案 · 差分 · SVG| AGENT
  AGENT --> PR
```

## 1. 内蔵 MCP ツール一覧（`jiku mcp`）

`jiku mcp` は外部 SDK やネットワーク通信を一切使わない標準 stdio JSON-RPC 2.0 サーバーです。**純 Rust ネイティブバイナリ**と **`@jiku-lang/jiku`** の両方で同じ 6 ツールを提供します。

| ツール名 | 主な引数 | 出力内容 |
| --- | --- | --- |
| `jiku_lint` | `source` または `path`, `filename?`, `allow_tbd?` | 構文・スキーマ・全 0 トークン論理検証の構造化 JSON（`valid`, `diagnostics`, `warnings`, `tbdItems`） |
| `jiku_verify` | `source` または `path`, `filename?`, `allow_tbd?`, `include_repairs?`, `mbt_trials?` | 記号判定表・ROBDD 時相不変条件・クロスブロック形式検証の統合サマリー、CEGIS 最小修復ヒント、状態 MBT 反例縮小、SHA-256 検証証明書 |
| `jiku_diff` | `before` & `after`（または `before_path` & `after_path`） | 状態遷移・判定表・権限昇格／剥奪の意味・行動差分 JSON 。`structuredContent` から `before`・`after` の検証結果、`diff`、検査対象内の完了フラグ `complete`、未検証範囲 `unchecked` を取得 |
| `jiku_format` | `source` または `path`, `filename?` | 正規形に整形した `.jiku`、または本文を保持した Markdown |
| `jiku_export` | `source` または `path`, `target`: `openapi \| sql \| oracle`, `format?` | OpenAPI 3.1（YAML/JSON）・PostgreSQL SQL DDL・テストオラクル JSON |
| `jiku_render_svg` | `source` または `path`, `filename?` | `state_transitions` / `decision_table` の Zero-React スタンドアロン SVG 配列（違反・包含・競合ハイライト付き） |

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

### 方法 B：Node.js 22+ と npm

プロジェクト直下で npm を使って Jiku をインストールします。MCP クライアントの作業ディレクトリが異なる場合は絶対パスを指定します。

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

### 差分を回帰テストにする

`jiku_diff` の `change_reason` は任意の変更理由です。`authorReason` は入力者の申告として保持し、判定には使いません。`actions` は各指摘の根拠、再現手順（該当時）、修正案、承認の要否を返します。

| Node.js 版の生成ケース | `evaluate(input)` が実装から返す値 |
| --- | --- |
| `decision` | `inputs` に対する結果の行列。該当なしは `[]` |
| `permission` | `role`・`action`・`resource` に対する権限。未定義は `null` |
| `trace` | `steps` を実行し禁止状態に到達できたか。期待値は `false` |

`jiku diff` は変更前の期待値を固定します。比較未完了または生成対象がゼロなら失敗します。API 互換性など、表にない項目は別途確認してください。次は送料だけを扱うアダプター例です。実運用ではプロジェクトの関数に接続してください。

生成できない指摘は標準エラーとテストのスキップ一覧に出ます。`--format test --require-all` では未生成が1件でもあれば出力前に失敗します。対象は差分の指摘です。実装全体のテスト網羅率は計測しません。

Playground の比較画面では「回帰テストを保存」で `review.test.mjs` を端末内で生成できます。比較が未完了の場合や実行できるケースがない場合は保存できません。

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

### サンプルから実装に接続する

上記で生成した送料テストを使います。`@jiku-lang/jiku` からテンプレートを作業ディレクトリにコピーして、`quote` を自分の関数に置き換えてください。

| 方式 | 必要なもの | 実装から返す値 |
| --- | --- | --- |
| TypeScript | Node.js 22.18 以上 | `shipping.mts` が結果を二重配列で返す |
| Python | `python3` | `shipping.py` が標準入力から1ケースを読み、実際の結果を JSON で返す |
| HTTP | 明示したテスト用 URL | `POST` で ${"tier":"free","total":55}` を受け、${"fee":"free"}` を返す |

HTTP 方式では入力を指定先へ送ります。テスト専用の環境で、送信してよいデータを使ってください。5秒でタイムアウトし、転送とエラー応答は失敗として扱います。

```sh
cp -R node_modules/@jiku-lang/jiku/examples/review/adapters ./jiku-adapters
JIKU_ADAPTER=./jiku-adapters/shipping.mts node --test review.test.mjs
JIKU_ADAPTER=./jiku-adapters/python.mjs node --test review.test.mjs
JIKU_QUOTE_URL=http://127.0.0.1:8080/quote JIKU_ADAPTER=./jiku-adapters/http.mjs node --test review.test.mjs
```
