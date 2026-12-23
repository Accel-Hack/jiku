# Jiku v1.0 Layer 2 変換・意味仕様（Lowering & Catalog）

[English](lowering.en.md) · [日本語](lowering.jp.md)

[値変換と衝突](#1-値変換とキー衝突規則) · [未決 `?` と `&` 参照](#2-未決リテラルと型付き参照の評価規則) · [メタデータと共通制約](#3-ページメタデータと共通制約) · [全6ブロック写像](#4-全-6-種ブロックの-jiku--specdocument-写像) · [パックと外部語彙](#5-ブロックパックと外部語彙レジストリ) · [設計品質 lint](#6-設計品質-lint-ルール全-12-種) · [入力ファイルと埋め込み構文](#7-入力ファイルと埋め込み-jiku) · [参照と名前解決](./references.jp.md) · [適合性・運用仕様](./governance.jp.md)

本書は、Core Layer 1 の AST（[spec/grammar.md](./grammar.jp.md)）と `SpecDocument` JSON（静的 JSON Schema: [spec/document.schema.json](./document.schema.json)）の間の変換規則・境界制約・lint ルール・マルチファイル解決を定めます。執筆ガイドは [spec/blocks.md](./blocks.jp.md) を参照してください。

---

## 1. 値変換とキー衝突規則

Layer 2 変換（`validateSpecJiku` / `parseSpecJiku`）は、次のパイプラインで実行します。

```mermaid
flowchart TD
  S["入力テキスト"] --> LEN{"長さ <= 1,000,000?"}
  LEN -->|No| E1["JIKU_MAX_LENGTH"]
  LEN -->|Yes| L1["L1 Core Parse<br/>(AST + 診断)"]
  L1 --> HDR["ヘッダ検査 &<br/>構造・値変換 (TBD/?・&)"]
  HDR --> ERR{"事前エラーあり?"}
  ERR -->|Yes| STOP["検証中断・診断返却"]
  ERR -->|No| SCH["閉オブジェクト Schema<br/>+ 不変条件検証"]
  SCH --> OUT["SpecDocument JSON"]
```

1. **入力長チェック**: BOM 除去・改行正規化**前**の `source.length`（UTF-16 コード単位）が `1,000,000` を超えると即座に `JIKU_MAX_LENGTH` を返し、字句解析を行いません。
2. **Core Layer 1 パース**: `parseJikuCore(source)` の診断をそのまま引き継ぎます。
3. **ヘッダ必須**: `ast.header` が存在しない場合は `JIKU_MISSING_HEADER` を報告します。`version` プロパティが未指定のときは `1` を補完します。
4. **事前エラー時の停止**: 字句・構文・構造変換（`JIKU_UNRESOLVED_TBD` を含む）で `severity === "error"` の診断が 1 件以上ある場合、スキーマ検証には進まず返却します。
5. **スキーマ検証**: すべてのオブジェクトを閉じたオブジェクト（スキーマに定義のないキーを許さない）として [document.schema.json](./document.schema.json) と本書の不変条件で検証し、未定義キーは `JIKU_SCHEMA_INVALID` で拒否します。

### 1.1 `JikuValue` → JSON 値（`jikuValueToJs`）

- 変換再帰深度が `64`（`depth > 64`）を超えると `JIKU_MAX_DEPTH` を報告し `null` を返します。
- `string` / `number` / `boolean` / `null` は対応するプリミティブ値、`symbol` はそのまま文字列値、`list` と `tuple` は JSON 配列へ変換します。
- `object` の各エントリおよびステートメントの `property` は、ドットパス `segments` に従ってネストしたオブジェクトへ展開します。
  - **プロトタイプ汚染防止**: `__proto__`・`constructor`・`prototype` 等のキーも、継承元のオブジェクトやプロトタイプを変更しない通常の独自プロパティとして扱わなければなりません（**MUST**）。そのうえで閉じたオブジェクトの検証（`JIKU_SCHEMA_INVALID`）で拒否します。
  - **重複キー（`JIKU_DUPLICATE_KEY`）**: 同一オブジェクト／ヘッダ属性＋本文プロパティ間で同じ末端キーに値を二度代入した場合に報告します（ヘッダ `attrs` が先に適用され、続けて `statements` の `property` が適用されます）。
  - 文書の `blocks` はブロック宣言用に予約します。ヘッダ属性やトップレベルの `blocks = ...` は `JIKU_DUPLICATE_KEY`、その配下へのドット代入は `JIKU_PATH_CONFLICT` とします。
  - **パス衝突（`JIKU_PATH_CONFLICT`）**: 途中セグメントに既にスカラー値・`null`・配列が入っているパスへ代入した場合に報告します（例: `a = 1` の後に `a.b = 2`）。
  - **構造属性衝突（`JIKU_CONFLICTING_ATTR`）**: ディレクティブやエッジの構文位置で既に決まるキーを末尾 `{ ... }` 内で重複指定した場合に報告します。

---

## 2. 未決リテラル（`?`）と型付き参照（`&...`）の評価規則

### 2.1 未決リテラル `?`（TBD）

- `?` または `? "メモ"` が出現すると、必ず `tbdItems[]` に `{ path, note?, span? }` として記録します。
- **`allowTbd: false`（既定・`parseSpecJiku`）**: `JIKU_UNRESOLVED_TBD` エラーを追加します。
- **`allowTbd: true`（下書き検証）**: `JIKU_UNRESOLVED_TBD` は追加しませんが、**該当プロパティの代入を省略し、リスト／タプル／表行の該当要素を取り除きます**。
  - 省略可能な任意項目に `?` を置いた場合は `valid: true` になり得ます。
  - 一方、**必須項目**や **`decision_table` / `data_model` の表セル**（列数不一致になる）に `?` を置いた場合は、`allowTbd: true` でもスキーマ検証が `JIKU_SCHEMA_INVALID` を返します（`tbdItems[]` 自体は取得可能です）。

### 2.2 型付き参照リテラル `&...` の解決

参照リテラルの URI への解決、`references[]` への記録、正規出力でのリテラルと JSON 文字列の使い分けは、[references.md 第 2 節](./references.jp.md#2-原稿での書き方と-uri-への解決) に定めます。

---

## 3. ページメタデータと共通制約

### 3.1 ページメタデータ（`SpecDocument` トップレベル）

| キー | 型 | 必須 | 許容値・上限 | 省略時の扱い |
| --- | --- | --- | --- | --- |
| `spec_key` | `string` | 必須（ヘッダ `[spec KEY]`） | `/^[A-Za-z][A-Za-z0-9_-]*$/` | なし（ヘッダ欠落は `JIKU_MISSING_HEADER`） |
| `title` | `string` | 必須（ヘッダ `"..."`） | 空文字・空白のみ不可（`text`） | なし |
| `version` | `number` | 任意（正規出力は必須） | `1` 固定 | `1` を補完 |
| `type` | `string` | 任意 | `trim` 後 1〜100 文字（予約的意味: `spec`［既定］, `constitution`, `glossary`。その他任意文字列も可） | 未設定（マージ既定 `"spec"`） |
| `group_key` | `string \| null` | 任意 | `trim` 後 1〜64 文字、`/^[A-Za-z][A-Za-z0-9_-]*$/`、または `null` | 未設定（マージ既定 `null`） |
| `parent_key` | `string \| null` | 任意 | `spec_key` と同形式、または `null` | 未設定（マージ既定 `null`） |
| `sort_order` | `number` | 任意 | 安全整数（−(2^53−1) 以上 2^53−1 以下の整数） | 未設定（マージ既定 `0`） |
| `doc_status` | `string \| null` | 任意 | `draft` / `proposed` / `active` / `on_hold` / `deprecated` / `rejected`、または `null` | 未設定（マージ既定 `null`） |
| `source_commit` | `string \| null` | 任意 | `trim` 後 1〜100 文字・制御文字なし、または `null` | 未設定（マージ既定 `null`） |
| `description` | `string` | 任意 | 空文字・空白のみ不可（`text`） | 未設定 |
| `lang` | `string` | 任意 | BCP 47 の言語タグ（言語・任意の文字体系・地域・変種、最大 35 文字。私用タグは不可）。例: `ja`, `en-US`, `zh-Hant-TW` | 未設定（本文の言語は不明として扱う。[i18n.md 第 3 節](./i18n.jp.md#3-原稿の言語)） |
| `blocks` | `Block[]` | 必須 | 1 件以上、ブロック `id` 重複不可 | なし |

### 3.2 共通フィールド・URI・ブロック横断制約

- **`text` 制約**: 特に明記がない文字列項目は、空文字 `""` と、空白文字だけの文字列を禁止します。空白文字の集合は ECMAScript の `WhiteSpace` と `LineTerminator` です。
- **`id` 制約**: `/^[A-Za-z][A-Za-z0-9_-]*$/`（`spec_key`・ブロック `id`・各要素 `id` で共通。なお SQL テーブル名／列名／索引名はハイフンを含まない英字始まりの英数字と下線）。
- **配列件数上限**: 個別表記のない必須配列は `1〜200` 件。
- **参照 URI とアセットのファイル名**: `spec://`・`code://`・`http(s)://` の形式とアセットのファイル名は [references.md 第 3〜5 節](./references.jp.md#3-spec-uri) に従います。

---

<a name="4-全-40-種ブロックの-jiku--specdocument-写像"></a>

## 4. 全 6 種ブロックの `.jiku` ⇔ `SpecDocument` 写像

すべてのブロックは `[[<type> #<id>]] "<title>" [attrs]` から `{ id, type, title, ...attrs, ...properties }` を構築します。正規シリアライズでは `display.*` プロパティをブロック先頭に出力します（`display.menu_group` は常にクォート文字列、他の `display.*` はシンボル化可能なら裸出力）。

エッジ文をまとめる `[transitions]`・`[relations]` の見出しに ID・キー・タイトル・属性を指定すると `JIKU_UNEXPECTED_SECTION` を報告します。標準ブロックのセクション見出しで変換先のない ID・キー・タイトルを指定した場合も `JIKU_UNEXPECTED_SECTION`、同じフィールドを指す二つの表記を併記した場合は `JIKU_DUPLICATE_KEY` を報告します。配列・マップを拡張する際の型不一致は `JIKU_INVALID_TYPE`、未対応セクションは `JIKU_UNKNOWN_SECTION` です。

### 4.1 階層・マップ構造ブロック（`nested_map`、2 種）

| `type` | 許可セクションと位置引数 | 親セクション要件・特殊写像 |
| --- | --- | --- |
| `acceptance_criteria` | `[scenario] "<title>"` → `scenarios[]`、`[case #id]` → 直前シナリオの `cases[]` | `[scenario]` なしの `[case]` は `JIKU_ORPHAN_CASE`。`[case]` 内の `input.<name> = <val>`（`key.length >= 2`）は `inputs[]` の `{ name, value }` へ展開（既存 `inputs` 配列の後ろに結合） |
| `api_operation` | `[param "<name>" \| #name \| "<name>"]` → `parameters[]`、`[request_body] "<description>"` → `request_body`、`[response "<status>" \| #status] "<description>"` → `responses[status]`、`[header "<name>" \| #name \| "<name>"]` → 直前応答の `headers[]` | `[response]` のキー欠落は `JIKU_RESPONSE_STATUS`、`[response]` なしの `[header]` は `JIKU_ORPHAN_HEADER`。`[param]` / `[header]` の名前はキー・ID・タイトルのいずれか一つで指定する。同じステータスの応答または単一のリクエスト本文を二度宣言したときは、プロパティ形式との併用も含めて二度目に `JIKU_DUPLICATE_KEY` を返す。正規出力のメディア本文は `content."type/subtype".schema` / `.example` |

<a name="44-図表マトリクス判定表ブロック10-種"></a>

### 4.2 図表・マトリクス・判定表ブロック（`diagram_matrix`、4 種）

| `type` | `mode` 省略時推論 | 許可セクション・ステートメントと写像 | 保護キー（`JIKU_CONFLICTING_ATTR`） |
| --- | --- | --- | --- |
| `data_model` | `entities` または `relations` が 1 件以上かつ `tables`/`groups` が 0 件なら `logical`、それ以外は `physical` | 物理: `[group #id] "<title>"`、`[table #name \| "name"] "<description>"`（`primary_key` 必須、カラムは `\| "name" \| "type" \| "nullable" \| "description" \|` ＋ `\| --- \| --- \| --- \| --- \|` のパイプ表で記述し `description` 省略時は `null`。末尾 `{ default, check, enum }` 可。`columns` プロパティは `JIKU_DATA_MODEL_COLUMNS_PROPERTY`、見出し／区切り行／列数不備や `=>` は `JIKU_DATA_MODEL_COLUMNS_TABLE`）。`[index #name \| "name"]`・`[fk]` は直前 `[table]` へ付与（`[fk]` に ID・キー・タイトルを書くと `JIKU_UNEXPECTED_SECTION`、親なしは `JIKU_ORPHAN_INDEX` / `JIKU_ORPHAN_FK`、非配列への追加は `JIKU_INVALID_TYPE`）。空配列を明示した `indexes = []`・`foreign_keys = []` は保持。論理: `[entity #id] "<title>"`（無向 `edge` 可）、`[relations]`、直下無向 `edge`（`from -- to : "関連名" { from_count = "1", to_count = "0..*" }`。`->` は `JIKU_UNEXPECTED_STATEMENT`、端点・ラベル欠落は `JIKU_DATA_MODEL_RELATION_EDGE`）。モード不整合は `JIKU_MODE_MISMATCH` | `pipe_row`: `name`, `type`, `nullable`, `description` / `edge`: `from`, `to`, `title` |
| `decision_table` | — | 直下に `pipe_row` / `pipe_sep` のみ（セクション不可）。`conditions`・`outcome_columns`・`rules` をプロパティで書くと `JIKU_DECISION_PROPERTY`。任意の `condition_domains.<列名> = [...]` で条件列ごとの有限値ドメインを宣言可能（定義された列ではドメイン外の値・区間述語・`"*"` 以外を拒否）。見出し `\| c1 \| c2 => \|` は `outcome_columns` 未指定、`\| c1 \| c2 => o1 \|` は `outcome_columns = ["o1"]`。ルール行の `=>` の左を `values`（単一文字列・区間述語・`"*"`・または 2 件以上の重複・`"*"` なし文字列リスト）、右を `outcomes` に写す。正規出力はパイプ表 | `pipe_row`: `values`, `outcomes` |
| `permission_matrix` | — | `[role #id] "<title>"`、`[action] "<action>"`。`permissions.<role> = <level>` で `permissions[role]` を設定（`permissions = { ... }` やヘッダ属性との併用を含め同一ロール重複は `JIKU_DUPLICATE_KEY`） | — |
| `state_transitions` | `[axis]` が 1 件以上なら `multi`、それ以外は `single` | `[flag #id] "<title>"` → `flags[]`、`[axis #id] "<title>"` → `axes[]`（`edge` 可）、`[state #name \| "name"] "<description>"` → `single` では `states[]`、`multi` では直前 `[axis]` の `states[]`（親なしは `JIKU_ORPHAN_STATE`）、`[invariant #id] "<description>"` → `invariants[]`（`forbid`・`precedence`［`target` / `requires`］・`eventually`［`from` / `target`］・`irreversible`［`when` / `forbid_after`］のいずれか 1 種を指定。各条件部は `single` では `states` / `flags`、`multi` では `axes.<axis>` / `flags` の少なくとも一方を指定）、`[transitions]`（`single` 用、`edge` のみ）。`single` ではブロック直下にも `edge` 可。`* -> to : "ev"` → `creation_transitions[]`、`from -> to : "ev"` → `transitions[]`（`set_flags`・`sync` 同期遷移対応）。ラベル（`event`）必須（欠落は `JIKU_STATE_EDGE_EVENT`）。モード不整合は `JIKU_MODE_MISMATCH` | `creation`: `to`, `event` / `transition`: `from`, `to`, `event` |

> 計 `2 + 4 = 6` 種（[document.schema.json](./document.schema.json) の `blocks` 要素の定義と一致）。

判定表を評価するときは、各条件セルと入力値の前後の空白を取り除きます。条件セル `"*"` はすべての入力値に一致します。数値・区間述語（`<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b`）は数値入力に対して数学的区間として判定し、2 件以上の文字列リストセルはいずれかの要素が完全一致したとき一致します。全列が一致した行を原稿順に集めます。

- `first`（省略時の既定値）は先頭の一致行を採用します。
- `unique` は一致行が複数あると違反です。`any` は一致行の結果配列が列順も含めてすべて等しい場合に重複を許します。
- `collect` は一致行の結果を原稿順で返し、同じ結果も保持します。
- どの方針でも、一致が 0 件なら結果は未定義です。

判定表に加え、`state_transitions`（単軸・多軸および `flags` / `set_flags` / `sync` / `requires` / `invariants`）、`permission_matrix`、`acceptance_criteria` は式言語を導入せずに宣言的データとして決定論的に評価できます（[rationale.md 第 2.3 節](./rationale.jp.md#23-式条件分岐繰り返し)）。
- **状態機械の記号モデル検査（BFS ＋ ROBDD）**: 初期状態から `requires.axes` / `requires.flags`・`set_flags`・`sync` を満たす遷移を探索し（2,048 状態超過時は ROBDD 記号モデル検査へ自動昇格）、到達可能な複合状態・発火不能遷移・複合デッドロック・宣言的不変条件（`forbid` / `precedence` / `eventually` / `irreversible`）に対する最短反例トレースを決定論的に算出します。
- **仕様内クロス実行**: `acceptance_criteria` のシナリオまたはケースの `ref` / `requirement_ref` が `decision_table` を指す場合、対象判定表を評価して未カバー・衝突・`expected` との不一致を検出します。
- **行動差分（Behavioral Diff）**: 2 つの仕様ページ間で不変ブロック `#id` ごとに `decision_table`・`state_transitions`・`permission_matrix` の振る舞い差分を算出します。
- **テストオラクル出力**: 判定表ルール・状態遷移網羅トレースと拒否ケース・受け入れケース・権限セルを JSON 形式で抽出します。

<a name="45-拡張ブロックx-"></a>

### 4.3 拡張ブロック（`x-`）

種別名が `x-` で始まるブロック（[governance.md 第 2.3 節](./governance.jp.md#23-拡張性カスタムブロック未知属性)）は、次の規則で写します。

| `.jiku` | `SpecDocument` |
| --- | --- |
| ブロックのヘッダ属性とプロパティ文 | `properties`（ドットパスはネストしたオブジェクトに展開。値は JSON 値） |
| `[kind #id \| "key"] "title"` とその下のプロパティ文 | `sections[]` の `{ kind, id?, key?, title?, properties? }`（記載順） |

- 参照リテラル `&...` は[参照の解決規則](./references.jp.md#2-原稿での書き方と-uri-への解決)どおり文字列に解決しますが、参照としては記録しません。正規出力では JSON 文字列で書きます。
- `properties`・`sections` が空の場合はキーを省略し、正規出力では属性をプロパティ文として書きます。

---

<a name="5-組み込み-service-id-一覧全-60-種"></a>

## 5. ブロックパックと外部語彙レジストリ

標準 6 種以外のドメイン語彙（画面遷移・構成図・クラウドサービス ID 等）は、Layer 3 コア本体から分離し、プラグイン可能なブロックパック（`JikuBlockPack`）または `x-<org>.<name>` 拡張ブロックとして提供します。

- コア標準パックは **`core`（4 種）** と **`contracts`（2 種）** の 2 パックのみです。
- 外部パックは Layer 1 の 4 種の文プリミティブと Layer 2 のページ封筒を再利用し、独自のスキーマ・lint・3-way マージ戦略を登録できます。

---

<a name="6-設計品質-lint-ルール全-19-種"></a>
<a name="6-設計品質-lint-ルール全-21-種"></a>
<a name="6-設計品質-lint-ルール全-12-種"></a>
<a name="6-設計品質-lint-ルール全-13-種"></a>

## 6. 設計品質 lint ルール（全 17 種）

設計品質 lint は、スキーマ検証を通過した `SpecDocument` に対して非ブロッキングのソフト警告を報告します。各警告は `{ rule, blockId, blockTitle, blockType, targetId?, message }` を持ち、`invisible_character` だけは `codePoint`, `path`, `index`, `count` も持ちます。複数ページをまとめて検査するツールでは、同一ページ内の検査に加えてページ横断の `acceptance_case_mismatch` およびブロック横断検証も報告します。

- `targetId` は、発火の原因になった要素の ID です。グループはその `id`、`state_deadlock` は状態名、`decision_table_conflict` は 1 始まり行番号ペア `"<rowA>-<rowB>"`、`decision_table_gap` は `"gap"`、`decision_table_gap_truncated` は `"gap_truncated"`、`decision_table_subsumed_rule` は 1 始まり行番号 `"<row>"`、`state_unreachable_transition`・`cross_block_unsatisfiable_guard`・`cross_block_permission_dead_transition` は `"<axisId>:<from>-><to>:<event>"`（生成遷移は `from` を `"*"`、単軸は `axisId` を `"main"`）、`cross_block_sod_violation` は `"<roleId>:<transitionKey>"`、`cross_block_state_enum_mismatch` は `"<table>.<column>"`、`state_invariant_violation` は不変条件の `id`、`state_space_truncated` は `"truncated"`、`acceptance_case_mismatch` はケースの `id`、`api_example_invalid` は `"request_body:<media>"`・`"response:<code>:<media>"` です。`state_cycle_without_terminal` は循環する状態名を UTF-16 コード単位の昇順に並べた先頭の 1 つで、循環 1 つにつき警告は 1 件です。`invisible_character` には `targetId` がありません。
- `message` は人が読むための文面であり、規範ではありません。警告の順序は規定しません。

| `rule` | 対象ブロック | 発火条件 |
| --- | --- | --- |
| `unused_group` | `data_model`（`physical`） | `groups` に定義されているが、どのテーブルの `group` からも参照されていないグループがある |
| `state_deadlock` | `state_transitions`（`single` / 各軸） | 到達対象（`initial`・`creation_transitions[].to`・`transitions[].to`）のうち、出口遷移がなく `terminal` にも含まれない状態がある |
| `state_cycle_without_terminal` | `state_transitions`（`single` / 各軸） | `terminal` が 1 件以上あるとき、自己ループを含む強連結成分で、どの `terminal` 状態にも到達できない循環がある |
| `state_unreachable_transition` | `state_transitions`（`multi`） | 各軸の初期状態・生成遷移から `requires.axes` / `requires.flags`・`set_flags`・`sync` を満たしつつ遷移をたどっても一度も発火できない遷移がある |
| `state_invariant_violation` | `state_transitions`（`single` / `multi`） | ブロック内に宣言された `[invariant #id]`（`forbid` / `precedence` / `eventually` / `irreversible`）を破る到達可能経路が存在する |
| `state_space_truncated` | `state_transitions`（`single` / `multi`） | 状態空間探索（明示 BFS 2,048 状態超過時は ROBDD 記号探索へ自動昇格）が ROBDD ノード上限（65,536 ノード）またはステップ上限（256 ステップ）に達して打ち切られた |
| `decision_table_conflict` | `decision_table` | `hit_policy = unique` で同時一致し得る 2 行（ワイルドカード `"*"`・複数値リストセル・区間述語を考慮）がある、または `hit_policy = any` で同時一致し得るが `outcomes` が異なる 2 行がある |
| `decision_table_gap` | `decision_table` | 全条件列に `condition_domains` が宣言されており、記号的領域分割検査でどのルールにも一致しない組み合わせが存在する |
| `decision_table_gap_truncated` | `decision_table` | 全条件列に `condition_domains` が宣言されているが、記号的領域分割のノード上限（16,384 ノード）を超えて網羅性検査を打ち切った |
| `decision_table_subsumed_rule` | `decision_table` | 条件が空集合（到達不能）であるか、`hit_policy = first` で先行ルールの和集合に完全に包含され一度も採用されないルール行がある |
| `cross_block_unsatisfiable_guard` | `state_transitions` | 遷移の `decision_ref` / `decision_outcome` ガードが、参照先 `decision_table` の記号解析でどの入力でも生成不能（該当ルール不在または全該当ルールが包含・空条件）である |
| `cross_block_permission_dead_transition` | `state_transitions` | `permission_matrix` に結合された遷移（`allowed_roles` または `action.ref` 一致）を実行可能なロールが 0 件である |
| `cross_block_sod_violation` | `state_transitions` | 単一ロールが `allowed_roles` で分離された 2 遷移を単独で連続実行できる、または `permission_matrix` が `allowed_roles` 外のロールに到達可能な遷移を許可している |
| `cross_block_state_enum_mismatch` | `data_model`（`physical`） | `state_transitions` を `ref` 参照する物理カラムの `enum` 定義に、参照先の到達可能状態が不足している |
| `acceptance_case_mismatch` | `acceptance_criteria` | シナリオまたはケースの `ref` / `requirement_ref` が同一ページ内（複数ページ検査時は他ページも含む）の `decision_table` を指し、ケースの `inputs` が対象判定表の全条件列を備えるとき、一致ルール 0 件・`unique`/`any` 衝突・または `expected` と厳密一致しない評価結果となる |
| `api_example_invalid` | `api_operation` | `request_body.content.*`・`responses.*.content.*` で `example` が同じ項目の JSON Schema（`schema`）の制約に適合しない |
| `invisible_character` | 全ブロック | ブロック内の任意の文字列値に文中 BOM（`U+FEFF`）・ゼロ幅スペース（`U+200B`）・ワードジョイナー（`U+2060`）・ソフトハイフン（`U+00AD`）・双方向制御文字（`U+202A`–`U+202E`, `U+2066`–`U+2069`）が含まれる（`U+200C`/`U+200D` は除外）。同一項目・同一コードポイントは 1 件に集約 |

---

<a name="7-入力ファイルと埋め込み言語サブセット"></a>

## 7. 入力ファイルと埋め込み Jiku

### 7.1 入力ファイルと文字コード

入力集合の作り方（`.jiku` および ` ```jiku ` を含む `.md` / `.markdown` の収集、重複除去）と厳格な UTF-8 での読み込みは [tooling.md 第 4 節](./tooling.jp.md#4-入力集合とファイルの読み方) に定めます。プロジェクトと参照の解決規則は [references.md 第 7 節](./references.jp.md#7-プロジェクトと解決規則) に定めます。

<a name="72-埋め込み言語サブセット"></a>

### 7.2 Markdown 埋め込み抽出規則

- `.md` / `.markdown` ファイル内の ` ```jiku ` フェンスブロックを出現順に抽出し、1 つの仮想 `.jiku` 文書として合成します。
- `[spec KEY]` ヘッダが省略された場合は、YAML frontmatter の `spec_key` / `title` またはファイル名（ベース名）から文書ヘッダを補完します。
- すべての構文・スキーマ・lint 診断の `span.start.line` / `span.end.line` は、元の Markdown ファイルの 1-based 行番号へ逆写像して報告します。
