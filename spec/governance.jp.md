# Jiku v1.0 適合性・Diff/Merge・セキュリティ・運用仕様

[English](governance.en.md) · [日本語](governance.jp.md)

[適合性と RFC 2119](#1-適合性conformanceと規範的用語) · [バージョニングと拡張性](#2-バージョニング互換性拡張性ポリシー) · [AST Semantic Diff](#3-ast-semantic-diff-仕様) · [3-way Merge](#4-3-way-merge-仕様) · [セキュリティ](#5-セキュリティ考慮事項security-considerations) · [表示要件](#6-表示renderer要件) · [メディアタイプ](#7-メディアタイプ情報) · [用語集](#8-用語集glossary)

本書は、Jiku v1.0 の言語仕様セット（[grammar.md](./grammar.jp.md)・[lowering.md](./lowering.jp.md)・[references.md](./references.jp.md)・[tooling.md](./tooling.jp.md)・[i18n.md](./i18n.jp.md)・[blocks.md](./blocks.jp.md)）に対する適合性要件、互換性ポリシー、差分／マージの意味論、セキュリティ考慮事項、メディアタイプ情報、および共通語彙を定めます。

---

## 1. 適合性（Conformance）と規範的用語

Jiku 仕様書群におけるキーワード **MUST**（必須）・**MUST NOT**（禁止）・**SHOULD**（推奨）・**SHOULD NOT**（非推奨）・**MAY**（任意）は、[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) および [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) に従って解釈します。日本語本文の「〜しなければならない」「〜してはならない」「〜すべきである」は、それぞれ MUST / MUST NOT / SHOULD に対応します。

### 1.1 規範的（Normative）節と参考（Informative）節

| 文書 | 規範的（Normative） | 参考（Informative） |
| --- | --- | --- |
| [grammar.md](./grammar.jp.md) | 第 2 節（字句と型）・第 3 節（EBNF / 先読み / 境界条件 / 正規形）・第 4 節（AST / 適合スイート形式）・第 5 節（Layer 1 診断コード） | 第 1 節（設計原則・他フォーマット比較）・第 6 節（`git diff` 連携） |
| [layers.md](./layers.jp.md) | 第 1〜6 節（4 層 + レジストリの責務・依存方向・パック分離・受入基準・層別適合テスト、要件 ID `L-`） | — |
| [lowering.md](./lowering.jp.md) | 第 1〜5 節（値変換・TBD・参照解決・メタデータ・全 40 種ブロック写像・`service` ID）・第 6 節（lint ルール）・第 7 節（埋め込み言語。入力ファイルは tooling.md へ移した） | — |
| [references.md](./references.jp.md) | 第 1〜7 節（参照の文法・解決・プロジェクト） | — |
| [migration.md](./migration.jp.md) | — | 全節（旧記法からの移行） |
| [CHANGELOG.md](./CHANGELOG.jp.md) | — | 全節（改訂の記録） |
| [rationale.md](./rationale.jp.md) | — | 全節（非目標・採用しない機能・設計判断） |
| [i18n.md](./i18n.jp.md) | 第 1〜5 節（仕様書の言語・診断コード・原稿の言語・UI・ロケール非依存） | — |
| [tooling.md](./tooling.jp.md) | 第 1〜7 節（終了ステータス・診断の出力・入力集合・整形・検査・エディタ連携） | — |
| [blocks.md](./blocks.jp.md) | ブロック別スキーマ制約・診断コード（Layer 2）・不可視文字 lint 対象表 | 最初の 1 ページ・記述例・使い分け表・HTML 表示説明 |
| [governance.md](./governance.jp.md)（本書） | 第 1〜7 節 | 第 8 節（用語集） |

#### 参照実装への言及の扱い

規範は、本文に書かれた入力・出力・診断の振る舞いだけで定まります。参照実装（TypeScript）のソースやライブラリを読まなければ決まらない要件を、規範節に置いてはなりません（**MUST NOT**）。

- `参照実装:` で始まる注記と、規範節の括弧内に添えた関数名（例: `（diffLineSets）`）は参考情報です。実装を探す手がかりであり、他言語実装が同じ名前や分割を持つ必要はありません。
- 仕様の中で定義した名前は規範です。先読み述語（`isPropertyLineStart()` など）、AST や `SpecDocument` のフィールド名、診断コード、差分・マージ結果のフィールド名がこれにあたります。
- 外部標準は名前を挙げて参照します（RFC 8259、ECMAScript `Number::toString`、WHATWG URL Standard、CommonMark / GFM など）。特定のライブラリ名（スキーマ検証ライブラリなど）を規範の根拠にしてはなりません（**MUST NOT**）。
- `test/spec-docs.test.ts` は、規範節にソースファイルのパスやライブラリ固有の語が混入していないことを検査します。

#### 要件 ID

MUST・MUST NOT・SHOULD の要件には、文書ごとの接頭辞と連番で ID を付けます。適合の報告や Issue では、この ID で要件を指します。

| 接頭辞 | 文書 |
| --- | --- |
| `R-` | 本書第 6 節（表示要件） |
| `T-` | [tooling.md](./tooling.jp.md) |
| `I-` | [i18n.md](./i18n.jp.md) |
| `L-` | [layers.md](./layers.jp.md) |

- ID は一度付けたら変えません。要件を削除しても、その ID を別の要件に再利用してはなりません（**MUST NOT**）。新しい要件には、その文書の最大の番号の次を付けます。
- 文法・変換・参照の規則は、節番号と規則番号（例: references.md 第 7 節 規則 2）で指します。
- `test/spec-docs.test.ts` は、`T-`・`I-`・`L-` の文書で ID のない MUST・SHOULD の文がないこと、ID が重複しないことを検査します。

### 1.2 準拠プロファイル

実装は次の 8 プロファイル単位で準拠を宣言できます。各プロファイルの適合テストデータは `spec/conformance/` にあり、形式は [grammar.md 第 4.2 節](./grammar.jp.md#42-コンフォーマンススイート形式specconformance) に定めます。

1. **Layer 1 Core Parser**: [grammar.md](./grammar.jp.md) 第 2〜5 節に従い、`spec/conformance/core/valid.json` の全ケースをエラー 0 件で期待 AST へ解析し、`spec/conformance/core/invalid.json` の全ケースで期待診断（`code`・開始 `line`・開始 `col`）を報告すること（**MUST**）。
   - **エラー回復**: 不正入力時に行末スキップ等で後続の診断を続けて報告することは **MAY**（任意）であり、`core/invalid.json` は期待診断以外の追加診断の併出を許容します。ただしネスト深度上限超過時を含め、未捕捉例外・スタックオーバーフローで異常終了してはなりません（**MUST NOT**）。
   - **位置単位**: 参照実装の `col` / `offset` は UTF-16 コード単位です。他言語実装が UTF-8 バイト数または Unicode スカラー値数を用いる場合、その単位を明示しなければなりません（**MUST**）。
2. **Layer 1 Canonical Formatter**: [grammar.md 第 3.5 節](./grammar.jp.md#35-正規形規約canonical-formatting-rules) に従い、`core/valid.json` の `canonical` とバイト単位で一致し、任意の有効文書に対して `format(parse(format(doc))) === format(doc)`（べき等性）を満たすこと（**MUST**）。
3. **Layer 1 AST Semantic Diff**: 本書第 3 節に従い、`spec/conformance/core/diff.json` の全ケースで差分結果（`JikuSemanticDiff`）全体が期待値と一致すること（**MUST**）。配列の要素順も比較対象です。
4. **Layer 2/3 Spec Validator**: Layer 1 Core Parser に加えて [lowering.md](./lowering.jp.md) の全変換・スキーマ・不変条件検証および `spec/conformance/catalog/valid.json` / `catalog/invalid.json` を満たし、`allowTbd: false` 時に未決 `?` を `JIKU_UNRESOLVED_TBD` で拒否すること（**MUST**）。
5. **Layer 2 3-way Merge**: Spec Validator に加えて本書第 4 節に従い、`spec/conformance/protocol/merge.json` の全ケースで、マージ結果の正規形 `.jiku` と競合一覧（要素順を含む）が期待値と一致すること（**MUST**）。
6. **Layer 3 Design Lint**: Spec Validator に加えて [lowering.md 第 6 節](./lowering.jp.md#6-設計品質-lint-ルール全-12-種) に従い、`spec/conformance/catalog/lint.json` の全ケースで警告の集合が期待値と一致すること（**MUST**）。警告の順序と `message` の文面は比較しません。
7. **Renderer**: Spec Validator に加えて本書[第 6 節](#6-表示renderer要件)の MUST 要件をすべて満たすこと（**MUST**）。参照実装の確認テストは `test/renderer-profile.test.tsx` です。
8. **Tooling**: Spec Validator に加えて [tooling.md](./tooling.jp.md) の MUST 要件をすべて満たすこと（**MUST**）。整形ツールは Layer 1 Canonical Formatter、検査ツールは Layer 3 Design Lint にも準拠します。参照実装の確認テストは `test/tools-fmt.test.ts`・`test/tools-lint.test.ts` と、ネイティブ lint との互換性テスト `native/test/compatibility.ts` です。

---

## 2. バージョニング・互換性・拡張性ポリシー

### 2.1 3 つのバージョン番号の関係

| 種類 | 現在値 | 役割 |
| --- | --- | --- |
| 言語仕様バージョン | `v1.0`（`spec/conformance/**/*.json` の `specVersion: "1.0"`） | 文法・正規形・AST・コンフォーマンス契約の版 |
| 文書スキーマバージョン | `version = 1`（`JIKU_FORMAT_VERSION`） | `.jiku` / `SpecDocument` JSON 内に記録するデータモデル版 |
| リファレンス実装パッケージ | `package.json` の `version`（semver） | TypeScript ライブラリ／レンダラー／CLI の配布版（`0.x` 期間中も文書は `version = 1` 準拠） |

- **後方互換な追加（`v1.x`）**: 既存有効文書を壊さない任意フィールド・新ブロック種別・新 `service` ID・新 lint 警告の追加は `version = 1` のまま導入できます。
- **破壊的変更（`v2.0` / `version = 2`）**: 既存有効文書の構文拒否、正規形の非互換変更、または必須スキーマの変更を行う場合は、仕様のメジャー版および文書 `version` を上げる必要があります（**MUST**）。
- **未知の `version` 値**: Layer 2 バリデータは `version !== 1` を `JIKU_SCHEMA_INVALID` で拒否します（**MUST**）。

### 2.2 記法は 1 通り

`v1.0` は入力互換のための別記法を持ちません。同じ意味の書き方が複数あると、差分レビューで同値かどうかを判断する負担が増え、他言語実装の互換性検証も難しくなるためです。正規形以外の書き方（列幅をそろえたパイプ表や余分な空白など）はフォーマッターが正規形にそろえますが、構文や構造が異なる別記法は受理しません（**MUST NOT**）。

正式公開前に受理していた次の記法は削除しました。

| 削除した記法 | 書き方 | 削除後の診断 |
| --- | --- | --- |
| `[spec #KEY]` | `[spec KEY]` | `JIKU_PARSE_SPEC_KEY` |
| `table` の `columns = [...]`・`rows = [...]`・`row [...]`・`[rows]` | パイプ表 `\| "列" \|` ＋ `\| --- \|` | `JIKU_TABLE_PROPERTY` / `JIKU_PARSE_STATEMENT` / `JIKU_UNKNOWN_SECTION` |
| `decision_table` の `conditions = [...]`・`outcome_columns = [...]`・`[...] => [...]`・`[rules]` | パイプ判定表 `\| "条件" => "結果" \|` | `JIKU_DECISION_PROPERTY` / `JIKU_PARSE_TRAILING_TOKENS` / `JIKU_UNKNOWN_SECTION` |
| `[item]` 別名（`links`, `open_questions`, `glossary_items`, `config_definitions`, `requirements`） | `[link]`, `[question]`, `[term]`, `[config]`, `[req]` | `JIKU_UNKNOWN_SECTION` |
| `[parameter]` / `[environment]` | `[param]` / `[env]` | `JIKU_UNKNOWN_SECTION` |
| `perm role = level`（`permission_matrix`） | `permissions.<role> = <level>` | `JIKU_PARSE_STATEMENT` |
| `crud res : CRU`（`crud_matrix`） | `access.<resource> = CRU` | `JIKU_PARSE_STATEMENT` |
| `state name "説明"`（`state_transitions`） | `[state #name \| "name"] "説明"` | `JIKU_PARSE_STATEMENT` |
| `[journeys]` / `journey #id "名称" : a -> b`（`screen_flow`） | `[journey #id] "名称" { steps = [a, b] }` | `JIKU_UNKNOWN_SECTION` / `JIKU_PARSE_EDGE_ARROW` |
| `col`・`index`・`fk`・`pk`（物理 `data_model`） | 4 列パイプ表・`[index #name]`・`[fk]`・`primary_key` | `JIKU_PARSE_STATEMENT` / `JIKU_PARSE_EDGE_ARROW` / `JIKU_LEX_UNEXPECTED_CHAR` / `JIKU_SCHEMA_INVALID` |
| `a (1) -- (0..*) b : "関連"`（論理 `data_model`） | `a -- b : "関連" { from_count = "1", to_count = "0..*" }` | `JIKU_PARSE_EDGE_ARROW` |

書き換えの手順は [migration.md](./migration.jp.md) にあります。今後、記法を置き換える場合は、新旧を併存させずにメジャー版を上げて（`v2.0`）切り替えます。

### 2.3 拡張性（カスタムブロック・未知属性）

- **Core Layer 1** はスキーマ非依存であり、任意の `[[custom_type #id]]`、任意の `[section]`、任意のプロパティキーを受理します（**MUST**）。独自 DSL やプロジェクト固有ブロックは Layer 1 の上に構築できます。
- **Layer 2（標準 40 ブロック）** はタイプミスと仕様漏れを早期検出するため、すべてのオブジェクトを閉じたオブジェクト（未定義キーを許さない）として検証し、未知のブロック種別・未知のセクション・未定義プロパティをエラー（`JIKU_SCHEMA_INVALID` / `JIKU_UNKNOWN_SECTION` / `JIKU_UNEXPECTED_SECTION`）として拒否します（**MUST**）。
- **拡張ブロック（`x-`）**: 標準にないブロックは、`x-` で始まる種別名で書けます。ドット区切りで組織やプロジェクトの名前空間を付けられます（例: `[[x-acme.gantt #plan]]`）。種別名は `^x-[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$` に一致しなければなりません（**MUST**）。
  - Layer 2 は拡張ブロックの内容を検証せず、属性を `properties`、子セクションを `sections` として JSON に保持します（写像は [lowering.md 第 4.5 節](./lowering.jp.md#45-拡張ブロックx-)）。拡張ブロック 1 件ごとに警告 `JIKU_EXTENSION_BLOCK` を 1 件報告します（**MUST**）。
  - 拡張ブロックに書けるのはプロパティ文と、種類付きのセクション（`[kind ...]`）だけです。それ以外の文は `JIKU_UNEXPECTED_STATEMENT`、種類のないセクションは `JIKU_UNEXPECTED_SECTION` です。
  - 拡張ブロックの値は参照・アセットとして扱いません。参照の実在検証、影響範囲、lint、要素単位のマージの対象外です（マージではブロック全体を 1 単位として競合を判定します）。
  - レンダラーは拡張ブロックを省略してはならず（[第 6 節](#6-表示renderer要件) R-2）、専用の表示がなければ見出しと内容をそのまま示します。
  - 名前空間の衝突を避けるのは利用者の責任です。広く使われるようになった拡張ブロックは、第 2.4 節の手続きで標準ブロックへ昇格させます。

### 2.4 改訂の手続き

言語仕様の改訂は、提案・レビュー・採択の 3 段階で行います。改訂の内容は [CHANGELOG](./CHANGELOG.jp.md) に記録します。

#### 改訂の区分と版

| 区分 | 例 | 版 |
| --- | --- | --- |
| 文書 | 誤字の修正、説明や例の追加 | 版を変えない |
| 追加 | 任意フィールド・標準ブロック・`service` ID・lint ルール・診断コードの追加 | マイナー版（`1.0` → `1.1`）。文書の `version = 1` は変えない |
| 変更 | 規範の明確化、診断の重大度の変更 | マイナー版。既存の有効な文書を拒否する場合は破壊的変更として扱う |
| 破壊的変更 | 構文の削除・置き換え、正規形の変更、必須フィールドの追加 | メジャー版（`2.0`）と文書の `version` を上げる（第 2.1 節） |

正式公開前（[CHANGELOG](./CHANGELOG.jp.md) で「未公開」の版）は、破壊的変更も同じ版の中で行えます。

#### 提案

提案は、リポジトリの Issue（テンプレート「仕様の改訂提案」）で行います。提案には次を含めます（**MUST**）。

1. 動機: 現行の仕様で書けない、または誤りやすい具体的な原稿の例
2. [rationale.md](./rationale.jp.md) との関係: 非目標や退けた案に当たる場合は、判断を見直す条件（同第 4 節）を満たす理由
3. 区分（上の表）と、既存の文書・実装への影響
4. 規範の文案と、追加する適合テストの概要

#### レビューと採択

- 採択は、規範の文案、適合テスト（`spec/conformance/`）、参照実装、CHANGELOG の項目を **1 つの変更（プルリクエスト）にそろえて**行います（**MUST**）。どれかが欠けた変更は採択しません。
- 参照実装を変更せずに規範だけを変える場合は、参照実装が新しい適合テストに通ることを示します。
- レビューでは、規範が参照実装を読まなくても決まること（第 1.1 節）と、診断コードが [i18n.md 第 2 節](./i18n.jp.md#2-診断コードとメッセージ) に従うことを確認します。

#### 標準ブロックの追加

新しい標準ブロックを追加する変更は、次をすべて含みます（**MUST**）。

- [layers.md 第 4 節](./layers.jp.md#4-layer-3-block-catalog-とパック分離) に従った所属パック（`base` / `software` / `embedded` 等）の決定と、Layer 1 構文を変更しない設計（参照実装: `src/specs/block-manifest.ts` の登録）
- [blocks.md](./blocks.jp.md) の書き方・スキーマ制約・診断コード
- [lowering.md 第 4 節](./lowering.jp.md#4-全-40-種ブロックの-jiku--specdocument-写像) の写像（ブロックの総数の表記も更新する）
- [references.md 第 3 節](./references.jp.md#3-spec-uri) のアンカー対象表（要素に ID がある場合）
- 本書第 4.3 節の要素単位マージの対象かどうか
- 静的 JSON Schema の再生成と、`catalog/valid.json` / `catalog/invalid.json` の適合テスト
- 表示要件 R-2 を満たす参照レンダラーの表示

`service` ID の追加は、[lowering.md 第 5 節](./lowering.jp.md#5-組み込み-service-id-一覧全-60-種) の表と適合テストの更新を含みます。

#### 拡張ブロックの昇格

`x-` 拡張ブロックを標準ブロックへ昇格させる場合は、上の標準ブロックの追加に加えて次を行います。

- 標準ブロックの種別名は `x-` と名前空間を除いた名前にします。
- 昇格後も、元の `x-` ブロックは拡張ブロックとして引き続き有効です（`x-` の規則は変わりません）。
- 移行の手順（`x-` ブロックの属性と標準ブロックのフィールドの対応）を CHANGELOG に記載します。

---

## 3. AST Semantic Diff 仕様

参照実装: `src/core/diff.ts`（`diffJikuAst` / `diffSpecJiku`）。2 つの Layer 1 AST（`before`, `after`）から `JikuSemanticDiff` を決定論的に算出します。

```ts
type JikuSemanticDiff = {
  headerChanged: boolean;
  headerChanges: string[];
  blockOrderChanged: boolean;
  blockChanges: JikuBlockDiff[];
  tbdChanges: JikuTbdChange[];
  impactedRefs: string[];
};

type JikuBlockDiff = {
  id: string;
  type: string; // after 側の種別（removed では before 側）
  action: "added" | "removed" | "modified";
  renamed?: { from: string; to: string };
  typeChanged?: { from: string; to: string };
  moved?: { fromIndex: number; toIndex: number };
  statementChanges: string[];
  sectionChanges: JikuSectionDiff[];
};

type JikuSectionDiff = {
  key: string; // 下記「セクション同一性」のキー
  action: "added" | "removed" | "modified" | "renamed";
  fromTitle?: string;
  toTitle?: string;
  moved?: { fromIndex: number; toIndex: number };
  statementChanges: string[];
};

type JikuTbdChange = {
  path: string;
  action: "added" | "resolved" | "updated";
  fromNote?: string;
  toNote?: string;
  resolvedValue?: string;
};
```

省略可能なフィールドは、値がないときキーごと省略します（`null` や `undefined` を値として出力しません）。

- **コメント**: `//` コメント（AST の `comments`・`trailingComments`）は比較しません。コメントだけを変更した場合、差分は空です（`headerChanged = false`、`blockChanges = []`）。
- **ヘッダ差分（`headerChanges`）**: `specKey` 変化（`spec_key: <old> -> <new>`）、`title` 変化（`title: "<old>" -> "<new>"`）、ヘッダのインライン属性とトップレベル `properties` を合わせた正規化属性行の差分（同じ属性をヘッダから次行へ移した場合は同値）。1 件以上あれば `headerChanged = true`。
- **ブロック対応付け**: 不変の `block.id` をキーとして `before` / `after` を対応付けます。走査順は `[...newIds, ...oldIds]` の重複除去順。`blockOrderChanged` は ID 列の長さまたは各位置の ID が異なる場合に `true`。
  - 片側のみに存在すれば `action: "added"` または `"removed"`。
  - 両側に存在する場合、`renamed`（`title` 変化）・`typeChanged`（`type` 変化）・`moved`（0-based インデックス変化）・`statementChanges`・`sectionChanges` のいずれかが非空なら `action: "modified"` を出力します。
  - ブロック／セクションの付属属性 `attrs` は存在時に擬似行 `@attrs = <inline object>` として `statementChanges` に含めます。
- **ステートメント差分**: ブロック・セクションごとに文を正規化します。Layer 1（`diffJikuAst`）では `property` と付属属性 `@attrs` を多重集合で比較し、減少を `- <line>`、増加を `+ <line>` で報告します。配列を構成する文は種類ごとに出現順の列として比較し、パイプ行（`pipe_row`・`pipe_sep`）、ワイルドカード起点エッジ（`* ->` / `* --`）、その他のエッジ（`->` / `--`）の順に出力します。Layer 3（`diffSpecJiku`）ではこれに加え、配列へ写像するドット付きプロパティ（`acceptance_criteria` の `[case]` 内 `input.*`、`crud_matrix` の `[function]` 内 `access.*`）を、接頭辞の UTF-16 コード単位昇順の独立した列として出現順比較します。各列から共通の先頭・末尾を除き、残部が同じ長さなら同じ位置で一致する行も除き、旧行を `- <line>`、次に新行を `+ <line>` で報告します。
- **セクション同一性（`sectionIdentity` / `assignSectionKeys`）**: `kind = section.kind ?? "item"` として、次の優先順で基底キーを決定します。
  1. `section.id` あり → `${kind}#${section.id}`
  2. `section.key !== undefined` → `${kind}[${section.key}]`
  3. `section.title !== undefined` → `${kind}:"${section.title}"`
  4. `section.attrs` あり → `${kind}${attrs}`（`attrs` は正規形のインライン表記。例: `fk{ columns = [tenant_id], table = tenants, references = [id] }`）
  5. いずれもなし → `${kind}@${index}`（0-based）
  同一ブロック内で基底キーが重複した場合、2 件目以降に `#2`, `#3`, ... を付与します。対応するセクションのブロック内インデックス（0 始まり）が変われば、追加や削除による位置のずれも含め、`action: "modified"` に `moved: { fromIndex, toIndex }` を付けます。すべてのセクションの原稿順を比較するため、復旧手順のステップを入れ替えると実行順の変更が差分に現れます。対応するセクションと削除は旧順、続いて追加を新順で報告します。同じ位置で `title` のみ変更かつステートメント差分 0 件なら `action: "renamed"`、それ以外の変更は `"modified"`。
- **未決項目差分（`tbdChanges`）**:
  - パス形式: トップレベル属性は `document.<key>`、ブロック内属性は `#<blockId>.<key>`、セクション内属性は `#<blockId>.<sectionKey>.<key>`。非属性文は `<prefix>.<stmt.kind>[<stmtIdx>]`（`pipe_row` は `=>` なしなら `[<ci>]`・`=>` ありなら `.conditions[<ci>]` / `.outcomes[<oi>]`、末尾 `attrs` は `.<attrKey>`）。リスト／タプル要素は `[<idx>]`、オブジェクトは `.<key>`。 キーはセグメント単位で照合し、配列の添字とも区別する。出力では各キーセグメントを正規形のプロパティキーと同じ規則で引用する（例: 単一キー `#form."a.b"` と階層 `#form.a.b`）。
  - 判定: `after` のみに存在 → `added`（`toNote`）、`before` のみに存在 → `resolved`（`fromNote`, 同じパスに確定値があればインライン正規形の `resolvedValue`）、両方に存在し `note` が変化 → `updated`（`fromNote`, `toNote`）。
- **影響参照（`impactedRefs`）**: 追加・削除・変更されたブロック（`before` / `after` 双方）に含まれるすべての `ref` 値（先頭 `&` なし）を重複除去し、UTF-16 コード単位の昇順で返します。

---

## 4. 3-way Merge 仕様

参照実装: `src/specs/merge/document-merge.ts`, `src/specs/merge/block-merge.ts`（`mergeSpecDocuments(base, proposal, current)`）。

### 4.1 同値性と分岐判定

- **正規 JSON 同値性（`canonicalJson` / `equalValue`）**: すべての非配列オブジェクトのキーを昇順ソートした `JSON.stringify` の一致で判定します。
- **ページ既定値（`withPageDefaults`）**: 比較前に未設定のページメタデータを `type = "spec"`, `group_key = null`, `sort_order = 0`, `parent_key = null`, `doc_status = null`, `source_commit = null` へ補完します。
- **分岐（`diverged(base, proposal, current)`）**: `base != proposal && base != current && current != proposal` の 3 条件すべてを満たすとき競合と判定します。

### 4.2 早期終了とページ単位競合

1. `current` が存在し `equalSpecDocument(proposal, current)` → `result: current, conflicts: []`。
2. `equalSpecDocument(base, current)` → `result: proposal, conflicts: []`。
3. `current === null` → `base` と `proposal` が等しければ競合なし、異なれば `page-removed`（`result: proposal`）。
4. `base` または `current` にスキーマ違反がある → `invalid-source`（`result: proposal`）。
5. `base === null`（双方で新規作成）→ `page-created`。

### 4.3 メタデータ・順序・ブロック単位マージ

- **ページメタデータ（`specMergePageFields` 9 項目）**: `title` と、[lowering.md 第 3.1 節](./lowering.jp.md#31-ページメタデータspecdocument-トップレベル)の任意メタデータを正規出力の順に並べた `type`, `group_key`, `parent_key`, `sort_order`, `doc_status`, `source_commit`, `description`, `lang`。競合はこの順に報告します。それぞれ `diverged` なら `{ kind: <field> }` を競合に追加。`proposal` が `base` と同じ項目は `current` を採用、変更していれば `proposal` を採用。
- **順序解決（`resolveThreeWayOrder` / `mergeOrderedKeys`）**:
  - 生存する共通キー列を比較し、双方が `base` から異なる順序へ並べ替えた場合、または双方で同一キーを異なる挿入位置アンカー（直前の新規追加キー `insertionAnchors`）に挿入した場合に `{ kind: "order" }` 競合を報告します。
  - `proposal` が既存要素を並べ替えた場合は `proposal` を主順序、そうでなければ `current` を主順序とし、副順序側の新規追加要素は副順序で直前にあった生存要素の直後へ挿入します。
- **要素単位マージ（`tryMergeStructuredBlock`）**:
  - `original` / `proposed` / `live` の 3 者が同一 `type`・同一 `mode`・同一 `format`（`sameBlockVariant`）であり、かつ以下の **21 種** に該当する場合、キー付き配列／レコード単位で 3-way マージを試みます:
    `data_model`, `screen_flow`, `screen_layout`（`regions` は `id`、`items` は `field` で対応付け）, `api_operation`, `job_flow`, `field_definitions`, `architecture`, `requirements`, `runbook`, `use_case`, `crud_matrix`, `permission_matrix`, `config_definitions`, `glossary_items`, `checklist`, `state_transitions`, `swimlane`, `data_flow`, `record_layout`, `code_tabs`, `diagram`。
  - マージ後に `specBlockIssues(merged)` でスキーマおよびクロス要素不変条件を検証します。**マージ結果がスキーマ違反になる場合は壊れたブロックを `result` に漏らさず `proposed` へフォールバック**し、`{ kind: "block", blockId, detail? }` 競合を報告します（**MUST**）。
  - 対象外ブロック（`embedded_diagram` を含む 19 種）や `type`/`mode`/`format` 変更で `diverged` の場合はブロック全体競合 `{ kind: "block", blockId }` を報告し、`proposal` を採用します。
- **ページ全体の検証**: 早期終了を含め、返す前に結果のページ全体を検証します。空のブロック一覧や分割表示の参照切れなどで無効なら、修復用に候補を保持し、既存の競合の末尾にページ単位の `{ kind: "invalid-result" }` を 1 件追加します。この候補は `use_result` で採用できません。
- **解決ガード**: `hasOutsideConflictEdits` は報告された競合範囲（および `allowedBlockIds`・スキーマ修復対象）以外への変更を検出し、`availableMergeActions` は安全な解決操作（`use_result` / `keep_proposal` / `keep_current`）の部分集合を返します。

---

## 5. セキュリティ考慮事項（Security Considerations）

| 脅威カテゴリ | 対策（規範・参照実装） |
| --- | --- |
| **プロトタイプ汚染** | ドットパス展開は `__proto__`・`constructor`・`prototype` 等のキーでも継承元やプロトタイプを変更してはならず（**MUST NOT**）、これらのキーは閉じたオブジェクトの検証で `JIKU_SCHEMA_INVALID` として拒否します。 |
| **DoS（深層ネスト・巨大入力）** | Layer 1 の括弧ネストは `64` 階層（`JIKU_PARSE_MAX_DEPTH`）、Layer 2 の値変換は `64` 階層（`JIKU_MAX_DEPTH`）、文書入力は `1,000,000` 文字（`JIKU_MAX_LENGTH`）で打ち切ります（**MUST**）。`diagram.source` は `20,000` 文字上限。 |
| **XSS / スクリプト実行（HTML モック）** | `html` ブロックは `<meta>` / `<base>` タグを検証で拒否し（**MUST**）、レンダラーはスクリプト実行権限のない `sandbox` 付き `iframe` に隔離しなければなりません（**MUST**）。 |
| **XSS / 任意設定注入（Mermaid）** | `diagram` ブロックはディレクティブ `%%{` を拒否します（**MUST**）。 |
| **外部リソース漏洩・SSRF（画像）** | Markdown 本文の画像および `image` / `screen_flow` / `architecture` の `asset` は外部 URL・`data:` URI を禁止し、正規表現 `^[a-zA-Z0-9][\w.-]*\.(?:png\|jpe?g\|webp\|svg)$`（最大 128 文字）に一致するファイル名のみ許可します（**MUST**）。SVG を外部共有・アップロード環境で扱う場合はスクリプト要素の検査を行うべきです（**SHOULD**）。 |
| **パストラバーサル（`code://`）** | `parseCodeReference` は最大 500 文字・制御文字禁止・`.`/`..`/空セグメント禁止・Windows ドライブレター禁止・`%2e`/`%2f`/`%5c`/`%00` 禁止を強制します（**MUST**）。 |
| **不可視文字・Trojan Source（双方向制御文字）** | 文中 BOM・ゼロ幅スペース・ワードジョイナー・ソフトハイフン・双方向制御文字（`U+202A`–`U+202E`, `U+2066`–`U+2069`）は `invisible_character` lint で警告します。パーサー自体は入力を無断改変しません。 |
| **不正 UTF-8 シーケンス** | ファイル読み込み境界は `fatal: true` の UTF-8 デコードを行い、不正バイト列を `U+FFFD` へ暗黙置換してはなりません（**MUST NOT**）。 |
| **YAML エイリアス爆弾（OpenAPI インポータ）** | OpenAPI インポータは YAML エイリアスを受理せず、`$ref` の展開深度 `16`、展開ノード `5,000` 件で打ち切ります（**SHOULD**）。 |
| **外部リンクのタブナビング** | `http(s)://` 外部リンクは `target="_blank" rel="noopener noreferrer"` で描画します（**SHOULD**）。 |

---

## 6. 表示（Renderer）要件

仕様ページを HTML などの表示形式へ変換する実装（レンダラー）の最低要件です。見た目・配色・レイアウト・対話操作は実装が自由に決められます。本節は、読み手が仕様を取り違えないことと、表示時に安全であることだけを定めます。

### 6.1 内容の忠実性

- **R-1 未決値**: 未決 `?` を含む原稿を表示する場合、未決の項目を黙って省いてはなりません（**MUST NOT**）。原稿の表示を拒否するか、未決の項目ごとにパスとメモを読み手に見える形で示します（**MUST**）。参照実装は表示を拒否します。
- **R-2 ブロックの網羅と順序**: `SpecDocument.blocks` のすべてのブロックを、配列の順序で、見出し（`title`）付きで表示します（**MUST**）。描画できないブロック種別でも省略せず、見出しと「表示に対応していない」旨を示します（**MUST**）。
- **R-3 判定表の行順**: `decision_table` の行は原稿の順序で表示します（**MUST**）。`hit_policy = first` では行順が結果を左右するためです。

### 6.2 リンクとアンカー

- **R-4 ブロックアンカー**: 各ブロックの表示要素に、ブロック `id` と同じフラグメント識別子でたどれるアンカーを付けます（**MUST**）。`spec://KEY#block` は表示後も同じ位置を指します。
- **R-5 要素アンカー**: `#block.item` 形式の参照先になり得る要素（画面・状態軸・項目など）にもアンカーを付けるべきです（**SHOULD**）。
- **R-6 ページ間参照**: `spec://` 参照は、遷移できるリンクとして表示するか、参照先のページキーとアンカーを読める文字列で示します（**MUST**）。参照先が解決できない場合でも、リンク文字列を空にしてはなりません（**MUST NOT**）。
- **R-7 外部リンク**: `http(s)://` のリンクは、新しいタブで開く場合 `rel="noopener noreferrer"` を付けるべきです（**SHOULD**）。
- **R-8 `code://`**: リポジトリ内のパスを示す `code://` 参照を、ローカルファイルを開くリンクにしてはなりません（**MUST NOT**）。参照実装は不活性なバッジとして表示します。

### 6.3 安全性

- **R-9 HTML モック**: `html` ブロックは、`allow-scripts` と `allow-same-origin` を含まない `sandbox` 付きの `iframe` などに隔離し、モック内のスクリプトを実行させてはなりません（**MUST NOT**）。外部への通信を禁じる Content Security Policy を付けるべきです（**SHOULD**）。
- **R-10 図**: Mermaid などの図の描画で、原稿由来のスクリプトや HTML ラベルを実行・解釈してはなりません（**MUST NOT**）。参照実装は Mermaid を `securityLevel: "strict"`・`htmlLabels: false` で動かします。
- **R-11 外部リソース**: 表示時に、原稿の内容に基づいて外部の URL から画像やスクリプトを読み込んではなりません（**MUST NOT**）。画像は `assets/` 配下のファイルだけを使います（[references.md 第 5 節](./references.jp.md#5-https-uri-とアセット)）。

### 6.4 アクセシビリティ

- **R-12 代替テキスト**: 原稿の画像は、原稿に書かれた代替テキストを `alt` などで支援技術に渡します（**MUST**）。
- **R-13 図の代替**: 図には、図を見られない読み手のために、見出し・原稿の表形式の表示・ソースのいずれかの代替手段を用意するべきです（**SHOULD**）。
- **R-14 色以外の手掛かり**: エラー・警告などの区別を色だけで伝えてはなりません（**SHOULD NOT**）。ラベルや記号を併用します。
- **R-15 本文の言語**: ページに `lang` がある場合、ページの本文を含む要素にその言語を指定しなければなりません（**MUST**。HTML では `lang` 属性）。表示ツール自身の UI の言語は、本文の言語と別に指定します（[i18n.md 第 4 節](./i18n.jp.md#4-表示ツールの-ui)）。

---

## 7. メディアタイプ情報

> 現時点で `text/vnd.jiku` は **IANA 未登録** です（ベンダーツリーでの仮割り当て）。以下は登録テンプレート相当の定義です。

- **Type / Subtype name**: `text` / `vnd.jiku`
- **Required parameters**: なし
- **Optional parameters**: `charset`（定義する場合は `UTF-8` のみ）
- **Encoding considerations**: 8bit（UTF-8 のみ。正規形は BOM なし・改行 LF）
- **Security considerations**: 本書 [第 5 節](#5-セキュリティ考慮事項security-considerations) を参照
- **Published specification**: [spec/grammar.md](./grammar.jp.md), [spec/lowering.md](./lowering.jp.md), [spec/references.md](./references.jp.md), [spec/governance.md](./governance.jp.md)
- **File extension**: `.jiku`
- **Magic number(s)**: なし（通常は先頭コメント・空行の後に `[spec <KEY>] "<title>"` で始まる）
- **Fragment identifier considerations**: `#<block_id>`、`#<block_id>.<item_id>`、`#<block_id>.<table_name>.<column_name>`（`spec://` URI のアンカーと同じ形式。[references.md 第 3 節](./references.jp.md#3-spec-uri)）

---

## 8. 用語集（Glossary）

| 用語 | 定義 |
| --- | --- |
| **仕様ページ（Spec Page）** | 1 つの `.jiku` ファイル（または 1 つの `SpecDocument` JSON）が表す文書単位。 |
| **仕様キー（Spec Key / `spec_key`）** | プロジェクト内で仕様ページを一意に識別する英字始まりの識別子（例: `REV-001`）。`spec://` 参照のホスト部に使用。 |
| **ブロック（Block）** | `[[type #id]] "見出し"` で宣言するページ内の構成要素。`id` はページ内で一意かつ不変。 |
| **セクション（Section）** | ブロック内に `[kind #id \| "key"] "タイトル"` で列 0 宣言する子要素。 |
| **ステートメント（Statement）** | ブロックまたはセクション内に記述する 1 行単位の汎用文（全 4 種: `property`, `edge`［`->` / `--`］, `pipe_row`, `pipe_sep`）。単一ブロック専用の文やソフトキーワードは持たない。 |
| **生テキストフェンス（Raw Fence）** | 3 個以上の `"` で囲むエスケープ不要の複数行文字列リテラル（任意の言語ヒント付き）。 |
| **型付き参照リテラル（Reference Literal）** | `&` に続けて英字または `_` で始まるトークン（`&SPEC#id`, `&code:...`, `&asset:...`, `&https://...`）。 |
| **未決リテラル（TBD Literal）** | 未確定の仕様値を表す `?` または `? "メモ"`。厳格モードではエラー、下書きモード（`allowTbd: true`）では省略して収集。 |
| **正規形（Canonical Form）** | `formatJikuCore` / `formatSpecJiku` が生成する決定論的・べき等な `.jiku` 表現。 |
| **Layer 1（Core Syntax）** | 外部依存ゼロ・スキーマ非依存の字句・構文解析・AST・正規フォーマット・セマンティック差分層（[layers.md](./layers.jp.md)）。 |
| **Layer 2（Document Protocol）** | ページ封筒メタデータ・共通値制約・URI 参照・未決 `?`・`x-` 拡張ブロック・ページ単位 3-way マージを定める層。 |
| **Layer 3（Block Catalog）** | 標準 40 種ブロックを相互独立の 3 パック（`base` / `software` / `embedded`）で構成し、`SpecDocument` JSON へ変換・検証する層。 |
| **Layer 3+ Registry** | 組み込みクラウド `service` ID（60 種）など、外部都合で独立に増減する語彙レジストリ。 |
| **Layer 4（Tooling & Renderer）** | CLI・LSP・エディタ・HTML/SVG レンダラー・ネイティブ lint など、Layer 1〜3 を消費するツール層。 |
| **Lowering（変換）** | Layer 1 AST のブロック／セクション／汎用ステートメントを `SpecDocument` JSON 構造へ展開する処理。 |
| **ソフト警告（Soft Warning）** | スキーマ検証自体は通るが、推奨項目欠落や設計品質 lint（全 12 ルール）として報告される非ブロッキング診断。 |
