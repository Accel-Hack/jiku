# Jiku 言語仕様 変更履歴

[English](CHANGELOG.en.md) · [日本語](CHANGELOG.jp.md)

本書は、言語仕様（`spec/` 配下）の改訂を記録します。版の付け方と改訂の手続きは [governance.md 第 2 節](./governance.jp.md#2-バージョニング互換性拡張性ポリシー) に従います。参照実装パッケージの変更は記録しません。

各版の項目は次の区分で書きます。

- **破壊的変更**: 既存の有効な文書を拒否する、または正規形を変える変更（メジャー版でのみ行う）
- **追加**: 既存の有効な文書を壊さない構文・ブロック・フィールド・診断の追加
- **変更**: 規範の明確化や、診断の重大度・判定の変更
- **削除**: 構文・フィールド・診断の削除
- **文書**: 規範に影響しない説明の追加・修正

## [1.0] - 未公開

v1.0 の正式公開前に、仕様書の欠落を埋め、別記法を削除しました。

### 破壊的変更

- **Layer 1 コア構文の汎用 4 プリミティブ化（Plan A）**: 単一ブロック専用文 8 種（`perm`・`crud`・`state`・`journey`・`col`・`index`・`fk`・`relation`）、ソフトキーワード先読み 7 規則、専用トークン（`..`・`!`）、`pk` 別名、および `[journeys]` ラッパーを削除し、Layer 1 を `property`・`edge`（有向 `->` / 無向 `--`）・`pipe_row`・`pipe_sep` の 4 種に統一しました。対象 5 ブロック（`permission_matrix`・`crud_matrix`・`state_transitions`・`screen_flow`・`data_model`）の書き換え手順は [migration.md 第 6 節](./migration.jp.md) を参照してください。`SpecDocument` JSON 表現は変わりません。
- **適合テストの層別ディレクトリ分離**: `spec/conformance/` を `core/`（`L1-core`）・`protocol/`（`L2-protocol`）・`catalog/`（`L3-catalog`）へ分離し、`layer2-valid.json` / `layer2-invalid.json` を `catalog/valid.json` / `catalog/invalid.json` へ改名しました。各ファイルに `layer` フィールドを必須化しました（[layers.md 第 6 節](./layers.jp.md#6-変更の受入基準と適合テストの分離)）。

- 孤立サロゲートを受理する実装では、生テキストフェンスに書けない値を JSON クォートで出力し、UTF-8 に保存して再読込したときの値を保持します。

- 単一リスト型の対象フィールドに配列以外を指定した原稿と、図の同じ種類・ID の注釈を重複定義した原稿を整形前に拒否します。

- 受け入れケースを `&SPEC#block.case` で直接参照できます。同一ブロックの異なるシナリオでケース ID を再利用していた原稿は、各ケースに一意な ID を付けてください。

- 判定表の条件で全件一致を表す値を `"*"` に統一しました。以前のシミュレーターで `"任意"`・`"該当なし"`・`"any"`・各種ダッシュなどを全件一致に使っていた原稿は、そのセルを `"*"` に変更してください。

- 別記法を削除しました。`[spec #KEY]`、`table` / `decision_table` の配列形式と `row` / `rule` 文、`[item]` などのセクション別名は受理しません（[governance.md 第 2.2 節](./governance.jp.md#22-記法は-1-通り)）。
- `//` コメントを AST と正規形に残すようにしました。コメントを含む文書の正規形が変わります（[grammar.md 第 3.5 節](./grammar.jp.md#35-正規形規約canonical-formatting-rules) 規則 8）。

### 追加

- `state_transitions` の宣言的不変条件（`[invariant #id]` / `forbid`）、`decision_table` の条件ドメイン宣言（`condition_domains`）と複数値セル（2 件以上の文字列リスト）、および 4 種の設計品質 lint ルール（`state_invariant_violation`・`decision_table_gap`・`api_example_invalid`・`glossary_avoid_term`、全 19 種）とプロジェクト横断 lint（他ページの判定表との受け入れケース照合・他ページの用語集禁止表記チェック）を追加しました（[lowering.md 第 4.4 節](./lowering.jp.md#44-図表マトリクス判定表ブロック10-種)・[第 6 節](./lowering.jp.md#6-設計品質-lint-ルール全-19-種)）。
- 宣言的データに対する実行ロジック検証（式言語を入れずに `decision_table`・`state_transitions`・`permission_matrix`・`acceptance_criteria` を決定論的に評価する軽量モデル検査・仕様内クロス実行・行動差分・テストオラクル出力）および 3 種の設計品質 lint ルール（`decision_table_conflict`・`state_unreachable_transition`・`acceptance_case_mismatch`）、適合テスト `spec/conformance/catalog/logic.json` を追加しました（[rationale.md](./rationale.jp.md#23-式条件分岐繰り返し)・[lowering.md](./lowering.jp.md#6-設計品質-lint-ルール全-19-種)）。
- `screen_layout` の `[region]` に局所 HTML スロット `kind = custom`（`source = """html ... """` と任意の `display.height`、40〜2000px）を追加しました。`<meta>` / `<base>` 拒否・`sandbox=""` iframe・CSP 保護を `html` ブロックと共有し、標準領域と通し（`flat` / `by_region`）で `data-field-id` 自動番号バッジ注入・iframe 外連動チップバー・lint・Markdown コードフェンス出力・3-way マージに対応します（[作例](../examples/screen-layout.jiku)・[blocks.md](./blocks.jp.md)・[lowering.md](./lowering.jp.md)）。
- `screen_layout` ブロック（`software` パック、標準 40 種目）を追加しました。CSS Grid 風の `areas` と `[region #id]` / `items`（`span`・`note` 対応）からインライン DOM/SVG ワイヤーフレームを描画し、`field_definitions` との `flat` / `by_region` 自動採番、`split_view` 双方向ホバー、Markdown 出力、3-way マージ、`undefined_field_id` / `unplaced_field_id` lint に対応します（[作例](../examples/screen-layout.jiku)・[blocks.md](./blocks.jp.md)・[lowering.md](./lowering.jp.md)）。
- `html` ブロックに任意の `fields` 参照（または `split_view` による自動バインド）、`sandbox=""` 維持の `data-field-id` 自動番号バッジ注入・iframe 外連動チップバー、および `undefined_field_id` / `unplaced_field_id` lint ルールを追加しました（[blocks.md](./blocks.jp.md)・[lowering.md](./lowering.jp.md)）。
- Layer 1 の `edge` 文に無向エッジ演算子 `--`（`op: "->" | "--"`）を追加しました（[grammar.md](./grammar.jp.md)）。
- 4 層 + レジストリの規範仕様（[layers.md](./layers.jp.md)、要件 ID `L-1`〜`L-16`）を追加し、Layer 3 パック（`base` 15 種・`software` 23 種・`embedded` 1 種）の独立と Layer 3+ Registry 分離を定めました。

- `embedded_diagram` / `communication` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `memory` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `execution` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `bits` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- 意味差分の未決パスで、ドットや角括弧を含む単一キーを識別できるようにしました。

- 物理テーブルの列宣言の並べ替えを意味差分に含めます（Plan A 移行後は `pipe_row` の順序比較で自然に処理されます）。

- マージ後のページが検証に失敗した場合は、修復用の候補と `invalid-result` 競合を返します。

- 復旧手順のステップなど、セクションの位置変更を意味差分で報告します。

- `embedded_diagram` / `timing` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- 拡張ブロック `x-<名前>`（名前空間付き `x-<組織>.<名前>`）と警告 `JIKU_EXTENSION_BLOCK`（[governance.md 第 2.3 節](./governance.jp.md#23-拡張性カスタムブロック未知属性)）。
- ページメタデータ `lang`（BCP 47）と表示要件 R-15（[i18n.md](./i18n.jp.md)）。
- 参照と名前解決の仕様（[references.md](./references.jp.md)）。
- 表示要件 R-1〜R-14 と Renderer プロファイル（[governance.md 第 6 節](./governance.jp.md#6-表示renderer要件)）。
- ツール連携仕様（終了ステータス、診断の出力、入力集合、LSP 連携）と Tooling プロファイル（[tooling.md](./tooling.jp.md)）。
- 適合テスト `merge.json` と `lint.json`、差分の期待値の全体比較（[grammar.md 第 4.2 節](./grammar.jp.md#42-コンフォーマンススイート形式specconformance)）。
- 改訂の手続きと標準ブロックの追加基準（[governance.md 第 2.4 節](./governance.jp.md#24-改訂の手続き)）。

### 変更

- **互換性に注意 — `field_definitions` 単独採番の飛び番解消**: 単独表示の番号バッジを配列位置 `index + 1` から `id` 付き行のみの連番（`1, 2, 3…`）に変更しました。途中に `id` なし行（見出し行等）を含み `split_view`（`display.link_by = annotation_number`）で `image` 注釈番号と照合していた既存文書は、後続行の番号が繰り上がるため `image` の `[annotation]` 番号を `id` 付き行の連番に合わせて見直してください（[blocks.md](./blocks.jp.md)）。
- 意味差分で、ID・キー・タイトルのない属性付きセクション（`[fk] { ... }` など）を位置ではなく正規形の属性で対応付けるようにしました。前方に節を追加・削除しても、無関係な外部キー同士が対応付けられなくなります（[governance.md](./governance.jp.md)）。

### 文書

- PR レビュー向けの [レイヤー境界レビューガイド](../docs/layer-review-guide.jp.md) を追加し、`ARCHITECTURE.md` / `README.md` / `rationale.md` を 4 層 + レジストリ構成に更新しました。
- `lowering.jp.md` 第 4 節の合計式（`6 + 12 + 11 + 10 = 39`）と `blocks.{jp,en}.md` の `embedded_diagram` 記載漏れ・判別子一覧（6 種）を修正しました。

- 単一リスト型ブロックと API 操作の変換表を、削除済みセクション別名の規則に合わせました。

- 規範節から参照実装の内部の語を除きました（[governance.md 第 1.1 節](./governance.jp.md#11-規範的normative節と参考informative節)）。
- 国際化の方針（[i18n.md](./i18n.jp.md)）と、設計判断と非目標（[rationale.md](./rationale.jp.md)）を追加しました。
- 旧記法からの移行ガイド（[migration.md](./migration.jp.md)）と、要件 ID（`R-`・`T-`・`I-`・`L-`。[governance.md 第 1.1 節](./governance.jp.md#要件-id)）を追加しました。
- 静的 JSON Schema に `$id` を付けました。
