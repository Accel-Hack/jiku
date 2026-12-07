# 参照実装の構成

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

参照実装（`src/`）は、次の層に分かれています。各層は、表の「依存してよい層」だけを import します。この規則と循環 import がないことは、`test/code-health.test.ts` が検査します。

| 層 | 場所 | 役割 | 依存してよい層 |
| --- | --- | --- | --- |
| core | `src/core/` | Layer 1。字句解析・構文解析・正規形・意味論的差分・コメント | なし |
| leaf | `src/text.ts`, `src/diagram-style.ts` | 層を問わず使う小さな補助 | なし |
| domain | `src/specs/`（adapter を除く） | ページのモデル（`SpecDocument`）、スキーマ、lint、参照、マージ、パッチ | leaf |
| adapter | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | モデルと外部形式（`.jiku`、Markdown、OpenAPI、SQL DDL）の変換 | domain, core, leaf |
| tools | `src/tools/` | 整形・検査・変換などのツール（[spec/tooling.jp.md](spec/tooling.jp.md)） | adapter, domain, core, leaf |
| ui | `src/ui/` | 汎用の UI 部品 | なし |
| renderer | `src/renderer/` | HTML 表示 | domain, adapter, ui, leaf |
| app | `src/render.tsx` | 表示の CLI | すべて |

## 定義を 1 か所に置く

同じ知識を複数の場所に書かず、1 つの定義から導きます。主なものは次のとおりです。

- ページメタデータの一覧と扱い: `pageMetadataFields`（`src/specs/document.ts`）
- 文書の版: `specDocumentVersion`（同上）
- 静的 JSON Schema: valibot のスキーマから生成（`spec/document.schema.json` は生成物）
- 仕様書との一致: 診断コード・メタデータの順序・適合テストの版を `test/spec-docs.test.ts` が照合

## 未使用コード

`tsconfig.json` の `noUnusedLocals` / `noUnusedParameters` と、`test/code-health.test.ts` の検査（内部モジュールは他から使われる名前だけを export する）で、未使用のコードを残しません。公開エントリ（`package.json` の `exports`）の関数は下流のパッケージが使うため残しますが、`test/public-api.test.tsx` などのテストで必ず動作を確認します（同じく `test/code-health.test.ts` が検査）。

## テストの強さ

`bun run test:mutation`（`scripts/mutation.ts`）は、仕様の重要な判定（参照の実在、マージの分岐、未決値、正規形のコメント、表示の安全性など）を 1 つずつ壊した複製でテストを実行し、すべてのテストが通ってしまう変更（見逃し）がないことを確かめます。CI でも実行します。対象の箇所がリファクタで見つからなくなった場合は、`test/mutation.test.ts` が通常のテストで知らせます。

`bun run test:e2e`（`scripts/browser-e2e.ts`）は、すべての作例を HTML に変換してヘッドレス Chrome で PC 幅（1280px）とスマホ幅（390px）で開き、スクリプトのエラー、CSP 違反、横方向のはみ出し、描画されないブロック、読み込めない画像がないことを確かめます。スクリーンショットは `.work/e2e/` に保存します。Chrome の場所は `CHROME_PATH` で指定できます。CI でも実行します。

`test/editors.test.ts` は、`editors/` のエディタ連携を本物の言語サーバーにつないで確かめます。CI でインストールするヘッドレスの Neovim での確認も含みます。`bun scripts/vscode-e2e.ts` は、本物の VS Code で拡張機能を動かします。ダウンロードが大きいため、CI には含めていません（[editors/README.jp.md](editors/README.jp.md)）。
