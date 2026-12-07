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

- 孤立サロゲートを受理する実装では、生テキストフェンスに書けない値を JSON クォートで出力し、UTF-8 に保存して再読込したときの値を保持します。

- 単一リスト型の対象フィールドに配列以外を指定した原稿と、図の同じ種類・ID の注釈を重複定義した原稿を整形前に拒否します。

- 受け入れケースを `&SPEC#block.case` で直接参照できます。同一ブロックの異なるシナリオでケース ID を再利用していた原稿は、各ケースに一意な ID を付けてください。

- 判定表の条件で全件一致を表す値を `"*"` に統一しました。以前のシミュレーターで `"任意"`・`"該当なし"`・`"any"`・各種ダッシュなどを全件一致に使っていた原稿は、そのセルを `"*"` に変更してください。

- 別記法を削除しました。`[spec #KEY]`、`table` / `decision_table` の配列形式と `row` / `rule` 文、`[item]` などのセクション別名は受理しません（[governance.md 第 2.2 節](./governance.jp.md#22-記法は-1-通り)）。
- `//` コメントを AST と正規形に残すようにしました。コメントを含む文書の正規形が変わります（[grammar.md 第 3.5 節](./grammar.jp.md#35-正規形規約canonical-formatting-rules) 規則 8）。

### 追加

- `embedded_diagram` / `communication` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `memory` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `execution` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- `embedded_diagram` / `bits` ([組み込み設計例](../examples/embedded-sensor.jiku)).

- 意味差分の未決パスで、ドットや角括弧を含む単一キーを識別できるようにしました。

- 物理テーブルの `col` 宣言の並べ替えを意味差分に含めます。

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

### 文書

- 単一リスト型ブロックと API 操作の変換表を、削除済みセクション別名の規則に合わせました。

- 規範節から参照実装の内部の語を除きました（[governance.md 第 1.1 節](./governance.jp.md#11-規範的normative節と参考informative節)）。
- 国際化の方針（[i18n.md](./i18n.jp.md)）と、設計判断と非目標（[rationale.md](./rationale.jp.md)）を追加しました。
- 旧記法からの移行ガイド（[migration.md](./migration.jp.md)）と、要件 ID（`R-`・`T-`・`I-`。[governance.md 第 1.1 節](./governance.jp.md#要件-id)）を追加しました。
- 静的 JSON Schema に `$id` を付けました。
