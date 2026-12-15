[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="170">
  </picture>
</p>

<p align="center">Jiku は、自然言語の背景説明と「検証できる業務ルール（状態遷移・判定表・権限・API・DB）」を 1 ファイルでつなぎ、<br>
<strong>0 トークンの決定論的検証・対話型プレビュー・複数人／複数 AI での衝突しない並走編集</strong>を実現するオープンソースの仕様 IR（中間表現）です。</p>

<p align="center">
  <a href="https://jiku-lang.com">公式ドキュメント & Playground</a> ·
  <a href="spec/grammar.jp.md">言語仕様</a> ·
  <a href="spec/layers.jp.md">レイヤー設計</a> ·
  <a href="spec/blocks.jp.md">ブロックの書き方</a> ·
  <a href="spec/lowering.jp.md">変換・カタログ仕様</a> ·
  <a href="spec/references.jp.md">参照と名前解決</a> ·
  <a href="spec/tooling.jp.md">ツール連携仕様</a> ·
  <a href="spec/i18n.jp.md">国際化と言語</a> ·
  <a href="spec/rationale.jp.md">設計判断と非目標</a> ·
  <a href="spec/CHANGELOG.jp.md">仕様の変更履歴</a> ·
  <a href="spec/migration.jp.md">移行ガイド</a> ·
  <a href="spec/governance.jp.md">適合性・運用仕様</a> ·
  <a href="docs/layer-review-guide.jp.md">レビューガイド</a> ·
  <a href="examples/spec-catalog/README.jp.md">作例集</a>
</p>

## なぜ LLM 時代に Jiku が要るのか

モデルの能力が高まった今、ボトルネックは「仕様やコードを書くこと」ではなく、**「AI と複数人のチームが同時に変更した仕様の矛盾を確実に検出し、生ソースを読まずに意思決定できること」**へ移っています。

自然言語の Markdown に LLM で「矛盾を探して」と尋ねるチェックは確率的で、静かな見落としや実行ごとのブレを防げません。Jiku は人間が手書きする新マークアップではなく、**自然言語・既存契約（Markdown / OpenAPI / SQL / コード）と決定論的検証・提示レイヤーをつなぐ仕様 IR** です。

- **0 トークン決定論的検証と反例ステップ再生。** チューリング完全な式言語を入れずに、多軸状態遷移のデッドロック・到達不能・禁止状態 `[invariant #id]` 違反を BFS モデル検査で検出し、最短の反例トレースを図表上でステップ再生できます。判定表のルール衝突（`unique` / `any`）・閉ドメイン網羅漏れ、受入ケースとの仕様内クロス実行、テストオラクルの実コードリプレイまで決定論的に完結します。[設計判断と検証モデル](spec/rationale.jp.md)
- **レンダリングしやすい ＝ 人が見やすく、差分もビジュアル描画できる。** 人間が生ソースや生 diff を 1 行ずつ追う代わりに、`jiku diff --format html -o diff.html` は状態遷移図上の追加／削除遷移・デッドロックや不変条件違反の増減・影響を受ける具体入力テーブル・Role × Action 権限差分マトリクスをオフライン HTML に直接ハイライト描画します（PR 本文向けの `jiku diff --format markdown` や、What-If シミュレーター・反例再生付き仕様 HTML にも対応）。
- **AI が書きやすく、複数人・複数 AI でも衝突せずにマージできる。** インデント 0・1 事実 1 行・1 記法正規形・不変 `#id`・要素レベル 3-Way マージを採用しているため、AI が曖昧さなく生成でき、複数メンバーや複数エージェントが同じ仕様書を並走編集・改題・並べ替えしても、空白ズレのコンフリクトや参照リンク切れを起こさず安全に統合できます。
- **既存の Markdown・OpenAPI・SQL DDL・コードと双方向ブリッジ。** 全面書き換えは不要です。既存の Markdown 文書に ```` ```jiku ```` ブロックを部分埋め込みして `jiku import` で取り込み、OpenAPI 3.1・SQL DDL・テストオラクルを出力し、`jiku drift` と `code://` 行範囲検証で実装との乖離を検知できます。

### 既存の Markdown から段階導入する（部分埋め込み）

普段どおり自然言語の Markdown で仕様を書き、壊れやすい業務ルール（状態遷移・判定表・権限など）だけを ```` ```jiku ```` フェンスで書けば、`jiku import` が本文と検証可能な構造ブロックをそのまま統合します。

```sh
bun x jiku import docs/order-spec.md -o specs/ORDER.jiku             # 埋め込み ```jiku ブロックを検証済みブロックへ自動昇格
bun x jiku lint --check-code-refs specs/                              # 0 トークンモデル検査・判定表検査・code:// 実体検査
bun x jiku diff --git main..HEAD --format html -o diff.html specs/    # 図表・判定表・権限表のビジュアル差分 HTML（オフライン完結）
bun x jiku diff --git main..HEAD --format markdown specs/             # PR 本文に貼れる具体入力つきの振る舞い差分 Markdown
bun x jiku drift --openapi openapi.json specs/                        # OpenAPI / SQL DDL との契約ドリフト検知
```

### 既存の標準形式との役割分担

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-formats-mobile.png">
  <img src="assets/readme-formats.png" width="736" alt="形式ごとの再提出ルール">
</picture>

<details>
<summary>各形式の役割・ブリッジ・仕様リンク</summary>

- **Markdown（自然言語の背景・経緯）**<br>
  判断理由や文脈を文章で残すのに最適。一方、条件の網羅漏れやデッドロックは機械検証できない。Jiku では `markdown` ブロックとして同居でき、`jiku import` で既存 `.md`（埋め込み ```` ```jiku ```` 含む）から直接取り込めます。[CommonMark 仕様](https://spec.commonmark.org/0.31.2/)
- **OpenAPI / SQL DDL（API・DB の実装契約）**<br>
  実装やツールチェーンが直接消費する標準契約。Jiku は双方向インポート・エクスポートと `jiku drift` による乖離検知で同期を保ちます。
- **JSON / YAML / TOML（機械間データ交換・設定）**<br>
  インデント依存や暗黙型変換（YAML）、`null` や複数行オブジェクトの制約（TOML）、コメント不可（JSON）により、複数人・複数 AI が仕様を並走編集するには摩擦が大きい。Jiku は Layer 2 で 100% 決定論的に JSON Schema 準拠 JSON へ変換できます。[JSON 仕様](https://www.rfc-editor.org/rfc/rfc8259) · [YAML 仕様](https://yaml.org/spec/1.2.2/) · [TOML 仕様](https://toml.io/en/v1.1.0)
- **Jiku（検証可能な仕様 IR）**<br>
  背景説明・状態遷移・判定表・権限・受入基準・API・DB を 1 ファイルにまとめ、複数人／複数 AI の安全なマージ、0 トークン決定論的検証、振る舞い差分、テストオラクル出力、対話型 HTML 提示を担います。[ブロック仕様](spec/blocks.jp.md)

</details>

[Jiku 原稿](examples/readme-tables.jiku)

## インストール

```sh
bun add github:Accel-Hack/jiku
```

特定の版を使うには `github:Accel-Hack/jiku#<commit-sha>` を指定します。

## 30 秒で試す：0 トークン検証・テストオラクル・対話型 HTML

[verify-quickstart.jiku](examples/verify-quickstart.jiku) は、背景説明・閉ドメイン判定表・多軸状態遷移（禁止状態 `[invariant]` 付き）・受入基準を 1 ファイルに収めた作例です。たとえば `confirmed -> shipped` から `requires.axes.payment = [captured]` を外すと、モデル検査が未決済出荷の最短反例トレースを即座に検出します。

```jiku
[spec VERIFY-QUICKSTART] "注文と送料の検証可能な仕様"
version = 1

[[markdown #background]] "背景と設計意図"
body = """markdown
自然言語で背景を残しつつ、壊れやすい送料ルールと注文・決済の状態制約だけを宣言的ブロックで固定します。
"""

[[decision_table #shipping]] "送料判定ルール"
hit_policy = unique
condition_domains."会員区分" = ["有料", "無料"]
condition_domains."注文金額" = ["5000円以上", "5000円未満"]
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |

[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "注文確定"
confirmed -> shipped : "出荷確定" { requires.axes.payment = [captured] }

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "未決済のまま出荷してはならない"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]

[[acceptance_criteria #ac]] "受入基準（判定表と自動照合）"

[scenario] "会員区分と金額に応じた送料"
given = "会員区分と注文金額が確定している"
when = "送料を判定する"
then = "送料判定ルールの結果を返す"
ref = &VERIFY-QUICKSTART#shipping

[case #AC-1]
input."会員区分" = "有料"
input."注文金額" = "5000円未満"
expected = "無料"

[case #AC-2]
input."会員区分" = "無料"
input."注文金額" = "5000円未満"
expected = "550円"
```

Bun 1.4.3 で次を実行すると、0 トークン検証・テストオラクル抽出・反例再生＆What-If シミュレーター付き HTML の生成まで手元で試せます（最小フローチャート例は [hello-jiku.jiku](examples/hello-jiku.jiku) を参照）。

```sh
git clone https://github.com/Accel-Hack/jiku.git
cd jiku
bun install --frozen-lockfile
bun run jiku lint examples/verify-quickstart.jiku
bun run jiku export-cases examples/verify-quickstart.jiku
bun run jiku render examples/verify-quickstart.jiku verify-quickstart.html --show-source
```

## コードから検証・オラクル実行・差分比較する

```ts
import { extractSpecTestOracle } from "@jiku-lang/jiku/logic";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { assertSpecOraclePassed, runSpecOracleSuite } from "@jiku-lang/jiku/tools/oracle-runner";

const source = await Bun.file("examples/verify-quickstart.jiku").text();
const page = parseSpecJiku(source);
const oracle = extractSpecTestOracle(page);

assertSpecOraclePassed(
  runSpecOracleSuite(oracle, {
    decisionTables: {
      shipping: ([tier, amount]) => (tier === "有料" || amount === "5000円以上" ? ["無料"] : ["550円"]),
    },
  }),
);
```

各ブロックの記述例は [40 種の作例](examples/authoring-catalog.jiku)、経費精算の 12 文書相互参照カタログは [WF-001.jiku](examples/spec-catalog/WF-001.jiku)、変換と互換性の規則は [Layer 2 変換仕様](spec/lowering.jp.md) と [適合性・運用仕様](spec/governance.jp.md) を参照してください。

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-packages-mobile.png">
  <img src="assets/readme-packages.png" width="736" alt="用途別のパッケージ入口">
</picture>

<details>
<summary>パッケージ名・API・設定例</summary>

- **構文を解析し、整形や意味論的差分を比較する**<br>
  `@jiku-lang/jiku/core` の `parseJikuCore`、`formatJikuCore`、`diffJikuAst`、およびゼロ依存・純 Rust 実装 `native/jiku-core`。[構文と EBNF](spec/grammar.jp.md)・[適合テストデータ](spec/conformance/)
- **仕様ページを検証し、並走編集を 3-Way マージする**<br>
  `@jiku-lang/jiku/spec-blocks` の `validateSpecJiku`、`formatSpecJiku`（静的 [JSON Schema](spec/document.schema.json)）、`@jiku-lang/jiku/merge` の要素レベル 3-Way マージ
- **宣言的ロジック検証・振る舞い差分・テストオラクルを動かす**<br>
  `@jiku-lang/jiku/logic` の `analyzeStateMachine`、`detectDecisionTableConflicts`、`diffSpecBehavior`、`extractSpecTestOracle`、および `@jiku-lang/jiku/tools/oracle-runner`
- **Markdown / OpenAPI / SQL DDL と双方向ブリッジする**<br>
  `@jiku-lang/jiku/importers`（埋め込み ```` ```jiku ```` 抽出対応）、`@jiku-lang/jiku/exporters`、`@jiku-lang/jiku/tools/drift`、`@jiku-lang/jiku/tools/code-refs`
- **React で対話型仕様ページを表示する**<br>
  `@jiku-lang/jiku/renderer` の `DocumentView`（モデル検査サマリー・反例ステップ再生・What-If シミュレーター・衝突インスペクター内蔵）
- **統合 CLI・LSP・エディタ連携**<br>
  `jiku lint` / `fmt` / `diff` / `tbd` / `import` / `export` / `drift` / `export-cases` / `build` / `playground` / `lsp`。[ツール連携仕様](spec/tooling.jp.md)・[ネイティブ lint](native/README.jp.md)・[VS Code / Neovim 設定](editors/README.jp.md)

</details>

[Jiku 原稿](examples/readme-tables.jiku)

## 開発

リポジトリのルートで依存をインストールしたあと、型検査とテストを実行します。参照実装の層と依存の規則は [ARCHITECTURE.jp.md](ARCHITECTURE.jp.md)、4 層の規範は [spec/layers.jp.md](spec/layers.jp.md)、PR レビュー時の実践ガイドは [docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md) にあります。

```sh
bun run typecheck
bun run test
```
