# CI/CD 連携ガイド（GitHub Actions）

[English](ci-integration.en.md) · [日本語](ci-integration.jp.md)

統合 CLI `jiku` で、整形検証・0 トークン lint・TBD ゲート・PR ビジュアル差分・静的仕様サイト生成を自動化する構成です。

```mermaid
flowchart TD
  EV["PR / push to main"] --> FMT["jiku fmt --check<br/>正規形チェック"]
  FMT --> LINT["jiku lint<br/>0-Token モデル検査・参照検証"]
  LINT --> DIFF["jiku diff (PR)<br/>ビジュアル HTML & Markdown 差分"]
  LINT --> TBD["jiku tbd --strict (main)<br/>未確定 ? ゼロ保証"]
  DIFF --> BUILD["jiku build<br/>対話型 HTML サイト生成"]
  TBD --> BUILD
```

## 1. プロジェクト定義 (`jiku.json`)

リポジトリ直下に明示的・非再帰の `jiku.json` を置くと、各コマンドの入力パスを省略できます（[rationale.md 第 2.7 節](../spec/rationale.jp.md#27-ディレクトリの再帰的な収集)）。新規構築は `jiku init` で雛形を生成できます。

```json
{
  "inputs": ["./specs"],
  "outDir": "./dist"
}
```

## 2. GitHub Actions ワークフロー例

```yaml
name: Spec Check
on:
  pull_request:
  push:
    branches: [main]

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - name: Format check
        run: bun x jiku fmt --check
      - name: Lint & cross-page checks
        run: bun x jiku lint
      - name: Release gate (no unresolved ? or open questions on main)
        if: github.ref == 'refs/heads/main'
        run: bun x jiku tbd --strict
      - name: Behavioral diff summary & visual HTML report
        if: github.event_name == 'pull_request'
        run: |
          bun x jiku diff --git "${{ github.event.pull_request.base.sha }}..${{ github.sha }}" --format markdown >> "$GITHUB_STEP_SUMMARY"
          bun x jiku diff --git "${{ github.event.pull_request.base.sha }}..${{ github.sha }}" --format html -o diff.html
      - name: Build static docs site
        run: bun x jiku build --title "Specifications" --out ./dist
```

## 3. 終了ステータス

すべてのコマンドは [ツール連携仕様 第 2 節](../spec/tooling.jp.md#2-終了ステータスと出力先) に従います。

| 終了コード | 判定 | 主な条件 | 標準出力 |
| --- | --- | --- | --- |
| `0` | 成功 | エラー 0 件（警告のみ・`--help`・`--version` を含む） | 成果物・要約 |
| `1` | 失敗 | 検証エラー、`fmt --check` 未整形、`tbd --strict` 未決検出、I/O 失敗 | 規定に従う |
| `2` | 引数誤り | 必須引数不足、未知オプション、不正なオプション値 | 出力なし |
