# CI/CD 連携ガイド（GitHub Actions）

[English](ci-integration.en.md) · [日本語](ci-integration.jp.md)

同梱の GitHub Action または Node.js 22+ / Bun / 純 Rust 版 `jiku` CLI を使い、正規形チェック・`.jiku`／Markdown 埋め込み仕様の 0 トークン lint・TBD リリースゲート・PR 行動／ビジュアル差分を自動化します。

```mermaid
flowchart TD
  EV["PR / main への push"] --> FMT["jiku fmt --check<br/>正規形チェック"]
  FMT --> LINT["jiku lint<br/>0-Token モデル検査・参照検証"]
  LINT --> VERIFY["jiku verify --certificate<br/>SHA-256 形式検証証明書"]
  LINT --> DIFF["jiku diff (PR)<br/>行動差分 Markdown & SVG HTML"]
  LINT --> TBD["jiku tbd --strict (main)<br/>未決 ? ゼロのリリースゲート"]
  DIFF --> PR["PR コメント自動投稿<br/>.github/actions/jiku-diff"]
```

## 1. GitHub Action による最小構成

`.github/actions/jiku-diff` を使うと、`.jiku` と Markdown 埋め込み仕様の検証および PR への行動差分コメント投稿を 1 ステップで組み込めます。

```yaml
name: Spec Check
on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  jiku:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2
        with:
          paths: "docs/ specs/"
          locale: "ja"
          fail-on-warnings: "true"
          require-comparable: "true"
          verify-certificate: "true"
          certificate-path: "dist/verify-cert.json"
          strict-tbd: ${{ github.ref == 'refs/heads/main' }}
```

PRでは変更行に影響例と確認項目を最大10件表示します。削除されたブロックはサマリーで確認してください。注釈だけを無効にするには `annotate: "false"` を指定します。

## 2. プロジェクト設定（`jiku.json`）

リポジトリ直下に非再帰の `jiku.json` を置くと、各コマンドのパス指定を省略できます（[設計判断 第 2.7 節](../spec/rationale.jp.md#27-ディレクトリの再帰的な収集)）。`jiku init` で雛形を作成できます。

```json
{
  "inputs": ["./specs"],
  "outDir": "./dist"
}
```

### レビューを一括設定する

`jiku init --review` は雛形、`jiku.json`、`.github/workflows/jiku-review.yml`、`.mcp.json`、`AGENTS.md` を作成します。既存ファイルは保持します。MCP を起動する環境では `jiku` コマンドを PATH に追加してください。

npm 版で `jiku diff before.md after.md --policy` を実行すると、現在の設定で停止した理由を差分の出力後に表示し、終了コード1を返します。設定例は次のとおりです。

```json
{
  "inputs": ["./specs"],
  "reviewPolicy": {
    "failOnBreaking": true,
    "failOnProtectionChange": true,
    "failOnEscalation": true,
    "failOnConditionChange": true,
    "requireComparable": true
  }
}
```

GitHub Action は比較元のコミットにあるルートの `jiku.json` を読みます。PR 内で設定を弱めても、その PR には反映しません。Action で有効にした検査も常に適用します。

## 3. 個別コマンドでの実行（純 Rust バイナリ / Node.js 22+）

```yaml
# 方法 A: 純 Rust ネイティブバイナリ（高速・Node/Bun 不要）
- run: curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
- run: ~/.local/bin/jiku fmt --check specs/
- run: ~/.local/bin/jiku lint --locale ja docs/ specs/
- run: ~/.local/bin/jiku verify --certificate dist/cert.json docs/ specs/

# 方法 B: Node.js 22+（ビジュアル差分 HTML・OpenAPI/SQL ドリフトを含む全機能）
- uses: actions/setup-node@v4
  with:
    node-version: "22"
# 事前に npm install -D @jiku-lang/jiku を実行し、package-lock.json をコミット
- run: npm ci
- run: npx jiku lint --locale ja docs/ specs/
- run: npx jiku verify --certificate dist/cert.json docs/ specs/
- run: npx jiku diff --git origin/main..HEAD --format html -o diff.html specs/
```

## 4. 終了コード

すべてのコマンドは [ツール連携仕様 第 2 節](../spec/tooling.jp.md#2-終了ステータスと出力先) に従います。

| 終了コード | 意味 | 条件 | stdout |
| --- | --- | --- | --- |
| `0` | 成功 | エラー 0 件（`verify` は全ファイル `verified`、警告のみ・`--help`・`--version` を含む） | 出力／サマリー |
| `1` | 失敗 | 検証エラー、`verify` の `failed` / `incomplete`、未整形ファイル（`fmt --check`）、未決 TBD 残存（`tbd --strict`）、I/O エラー | コマンド別 |
| `2` | 使い方誤り | 引数不足・未知オプション・不正なオプション値 | 空 |

### PR で検査範囲を確認する

Node.js / Bun 版の `jiku lint --fail-on-warnings specs/` は禁止状態や探索打ち切りを含む警告で終了コード 1 を返します。既定では警告のみなら 0 です。比較不能な判定表は条件列と入力範囲を人が確認してください。

実装照合は接続した関数だけが対象です。`runSpecOracleSuite` の `unchecked` に未接続のブロックと不明な ID が出ます。`assertSpecOraclePassed(report)` は照合 0 件で失敗します。全対象の接続を必須にする場合は `assertSpecOraclePassed(report, { requireAll: true })` を使います。


Action の `fail-on-warnings` は現在の警告すべて、`require-comparable` は比較不能な判定表と打ち切られた状態差分を対象にします。いずれも既定は `false`。差分なしとフォークの PR は新規コメントを投稿しません。実行サマリーには毎回記録します。

### 承認済みの制約を守る

| Action の入力（既定は `false`） | マージ前に確認する変更 |
| --- | --- |
| `fail-on-breaking` | 承認済みの禁止条件に新たに到達できる経路、API の入力制限強化・応答保証の縮小 |
| `fail-on-protection-change` | 禁止条件自体の削除・変更。到達経路の有無にかかわらず承認を求める |
| `fail-on-escalation` | 許可への変更、拒否から条件付き許可への変更 |
| `fail-on-condition-change` | 条件文の編集・削除。権限表の ID や操作名が変わり、以前の条件を対応付けできない場合を含む |
| `require-comparable` | 探索上限、対応付け不能な軸、未対応のスキーマ変更など |
| `verify-certificate` | `jiku verify` で SHA-256 検証証明書を生成し、`failed` または `incomplete` 判定をブロック（`certificate-path` で JSON 保存可） |

ブロックIDを変更した場合も、元の禁止条件の削除と新しい権限表の許可を個別に検査します。対応付けできない禁止条件は `baseline_unmapped` として残ります。

`review.approvals` に承認項目、`review.unchecked` に対象外と比較不能の理由が入ります。`complete` は検査範囲内の完了を表します。API は型・必須フィールド・列挙値・上下限・配列要素を比較します。JSON Schema 全体の互換性、Markdown 本文、実装は保証しません。

`locale: "ja"` で差分とサマリーを日本語にします。差分が解消したときは既存のボットコメントだけを更新します。古いコミットの実行結果は投稿しません。
