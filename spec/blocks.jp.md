# Jiku の仕様ページとブロック

[English](blocks.en.md) · [日本語](blocks.jp.md)

[最初の1ページ](#最初の1ページ) · [よく使うブロック](#よく使うブロック) · [全40種のリファレンス](#全40種のブロックリファレンス) · [検証と診断](#検証と診断) · [構文仕様](./grammar.jp.md) · [Layer 2 変換仕様](./lowering.jp.md) · [適合性・運用仕様](./governance.jp.md)

## 最初の1ページ

次の原稿を `INV-001.jiku` として保存します。`INV-001` がページのキー、`expiry` が本文ブロックの ID です。見出しを変えても、同じ ID で参照できます。

```jiku
[spec INV-001] "メンバー招待"
version = 1

[[markdown #expiry]] "有効期限"
body = "招待リンクは発行から7日間有効です。"
```

リポジトリのルートで次のコマンドを実行し、生成された `INV-001.html` をブラウザーで開くと、本文とその原稿を見比べられます。環境の準備は [README](../README.jp.md) にあります。

```sh
bun run render:spec INV-001.jiku INV-001.html --show-source
```

<a name="4-基本的な使い方"></a>

## よく使うブロック

手順は `markdown`、役割ごとの違いは `table`、答えが決まっていない質問は `open_questions` に書けます。次の例では、本文から同じページの表を参照しています。

ページ先頭に `[spec <SPEC_KEY>] "<タイトル>"` を置き、ページメタデータ（`version = 1` は省略時も `1` として補完、`type`・`group_key`・`parent_key`・`sort_order`・`doc_status`・`source_commit`・`description`・`lang`）に続けて `[[<block_type> #<block_id>]] "<見出し>"` でブロックを並べます。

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
```

未決事項を残すときは、同じページに次のブロックを追記します。`?` は下書き用の値です。`validateSpecJiku(source, { allowTbd: true })` で確認でき、HTML を出力する前に確定した値に置き換えます。

```jiku
[[open_questions #questions]] "未決事項"

[question] "承認後に本文を更新した場合の通知先は誰か。"
owner = "プロダクト担当"
status = open
interim = ? "プロダクト定例で確定予定"
```

<a name="55-表判定表table--decision_table-パイプ表構文"></a>

### 表と判定表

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
| "期限切れ" | "*" => "再発行を案内" |
```

<a name="6-全-40-種ブロック対応リファレンス"></a>

## 全40種のブロックリファレンス

種類が決まったら、[入力項目](#ブロックごとの入力項目)と[全40種の作例](../examples/authoring-catalog.jiku)を照らし合わせてください。

| カテゴリ | ブロック `type` | Jiku での主構文 |
| --- | --- | --- |
| 基本文書 | `markdown`, `callout`, `html`, `split_view` | ブロック直下プロパティ（`body = """markdown ..."""` / `source = """html ..."""` / `left`・`right`） |
| 表・リンク・画像・図 | `table`, `links`, `image`, `diagram`, `disclosure` | `\| "列" \|` ＋ `\| --- \|`, `[link]`, `[annotation]`, `[node "ID"]` / `[edge "ID"]`, `[item]` |
| 要件・ルール | `checklist`, `open_questions`, `glossary_items`, `acceptance_criteria`, `field_definitions`, `decision_table`, `requirements` | `[item #id]`, `[question]`, `[term #id]`, `[scenario]` + `[case #id]`（`input."項目" = 値`）, `[field #id]`, `\| "条件" => "結果" \|`, `[req #id]` |
| 遷移図・画面レイアウト | `state_transitions`, `screen_flow`, `screen_layout` | `[flag #id]`, `[axis #id]`, `[state #name]`, `* ->`, `from -> to : "label"`, `[group #id]`, `[screen #id]`, `[transitions]`, `[journey #id]`, `areas` + `[region #id]` + `items` |
| API・DB・エラー | `api_operation`, `data_model`, `error_definition`, `event_contract` | `[param "name"]`, `[request_body]`, `[response "200"]` + `[header "name"]`, `[table #name]`（`primary_key` + パイプ表）+ `[index #name]` + `[fk]`, `[entity #id]` + `a -- b : "label"`, 直下プロパティ |
| 横断・運用・設計 | `permission_matrix`, `decision_record`, `config_definitions`, `compare`, `code_tabs`, `runbook`, `use_case`, `slo_targets`, `architecture`, `swimlane`, `job_flow`, `impact_analysis`, `crud_matrix`, `record_layout`, `data_flow`, `report_layout` | `[role #id]` + `[action]` + `permissions.<role>`, `[alternative]`, `[config "KEY"]`, `[left]` / `[right]`, `[tab]`, `[step #id]`, `[extension #id]`, `[target]` + `[alert]`, `[env]` / `[node #id]` + `[connections]`, `[handoffs]`, `[job #id]` + `[triggers]`, `[finding]`, `[resource #id]` + `[function #id]` + `access.<resource>`, `[field]`, `[stage #id]` + `[flows]` / `[mapping]`, `[section]` + `[field #id]` |
| 組み込み設計 | `embedded_diagram` | `mode` ごとの名前付き子セクション（`timing` / `bits` / `execution` / `memory` / `communication`） |

### よくある用途と既存ブロックの使い分け

全 40 種のブロックとページ種別の組み合わせで、以下の代表的な用途を表現する。

| 用途 | 推奨する組み合わせ | 使い分けのポイント |
| --- | --- | --- |
| 守る決まり・設計原則 | `type: constitution` ＋ `requirements` / `decision_record` | プロジェクト横断の不変条件は憲法ページに集約し、個別判断の背景・根拠は `requirements.items[].rationale` や `decision_record` に残す。 |
| やらないこと（Non-goals） | `markdown` または `compare`（`mode: do_dont`） | 箇条書きで簡潔に記す場合は `markdown`、対象範囲との境界を対比する場合は `compare`（`do_dont`）を使う。 |
| データの流れ・変換・PII 境界 | `data_flow`（`mode: pipeline` / `mapping`） | 入力→API→DB→イベント→出力の構造変化や PII/暗号化境界は `mode: pipeline` で図解し、項目単位の移行変換規則は `mode: mapping` を使う。 |
| システム構成・環境別配置 | `architecture`（`mode: logical` / `environments`） | 論理境界・クラウドサービスアイコン・非同期キュー通信は `mode: logical`、環境別のスペック・台数・ゾーン比較は `mode: environments` を使う。 |
| 監視の失敗一覧・アラート対応 | `slo_targets` ＋ `error_definition` | `slo_targets.targets[].alerts` にメトリクス・しきい値・通知先・`runbook_ref` を置き、異常詳細や復旧方針は `error_definition` / `runbook` へ接続する。 |
| 利用者向け手順・操作フロー | `markdown` または `use_case` | 読み物形式の手順は `markdown`、アクター操作・システム応答・例外分岐を構造化する場合は `use_case` を使う。 |
| メール文面・通知テンプレート | `markdown` / `html` / `code_tabs` | 文面仕様は `markdown`、HTML メールの見た目確認は `html`、テキスト版／HTML 版・多言語の比較は `code_tabs` を使う。 |
| お金の流れ・精算フロー | `diagram` または `swimlane` | 決済 API 等の時系列連携は `diagram`（`sequenceDiagram`）、部門・システム間の引き渡し成果物と条件は `swimlane` を使う。 |
| デザイントークン | `table` または `config_definitions` | 一覧比較は `table`、テーマ別・環境別の値を型・影響範囲付きで管理する場合は `config_definitions`（`kind: setting`＋`values`）を使う。 |
| 複数の状態軸と単発フラグを持つエンティティ | `state_transitions`（`mode: multi`＋`axes`＋`flags`＋`requires`） | 会員・注文のように独立した状態軸が 2 つ以上ある場合は `mode: multi` の `axes` で分離し、ON/OFF のみの単発フラグは `flags`、軸やフラグをまたぐ遷移前提は `requires` に書くと整合性も自動検査される。 |
| 画面モック・ワイヤーフレーム | `screen_layout` ＋ `field_definitions`（局所のみ `kind = custom`）、画面全体は `html` | 通常の画面構造は差分・自動検証が効く `screen_layout` 標準領域を優先する。カレンダーや独自チャートなど**画面の一部の領域だけ**を自由 HTML にしたい場合は、別ブロックの重複描画を避けるためインラインの `kind = custom` スロットを使う。画面全体を自由な HTML/CSS で表現したい場合は `html` ブロック（`fields` または `split_view` バインド）を使う。 |
| 画面キャプチャ・手順中の図版（最小限利用） | 構造化ブロック優先 ＋ 必要時のみ `image` / `asset:` / `screen_flow`・`architecture` の `asset` | フロー・状態遷移・表・画面項目は差分比較や AI 検証が効く構造化ブロックを優先する。視覚確認が不可欠な場合のみ  PNG/JPEG/WebP/SVG を 1 ページ 5 点以内を目安に参照する。draw.io の図は `.drawio.svg` のまま登録できる。 |

画像の `annotations` は番号・タイトル・参照先と、画像の左・上を原点とする百分率座標（0〜100）を受け取る。モックの番号を選ぶと該当項目へ移動する。画面項目（`field_definitions`）は項目表と任意展開の入力バリデーション試算を連動し、`split_view` で画像注釈と照合できる。物理モデルは列の `default`・`check` と FK の `on_update`・`on_delete`、API は `parameters`・`request_body`・応答ヘッダー・メディア型ごとの本文をサポートする。バッチの `steps` はコミット単位と再開キー、受け入れ条件の `cases` はケース別の入力と期待結果、非機能目標の `alerts` は発報条件から通知先・復旧手順までを記載する。

項目参照は `spec://ページ#ブロック.項目ID`、物理列は `spec://ページ#ブロック.テーブル.列` と書く。指せる要素の一覧、`code://` と `http(s)://` を書ける項目、`spec://` 専用の項目（影響範囲と後継判断）、実在検証の規則は [参照と名前解決](./references.jp.md) にまとめている。静的 HTML は同じページ内の `spec://` 参照を出力時に検証する。`code://` はリンクではなく不活性なコード参照バッジとして描画し、`http(s)://` は外部リンク（`target="_blank" rel="noopener noreferrer"`）として描画する。

### ブロックごとの入力項目

各ページは `version = 1`、一意なキー、タイトル、1 個以上の順序付きブロックを持ちます。キーとブロック ID は英字で始まる英数字・ハイフン・下線です。ブロックごとに `type`、ページ内で一意な `id`、見出しの `title` が必要です。省略できるページのメタデータには `description`、`type`（最大 100 文字）、`group_key`（最大 64 文字または `null`）、`parent_key`（または `null`）、`sort_order`（安全整数）、`doc_status`（`draft` / `proposed` / `active` / `on_hold` / `deprecated` / `rejected` または `null`）、`source_commit`（最大 100 文字または `null`）、`lang`（本文の言語。BCP 47 の言語タグ）があります。詳細な型・文字数・`.jiku` ⇔ JSON 写像は [Layer 2 変換仕様](./lowering.jp.md) および [文書スキーマ](./document.schema.json) を参照してください。

#### 設計規約（全 40 種ブロック共通）

- **全キー完全 `snake_case`**: `request_body`・`delivery_guarantee`・`menu_group` 等を含めすべて `snake_case` で統一する。
- **人向け見出し・ラベルは `title`、物理／技術識別子は `name`**: 画面・ノード・シナリオ・項目・ロール・タブ・セクション等の表示名はすべて `title` に統一し、SQL テーブル名／列名・HTTP パラメータ名・レコードフィールド名・状態名等の技術識別子のみ `name` を使う。
- **複数モードを持つブロックは明示判別子（`mode` / `format`）**: `architecture`（`mode: logical | environments`）・`data_model`（`mode: physical | logical`）・`data_flow`（`mode: pipeline | mapping`）・`state_transitions`（`mode: single | multi`）・`embedded_diagram`（`mode: timing | bits | execution | memory | communication`）・`record_layout`（`format: fixed | delimited`）の 6 ブロックは判別子による厳格な判別共用体で検証する。
- **大規模グルーピング規約の統一**: `screen_flow`・`data_model`（`mode: physical`）・`job_flow` はすべて `groups` + 要素側 `group`（`groups` 定義済み ID のみ厳格許可）で統一し、`screen_flow`・`data_model`（`mode: physical`）では共通要素の折り畳み用に `scope`（`local`［既定］ / `shared`）も指定できる。
- **表示設定の分離**: データ本体と切り離し、各ブロックの `display`（`menu_group`・`view`・`ratio`・`link_by`・`tone_prefix`）に集約する。


| type | 指定する内容 | HTML での読み方 |
| --- | --- | --- |
| `markdown` | `body` に Markdown（手順中の補足キャプチャに限り `![代替文](asset:ファイル名.png)` 形式で画像を参照可。単体 HTML の出力時は原稿と同じ階層にある `assets/` ディレクトリに画像を置く。外部 URL・`data:` URI・空の代替文は不可） | 見出し、段落、リスト（タスクリスト含む）、引用、コード、強調、リンク（オートリンク含む）、および参照した画像。見出し行と区切り行を持つパイプ区切りの表は、仕様書・変更前後の差分・単体 HTML で横スクロール枠・見出しセル付きの表として表示する（`callout`・`disclosure`・`compare` 等の Markdown 本文も同様）。構造化差分や機械検証を効かせたい表・HTML モック・注釈付き画像は専用ブロックで扱う。 |
| `table` | 1 件以上の `columns`（見出し）、`rows` は同じ列数の文字列配列（0 行可）。任意の `caption`。セル内はインライン Markdown（強調・インラインコード・リンク・用語リンク）を解釈し、`-` や `1.` や `Map<K, V>` のような記号・型表記はそのまま表示する（生 HTML・画像不可） | 見出しセル付きの表。画面幅を超えたら表内を横スクロールでき、セル内の `spec://` リンクや用語リンクも機能する。 |
| `callout` | `tone` に `info`・`warning`・`danger`、`body` に Markdown（`![代替文](asset:...)` 可） | 補足・注意・重要を文字と色で識別する。 |
| `screen_flow` | `screens` に画面（任意の `group`・`scope`［`local`・`shared`］・`path`・`kind`［`page`・`modal`・`drawer`・`dialog`］・`summary`・`roles`・`ref`・`progress`・画面キャプチャ `asset`・宣言的 `mock_actions`［`title`・`goto`］）、`transitions` に遷移元と遷移先（同一ブロック `to` または外部参照 `to_ref`・任意の `to_title`）・条件（任意の `action`・`tone`・`trigger`・`hotspot`［`x`・`y`・任意の `width`・`height`・`title`］）、任意の `groups`・`initial`・`journeys`・`display.view`（`overview`・`interactive`・`focus`・`matrix`） | グループマップ（抽象型）・グループ内／全グループマップ（ズーム対応）・紙芝居フォーカス・一覧表を切り替えられ、画面検索・共通ハブ絞込・ドロワー詳細・代表ジャーニー再生・モック操作で追跡できる。 |
| `split_view` | 同一ページ内の `left`・`right` ブロック ID（`split_view` 自体のネスト不可）、任意の `description`・`display.ratio`（`equal`・`wide_left`・`wide_right`）・`display.link_by`（`annotation_number`・`field_id`・`none`） | 2 つのブロック（例: 注釈付き画像と画面項目定義）を左右 2 ペインで並べて表示し、番号や項目 ID で双方向に照合する。 |
| `diagram` | `source` に Mermaid のフロー（`flowchart` / `graph`）・シーケンス・ER・ガント図（最大 20,000 文字、ディレクティブ `%%{` 禁止）。任意の `description`・`display.tone_prefix`（既定 `jiku`、最大 32 文字）・`nodes`・`edges`（ノード／エッジ単位の `summary`・`badge`・`status`・`ref`・`details`） | 組み込み SVG レンダラーでインライン SVG として描画し、各ノード／エッジの識別子と補足メタデータをホバー・ドロワーで閲覧できる。構文エラー時は元の記法を表示する。 |
| `links` | 1 件以上の `items`。各項目に `title`・`href`、任意の `description` | 外部の HTTP(S) 資料、`spec://ページキー`（任意の `#ブロックID`・`#ブロックID.項目ID`・`#ブロックID.テーブル.列` 付き）、または `code://相対パス` のコード参照を一覧にする。 |
| `image` | `asset` に PNG・JPEG・WebP・SVG のファイル名（最大 128 文字）、`alt` に代替文。任意の `caption`・`annotations`（1〜200 件、一意な 1 以上の整数 `number`・0〜100 の `x`/`y`・`title`・`spec://` / `http(s)://` / `code://` 参照の `ref`） | 図版とキャプション。CLI は入力 Jiku の隣の `assets/` から読み込み、HTML に埋め込む。 |
| `html` | `source` に画面モックの HTML（`<meta>`・`<base>` タグ禁止）、任意の `fields`（同一ページ内の `field_definitions` ブロック ID）・`description` | スクリプト実行権限を持たない sandbox 付き iframe に描画する。インライン CSS と埋め込み画像を使用できる。`fields` 指定時または `split_view` で `field_definitions` と対にしたとき、`data-field-id` 初出順に番号バッジを自動注入し、iframe 外に連動チップバーを表示する。 |
| `disclosure` | 1 件以上の `items`。各項目に `title`・Markdown の `body`、任意の真偽値 `open`（既定は閉じる） | 1 件なら単体の折りたたみ補足、2 件以上なら同一ブロック内で 1 項目ずつ排他開閉する FAQ アコーディオンとして表示する。 |
| `checklist` | 任意の `kind`（`verify`［既定・確認リスト］ / `todo`［作業 TODO］）、1〜100 件の `items`（各項目に `title`、任意の `id`［指定時はブロック内一意］・`done`・`category`・`required`・`evidence`・`ref`） | `verify` は必須・分類・証跡付きの確認リスト（Pass/Fail/Blocked QA 検証モード＆Markdown レポート出力）、`todo` は作業項目と完了状態（仕様書本文およびプロジェクト TODO 一覧）を表示する。 |
| `open_questions` | 1 件以上の `items`。各項目に `question`・`status`、任意の `context`（背景）・`interim`（暫定扱い）・`owner` | `open`・`in_progress`・`resolved` を日本語の状態ラベルと背景・暫定扱いと一緒に表示する。 |
| `glossary_items` | 1 件以上の `items`。各項目に `term`・`definition`、任意の `id`（ブロック内一意）、文字列配列 `code_names`（コード上の名前）・`aliases`・`avoid`、禁止理由マップ `avoid_notes`（キーは `avoid` 内の表記） | 定義リストにコード上の名前・別名・使用を避ける表記と理由を添える。 |
| `acceptance_criteria` | 1 件以上の `scenarios` に `title`・`given`（前提）・`when`（操作）・`then`（期待結果）、任意の `cases`・`ref` | シナリオごとに受け入れ条件とケース別の入力・期待結果を読む。 |
| `field_definitions` | 1 件以上の `fields` に項目名 `name`・型 `type`・必須フラグ `required`、任意の識別子・領域・例・表示/編集条件・取得元・操作・制約・エラー文言・参照 | 項目の定義を表で比較し、狭い画面では項目ごとに読む。単独表示では `id` を持つ行のみを 1 から連番採番し、`screen_layout`・`html` と紐づく場合は画面上の初出順に揃える。 |
| `screen_layout` | CSS Grid 風の `areas`（1〜24 行・1〜12 列、各行同列数・矩形の領域 ID または `.`）と 1 対 1 対応する `regions`（標準領域: `id`・`title`・`kind`［`header`・`toolbar`・`form`・`table`・`card`・`summary`・`actions`・`sidebar`・`footer`］、任意の `cols`［1〜12］・`align`［`start`・`center`・`end`・`stretch`］、`items`［`field`、任意の `span <= cols`・`note`］。局所 HTML スロット: `kind = custom`・`source`［`<meta>`・`<base>` 禁止］・任意の `display.height`［40〜2000px］）、任意の `fields`（同一ページの `field_definitions` ID、省略時は `split_view` で対向必須）・`description`・`display.numbering`（`flat`［既定: 1, 2, 3…］ / `by_region`［1-1, 1-2, 2-1…］） | `field_definitions` からラベル・型・必須・入力例等を自動引用し、標準領域はインライン DOM/SVG ワイヤーフレーム、`kind = custom` は `sandbox=""` iframe＋`data-field-id` 自動バッジ注入・iframe 外連動チップバーで描画する。`split_view`（`link_by = field_id`）の双方向ホバー・項目遷移、入力例⇔型・制約切替、重複配置の同番号付与、印刷・ダークモード・モバイル縦積みに対応（[作例](../examples/screen-layout.jiku)）。 |

### 画面項目・受け入れ条件と図の見本

`field_definitions` は1件以上の `fields` を取る。各項目に `name`、`type`、真偽値の `required` を指定し、任意でブロック内一意な `id`、`region`、`example`、`visible_when`、`editable_when`、`source`、`action`、`constraint`、`error`、および参照（`spec://`・`http(s)://`・`code://`）の `ref` を加える。広い画面では比較表、狭い画面では項目ごとに必須・制約・エラー文言を読む。`id` を持つ行の番号バッジは `id` なし行を挟んでも飛ばず、`screen_layout` や `html` ブロックと紐づいた場合は画面上の初出順（重複配置は同番号）で自動採番される。

`acceptance_criteria` は1件以上の `scenarios` を取る。各シナリオに `title`、`given`（前提）、`when`（操作）、`then`（期待結果）を指定し、任意で参照（`spec://`・`http(s)://`・`code://`）の `ref` と 1〜200 件の `cases`（各要素にブロック内で一意な `id`（`#<block>.<case>` で参照可能）、1〜200 件で `name` が一意な `inputs`［`name` と任意の JSON 値 `value`］、`expected`、任意の `requirement_ref`）を加える。

[メンバー招待の Jiku](../examples/invitations.jiku) には、この2種類に加えてガントチャート、HTML モック、フロー図、シーケンス図、ER 図を収録している。次のコマンドでブロックごとの入力例と表示を見比べられる。入力例は検証済みの値を Jiku 正規形として整形するため、元のコメントや引用符の書き方は引き継がない。

```sh
bun run render:spec examples/invitations.jiku INV-001.html --show-source
```

図のノード・矢印・文字には仕様書と共通の配色と書体を使い、テーマ変更に連動して自動で再描画する。各図の下部バーから「ダーク表示」で図単体のライト／ダーク表示を切り替えられ、印刷時は常にライト配色へ自動で戻る。ノードに色を付けたい場合は固定色（`style` の直書き）ではなくテーマ適応クラス `jiku-info`・`jiku-success`・`jiku-warning`・`jiku-danger`・`jiku-muted`・`jiku-accent`（例: `class A jiku-warning`）を使うとライト・ダーク双方で可読な配色に切り替わる。クラス接頭辞は、優先順に ① `diagram` ブロックの `display.tone_prefix`（例: `display.tone_prefix = acme`［`"acme"` も可］→ `acme-warning`、英字始まりの英数字・ハイフン・下線、最大 32 文字）、② レンダラー側の `DocumentResources.diagramTonePrefix` / `renderFile` の `diagramTonePrefix` / CLI `--tone-prefix <prefix>`、③ CSS カスタムプロパティ `--diagram-tone-prefix`、④ 既定値 `jiku` でカスタマイズでき、配色自体は `--diagram-tone-<tone>-{bg,border,ink}` で上書きできる。横長の図は本文の幅に合わせて全体を表示する。「原寸表示」を押すと同じ場所で拡大し、図の内側を横スクロールしてラベルを読める。単体 HTML には描画に使う Mermaid も含まれるため、オフラインで開ける。HTML モックは隔離したフレームで表示し、モック内の JavaScript は実行しない。

### 判定・状態遷移・開閉

| type | スキーマ構造 | 表示と操作 |
| --- | --- | --- |
| `decision_table` | `conditions` に条件の見出し、`rules` の各行に見出しと同数の条件セル `values`（単一文字列・`"*"`・2 件以上の重複なし文字列配列）と結論配列 `outcomes`（`outcome_columns` 指定時は同数、省略時は 1 件のみ）。任意でブロックの `description`・`hit_policy`（`first`・`unique`・`any`・`collect`）・`condition_domains`（条件列ごとの有限値ドメイン）と各行の `reason` | 条件の組み合わせと結果（複数結論列・理由・適用ルール・宣言ドメイン対応）を行ごとに比較する。 |
| `state_transitions` | `mode: single`（単一軸）: `transitions`（`from`・`event`・`to`、任意の `guard`・`requires`・`ref`）と任意の `initial`・`terminal`・`states`・`creation_transitions`。`mode: multi`（複数軸）: 2〜8 件の `axes`（各軸に一意な `id`・`title`、任意の `description` と上記各項目）。どちらも任意の `flags`（1〜50 件の単発フラグ）・`invariants`（1〜50 件の宣言的禁止状態不変条件 `[invariant #id]`）と `display.view`（`simulator`・`diagram`・`table`）を併記可 | 軸ごとに自動生成する状態遷移図・ライブ状態機械シミュレーター・前提バッジ付きの遷移表を排他切替でき、フラグ定義や不変条件があれば一覧表を併記する。 |
| `disclosure` | 1 件以上の `items`（各項目に `title`・Markdown の `body`、任意の真偽値 `open`） | 1 件は単体の折りたたみ補足、2 件以上は同一ブロック内で 1 項目ずつ排他開閉する FAQ アコーディオン。開閉はクリック・タップ・Enter・Space に対応し、開閉状態はその閲覧中のみ保持する。 |

### 画面遷移マップ

[メンバー招待の入力例](../examples/screen-flow.jiku)を `bun run render:spec examples/screen-flow.jiku INV-FLOW.html` で変換できる。大規模（10グループ・200画面）の構成例は [200画面サンプル](../examples/screen-flow-large.jiku) を参照できる。レンダラーは画面の配置と矢印を自動で組み立てる。

- 任意の `groups`（1〜50 件、各要素に一意な `id`・`title`、任意の `description`）で画面のグループを定義できる。`screens` の各画面にブロック内で一意な `id` と `title` を指定し、任意で所属グループ `group`（`groups` に定義した ID のみ許可、未定義グループ参照や `groups` 未定義時の `group` 指定は入力エラー）、スコープ `scope`（`local`［既定］・`shared`［ログインや共通ヘッダー等の共通ハブ画面］）、URL ルート等の `path`、種別 `kind`（`page`・`modal`・`drawer`・`dialog`）、概要 `summary`、対象ロール `roles`、詳細仕様リンク `ref`、実装進捗 `progress`、画面キャプチャの `asset`（`assets/` 内の PNG・JPEG・WebP・SVG ファイル名、最大 128 文字）、宣言的アクション `mock_actions`（`title`・`goto`、任意で `tone` と画面画像上の座標ペア `x`・`y`［0〜100%］）、および `preview`（`heading` と `body` をプレーンテキストで指定）を添えられる。
- `transitions` の各項目に `from`・`condition` と、同一ブロック内の遷移先 `to` または別ページ／外部仕様への遷移先 `to_ref`（`spec://`・`http(s)://`・`code://`、任意の表示名 `to_title`）のいずれか一方を指定する（両方指定・両方省略、および `to_ref` 未指定時の `to_title` は入力エラー）。`to_ref` の `spec://` 参照は `screen.ref` と同様に参照検査・影響範囲グラフへ含まれる。任意の `action` は操作ラベル、`tone`（`normal`・`error`・`secondary`）で異常系や補助遷移を色分け・フィルタでき、`trigger`（`ui`［省略時既定］・`auto`［自動・認可ガード］・`timer`［タイマー・失効］・`system`［システム・エラー］・`external`［外部・通知・リンク］・`browser`［ブラウザ・URL］）で画面外トリガーを明示分類できる。画面操作遷移（`trigger: ui` または省略時）では `hotspot`（`x`・`y`［0〜100%］、任意の `width`・`height`・`title`）で画面画像上の押下位置を指定でき、非 UI トリガーへの `hotspot` 指定は入力エラーになる。
- `initial` を省略すると先頭の画面が選択される。画面選択は `#screen:ブロックID:画面ID` で共有でき、戻る・進むに対応する。任意の `journeys`（代表ジャーニー）を指定するとグループをまたいでステップ再生でき、`display.view`（`overview`・`interactive`・`focus`・`matrix`）で初期表示モードを指定できる。`display.view` を省略した場合、2 グループ以上かつ 16 画面以上のブロックは既定で **グループマップ（`overview`・抽象型）** を開き、小規模なブロックは **画面マップ（`interactive`）** を開く。
- 代表ジャーニーで同じ出発画面・到着画面の組に複数の遷移がある場合は、原稿順で最初の遷移の条件を表示します。
- 表示モードはツールバーから切り替えられる。グループマップの「全体表示」は表示幅とウィンドウの高さに合わせ、すべてのカード・遷移線・件数バッジを枠内に収める。「原寸 (100%)」では図を等倍でスクロールして読める。**グループマップ（抽象型）** ではグループブロックとグループ間遷移件数を俯瞰でき、グループクリックでそのグループの **画面マップ**（他グループ・外部仕様ポータル付き）へズームインし、矢印バッジクリックでグループ間遷移の内訳を右ドロワーに開ける。**画面マップ** では「全領域」タブから全画面のクラスタ一括表示（ズーム・領域間の線切替付き）へも切り替えられる。**紙芝居（`focus`）** では中央に画面プレビュー（`asset` 画像＋座標ホットスポットピン／領域枠、またはインタラクティブ画面モック）と画面外トリガー専用レーンを分離表示し、各操作要素および画面外トリガーから右側の遷移先カードへ SVG 曲線矢印で直接接続しながら、クリックと履歴パンくずで連続追跡できる。8 画面以上では画面名・ID・パス・グループによるクイック検索ジャンプが使え、`scope: shared` を持つ画面がある場合は「共通ハブを隠す」で共通配線を折り畳める。
- `split_view` や `image`（注釈番号付き）・`field_definitions`・`report_layout` では番号／項目 ID による双方向ホバー強調が働き、`html` ブロック内の `data-goto`・`data-spec-ref`・`data-field-id` 属性は `sandbox=""` を維持したまま安全な操作バー・番号バッジ／連動チップバーとして描画される。
- 1ブロックに1〜300画面、0〜1000遷移、最大50グループを指定できる。初期選択・遷移・モック操作・ジャーニー・グループで未定義の ID を参照すると入力エラーになる。終端、分岐、循環、同じ画面間の異なる条件、および `to_ref` による別仕様への外部遷移を表現できる。

### API・DB・エラーの定義

[経費精算の12種類の仕様書](../examples/spec-catalog/README.jp.md)は、以下のブロックと既存の表・図・受け入れ条件を組み合わせる。

| type | 必須の入力 | 表示 |
| --- | --- | --- |
| `api_operation` | `method`、`path`、1件以上の `responses`（`authentication` は推奨・省略可） | HTTP 操作、概要・認証条件（省略時は「未記載」）・共通応答、ステータス別の説明とエラーへのリンク。 |
| `data_model` | `mode: physical` は `tables`（各要素に `name`・`columns`［`name`・`type`・`nullable`、`description` は推奨・省略可］・`primary_key`）。`mode: logical` は `entities`（一意な `id`・`title`、任意の `description`・`attributes`・`ref`）と `relations`（0 件以上、`from`・`to`・`title`・多重度 `from_count`・`to_count`） | 物理モードではカラム辞書・複合キー・索引・外部キーからグループマップ・ER 図・SQL DDL・TypeScript 型を生成。論理モードでは業務エンティティ間の多重度付き論理 ER 図とエンティティ表を生成。 |
| `error_definition` | ブロックの `id` をコードとし、`cause`、`message`、`retry`（`audience`・`recovery` は推奨・省略可） | 発生条件、利用者・運用担当者への文言、再試行の条件、通知先・復旧手順（省略時は「未記載」）。 |

- `api_operation` の `method` は `GET`・`POST`・`PUT`・`PATCH`・`DELETE`・`HEAD`・`OPTIONS`・`TRACE`、`path` は `/` 始まりとする。任意で操作の概要 `description`、認証・権限 `authentication`（推奨項目・省略時は「未記載」表示とソフト警告対象）、共通応答への参照一覧 `common_response_refs`（1〜200 件の `spec://`・`http(s)://`・`code://` 参照）、`parameters`（1〜200 件。各要素に `name`、`in`［`path`・`query`・`header`・`cookie`］、`type`、真偽値の `required`、任意の `description`・`example`。`in: path` は `required: true` 必須で、`(in, name)` は重複不可・`header` のみ大文字小文字を区別しない。また `path` 内の `{パラメータ}` プレースホルダー［空・ネスト・空白・重複不可］と `in: path` の `parameters` は 1 対 1 で完全一致させる）と `request_body`（1 件以上のメディア型を持つ `content` と任意の `description`・`required`）を指定できる。応答キーは 3 桁のステータス（100〜599）または `default`、各応答の `description` は必須で、任意で `content`、`headers`（1〜200 件。各要素に `name`・`type`、任意の `description`・`example`）、`error_ref` を指定できる。`content` の各エントリは `type/subtype` 形式のメディア型をキーとし、オブジェクトまたは真偽値の JSON Schema である `schema` と任意の JSON 値 `example` を持つ。手元の OpenAPI 定義から該当する JSON 部分を転記できる。対象は単一操作の表示。外部の `$ref` は文字列として表示する。`error_ref` および `common_response_refs` には `spec://ERR-001#EXP_CONFLICT` のほか `http(s)://`・`code://` を指定でき、単体 HTML 出力時や `lintSpecs` の参照検査対象になる。cURL の生成例は `application/json` を優先します。省略時はメディア型名を UTF-16 コード単位の昇順で比較し、先頭の型の例またはスキーマを本文に使います。
- `data_model`（`mode: physical`）のテーブルは任意の `description`・`group`（`groups` に定義した ID のみ許可）・`scope`（`local`［既定］・`shared`）を持ち、ブロック直下に任意の `groups`（1〜50 件、一意な `id`・`title`、任意の `description`）と `display.view`（`overview`・`diagram`・`tables`・`ddl`・`types`。2 グループ以上かつ 12 テーブル以上では省略時に自動で `overview`）を指定できる。テーブルは最大 200 件まで定義可能。カラムは `name`、`type`、`nullable` に加え、推奨・任意の `description`（省略時は「未記載」表示とソフト警告対象）と任意の `default`・`check`・重複のないアプリ側列挙値 `enum` を持つ。テーブル名、カラム名、索引名は英字で始まる英数字と下線とし、テーブル名・テーブル内のカラム名・索引名・外部キー定義はいずれも重複不可。主キーの列は NULL 不可。任意の `indexes` は名前、列の配列 `columns` または式索引 `expression` のいずれか一方（排他必須）、任意の `description`・部分索引条件 `where`・`unique` を持つ。`foreign_keys` は同じブロック内の `table` を参照し、`columns` と `references` は同じ長さとし、参照先の主キーまたは `where` のない列ベースの一意索引を構成する列を指定する。子と親の列は記載順に対応する。`foreign_keys` には任意で `on_update`・`on_delete`（`CASCADE`・`RESTRICT`・`NO ACTION`・`SET NULL`・`SET DEFAULT`）を指定できる。
- `data_model`（`mode: logical`）は `entities`（一意な `id`、`title`、任意の `description`・主要属性配列 `attributes`・物理参照 `ref`）と `relations`（0 件以上、`from`・`to` は同ブロックの `entities` ID、`title`、多重度 `from_count`・`to_count`［`0..1`・`1`・`0..*`・`1..*`］）を指定する。
- エラーの `retry` は `none`、`after_correction`、`after_recovery` から選ぶ。`audience` と `recovery` は推奨項目として省略できる（省略時は「未記載」と表示する）。コードを参照する側は、定義ページの `spec_key` とエラーの `id` を組み合わせる。

### 業務・運用・非機能の定義

[経費精算の12種類の仕様書](../examples/spec-catalog/README.jp.md)では、イベント配送・運用手順・ユースケース・非機能目標に以下の専用ブロックを使う（単体定期バッチおよび大規模ジョブネットは後述の `job_flow` に統合）。

| type | 必須の入力 | 表示 |
| --- | --- | --- |
| `event_contract` | `event_name`、`producer`、`consumer`（`delivery_guarantee`・`ordering`・`idempotency_key` は推奨・省略可） | 発行元から消費先への契約、配送・順序保証、冪等キー（省略時は「未記載」）、任意の JSON Schema と例、復旧手順へのリンク。 |
| `runbook` | 1〜50件の `steps`（各要素に一意な `id`・`title`・`action`、`trigger` は推奨・省略可） | トリガー・事前確認・番号付き手順。コマンド、期待する出力、正常確認、注意、ロールバック、失敗時のブロック内ステップ分岐や外部仕様へのリンク。 |
| `use_case` | `actor`、1〜50件の `main_flow`（各要素に一意な `id`、`preconditions`・`postconditions` は推奨・省略可）、任意の `display.view`（`timeline`・`table`） | 主アクターと成立条件、基本手順、対象手順 ID（`at_step`）に結び付く代替・例外手順とエラー定義へのリンク。 |
| `slo_targets` | 1件以上の `targets`（各要素に `category`・`title`・`objective`、`measurement` は推奨・省略可） | 性能・可用性・信頼性・セキュリティ・監査・運用性の分類ラベル付き目標カードと測定条件・発報条件・違反時の対応リンク。 |

- `event_contract` の `delivery_guarantee`（`at_least_once`・`at_most_once`・`exactly_once`）・`ordering`（`ordered`・`unordered`・`per_key`）・`idempotency_key` は推奨項目として省略できる。任意で `deduplication`・`out_of_order`・`retry_policy`・`recovery_ref`・`payload`（`api_operation` と同じ `schema`・`example` 形式）を指定できる。
- `runbook` の `trigger` は推奨項目として省略できる。各手順には任意で `command`・`output`（期待する出力）・`verify`（正常確認）・`caution`（注意）・`rollback`（ロールバック手順）・`on_fail_step`・`on_fail_ref` を指定できる。`on_fail_step` には同じブロック内の別の手順 ID を指定し、未定義 ID や自己参照は入力エラーになる。`prerequisites` を指定する場合は 1 件以上の文字列配列とする。
- `use_case` の `preconditions`・`postconditions` は推奨項目として省略できる（指定する場合は 1 件以上の文字列配列）。`main_flow` の各要素には `actor` または `system` の少なくとも一方を指定する。任意の `extensions` は 1〜50 件（空配列不可）とし、各要素に `id`・`at_step`・`condition`・`outcome` と任意の `error_ref` を指定する。`extensions` の `id` は `main_flow` を含めてブロック内で一意とし、`at_step` には同じブロック内の基本手順 ID を指定する。
- `slo_targets` の `targets[].category` は `performance`・`availability`・`reliability`・`security`・`audit`・`operability` から選び、`measurement` は推奨項目として省略できる。任意で `monitoring`・`runbook_ref` と 1〜200 件の `alerts`（各要素に `metric`・`threshold`・`duration`・`severity`・`notify` と任意の `runbook_ref`）を指定できる。
- `event_contract.recovery_ref`、`job_flow.jobs[].error_ref` / `runbook_ref` / `ref`、`runbook.steps[].on_fail_ref`、`use_case.extensions[].error_ref`、`slo_targets.targets[].runbook_ref` / `alerts[].runbook_ref` は `spec://`・`http(s)://`・`code://` を指定でき、そのうち `spec://` 参照は `lintSpecs` や単体 HTML 出力時の参照検査対象になる。

### 横断コンポーネント（権限・判断・設定・確認・比較・コード）

[横断コンポーネント見本](../examples/patterns.jiku)では、複数種類の仕様書で繰り返し使う 6 つのブロックを 1 ページで確認できる。`bun run render:spec examples/patterns.jiku PAT-001.html --show-source` で入力と出力を見比べられる。

| type | 必須の入力 | 表示 |
| --- | --- | --- |
| `permission_matrix` | 1〜20件の `roles`（一意な `id`・`title`）、1〜100件の `actions`（`action`・全ロール分の `permissions`） | ロール×操作の権限マトリクス。`allow`（許可）・`conditional`（条件付き）・`deny`（不可）を文字と色で識別し、共通条件またはロール別条件を表示する。 |
| `decision_record` | `status`、`decision`（`context`・`consequences` は推奨・省略可） | 設計判断（ADR）のステータス、背景、決定、影響、任意の代替案比較表と後継判断リンク。 |
| `config_definitions` | 1〜100件の `items`（一意な `key`・`kind`・`type`・`required`、`description` は推奨・省略可） | 環境変数・機能フラグ・設定値の一覧。狭い画面では項目ごとに畳んで読む。 |
| `checklist` | 1〜100件の `items`（各項目に `title`、任意の `id`・`done`・`category`・`required`・`evidence`・`ref`）、任意の `kind`（`verify`・`todo`） | `verify`（既定）は必須・任意・分類・確認証跡・関連仕様リンク付きの確認リスト、`todo` は完了状態付きの TODO リスト（横断的な TODO 集計にも利用できる）。 |
| `compare` | `mode`、`left`・`right`（各 `title` と Markdown の `body`） | 変更前／変更後、推奨／非推奨、案 A／案 B を 2 カラムで並べて比較する。 |
| `code_tabs` | 1〜10件の `tabs`（一意な `title`・`code`） | 言語別・環境別のコードやコマンド例をラベル付きで表示する。 |

- `permission_matrix` の `roles[]` には任意の `description`、`actions[]` には任意の `resource`・`condition`（共通条件）・`role_conditions`（ロール ID ごとの条件マップ）・`ref` を指定できる。`actions[].permissions` には同ブロックの `roles` に定義した全ロール ID を過不足なく指定し、値は `allow`・`conditional`・`deny` から選ぶ。`role_conditions` のキーには同じ操作で `conditional` が指定されたロール ID のみ指定でき、`conditional` の各ロールは `condition` または該当ロールの `role_conditions` のいずれかで説明が必須。
- `decision_record` の `status` は `proposed`・`accepted`・`deprecated`・`superseded` から選び、`context`・`consequences`（指定時は 1 件以上の文字列配列）は推奨項目として省略できる。任意で `date`・`alternatives`・`superseded_by` を指定できる。`status` が `superseded` の場合は `superseded_by`（`spec://` 参照）が必須。任意の `alternatives` は 1〜20 件（空配列不可）とし、各要素に `option`・`reason` と任意の `pros`・`cons` を指定する。
- `config_definitions` の `kind` は `env`・`flag`・`setting` から選び、`description` は推奨項目として省略できる。任意で `default`・環境別の値マップ `values`（1 件以上の文字列キー／値）・`secret`・`restart_required`・`impact` を指定できる。`default` や `values` の値は文字列として指定する（数値や真偽値を書く場合は `"90"`・`"true"` のようにクォートする）。`secret: true` を指定した項目には `default` も `values` も指定できない。
- `checklist` の各項目には任意で `id`（指定時はブロック内一意）・`done`（真偽値、省略時は未完了）・`category`・`required`・`evidence`・`ref` を指定できる。`verify` モードで `required` を省略した場合は `true`（必須）として表示する。
- `compare` の `mode` は `before_after`・`do_dont`・`side_by_side` から選ぶ。`left.body` と `right.body` は Markdown として描画し、本文中の `spec://` 参照も検査する。
- `code_tabs` の各タブには任意で `language`・`caption` を指定できる。`language` は英数字と `_`・`+`・`#`・`.`・`-` のみ指定できる。
- `permission_matrix.actions[].ref`、`decision_record.superseded_by`、`checklist.items[].ref`、`compare`・`markdown`・`callout`・`disclosure` 本文中および `table` セル内のリンク、`links.items[].href`、`image.annotations[].ref`、`acceptance_criteria.scenarios[].ref` / `cases[].requirement_ref`、`field_definitions.fields[].ref`、`state_transitions`（`single` / `multi` の `transitions[].ref`・`creation_transitions[].ref`）は、通常のリンクと同様に `lintSpecs` や単体 HTML 出力時の参照検査対象になる。

### 状態遷移図の自動生成と対話操作

- `state_transitions` は遷移定義から状態遷移図を自動生成し、表の上に表示する。`mode: single`（単一軸）では `transitions` と任意の `initial`（初期状態）・`terminal`（重複のない 1 件以上の終端状態配列）・`states`（状態名ごとの説明と主な属性）・`creation_transitions`（複数の作成遷移。`event`・`to` と任意の `guard`・`requires`・`ref`）を指定できる。`mode: multi`（複数軸）では 2〜8 件の `axes`（各軸に一意な `id`・`title`、任意の `description` および上記グラフ定義）を指定する。どちらのモードにも 1〜50 件の単発フラグ `flags`（一意な `id`・`title`、任意の `default`・`description`・`set_when`・`clear_when`・`impact`）と `display.view` を併記でき、軸 ID とフラグ ID はブロック内で重複不可（`spec://ページ#ブロック.軸ID`・`spec://ページ#ブロック.フラグID` で直接参照可能）。

状態遷移シミュレーターは軸ごとに明示された `initial` から開始します。省略時は作成遷移があれば未作成、なければ最初の宣言状態、次いで最初の遷移元、最後に先頭の終端状態を採用します。候補がなければ未作成です。

- 遷移と作成遷移の任意項目 `requires` では、別軸の必須状態（`axes: { 軸ID: [状態名, ...] }`）やフラグ条件（`flags: { フラグID: true/false }`）の少なくとも一方を指定できる。`initial`・`terminal`・`states[].name` に遷移表または作成遷移へ現れない状態を指定した場合、`states[].name` が重複する場合、終端状態から出ていく遷移が存在する場合、`initial` および `creation_transitions` の遷移先から到達できない状態が遷移表に含まれる場合、または `requires` が未定義の軸・状態・フラグや自軸（あるいは `mode: single` で `requires.axes`）を参照する場合は入力エラーになる。

### 設計書の図と対応表

設計書の各パーツは version 1 で利用できる。Web と静的 HTML は同じ入力から図と表を生成する。[入力 Jiku と作例](../examples/authoring-catalog.jiku)

| 用途 | 種別 | 入力と表示 |
| --- | --- | --- |
| 要件追跡 | `requirements` | 要件 ID、目的、任意の理由・背景、推奨・任意の要求元・対象・優先度、設計先・検証先。検証先のない行は未割当と表示する。既定は 3 列トレースリボン図で一覧表と切替可能。 |
| 基本設計・環境配置 | `architecture` | `mode: logical`（論理構成）と `mode: environments`（環境別配置）で統一ノード定義（`zone`・`kind`・`service`・`asset`・`responsibility`・`spec`・`instances`・`status`・`parent`・`ref`）と接続定義（`transport: sync/async/event/dlq`・`protocol`・`port`・`title`・`order`・`ref`）を共有し、構成図・環境間差分・接続表を生成する。 |
| 業務・バッチ・ジョブネット | `swimlane`、`job_flow` | 担当者間の引き渡し（`swimlane`）、および単体定期バッチの詳細（24 時間図・入出力・冪等性・監視・ステップ）から大規模ジョブネット（フェーズ・先行条件・終了コード・合流条件・開始時刻/所要時間/Cron/SLA スケジュール）までを `job_flow` で一貫して図と表で表示する。`triggers[].match` の `all` は全条件、`any` は少なくとも一つの成立を表す。 |
| データ設計 | `data_model`、`crud_matrix` | 物理モデル（`mode: physical`）と論理 ER（`mode: logical`）を `data_model` に統一し、CRUD 表は機能ごとに利用する資源と操作を指定する（`—` は操作なし）。 |
| 影響範囲 | `impact_analysis` | 起点、対象・経由する参照、関係、判定（影響あり・なし・未調査）、根拠、対応、再試験先を記入する。対象ごとに判定・根拠をまとめて表示する。間接影響の経路は起点に近い順に書く。 |
| ファイル・移行・データ遷移 | `record_layout`、`data_flow` | 固定長（`format: fixed`）・区切り形式（`format: delimited`）のレイアウト定義、および `data_flow` の `mode: pipeline`（入力→API→永続化→イベント→出力の構造変化と PII/暗号化境界）と `mode: mapping`（項目単位の移行・変換規則と変換フロー図）を図解する。 |
| 帳票 | `report_layout` | 見出し・明細・集計・フッターの見本から番号で項目定義に移動し、サンプル値⇔データ元パス切替と CSV 出力イメージを確認できる。出力例は推奨項目として省略でき、集計や改ページの条件も記入できる。 |

設計書ブロックの詳細な入力形式と制約（件数上限の表記がない必須配列は 1〜200 件）:

- `requirements`: `items`（一意な `id`、`goal`、任意の `rationale`、推奨・任意の `source`・`scope`・`priority`、任意の `design_refs`・`test_refs`［各 1〜200 件］）、任意の `display.view`（`ribbon`・`table`、既定 `ribbon`）。
- `architecture`: `mode: logical` または `mode: environments`。統一ノード構造（一意な `id`、`title`、任意の `parent`［同ブロック／同環境内の他要素 ID・循環不可］・`zone`・`kind`［`service`・`compute`・`queue`・`topic`・`dlq`・`database`・`cache`・`storage`・`gateway`・`worker`・`batch`・`external`・`network`］・`service`［AWS 24 種・GCP 21 種・汎用 15 種の組み込みアイコン ID］・`asset`［添付画像ファイル名］・`responsibility`［`logical` では推奨・任意］・`spec`・1 以上の整数 `instances`・`status`［`current`・`planned`・`deprecated`］・`ref`）。`mode: logical` は `nodes` と `connections`（0 件以上、`from`・`to`・`title`、任意の `transport`［`sync`・`async`・`event`・`dlq`］・`protocol`・`port`・正の整数 `order`・`ref`）を持つ。`mode: environments` は `environments`（`title` 一意、各環境に `nodes` と `connections`［`from`・`to`・`protocol`、任意の `port`・`title`・`transport`・`order`・`ref`］）を持つ。
- `swimlane`: `steps`（一意な `id`、`title`、`actor`）、`handoffs`（0 件以上、`from`・`to` は同ブロックの `steps` ID、`deliverable`、任意の `condition`）。
- `job_flow`: 任意の `groups`（1〜50 件、一意な `id`・`title`、任意の `description`・`schedule`）・`display.view`（`overview`・`timeline`・`diagram`・`focus`・`table`。2 フェーズ以上かつ 12 ジョブ以上では省略時に自動で `overview`）、`jobs`（1〜200 件、一意な `id`、`title`、任意の `group`［`groups` 定義済み ID のみ許可］・`kind`［`batch`・`queue`・`worker`・`event`・`dlq`］・`service`・`schedule`・`timezone`・`start_time`［`HH:MM` 形式］・`duration_min`［1〜1440 分］・`cron`・`sla`・`target`・`inputs`・`outputs`・`dependencies`・`run_key`・`idempotency`・`monitoring`・`steps`［1〜200 件、一意な `id`・`title`・`inputs`・`outputs`・`commit_unit`・`restart_key`・`exit_codes`］・`error_ref`・`runbook_ref`・`ref`）、任意の `triggers`（0〜400 件、一意な `target`、`match`［`all`・`any`］、`after`［各要素に `job`・`exit`］。`target` と `after[].job` は同ブロックの `jobs` ID で自己参照・複数ジョブ間の循環依存不可［DAG］。循環時のエラーには、先行ジョブから後続ジョブへの実際の起動経路を 1 本示す（例 `extract → aggregate → extract`）。`match: all` では同じ `job` の重複不可、`match: any` では同じ `(job, exit)` の重複不可）。単体ジョブに `target` や `steps` 等の詳細があり `triggers` を持たない場合は 24 時間実行タイムライン付きバッチ詳細カードとして描画する。
- `crud_matrix`: `resources`（一意な `id`、`title`、任意の `ref`）、`functions`（一意な `id`、`title`、任意の `ref`、0 件以上の `access`［`resource` は同ブロックの `resources` ID で機能内一意、`operations` は `C`・`R`・`U`・`D` から重複なく 1 件以上］）。
- `impact_analysis`: `origin`（`spec://` 参照）、`findings`（`target`［`spec://` 参照］、任意の `via`［1〜200 件の `spec://` 参照］、`relation`、`status`［`affected`・`unaffected`・`unverified`］、`reason`、任意の `action`・`test_ref`）。
- `record_layout`: `format`（`fixed`・`delimited`）による判別共用体、`encoding`、任意の `null_value`（空文字可）・`sample`。`format: fixed` は `unit`（`bytes`・`characters`）と `fields`（`name` 一意、`type`、重複しない 1 始まりの正の整数 `start`・`length`、任意の `description`）が必須。`format: delimited` は空でない `delimiter`（任意の `quote` 可）と `fields`（`name` 一意、`type`、任意の `description`）が必須。
- `data_flow`: `mode: pipeline`（任意の `entity`・`display.view`［`diagram`・`table`、既定 `diagram`］、`stages`［一意な `id`・`title`・`kind`（`input`・`api`・`transform`・`store`・`queue`・`external`・`output`）、任意の `format`・`summary`・`fields`・`transforms`・真偽値 `pii`・`encrypted`・JSON 値の `sample`・`ref`］、`flows`［0 件以上、`from`・`to` は同ブロックの `stages` ID、任意の `title`・`protocol`・`condition`・`tone`（`normal`・`error`・`async`）］）または `mode: mapping`（`mappings`［1 件以上の文字列配列 `sources`、`target`、`transform`、推奨・任意の `on_missing`・`verify`、任意の `before`・`after`・`source_refs`（1〜200 件）・`target_ref`］、任意の `display.view`［`flow`・`table`、既定 `flow`］）。
- `report_layout`: 任意の `page_break`、`sections`（`title`、`kind`［`header`・`detail`・`summary`・`footer`］、`fields`［ブロック全体で一意な `id`、`title`、`source`、推奨・任意の `example`、任意の `format`・`aggregate`・`ref`］）。

<a name="5-複雑な設計図表の記述ガイド"></a>

### 設計図表の記述例

<a name="51-遷移図多軸状態遷移-state_transitions--画面遷移-screen_flow"></a>

#### 状態遷移と画面遷移

- 作成遷移は `* -> state : "イベント"`、通常遷移は `from -> to : "イベント" { guard, requires, ref }` で記述します。
- 多軸状態遷移では `[flag #id]` と `[axis #id]` をフラットに並べ、他軸条件は `requires.axes.<axis_id> = [...]`、フラグ条件は `requires.flags.<flag_id> = true` で記述します。
- 画面遷移では外部ページへの遷移を `from -> &SPEC-KEY#block : "条件" { to_title = "..." }`、ホットスポットを `hotspot = (x, y, width, height)`、代表経路を `[journey #id] "名称" { steps = [a, b, c] }` で 1 行記述できます。

```jiku
[[state_transitions #order_states]] "注文と決済の多軸状態遷移"
display.view = simulator
mode = multi

[flag #fraud_checked] "不正検知済み"
default = false

[axis #order] "注文ステータス"
initial = draft
terminal = [completed, cancelled]
* -> draft : "注文作成" { guard = "カートに1件以上" }
draft -> confirmed : "確定" { requires.flags.fraud_checked = true }
confirmed -> completed : "配送完了" { requires.axes.payment = [captured] }
confirmed -> cancelled : "キャンセル"

[state #draft] "下書き"
[state #confirmed] "注文確定"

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

[journey #happy] "正常購入ルート" { steps = [cart, confirm, done] }
```

<a name="52-er-図物理-data_model--論理-data_model"></a>

#### 物理モデルと論理 ER 図

- 物理モデルでは `primary_key = [...]` と 4 列のパイプ表 `| "name" | "type" | "nullable" | "description" |`（`description` 省略時は `null`、末尾 `{ default, check, enum }` 可）で 1 カラム 1 行、続けて `[index #name]`・`[fk]` セクションで記述します。
- 論理 ER 図では `[entity #id] "表示名"` と `[relations]` 配下の無向エッジ `from -- to : "関連名" { from_count = "1", to_count = "0..*" }` で記述します。

```jiku
[[data_model #physical_er]] "基幹データベース物理モデル"
display.view = overview
mode = physical

[group #core] "共通マスタ"
[group #order] "受注"

[table #tenants] { group = core, scope = shared }
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "テナント ID" |

[table #orders] { group = order }
primary_key = [tenant_id, id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| tenant_id | uuid | false | "テナント ID" |
| id | uuid | false | "注文 ID" |
| status | "varchar(32)" | false | "注文状態" | { default = "'draft'", enum = ["draft", "confirmed", "completed"] }
| total_amount | "numeric(12, 2)" | false | "合計金額" | { check = "total_amount >= 0" }
| confirmed_at | timestamptz | true | "確定日時" |

[index #idx_orders_status] { columns = [tenant_id, status], where = "confirmed_at IS NOT NULL" }
[fk] { columns = [tenant_id], table = tenants, references = [id], on_delete = RESTRICT, on_update = CASCADE }

[[data_model #logical_er]] "論理 ER 図"
mode = logical

[entity #tenant] "テナント" { ref = &DB-001#physical_er.tenants }
[entity #order] "注文" { ref = &DB-001#physical_er.orders }

[relations]
tenant -- order : "受注を所有する" { from_count = "1", to_count = "0..*" }
```

<a name="53-ジョブフロー図job_flow"></a>

#### ジョブフロー図

- `[group #id]`・`[job #id]`・ジョブ内ステップ `[step #job_id.step_id]` をすべてフラットに記述します。
- `[triggers]` 内では **AND 合流を `&`（`match = all`）**、**OR 合流を `|`（`match = any`）** で 1 行記述します。終了条件 `:exit` を省略した場合は `success` と解釈されます。ジョブの正規形は明示された `:success` も省略します。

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

<a name="54-crud-表crud_matrix"></a>

#### CRUD 表

- `[resource #id]` と `[function #id]` を定義し、`access.<resource_id> = <C|R|U|D>` を 1 リソース 1 行で記述します。

```jiku
[[crud_matrix #order_crud]] "機能とデータの CRUD 表"

[resource #tenants] "テナント" { ref = &DB-001#physical_er.tenants }
[resource #orders] "受注ヘッダ" { ref = &DB-001#physical_er.orders }

[function #create_order] "注文作成" { ref = &UI-001#checkout_flow }
access.tenants = R
access.orders = C

[function #confirm_order] "注文確定"
access.tenants = R
access.orders = RU
```

<a name="8-バリデーションとエラー診断"></a>

### 組み込みソフトの設計図

[温度センサーの設計例](../examples/embedded-sensor.jiku)

**`embedded_diagram` / `timing`** — 各 `[signal]` の名前は一意、波形は共通の1〜128目盛です。先頭の0/1以降でドットは前値保持を表します。時間は正の整数 `step` × 目盛番号、単位はns・us・msです。`[interval]` の両端は信号名と0始まりの目盛を指定し、min・maxの片方または両方を同じ単位で書きます。境界値は範囲内、制約外の設計値も図中で確認できます。

**`embedded_diagram` / `bits`** — 各 `[field]` のlsb・msbは両端を含み、0が最下位ビットです。幅1〜512 bitの中で範囲を重複させず、上位側から16 bitずつ表示します。レジスタはアクセス属性と幅に収まる16進リセット値、フレームはバイト単位の幅と必須のバイト順を持ちます。CRCの対象バイトは送信順で0から数え、両端を含みます。

**`embedded_diagram` / `execution`** — 各 `[lane]` は単一コア上のタスクまたは割り込み1回の起動です。起床から完了までを連続した半開区間で表し、最後はrunningとします。状態はrunning・ready・blockedで、異なる起動のrunning区間は重複できません。deadlineは横軸上の絶対時刻で、一致は締切内です。

**`embedded_diagram` / `memory`** — 1ブロックに32ビットのメモリバンクを1つ描きます。base_addressと各 `[region]` のstartは16進文字列、sizeは正のバイト数です。隙間と隣接配置を許容し、バンク外と重複を拒否します。一覧は末尾のバイトアドレスと更新時の保持・書き換え方針を表示します。

**`embedded_diagram` / `communication`** — `[actor]` にタスク・割り込み、`[channel]` に通信路を書きます。すべての書き手・読み手を定義済みの名前で参照します。キューには件数と満杯時方針が必須で、割り込みからの送信はブロックできません。共有バッファは同期方法、通知はイベント内容を明記します。

## 検証と診断

下書きの `?` を一覧にしたいときは `validateSpecJiku`、確定した原稿を読み込むときは `parseSpecJiku` を使います。

`@jiku-lang/jiku/spec-blocks` は次の入口を提供します。

| API | 用途 |
| --- | --- |
| `parseSpecJiku(source)` | 厳格パース＆全 40 種のスキーマ検証（未決 `?` 残存・構文エラー・ドメイン不変条件違反は行・列・パス付きエラーと修正ヒントで拒否） |
| `validateSpecJiku(source, { allowTbd? })` | 構造化診断（`valid`, `document?`, `ast`, `diagnostics[]`, `tbdItems[]`, `references[]`）を返す。`allowTbd: true` では `?` を `JIKU_UNRESOLVED_TBD` にせず省略して収集する（必須項目・表セルは `JIKU_SCHEMA_INVALID`。詳細は [Layer 2 変換仕様](./lowering.jp.md#21-未決リテラル-tbd)） |
| `formatSpecJiku(doc)` / `formatBlockJiku(block)` | `SpecDocument` / `Block` を正規形 `.jiku` 文字列へ決定論的シリアライズ |
| `diffSpecJiku(before, after)` | 2 つの `.jiku` 文書間の AST セマンティック差分（改題・移動・未決解決・影響参照）を算出 |

<a name="72-ast-semantic-diff"></a>

### ブロック ID で差分を読む

`@jiku-lang/jiku/spec-blocks` の `diffSpecJiku(before, after)`（コア関数 `diffJikuAst`）は、不変 ID と構文リテラルを基に以下を構造化して返します。

- ブロックの追加・削除・**改題（`renamed`）**・**順序移動（`moved`）**・種別変更
- 子セクション（`[table #orders]`, `[function #confirm_order]` 等）単位の増減・変更行（パイプ行は 1 セル変更 = 1 行差分）
- 未決項目 `?` の新規追加・メモ更新・**確定（`resolved`）**（プロパティ・エッジ・パイプ行を含む）
- 変更ブロック内で参照されている `&SPEC` / `&code` の影響一覧（`impactedRefs`）

<a name="81-安定診断コード一覧diagnostic-codes"></a>

### 診断コード一覧

すべての診断オブジェクト（`JikuDiagnostic`）は `{ code, severity, message, path?, span? }` の構造を持ち、`span` は 1-based の `line` / `col` と 0-based の `offset` を返します（リファレンス TypeScript 実装の `col` / `offset` は UTF-16 コード単位。`core/invalid.json` コンフォーマンスフィクスチャは他言語実装との互換性のためエラー位置手前を ASCII 文字で構成しています）。

<a name="layer-1-字句解析エラーjiku_lex_"></a>
<a name="layer-1-構文解析エラーjiku_parse_"></a>

Layer 1 の字句解析エラー（`JIKU_LEX_*`）および構文解析エラー（`JIKU_PARSE_*`）の一覧は、単一の正本として [spec/grammar.md の第 5 節](./grammar.jp.md#5-診断コードcore-layer-1) に定義しています。

#### Layer 2: 文書変換・ブロック意味検証・スキーマ検証（`JIKU_*`）

| カテゴリ | コード群 | 概要 |
| --- | --- | --- |
| 文書境界・TBD・スキーマ検証 | `JIKU_MAX_LENGTH`, `JIKU_MISSING_HEADER`, `JIKU_MAX_DEPTH`, `JIKU_UNRESOLVED_TBD`, `JIKU_SCHEMA_INVALID`, `JIKU_SCHEMA_HINT`（info）, `JIKU_EXTENSION_BLOCK`（warning） | 100 万文字超過、`[spec KEY]` 欠落、変換ネスト超過（64 階層）、厳格モード（`allowTbd: false`）での未決 `?` 拒否（`allowTbd: true` 時は `tbdItems[]` へ収集して該当項目を省略）、全 40 種ブロックのスキーマ＆不変条件検証（未定義キー・`__proto__` 等も独自プロパティ安全化の上で `JIKU_SCHEMA_INVALID` で拒否） |
| 構造・型・モード整合性 | `JIKU_DUPLICATE_KEY`, `JIKU_PATH_CONFLICT`, `JIKU_CONFLICTING_ATTR`, `JIKU_INVALID_TYPE`, `JIKU_MODE_MISMATCH`, `JIKU_UNEXPECTED_STATEMENT`, `JIKU_UNEXPECTED_SECTION`, `JIKU_UNKNOWN_SECTION`, `JIKU_RESPONSE_STATUS`, `JIKU_HOTSPOT_TUPLE`, `JIKU_CRUD_ACCESS_PROPERTY`, `JIKU_SCREEN_LAYOUT_REGIONS_PROPERTY` | キー重複・パス衝突・構造属性衝突・型不一致・`mode` とセクションの不整合・未対応セクション／ステートメント・HTTP ステータス／hotspot 形式不備・`crud_matrix` での `access = ...` 直接代入・`screen_layout` での `regions = ...` 直接代入 |
| 親セクション欠落（孤立子セクション） | `JIKU_ORPHAN_CASE`, `JIKU_ORPHAN_HEADER`, `JIKU_ORPHAN_ALERT`, `JIKU_ORPHAN_REPORT_FIELD`, `JIKU_ORPHAN_MOCK_ACTION`, `JIKU_ORPHAN_JOB_STEP`, `JIKU_ORPHAN_ENV_NODE`, `JIKU_ORPHAN_ENV_CONN`, `JIKU_ORPHAN_STATE`, `JIKU_ORPHAN_INDEX`, `JIKU_ORPHAN_FK` | 親セクション（`[scenario]` / `[response]` / `[target]` / `[section]` / `[screen]` / `[job]` / `[env]` / `[axis]` / `[table]` 等）なしで子セクションを宣言した |
| グラフ・エッジ意味検証 | `JIKU_STATE_EDGE_FROM`, `JIKU_STATE_EDGE_TO`, `JIKU_STATE_EDGE_EVENT`, `JIKU_SCREEN_EDGE_FROM`, `JIKU_SCREEN_EDGE_TO`, `JIKU_JOB_TRIGGER_FROM`, `JIKU_JOB_TRIGGER_TO`, `JIKU_ARCH_EDGE`, `JIKU_SWIMLANE_EDGE`, `JIKU_DATAFLOW_EDGE`, `JIKU_DATA_MODEL_RELATION_EDGE` | 各図表ブロックで許容されないエッジ始点・終点・イベント／ラベル形式 |
| パイプ表（`table` / `decision_table` / `data_model`） | `JIKU_TABLE_PIPE_ARROW`, `JIKU_TABLE_PIPE_ATTRS`, `JIKU_TABLE_PROPERTY`, `JIKU_TABLE_DUPLICATE_SEP`, `JIKU_TABLE_MISSING_HEADER`, `JIKU_TABLE_HEADER_ROWS`, `JIKU_TABLE_SEP_MISMATCH`, `JIKU_TABLE_MISSING_SEP`, `JIKU_DECISION_PIPE_ARROW`, `JIKU_DECISION_PROPERTY`, `JIKU_DECISION_DUPLICATE_SEP`, `JIKU_DECISION_MISSING_HEADER`, `JIKU_DECISION_HEADER_ROWS`, `JIKU_DECISION_HEADER_ATTRS`, `JIKU_DECISION_SEP_MISMATCH`, `JIKU_DECISION_MISSING_SEP`, `JIKU_DATA_MODEL_COLUMNS_PROPERTY`, `JIKU_DATA_MODEL_COLUMNS_TABLE` | 表やカラム一覧をプロパティで書いた場合、見出し・区切り行の欠落／重複／列数不一致、`table`・`data_model` での `=>` 禁止、`table` 末尾属性禁止、`decision_table` ルール行の `=>` 欠落・見出し末尾属性禁止 |

<a name="34-文中の不可視文字の扱い"></a>

### 文中の不可視文字の扱い

字句解析の前処理で除去するのは、ファイル先頭の BOM（U+FEFF）だけとする。文字列や本文の途中にある BOM、ゼロ幅スペース、双方向制御文字などの不可視文字は、パーサーが取り除かず、入力のまま値として保持する。構文エラーにもしない。

これらの文字は見た目で分からず、意図せず混入したことに気づきにくい。そのため、パース後の設計品質 lint が `invisible_character` として警告する。対象の文字と対象外の文字は[不可視文字の lint](#不可視文字の-lintinvisible_character) の表に定める。

不可視文字そのものを仕様書で説明するときは、実体の文字を書かず、`U+FEFF` のようなコードポイント表記か、文字として書いたエスケープ表記を使う。

### 不可視文字の lint（invisible_character）

設計品質 lint は全 19 ルールの非ブロッキング警告を検査します（一覧は [Layer 2 変換仕様の第 6 節](./lowering.jp.md#6-設計品質-lint-ルール全-19-種)）。そのうち `invisible_character` の対象文字は以下のとおりです。

| 対象の文字 | コードポイント |
| --- | --- |
| BOM（文中に現れたもの） | U+FEFF |
| ゼロ幅スペース | U+200B |
| ワードジョイナー | U+2060 |
| ソフトハイフン | U+00AD |
| 双方向制御文字 | U+202A〜U+202E、U+2066〜U+2069 |

- ブロック内のすべての文字列値（タイトル、本文、表のセル、構造化ブロックの各項目）を調べる。
- 警告にはブロック ID（`blockId`）・コードポイント（`codePoint`）・項目の位置（`path`、例: `rows[0][1]`）・最初の出現位置（`index`、0 始まり）・出現数（`count`）を含める。同じ項目に同じ文字が複数あっても警告は 1 件にまとめる。
- ファイル先頭の BOM は字句解析の前処理で除去されるので対象にならない（[Jiku 言語仕様](#文中の不可視文字の扱い)）。
- ZWJ（U+200D）と ZWNJ（U+200C）は、絵文字や一部の言語の正しい表記で使うので対象にしない。
