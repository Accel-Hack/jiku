# Jiku v1.0 参照と名前解決

[English](references.en.md) · [日本語](references.jp.md)

[参照の種類](#1-参照の種類) · [書き方と解決](#2-原稿での書き方と-uri-への解決) · [`spec://`](#3-spec-uri) · [`code://`](#4-code-uri) · [`http(s)://` とアセット](#5-https-uri-とアセット) · [参照を書ける項目](#6-参照を書ける項目) · [プロジェクトと解決規則](#7-プロジェクトと解決規則) · [言語仕様](./grammar.jp.md) · [Layer 2 変換仕様](./lowering.jp.md) · [ツール連携仕様](./tooling.jp.md) · [適合性・運用仕様](./governance.jp.md)

本書は、仕様ページが別の場所を指すための参照の文法・正規化・解決規則と、参照を解決する範囲である「プロジェクト」を定めます。第 1〜7 節はすべて規範（Normative）です。

---

## 1. 参照の種類

| 種類 | 正規形 | 指す先 | 実在の検証 |
| --- | --- | --- | --- |
| ページ参照 | `spec://[<KEY>][?tbd[=<note>]][#<anchor>]` | 同じプロジェクトの仕様ページ、そのブロック・要素・列（`?tbd` 付きは未定リンク） | する（[第 7 節](#7-プロジェクトと解決規則)） |
| 外部資料参照 | `ref://<KEY>[/<subkey>][#<anchor>]` | プロジェクトに登録された外部の参考資料（ファイル・URL 等）への参考リンク | しない（ホストツールが解決） |
| コード参照 | `code://<path>[#L<start>[-L<end>]]` | リポジトリのルートからの相対パスと行範囲 | しない |
| 外部参照 | `http://...` / `https://...` | Web 上の資料 | しない |
| アセット | `<ファイル名>` | ページと同じディレクトリの `assets/` 配下の画像 | しない（[第 5 節](#5-https-uri-とアセット)） |

## 2. 原稿での書き方と URI への解決

参照は、JSON 文字列（`"spec://REV-001#roles"`・`"ref://fee-table"`）でも、型付き参照リテラル（`&REV-001#roles`）でも書けます。リテラルの字句規則は [grammar.md 第 3.2 節](./grammar.jp.md#32-字句規則lexical-grammar) の `RefLiteral` です。`&` を除いた本体 `raw` は、次の流れで上から順に照合して解決します。

```mermaid
flowchart TD
  IN["&raw"] --> L{"# 開始?"}
  L -->|Yes| RL["spec://<spec_key>#<anchor>"]
  L -->|No| A{"asset: かつ<br/>末尾キー=asset?"}
  A -->|Yes| RA["<ファイル名>"]
  A -->|No| B{"code: 開始?"}
  B -->|Yes| RB["code://<path>"]
  B -->|No| C{"http(s):// または<br/>spec:// 開始?"}
  C -->|Yes| RC["raw のまま"]
  C -->|No| RD["spec://<raw>"]
```

| `raw` の先頭 | 解決結果 | 例 |
| --- | --- | --- |
| `#` | `"spec://"` + 現在文書の `spec_key` + `raw`（同一文書内短縮参照） | `&#shipping-fee` → `"spec://ORDER#shipping-fee"` |
| `asset:` | 代入先の末尾キーが `asset` のときだけ、`asset:` を除いたファイル名。それ以外のキーでは `"asset:..."` のまま | `asset = &asset:ui.png` → `"ui.png"` |
| `code:` | `"code://"` + `raw` の 6 文字目以降 | `&code:src/a.ts#L10` → `"code://src/a.ts#L10"` |
| `http://` / `https://`（大小文字を区別しない） | `raw` のまま | `&https://example.com` → `"https://example.com"` |
| `spec://` | `raw` のまま（`spec://` を重ねない） | `&spec://A-1` → `"spec://A-1"` |
| 上記以外 | `"spec://"` + `raw` | `&REV-001#roles` → `"spec://REV-001#roles"` |

Layer 2 の検証結果 `references[]` には、リテラル 1 個ごとに `{ path, raw, resolved, span? }` を記録します（`raw` は先頭の `&` を含む原文）。既存の `&...` の解決規則は維持し、`ref://` は常に JSON 文字列（`"ref://..."`）で記述します（記法は 1 通り。[governance.md 第 2.2 節](./governance.jp.md#22-記法は-1-通り)）。

**正規出力（`SpecDocument` → `.jiku`）**では、次の条件を満たす場合だけリテラルで出力し、それ以外は JSON 文字列で出力します。

- `spec://...`: 本体が `RefLiteral` の本体として字句解析でき（先頭 `[A-Za-z_]`、残りが `RefBodyChar`）、かつ `asset:`・`code:`・`http(s)://`・`spec://` のいずれでも始まらない。キー省略の未定リンク（`spec://?tbd...`）は `?` 始まりのため JSON 文字列で出力する。
- `code://...`: `code:<本体>` が `RefLiteral` の本体として字句解析できる。
- アセット: `asset:<ファイル名>` が `RefLiteral` の本体として字句解析できる。
- `http(s)://` および `ref://` は常に JSON 文字列で出力する。

## 3. `spec://` URI

```text
SpecUri  = "spec://" ( Key [ TbdQuery ] [ "#" Anchor ] / TbdQuery )
Key      = Segment
TbdQuery = "?tbd" [ "=" TbdNote ]
TbdNote  = 1*( 制御文字・空白・"#"・")"・"]"・'"'・"'"・"<"・">"・"\" 以外の文字 )
Anchor   = Segment *2( "." Segment )      ; 最大 3 段
Segment  = ALPHA *( ALPHA / DIGIT / "_" / "-" )
```

- 全体で最大 500 文字、制御文字を含めてはなりません（**MUST NOT**）。`TbdNote` をパーセント復号した結果にも制御文字を含めてはなりません（**MUST NOT**）。
- **未定リンク（`?tbd`）**: リンク先のページやアンカーが執筆時点で未確定のときに付与します。RFC 3986 に従い、`?tbd` クエリは `#Anchor` より前に書きます。
  - キー仮決め: `spec://payment-error?tbd` / `spec://payment-error?tbd=決済確定後` / `spec://payment-error?tbd=リトライ未定#retry`（構造化欄では `&payment-error?tbd=決済確定後` も可）
  - キー未定: `spec://?tbd` / `spec://?tbd=決済エラー画面`（構造化欄では JSON 文字列 `"spec://?tbd=決済エラー画面"`、Markdown では `[決済エラー](spec://?tbd=決済エラー画面)`）
  - 空のメモ（`?tbd=`）およびキー省略時のアンカー指定（`spec://?tbd#anchor`）は許可しません（**MUST NOT**）。

アンカーの段数ごとに、指せる対象が決まっています。対象の ID は、各ブロックが要素に付けた `id`（物理モデルではテーブル名・列名）です。

| 形式 | 指す対象 |
| --- | --- |
| `#<block>` | ページ内のブロック（全種別） |
| `#<block>.<item>` | `acceptance_criteria` のケース（全シナリオを通じてブロック内で一意な ID）、`requirements` の要件、`architecture`（`logical`）のノード、`data_model`（`logical`）のエンティティ、`data_model`（`physical`）のテーブル、`field_definitions` の ID 付き項目、`data_flow`（`pipeline`）のステージ、`report_layout` の項目、`screen_layout` の領域、`state_transitions` の軸（`multi`）・フラグ、`screen_flow` の画面 |
| `#<block>.<table>.<column>` | `data_model`（`physical`）の列 |

上の表にない要素はアンカーの対象になりません。ブロックの種別を追加・変更する場合は、この表も同時に更新しなければなりません（**MUST**）。

## 4. `code://` URI

```text
CodeUri  = "code://" Path [ "#L" Line [ "-L" Line ] / "#symbol:" Symbol ]
Path     = 1*( 制御文字・空白・"#"・"\" 以外の文字 )
Line     = 1 以上の安全整数（先頭 0 なし）
Symbol   = [A-Za-z_$][A-Za-z0-9_$.-]*
```

- 全体で最大 500 文字、制御文字を含めてはなりません（**MUST NOT**）。
- `Path` を `/` で区切った各セグメントは、空・`.`・`..` であってはなりません（**MUST NOT**）。先頭セグメントが Windows のドライブ指定（`^[A-Za-z]:$`）であってもなりません。
- パーセントエンコードされた `%2e`・`%2f`・`%5c`・`%00`（大小文字を区別しない）を含めてはなりません（**MUST NOT**）。
- 終了行は開始行以上でなければなりません（**MUST**）。
- パスはリポジトリのルートからの相対パスとして保持します。ファイルの実在は検証しません。表示時の扱いは [governance.md 第 6 節](./governance.jp.md#6-表示renderer要件) の R-8 に従います。

## 5. `http(s)://` URI とアセット

- `http(s)://` URI は、制御文字を含まず、`http://` または `https://`（大小文字を区別しない）で始まり、[WHATWG URL Standard](https://url.spec.whatwg.org/) の URL パーサーで失敗せずに解析できなければなりません（**MUST**）。
- アセットのファイル名は最大 128 文字で、`^[a-zA-Z0-9][\w.-]*\.(?:png|jpe?g|webp|svg)$`（拡張子は大小文字を区別しない）に一致しなければなりません（**MUST**）。パス区切りを含められないため、ページと同じディレクトリの `assets/` 直下だけを指します。Markdown 本文の画像は `![代替テキスト](asset:<ファイル名>)` と書きます（[lowering.md 第 7.2 節](./lowering.jp.md#72-埋め込み言語サブセット)）。

### 5.1 `ref://` URI

```text
RefUri   = "ref://" Key [ "/" SubKey ] [ "#" Anchor ]
Key      = Segment
SubKey   = Segment
Anchor   = Segment *2( "." Segment )      ; 最大 3 段
Segment  = ALPHA *( ALPHA / DIGIT / "_" / "-" )
```

- 全体で最大 500 文字、制御文字を含めてはなりません（**MUST NOT**）。
- 参照欄では JSON 文字列（例: `href = "ref://fee-table"`）、Markdown 本文ではリンク（例: `[料金表](ref://fee-table)`）として書きます。`&...` 型付き参照リテラルでは書きません（**MUST NOT**）。
- **位置づけ（参考リンクであり外部仕様の取り込みではない）**: `ref://` は、Jiku 原稿に書かれた仕様の**根拠・原本・補助資料を指す参考リンク（Informative reference）**であり、仕様の規範となる内容そのものを外部資料へ委ねる用途ではありません（[rationale.md](./rationale.jp.md#21-include--importファイルの取り込み)）。
  - 適用する規則・数値・制約（例: 「手数料は 3%」）は Jiku 原稿本文へ明記し、`ref://` はその根拠を示すリンク（例: 「手数料は 3%。根拠は [料金表](ref://fee-table)」）として用います。これにより、仕様の変更は必ず原稿の Git 差分として残ります。
  - `ref://` URI は参照先の版（バージョン）を原稿内に固定しないため、ホストツール側で外部資料を差し替えても、原稿そのものの規範的な意味は変わりません（外部資料の差し替えに伴う確認要否の検知や見張りはホストツールの責務です）。外部仕様の版を固定して規範的に従属する契約は本スキームの対象外とします。
- `Key` はプロジェクトに登録された外部資料の識別子を表します。任意の `SubKey` は資料内のシート・章などの補助識別子、任意の `Anchor` は構造化ブロック・項目アンカーを指します。
- Layer 2 検証では構文の妥当性のみを検証し、実在の解決はホストツールに委ねます。表示時にホストツールが安全なリンク先を返さない場合（外部共有で非公開とする場合など）、レンダラーはリンクなしのテキスト要素として安全に描画します。

## 6. 参照を書ける項目

- 汎用の参照欄（`links.items[].href`、各ブロックの `ref`・`*_ref`・`*_refs`）には、`spec://`・`ref://`・`code://`・`http(s)://` のいずれも書けます。
- 仕様どうしの関係を表す次の項目は、`spec://` だけを受け付けます（**MUST**）。`impact_analysis` の `origin`・`target`・`via`、`decision_record.superseded_by`。
- Markdown 本文のリンクにも `spec://`・`ref://` を書けます。同じ解決規則に従います。
- 拡張ブロック（`x-`）の値は参照として扱いません（[lowering.md 第 4.5 節](./lowering.jp.md#45-拡張ブロックx-)）。

## 7. プロジェクトと解決規則

**プロジェクト**は、まとめて検証する仕様ページの集合（入力集合）です。引数から入力集合を作る規則は [tooling.md 第 4.1 節](./tooling.jp.md#41-入力集合) に定めます。言語仕様としては、入力集合が与えられた後の規則だけを定めます。

1. **`spec_key` の一意性**: 入力集合の中で、`spec_key` はページごとに一意でなければなりません（**MUST**）。重複した場合、2 件目以降のページをエラーとし、そのページの警告と参照の検査は報告しません。
2. **ページ内参照**: 参照元と同じ `spec_key` を指す確定参照（`?tbd` なし）で、アンカーが[第 3 節](#3-spec-uri)の対象として存在しない場合はエラーです（**MUST**）。
3. **ページ間参照**: 別の `spec_key` を指す確定参照（`?tbd` なし）で、ページが入力集合にない、またはアンカーが存在しない場合は警告です（**MUST**）。エラーにしないのは、参照先のページを別の担当者が同時に編集していることがあるためです。
4. **部分入力**: 入力集合がプロジェクトの一部だけであるとツールが明示した場合（参照実装の `partial: true`）、入力集合にないページへの確定参照は報告しません。入力集合にあるページの未定義アンカーは、引き続き規則 2・3 に従います。
5. **単一ページの検証**: Layer 2 Spec Validator が 1 ページだけを検証する場合、規則 2〜4 および規則 6 の検査は行いません。参照の形式（第 3〜5 節）だけを検証します。
6. **未定リンク（`?tbd`）**: `?tbd` を持つ `spec://` 参照は `JIKU_REF_NOT_FOUND` を報告しません（**MUST NOT**）。代わりに、参照先のページまたはアンカーが入力集合に存在しない（またはキー省略の）場合は未確定の警告（`JIKU_REF_TBD`）を、参照先がすでに入力集合に存在する場合は `?tbd` 解除を促す警告（`JIKU_REF_TBD_RESOLVED`）を報告します（**MUST**）。
