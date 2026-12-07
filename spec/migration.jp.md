# Jiku v1.0 移行ガイド

[English](migration.en.md) · [日本語](migration.jp.md)

[対象](#1-対象) · [ヘッダ](#2-ヘッダ) · [表](#3-表table) · [判定表](#4-判定表decision_table) · [セクション名](#5-セクション名) · [削除した専用文](#6-削除した単一ブロック専用文) · [コメント](#7-コメント) · [確認の手順](#8-確認の手順) · [変更履歴](./CHANGELOG.jp.md) · [適合性・運用仕様](./governance.jp.md)

本書は、v1.0 の正式公開前の記法で書いた `.jiku` を v1.0 の記法へ書き換える手順を示します。本書はすべて参考（Informative）です。削除した記法の一覧の正本は [governance.md 第 2.2 節](./governance.jp.md#22-記法は-1-通り) です。

---

## 1. 対象

v1.0 は同じ意味の別記法を受理しません（[rationale.md 第 2.4 節](./rationale.jp.md#24-同じ意味の別記法)）。旧記法のファイルは検証でエラーになるため、フォーマッターでは書き換えられません。次の節の対応に従って手で書き換えてから、`fmt` で正規形にそろえます。

## 2. ヘッダ

| 旧記法 | v1.0 | 削除後の診断 |
| --- | --- | --- |
| `[spec #REV-001] "タイトル"` | `[spec REV-001] "タイトル"` | `JIKU_PARSE_SPEC_KEY` |

## 3. 表（`table`）

旧記法は列と行を配列で書いていました。v1.0 ではパイプ表だけを使います。

```jiku
// 旧記法（v1.0 では JIKU_TABLE_PROPERTY）
[[table #roles]] "権限"
columns = ["担当者", "説明"]
rows = [
  ["Admin", "すべて操作できる"],
]
```

```jiku
// 旧記法（v1.0 では JIKU_PARSE_STATEMENT / JIKU_UNKNOWN_SECTION）
[[table #roles]] "権限"
columns = ["担当者", "説明"]

[rows]
row ["Admin", "すべて操作できる"]
```

```jiku
// v1.0
[[table #roles]] "権限"
| "担当者" | "説明" |
| --- | --- |
| "Admin" | "すべて操作できる" |
```

- 1 行目のパイプ行が列見出し、2 行目が区切り行（列ごとに `---`）、3 行目以降がデータ行です。
- セルには厳密な値を書きます。文字列は `"..."` で囲み、セル内の `|` や `//` はそのまま書けます。

## 4. 判定表（`decision_table`）

```jiku
// 旧記法（v1.0 では JIKU_DECISION_PROPERTY / JIKU_PARSE_TRAILING_TOKENS）
[[decision_table #discount]] "割引"
hit_policy = first
conditions = ["会員", "購入額"]
outcome_columns = ["割引率"]

[rules]
["gold", ">= 10000"] => ["10%"]
["*", "*"] => ["0%"]
```

```jiku
// v1.0
[[decision_table #discount]] "割引"
hit_policy = first
| "会員" | "購入額" => "割引率" |
| --- | --- => --- |
| "gold" | ">= 10000" => "10%" |
| "*" | "*" => "0%" |
```

- `=>` の左が条件の列、右が結果の列です。行の順序は `hit_policy = first` の優先順を表すため、旧記法の `rule` の順序を保ちます。
- `outcome_columns` を書いていなかった判定表は、見出し行を `| "会員" | "購入額" => |`、区切り行を `| --- | --- => --- |` とします。

## 5. セクション名

| ブロック | 旧記法 | v1.0 |
| --- | --- | --- |
| `links` | `[item]` | `[link]` |
| `open_questions` | `[item]` | `[question]` |
| `glossary_items` | `[item]` | `[term]` |
| `config_definitions` | `[item]` | `[config]` |
| `requirements` | `[item]` | `[req]` |
| `api_operation` | `[parameter]` | `[param]` |
| `architecture` | `[environment]` | `[env]` |

旧名のままのセクションは `JIKU_UNKNOWN_SECTION` になります。ID・キー・タイトル・本文はそのまま使えます。

## 6. 削除した単一ブロック専用文

v1.0 の Layer 1 は、属性（`key = value`）・エッジ（`->` / `--`）・パイプ表（`| ... |`）の汎用プリミティブだけを持ちます。単一ブロック専用の 8 文（`perm` / `crud` / `state` / `journey` / `col` / `index` / `fk` / 多重度付き `--`）と `pk` 別名は削除しました。

```jiku
// 旧記法（v1.0 では JIKU_PARSE_STATEMENT）
[[permission_matrix #perm]] "権限"
[role #admin] "管理者"
[action] "承認"
perm admin = allow
```

```jiku
// v1.0
[[permission_matrix #perm]] "権限"
[role #admin] "管理者"
[action] "承認"
permissions.admin = allow
```

```jiku
// 旧記法（v1.0 では JIKU_PARSE_STATEMENT）
[[crud_matrix #crud]] "CRUD"
[resource #orders] "注文"
[function #create] "作成"
crud orders : C
```

```jiku
// v1.0
[[crud_matrix #crud]] "CRUD"
[resource #orders] "注文"
[function #create] "作成"
access.orders = C
```

```jiku
// 旧記法（v1.0 では JIKU_PARSE_STATEMENT）
[[state_transitions #wf]] "状態"
state draft "下書き"
draft -> done : "完了"
```

```jiku
// v1.0
[[state_transitions #wf]] "状態"
draft -> done : "完了"

[state #draft] "下書き"
```

```jiku
// 旧記法（v1.0 では JIKU_UNKNOWN_SECTION / JIKU_PARSE_EDGE_ARROW）
[[screen_flow #sf]] "画面"
[screen #a] "A"
[screen #b] "B"
[transitions]
a -> b : "次へ"
[journeys]
journey #main "基本" : a -> b
```

```jiku
// v1.0
[[screen_flow #sf]] "画面"
[screen #a] "A"
[screen #b] "B"
[transitions]
a -> b : "次へ"

[journey #main] "基本" { steps = [a, b] }
```

```jiku
// 旧記法（v1.0 では JIKU_LEX_UNEXPECTED_CHAR / JIKU_PARSE_STATEMENT）
[[data_model #db]] "物理ER"
[table #orders]
pk = [id]
col id : uuid! "注文ID"
index ix_id (id)
```

```jiku
// v1.0
[[data_model #db]] "物理ER"
[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "注文ID" |

[index #ix_id] { columns = [id] }
```

```jiku
// 旧記法（v1.0 では JIKU_PARSE_EDGE_ARROW）
[[data_model #er]] "論理ER"
mode = logical
[entity #a] "A"
[entity #b] "B"
[relations]
a (1) -- (0..*) b : "所有"
```

```jiku
// v1.0
[[data_model #er]] "論理ER"
mode = logical
[entity #a] "A"
[entity #b] "B"
[relations]
a -- b : "所有" { from_count = "1", to_count = "0..*" }
```

## 7. コメント

旧版のフォーマッターは `//` コメントを削除していました。v1.0 のフォーマッターはコメントを残します（[grammar.md 第 3.5 節](./grammar.jp.md#35-正規形規約canonical-formatting-rules) 規則 8）。書き換えは不要です。ただし、コメントを含むファイルは `fmt --check` で正規形との差分として報告される場合があるため、一度 `fmt` を実行してください。

## 8. 確認の手順

1. 検査ツールで対象のディレクトリを検査し、上の表の診断コードが出るファイルを洗い出します（[tooling.md 第 6 節](./tooling.jp.md#6-検査lint)）。
2. 各節の対応に従って書き換えます。
3. `fmt` で正規形にそろえ、`fmt --check` が終了ステータス `0` を返すことを確認します。
4. 旧記法のファイルは v1.0 では解析できないため、意味論的差分は使えません。表示ツールで出力した HTML を書き換え前の版と見比べ、行の順序（特に判定表と物理テーブルの列順）と値が保たれていることを確認します。
