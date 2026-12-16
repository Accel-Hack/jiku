# 参照実装の構成

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

参照実装（`src/`）は [spec/layers.jp.md](spec/layers.jp.md) の **4 層 + 拡張パック構成**に従います。依存規則・パック独立・循環 import 不在は `test/code-health.test.ts` と `test/boundaries.test.ts` が自動検証します（PR レビューは [docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md)、開発・ドキュメント規則は [AGENTS.md](AGENTS.md)）。

| 原則 | 実装の責務 |
| --- | --- |
| AI-Native | 固定 ID と正規形を保ち、Markdown からルールを抽出する |
| Verifiable | 同じ入力を同じ規則で検査し、打ち切りを伝える |
| Reviewable | 変更前後の結果と反例を人に示す |
| Executable | 期待値を既存の関数と照合し、未接続の箇所を返す |

```mermaid
flowchart TD
  CLI["cli (Layer 4 CLI)"] --> TOOLS["tools (Layer 4 CLI/LSP/Drift)"]
  CLI --> VISUAL["visual (Layer 4 Zero-React SVG/HTML)"]
  TOOLS --> ADAPTER["adapter (L3 ⇔ L1 / OpenAPI・SQL)"]
  ADAPTER --> CORE["core (Layer 1 構文・正規形・Markdown抽出)"]
  ADAPTER --> INDEX["catalog-index (Layer 3 合成・検証・モデル検査)"]
  VISUAL --> INDEX
  INDEX --> CORE_PACK["catalog-core (4種)"]
  INDEX --> CONTRACT_PACK["catalog-contracts (2種)"]
  INDEX --> PACKS["packs (JikuBlockPack 拡張機構)"]
  CORE_PACK --> PROTO["protocol (Layer 2)"]
  CONTRACT_PACK --> PROTO
  PACKS --> PROTO
  PROTO --> LEAF["leaf (共通補助・依存ゼロ)"]
```

## レイヤー一覧と依存方向

