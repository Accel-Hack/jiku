# Jiku の仕様ページとブロック

### 3.4 文中の不可視文字の扱い

字句解析の前処理で除去するのは、ファイル先頭の BOM（U+FEFF）だけとする。文字列や本文の途中にある BOM、ゼロ幅スペース、双方向制御文字などの不可視文字は、パーサーが取り除かず、入力のまま値として保持する。構文エラーにもしない。

これらの文字は見た目で分からず、意図せず混入したことに気づきにくい。そのため、パース後の設計品質 lint が `invisible_character` として警告する。対象の文字と対象外の文字は[不可視文字の検出規則](../src/text.ts)に定める。

不可視文字そのものを仕様書で説明するときは、実体の文字を書かず、`U+FEFF` のようなコードポイント表記か、文字として書いたエスケープ表記を使う。

## 4. 基本的な使い方

ページ先頭に `[spec <SPEC_KEY>] "<タイトル>"` を置き、ページメタデータ（`version = 1` は省略時も `1` として補完、`type`・`group_key`・`parent_key`・`sort_order`・`doc_status`・`source_commit`・`description`）に続けて `[[<block_type> #<block_id>]] "<見出し>"` でブロックを並べます。

```jiku
[spec REV-001] "仕様レビューの進め方"
version = 1
doc_status = active
description = "下書きの共有から承認までの手順をまとめます。"

[[markdown #overview]] "レビューを始める"
display.menu_group = "基本"
body = """markdown
Editor が仕様を **Draft** として共有したら、レビュアーは各セクションに指摘を残します。
[担当者と操作](spec://REV-001#permissions)を確認してください。
"""

[[table #permissions]] "担当者と操作"
caption = "所属プロジェクト内での権限"
| "担当者" | "レビューで行うこと" | "承認" |
| --- | --- | --- |
| "Viewer" | "閲覧とコメント投稿" | "不可" |
| "Editor" | "下書きの作成と修正" | "不可" |
| "Admin" | "修正内容の確認と承認" | "可" |

[[open_questions #questions]] "未決事項"

[question] "承認後に本文を更新した場合の通知先は誰か。"
owner = "プロダクト担当"
status = open
interim = ? "プロダクト定例で確定予定"
```

---

## 5. 複雑な設計図表の記述ガイド

### 5.1 遷移図（多軸状態遷移 `state_transitions` ＋ 画面遷移 `screen_flow`）

- 作成遷移は `* -> state : "イベント"`、通常遷移は `from -> to : "イベント" { guard, requires, ref }` で記述します。
- 多軸状態遷移では `[flag #id]` と `[axis #id]` をフラットに並べ、他軸条件は `requires.axes.<axis_id> = [...]`、フラグ条件は `requires.flags.<flag_id> = true` で記述します。
- 画面遷移では外部ページへの遷移を `from -> &SPEC-KEY#block : "条件" { to_title = "..." }`、ホットスポットを `hotspot = (x, y, width, height)`、代表経路を `journey #id "名称" : a -> b -> c` で 1 行記述できます。

```jiku
[[state_transitions #order_states]] "注文と決済の多軸状態遷移"
display.view = simulator
mode = multi

[flag #fraud_checked] "不正検知済み"
default = false

[axis #order] "注文ステータス"
initial = draft
terminal = [completed, cancelled]
state draft "下書き"
state confirmed "注文確定"
* -> draft : "注文作成" { guard = "カートに1件以上" }
draft -> confirmed : "確定" { requires.flags.fraud_checked = true }
confirmed -> completed : "配送完了" { requires.axes.payment = [captured] }
confirmed -> cancelled : "キャンセル"

[axis #payment] "決済ステータス"
initial = unauthorized
terminal = [refunded, voided]
unauthorized -> authorized : "与信確保"
authorized -> captured : "売上確定" { requires.axes.order = [confirmed] }
authorized -> voided : "与信取消" { requires.axes.order = [cancelled] }
captured -> refunded : "返金完了"

[[screen_flow #checkout_flow]] "購入画面遷移"
initial = cart

[group #shop] "購入フロー"
[screen #cart] "カート" { group = shop, kind = page, path = "/cart" }
[screen #confirm] "注文確認" { group = shop, kind = page, asset = &asset:confirm.png }
[screen #done] "完了" { group = shop, scope = shared }

[transitions]
cart -> confirm : "レジへ進む" { action = "次へ", trigger = ui, hotspot = (80, 90, 18, 8) }
confirm -> done : "注文を確定" { action = "確定する", trigger = ui }
confirm -> &ERR-001#TIMEOUT : "タイムアウト" { to_title = "期限切れ画面", trigger = timer, tone = error }

[journeys]
journey #happy "正常購入ルート" : cart -> confirm -> done
```

