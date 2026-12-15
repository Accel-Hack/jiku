# Jiku 開発・ドキュメント作成ガイドライン（AGENTS.md）

人・AI エージェント共通のリポジトリ規約です。文章で長く書かず、**図・表・フロー図・実行可能な検証**を優先します。

---

## 1. ドキュメント記述規則（Visual-First / 脱・長文）

ドキュメントや公式サイトの文面を追加・更新するときは、次の規則を守ります。

### 1.1 情報タイプ別の表現ルール

| 伝えたい内容 | 優先して使う表現 | 避ける表現 |
| --- | --- | --- |
| 処理フロー・CI・変換パイプライン・依存方向 | ` ```mermaid `（`flowchart` / `sequenceDiagram`） | 手順や関係性を段落で長々と説明する |
| 比較・選択肢・分類・引数・終了コード・制約 | Markdown テーブル | 説明文や長い箇条書きの羅列 |
| 状態遷移・データ構造・スケジュール | ` ```mermaid `（`flowchart` / `erDiagram` / `gantt`）または `.jiku` 例 | 文字だけの遷移・構造説明 |
| 規範要件（`spec/*.md`） | 冒頭の全体図・早見表 ＋ 要件 ID（`R-`/`T-`/`I-`/`L-`）付きの簡潔な規範文 | 背景話と規範要件を長い段落に混在させる |

### 1.2 簡潔さの基準（文章まみれ防止）

| 項目 | ルール |
| --- | --- |
| 冒頭構成 | README・ガイド・主要仕様書は、**最初の画面内に全体図（Mermaid）または要約表**を置く |
| 段落の長さ | 1 段落は原則 **2〜3 文・160 文字以内**（英語は 2〜3 文・40 語前後） |
| 連続段落の禁止 | 図・表・コード・箇条書きを挟まずに **説明段落を 3 つ以上連続させない** |
| 表の統一・重複禁止 | 同一セクションに**画像化した表と Markdown 表を二重配置しない**。表と表を直接つなげず見出し・ラベルで区切り、公式サイトは共通のコバルト系テーブルデザインを使う |
| サイト UI 文面 | 公式サイト（`site/src/i18n.ts`）のリード文・カード本文は **1〜2 行でスキャンできる短文**に絞る |
| 規範の保全 | `spec/*.md` の `MUST` / `MUST NOT` / `SHOULD`・要件 ID・診断コードは削らず、冗長な前置きだけを図表に置き換える |

### 1.3 Mermaid 互換ルール（GitHub ＋ `jiku-lang.com` 両対応）

公式サイト（`site/src/markdown-docs.tsx`）は、ドキュメント内の ` ```mermaid ` ブロックを Jiku 内蔵レンダラー（`renderMermaidSourceToSvgTemplate`）でビルド時にインライン SVG 化します。

| 項目 | 許可（SVG 描画される） | 禁止（フォールバック／描画崩れの原因） |
| --- | --- | --- |
| 図の種類 | `flowchart TD/LR`, `sequenceDiagram`, `erDiagram`, `gantt` | `mindmap`, `timeline`, `quadrantChart` などの拡張図 |
| ノード・辺 | `[...]`, `(...)`, `([...])`, `{...}`, `[(...)]`, `-->`, `-.->`, `==>`, `\|ラベル\|` | `classDef`, `class`, `style`, `linkStyle`, `click`, `&` 同時結合 |
| グループ | `subgraph id["ラベル"] ... end` | `subgraph` 内の `direction` 指定、ノード ID との重複 ID |
| 改行 | ノードラベル内の `<br/>` | 生 HTML タグの埋め込み |

> すべてのドキュメント内の ` ```mermaid ` ブロックが内蔵 SVG レンダラーでエラーなく描画できることを `test/spec-docs.test.ts` が自動検証します。

### 1.4 日英・入口ページの同期

| ファイル群 | 同期ルール | 検証 |
| --- | --- | --- |
| `README.{md,en.md,jp.md}` | `README.md` は `README.en.md` と完全一致。先頭 `.jiku` 例は `examples/verify-quickstart*.jiku` と一致 | `test/readme.test.ts` |
| `ARCHITECTURE.{md,en.md,jp.md}` | `ARCHITECTURE.md` は `ARCHITECTURE.en.md` と完全一致 | `test/readme.test.ts` |
| `docs/<name>.{md,en.md,jp.md}` | `docs/<name>.md` は `docs/<name>.en.md` と完全一致 | `test/readme.test.ts` |
| `spec/<name>.{md,en.md,jp.md}` | 日本語版（`.jp.md`）が正本。見出しを変えたら `bun scripts/spec-index.ts` で `.md` を再生成し、`.en.md` の節番号・要件 ID・診断コードを揃える | `test/spec-docs.test.ts`, `test/spec-editions.test.ts` |

---

## 2. アーキテクチャ境界（4 層 + レジストリ）

コード変更時は [ARCHITECTURE.jp.md](ARCHITECTURE.jp.md)・[spec/layers.jp.md](spec/layers.jp.md)・[docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md) の依存方向を守ります。

```mermaid
flowchart LR
  L1["Layer 1: core<br/>汎用構文・正規形・差分"]
  L2["Layer 2: protocol<br/>封筒メタデータ・URI・x-拡張"]
  REG["Registry<br/>外部語彙 60種"]
  L3["Layer 3: catalog<br/>base / software / embedded"]
  L4["Layer 4: tools & renderer<br/>CLI・LSP・HTML/SVG描画"]
  L3 --> L2
  L3 --> REG
  L4 --> L3
  L4 --> L1
```

---

## 3. 変更後の標準チェック

| 目的 | コマンド |
| --- | --- |
| 型チェック（本体＋サイト） | `bun run typecheck && bun run site:typecheck` |
| 仕様索引の同期確認 | `bun scripts/spec-index.ts --check` |
| 単体・仕様・サイトテスト | `bun run test && bun test ./site/test` |
| サイトビルド確認 | `bun run site:build` |
| ミューテーション／ブラウザ E2E | `bun run test:mutation` / `bun run test:e2e` |
| Rust ネイティブ実装 | `cargo test --locked --manifest-path native/Cargo.toml -p jiku-core` |
