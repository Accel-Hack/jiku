# Jiku v1.0 Layer 2 変換・意味仕様（Lowering & Catalog）

[English](lowering.en.md) · [日本語](lowering.jp.md)

[値変換と衝突](#1-値変換とキー衝突規則) · [未決 `?` と `&` 参照](#2-未決リテラルと型付き参照の評価規則) · [メタデータと共通制約](#3-ページメタデータと共通制約) · [全40ブロック写像](#4-全-40-種ブロックの-jiku--specdocument-写像) · [組み込み service ID](#5-組み込み-service-id-一覧全-60-種) · [設計品質 lint](#6-設計品質-lint-ルール全-21-種) · [入力ファイルと埋め込み言語](#7-入力ファイルと埋め込み言語サブセット) · [参照と名前解決](./references.jp.md) · [適合性・運用仕様](./governance.jp.md)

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
- `string` / `number` / `boolean` / `null` は対応するプリミティブ値、`symbol` はそのまま文字列値へ変換します。
- `list` と `tuple` はともに JSON 配列へ変換します（`screen_flow` の `hotspot` のみ後述のタプル正規化を行います）。
- `object` の各エントリおよびステートメントの `property` は、ドットパス `segments` に従ってネストしたオブジェクトへ展開します。
  - **プロトタイプ汚染防止**: `__proto__`・`constructor`・`prototype` 等のキーも、継承元のオブジェクトやプロトタイプを変更しない通常の独自プロパティとして扱わなければなりません（**MUST**）。そのうえで閉じたオブジェクトの検証（`JIKU_SCHEMA_INVALID`）で拒否します。
  - **重複キー（`JIKU_DUPLICATE_KEY`）**: 同一オブジェクト／ヘッダ属性＋本文プロパティ間で同じ末端キーに値を二度代入した場合に報告します（ヘッダ `attrs` が先に適用され、続けて `statements` の `property` が適用されます）。
  - 文書の `blocks` はブロック宣言用に予約する。ヘッダ属性やトップレベルの `blocks = ...` は `JIKU_DUPLICATE_KEY`、その配下へのドット代入は `JIKU_PATH_CONFLICT` とする。
  - **パス衝突（`JIKU_PATH_CONFLICT`）**: 途中セグメントに既にスカラー値・`null`・配列が入っているパスへ代入した場合に報告します（例: `a = 1` の後に `a.b = 2`）。
  - **構造属性衝突（`JIKU_CONFLICTING_ATTR`）**: ディレクティブやエッジの構文位置で既に決まるキーを末尾 `{ ... }` 内で重複指定した場合に報告します。

---

## 2. 未決リテラル（`?`）と型付き参照（`&...`）の評価規則

### 2.1 未決リテラル `?`（TBD）

- `?` または `? "メモ"` が出現すると、必ず `tbdItems[]` に `{ path, note?, span? }` として記録します。
- **`allowTbd: false`（既定・`parseSpecJiku`）**: `JIKU_UNRESOLVED_TBD` エラーを追加します。
- **`allowTbd: true`（下書き検証）**: `JIKU_UNRESOLVED_TBD` は追加しませんが、**該当プロパティの代入を省略し、リスト／タプル／表行の該当要素を取り除きます**。
  - したがって、省略可能な任意項目（例: `interim = ? "確認中"`）に `?` を置いた場合は `valid: true` になり得ます。
  - 一方、**必須項目**や **`table` / `decision_table` のセル**（列数不一致になる）に `?` を置いた場合は、`allowTbd: true` でもスキーマ検証が `JIKU_SCHEMA_INVALID` を返します（`tbdItems[]` 自体は取得可能です）。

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
| `blocks` | `Block[]` | 必須 | 1 件以上、ブロック `id` 重複不可、`split_view` の参照整合 | なし |

### 3.2 共通フィールド・URI・ブロック横断制約

- **`text` 制約**: 特に明記がない文字列項目は、空文字 `""` と、空白文字だけの文字列を禁止します。空白文字の集合は ECMAScript の `WhiteSpace` と `LineTerminator`（`String.prototype.trim` が除去する文字）です。
- **`id` 制約**: `/^[A-Za-z][A-Za-z0-9_-]*$/`（`spec_key`・ブロック `id`・各要素 `id` で共通。なお SQL テーブル名／列名／索引名はハイフンを含まない英字始まりの英数字と下線）。
- **配列件数上限**: 個別表記のない必須配列は `1〜200` 件。
- **参照 URI とアセットのファイル名**: `spec://`・`code://`・`http(s)://` の形式とアセットのファイル名は [references.md 第 3〜5 節](./references.jp.md#3-spec-uri) に従います。
- **`html` ブロックのタグ禁止**: `<meta` および `<base` タグ（大小文字無視）を含む `source` はスキーマ検証で拒否します。
- **`split_view` の参照整合**: `left`・`right` はいずれも同一ページ内に存在するブロック ID であり、かつ参照先が `split_view` であってはなりません（ネスト禁止）。

---

## 4. 全 40 種ブロックの `.jiku` ⇔ `SpecDocument` 写像

すべてのブロックは `[[<type> #<id>]] "<title>" [attrs]` から `{ id, type, title, ...attrs, ...properties }` を構築します。正規シリアライズでは `display.*` プロパティをブロック先頭に出力します（`display.menu_group` は常にクォート文字列、他の `display.*` はシンボル化可能なら裸出力）。

以下の生フェンス出力には[文法第 3.5 節](./grammar.jp.md#35-正規形規約canonical-formatting-rules)の JSON クォート規則も適用します。

エッジ文をまとめる `[transitions]`、`[triggers]`、`[connections]`、`[relations]`、`[handoffs]`、`[flows]` の見出しに ID・キー・タイトル・属性を指定すると `JIKU_UNEXPECTED_SECTION` を報告します。属性は対象のエッジ文に記述します。

標準ブロックのセクション見出しで、変換先のない ID・キー・タイトルを指定すると `JIKU_UNEXPECTED_SECTION` を報告します。`embedded_diagram` の要素見出しが不正な場合は `JIKU_UNKNOWN_SECTION` を報告します。同じフィールドを指す二つの表記を併記すると `JIKU_DUPLICATE_KEY` を報告します。

### 4.1 子セクションなしブロック（6 種）

子セクションを書くと `JIKU_UNEXPECTED_SECTION` を報告します。

| `type` | 直下プロパティ・正規出力の特徴 |
| --- | --- |
| `markdown` | `body`（正規出力は `"""markdown ... """`） |
| `callout` | `tone`, `body`（改行を含むとき生フェンス） |
| `html` | `source`（正規出力は `"""html ... """`、`meta`/`base` タグ禁止）, 任意 `fields`（指定時は同一ページ内に存在する `field_definitions` ブロックの ID でなければならない。未存在・他種別はスキーマ検証で拒否）・`description` |
| `split_view` | `left`, `right`, 任意 `description`, `display.ratio`, `display.link_by` |
| `error_definition` | `cause`, `message`, `retry`, 任意 `audience`, `recovery` |
| `event_contract` | `event_name`, `producer`, `consumer`, 任意 `delivery_guarantee`, `ordering`, `idempotency_key`, `deduplication`, `out_of_order`, `retry_policy`, `recovery_ref`, `payload.schema`, `payload.example` |

### 4.2 単一リスト型ブロック（12 種、`jikuToItemListBlock`）

セクションやステートメントから要素を追加する配列は、プロパティで指定した既存の要素を先頭に保持します。配列の型が違う場合や、オブジェクト列にスカラー等を指定した場合は、その値で `JIKU_INVALID_TYPE` を報告します。マップを拡張する場合も、型が違えば同じエラーを報告します。未対応セクションは `JIKU_UNKNOWN_SECTION`。

| `type` | 対象配列フィールド | 許可セクション `kind` | `#id` 写像先 | `"key"`（無ければ `#id`）写像先 | `"title"` 写像先 |
| --- | --- | --- | --- | --- | --- |
| `links` | `items` | `link` | — | — | `title` |
| `disclosure` | `items` | `item` | — | — | `title` |
| `checklist` | `items` | `item` | `id` | — | `title` |
| `open_questions` | `items` | `question` | — | — | `question` |
| `glossary_items` | `items` | `term` | `id` | — | `term` |
| `field_definitions` | `fields` | `field` | `id` | — | `name` |
| `runbook` | `steps` | `step` | `id` | — | `title` |
| `config_definitions` | `items` | `config` | — | `key` | — |
| `code_tabs` | `tabs` | `tab` | — | — | `title` |
| `requirements` | `items` | `req` | `id` | — | — |
| `impact_analysis` | `findings` | `finding` | — | — | — |
| `record_layout` | `fields` | `field` | — | — | `name` |

> 上表は 12 種です（`record_layout` を含む。`record_layout` は `format = fixed | delimited` の自動推論を行わないため明示必須です）。

### 4.3 階層・マップ・専用構造ブロック（12 種）

| `type` | 許可セクションと位置引数 | 親セクション要件・特殊写像 |
| --- | --- | --- |
| `image` | `[annotation] "<title>"` → `annotations[]` | セクション 0 件なら `annotations` 未設定 |
| `embedded_diagram` | モード固有の名前付き子セクションを配列に変換します。見出しは各要素の `name`、属性と本文プロパティは残りのフィールドです。コレクションは子セクションで記述します。 |
| `diagram` | `[node "<ID>" \| #ID] "<summary>"` → `nodes[ID]`、`[edge "<ID>" \| #ID] "<summary>"` → `edges[ID]` | 同じ種類・同じ ID の注釈を二重定義すると、プロパティ形式との併用も含め、二度目の宣言で `JIKU_DUPLICATE_KEY`。ノードとエッジは別の名前空間。注釈マップに配列やスカラーを指定してセクションを追加すると `JIKU_PATH_CONFLICT`。`ID` 欠落時は `JIKU_UNKNOWN_SECTION`。正規出力の `source` は `"""mermaid ... """`。任意の `display.tone_prefix`（`/^[A-Za-z][A-Za-z0-9_-]*$/`・最大 32 文字、既定 `jiku`）で Mermaid テーマ適応クラス接頭辞（`<prefix>-info` 等）をカスタマイズ可能 |
| `acceptance_criteria` | `[scenario] "<title>"` → `scenarios[]`、`[case #id]` → 直前シナリオの `cases[]` | `[scenario]` なしの `[case]` は `JIKU_ORPHAN_CASE`。`[case]` 内の `input.<name> = <val>`（`key.length >= 2`）は `inputs[]` の `{ name, value }` へ展開（既存 `inputs` 配列の後ろに結合） |
| `api_operation` | `[param "<name>" \| #name \| "<name>"]` → `parameters[]`、`[request_body] "<description>"` → `request_body`、`[response "<status>" \| #status] "<description>"` → `responses[status]`、`[header "<name>" \| #name \| "<name>"]` → 直前応答の `headers[]` | `[response]` のキー欠落は `JIKU_RESPONSE_STATUS`、`[response]` なしの `[header]` は `JIKU_ORPHAN_HEADER`。`[param]` / `[header]` の名前はキー・ID・タイトルのいずれか一つで指定する。同じステータスの応答または単一のリクエスト本文を二度宣言したときは、プロパティ形式との併用も含めて二度目に `JIKU_DUPLICATE_KEY` を返す。正規出力のメディア本文は `content."type/subtype".schema` / `.example` |
| `use_case` | `[step #id]` → `main_flow[]`、`[extension #id]` → `extensions[]` | `extensions` が 0 件なら省略 |
| `slo_targets` | `[target] "<title>"` → `targets[]`、`[alert]` → 直前ターゲットの `alerts[]` | `[target]` なしの `[alert]` は `JIKU_ORPHAN_ALERT` |
| `decision_record` | `[alternative] "<option>"` → `alternatives[]` | セクション 0 件なら省略 |
| `compare` | `[left] "<title>"` → `left`、`[right] "<title>"` → `right` | 同側を再記述すると後勝ちで上書き |
| `report_layout` | `[section] "<title>"` → `sections[]`、`[field #id] "<title>"` → 直前セクションの `fields[]` | `[section]` なしの `[field]` は `JIKU_ORPHAN_REPORT_FIELD`。`fields` が配列以外なら `JIKU_INVALID_TYPE` |
| `screen_layout` | `[region #id] "<title>"` → `regions[]` | `regions` の直接代入は `JIKU_SCREEN_LAYOUT_REGIONS_PROPERTY` で拒否（`[region #id]` のみ受理）。`areas`（1〜24 行・1〜12 列、各行同列数・矩形、CSS 予約語 `auto`/`span`/`inherit`/`initial`/`unset`/`revert`/`revert-layer`/`default`/`none` 大小文字無視で禁止、`regions[].id` と 1 対 1 一致）。採番順（`flat` / `by_region`）は `areas` 上の表示位置 `(rowStart, colStart)` の昇順。標準領域の `items` は `span`・`note` なしを項目 ID で直接書き、`{ field = id }` 単独オブジェクト・配列外・不正要素は `JIKU_INVALID_TYPE`（正規出力は裸シンボル）。`kind = custom` 領域は `source`（正規出力は `"""html ... """`、`meta`/`base` タグ禁止）と任意の `display.height`（40〜2000 整数 px）のみを取り、`items`/`cols`/`align`/`height` は不可。`fields` 指定時は同一ページの `field_definitions` ID でなければならず、省略時は同一ページの `split_view`（`link_by != "none"`）で `field_definitions` と対になっていることが必須 |
| `table` | ブロック直下に `pipe_row` / `pipe_sep` のみ（セクション不可） | 区切り行の直前 1 行を `columns`、後続を `rows`。`columns`・`rows` をプロパティで書くと `JIKU_TABLE_PROPERTY`。`pipe_row` の `=>` は `JIKU_TABLE_PIPE_ARROW`、末尾 `{ ... }` は `JIKU_TABLE_PIPE_ATTRS`。正規出力は常にパイプ表 |

### 4.4 図表・マトリクス・判定表ブロック（10 種）

| `type` | `mode` 省略時推論 | 許可セクション・ステートメントと写像 | 保護キー（`JIKU_CONFLICTING_ATTR`） |
| --- | --- | --- | --- |
| `decision_table` | — | 直下に `pipe_row` / `pipe_sep` のみ（セクション不可）。`conditions`・`outcome_columns`・`rules` をプロパティで書くと `JIKU_DECISION_PROPERTY`。任意の `condition_domains.<列名> = [...]` で条件列ごとの有限値ドメインを宣言可能（定義された列ではドメイン外の値と `"*"` 以外を拒否）。見出し `\| c1 \| c2 => \|` は `outcome_columns` 未指定、`\| c1 \| c2 => o1 \|` は `outcome_columns = ["o1"]`。ルール行の `=>` の左を `values`（単一文字列・`"*"`・または 2 件以上の重複・`"*"` なし文字列リスト）、右を `outcomes` に写す。正規出力はパイプ表 | `pipe_row`: `values`, `outcomes` |
| `state_transitions` | `[axis]` が 1 件以上なら `multi`、それ以外は `single` | `[flag #id] "<title>"` → `flags[]`、`[axis #id] "<title>"` → `axes[]`（`edge` 可）、`[state #name \| "name"] "<description>"` → `single` では `states[]`、`multi` では直前 `[axis]` の `states[]`（親なしは `JIKU_ORPHAN_STATE`）、`[invariant #id] "<description>"` → `invariants[]`（`single` は `forbid.states` / `forbid.flags`、`multi` は `forbid.axes.<axis>` / `forbid.flags` の少なくとも一方を指定）、`[transitions]`（`single` 用、`edge` のみ）。`single` ではブロック直下にも `edge` 可。`* -> to : "ev"` → `creation_transitions[]`、`from -> to : "ev"` → `transitions[]`。ラベル（`event`）必須（欠落は `JIKU_STATE_EDGE_EVENT`）。モード不整合は `JIKU_MODE_MISMATCH` | `creation`: `to`, `event` / `transition`: `from`, `to`, `event` |
| `screen_flow` | — | `[group #id] "<title>"`、`[screen #id] "<title>"`（内部に `edge` 可）、`[mock_action]`（直前 `[screen]` へ付与、親なしは `JIKU_ORPHAN_MOCK_ACTION`）、`[transitions]`（`edge` のみ）、`[journey #id] "<title>"` → `journeys[]`（`steps`・任意 `description`。正規出力では `description` なし・8 ステップ以下ならインライン属性、それ以外は本文プロパティ）、直下 `edge`。`from -> to : "cond"`（`to` が `node` → `to`、`ref` → `to_ref`）。`hotspot` タプルは 2 要素 `(x, y)`・4 要素 `(x, y, width, height)`・5 要素 `(x, y, width, height, title)` を展開（それ以外の長さは `JIKU_HOTSPOT_TUPLE`） | `edge`: `from`, `to`, `to_ref`, `condition` |
| `data_model` | `entities` または `relations` が 1 件以上かつ `tables`/`groups` が 0 件なら `logical`、それ以外は `physical` | 物理: `[group #id] "<title>"`、`[table #name \| "name"] "<description>"`（`primary_key` 必須、カラムは `\| "name" \| "type" \| "nullable" \| "description" \|` ＋ `\| --- \| --- \| --- \| --- \|` のパイプ表で記述し `description` 省略時は `null`。末尾 `{ default, check, enum }` 可。`columns` プロパティは `JIKU_DATA_MODEL_COLUMNS_PROPERTY`、見出し／区切り行／列数不備や `=>` は `JIKU_DATA_MODEL_COLUMNS_TABLE`）。`[index #name \| "name"]`・`[fk]` は直前 `[table]` へ付与（`[fk]` に ID・キー・タイトルを書くと `JIKU_UNEXPECTED_SECTION`、親なし（間に `[group]` など別のセクションを挟む場合を含む）は `JIKU_ORPHAN_INDEX` / `JIKU_ORPHAN_FK`、非配列への追加は `JIKU_INVALID_TYPE`）。索引の見出しは `description` に写し、属性や本文との二重指定は `JIKU_DUPLICATE_KEY`。正規形は `description` 属性で出力する。空配列を明示した `indexes = []`・`foreign_keys = []` は保持。論理: `[entity #id] "<title>"`（無向 `edge` 可）、`[relations]`、直下無向 `edge`（`from -- to : "関連名" { from_count = "1", to_count = "0..*" }`。`->` は `JIKU_UNEXPECTED_STATEMENT`、端点・ラベル欠落は `JIKU_DATA_MODEL_RELATION_EDGE`）。モード不整合は `JIKU_MODE_MISMATCH` | `pipe_row`: `name`, `type`, `nullable`, `description` / `edge`: `from`, `to`, `title` |
| `job_flow` | — | `[group #id] "<title>"`、`[job #id] "<title>"`（`edge` 可）、`[step #job_id.step_id \| #step_id] "<title>"`（ドット付きは宣言済みの親から `job_id` を検索、ドットなしは直前 `[job]` へ付与。親なしは `JIKU_ORPHAN_JOB_STEP`）、`[triggers]`、直下 `edge`。`a & b -> c` は `match: "all"`、`a \| b -> c` は `match: "any"`、複数の先行条件に明示した `match` が演算子と矛盾すると `JIKU_CONFLICTING_ATTR`。同じ値は受理する。単一の先行条件は `match` 省略時に `"all"`、明示時は `"all"` または `"any"`、`:exit` 省略時は `"success"` | `trigger`: `target`, `match`, `after` |
| `crud_matrix` | — | `[resource #id] "<title>"`、`[function #id] "<title>"`。`[function]` 内の `access.<resource> = CRU` を `{ resource, operations: ["C", "R", "U"] }` へ変換（同一リソース重複は `JIKU_DUPLICATE_KEY`、`access = ...` の直接代入は `JIKU_CRUD_ACCESS_PROPERTY`、3 階層以上のパスは `JIKU_PATH_CONFLICT`、非文字列値は `JIKU_INVALID_TYPE`） | — |
| `permission_matrix` | — | `[role #id] "<title>"`、`[action] "<action>"`。`permissions.<role> = <level>` で `permissions[role]` を設定（`permissions = { ... }` やヘッダ属性との併用を含め同一ロール重複は `JIKU_DUPLICATE_KEY`） | — |
| `architecture` | `[env]` があれば `environments`、それ以外は `logical` | `logical`: `[node #id] "<title>"`（`edge` 可）、`[connections]`、直下 `edge`（ラベル → **`title`**）。`environments`: 環境名は `[env] "<title>"` または `[env "<title>"]` で指定し、`[node #id] "<title>"`（親なしは `JIKU_ORPHAN_ENV_NODE`）、`[connections]`（親なしは `JIKU_ORPHAN_ENV_CONN`）、`edge` のラベル → **`protocol`**。モード不整合は `JIKU_MODE_MISMATCH` | `connection`: `from`, `to` |
| `swimlane` | — | `[step #id] "<title>"`（`edge` 可）、`[handoffs]`、直下 `edge`（ラベル → `deliverable`） | `handoff`: `from`, `to` |
| `data_flow` | `mappings` が 1 件以上かつ `stages`/`flows` が 0 件なら `mapping`、それ以外は `pipeline` | `pipeline`: `[stage #id] "<title>"`（`edge` 可）、`[flows]`、直下 `edge`（ラベル → `title`）。`mapping`: `[mapping]` → `mappings[]`。モード不整合は `JIKU_MODE_MISMATCH` | `flow`: `from`, `to` |

> 計 `6 + 12 + 12 + 10 = 40` 種（[document.schema.json](./document.schema.json) の `blocks` 要素の定義と一致）。

判定表を評価するときは、各条件セルと入力値の前後の空白を取り除きます（第 3.2 節の `text` と同じ空白集合）。条件セル `"*"` はすべての入力値に一致します。条件セルが 2 件以上の文字列リストである場合は、いずれかの要素が大文字・小文字を区別して完全一致したとき一致します。単一文字列セルは大文字・小文字を区別し、文字列が完全に一致したときだけ一致します。全列が一致した行を原稿順に集めます。シミュレーターで未選択の列は絞り込みに使いません。`condition_domains` が宣言された列の候補集合は、宣言されたドメインを先頭に含みます。

- `first`（省略時の既定値）は先頭の一致行を採用します。
- `unique` は一致行が複数あると違反です。`any` は一致行の結果配列が列順も含めてすべて等しい場合に重複を許します。違反時は該当行を示します。
- `collect` は一致行の結果を原稿順で返し、同じ結果も保持します。
- どの方針でも、一致が 0 件なら結果は未定義です。

判定表に加え、`state_transitions`（単軸・多軸および `flags` / `requires` / `invariants`）、`permission_matrix`、`acceptance_criteria` は式言語を導入せずに宣言的データとして決定論的に評価できます（[rationale.md 第 2.3 節](./rationale.jp.md#23-式条件分岐繰り返し)）。
- **状態機械の軽量モデル検査**: 初期状態（各軸の `initial` または生成遷移を持つ軸の未作成 `null`）から `requires.axes` を満たす遷移を幅優先探索（BFS）し、到達可能な複合状態・発火不能遷移・複合デッドロック・宣言済みまたは外部指定の禁止状態不変条件に対する最短反例トレースを決定論的に算出します。
- **仕様内クロス実行**: `acceptance_criteria` のシナリオまたはケースの `ref` / `requirement_ref` が `decision_table` を指す場合、ケースの `inputs` が全条件列を備えていれば対象判定表を評価し、未カバー・衝突・`expected` との不一致を検出します。
- **行動差分（Behavioral Diff）**: 2 つの仕様ページ間で不変ブロック `#id` ごとに `decision_table`（出力が変化した入力組み合わせ・新規カバー／未カバー・衝突増減）・`state_transitions`（到達可能状態・発火可能遷移・デッドロック増減）・`permission_matrix`（ロール × アクションの権限変化）の差分を算出します。
- **テストオラクル出力**: `decision_table` のルール表、`state_transitions` の状態／遷移網羅トレースと拒否ケース、`acceptance_criteria` の構造化ケース、`permission_matrix` の権限セルを、実装テストランナーがそのまま利用できる JSON 形式で抽出します。

### 4.5 拡張ブロック（`x-`）

種別名が `x-` で始まるブロック（[governance.md 第 2.3 節](./governance.jp.md#23-拡張性カスタムブロック未知属性)）は、次の規則で写します。

| `.jiku` | `SpecDocument` |
| --- | --- |
| ブロックのヘッダ属性とプロパティ文 | `properties`（ドットパスはネストしたオブジェクトに展開。値は JSON 値） |
| `[kind #id \| "key"] "title"` とその下のプロパティ文 | `sections[]` の `{ kind, id?, key?, title?, properties? }`（記載順） |

- 参照リテラル `&...` は[参照の解決規則](./references.jp.md#2-原稿での書き方と-uri-への解決)どおり文字列に解決しますが、参照としては記録しません。正規出力では JSON 文字列で書きます。
- `properties`・`sections` が空の場合はキーを省略します。
- 正規出力では、属性をヘッダではなくプロパティ文として書きます。

---

## 5. 組み込み `service` ID 一覧（全 60 種）

`architecture` のノードおよび `job_flow` のジョブの `service` 属性で使用できる組み込みアイコン ID です。本節の表が正本であり、実装はこの一覧と一致しなければなりません（**MUST**）。

| プロバイダ | 件数 | ID 一覧 |
| --- | --- | --- |
| **AWS** | 24 | `aws.cloudfront`, `aws.route53`, `aws.waf`, `aws.alb`, `aws.apigw`, `aws.ecs`, `aws.eks`, `aws.lambda`, `aws.ec2`, `aws.sqs`, `aws.sns`, `aws.eventbridge`, `aws.stepfunctions`, `aws.kinesis`, `aws.rds`, `aws.aurora`, `aws.dynamodb`, `aws.elasticache`, `aws.s3`, `aws.opensearch`, `aws.cognito`, `aws.kms`, `aws.cloudwatch`, `aws.vpc` |
| **GCP** | 21 | `gcp.cdn`, `gcp.dns`, `gcp.armor`, `gcp.lb`, `gcp.apigw`, `gcp.cloudrun`, `gcp.gke`, `gcp.functions`, `gcp.gce`, `gcp.pubsub`, `gcp.tasks`, `gcp.eventarc`, `gcp.workflows`, `gcp.dataflow`, `gcp.cloudsql`, `gcp.spanner`, `gcp.firestore`, `gcp.memorystore`, `gcp.gcs`, `gcp.bigquery`, `gcp.vpc` |
| **Generic** | 15 | `generic.browser`, `generic.mobile`, `generic.api`, `generic.queue`, `generic.topic`, `generic.dlq`, `generic.worker`, `generic.batch`, `generic.kafka`, `generic.rabbitmq`, `generic.postgres`, `generic.redis`, `generic.storage`, `generic.external`, `generic.vpc` |

---

<a name="6-設計品質-lint-ルール全-19-種"></a>

## 6. 設計品質 lint ルール（全 21 種）

設計品質 lint は、スキーマ検証を通過した `SpecDocument` に対して非ブロッキングのソフト警告を報告します。各警告は `{ rule, blockId, blockTitle, blockType, targetId?, message }` を持ち、`invisible_character` だけは `codePoint`, `path`, `index`, `count` も持ちます。複数ページをまとめて検査するツールでは、同一ページ内の検査に加えてページ横断の `acceptance_case_mismatch` と `glossary_avoid_term` も報告します。

- `targetId` は、発火の原因になった要素の ID です。グループ・画面・ノード・ジョブ・ステージ・手順はその `id`、`state_deadlock` は状態名、`undefined_field_id`・`unplaced_field_id` は対象の `field_id`、`decision_table_conflict` は 1 始まり行番号ペア `"<rowA>-<rowB>"`、`decision_table_gap` は `"gap"`、`decision_table_gap_truncated` は `"gap_truncated"`、`state_unreachable_transition` は `"<axisId>:<from>-><to>:<event>"`（生成遷移は `from` を `"*"`）、`state_invariant_violation` は不変条件の `id`、`state_space_truncated` は `"truncated"`、`acceptance_case_mismatch` はケースの `id`、`api_example_invalid` は `"request_body:<media>"`・`"response:<code>:<media>"`・`"payload"`、`glossary_avoid_term` は検出された禁止表記文字列です。`state_cycle_without_terminal` は循環する状態名を UTF-16 コード単位の昇順に並べた先頭の 1 つで、循環 1 つにつき警告は 1 件です。`invisible_character` と `oversized_markdown` には `targetId` がありません。
- `message` は人が読むための文面であり、規範ではありません。実装は文面と言語を自由に選べます。
- 警告の順序は規定しません。

| `rule` | 対象ブロック | 発火条件 |
| --- | --- | --- |
| `unused_group` | `screen_flow`, `data_model`（`physical`）, `job_flow` | `groups` に定義されているが、どの要素の `group` からも参照されていないグループがある |
| `isolated_screen` | `screen_flow` | 画面 2 件以上かつ遷移 1 件以上のとき、`initial`・`transitions`・`mock_actions` のいずれにも接続されない画面がある |
| `isolated_node` | `architecture`（`logical` / 各環境） | ノード 2 件以上かつ接続 1 件以上のとき、どの接続にも関与せず子ノードの `parent` にもなっていないノードがある |
| `isolated_job` | `job_flow` | ジョブ 2 件以上かつ `triggers` 1 件以上のとき、`triggers` に含まれず `schedule`・`start_time`・`cron` も持たないジョブがある |
| `isolated_stage` | `data_flow`（`pipeline`） | ステージ 2 件以上かつ `flows` 1 件以上のとき、どのフローにも接続されないステージがある |
| `isolated_step` | `swimlane` | `handoffs` 1 件以上のとき、どの引き渡しにも接続されない手順がある |
| `state_deadlock` | `state_transitions`（`single` / 各軸） | 到達対象（`initial`・`creation_transitions[].to`・`transitions[].to`）のうち、出口遷移がなく `terminal` にも含まれない状態がある |
| `state_cycle_without_terminal` | `state_transitions`（`single` / 各軸） | `terminal` が 1 件以上あるとき、自己ループを含む強連結成分で、どの `terminal` 状態にも到達できない循環がある |
| `state_unreachable_transition` | `state_transitions`（`multi`） | 各軸の初期状態・生成遷移から `requires.axes` 制約を満たしつつ遷移をたどっても一度も発火できない生成遷移または通常遷移がある |
| `state_invariant_violation` | `state_transitions`（`single` / `multi`） | ブロック内に宣言された `[invariant #id]` の禁止状態組み合わせ（`forbid.flags` を含む）に初期状態から到達可能である |
| `state_space_truncated` | `state_transitions`（`single` / `multi`） | 状態空間の BFS 探索が上限（2,048 状態）に達して打ち切られた |
| `decision_table_conflict` | `decision_table` | `hit_policy = unique` で同時一致し得る 2 行（ワイルドカード `"*"` および複数値リストセルを考慮）がある、または `hit_policy = any` で同時一致し得るが `outcomes` が異なる 2 行がある |
| `decision_table_gap` | `decision_table` | 全条件列に `condition_domains` が宣言されており、宣言ドメインの直積（64 通り以下）にどのルールにも一致しない組み合わせが存在する |
| `decision_table_gap_truncated` | `decision_table` | 全条件列に `condition_domains` が宣言されているが、宣言ドメインの直積が上限（64 通り）を超えて網羅性検査を打ち切った |
| `acceptance_case_mismatch` | `acceptance_criteria` | シナリオまたはケースの `ref` / `requirement_ref` が同一ページ内（複数ページ検査時は他ページも含む）の `decision_table` を指し、ケースの `inputs` が対象判定表の全条件列を備えるとき、一致ルール 0 件・`unique`/`any` 衝突・または `expected` と厳密一致しない評価結果となる |
| `api_example_invalid` | `api_operation`, `event_contract` | `request_body.content.*`・`responses.*.content.*`・`payload` で `example` が同じ項目の JSON Schema（`schema`）の制約に適合しない |
| `glossary_avoid_term` | 本文系ブロック（`markdown`, `callout`, `disclosure`, `compare`, `requirements`, `use_case`, `decision_record`） | 同一ページ（複数ページ検査時は他ページも含む）の `glossary_items` で定義された禁止表記（`avoid`）が、コードブロック・インラインコードを除く本文に出現している |
| `undefined_field_id` | `html`（`fields` 指定時または `split_view` で `field_definitions` と対になり `data-field-id` を含むとき）, `screen_layout` | `html` 内の `data-field-id` または `screen_layout` の `kind = custom` 領域 `source` 内 `data-field-id`（基本実体参照および 10 進・16 進数値文字参照をデコードして照合。コメントおよび `style` / `script` / `textarea` / `title` / `xmp` / `iframe` / `noembed` / `noframes` / `plaintext` 本文内は除外）、または `screen_layout` の `items[].field` が参照先 `field_definitions` の `id` に定義されていない |
| `unplaced_field_id` | `html`（同上）, `screen_layout` | 参照先 `field_definitions` の `id` 付き項目が `html` の `data-field-id`、または `screen_layout` の `items[].field`・`kind = custom` 領域の `data-field-id` に 1 度も配置されていない |
| `invisible_character` | 全ブロック | ブロック内の任意の文字列値に文中 BOM（`U+FEFF`）・ゼロ幅スペース（`U+200B`）・ワードジョイナー（`U+2060`）・ソフトハイフン（`U+00AD`）・双方向制御文字（`U+202A`–`U+202E`, `U+2066`–`U+2069`）が含まれる（`U+200C`/`U+200D` は除外）。同一項目・同一コードポイントは 1 件に集約 |
| `oversized_markdown` | `markdown` | `body` が 8,000 UTF-16 コード単位を超える |

---

## 7. 入力ファイルと埋め込み言語サブセット

### 7.1 入力ファイルと文字コード

入力集合の作り方（ファイル・ディレクトリの収集、重複除去）、厳格な UTF-8 での読み込み、`assets/` の配置は [tooling.md 第 4 節](./tooling.jp.md#4-入力集合とファイルの読み方) に定めます。プロジェクトと参照の解決規則は [references.md 第 7 節](./references.jp.md#7-プロジェクトと解決規則) に定めます。

### 7.2 埋め込み言語サブセット

- **Markdown 本文**（`markdown`, `callout`, `disclosure`, `compare`, `diagram` の `details`）:
  - CommonMark に **GFM の 3 拡張**（テーブル・タスクリスト・オートリンクリテラル）を有効化します。
  - テーブル行でヘッダ列幅を超える余剰セルは GFM 仕様どおり切り捨てます（リンク・画像検査対象からも除外）。
  - 画像は `![空でない代替文](asset:<ファイル名>)` のみ許可（参照リンク形式 `![alt][id]` も定義 URL を解決して同一検査）。外部 URL・`data:` URI・空代替文はスキーマエラーです。
- **インライン Markdown**（`table` セル）:
  - 改行（`\r\n` / `\r` / `\n`）単位で分割し、CommonMark の全ブロック構文（引用・フェンス／インデントコード・定義・ATX/Setext 見出し・HTML フロー・リスト・水平線）を無効化してインライン構文（強調・斜体・インラインコード・リンク）のみ解釈します。
  - 生 HTML トークンはプレーンテキストとして保持し、画像は代替テキストのみ抽出します。
- **Mermaid（`diagram.source`）**:
  - 最大 `20,000` 文字。ディレクティブ `%%{` を禁止。対応種別はフローチャート（`flowchart` / `graph`）・シーケンス図・ER 図・ガントチャート。
- **HTML モック（`html.source`）**:
  - `<meta>` / `<base>` タグ禁止。レンダラーはスクリプト実行権限のない `sandbox` 付き `iframe` で描画します。