### 5.2 ER 図（物理 `data_model` ＋ 論理 `data_model`）

- 物理モデルでは `col <name> : <type>!`（NOT NULL）または `<type>?`（NULL 可）で 1 カラム 1 行、`pk = [...]`、`index <name> (<cols>)` / `index <name> expr "..."`、`fk (<cols>) -> <table_name>(<refs>) { on_delete, on_update }` で記述します。
- 64 テーブル規模の物理モデルでも JSON 比で **1/4 未満の行数** に収まり、カラム・索引・外部キーの追加・変更が 1 行 diff で完結します。
- 論理 ER 図では `[entity #id] "表示名"` と `[relations]` 配下の `from (1) -- (0..*) to : "関連名"` で記述します。

```jiku
[[data_model #physical_er]] "基幹データベース物理モデル"
display.view = overview
mode = physical

[group #core] "共通マスタ"
[group #order] "受注"

[table #tenants] { group = core, scope = shared }
pk = [id]
col id : uuid! "テナント ID"

[table #orders] { group = order }
pk = [tenant_id, id]
col tenant_id : uuid! "テナント ID"
col id : uuid! "注文 ID"
col status : varchar(32)! { default = "'draft'", enum = ["draft", "confirmed", "completed"] } "注文状態"
col total_amount : numeric(12, 2)! { check = "total_amount >= 0" } "合計金額"
col confirmed_at : timestamptz? "確定日時"
index idx_orders_status (tenant_id, status) { where = "confirmed_at IS NOT NULL" }
fk (tenant_id) -> tenants(id) { on_delete = RESTRICT, on_update = CASCADE }

[[data_model #logical_er]] "論理 ER 図"
mode = logical

[entity #tenant] "テナント" { ref = &DB-001#physical_er.tenants }
[entity #order] "注文" { ref = &DB-001#physical_er.orders }

[relations]
tenant (1) -- (0..*) order : "受注を所有する"
```

### 5.3 ジョブフロー図（`job_flow`）

- `[group #id]`・`[job #id]`・ジョブ内ステップ `[step #job_id.step_id]` をすべてフラットに記述します。
- `[triggers]` 内では **AND 合流を `&`（`match = all`）**、**OR 合流を `|`（`match = any`）** で 1 行記述します。終了条件 `:exit` を省略した場合は `success` と解釈されます。

```jiku
[[job_flow #nightly_jobs]] "夜間バッチパイプライン"
display.view = timeline

[group #collect] "01. 抽出" { schedule = "毎日 01:00–01:45" }
[group #dlq] "02. 異常系 DLQ"

[job #extract_orders] "受注抽出"
group = collect
kind = batch
service = aws.ecs
start_time = "01:00"
duration_min = 20
cron = "0 1 * * *"

[step #extract_orders.dump] "日次ダンプ"
inputs = "orders テーブル"
outputs = "S3 ステージング"
commit_unit = "テナント単位"
restart_key = "業務日・テナントID"
exit_codes = ["0 成功", "8 抽出失敗"]

[job #extract_payments] "決済抽出" { group = collect, kind = batch, service = aws.ecs, start_time = "01:05", duration_min = 20 }
[job #reconcile] "売上突合" { group = collect, kind = batch, service = aws.stepfunctions, start_time = "01:30", duration_min = 25 }
[job #sales_dlq] "失敗 DLQ" { group = dlq, kind = dlq, service = generic.dlq }

[triggers]
extract_orders & extract_payments -> reconcile
extract_orders:failure | extract_payments:failure | reconcile:failure -> sales_dlq
```