| 層 | 仕様レイヤー | 場所 | 役割 | 依存してよい層 |
| --- | --- | --- | --- | --- |
| `core` | Layer 1 | `src/core/`（`wasm/jiku_wasm.wasm` ← `native/jiku-core`） | 純 Rust `jiku-core` を呼ぶ薄い型付き WASM ラッパー（字句・構文解析・正規形・コメント・AST 差分・Markdown 抽出） | なし（`src/core/wasm-runtime.ts`） |
| `leaf` | 共通補助 | `src/text.ts`, `src/core/wasm-runtime.ts`, `src/specs/{directed-graph,json-schema-check}.ts` | 層を問わず使う依存ゼロの補助と WASM ランタイムブリッジ | なし |
| `protocol` | Layer 2 | `src/specs/{protocol,block-fields,group-key,spec-metadata,spec-uri}.ts` | ページ封筒メタデータ、共通値制約、URI 規則、`x-` 拡張ブロック契約 | `leaf` |
| `catalog-core` | Layer 3 (`core`) | `src/specs/{flow-blocks,patterns,catalog-blocks}.ts` | 検証可能な振る舞いブロック 4 種（`state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria`） | `protocol`, `leaf` |
| `catalog-contracts` | Layer 3 (`contracts`) | `src/specs/{contracts,data-model-keys}.ts` | 契約ブロック 2 種（`api_operation`, `data_model`） | `protocol`, `leaf` |
| `packs` | Layer 3+ | `src/packs/` | 製品固有ブロックを後付けする `JikuBlockPack` レジストリ | `protocol`, `leaf` |
| `catalog-index` | Layer 3 (合成) | `src/specs/{document,block-manifest,block-labels,catalog-helpers,document-json-schema,spec-link,references,lint,logic,patch}.ts`, `src/specs/merge/` | `SpecDocument` 合成、マニフェスト、参照・lint・3-way マージ・パッチ、および Rust `jiku-engine` ロジック／オラクルの薄 WASM ラッパー | `catalog-core`, `catalog-contracts`, `packs`, `protocol`, `leaf` |
| `adapter` | L3 ⇔ L1 / 外部 | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | モデルと外部形式（`.jiku`、Markdown、OpenAPI、SQL DDL）の変換 | `catalog-index`, `catalog-contracts`, `protocol`, `core`, `leaf` |
| `tools` | Layer 4 | `src/tools/` | 整形・検査・行動差分・ドリフト検査・3-way マージ・テストオラクル出力・LSP（[spec/tooling.jp.md](spec/tooling.jp.md)） | `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |
| `visual` | Layer 4 | `src/visual/` | React ゼロの軽量 SVG（状態機械・判定表）と単体ビジュアル差分 HTML / ライブプレビュー | `catalog-index`, `adapter`, `protocol`, `core`, `leaf` |
| `cli` | Layer 4 | `src/cli.ts`, `src/wasm.ts` | 統合 `jiku` CLI および公開 WASM ブリッジ `@jiku-lang/jiku/wasm` | `visual`, `tools`, `adapter`, `catalog-index`, `protocol`, `core`, `leaf` |

## 定義を 1 か所に置く（Single Source of Truth）

| 知識 | 単一の正本 | 機械検証・派生先 |
| --- | --- | --- |
| コア構文・検証・JSON Schema エンジン | 純 Rust（`native/jiku-core`, `native/jiku-engine`）→ `wasm/jiku_wasm.wasm` | `test/wasm-ssot.test.ts`（薄ラッパー行数上限を自動強制）＋ `cargo test --workspace` |
| Layer 1 構文インベントリ | `JIKU_STATEMENT_KINDS`・`JIKU_EDGE_OPERATORS`・`JIKU_VALUE_KINDS`・`JIKU_TOKEN_KINDS`（`src/core/`） | `test/layer-guards.test.ts` |
| ページメタデータ定義 | `pageMetadataFields`・`specDocumentVersion`（`src/specs/protocol.ts`） | `spec/lowering.jp.md`・`test/spec-docs.test.ts` |
| 標準 6 ブロック一覧 | `blockManifest`（`src/specs/block-manifest.ts`） | JSON Schema・3-Way マージ・仕様書・SVG 描画 |
| 静的 JSON Schema | valibot スキーマから生成（`spec/document.schema.json`） | `test/layer-guards.test.ts` |
| 未使用コード排除 | `tsconfig.json`（`noUnusedLocals`/`noUnusedParameters`）＋ `test/code-health.test.ts` | 公開 API は `test/public-api.test.ts` 等で実行確認 |

## テストの階層と検証範囲

| 検証レイヤー | コマンド / 対象 | 主な検証内容 | CI |
| --- | --- | --- | --- |
| 層境界・仕様整合 | `bun run test`（`test/layer-guards.test.ts`, `test/spec-docs.test.ts`, `test/wasm-ssot.test.ts`） | L1 の 4 文凍結・薄 WASM ラッパー行数検証、`blockManifest` 整合、日英仕様書と Mermaid 図 SVG 変換 | 実行 |
| ミューテーション | `bun run test:mutation` / `bun run test:mutation:rust`（`scripts/mutation.ts`） | TS および Rust 正本の重要分岐を 1 件ずつ破壊し見逃しゼロを確認 | 実行 |
| サイトビルド・テスト | `bun run site:typecheck && bun test ./site/test && bun run site:build` | Zero-React 静的サイト・Mermaid SVG 描画・WASM 駆動 Playground の検証 | 実行 |
| エディタ連携 | `test/editors.test.ts` / `bun scripts/vscode-e2e.ts` | 本物の LSP＋ヘッドレス Neovim 検証（CI 実行）。VS Code 実機 E2E は手動実行（[editors/README.jp.md](editors/README.jp.md)） | Neovim のみ |
| Rust ネイティブ & WASM | `bun run build:wasm && cargo test --workspace --manifest-path native/Cargo.toml` | 純 Rust `jiku-core` / `jiku-engine` / `jiku-wasm` / ネイティブ CLI の整合検証 | 実行 |
