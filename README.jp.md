[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="170">
  </picture>
</p>

<p align="center"><strong>Jiku — AI時代の仕様検証言語</strong></p>

# 何が変わるのか。何が壊れるのか。

AI が変更した仕様をレビューするとき、どの顧客の扱いが変わるか、禁止した操作が可能にならないかを確認できます。いつもの Markdown に業務ルールを一つ書くだけで始められます。

**AIが書き、機械が検証し、人が決める。**

<p align="center">
  <a href="https://jiku-lang.com">公式ドキュメント & Playground</a> ·
  <a href="spec/grammar.jp.md">言語仕様</a> ·
  <a href="spec/layers.jp.md">レイヤー設計</a> ·
  <a href="spec/blocks.jp.md">標準 6 ブロック</a> ·
  <a href="spec/lowering.jp.md">変換・lint 仕様</a> ·
  <a href="spec/semantics.jp.md">形式意味論・証明書</a> ·
  <a href="spec/references.jp.md">参照と名前解決</a> ·
  <a href="spec/tooling.jp.md">ツール連携仕様</a> ·
  <a href="spec/governance.jp.md">適合性・運用仕様</a> ·
  <a href="docs/ci-integration.jp.md">CI & GitHub Action</a> ·
  <a href="native/README.jp.md">純 Rust & WASM</a>
</p>

## 送料の変更をレビューする

[承認済み](examples/review/approved/shipping.md)の送料無料条件を 50 ドルから [提案中](examples/review/proposed/shipping.md)の 60 ドルへ変更。無料会員の注文に送料が発生します。

| 顧客 | 注文額 | 変更前 | 変更後 |
| --- | --- | --- | --- |
| 無料会員 | $55 | 無料 | **$5** |
| 有料会員 | $55 | 無料 | 無料 |

[変更前後を貼り付けて比較](https://jiku-lang.com/playground/?compare=shipping) · [AI と編集する](docs/ai-agents.jp.md) · [PR に導入する](docs/ci-integration.jp.md)

リポジトリを取得したら、Bun で次を実行できます。差分には結果が変わった代表例が出ます。

```sh
bun install --frozen-lockfile
bun src/cli.ts diff examples/review/approved/shipping.md examples/review/proposed/shipping.md --format markdown
```

| 原則 | レビューで確かめること | 仕組み |
| --- | --- | --- |
| **AI-Native** | AI の提案を追跡できるか | Markdown 埋め込み、固定 ID、1 事実 1 行、正規形 |
| **Verifiable** | 禁止した操作に到達できるか | LLM を使わない状態探索、判定表の衝突・網羅性検査 |
| **Reviewable** | 誰の結果がどう変わるか | 変更前後の具体例、権限差分、反例の手順 |
| **Executable** | 既存の実装も期待値を満たすか | テストケースの出力と接続した関数の照合 |

検査対象は形式化したルールです。Markdown の説明文や未接続のコードは対象外です。探索上限や比較不能の表示を確認し、業務上の意図は人が承認します。

### 変更レビューの読み方

`jiku demo --locale ja` で送料変更と未決済出荷の反例を試せます。Rust・Node.js・Bun の `jiku diff --format json` と GitHub Action で判定を確認できます。

| `review.impact` | 確認すること |
| --- | --- |
| `breaking` | 未カバー化、権限剥奪、新たな違反、API の経路・応答削除、引数の必須化など |
| `impact` | 結果や定義の変更。意図どおりか確認 |
| `incomplete` | 入力不正、条件列変更、未決値、探索打ち切り |
| `unchanged` | 検査対象に変更を検出せず |

`review.complete` は破壊的変更と未検証範囲が併存する場合も確認します。Action で `fail-on-breaking` と `require-comparable` を個別に有効化できます。API の全スキーマ互換性は保証しません。

## 標準 6 ブロック + プラグインパック構成

| パック | ブロック種別 | Jiku の機械検証・差分機能 |
| --- | --- | --- |
| **`core`**（振る舞い 4 種） | `state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria` | BFS モデル検査（`set_flags`・`sync`・`[invariant]`・デッドロック）、区間判定表の衝突/網羅検査（`<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b`）、権限マトリクス差分、受入ケースのクロス実行 |
| **`contracts`**（契約 2 種） | `api_operation`, `data_model` | パス変数整合、JSON Schema `example` 検証、PK/FK/索引整合、OpenAPI / SQL DDL の双方向変換＆ドリフト検知 |
| **拡張機構** | `x-<org>.<name>` / `JikuBlockPack` | コアを肥大化させずに `@jiku-lang/jiku/plugin` で製品固有ブロック群を外部パック化 |

[既存の表を `x-chart` でグラフにする](docs/charts.jp.md) · [1つの表から3種類のグラフを描く例](examples/charts.jiku)

## 1 コマンドで試す

`git clone` 不要で、手元の環境に合わせて 1 コマンドから試せます。

| 導入経路 | 必要環境 | 1 コマンド実行例 |
| --- | --- | --- |
| **純 Rust ネイティブ CLI** | Linux / macOS（Node・Bun・Rust 不要） | `curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh \| sh` |
| **[npm](https://www.npmjs.com/package/@jiku-lang/jiku)** | Node.js 22+ | `npm install -D @jiku-lang/jiku && npx jiku --version` |
| **VS Code** | VS Code 1.75+ (`code`) | `curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-vscode.vsix -o /tmp/jiku-vscode.vsix && code --install-extension /tmp/jiku-vscode.vsix` |
| **GitHub Action（PR 差分）** | GitHub Actions | `uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2` |
| **ブラウザ Playground** | ブラウザのみ（WASM 駆動） | [jiku-lang.com](https://jiku-lang.com) |

> Windows 向けバイナリ（`jiku-x86_64-pc-windows-msvc.zip`）・単体 `jiku_wasm.wasm`・`SHA256SUMS.txt` も [GitHub Releases](https://github.com/Accel-Hack/jiku/releases/latest) から取得できます。

### よく使うコマンド（Node.js 22+ / Bun）

| 目的 | コマンド |
| --- | --- |
| `.jiku` および Markdown 埋め込み仕様を検証 | `jiku lint docs/order-spec.md specs/` |
| 形式検証と SHA-256 検証証明書を発行 | `jiku verify --certificate cert.json specs/` |
| CLI 出力言語を切り替え（既定 `en` / `ja`） | `jiku lint --locale ja specs/` |
| Zero-React ビジュアル差分 HTML を出力 | `jiku diff --git main..HEAD --format html -o diff.html specs/` |
| GitHub Action で PR 行動差分を自動コメント | `uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2` |
| OpenAPI / SQL DDL との契約ドリフト検知 | `jiku drift --openapi openapi.json specs/` |
| 決定論的 JSON テストオラクルを出力 | `jiku export-cases specs/order.jiku` |

## 禁止状態への反例とテストケース

[verify-quickstart.jiku](examples/verify-quickstart.jiku) は判定表・多軸状態遷移（禁止状態 `[invariant]` 付き）・受入基準を 1 ファイルにまとめた作例です（`requires.axes.payment = [captured]` を外すと未決済出荷の最短反例を即検出します）。

```jiku
[spec VERIFY-QUICKSTART] "注文と送料の検証可能な仕様"
version = 1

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

`jiku` を 1 コマンドで入れた直後に、`.jiku` と Markdown 埋め込み仕様（[order-spec.md](examples/order-spec.md)）の検証を実行できます。

```sh
curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
jiku lint --locale ja examples/verify-quickstart.jiku examples/order-spec.md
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
      shipping: (input) =>
        input["会員区分"] === "有料" || input["注文金額"] === "5000円以上" ? ["無料"] : ["550円"],
    },
  }),
);
```

全 6 種の標準ブロックと `x-` 拡張の作例は [jiku-showcase.jiku](examples/jiku-showcase.jiku)、相互参照カタログは [API-001.jiku](examples/spec-catalog/API-001.jiku)、Markdown 埋め込み例は [order-spec.md](examples/order-spec.md)、変換と互換性の規則は [Layer 2 変換仕様](spec/lowering.jp.md) と [適合性・運用仕様](spec/governance.jp.md) を参照してください。

## パッケージ入口と主な API

| 用途 | 入口 / ツール | 主な API・仕様 |
| --- | --- | --- |
| 構文解析・整形・AST 差分・Markdown 抽出 | `@jiku-lang/jiku/core`, `native/jiku-core` | `parseJikuCore`, `formatJikuCore`, `diffJikuAst`, `extractEmbeddedJiku`（[構文仕様](spec/grammar.jp.md)・[適合データ](spec/conformance/)） |
| 検証・書き戻し・3-Way マージ・パック | `@jiku-lang/jiku`, `@jiku-lang/jiku/merge`, `@jiku-lang/jiku/plugin` | `validateSpecJiku`, `formatSpecJiku`, `createPackRegistry`（[JSON Schema](spec/document.schema.json)） |
| 形式検証・行動差分・テストオラクル・証明書 | `@jiku-lang/jiku/logic`, `@jiku-lang/jiku/oracle` | `analyzeStateMachineSymbolic`, `verifyCrossBlock`, `suggestSpecRepairs`, `verifySpecCertificate`, `extractSpecTestOracle`（[形式意味論](spec/semantics.jp.md)） |
| 純 Rust エンジン & WASM | `native/jiku-engine`, `native/jiku-wasm` | QuickJS 不使用の検証・BFS/ROBDD モデル検査・記号判定表ソルバー・SHA-256 証明書・SVG・C-ABI WASM（[ネイティブ版 README](native/README.jp.md)） |
| Zero-React ビジュアル差分・SVG | `@jiku-lang/jiku/visual`, `@jiku-lang/jiku/diff-report` | `renderStateMachineSvg`, `renderDecisionTableSvg`, `renderVisualDiffHtml` |
| CLI・i18n・LSP・GitHub Action | `jiku` CLI（`--locale en\|ja`）, `.github/actions/jiku-diff` | [ツール連携仕様](spec/tooling.jp.md)・[CI 連携ガイド](docs/ci-integration.jp.md)・[VS Code / Neovim](editors/README.jp.md) |
| AI エージェント & MCP | `jiku mcp`, `skills/jiku-spec-verification/SKILL.md` | ゼロ依存 stdio MCP（6 ツール: `jiku_verify` 含む）＆ 公式ポータブルスキル（[AI エージェントガイド](docs/ai-agents.jp.md)） |

## 開発

開発規約・ドキュメント記述規則は [AGENTS.md](AGENTS.md)、実装の層構成は [ARCHITECTURE.jp.md](ARCHITECTURE.jp.md)、4 層の規範は [spec/layers.jp.md](spec/layers.jp.md)、PR レビューは [docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md) を参照してください。

```sh
bun run typecheck
bun run build
bun run test
cargo test --workspace --manifest-path native/Cargo.toml
```
