# 参照実装の構成

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

参照実装（`src/`）は [spec/layers.jp.md](spec/layers.jp.md) の **4 層 + レジストリ構成**に従います。依存規則・パック独立・循環 import 不在は `test/code-health.test.ts` と `test/boundaries.test.ts` が自動検証します（PR レビューは [docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md)、開発・ドキュメント規則は [AGENTS.md](AGENTS.md)）。

```mermaid
flowchart TD
  APP["app (Layer 4 CLI)"] --> TOOLS["tools (Layer 4 CLI/LSP)"]
  APP --> RENDERER["renderer (Layer 4 HTML/SVG)"]
  TOOLS --> ADAPTER["adapter (L3 ⇔ L1 / 外部変換)"]
  ADAPTER --> CORE["core (Layer 1 構文・正規形)"]
  ADAPTER --> INDEX["catalog-index (Layer 3 合成・検証)"]
  RENDERER --> INDEX
  RENDERER --> UI["ui (Layer 4 汎用部品)"]
  INDEX --> BASE["catalog-base (15種)"]
  INDEX --> SW["catalog-software (24種)"]
  INDEX --> EMB["catalog-embedded (1種)"]
  BASE --> PROTO["protocol (Layer 2)"]
  SW --> PROTO
  SW --> REG["registry (外部語彙 60種)"]
  EMB --> PROTO
  PROTO --> LEAF["leaf (共通補助・依存ゼロ)"]
```

## レイヤー一覧と依存方向

| 層 | 仕様レイヤー | 場所 | 役割 | 依存してよい層 |
| --- | --- | --- | --- | --- |
| `core` | Layer 1 | `src/core/` | 字句解析・構文解析（4 種の汎用文）・正規形・意味論的差分・コメント | なし |
| `leaf` | 共通補助 | `src/text.ts`, `src/diagram-style.ts`, `src/specs/{block-outline,directed-graph,glossary-text,image-types,inline-markdown,markdown-parser}.ts` | 層を問わず使う依存ゼロの補助 | なし |
| `protocol` | Layer 2 | `src/specs/{protocol,block-fields,group-key,html-mock-policy,markdown-images,spec-metadata,spec-uri}.ts` | ページ封筒メタデータ、共通値制約、URI 規則、`x-` 拡張ブロック契約 | `leaf` |
| `registry` | Layer 3+ | `src/specs/cloud-services.ts` | 外部語彙レジストリ（組み込みクラウド `service` ID 60 種） | なし |
| `catalog-base` | Layer 3 (`base`) | `src/specs/{base-blocks,diagram-tones}.ts` | 領域非依存の汎用ブロック 15 種 | `protocol`, `leaf` |
| `catalog-software` | Layer 3 (`software`) | `src/specs/{catalog-blocks,contracts,data-model-keys,design-blocks,flow-blocks,patterns,screen-layout-areas}.ts` | ソフトウェア設計ブロック 24 種 | `protocol`, `registry`, `leaf` |
| `catalog-embedded` | Layer 3 (`embedded`) | `src/specs/embedded/` | 組み込み設計図ブロック 1 種（5 モード） | `protocol`, `leaf` |
| `catalog-index` | Layer 3 (合成) | `src/specs/{document,block-manifest,block-labels,catalog-helpers,document-json-schema,asset,spec-link,references,field-numbering,lint,logic,missing-fields,presentation,soft-warnings,patch}.ts`, `src/specs/merge/` | `SpecDocument` 合成、単一正本マニフェスト、参照・採番・lint・モデル検査／行動差分／オラクル・マージ・パッチ | `catalog-base`, `catalog-software`, `catalog-embedded`, `protocol`, `registry`, `leaf` |
| `adapter` | L3 ⇔ L1 / 外部 | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | モデルと外部形式（`.jiku`、Markdown、OpenAPI、SQL DDL）の変換 | `catalog-index`, `catalog-software`, `protocol`, `core`, `leaf` |
| `tools` | Layer 4 | `src/tools/` | 整形・検査・変換・テストオラクル出力・LSP（[spec/tooling.jp.md](spec/tooling.jp.md)） | `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |
| `ui` | Layer 4 | `src/ui/` | 汎用の UI 部品 | なし |
| `renderer` | Layer 4 | `src/renderer/` | HTML / SVG 表示・ビジュアル差分ビュー | `catalog-index`, `protocol`, `registry`, `ui`, `leaf` |
| `app` | Layer 4 | `src/render.tsx`, `src/diff-report.tsx` | HTML 表示・ビジュアル差分レポート生成の CLI / API | `renderer`, `tools`, `adapter`, `catalog-index`, `protocol`, `core`, `ui`, `leaf` |

## 定義を 1 か所に置く（Single Source of Truth）

| 知識 | 単一の正本 | 機械検証・派生先 |
| --- | --- | --- |
| Layer 1 構文インベントリ | `JIKU_STATEMENT_KINDS`・`JIKU_EDGE_OPERATORS`・`JIKU_VALUE_KINDS`・`JIKU_TOKEN_KINDS`（`src/core/`） | `test/layer-guards.test.ts` |
| ページメタデータ定義 | `pageMetadataFields`・`specDocumentVersion`（`src/specs/protocol.ts`） | `spec/lowering.jp.md`・`test/spec-docs.test.ts` |
| 標準 40 ブロック一覧 | `blockManifest`（`src/specs/block-manifest.ts`） | JSON Schema・3-Way マージ・仕様書・レンダラー |
| 静的 JSON Schema | valibot スキーマから生成（`spec/document.schema.json`） | `test/layer-guards.test.ts` |
| 未使用コード排除 | `tsconfig.json`（`noUnusedLocals`/`noUnusedParameters`）＋ `test/code-health.test.ts` | 公開 API は `test/public-api.test.tsx` 等で実行確認 |

## テストの階層と検証範囲

| 検証レイヤー | コマンド / 対象 | 主な検証内容 | CI |
| --- | --- | --- | --- |
| 層境界・仕様整合 | `bun run test`（`test/layer-guards.test.ts`, `test/spec-docs.test.ts`, `test/spec-editions.test.ts`） | L1 の 4 文凍結・ドメイン語彙非混入、`blockManifest` 整合、日英仕様書と Mermaid 図 SVG 変換の検証 | 実行 |
| ミューテーション | `bun run test:mutation`（`scripts/mutation.ts`） | 仕様の重要分岐（先読み、参照実在、マージ、CSP ハッシュ等）を 1 件ずつ破壊し見逃しゼロを確認 | 実行 |
| ブラウザ E2E | `bun run test:e2e`（`scripts/browser-e2e.ts`） | 全作例＋ビジュアル差分 HTML を Chrome（1280px / 390px）で検証（エラー・CSP・横はみ出し・SVG 描画）。出力は `.work/e2e/` | 実行 |
| エディタ連携 | `test/editors.test.ts` / `bun scripts/vscode-e2e.ts` | 本物の LSP＋ヘッドレス Neovim 検証（CI 実行）。VS Code 実機 E2E は手動実行（[editors/README.jp.md](editors/README.jp.md)） | Neovim のみ |
| Rust ネイティブ | `cargo test` / `native/test/compatibility.ts` | 純 Rust Layer 1（`jiku-core`）と `jiku-lint` の適合テスト互換検証 | 実行 |