### 5.4 CRUD 表（`crud_matrix`）

- `[resource #id]` と `[function #id]` を定義し、`crud <resource_id> : <C|R|U|D>` を 1 リソース 1 行（正規形）で記述します。手書き時は `crud tenants : R, orders : CRU` のようにカンマ区切り併記も受理します。

```jiku
[[crud_matrix #order_crud]] "機能とデータの CRUD 表"

[resource #tenants] "テナント" { ref = &DB-001#physical_er.tenants }
[resource #orders] "受注ヘッダ" { ref = &DB-001#physical_er.orders }

[function #create_order] "注文作成" { ref = &UI-001#checkout_flow }
crud tenants : R
crud orders : C

[function #confirm_order] "注文確定"
crud tenants : R
crud orders : RU
```

### 5.5 表・判定表（`table` ＋ `decision_table` パイプ表構文）

- `table` は見出し行 `| "列1" | "列2" |`、区切り行 `| --- | --- |`、データ行 `| "値1" | "値2" |` で記述します。データ行が 0 行の表もそのままロスレス表現できます。
- `decision_table` は条件列と結果列を `=>` で区切り、必要なら行末に `{ reason = "..." }` を付けます。結果列見出しを省略（単一デフォルト結果列）する場合は `| "条件1" | "条件2" => |` とします。
- すべてのセルは厳格な Jiku 値であるため、セル内の `|`・`//`・`---`・`=>` に独自エスケープは不要で、`? "未決メモ"` や `&SPEC#id` もそのまま埋め込めます。

```jiku
[[table #error_summary]] "エラー分類表"
| "区分" | "例" | "リトライ" |
| --- | --- | --- |
| "入力不備" | "400 / 422" | "不可" |
| "一時障害" | "503 | Timeout" | "指数バックオフで可" |

[[decision_table #approval_rules]] "承認ルート判定表"
hit_policy = first
| "申請金額" | "申請者ロール" => "承認者" | "経理通知" |
| --- | --- => --- | --- |
| "10万円未満" | "一般" => "チーム長" | "不要" |
| "10万円以上" | "一般" => "部長" | "必須" | { reason = "高額決裁規程に従う" }

[[decision_table #invite_accept]] "結果列見出し省略（単一結果列）"
| "有効期限" | "宛先一致" => |
| --- | --- => --- |
| "期限内" | "一致" => "参加を許可" |
| "期限切れ" | "任意" => "再発行を案内" |
```

---

## 6. 全 38 種ブロック対応リファレンス

| カテゴリ | ブロック `type` | Jiku での主構文 |
| --- | --- | --- |
| 基本文書 | `markdown`, `callout`, `html`, `split_view` | ブロック直下プロパティ（`body = """markdown ..."""` / `source = """html ..."""` / `left`・`right`） |
| 表・リンク・画像・図 | `table`, `links`, `image`, `diagram`, `disclosure` | `\| "列" \|` ＋ `\| --- \|`（旧 `row [...]` 互換）, `[link]`, `[annotation]`, `[node "ID"]` / `[edge "ID"]`, `[item]` |
| 要件・ルール | `checklist`, `open_questions`, `glossary_items`, `acceptance_criteria`, `field_definitions`, `decision_table`, `requirements` | `[item #id]`, `[question]`, `[term #id]`, `[scenario]` + `[case #id]`（`input."項目" = 値`）, `[field #id]`, `\| "条件" => "結果" \|`（旧 `[条件] => [結果]` 互換）, `[req #id]` |
| 遷移図 | `state_transitions`, `screen_flow` | `[flag #id]`, `[axis #id]`, `state`, `* ->`, `from -> to : "label"`, `[group #id]`, `[screen #id]`, `[transitions]`, `[journeys]`, `journey` |
| API・DB・エラー | `api_operation`, `data_model`, `error_definition`, `event_contract` | `[param "name"]`, `[request_body]`, `[response "200"]` + `[header "name"]`, `[table #name]`（`col`/`pk`/`index`/`fk`）, `[entity #id]` + `a (1) -- (0..*) b`, 直下プロパティ |
| 横断・運用・設計 | `permission_matrix`, `decision_record`, `config_definitions`, `compare`, `code_tabs`, `runbook`, `use_case`, `slo_targets`, `architecture`, `swimlane`, `job_flow`, `impact_analysis`, `crud_matrix`, `record_layout`, `data_flow`, `report_layout` | `[role #id]` + `[action]` + `perm`, `[alternative]`, `[config "KEY"]`, `[left]` / `[right]`, `[tab]`, `[step #id]`, `[extension #id]`, `[target]` + `[alert]`, `[env]` / `[node #id]` + `[connections]`, `[handoffs]`, `[job #id]` + `[triggers]`, `[finding]`, `[resource #id]` + `[function #id]` + `crud`, `[field]`, `[stage #id]` + `[flows]` / `[mapping]`, `[section]` + `[field #id]` |

