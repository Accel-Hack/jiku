# Jiku レイヤー境界レビューガイド — 言語の思想をブレさせない PR レビュー実践

[English](layer-review-guide.en.md) · [日本語](layer-review-guide.jp.md)

[30 秒メンタルモデル](#1-30-秒メンタルモデル) · [配置先の判断フロー](#2-この変更はどの層に置くべきか) · [NG vs OK 実例集](#3-pr-差分で学ぶ-ng-vs-ok-実例集) · [歴史から学ぶ教訓](#4-歴史から学ぶ単一ブロック専用文を捨てた理由) · [レッドフラグ集](#5-レビューで即立ち止まるレッドフラグ-7-選) · [チェックリストと自動テスト対応表](#6-レイヤー別チェックリスト--自動ガードテスト対応表) · [L1 を変える 4 関門](#7-本当に-layer-1-に新構文が必要になったら)

> **この記事の目的**
> Jiku は「**汎用的な言語として広く普及するシンプルさ**」と「**Git で diff レビューして AI と編集し、専用レンダラーで図表化する仕様書 DSL**」の両立を目指しています。その両立を支えるのが **4 層 + レジストリ（[spec/layers.jp.md](../spec/layers.jp.md)）** です。
> この記事は、人間と AI の双方が PR を作成・レビューするときに「**その 1 行がレイヤーの思想を壊していないか**」を迷わず判定するための実践ガイドです。

---

## 1. 30 秒メンタルモデル

Jiku のコア構文（Layer 1）は、次の **3 本柱** だけで成り立っています。

```text
骨格  : [spec KEY] "タイトル"  /  [[type #id]] "見出し"  /  [kind #id | "key"] "見出し"
4つの文: property (=)  /  edge (-> と --)  /  pipe_row (| ... |)  /  pipe_sep (| --- |)
値    : "文字列" / """lang / 数値 / true・false / null / ? / &参照 / シンボル / [...] / (...) / {...}
```

覚え方はこれだけです。

- **データ**を書きたければ `=`（`property`）
- **関係**を書きたければ `->`（有向）か `--`（無向）（`edge`）
- **表**を書きたければ `| |` と `| --- |`（`pipe_row` / `pipe_sep`）
- **まとまり**を作りたければ `[[block #id]]` と `[section]`

「**ある特定のブロックのためだけに 5 つ目の文や専用キーワードを足したくなった**」ら、99% の確率でレイヤーの境界を踏み越えています。

---

## 2. この変更はどの層に置くべきか？

PR の変更内容を見たら、まず次のフローチャートで **1 つの配置先** を決めます。

```mermaid
flowchart TD
  Q1{"実行・計算・include・<br/>別名エイリアスか？"} -->|はい| REJECT["採用しない<br/>(spec/rationale.jp.md)"]
  Q1 -->|いいえ| Q2{"見た目・検索・シミュレーター・<br/>CLI/LSP だけの改善か？"}
  Q2 -->|はい| L4["Layer 4: Tooling / Renderer<br/>(src/tools/, src/renderer/)"]
  Q2 -->|いいえ| Q3{"外部サービスの ID /<br/>アイコン語彙の追加か？"}
  Q3 -->|はい| REG["Layer 3+ Registry<br/>(src/specs/cloud-services.ts)"]
  Q3 -->|いいえ| Q4{"特定プロジェクト固有・<br/>実験中のブロックか？"}
  Q4 -->|はい| EXT["x- 拡張ブロック<br/>([[x-org.name #id]])"]
  Q4 -->|いいえ| Q5{"新しいブロック種別・<br/>ブロック内フィールドか？"}
  Q5 -->|はい| Q6{"領域に依存しない<br/>汎用文書・表か？"}
  Q6 -->|はい| BASE["Layer 3: base パック<br/>(src/specs/base-blocks.ts)"]
  Q6 -->|いいえ| DOMAIN["Layer 3: software / embedded / 新パック<br/>(他パック非依存)"]
  Q5 -->|いいえ| Q7{"全ページ・全パックに共通する<br/>封筒・URI・? の規約か？"}
  Q7 -->|はい| L2["Layer 2: Document Protocol<br/>(src/specs/protocol.ts 等)"]
  Q7 -->|いいえ| L1["Layer 1: Core Syntax<br/>(v2.0 扱い・第7節の4関門へ)"]
```

### 早見表

| 変更したいこと | 正しい層 | 触ってはいけない層 |
| --- | --- | --- |
| 権限マトリクスや DB 定義の書き方 | Layer 3（`software`）+ アダプタ | `src/core/`（L1） |
| 組み込みの新モード追加 | Layer 3（`embedded`） | `base` / `software` / `cloud-services.ts` / `src/core/` |
| `aws.bedrock` などクラウドアイコン追加 | Layer 3+ Registry + `lowering` §5 + `cloud-icons.ts` | `src/core/` / L2 / `base` / `embedded` |
| ページ全体のメタデータ（例: `lang`） | Layer 2（`protocol.ts`） | `src/core/` |
| HTML の折りたたみ・ズーム・印刷レイアウト | Layer 4（`src/renderer/`） | L1〜L3 の必須スキーマ |
| チーム独自の工程表ブロック | `[[x-team.gantt #plan]]` | 標準 40 種のスキーマ |

---

## 3. PR 差分で学ぶ NG vs OK 実例集

### 例 1: 新ブロック用に専用キーワード文を足そうとする（L3 → L1 漏れ）

```diff
- // NG: src/core/types.ts に単一ブロック専用の文を足す
- | { kind: "route"; method: string; path: string; handler: string }
-
- // NG: 原稿にソフトキーワード文を導入する
- route GET "/users" => list_users
```

```jiku
// OK: Layer 1 は 1 行も触らず、既存の [section] と property で書く
[route #list_users] "ユーザー一覧取得"
method = GET
path = "/users"
```

**なぜ NG か**: ソフトキーワードを 1 つ足すだけで、世界中の他言語パーサー・フォーマッター・エディタ構文強調・AST 差分すべてに例外分岐が増えます。さらに、同じ単語（`route`）をプロパティ名に使ったときの先読み曖昧性が生まれます。

---

### 例 2: 「書きやすいから」と別名・省略記法を足す（1 記法原則違反）

```diff
- // NG: primary_key に pk エイリアスを認める
- const pk = tbl.primary_key ?? tbl.pk;
```

```jiku
// OK: 常に primary_key の 1 通りだけを受理し、未知キーは JIKU_SCHEMA_INVALID で弾く
[table #orders] "注文"
primary_key = [id]
```

**なぜ NG か**: AI と人間が別々の記法を書くと、意味が変わっていないのに `git diff` に揺れが出ます。Jiku は **「正規形への整形（空白・改行）」は行うが、「異なる構文・別名キーの受理」は行わない**（[governance.jp.md §2.2](../spec/governance.jp.md#22-記法は-1-通り)）。

---

### 例 3: 外部語彙（クラウド ID）を L1 / L2 / `base` に混ぜる（Registry 漏れ）

```diff
- // NG: src/specs/block-fields.ts (L2) や spec/grammar.jp.md (L1) に書く
- import { cloudServiceIds } from "./cloud-services";
```

```ts
// OK: cloud-services.ts を参照できるのは software パック・catalog-index・renderer だけ
// spec/grammar.jp.md のシンボル例も `aws.s3` ではなく `http.get` のような領域中立語を使う
```

**なぜ NG か**: AWS/GCP の新サービスが増えるたびに言語コアや汎用プロトコルの版・仕様が揺れてはいけません。

---

### 例 4: パック間でスキーマや補助関数を直接 import する（L3 横結合）

```diff
- // NG: src/specs/embedded/communication.ts から software パックを import
- import { jsonValue } from "../contracts";
```

```ts
// OK: 複数パックで共有する基本型は Layer 2 (src/specs/block-fields.ts) に昇格させる
import { jsonValue } from "../block-fields";
```

**なぜ NG か**: `embedded` だけを使いたい利用者が `software`（DB・API・AWS アイコン）まで引きずることになります。`test/code-health.test.ts` は `catalog-base` / `catalog-software` / `catalog-embedded` 間の import を 1 件でも見つけると即座に失敗します。

---

### 例 5: レンダラーの UI 都合をデータ本体に混ぜる（L4 → L3 逆流）

```diff
- // NG: ブロック直下に表示設定を足す
- [[screen_flow #checkout]] "決済フロー"
- default_zoom = 1.2
- collapsed_sidebar = true
```

```jiku
// OK: 永続化が必要な表示設定だけ display.* に任意項目として隔離する
// 一時的な操作状態（ズーム倍率・サイドバー開閉）はレンダラー内部に閉じる
[[screen_flow #checkout]] "決済フロー"
display.view = overview
```

**なぜ NG か**: 表示の微調整が仕様の本体データと混ざると、「仕様変更か見た目調整か」が diff で判別できなくなります。

---

## 4. 歴史から学ぶ：単一ブロック専用文を捨てた理由

v1.0 正式公開前の再設計（Plan A）では、Layer 1 に存在していた **8 種の単一ブロック専用文**（`perm`, `crud`, `state`, `journey`, `col`, `index`, `fk`, `relation`）、**7 つのソフトキーワード先読み**、2 つの専用トークン（`..`, `!`）、生ソース文字列のスライス復元、および `diff.ts` の `columns` 専用特例をすべて削除しました。

| 以前（専用文・L1 肥大） | v1.0（汎用 4 プリミティブ） | 使った L1 プリミティブ |
| --- | --- | --- |
| `perm admin = allow` | `permissions.admin = allow` | `property` |
| `crud orders : CRU` | `access.orders = CRU` | `property` |
| `state pending "承認待ち"` | `[state #pending] "承認待ち"` | `[section]` |
| `[journeys]` + `journey #main "基本" : a -> b` | `[journey #main] "基本" { steps = [a, b] }` | `[section]` + `property` |
| `col id : uuid pk` | 4 列パイプ表 `\| "id" \| "uuid" \| false \| "ID" \|` | `pipe_row` / `pipe_sep` |
| `index idx (email) unique` / `fk (uid) -> users(id)` | `[index #idx]` / `[fk]` | `[section]` + `property` |
| `a (1) -- (0..*) b : "所有"` | `a -- b : "所有" { from_count = "1", to_count = "0..*" }` | `edge`（無向 `--`） |

この移行によって得られた効果:

1. **パーサーの劇的な縮小**: `src/core/` だけで約 1,000 行削減され、`parser.ts` は完全なトークン列駆動、`formatter.ts` は `lexer.ts` 非依存になった。
2. **特例の消滅**: 物理テーブルの列が `pipe_row` になったことで、`diff.ts` の `columns` 専用コードを書かずに列順の差分検知が自動で効くようになった。
3. **JSON モデルの 100% 維持**: `SpecDocument` JSON は全 27 作例でバイト単位まで完全一致し、レンダラー・シミュレーター・インポーター・LSP・3-way マージへの破壊がゼロだった。
4. **良いお手本の証明**: `embedded_diagram`（5 モード）は最初から L1 に 1 文字も足さず、わずか数十行のアダプタだけで追加できた。これが今後の標準ブロック追加の標準形です。

---

## 5. レビューで即立ち止まるレッドフラグ 7 選

PR の diff に次のいずれかが現れたら、Approve する前に設計を立ち止まって確認してください。

1. **`src/core/` がブロック追加 PR の差分に含まれている** — 新ブロックは L3 で完結すべき（`L-12`）。
2. **`parser.ts` に `tok.kind === "ident" && tok.value === "..."` が増えた** — ソフトキーワードの復活（`L-3`）。
3. **`src/core/` に `source.slice(...)` や `from "./lexer"`（formatter 内）が増えた** — 生ソース依存の再侵入（`L-6`）。
4. **「互換のため」「短縮形として」という PR 説明で `??` フォールバックや別名キーが増えた** — 1 記法原則違反（`L-11`）。
5. **スキーマに `camelCase` キーや `additionalProperties: true`（`v.object` / `v.looseObject`）が増えた** — スキーマ衛生規約違反（`L-11`）。
6. **ブロック追加 PR で `spec/blocks.*`, `spec/lowering.*`, `block-manifest.ts`, `examples/`, `spec/conformance/catalog/` のいずれかが欠けている** — 単一正本・同時採択違反（`L-13`, `governance §2.4`）。
7. **規範仕様書（`spec/*.md`）に実装ライブラリ名（`Valibot`, `v.variant`, `strictObject` 等）や `参照実装:` 注記なしの `src/...` パスが書かれている** — 言語中立性違反（`governance §1.1`）。

---

## 6. レイヤー別チェックリスト × 自動ガードテスト対応表

「気合で気をつける」のではなく、**機械で縛れるものはすべてテストで縛る**のが Jiku の方針です。レビュー時は「自動テストが通っているか」に加えて「テストでは測れない意図（下表の右列）」を確認します。

| 層 | 要件 ID | 自動ガード（CI で強制） | 人間 / AI レビュアーが確認すること |
| --- | --- | --- | --- |
| **全体 DAG** | `L-1`, `L-2` | `test/code-health.test.ts`（層依存 DAG・循環 import・`src/specs/` 全ファイル明示分類・未使用 export）・`test/boundaries.test.ts` | 新モジュールの層割り当てが責務に合っているか（安易に `catalog-index` や `leaf` に逃げていないか） |
| **Layer 1** | `L-3`〜`L-6` | `test/layer-guards.test.ts`（`JIKU_STATEMENT_KINDS` 等 4 定数の完全一致、ドメイン語彙ゼロ、複数ブロック再利用 `>= 2`、未知ブロック往復、`formatter` の `lexer` 非依存）・`test/jiku-conformance.test.ts`（`core/` 全 46 到達可能診断コード） | 診断メッセージの明確さ、エラー位置の直感性、非 ASCII の扱い |
| **Layer 2** | `L-7`〜`L-9` | `test/layer-guards.test.ts`（L2 のブロック種別・Registry 非参照）・`test/spec-docs.test.ts`（`pageMetadataKeys` 順序一致）・`protocol/merge.json` | 本当に全領域・全パックに共通するプロトコル要素か |
| **Layer 3** | `L-10`〜`L-13` | `test/code-health.test.ts`（パック間 import 禁止）・`test/layer-guards.test.ts`（マニフェスト ⇔ スキーマ / パックファイル / `lowering` §4 表と合計式 / `blocks` 要約表と判別子 / `block-merge.ts` 21 種 / ラベル / 全 40 作例往復 & AST 使用文種別 / `snake_case` & 閉オブジェクト） | 既存ブロックや `x-` 拡張で代替できないか、フィールド名が人向け `title` / 技術識別子 `name` の規約に沿っているか |
| **Registry** | `L-14` | `test/layer-guards.test.ts`（内部 import ゼロ、`cloudServiceIds` 60 種 ⇔ `lowering` §5 表一致） | プロバイダ横断で一貫した命名（`<provider>.<short>`）か、SVG アイコンの視認性 |
| **Layer 4** | `L-15` | `test/layer-guards.test.ts`（全 40 種が `LegacyBlockFallback` / `ExtensionBlockView` に落ちない）・`test/renderer-profile.test.tsx`・`scripts/browser-e2e.ts`・`native/test/compatibility.ts` | PC / モバイルでの可読性、情報密度、キーボード操作性、独自フォールバック解釈がないか |
| **仕様・テスト** | `L-16` | `test/spec-docs.test.ts`（ライブラリ語禁止、リンク切れ、診断コード網羅＆孤立コードゼロ、`conformance/**/*.json` の `layer` 一致、`T-`/`I-`/`L-` 要件 ID 一意性、移行例の生実行）・`test/spec-editions.test.ts`（日英同期）・`scripts/mutation.ts`（24 ミュータント全検出） | 仕様書だけを読んで他言語実装できるか、日本語と英語で意味の取り違えがないか |

---

## 7. 本当に Layer 1 に新構文が必要になったら

将来、`v2.0` で Layer 1 に新しい文プリミティブや演算子を追加する提案が出た場合は、**次の 4 関門をすべて通過したときだけ**検討します。

1. **既存 4 プリミティブでの記述困難性**: `property`（ドットパス含む）・`edge`（`->` / `--`）・`pipe_row` / `pipe_sep`・`[section]` で書いた実例を示し、Git diff の読みやすさや誤記防止が本質的に損なわれること。
2. **領域横断の再利用性（`L-4`）**: 少なくとも 2 つ以上の異なる標準ブロック（理想は複数パック）で自然に再利用でき、ドメイン固有の単語を文法に含まないこと。
3. **1 行・列 0・トークン駆動の維持（`L-6`）**: インデント依存・ソフトキーワード・生ソース切り出しを導入せず、正規形が一意に定まること。
4. **エコシステム全体の同時更新**: `spec/grammar.{jp,en}.md`・`spec/layers.{jp,en}.md`・`spec/rationale.{jp,en}.md`・`spec/conformance/core/`・参照実装・ネイティブ lint・エディタ連携（VS Code / Neovim）・`test/layer-guards.test.ts` を `v2.0` 計画として一括で更新できること。

> **迷ったら**: まず `x-<org>.<name>` 拡張ブロックと `property` / `[section]` で実運用してみてください。本当に何度も書く価値がある構造だけが、Layer 3 の標準ブロック（さらに稀に Layer 1）へ昇格する資格を持ちます。
