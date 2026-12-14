# Jiku v1.0 レイヤー設計仕様（4 層 + レジストリ）

[English](layers.en.md) · [日本語](layers.jp.md)

[4 層 + レジストリ構成](#1-4-層--レジストリ構成) · [Layer 1: Core Syntax](#2-layer-1-core-syntaxコア構文) · [Layer 2: Document Protocol](#3-layer-2-document-protocol文書プロトコル) · [Layer 3: Block Catalog](#4-layer-3-block-catalog-とパック分離) · [Registry と Layer 4](#5-layer-3-registry-と-layer-4ツール表示) · [受入基準と適合テスト](#6-変更の受入基準と適合テストの分離) · [レビューガイド](../docs/layer-review-guide.jp.md)

本書は、Jiku の言語仕様およびツール群を **4 つの層（Layer 1〜4）と外部語彙レジストリ（Layer 3+ Registry）** に分離し、それぞれの責務・依存方向・受入基準を定めます。要件 ID の接頭辞は `L-` です（[governance.md 第 1.1 節](./governance.jp.md#要件-id)）。PR レビュー時の実践的な判断手順と NG/OK 例は [レイヤー境界レビューガイド](../docs/layer-review-guide.jp.md) を参照してください。

---

## 1. 4 層 + レジストリ構成

Jiku は「**汎用的なテキスト構文の普及しやすさ**」と「**Git diff レビュー・AI 編集・専用レンダラーでの図表化**」を両立するため、仕様を単一の巨大な DSL にせず、安定度と責務の異なる層へ分離します。

```mermaid
flowchart TB
  L4["Layer 4: Tooling & Renderer (CLI / LSP / HTML・SVG / native lint)"]
  L3I["Layer 3: Catalog Index (SpecDocument 合成・マニフェスト・lint・要素マージ)"]
  L3B["L3 Pack: base (15種)"]
  L3S["L3 Pack: software (24種)"]
  L3E["L3 Pack: embedded (1種 / 5モード)"]
  REG["Layer 3+ Registry (cloud service ID 60種)"]
  L2["Layer 2: Document Protocol (ページ封筒・URI参照・? 未決・x- 拡張)"]
  L1["Layer 1: Core Syntax (4種の汎用文・字句・正規形・AST差分)"]

  L4 --> L3I
  L4 --> L2
  L4 --> L1
  L4 --> REG
  L3I --> L3B
  L3I --> L3S
  L3I --> L3E
  L3I --> L2
  L3I --> REG
  L3B --> L2
  L3S --> L2
  L3S --> REG
  L3E --> L2
```

| 層 | 名称 | 主な仕様書 | 変更頻度 | 依存してよい下位層 |
| --- | --- | --- | --- | --- |
| **Layer 1** | Core Syntax（コア構文） | [grammar.md](./grammar.jp.md), [governance.md 第 3 節](./governance.jp.md#3-ast-semantic-diff-仕様) | 極めて低い（破壊変更は `v2.0`） | なし |
| **Layer 2** | Document Protocol（文書プロトコル） | [lowering.md 第 1〜3・4.5 節](./lowering.jp.md), [references.md](./references.jp.md), [governance.md 第 2.3・4 節](./governance.jp.md) | 低い | なし（構文変換アダプタのみ Layer 1 を橋渡し） |
| **Layer 3** | Block Catalog（標準ブロック・パック） | [blocks.md](./blocks.jp.md), [lowering.md 第 4・6・7 節](./lowering.jp.md), [document.schema.json](./document.schema.json) | 中（`v1.x` で後方互換に追加可） | Layer 2（`software` パックのみ Registry 可） |
| **Layer 3+** | Registry（外部語彙レジストリ） | [lowering.md 第 5 節](./lowering.jp.md#5-組み込み-service-id-一覧全-60-種) | 外部事情で独立に増加 | なし |
| **Layer 4** | Tooling & Renderer（ツール・表示） | [tooling.md](./tooling.jp.md), [governance.md 第 6 節](./governance.jp.md#6-表示renderer要件), [i18n.md](./i18n.jp.md) | 高い | Layer 1〜3, Registry |

- **L-1** 仕様と参照実装の依存グラフは上の表の方向に厳密に従う非巡回有向グラフ（DAG）でなければならず、上位層から下位層への逆依存や循環依存を設けてはなりません（**MUST NOT**）。
- **L-2** 参照実装に新しい仕様モジュールを追加するときは、暗黙の既定層に落とさず、所属する層を明示的に分類しなければなりません（**MUST**）。

参照実装: 層分類と依存 DAG は `test/code-health.test.ts`、境界インポートは `test/boundaries.test.ts` が検査します。

---

## 2. Layer 1: Core Syntax（コア構文）

Layer 1 は、人が 30 秒で全体像を把握でき、他言語で小さなパーサーとして再実装できる最小の構文核です。メンタルモデルは次の 3 要素に収まります。

- **骨格**: `[spec KEY] "タイトル"`（文書ヘッダ）、`[[type #id]] "見出し"`（ブロック）、`[kind #id | "key"] "見出し"`（子セクション）
- **4 種の文プリミティブ**: `property`（`key = value`）、`edge`（有向 `->`・無向 `--`）、`pipe_row`（`| ... |`）、`pipe_sep`（`| --- |`）
- **10 種の値リテラル**: `string`（単一行 / `"""lang` 生テキストフェンス）、`number`、`boolean`、`null`、`tbd`（`?`）、`ref`（`&...`）、`symbol`、`list`、`tuple`、`object`

- **L-3** `v1.0` の Layer 1 文プリミティブは `property`・`edge`（演算子 `->`・`--`）・`pipe_row`・`pipe_sep` の 4 種に固定しなければなりません（**MUST**）。単一ブロック専用の文や、文頭キーワードの意味に依存するソフトキーワード先読みを追加してはなりません（**MUST NOT**）。
- **L-4** `property` 以外の文プリミティブは、性質の異なる **2 つ以上の標準ブロック** で再利用される汎用構造に限らなければなりません（**MUST**）。`v1.0` では `edge` が 7 種、`pipe_row` / `pipe_sep` が 3 種の標準ブロックで再利用されます。
- **L-5** Layer 1 の字句解析・構文解析・正規整形・AST 意味差分は、完全にスキーマ非依存でなければなりません（**MUST**）。標準ブロック種別名、クラウドサービス ID、`spec://`・`code://` スキーム名を参照してはならず（**MUST NOT**）、任意の `[[custom_type #id]]` や `[[x-org.name #id]]` を受理してべき等に整形・差分比較できなければなりません（**MUST**）。
- **L-6** Layer 1 の構文解析はトークン列のみを入力としなければならず、生ソース文字列のスライス復元や、正規整形からの字句解析器再呼び出しを行ってはなりません（**MUST NOT**）。

参照実装: `src/core/` 配下のトークン（26 種）・値（10 種）・文（4 種）・エッジ演算子（2 種）の凍結と語彙非混入は `test/layer-guards.test.ts` が検査します。

---

## 3. Layer 2: Document Protocol（文書プロトコル）

Layer 2 は、どの領域のブロックを載せるかに関係なく、すべての Jiku 仕様ページに共通する封筒と参照・未決・拡張の規約です。

- **ページ封筒**: `version = 1`、`spec_key`、`title`、任意メタデータ 8 項目（`type`・`group_key`・`parent_key`・`sort_order`・`doc_status`・`source_commit`・`description`・`lang`）、順序付き `blocks[]`
- **共通値と制約**: `id`・`text`・`markdownBody`・`percent`・`jsonValue`・予約キー（`__proto__` / `prototype` / `constructor`）拒否
- **参照とアセット**: `&...` リテラルの URI 解決（`spec://`, `code://`, `http(s)://`, `asset:`）とファイル名制約（[references.md](./references.jp.md)）
- **未決値 `?`**: `allowTbd: false`（既定）では `JIKU_UNRESOLVED_TBD` エラー、`allowTbd: true` では `tbdItems[]` へ収集して任意項目を省略
- **拡張ブロック `x-`**: `^x-[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$` に一致する未知種別を `properties` / `sections` として未検証保持し、`JIKU_EXTENSION_BLOCK` 警告を報告

- **L-7** Layer 2 のプロトコル定義は、特定の標準ブロック種別（Layer 3）および外部語彙レジストリ（Layer 3+ Registry）に依存してはなりません（**MUST NOT**）。
- **L-8** ページレベルの 3-way マージ（メタデータ競合・ブロック順序解決・作成／削除／不正入力／不正結果の競合判定）は Layer 2 の規約として動作し、要素単位マージ対象外のブロックおよび `x-` 拡張ブロックは常にブロック単位の競合判定へフォールバックしなければなりません（**MUST**）。
- **L-9** ページメタデータの一覧と正規出力順は単一の正本から導出し、変換・マージ・パッチ・仕様書（[lowering.md 第 3.1 節](./lowering.jp.md#31-ページメタデータspecdocument-トップレベル)）を一致させなければなりません（**MUST**）。

参照実装: `src/specs/protocol.ts`・`src/specs/block-fields.ts`・`src/specs/html-mock-policy.ts`・`src/specs/spec-uri.ts`・`src/specs/spec-metadata.ts`・`src/specs/group-key.ts`・`src/specs/markdown-images.ts` が Layer 2 に属します。

---

## 4. Layer 3: Block Catalog とパック分離

Layer 3 は、Layer 1 の 4 種の文と Layer 2 のページ封筒の上に構築される標準 40 種のブロック語彙です。領域の肥大化と結合を防ぐため、標準ブロックを次の 3 パックに分割します。

| パック | ブロック数 | 対象領域 | 含まれるブロック `type` |
| --- | --- | --- | --- |
| **`base`** | 15 | 領域非依存の汎用文書・表・判定表・図版 | `markdown`, `callout`, `html`, `split_view`, `links`, `disclosure`, `checklist`, `open_questions`, `glossary_items`, `code_tabs`, `image`, `diagram`, `compare`, `table`, `decision_table` |
| **`software`** | 24 | 業務システム・API・DB・画面遷移・画面レイアウト・運用・構成図 | `error_definition`, `event_contract`, `field_definitions`, `runbook`, `config_definitions`, `requirements`, `impact_analysis`, `record_layout`, `acceptance_criteria`, `api_operation`, `use_case`, `slo_targets`, `decision_record`, `report_layout`, `screen_layout`, `state_transitions`, `screen_flow`, `data_model`, `job_flow`, `crud_matrix`, `permission_matrix`, `architecture`, `swimlane`, `data_flow` |
| **`embedded`** | 1（5 モード） | 組み込みファームウェア・ハードウェア設計図 | `embedded_diagram`（`timing` / `bits` / `execution` / `memory` / `communication`） |

- **L-10** Layer 3 の各ブロックパック（`base`・`software`・`embedded`）は、互いに直接依存してはなりません（**MUST NOT**）。複数パックで共有する基本型・述語は Layer 2 に配置しなければなりません（**MUST**）。なお、`base` パックのブロック（例: `html.fields`）が他パックのブロック種別を指し得る任意の同一ページ内ブロック ID フィールドを持つ場合、パック自体は他パックのスキーマを参照せず、参照先の種別整合は全パックを統合するカタログ索引層で検証します。
- **L-11** すべての標準ブロックは、以下のスキーマ衛生規約を満たさなければなりません（**MUST**）。
  1. 固定プロパティキーはすべて `snake_case`（`/^[a-z][a-z0-9_]*$/`）である。
  2. 固定プロパティを持つすべてのオブジェクトは閉じている（未定義キーを禁止する）。
  3. 複数のスキーマ形状を持つブロックは明示判別子（`mode` または `format`）による判別共用体である（`architecture`・`data_model`・`data_flow`・`state_transitions`・`embedded_diagram`・`record_layout` の 6 種）。
  4. 表示制御オプションはデータ本体から分離し、`display.*` に格納する。
  5. 同一の意味を表す別名キー・別名セクション・省略記法を持たない（[governance.md 第 2.2 節](./governance.jp.md#22-記法は-1-通り)）。
- **L-12** 新しい標準ブロックを追加するときは Layer 1 の構文を変更せず、既存の 4 種の文プリミティブと `[section]`・ドットパスプロパティの組み合わせで表現しなければなりません（**MUST**）。
- **L-13** 全標準ブロックのメタデータ（所属パック、Lowering 分類 `6 + 12 + 12 + 10 = 40`、判別子とバリアント一覧、使用する Layer 1 文種別、要素マージ対応 21 種）は単一のブロックマニフェストに集約し、JSON Schema・マージ実装・表示ラベル・作例・[blocks.md](./blocks.jp.md)・[lowering.md](./lowering.jp.md) と常に一致させなければなりません（**MUST**）。

参照実装: 単一正本は `src/specs/block-manifest.ts`、各パックは `src/specs/{base-blocks,diagram-tones}.ts`（`base`）・`src/specs/{catalog-blocks,contracts,data-model-keys,design-blocks,flow-blocks,patterns,screen-layout-areas}.ts`（`software`）・`src/specs/embedded/`（`embedded`）です。

---

## 5. Layer 3+ Registry と Layer 4（ツール・表示）

外部サービスの名称やアイコン語彙は、言語文法や文書プロトコルとは異なる速度で変化します。また、CLI やレンダラーは仕様の消費者であり、仕様の意味を上書きしてはなりません。

- **L-14** クラウドサービス ID（[lowering.md 第 5 節](./lowering.jp.md#5-組み込み-service-id-一覧全-60-種)、全 60 種）のような外部語彙は Layer 3+ Registry として独立させ、他モジュールへの内部依存を持ってはなりません（**MUST NOT**）。Layer 1・Layer 2・`base` パック・`embedded` パックから Registry を参照してはなりません（**MUST NOT**）。
- **L-15** Layer 4（CLI・LSP・エディタ・HTML/SVG レンダラー・ネイティブ lint）は、Layer 1〜3 の検証契約をバイパスする独自構文・別名救済・暗黙のフォールバック解釈を導入してはなりません（**MUST NOT**）。また、レンダラーはすべての標準ブロックを専用表示で描画し、未知ブロック／拡張ブロックの汎用フォールバックに落としてはなりません（**MUST NOT**）。レンダラー内部の一時的な UI 状態（開閉・ズーム・選択中タブ等）を Layer 3 の必須フィールドへ持ち込んではなりません（**MUST NOT**）。

参照実装: Registry は `src/specs/cloud-services.ts`、Layer 4 は `src/tools/`・`src/ui/`・`src/renderer/`・`src/render.tsx` です。

---

## 6. 変更の受入基準と適合テストの分離

他言語実装が「Layer 1 パーサーだけ」「プロトコルマージだけ」「標準カタログ全体」のように必要な層だけを独立に検証できるよう、適合テストデータも層別に分離します。

| ディレクトリ | `layer` 値 | 含まれるスイート | 検証対象 |
| --- | --- | --- | --- |
| `spec/conformance/core/` | `"L1-core"` | `valid.json`, `invalid.json`, `diff.json` | Layer 1 字句・構文・正規形・AST 意味差分 |
| `spec/conformance/protocol/` | `"L2-protocol"` | `merge.json` | Layer 2 ページ封筒・順序解決・3-way マージ |
| `spec/conformance/catalog/` | `"L3-catalog"` | `valid.json`, `invalid.json`, `lint.json`, `decision.json`, `logic.json` | Layer 3 ブロック写像・検証・設計品質 lint・判定表評価・実行ロジック検証（モデル検査／クロス実行／行動差分／テストオラクル） |

- **L-16** `spec/conformance/` 配下のすべての JSON スイートは、`specVersion` に加えてディレクトリと一致する `layer`（`"L1-core"` / `"L2-protocol"` / `"L3-catalog"`）を宣言しなければなりません（**MUST**）。`core/` 配下のテストは標準ブロックのスキーマ検証に依存してはなりません（**MUST NOT**）。

### 変更種別ごとの配置先とバージョニング基準

| 提案内容 | 配置先 | 版への影響 | 必須条件 |
| --- | --- | --- | --- |
| 新しい文プリミティブ・演算子・トークン | Layer 1 | メジャー版（`v2.0`） | 2 種以上の標準ブロックでの再利用、`property` + `[section]` では本質的に表現できない証明、[rationale.md](./rationale.jp.md) 改訂 |
| 新しいページメタデータ・URI スキーム | Layer 2 | マイナー版（任意追加）または `v2.0` | 全領域・全パックに共通する事実であること |
| プロジェクト固有の実験的ブロック | `x-` 拡張 | 版を変えない | 名前空間付き `x-<org>.<name>` を使用 |
| 汎用的な新標準ブロック（文書・表系） | Layer 3 `base` | マイナー版（`v1.x`） | 領域固有語彙を含まないこと、L1 無変更 |
| 領域固有の新標準ブロック | Layer 3 `software` / `embedded` / 新パック | マイナー版（`v1.x`） | 他パック非依存、L1 無変更、マニフェスト・仕様書・作例・適合テスト・レンダラー同時追加 |
| 新しいクラウド `service` ID | Layer 3+ Registry | マイナー版（`v1.x`） | `lowering.md` 第 5 節の表と SVG アイコン同時更新 |
| 表示スタイル・検索・シミュレーター改善 | Layer 4 | 実装パッケージのみ | 文書スキーマと正規形を変更しないこと（必要時は `display.*` に任意追加） |
