# CI/CD 連携ガイド（GitHub Actions）

[English](ci-integration.en.md) · [日本語](ci-integration.jp.md)

統合 CLI `jiku` を使い、仕様書のフォーマット検証・設計品質 lint・未確定事項（TBD）ゲート・PR 向け意味／行動差分コメント・静的ドキュメントサイト公開を自動化する手順をまとめます。

## 1. プロジェクト定義 (`jiku.json`)

リポジトリ直下に明示的・非再帰の `jiku.json` を置くと、各コマンドで入力パスを省略できます（[rationale.md 第 2.7 節](../spec/rationale.jp.md#27-暗黙の再帰ディレクトリ走査)）。

```json
{
  "inputs": ["./specs"],
  "outDir": "./dist"
}
```

新規プロジェクトは `jiku init` で雛形と `jiku.json` をまとめて生成できます。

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
      - name: Semantic & behavioral diff summary
        if: github.event_name == 'pull_request'
        run: bun x jiku diff --git "${{ github.event.pull_request.base.sha }}..${{ github.sha }}" --format markdown >> "$GITHUB_STEP_SUMMARY"
      - name: Build static docs site
        run: bun x jiku build --title "Specifications" --out ./dist
```

## 3. 終了ステータス

すべてのコマンドは [ツール連携仕様 第 2 節](../spec/tooling.jp.md#2-終了ステータスと出力先) に従います。

- `0`: 成功（警告のみ、および `--help` / `--version` を含む）
- `1`: 失敗（検証エラー、`fmt --check` の未整形、`tbd --strict` の未確定事項検出、I/O 失敗）
- `2`: コマンドライン引数の誤り（標準出力には何も書かない）
