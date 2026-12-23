# Jiku の仕様ページと標準ブロック（全 6 種）

[English](blocks.en.md) · [日本語](blocks.jp.md)

[最初の1ページ](#最初の1ページ) · [よく使うブロック](#よく使うブロック) · [全6種の標準ブロック](#全6種の標準ブロックリファレンス) · [検証と診断](#検証と診断) · [構文仕様](./grammar.jp.md) · [Layer 2 変換仕様](./lowering.jp.md) · [適合性・運用仕様](./governance.jp.md)

## 最初の1ページ

Jiku は **Markdown 埋め込み（` ```jiku ` フェンス）** と **独立 `.jiku` ファイル** の両方を第一級に扱います。次の原稿を `ORDER-001.jiku`（または Markdown 内の ` ```jiku ` ブロック）として保存し、`jiku lint` で状態機械・判定表・受け入れ条件を検証できます。

```jiku
[spec ORDER-001] "注文と配送"
version = 1

[[decision_table #shipping]] "送料ルール"
hit_policy = unique
condition_domains."会員区分" = ["通常", "有料"]
condition_domains."注文金額" = ["5000円未満", "5000円以上"]
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "通常" | "5000円以上" => "無料" |
| "通常" | "5000円未満" => "550円" |
```

環境の準備と実行手順は [README](../README.jp.md) を参照してください。

<a name="4-基本的な使い方"></a>

## よく使うブロック

仕様ページ先頭に `[spec <SPEC_KEY>] "<タイトル>"` とページメタデータ（`version = 1`、`type`・`group_key`・`parent_key`・`sort_order`・`doc_status`・`source_commit`・`description`・`lang`）を置き、`[[<block_type> #<block_id>]] "<見出し>"` で標準 6 ブロックまたは `x-` 拡張ブロックを並べます。

Markdown ファイル（`.md` / `.markdown`）内に ` ```jiku ` フェンスを埋め込む場合、`[spec ...]` ヘッダは省略でき、YAML frontmatter の `spec_key` またはファイル名から自動補完されます（作例: [order-spec.md](../examples/order-spec.md)）。

<a name="55-表判定表table--decision_table-パイプ表構文"></a>

### 判定表とパイプ表構文

- `decision_table` は条件列と結果列を `=>` で区切り、必要なら行末に `{ reason = "..." }` を付けます。結果列見出しを省略（単一デフォルト結果列）する場合は `| "条件1" | "条件2" => |` とします。
- 数値・比較条件には `<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b` の区間・不等式述語が使え、`hit_policy = unique` / `any` の衝突検査および `condition_domains` 網羅性検査の対象になります。
- `data_model`（`mode = physical`）のカラム一覧も 4 列パイプ表 `| "name" | "type" | "nullable" | "description" |` で記述します。セルはすべて厳格な Jiku 値であり、`? "未決メモ"` や `&SPEC#id` もそのまま埋め込めます。

```jiku
[[decision_table #approval_rules]] "承認ルート判定表"
hit_policy = first
| "申請金額" | "申請者ロール" => "承認者" | "経理通知" |
| --- | --- => --- | --- |
| "< 100000" | "一般" => "チーム長" | "不要" |
| ">= 100000" | "一般" => "部長" | "必須" | { reason = "高額決裁規程に従う" }
```

<a name="6-全-40-種ブロック対応リファレンス"></a>

## 全6種の標準ブロックリファレンス

標準カタログは、機械検証・行動差分・テストオラクル生成に直結する **2 パック・全 6 種** に厳選しています（全 6 種と `x-` 拡張の総合例: [jiku-showcase.jiku](../examples/jiku-showcase.jiku)、3 文書相互参照カタログ: [spec-catalog](../examples/spec-catalog/README.jp.md)）。

| パック | ブロック `type` | Jiku での主構文 |
| --- | --- | --- |
| **`core`**（振る舞い 4 種） | `state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria` | `[flag #id]` / `[axis #id]` / `[state #name]` / `[invariant #id]` / `from -> to : "ev"`, `\| "条件" => "結果" \|`, `[role #id]` + `[action]` + `permissions.<role>`, `[scenario]` + `[case #id]`（`input."項目" = 値`） |
| **`contracts`**（契約 2 種） | `api_operation`, `data_model` | `[param "name"]` / `[request_body]` / `[response "200"]` + `[header "name"]`, `[group #id]` / `[table #name]`（`primary_key` + 4 列パイプ表）+ `[index #name]` + `[fk]` / `[entity #id]` + `a -- b : "関連"` |

### よくある用途と使い分け

| 用途 | 使うブロック | 機械検証・差分での強み |
| --- | --- | --- |
| ライフサイクル・多軸状態・時相不変条件 | `state_transitions`（`mode: single \| multi`） | BFS ＋ ROBDD 記号モデル検査でデッドロック・発火不能遷移・禁止／先行条件／到達可能性／不可逆不変条件違反・最短反例トレースを検出 |
| 業務ルール・料金・承認条件 | `decision_table` | `hit_policy` 衝突・`condition_domains` 未カバー（区間述語含む）・行動差分・オラクル生成 |
| ロール × 操作のアクセス制御 | `permission_matrix` | ロール重複検出・ロール別権限マトリクス差分・権限テストケース抽出 |
| Given-When-Then と入出力例 | `acceptance_criteria` | 参照先 `decision_table` とのクロス実行で仕様内の矛盾を自動検出 |
| HTTP API 契約・入出力スキーマ | `api_operation` | パスパラメータ整合・JSON Schema と `example` の適合検証・OpenAPI ドリフト検出 |
| 物理テーブル / 論理 ER モデル | `data_model`（`mode: physical \| logical`） | PK/FK/一意索引整合・SQL DDL 変換＆ドリフト検出・大規模 ER（[作例](../examples/data-model-large.jiku)） |
| 製品固有ブロック・独自メタデータ | `x-<org>.<name>` / `JikuBlockPack` | Layer 1/2 の構文と 3-way マージを保ったままプラグインパックで検証・描画を拡張 |

項目参照は `spec://ページ#ブロック.項目ID`、物理列は `spec://ページ#ブロック.テーブル.列` と書きます。参照先の一覧・URI 規則・実在検証は [参照と名前解決](./references.jp.md) にまとめています。

### ブロックごとの入力項目

各ページは `version = 1`、一意なキー、タイトル、1 個以上の順序付きブロックを持ちます。キーとブロック ID は英字で始まる英数字・ハイフン・下線です。詳細な型・文字数・`.jiku` ⇔ JSON 写像は [Layer 2 変換仕様](./lowering.jp.md) および [文書スキーマ](./document.schema.json) を参照してください。

#### 設計規約（全 6 種ブロック共通）

- **全キー完全 `snake_case`**: `request_body`・`hit_policy`・`menu_group` 等を含めすべて `snake_case` で統一します。
- **人向け見出し・ラベルは `title`、物理／技術識別子は `name`**: ロール・シナリオ・エンティティ等の表示名は `title`、SQL テーブル名／列名・HTTP パラメータ名・状態名等の技術識別子のみ `name` を使います。
- **複数モードを持つブロックは明示判別子（`mode`）**: `data_model`（`mode: physical | logical`）・`state_transitions`（`mode: single | multi`）の 2 ブロックは判別子による厳格な判別共用体で検証します。
- **表示設定の分離**: データ本体と切り離し、各ブロックの `display`（`menu_group`・`view`）に集約します。

| `type` | 必須・主要フィールドと制約 |
| --- | --- |
| `state_transitions` | `mode`（`single` / `multi`）。`single` は `transitions`（`from`, `event`, `to`、任意 `guard`, `requires`, `set_flags`, `sync`, `decision_ref`, `decision_outcome`, `allowed_roles`, `ref`）と任意 `initial`, `terminal`, `states`, `creation_transitions`。`multi` は 2〜8 個の `axes`（一意な `id`・`title`）。両モードで任意 `flags`（1〜50 件）と `invariants`（`[invariant #id]`、1〜50 件：`forbid` / `precedence` / `eventually` / `irreversible` のいずれか 1 種）を指定可能 |
| `decision_table` | 1 列以上の `conditions` と `rules`（`values`: 文字列・`"*"`・または 2 件以上の重複・`"*"` なし文字列リスト、`outcomes`、任意 `reason`）。任意 `outcome_columns`・`description`・`hit_policy`（`first` / `unique` / `any` / `collect`）・`condition_domains` |
| `permission_matrix` | 1〜50 件の `roles`（一意 `id`・`title`）と 1〜200 件の `actions`（`action`, `permissions` マップ［全ロール網羅］、任意 `condition`・`ref`） |
| `acceptance_criteria` | 1〜200 件の `scenarios`（`title`, `given`, `when`, `then`、任意 `ref`・`cases`）。各 `case` はブロック内一意の `id`（`#<block>.<case>` で参照可能）、1〜200 件の `inputs`、`expected`、任意 `requirement_ref` を持つ |
| `api_operation` | `method`（HTTP メソッド）、`/` 始まりの `path`、1 件以上の `responses`（`100`〜`599` または `default`、`description`、任意 `error_ref`, `headers`, `content`）。任意 `description`, `authentication`, `common_response_refs`, `parameters`（パスパラメータは `path` の `{placeholder}` と 1 対 1 一致・必須）, `request_body` |
| `data_model` | `mode = physical`: 1〜200 件の `tables`（SQL 名 `name`、`columns` 4 列パイプ表［末尾 `{ default, check, enum, ref }` 可］、`primary_key`［非 NULL］、任意 `indexes`, `foreign_keys`, `group`, `scope`）と任意 `groups`（1〜50 件）。`mode = logical`: 1〜200 件の `entities`（`id`, `title`、任意 `description`, `attributes`, `ref`）と `relations`（`from`, `to`, `title`, `from_count`, `to_count`） |

## 検証と診断

下書きの `?` を一覧にしたいときは `validateSpecJiku`、確定した原稿を読み込むときは `parseSpecJiku` を使います。

`@jiku-lang/jiku/spec-blocks` は次の入口を提供します。

| API | 用途 |
| --- | --- |
| `parseSpecJiku(source)` | 厳格パース＆全 6 種のスキーマ検証（未決 `?` 残存・構文エラー・ドメイン不変条件違反を行・列・パス付きで拒否） |
| `validateSpecJiku(source, { allowTbd? })` | 構造化診断（`valid`, `document?`, `ast`, `diagnostics[]`, `tbdItems[]`, `references[]`）を返す（詳細は [Layer 2 変換仕様](./lowering.jp.md#21-未決リテラル-tbd)） |
| `formatSpecJiku(doc)` / `formatBlockJiku(block)` | `SpecDocument` / `Block` を正規形 `.jiku` 文字列へ決定論的シリアライズ |
| `diffSpecJiku(before, after)` | 2 つの `.jiku` 文書間の AST セマンティック差分（改題・移動・未決解決・影響参照）を算出 |

<a name="72-ast-semantic-diff"></a>

### ブロック ID で差分を読む

`@jiku-lang/jiku/spec-blocks` の `diffSpecJiku(before, after)`（コア関数 `diffJikuAst`）は、不変 ID と構文リテラルを基に以下を構造化して返します。

- ブロックの追加・削除・**改題（`renamed`）**・**順序移動（`moved`）**・種別変更
- 子セクション（`[table #orders]`, `[axis #payment]` 等）単位の増減・変更行（パイプ行は 1 セル変更 = 1 行差分）
- 未決項目 `?` の新規追加・メモ更新・**確定（`resolved`）**（プロパティ・エッジ・パイプ行を含む）
- 変更ブロック内で参照されている `&SPEC` / `&code` の影響一覧（`impactedRefs`）

<a name="81-安定診断コード一覧diagnostic-codes"></a>

### 診断コード一覧

すべての診断オブジェクト（`JikuDiagnostic`）は `{ code, severity, message, path?, span? }` の構造を持ち、`span` は 1-based の `line` / `col` と 0-based の `offset` を返します（リファレンス TypeScript 実装の `col` / `offset` は UTF-16 コード単位）。

<a name="layer-1-字句解析エラーjiku_lex_"></a>
<a name="layer-1-構文解析エラーjiku_parse_"></a>

Layer 1 の字句解析エラー（`JIKU_LEX_*`）および構文解析エラー（`JIKU_PARSE_*`）の一覧は、単一の正本として [spec/grammar.md の第 5 節](./grammar.jp.md#5-診断コードcore-layer-1) に定義しています。

#### Layer 2: 文書変換・ブロック意味検証・スキーマ検証（`JIKU_*`）

| カテゴリ | コード群 | 概要 |
| --- | --- | --- |
| 文書境界・TBD・スキーマ検証 | `JIKU_MAX_LENGTH`, `JIKU_MISSING_HEADER`, `JIKU_MAX_DEPTH`, `JIKU_UNRESOLVED_TBD`, `JIKU_SCHEMA_INVALID`, `JIKU_SCHEMA_HINT`（info）, `JIKU_EXTENSION_BLOCK`（warning） | 100 万文字超過、`[spec KEY]` 欠落、変換ネスト超過（64 階層）、厳格モードでの未決 `?` 拒否、全 6 種ブロックのスキーマ＆不変条件検証 |
| 構造・型・モード整合性 | `JIKU_DUPLICATE_KEY`, `JIKU_PATH_CONFLICT`, `JIKU_CONFLICTING_ATTR`, `JIKU_INVALID_TYPE`, `JIKU_MODE_MISMATCH`, `JIKU_UNEXPECTED_STATEMENT`, `JIKU_UNEXPECTED_SECTION`, `JIKU_UNKNOWN_SECTION`, `JIKU_RESPONSE_STATUS` | キー重複・パス衝突・構造属性衝突・型不一致・`mode` とセクションの不整合・未対応セクション／ステートメント・HTTP ステータス欠落 |
| 親セクション欠落（孤立子セクション） | `JIKU_ORPHAN_CASE`, `JIKU_ORPHAN_HEADER`, `JIKU_ORPHAN_STATE`, `JIKU_ORPHAN_INDEX`, `JIKU_ORPHAN_FK` | 親セクション（`[scenario]` / `[response]` / `[axis]` / `[table]`）なしで子セクションを宣言した |
| グラフ・エッジ意味検証 | `JIKU_STATE_EDGE_FROM`, `JIKU_STATE_EDGE_TO`, `JIKU_STATE_EDGE_EVENT`, `JIKU_DATA_MODEL_RELATION_EDGE` | `state_transitions`・論理 `data_model` で許容されないエッジ始点・終点・イベント／ラベル形式 |
| パイプ表（`decision_table` / `data_model`） | `JIKU_DECISION_PIPE_ARROW`, `JIKU_DECISION_PROPERTY`, `JIKU_DECISION_DUPLICATE_SEP`, `JIKU_DECISION_MISSING_HEADER`, `JIKU_DECISION_HEADER_ROWS`, `JIKU_DECISION_HEADER_ATTRS`, `JIKU_DECISION_SEP_MISMATCH`, `JIKU_DECISION_MISSING_SEP`, `JIKU_DATA_MODEL_COLUMNS_PROPERTY`, `JIKU_DATA_MODEL_COLUMNS_TABLE` | 判定表やカラム一覧をプロパティで書いた場合、見出し・区切り行の欠落／重複／列数不一致、`data_model` での `=>` 禁止、`decision_table` ルール行の `=>` 欠落・見出し末尾属性禁止 |

<a name="34-文中の不可視文字の扱い"></a>

### 文中の不可視文字の扱い

字句解析の前処理で除去するのは、ファイル先頭の BOM（U+FEFF）だけです。文字列や本文の途中にある BOM、ゼロ幅スペース、双方向制御文字などの不可視文字はパーサーが保持し、パース後の設計品質 lint が `invisible_character` として警告します。

不可視文字そのものを仕様書で説明するときは、実体の文字を書かず、`U+FEFF` のようなコードポイント表記かエスケープ表記を使います。

### 不可視文字の lint（invisible_character）

設計品質 lint は全 12 ルールの非ブロッキング警告を検査します（一覧は [Layer 2 変換仕様の第 6 節](./lowering.jp.md#6-設計品質-lint-ルール全-12-種)）。そのうち `invisible_character` の対象文字は以下のとおりです。

| 対象の文字 | コードポイント |
| --- | --- |
| BOM（文中に現れたもの） | U+FEFF |
| ゼロ幅スペース | U+200B |
| ワードジョイナー | U+2060 |
| ソフトハイフン | U+00AD |
| 双方向制御文字 | U+202A〜U+202E、U+2066〜U+2069 |

- ブロック内のすべての文字列値を調べ、`blockId`・`codePoint`・`path`・`index`（0 始まり）・`count` を報告します（同一項目・同一コードポイントは 1 件に集約）。
- ファイル先頭の BOM は前処理で除去されるため対象になりません。ZWJ（U+200D）と ZWNJ（U+200C）も対象外です。