---
### 7.2 AST Semantic Diff

`@jiku-lang/jiku/spec-blocks` の `diffSpecJiku(before, after)`（コア関数 `diffJikuAst`）は、不変 ID と構文リテラルを基に以下を構造化して返します。

- ブロックの追加・削除・**改題（`renamed`）**・**順序移動（`moved`）**・種別変更
- 子セクション（`[table #orders]`, `[function #confirm_order]` 等）単位の増減・変更行（パイプ行は 1 セル変更 = 1 行差分）
- 未決項目 `?` の新規追加・メモ更新・**確定（`resolved`）**（プロパティ・エッジ・パイプ行を含む）
- 変更ブロック内で参照されている `&SPEC` / `&code` の影響一覧（`impactedRefs`）

---

## 8. バリデーションとエラー診断

`@jiku-lang/jiku/spec-blocks` は次の入口を提供します。

| API | 用途 |
| --- | --- |
| `parseSpecJiku(source)` | 厳格パース＆全 38 種 Valibot 検証（未決 `?` 残存・構文エラー・ドメイン不変条件違反は行・列・パス付きエラーと修正ヒントで拒否） |
| `validateSpecJiku(source, { allowTbd? })` | 構造化診断（`valid`, `document?`, `ast`, `diagnostics[]`, `tbdItems[]`, `references[]`）を返す。`allowTbd: true` で執筆中の下書き検証が可能 |
| `formatSpecJiku(doc)` / `formatBlockJiku(block)` | `SpecDocument` / `Block` を正規形 `.jiku` 文字列へ決定論的シリアライズ |
| `diffSpecJiku(before, after)` | 2 つの `.jiku` 文書間の AST セマンティック差分（改題・移動・未決解決・影響参照）を算出 |

### 8.1 安定診断コード一覧（Diagnostic Codes）

すべての診断オブジェクト（`JikuDiagnostic`）は `{ code, severity, message, path?, span? }` の構造を持ち、`span` は 1-based の `line` / `col` と 0-based の `offset` を返します（リファレンス TypeScript 実装の `col` / `offset` は UTF-16 コード単位。`invalid.json` コンフォーマンスフィクスチャは他言語実装との互換性のためエラー位置手前を ASCII 文字で構成しています）。

#### Layer 1: 字句解析エラー（`JIKU_LEX_*`）

| コード | 発生条件 |
| --- | --- |
| `JIKU_LEX_FENCE_HEADER` | 生テキストフェンス開始行（`"""lang`）に言語ヒント以外の余分なトークンがある |
| `JIKU_LEX_UNTERMINATED_FENCE` | 生テキストフェンスが EOF まで閉じられていない |
| `JIKU_LEX_UNTERMINATED_ESCAPE` | 単一行文字列内の `\` が行末または EOF で途切れている |
| `JIKU_LEX_INVALID_UNICODE` | `\uXXXX` エスケープの 16 進 4 桁が不正 |
| `JIKU_LEX_INVALID_ESCAPE` | 未定義のエスケープシーケンス（`\"` / `\\` / `\/` / `\b` / `\f` / `\n` / `\r` / `\t` / `\uXXXX` 以外） |
| `JIKU_LEX_UNTERMINATED_STRING` | 単一行文字列が改行または EOF までに `"` で閉じられていない |
| `JIKU_LEX_CONTROL_CHAR` | 単一行文字列内に未エスケープの ASCII 制御文字（`U+0000`–`U+001F`）が含まれている |
| `JIKU_LEX_LEADING_ZERO` | 数値リテラルの整数部に先頭ゼロ（`01`, `-01` 等）が含まれている |
| `JIKU_LEX_UNEXPECTED_CHAR` | 字句規則に存在しない文字がリテラル外に出現した |

