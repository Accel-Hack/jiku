# 参照実装の構成

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

参照実装（`src/`）は、[spec/layers.jp.md](spec/layers.jp.md) の **4 層 + レジストリ構成** に従って次の層に分かれています。各層は、表の「依存してよい層」だけを import します。`src/specs/` 配下の全ファイルは明示的に層分類されており、依存規則・パック間独立・循環 import がないことを `test/code-health.test.ts` と `test/boundaries.test.ts` が検査します。PR レビュー時の実践ガイドは [docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md) を参照してください。

| 層 | 仕様レイヤー | 場所 | 役割 | 依存してよい層 |
| --- | --- | --- | --- | --- |
| `core` | Layer 1 | `src/core/` | 字句解析・構文解析（4 種の汎用文）・正規形・意味論的差分・コメント | なし |
| `leaf` | 共通補助 | `src/text.ts`, `src/diagram-style.ts`, `src/specs/{block-outline,directed-graph,glossary-text,image-types,inline-markdown,markdown-parser}.ts` | 層を問わず使う依存ゼロの補助 | なし |
| `protocol` | Layer 2 | `src/specs/{protocol,block-fields,group-key,html-mock-policy,markdown-images,spec-metadata,spec-uri}.ts` | ページ封筒メタデータ、共通値制約、URI 規則、`x-` 拡張ブロック契約 | `leaf` |
| `registry` | Layer 3+ | `src/specs/cloud-services.ts` | 外部語彙レジストリ（組み込みクラウド `service` ID 60 種） | なし |
| `catalog-base` | Layer 3 (`base`) | `src/specs/{base-blocks,diagram-tones}.ts` | 領域非依存の汎用ブロック 15 種 | `protocol`, `leaf` |
| `catalog-software` | Layer 3 (`software`) | `src/specs/{catalog-blocks,contracts,data-model-keys,design-blocks,flow-blocks,patterns,screen-layout-areas}.ts` | ソフトウェア設計ブロック 24 種 | `protocol`, `registry`, `leaf` |
| `catalog-embedded` | Layer 3 (`embedded`) | `src/specs/embedded/` | 組み込み設計図ブロック 1 種（5 モード） | `protocol`, `leaf` |
| `catalog-index` | Layer 3 (合成) | `src/specs/{document,block-manifest,block-labels,catalog-helpers,document-json-schema,asset,spec-link,references,field-numbering,lint,logic,missing-fields,presentation,soft-warnings,patch}.ts`, `src/specs/merge/` | `SpecDocument` 合成、単一正本マニフェスト、参照・項目採番・lint・宣言的ロジック評価／モデル検査／行動差分／テストオラクル・マージ・パッチ | `catalog-base`, `catalog-software`, `catalog-embedded`, `protocol`, `registry`, `leaf` |
| `adapter` | L3 ⇔ L1 / 外部 | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | モデルと外部形式（`.jiku`、Markdown、OpenAPI、SQL DDL）の変換 | `catalog-index`, `catalog-software`, `protocol`, `core`, `leaf` |
| `tools` | Layer 4 | `src/tools/` | 整形・検査・変換・テストオラクル出力・LSP（[spec/tooling.jp.md](spec/tooling.jp.md)） | `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |
| `ui` | Layer 4 | `src/ui/` | 汎用の UI 部品 | なし |
| `renderer` | Layer 4 | `src/renderer/` | HTML / SVG 表示 | `catalog-index`, `protocol`, `registry`, `ui`, `leaf` |
| `app` | Layer 4 | `src/render.tsx` | 表示の CLI | `renderer`, `tools`, `adapter`, `catalog-index`, `protocol`, `core`, `ui`, `leaf` |

## 定義を 1 か所に置く

同じ知識を複数の場所に書かず、1 つの定義から導きます。主なものは次のとおりです。

- Layer 1 構文インベントリ: `JIKU_STATEMENT_KINDS`・`JIKU_EDGE_OPERATORS`・`JIKU_VALUE_KINDS`・`JIKU_TOKEN_KINDS`（`src/core/`）
- ページメタデータの一覧と扱い: `pageMetadataFields`・`specDocumentVersion`（`src/specs/protocol.ts`、`src/specs/document.ts` から再公開）
- 標準 40 ブロックの所属パック・Lowering 分類・判別子・使用文種別・要素マージ対応: `blockManifest`（`src/specs/block-manifest.ts`）
- 静的 JSON Schema: valibot のスキーマから生成（`spec/document.schema.json` は生成物）
- 仕様書との一致と層境界の機械検証: `test/layer-guards.test.ts`・`test/spec-docs.test.ts`・`test/spec-editions.test.ts` が照合

## 未使用コード

`tsconfig.json` の `noUnusedLocals` / `noUnusedParameters` と、`test/code-health.test.ts` の検査（内部モジュールは他から使われる名前だけを export する）で、未使用のコードを残しません。公開エントリ（`package.json` の `exports`）の関数は下流のパッケージが使うため残しますが、`test/public-api.test.tsx` などのテストで必ず動作を確認します（同じく `test/code-health.test.ts` が検査）。

## テストの強さ

`test/layer-guards.test.ts` は、Layer 1 の 4 文種別凍結・ドメイン語彙非混入・複数ブロック再利用（`>= 2`）、Layer 2 / Registry の独立性、`blockManifest` と JSON Schema / パックファイル / `block-merge.ts` / `spec/lowering.*.md` / `spec/blocks.*.md` / 全 40 種の作例往復およびレンダラー専用表示の一致、さらに全固定キー `snake_case`・全固定オブジェクト閉構造を自動検証します。

`bun run test:mutation`（`scripts/mutation.ts`）は、仕様の重要な判定（無向エッジ先読み、有向エッジ強制、`columns` / `access` 直接代入拒否、参照の実在、マージの分岐、未決値、正規形のコメント、表示の安全性など）を 1 つずつ壊した複製でテストを実行し、すべてのテストが通ってしまう変更（見逃し）がないことを確かめます。CI でも実行します。対象の箇所がリファクタで見つからなくなった場合は、`test/mutation.test.ts` が通常のテストで知らせます。

`bun run test:e2e`（`scripts/browser-e2e.ts`）は、すべての作例を HTML に変換してヘッドレス Chrome で PC 幅（1280px）とスマホ幅（390px）で開き、スクリプトのエラー、CSP 違反、横方向のはみ出し、描画されないブロック、読み込めない画像がないことを確かめます。スクリーンショットは `.work/e2e/` に保存します。Chrome の場所は `CHROME_PATH` で指定できます。CI でも実行します。

`test/editors.test.ts` は、`editors/` のエディタ連携を本物の言語サーバーにつないで確かめます。CI でインストールするヘッドレスの Neovim での確認も含みます。`bun scripts/vscode-e2e.ts` は、本物の VS Code で拡張機能を動かします。ダウンロードが大きいため、CI には含めていません（[editors/README.jp.md](editors/README.jp.md)）。
