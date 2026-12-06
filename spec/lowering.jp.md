# Jiku v1.0 Layer 2 変換・意味仕様（Lowering & Catalog）

[English](lowering.en.md) · [日本語](lowering.jp.md)

[値変換と衝突](#1-値変換とキー衝突規則) · [未決 `?` と `&` 参照](#2-未決リテラルと型付き参照の評価規則) · [メタデータと共通制約](#3-ページメタデータと共通制約) · [全38ブロック写像](#4-全-38-種ブロックの-jiku--specdocument-写像) · [組み込み service ID](#5-組み込み-service-id-一覧全-60-種) · [設計品質 lint](#6-設計品質-lint-ルール全-10-種) · [マルチファイルと埋め込み言語](#7-マルチファイル解決モデルと埋め込み言語サブセット) · [適合性・運用仕様](./governance.jp.md)

本書は、Core Layer 1 の AST（[spec/grammar.md](./grammar.jp.md)）と `SpecDocument` JSON（静的 JSON Schema: [spec/document.schema.json](./document.schema.json)、参照実装: `src/specs/jiku/`, `src/specs/document.ts`）の間の変換規則・境界制約・lint ルール・マルチファイル解決を定めます。執筆ガイドは [spec/blocks.md](./blocks.jp.md) を参照してください。

---

## 1. 値変換とキー衝突規則

Layer 2 変換（`validateSpecJiku` / `parseSpecJiku`）は、次の手順で実行します。

1. **入力長チェック**: BOM 除去・改行正規化**前**の `source.length`（UTF-16 コード単位）が `1,000,000`（`maxSpecJikuLength`）を超えると即座に `JIKU_MAX_LENGTH` を返し、字句解析を行いません。
2. **Core Layer 1 パース**: `parseJikuCore(source)` の診断をそのまま引き継ぎます。
3. **ヘッダ必須**: `ast.header` が存在しない場合は `JIKU_MISSING_HEADER` を報告します。`version` プロパティが未指定のときは `1` を補完します。
4. **事前エラー時の停止**: 字句・構文・構造変換（`JIKU_UNRESOLVED_TBD` を含む）で `severity === "error"` の診断が 1 件以上ある場合、Valibot スキーマ検証には進まず返却します。
5. **スキーマ検証**: すべてのオブジェクトは `strictObject` で検証し、未定義キーは `JIKU_SCHEMA_INVALID` で拒否します。

### 1.1 `JikuValue` → JSON 値（`jikuValueToJs`）

- 変換再帰深度が `64`（`MAX_VALUE_DEPTH`、`depth > 64`）を超えると `JIKU_MAX_DEPTH` を報告し `null` を返します。
- `string` / `number` / `boolean` / `null` は対応するプリミティブ値、`symbol` はそのまま文字列値へ変換します。
- `list` と `tuple` はともに JSON 配列へ変換します（`screen_flow` の `hotspot` のみ後述のタプル正規化を行います）。
- `object` の各エントリおよびステートメントの `property` は、ドットパス `segments` に従って `setNestedPath` でネスト展開します。
  - **プロトタイプ汚染防止**: プロパティ設定は常に `Object.defineProperty`（`defineProp`）と `Object.hasOwn` を使い、`__proto__`・`constructor`・`prototype` 等も通常の独自プロパティとして扱ったうえで `strictObject` 検証（`JIKU_SCHEMA_INVALID`）で拒否します。
  - **重複キー（`JIKU_DUPLICATE_KEY`）**: 同一オブジェクト／ヘッダ属性＋本文プロパティ間で同じ末端キーに値を二度代入した場合に報告します（ヘッダ `attrs` が先に適用され、続けて `statements` の `property` が適用されます）。
  - 文書の `blocks` はブロック宣言用に予約する。ヘッダ属性やトップレベルの `blocks = ...` は `JIKU_DUPLICATE_KEY`、その配下へのドット代入は `JIKU_PATH_CONFLICT` とする。
  - **パス衝突（`JIKU_PATH_CONFLICT`）**: 途中セグメントに既にスカラー値・`null`・配列が入っているパスへ代入した場合に報告します（例: `a = 1` の後に `a.b = 2`）。
  - **構造属性衝突（`JIKU_CONFLICTING_ATTR`）**: ディレクティブやエッジの構文位置で既に決まるキー（`protectedKeys`）を末尾 `{ ... }` 内で重複指定した場合に報告します。

---

## 2. 未決リテラル（`?`）と型付き参照（`&...`）の評価規則

### 2.1 未決リテラル `?`（TBD）

- `?` または `? "メモ"` が出現すると、必ず `tbdItems[]` に `{ path, note?, span? }` として記録します。
- **`allowTbd: false`（既定・`parseSpecJiku`）**: `JIKU_UNRESOLVED_TBD` エラーを追加します。
- **`allowTbd: true`（下書き検証）**: `JIKU_UNRESOLVED_TBD` は追加しませんが、変換関数は内部センチネル `TBD_SENTINEL` を返し、**該当プロパティの代入を省略し、リスト／タプル／表行の該当要素を取り除きます**（`src/specs/jiku/blocks/shared.ts`）。
  - したがって、省略可能な任意項目（例: `interim = ? "確認中"`）に `?` を置いた場合は `valid: true` になり得ます。
  - 一方、**必須項目**や **`table` / `decision_table` のセル**（列数不一致になる）に `?` を置いた場合は、`allowTbd: true` でも Valibot 検証が `JIKU_SCHEMA_INVALID` を返します（`tbdItems[]` 自体は取得可能です）。

### 2.2 型付き参照リテラル `&...` の解決（`resolveJikuRef`）

`&` を除いた本体 `raw` は次の優先順で文字列へ解決され、`references[]` に `{ path, raw: "&" + value, resolved, span? }` を記録します。

| `raw` の先頭 | 解決結果（`resolved`） | 備考 |
| --- | --- | --- |
| `asset:` | 末尾キー名が **`asset`** の場合のみ `asset:` を除去したファイル名。それ以外は `"asset:..."` のまま | `ASSET_KEYS = { "asset" }`（`image.asset`, `screen.asset`, `node.asset` 等） |
| `code:` | `"code://" + raw.slice(5)` | 例: `&code:src/a.ts#L10` → `"code://src/a.ts#L10"` |
| `http://` または `https://`（大小文字無視） | `raw` のまま | 正規出力時は常に JSON クォート文字列 `"..."` |
| `spec://` | `raw` のまま | 二重プレフィックス（`spec://spec://...`）にならない |
| 上記以外 | `"spec://" + raw` | 例: `&REV-001#permissions` → `"spec://REV-001#permissions"` |

**逆変換（`SpecDocument` → `.jiku`、`encodeRefValue` / `encodeAssetValue`）**:
- `spec://...` は本体が `isValidRefLiteralBody`（先頭 `[A-Za-z_]`、残余が `RefBodyChar`）を満たし、かつ `asset:`・`code:`・`http(s)://`・`spec://` のいずれでも始まらない場合のみ `&...` で出力し、それ以外は `"..."` にフォールバックします。
- `code://...` は `code:<本体>` が `isValidRefLiteralBody` を満たす場合のみ `&code:...`、`|` や空白等を含む場合は `"code://..."` にフォールバックします。
- `asset` は `asset:<ファイル名>` が `isValidRefLiteralBody` を満たす場合のみ `&asset:...`、それ以外は `"..."` にフォールバックします。
- `http(s)://` は正規出力では常に `"..."` とします。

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
| `sort_order` | `number` | 任意 | IEEE 754 安全整数（`safeInteger`） | 未設定（マージ既定 `0`） |
| `doc_status` | `string \| null` | 任意 | `draft` / `proposed` / `active` / `on_hold` / `deprecated` / `rejected`、または `null` | 未設定（マージ既定 `null`） |
| `source_commit` | `string \| null` | 任意 | `trim` 後 1〜100 文字・制御文字なし、または `null` | 未設定（マージ既定 `null`） |
| `description` | `string` | 任意 | 空文字・空白のみ不可（`text`） | 未設定 |
| `blocks` | `Block[]` | 必須 | 1 件以上、ブロック `id` 重複不可、`split_view` の参照整合 | なし |

### 3.2 共通フィールド・URI・ブロック横断制約

- **`text` 制約**（`src/specs/block-fields.ts`）: 特に明記がない文字列項目は空文字 `""` および空白文字のみ（`s.trim().length === 0`）を禁止します。
- **`id` 制約**: `/^[A-Za-z][A-Za-z0-9_-]*$/`（`spec_key`・ブロック `id`・各要素 `id` で共通。なお SQL テーブル名／列名／索引名はハイフンを含まない英字始まりの英数字と下線）。
- **配列件数上限**: 個別表記のない必須配列は `1〜200` 件（`maxBlockEntries = 200`）。
- **`spec://` URI**: `^spec://[A-Za-z][A-Za-z0-9_-]*(?:#[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*){0,2})?$`（最大 3 段アンカー: `#ブロック` / `#ブロック.項目` / `#ブロック.テーブル.列`）。
- **`code://` URI**（`src/specs/spec-uri.ts`）:
  - 形式: `^code://([^\s#\\]+)(?:#L([1-9]\d*)(?:-L([1-9]\d*))?)?$`
  - 最大 `500` 文字（`maxCodeReferenceLength`）、制御文字禁止。
  - パストラバーサル防止: パスセグメントに空（`//`）・`.`・`..` を禁止、先頭セグメントの Windows ドライブレター（`^[A-Za-z]:$`）を禁止、パーセントエンコード済みの `%2e`・`%2f`・`%5c`・`%00`（大小文字無視）を禁止。
  - 行番号は 1 以上の `safeInteger`、`endLine >= startLine`。
- **`http(s)://` URI**: 制御文字なし、`^https?://`（大小文字無視）、かつ `URL.canParse(href)` が真。
- **画像アセットファイル名**（`src/specs/markdown-images.ts`）: 最大 `128` 文字、`^[a-zA-Z0-9][\w.-]*\.(?:png|jpe?g|webp|svg)$`（拡張子は大小文字無視）。
- **`html` ブロックのタグ禁止**（`src/specs/document.ts`）: `<meta` および `<base` タグ（大小文字無視）を含む `source` はスキーマ検証で拒否します。
- **`split_view` の参照整合**（`src/specs/document.ts`）: `left`・`right` はいずれも同一ページ内に存在するブロック ID であり、かつ参照先が `split_view` であってはなりません（ネスト禁止）。

---

## 4. 全 38 種ブロックの `.jiku` ⇔ `SpecDocument` 写像

すべてのブロックは `[[<type> #<id>]] "<title>" [attrs]` から `{ id, type, title, ...attrs, ...properties }` を構築します。正規シリアライズでは `display.*` プロパティをブロック先頭に出力します（`display.menu_group` は常にクォート文字列、他の `display.*` はシンボル化可能なら裸出力）。

### 4.1 子セクションなしブロック（6 種）

子セクションを書くと `JIKU_UNEXPECTED_SECTION` を報告します。

| `type` | 直下プロパティ・正規出力の特徴 |
| --- | --- |
| `markdown` | `body`（正規出力は `"""markdown ... """`） |
| `callout` | `tone`, `body`（改行を含むとき生フェンス） |
| `html` | `source`（正規出力は `"""html ... """`、`meta`/`base` タグ禁止）, 任意 `description` |
| `split_view` | `left`, `right`, 任意 `description`, `display.ratio`, `display.link_by` |
| `error_definition` | `cause`, `message`, `retry`, 任意 `audience`, `recovery` |
| `event_contract` | `event_name`, `producer`, `consumer`, 任意 `delivery_guarantee`, `ordering`, `idempotency_key`, `deduplication`, `out_of_order`, `retry_policy`, `recovery_ref`, `payload.schema`, `payload.example` |

### 4.2 単一リスト型ブロック（12 種、`jikuToItemListBlock`）

既存プロパティ配列（例: `items = [...]`）が直下にある場合、子セクションから生成した要素がその末尾に追加されます。未対応セクションは `JIKU_UNKNOWN_SECTION`。

| `type` | 対象配列フィールド | 許可セクション `kind`（先頭が正規形） | `#id` 写像先 | `"key"`（無ければ `#id`）写像先 | `"title"` 写像先 |
| --- | --- | --- | --- | --- | --- |
| `links` | `items` | `link`, `item` | — | — | `title` |
| `disclosure` | `items` | `item` | — | — | `title` |
| `checklist` | `items` | `item` | `id` | — | `title` |
| `open_questions` | `items` | `question`, `item` | — | — | `question` |
| `glossary_items` | `items` | `term`, `item` | `id` | — | `term` |
| `field_definitions` | `fields` | `field` | `id` | — | `name` |
| `runbook` | `steps` | `step` | `id` | — | `title` |
| `config_definitions` | `items` | `config`, `item` | — | `key` | — |
| `code_tabs` | `tabs` | `tab` | — | — | `title` |
| `requirements` | `items` | `req`, `item` | `id` | — | — |
| `impact_analysis` | `findings` | `finding` | — | — | — |
| `record_layout` | `fields` | `field` | — | — | `name` |

> 上表は 12 種です（`record_layout` を含む。`record_layout` は `format = fixed | delimited` の自動推論を行わないため明示必須です）。

### 4.3 階層・マップ・専用構造ブロック（10 種）

| `type` | 許可セクションと位置引数 | 親セクション要件・特殊写像 |
| --- | --- | --- |
| `image` | `[annotation] "<title>"` → `annotations[]` | セクション 0 件なら `annotations` 未設定 |
| `diagram` | `[node "<ID>" \| #ID] "<summary>"` → `nodes[ID]`、`[edge "<ID>" \| #ID] "<summary>"` → `edges[ID]` | `ID` 欠落時は `JIKU_UNKNOWN_SECTION`。正規出力の `source` は `"""mermaid ... """`。任意の `display.tone_prefix`（`/^[A-Za-z][A-Za-z0-9_-]*$/`・最大 32 文字、既定 `jiku`）で Mermaid テーマ適応クラス接頭辞（`<prefix>-info` 等）をカスタマイズ可能 |
| `acceptance_criteria` | `[scenario] "<title>"` → `scenarios[]`、`[case #id]` → 直前シナリオの `cases[]` | `[scenario]` なしの `[case]` は `JIKU_ORPHAN_CASE`。`[case]` 内の `input.<name> = <val>`（`key.length >= 2`）は `inputs[]` の `{ name, value }` へ展開（既存 `inputs` 配列の後ろに結合） |
| `api_operation` | `[param \| parameter "<name>" \| #name \| "<name>"]` → `parameters[]`、`[request_body] "<description>"` → `request_body`、`[response "<status>" \| #status] "<description>"` → `responses[status]`、`[header "<name>" \| #name \| "<name>"]` → 直前応答の `headers[]` | `[response]` のキー欠落は `JIKU_RESPONSE_STATUS`、`[response]` なしの `[header]` は `JIKU_ORPHAN_HEADER`。`[param]`/`[header]` の名前は `key ?? id ?? title` の優先順。同じステータスの応答または単一のリクエスト本文を二度宣言したときは、プロパティ形式との併用も含めて二度目に `JIKU_DUPLICATE_KEY` を返す。正規出力のメディア本文は `content."type/subtype".schema` / `.example` |
| `use_case` | `[step #id]` → `main_flow[]`、`[extension #id]` → `extensions[]` | `extensions` が 0 件なら省略 |
| `slo_targets` | `[target] "<title>"` → `targets[]`、`[alert]` → 直前ターゲットの `alerts[]` | `[target]` なしの `[alert]` は `JIKU_ORPHAN_ALERT` |
| `decision_record` | `[alternative] "<option>"` → `alternatives[]` | セクション 0 件なら省略 |
| `compare` | `[left] "<title>"` → `left`、`[right] "<title>"` → `right` | 同側を再記述すると後勝ちで上書き |
| `report_layout` | `[section] "<title>"` → `sections[]`、`[field #id] "<title>"` → 直前セクションの `fields[]` | `[section]` なしの `[field]` は `JIKU_ORPHAN_REPORT_FIELD`。`fields` が配列以外なら `JIKU_INVALID_TYPE` |
| `table` | ブロック直下に `pipe_row` / `pipe_sep` / 旧 `row`、互換セクション `[rows]`（`pipe_row` / `row` のみ） | `pipe_sep` あり時は直前 1 行を `columns`（`columns` 属性との重複は `JIKU_TABLE_DUPLICATE_HEADER`）、後続を `rows`。`pipe_row` の `=>` は `JIKU_TABLE_PIPE_ARROW`、末尾 `{ ... }` は `JIKU_TABLE_PIPE_ATTRS`。正規出力は常にパイプ表 |

### 4.4 図表・マトリクス・判定表ブロック（10 種）

| `type` | `mode` 省略時推論 | 許可セクション・ステートメントと写像 | 保護キー（`JIKU_CONFLICTING_ATTR`） |
| --- | --- | --- | --- |
| `decision_table` | — | 直下に `pipe_row` / `pipe_sep` / 旧 `rule`、互換 `[rules]`（`pipe_row` / `rule`）。見出し `\| c1 \| c2 => \|` は `outcome_columns` 未指定、`\| c1 \| c2 => o1 \|` は `outcome_columns = ["o1"]`。`rule` の `conditions` → `values`、`outcomes` → `outcomes`。正規出力はパイプ表 | `rule` / `pipe_row`: `values`, `outcomes` |
| `state_transitions` | `[axis]` が 1 件以上なら `multi`、それ以外は `single` | `[flag #id] "<title>"` → `flags[]`、`[axis #id] "<title>"` → `axes[]`（`state`/`edge` 可）、互換 `[transitions]`（`single` 用）。`single` ではブロック直下にも `state`/`edge` 可。`* -> to : "ev"` → `creation_transitions[]`、`from -> to : "ev"` → `transitions[]`。ラベル（`event`）必須（欠落は `JIKU_STATE_EDGE_EVENT`）。モード不整合は `JIKU_MODE_MISMATCH` | `creation`: `to`, `event` / `transition`: `from`, `to`, `event` / `state`: `name`, `description` |
| `screen_flow` | — | `[group #id] "<title>"`、`[screen #id] "<title>"`（内部に `edge`/`journey` 可）、`[mock_action]`（直前 `[screen]` へ付与、親なしは `JIKU_ORPHAN_MOCK_ACTION`）、`[transitions]` / `[journeys]`、直下 `edge`/`journey`。`from -> to : "cond"`（`to` が `node` → `to`、`ref` → `to_ref`）。`hotspot` タプルは 2 要素 `(x, y)`・4 要素 `(x, y, width, height)`・5 要素 `(x, y, width, height, title)` を展開（それ以外の長さは `JIKU_HOTSPOT_TUPLE`） | `edge`: `from`, `to`, `to_ref`, `condition` / `journey`: `id`, `title`, `steps` |
| `data_model` | `entities` または `relations` が 1 件以上かつ `tables`/`groups` が 0 件なら `logical`、それ以外は `physical` | 物理: `[group #id] "<title>"`、`[table #name \| "name"] "<description>"`（`pk` は `primary_key` の別名、`column`/`index`/`fk` 文を許可）。論理: `[entity #id] "<title>"`（`relation` 可）、`[relations]`、直下 `relation`。`col` は末尾 `{ description }` 未指定時に位置引数 `description` を採用。物理テーブルの `indexes` と `foreign_keys` は省略と空配列を区別し、空配列を明示した場合は `indexes = []`・`foreign_keys = []` を出力する。モード不整合は `JIKU_MODE_MISMATCH` | `col`: `name`, `type`, `nullable` / `index`: `name`, `columns`, `expression` / `fk`: `columns`, `table`, `references` / `relation`: `from`, `to`, `title`, `from_count`, `to_count` |
| `job_flow` | — | `[group #id] "<title>"`、`[job #id] "<title>"`（`edge` 可）、`[step #job_id.step_id \| #step_id] "<title>"`（ドット付きは宣言済みの親から `job_id` を検索、ドットなしは直前 `[job]` へ付与。親なしは `JIKU_ORPHAN_JOB_STEP`）、`[triggers]`、直下 `edge`。`a & b -> c` は `match: "all"`、`a \| b -> c` は `match: "any"`、複数の先行条件に明示した `match` が演算子と矛盾すると `JIKU_CONFLICTING_ATTR`。同じ値は受理する。単一の先行条件は `match` 省略時に `"all"`、明示時は `"all"` または `"any"`、`:exit` 省略時は `"success"` | `trigger`: `target`, `match`, `after` |
| `crud_matrix` | — | `[resource #id] "<title>"`、`[function #id] "<title>"`（`crud` 文を許可）。`crud res : CRU` は `operations` を 1 文字ずつ配列化（`["C", "R", "U"]`） | — |
| `permission_matrix` | — | `[role #id] "<title>"`、`[action] "<action>"`（`perm` 文を許可）。`perm role = level` → `permissions[role] = level` | — |
| `architecture` | `[env]` または `[environment]` があれば `environments`、それ以外は `logical` | `logical`: `[node #id] "<title>"`（`edge` 可）、`[connections]`、直下 `edge`（ラベル → **`title`**）。`environments`: `[env \| environment] "<title>"`、`[node #id] "<title>"`（親なしは `JIKU_ORPHAN_ENV_NODE`）、`[connections]`（親なしは `JIKU_ORPHAN_ENV_CONN`）、`edge` のラベル → **`protocol`**。モード不整合は `JIKU_MODE_MISMATCH` | `connection`: `from`, `to` |
| `swimlane` | — | `[step #id] "<title>"`（`edge` 可）、`[handoffs]`、直下 `edge`（ラベル → `deliverable`） | `handoff`: `from`, `to` |
| `data_flow` | `mappings` が 1 件以上かつ `stages`/`flows` が 0 件なら `mapping`、それ以外は `pipeline` | `pipeline`: `[stage #id] "<title>"`（`edge` 可）、`[flows]`、直下 `edge`（ラベル → `title`）。`mapping`: `[mapping]` → `mappings[]`。モード不整合は `JIKU_MODE_MISMATCH` | `flow`: `from`, `to` |

> 計 `6 + 12 + 10 + 10 = 38` 種（`src/specs/document.ts` の `blockSchema` と完全一致）。

---

## 5. 組み込み `service` ID 一覧（全 60 種）

`architecture` のノードおよび `job_flow` のジョブの `service` 属性で使用できる組み込みアイコン ID です（正本: `src/specs/cloud-services.ts`）。

| プロバイダ | 件数 | ID 一覧 |
| --- | --- | --- |
| **AWS** | 24 | `aws.cloudfront`, `aws.route53`, `aws.waf`, `aws.alb`, `aws.apigw`, `aws.ecs`, `aws.eks`, `aws.lambda`, `aws.ec2`, `aws.sqs`, `aws.sns`, `aws.eventbridge`, `aws.stepfunctions`, `aws.kinesis`, `aws.rds`, `aws.aurora`, `aws.dynamodb`, `aws.elasticache`, `aws.s3`, `aws.opensearch`, `aws.cognito`, `aws.kms`, `aws.cloudwatch`, `aws.vpc` |
| **GCP** | 21 | `gcp.cdn`, `gcp.dns`, `gcp.armor`, `gcp.lb`, `gcp.apigw`, `gcp.cloudrun`, `gcp.gke`, `gcp.functions`, `gcp.gce`, `gcp.pubsub`, `gcp.tasks`, `gcp.eventarc`, `gcp.workflows`, `gcp.dataflow`, `gcp.cloudsql`, `gcp.spanner`, `gcp.firestore`, `gcp.memorystore`, `gcp.gcs`, `gcp.bigquery`, `gcp.vpc` |
| **Generic** | 15 | `generic.browser`, `generic.mobile`, `generic.api`, `generic.queue`, `generic.topic`, `generic.dlq`, `generic.worker`, `generic.batch`, `generic.kafka`, `generic.rabbitmq`, `generic.postgres`, `generic.redis`, `generic.storage`, `generic.external`, `generic.vpc` |

---

## 6. 設計品質 lint ルール（全 10 種）

`collectSpecLintWarnings`（`src/specs/lint.ts`）は、スキーマ検証を通過した `SpecDocument` に対して非ブロッキングのソフト警告を報告します。各警告は `{ rule, blockId, blockTitle, blockType, targetId?, message }`（`invisible_character` のみ追加で `codePoint`, `path`, `index`, `count`）を持ちます。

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
| `invisible_character` | 全ブロック | ブロック内の任意の文字列値に文中 BOM（`U+FEFF`）・ゼロ幅スペース（`U+200B`）・ワードジョイナー（`U+2060`）・ソフトハイフン（`U+00AD`）・双方向制御文字（`U+202A`–`U+202E`, `U+2066`–`U+2069`）が含まれる（`U+200C`/`U+200D` は除外）。同一項目・同一コードポイントは 1 件に集約 |
| `oversized_markdown` | `markdown` | `body.length > 8000`（`oversizedMarkdownThreshold`、UTF-16 コード単位） |

---

## 7. マルチファイル解決モデルと埋め込み言語サブセット

### 7.1 プロジェクト／マルチファイル解決（`src/tools/inputs.ts`, `src/tools/lint.ts`）

- **入力収集（`listJikuInputs`）**: ファイルまたはディレクトリを受け取ります。ディレクトリ指定は**直下の `.jiku` ファイルのみ**（非再帰・ファイル名昇順）を収集し、`.jiku` が 0 件のディレクトリはエラーです。複数引数で同一ファイルに到達した場合は `realpath` で重複排除します（`fmt` のみ明示シンボリックリンクを別エントリとして扱います）。
- **文字コード検証（`readUtf8File`）**: `TextDecoder("utf-8", { fatal: true, ignoreBOM: true })` で厳格にデコードし、不正 UTF-8 バイト列はエラーとします。
- **`spec_key` の一意性**: 入力集合内で同じ `spec_key` を持つファイルが重複した場合、2 件目以降をエラーとし、重複コピー側の警告・参照検査は抑制します。
- **`spec://` 参照解決**:
  - 同一ページ内（`ref.key === page.key`）の未定義アンカーは**エラー**。
  - 別ページ（`ref.key !== page.key`）の未存在ページまたは未定義アンカーは**警告**（`options.partial: true` のときは入力集合に存在しないページへの参照を無視）。
- **`assets/` の配置**: CLI レンダラー（`src/render.tsx`）は、入力 `.jiku` ファイルと**同じディレクトリ直下の `assets/<ファイル名>`** から画像を読み込みます。
- **`code://` の基準**: リポジトリルート基準の相対パス文字列として検証・保持します（レンダラーはリンクではなく不活性なバッジとして表示し、ファイル存在確認は行いません）。

### 7.2 埋め込み言語サブセット

- **Markdown 本文**（`markdown`, `callout`, `disclosure`, `compare`, `diagram` の `details`、`src/specs/markdown-parser.ts`）:
  - CommonMark に **GFM の 3 拡張**（テーブル `gfmTable`・タスクリスト `gfmTaskListItem`・オートリンク `gfmAutolinkLiteral`）を有効化します。
  - テーブル行でヘッダ列幅を超える余剰セルは GFM 仕様どおり切り捨てます（リンク・画像検査対象からも除外）。
  - 画像は `![空でない代替文](asset:<ファイル名>)` のみ許可（参照リンク形式 `![alt][id]` も定義 URL を解決して同一検査）。外部 URL・`data:` URI・空代替文はスキーマエラーです。
- **インライン Markdown**（`table` セル、`src/specs/inline-markdown.ts`）:
  - 改行（`\r\n` / `\r` / `\n`）単位で分割し、CommonMark の全ブロック構文（引用・フェンス／インデントコード・定義・ATX/Setext 見出し・HTML フロー・リスト・水平線）を無効化してインライン構文（`strong`, `emphasis`, `inlineCode`, `link`）のみ解釈します。
  - 生 HTML トークンはプレーンテキストとして保持し、画像は代替テキストのみ抽出します。
- **Mermaid（`diagram.source`）**:
  - 最大 `20,000` 文字。ディレクティブ `%%{` を禁止。対応種別はフローチャート（`flowchart` / `graph`）・シーケンス図・ER 図・ガントチャート。
- **HTML モック（`html.source`）**:
  - `<meta>` / `<base>` タグ禁止。レンダラーはスクリプト実行権限のない `sandbox` 付き `iframe` で描画します。