#### Layer 1: 構文解析エラー（`JIKU_PARSE_*`）

| カテゴリ | コード群 | 概要 |
| --- | --- | --- |
| 文書・ブロック・セクション | `JIKU_PARSE_SPEC_KEY`, `JIKU_PARSE_HEADER_CLOSE`, `JIKU_PARSE_SPEC_TITLE`, `JIKU_PARSE_BLOCK_TYPE`, `JIKU_PARSE_BLOCK_ID`, `JIKU_PARSE_BLOCK_CLOSE`, `JIKU_PARSE_BLOCK_TITLE`, `JIKU_PARSE_SECTION_EMPTY`, `JIKU_PARSE_SECTION_CLOSE`, `JIKU_PARSE_STRAY_SECTION`, `JIKU_PARSE_TOPLEVEL_STMT`, `JIKU_PARSE_STATEMENT`, `JIKU_PARSE_TRAILING_TOKENS` | ヘッダ・ブロック・セクション枠組の構文不備、ブロック前の孤立セクション／非属性文、行末の余剰トークン |
| 属性・値・コンテナ・深度制限 | `JIKU_PARSE_IDENT`, `JIKU_PARSE_KEY`, `JIKU_PARSE_KEY_SEGMENT`, `JIKU_PARSE_PROP_EQ`, `JIKU_PARSE_NUMBER`, `JIKU_PARSE_VALUE`, `JIKU_PARSE_LIST_OPEN`, `JIKU_PARSE_LIST_SEP`, `JIKU_PARSE_LIST_CLOSE`, `JIKU_PARSE_OBJECT_OPEN`, `JIKU_PARSE_OBJECT_EQ`, `JIKU_PARSE_OBJECT_SEP`, `JIKU_PARSE_OBJECT_CLOSE`, `JIKU_PARSE_TUPLE_OPEN`, `JIKU_PARSE_TUPLE_SEP`, `JIKU_PARSE_TUPLE_CLOSE`, `JIKU_PARSE_MAX_DEPTH` | キーパス・値リテラル・`[...]`・`{...}`・`(...)` の構文不備およびネスト深度上限超過 |
| 遷移・関連・ルール・経路 | `JIKU_PARSE_EDGE_NODE`, `JIKU_PARSE_EDGE_EXIT`, `JIKU_PARSE_JOIN_MIXED`, `JIKU_PARSE_EDGE_ARROW`, `JIKU_PARSE_EDGE_TO`, `JIKU_PARSE_EDGE_LABEL`, `JIKU_PARSE_CARDINALITY`, `JIKU_PARSE_REL_LPAREN`, `JIKU_PARSE_REL_RPAREN`, `JIKU_PARSE_REL_DASH`, `JIKU_PARSE_REL_TO`, `JIKU_PARSE_REL_COLON`, `JIKU_PARSE_REL_LABEL`, `JIKU_PARSE_RULE_ARROW`, `JIKU_PARSE_JOURNEY_HASH`, `JIKU_PARSE_JOURNEY_ID`, `JIKU_PARSE_JOURNEY_TITLE`, `JIKU_PARSE_JOURNEY_COLON`, `JIKU_PARSE_JOURNEY_STEP` | `->`（AND/OR 混在禁止）・`--`・`=>`・`journey` の構文不備 |
| ER・状態・マトリクス文 | `JIKU_PARSE_COL_NAME`, `JIKU_PARSE_COL_COLON`, `JIKU_PARSE_COL_TYPE`, `JIKU_PARSE_COL_NULLABLE`, `JIKU_PARSE_GROUP_OPEN`, `JIKU_PARSE_GROUP_IDENT`, `JIKU_PARSE_GROUP_SEP`, `JIKU_PARSE_GROUP_CLOSE`, `JIKU_PARSE_INDEX_NAME`, `JIKU_PARSE_INDEX_EXPR`, `JIKU_PARSE_INDEX_BODY`, `JIKU_PARSE_FK_ARROW`, `JIKU_PARSE_FK_TARGET`, `JIKU_PARSE_STATE_NAME`, `JIKU_PARSE_STATE_DESC`, `JIKU_PARSE_CRUD_RESOURCE`, `JIKU_PARSE_CRUD_COLON`, `JIKU_PARSE_CRUD_OPS`, `JIKU_PARSE_CRUD_EMPTY`, `JIKU_PARSE_PERM_ROLE`, `JIKU_PARSE_PERM_EQ`, `JIKU_PARSE_PERM_LEVEL` | `col` / `index` / `fk` / `state` / `crud` / `perm` ディレクティブの構文不備 |
| パイプ表・パイプ区切り行 | `JIKU_PARSE_PIPE_EMPTY`, `JIKU_PARSE_PIPE_SEP_CELL`, `JIKU_PARSE_PIPE_ARROW_DUP`, `JIKU_PARSE_PIPE_TRAILING`, `JIKU_PARSE_PIPE_CLOSE` | 空パイプ行、区切り行の非 `---` セル、`=>` 重複、閉じ `\|` 後の不正トークン、行末 `\|` 欠落 |

