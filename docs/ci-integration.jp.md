# CI/CD 連携ガイド（GitHub Actions）

[English](ci-integration.en.md) · [日本語](ci-integration.jp.md)

同梱の GitHub Action または Node.js 22+ / Bun / 純 Rust 版 `jiku` CLI を使い、正規形チェック・`.jiku`／Markdown 埋め込み仕様の 0 トークン lint・TBD リリースゲート・PR 行動／ビジュアル差分を自動化します。

```mermaid
flowchart TD
  EV["PR / main への push"] --> FMT["jiku fmt --check<br/>正規形チェック"]
  FMT --> LINT["jiku lint<br/>0-Token モデル検査・参照検証"]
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
          strict-tbd: ${{ github.ref == 'refs/heads/main' }}
```

## 2. プロジェクト設定（`jiku.json`）

リポジトリ直下に非再帰の `jiku.json` を置くと、各コマンドのパス指定を省略できます（[設計判断 第 2.7 節](../spec/rationale.jp.md#27-ディレクトリの再帰的な収集)）。`jiku init` で雛形を作成できます。

```json
{
  "inputs": ["./specs"],
  "outDir": "./dist"
}
```

## 3. 個別コマンドでの実行（純 Rust バイナリ / Node.js 22+）

```yaml
# 方法 A: 純 Rust ネイティブバイナリ（高速・Node/Bun 不要）
- run: curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
- run: ~/.local/bin/jiku fmt --check specs/
- run: ~/.local/bin/jiku lint --locale ja docs/ specs/

# 方法 B: Node.js 22+（ビジュアル差分 HTML・OpenAPI/SQL ドリフトを含む全機能）
- uses: actions/setup-node@v4
  with:
    node-version: "22"
- run: |
    curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-lang-jiku.tgz -o /tmp/jiku.tgz
    npm install --prefix /tmp/jiku-cli --no-save /tmp/jiku.tgz
- run: node /tmp/jiku-cli/node_modules/@jiku-lang/jiku/dist/cli.js lint --locale ja docs/ specs/
- run: node /tmp/jiku-cli/node_modules/@jiku-lang/jiku/dist/cli.js diff --git origin/main..HEAD --format html -o diff.html specs/
```

## 4. 終了コード

すべてのコマンドは [ツール連携仕様 第 2 節](../spec/tooling.jp.md#2-終了ステータスと出力先) に従います。

| 終了コード | 意味 | 条件 | stdout |
| --- | --- | --- | --- |
| `0` | 成功 | エラー 0 件（警告のみ・`--help`・`--version` を含む） | 出力／サマリー |
| `1` | 失敗 | 検証エラー、未整形ファイル（`fmt --check`）、未決 TBD 残存（`tbd --strict`）、I/O エラー | コマンド別 |
| `2` | 使い方誤り | 引数不足・未知オプション・不正なオプション値 | 空 |
