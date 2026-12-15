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

## 全体像

Jiku は、自然言語の背景説明と既存契約（Markdown / OpenAPI / SQL / コード）を、**0 トークンの決定論的検証**と**ビジュアル提示**につなぐ仕様 IR（中間表現）です。

```mermaid
flowchart LR
  IN1["Markdown<br/>(jiku 埋込対応)"] --> IR
  IN2["AI / チーム並走編集<br/>(1事実1行・3-Wayマージ)"] --> IR
  IN3["OpenAPI / SQL DDL"] --> IR
  IR["Jiku 仕様 IR (.jiku)<br/>40種ブロック・不変#id"]
  IR --> OUT1["0-Token 検証<br/>デッドロック・矛盾・ドリフト"]
  IR --> OUT2["対話型 HTML 仕様書<br/>反例再生・What-If検証"]
  IR --> OUT3["ビジュアル差分 HTML<br/>状態SVG・具体入力・権限"]
  IR --> OUT4["契約出力 & テスト<br/>OpenAPI・SQL・オラクル"]
```

## 4 つの設計柱と土台

| 柱 | 解決する課題 | Jiku の仕組み |
| --- | --- | --- |
| **AI が書きやすい** | LLM の記法ブレ・構文エラー | インデント 0・1 事実 1 行・1 記法正規形 |
| **複数人・複数 AI でも使いやすい** | 空白コンフリクト・改題時のリンク切れ | 不変 `#id`・要素レベル 3-Way マージ・正規形 |
| **レンダリングしやすい ＝ 人が見やすい** | 生ソースを追うレビュー負担 | 状態遷移図・判定表シミュレーター・反例ステップ再生を HTML/SVG 化 |
| **差分をビジュアル描画できる** | 行単位 diff では振る舞いの影響が見えない | `jiku diff --format html` で SVG 状態差分・具体入力・Role×Action 権限差分を描画 |
| **土台: 0 トークン決定論的検証** | LLM レビューの確率的な見落とし・トークン消費 | BFS モデル検査・判定表衝突/網羅検査・`jiku drift`・テストオラクル実行 |

詳しい背景と採用しない機能は [設計判断と非目標](spec/rationale.jp.md) を参照してください。

### よく使うコマンド（既存 Markdown からの段階導入〜CI）

| 目的 | コマンド |
| --- | --- |
| 既存 Markdown（埋め込み `jiku` 含む）を取り込む | `bun x jiku import docs/order-spec.md -o specs/ORDER.jiku` |
| 0 トークン検証（モデル検査・判定表・`code://`） | `bun x jiku lint --check-code-refs specs/` |
| ビジュアル差分 HTML を出力（オフライン完結） | `bun x jiku diff --git main..HEAD --format html -o diff.html specs/` |
| PR 本文向けの振る舞い差分 Markdown | `bun x jiku diff --git main..HEAD --format markdown specs/` |
| OpenAPI / SQL DDL との契約ドリフト検知 | `bun x jiku drift --openapi openapi.json specs/` |

### 既存フォーマットとの役割分担

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-formats-mobile.png">
  <img src="assets/readme-formats.png" width="736" alt="形式ごとの再提出ルール">
</picture>

| 形式 | 得意な領域 | 仕様管理での弱点 | Jiku との連携 |
| --- | --- | --- | --- |
| **Markdown** ([CommonMark](https://spec.commonmark.org/0.31.2/)) | 背景・経緯・意思決定 | 矛盾・網羅漏れを機械検証不可 | `markdown` ブロック同居・`jiku import` で取込 |
| **OpenAPI / SQL** | API・DB の実装契約 | 状態遷移・判定表・権限を横断表現しにくい | 双方向 import/export ＋ `jiku drift` |
| **JSON / YAML / TOML** ([JSON](https://www.rfc-editor.org/rfc/rfc8259) / [YAML](https://yaml.org/spec/1.2.2/) / [TOML](https://toml.io/en/v1.1.0)) | 設定・機械間交換 | インデント衝突・コメント不可・差分が荒れる | Layer 2 で JSON Schema 準拠 JSON へ無損失変換 |
| **Jiku** ([ブロック仕様](spec/blocks.jp.md)) | 背景＋検証可能な業務ルール | 汎用プログラミング言語ではない | 既存形式と人間・CI をつなぐ仕様 IR |

[Jiku 原稿](examples/readme-tables.jiku)

## インストール

```sh
bun add github:Accel-Hack/jiku
```

特定コミット固定は `github:Accel-Hack/jiku#<commit-sha>` を指定します。

## 30 秒で試す：0 トークン検証・テストオラクル・対話型 HTML

[verify-quickstart.jiku](examples/verify-quickstart.jiku) は背景・判定表・多軸状態遷移（禁止状態 `[invariant]` 付き）・受入基準を 1 ファイルにまとめた作例です（`requires.axes.payment = [captured]` を外すと未決済出荷の最短反例を即検出します）。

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

## パッケージ入口と主な API

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-packages-mobile.png">
  <img src="assets/readme-packages.png" width="736" alt="用途別のパッケージ入口">
</picture>

| 用途 | 入口 / ツール | 主な API・仕様 |
| --- | --- | --- |
| 構文解析・整形・AST 差分 | `@jiku-lang/jiku/core`, `native/jiku-core` | `parseJikuCore`, `formatJikuCore`, `diffJikuAst`（[構文仕様](spec/grammar.jp.md)・[適合データ](spec/conformance/)） |
| 検証・書き戻し・3-Way マージ | `@jiku-lang/jiku/spec-blocks`, `@jiku-lang/jiku/merge` | `validateSpecJiku`, `formatSpecJiku`（[JSON Schema](spec/document.schema.json)） |
| ロジック検証・行動差分・テストオラクル | `@jiku-lang/jiku/logic`, `@jiku-lang/jiku/tools/oracle-runner` | `analyzeStateMachine`, `detectDecisionTableConflicts`, `diffSpecBehavior`, `extractSpecTestOracle` |
| Markdown / OpenAPI / SQL / Code 連携 | `@jiku-lang/jiku/importers`, `exporters`, `tools/drift`, `tools/code-refs` | 双方向変換・埋め込み `jiku` 抽出・契約ドリフト・行範囲検証 |
| 対話型 HTML・ビジュアル差分描画 | `@jiku-lang/jiku/renderer`, `@jiku-lang/jiku/diff-report` | `DocumentView`, `SpecVisualDiffView`, `buildSpecDiffHtml` |
| CLI・LSP・エディタ | `jiku` CLI（`lint`/`fmt`/`diff`/`tbd`/`import`/`export`/`drift`/`build`/`lsp`） | [ツール連携仕様](spec/tooling.jp.md)・[ネイティブ lint](native/README.jp.md)・[VS Code / Neovim](editors/README.jp.md) |

[Jiku 原稿](examples/readme-tables.jiku)

## 開発

開発規約・ドキュメント記述規則は [AGENTS.md](AGENTS.md)、実装の層構成は [ARCHITECTURE.jp.md](ARCHITECTURE.jp.md)、4 層の規範は [spec/layers.jp.md](spec/layers.jp.md)、PR レビューは [docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md) を参照してください。

```sh
bun run typecheck
bun run test
```