#### Layer 2: 文書変換・ブロック意味検証・スキーマ検証（`JIKU_*`）

| カテゴリ | コード群 | 概要 |
| --- | --- | --- |
| 文書境界・TBD・Valibot 検証 | `JIKU_MAX_LENGTH`, `JIKU_MISSING_HEADER`, `JIKU_MAX_DEPTH`, `JIKU_UNRESOLVED_TBD`, `JIKU_SCHEMA_INVALID`, `JIKU_SCHEMA_HINT`（info） | 100 万文字超過、`[spec KEY]` 欠落、変換ネスト超過、厳格モード（`allowTbd: false`）での未決 `?` 拒否（`allowTbd: true` 時は `tbdItems[]` へのみ収集）、全 38 種ブロックの Valibot ＆不変条件検証（未定義キー・`__proto__` 等も独自プロパティ安全化の上で `JIKU_SCHEMA_INVALID` で拒否） |
| 構造・型・モード整合性 | `JIKU_DUPLICATE_KEY`, `JIKU_PATH_CONFLICT`, `JIKU_CONFLICTING_ATTR`, `JIKU_INVALID_TYPE`, `JIKU_MODE_MISMATCH`, `JIKU_UNEXPECTED_STATEMENT`, `JIKU_UNEXPECTED_SECTION`, `JIKU_UNKNOWN_SECTION`, `JIKU_RESPONSE_STATUS`, `JIKU_HOTSPOT_TUPLE` | キー重複・パス衝突・構造属性衝突・型不一致・`mode` とセクションの不整合・未対応セクション／ステートメント・HTTP ステータス／hotspot 形式不備 |
| 親セクション欠落（孤立子セクション） | `JIKU_ORPHAN_CASE`, `JIKU_ORPHAN_HEADER`, `JIKU_ORPHAN_ALERT`, `JIKU_ORPHAN_REPORT_FIELD`, `JIKU_ORPHAN_MOCK_ACTION`, `JIKU_ORPHAN_JOB_STEP`, `JIKU_ORPHAN_ENV_NODE`, `JIKU_ORPHAN_ENV_CONN` | 親セクション（`[scenario]` / `[response]` / `[target]` / `[section]` / `[screen]` / `[job]` / `[env]` 等）なしで子セクションを宣言した |
| グラフ・エッジ意味検証 | `JIKU_STATE_EDGE_FROM`, `JIKU_STATE_EDGE_TO`, `JIKU_STATE_EDGE_EVENT`, `JIKU_SCREEN_EDGE_FROM`, `JIKU_SCREEN_EDGE_TO`, `JIKU_JOB_TRIGGER_FROM`, `JIKU_JOB_TRIGGER_TO`, `JIKU_ARCH_EDGE`, `JIKU_SWIMLANE_EDGE`, `JIKU_DATAFLOW_EDGE` | 各図表ブロックで許容されないエッジ始点・終点・イベント形式 |
| パイプ表（`table` / `decision_table`） | `JIKU_TABLE_PIPE_ARROW`, `JIKU_TABLE_PIPE_ATTRS`, `JIKU_TABLE_DUPLICATE_SEP`, `JIKU_TABLE_DUPLICATE_HEADER`, `JIKU_TABLE_MISSING_HEADER`, `JIKU_TABLE_HEADER_ROWS`, `JIKU_TABLE_SEP_MISMATCH`, `JIKU_TABLE_MISSING_SEP`, `JIKU_DECISION_PIPE_ARROW`, `JIKU_DECISION_DUPLICATE_SEP`, `JIKU_DECISION_DUPLICATE_HEADER`, `JIKU_DECISION_MISSING_HEADER`, `JIKU_DECISION_HEADER_ROWS`, `JIKU_DECISION_HEADER_ATTRS`, `JIKU_DECISION_SEP_MISMATCH`, `JIKU_DECISION_MISSING_SEP` | 見出し・区切り行の欠落／重複／列数不一致、`table` での `=>`・末尾属性禁止、`decision_table` ルール行の `=>` 欠落・見出し末尾属性禁止 |

## ブロックごとの入力項目

| type | 指定する内容 | HTML での読み方 |
| --- | --- | --- |
| `markdown` | `body` に Markdown（手順中の補足キャプチャに限り `![代替文](asset:ファイル名.png)` 形式でアップロード済み画像を参照可。外部 URL・`data:` URI・空の代替文は不可） | 見出し、段落、リスト（タスクリスト含む）、引用、コード、強調、リンク（オートリンク含む）、および登録済みアセット画像。見出し行と区切り行を持つパイプ区切りの表は、仕様書・変更前後の差分・単体 HTML で横スクロール枠・見出しセル付きの表として表示する（`callout`・`disclosure`・`compare` 等の Markdown 本文も同様）。構造化差分や機械検証を効かせたい表・HTML モック・注釈付き画像は専用ブロックで扱う。 |
| `table` | 1 件以上の `columns`（見出し）、`rows` は同じ列数の文字列配列（0 行可）。任意の `caption`。セル内はインライン Markdown（強調・インラインコード・リンク・用語リンク）を解釈し、`-` や `1.` や `Map<K, V>` のような記号・型表記はそのまま表示する（生 HTML・画像不可） | 見出しセル付きの表。画面幅を超えたら表内を横スクロールでき、セル内の `spec://` リンクや用語リンクも機能する。 |
| `callout` | `tone` に `info`・`warning`・`danger`、`body` に Markdown（`![代替文](asset:...)` 可） | 補足・注意・重要を文字と色で識別する。 |
| `screen_flow` | `screens` に画面（任意の `group`・`scope`［`local`・`shared`］・`path`・`kind`［`page`・`modal`・`drawer`・`dialog`］・`summary`・`roles`・`ref`・`progress`・画面キャプチャ `asset`・宣言的 `mock_actions`［`title`・`goto`］）、`transitions` に遷移元と遷移先（同一ブロック `to` または外部参照 `to_ref`・任意の `to_title`）・条件（任意の `action`・`tone`・`trigger`・`hotspot`［`x`・`y`・任意の `width`・`height`・`title`］）、任意の `groups`・`initial`・`journeys`・`display.view`（`overview`・`interactive`・`focus`・`matrix`） | グループマップ（抽象型）・グループ内／全グループマップ（ズーム対応）・紙芝居フォーカス・一覧表を切り替えられ、画面検索・共通ハブ絞込・ドロワー詳細・代表ジャーニー再生・モック操作で追跡できる。 |
| `split_view` | 同一ページ内の `left`・`right` ブロック ID、任意の `description`・`display.ratio`（`equal`・`wide_left`・`wide_right`）・`display.link_by`（`annotation_number`・`field_id`・`none`） | 2 つのブロック（例: 注釈付き画像と画面項目定義）を左右 2 ペインで並べて表示し、番号や項目 ID で双方向に照合する。 |
| `diagram` | `source` に Mermaid のフロー（`flowchart` / `graph`）・シーケンス・ER・ガント図（最大 20,000 文字、ディレクティブ `%%{` 禁止）。任意の `description`・`nodes`・`edges`（ノード／エッジ単位の `summary`・`badge`・`status`・`ref`・`details`） | 組み込み SVG レンダラーでインライン SVG として描画し、各ノード／エッジの識別子と補足メタデータをホバー・ドロワーで閲覧できる。構文エラー時は元の記法を表示する。 |
| `links` | 1 件以上の `items`。各項目に `title`・`href`、任意の `description` | 外部の HTTP(S) 資料、`spec://ページキー`（任意の `#ブロックID`・`#ブロックID.項目ID`・`#ブロックID.テーブル.列` 付き）、または `code://相対パス` のコード参照を一覧にする。 |
| `image` | `asset` に PNG・JPEG・WebP・SVG のファイル名（最大 128 文字）、`alt` に代替文。任意の `caption`・`annotations`（1〜200 件、一意な 1 以上の整数 `number`・0〜100 の `x`/`y`・`title`・`spec://` / `http(s)://` / `code://` 参照の `ref`） | 図版とキャプション。CLI は入力 Jiku の隣の `assets/` から読み込み、HTML に埋め込む。 |
| `html` | `source` に画面モックの HTML、任意の `description` | スクリプト実行権限を持たない sandbox 付き iframe に描画する。インライン CSS と埋め込み画像を使用できる。 |
| `disclosure` | 1 件以上の `items`。各項目に `title`・Markdown の `body`、任意の真偽値 `open`（既定は閉じる） | 1 件なら単体の折りたたみ補足、2 件以上なら同一ブロック内で 1 項目ずつ排他開閉する FAQ アコーディオンとして表示する。 |
| `checklist` | 任意の `kind`（`verify`［既定・確認リスト］ / `todo`［作業 TODO、プロジェクト TODO 一覧へ自動集計］）、1〜100 件の `items`（各項目に `title`、任意の `id`［指定時はブロック内一意］・`done`・`category`・`required`・`evidence`・`ref`） | `verify` は必須・分類・証跡付きの確認リスト（Pass/Fail/Blocked QA 検証モード＆Markdown レポート出力）、`todo` は作業項目と完了状態（仕様書本文およびプロジェクト TODO 一覧）を表示する。 |
| `open_questions` | 1 件以上の `items`。各項目に `question`・`status`、任意の `context`（背景）・`interim`（暫定扱い）・`owner` | `open`・`in_progress`・`resolved` を日本語の状態ラベルと背景・暫定扱いと一緒に表示する。 |
| `glossary_items` | 1 件以上の `items`。各項目に `term`・`definition`、任意の `id`（ブロック内一意）、文字列配列 `code_names`（コード上の名前）・`aliases`・`avoid`、禁止理由マップ `avoid_notes`（キーは `avoid` 内の表記） | 定義リストにコード上の名前・別名・使用を避ける表記と理由を添える。 |
| `acceptance_criteria` | 1 件以上の `scenarios` に `title`・`given`（前提）・`when`（操作）・`then`（期待結果）、任意の `cases`・`ref` | シナリオごとに受け入れ条件とケース別の入力・期待結果を読む。 |
| `field_definitions` | 1 件以上の `fields` に項目名 `name`・型 `type`・必須フラグ `required`、任意の識別子・領域・例・表示/編集条件・取得元・操作・制約・エラー文言・参照 | 項目の定義を表で比較し、狭い画面では項目ごとに読む。 |
