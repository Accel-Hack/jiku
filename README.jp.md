[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="170">
  </picture>
</p>

<p align="center"><strong>Jiku v2.0</strong> — <strong>Markdown 埋め込み（<code>```jiku</code>）</strong>と独立 <code>.jiku</code> の双方を第一級に扱う、検証可能な仕様 DSL &amp; ビジュアル行動差分エンジン。Zero React・Node.js 22+ / Bun / 純 Rust &amp; WASM 対応。</p>

<p align="center">
  <a href="https://jiku-lang.com">公式ドキュメント & Playground</a> ·
  <a href="spec/grammar.jp.md">言語仕様</a> ·
  <a href="spec/layers.jp.md">レイヤー設計</a> ·
  <a href="spec/blocks.jp.md">標準 6 ブロック</a> ·
  <a href="spec/lowering.jp.md">変換・lint 仕様</a> ·
  <a href="spec/references.jp.md">参照と名前解決</a> ·
  <a href="spec/tooling.jp.md">ツール連携仕様</a> ·
  <a href="spec/governance.jp.md">適合性・運用仕様</a> ·
  <a href="docs/ci-integration.jp.md">CI & GitHub Action</a> ·
  <a href="native/README.jp.md">純 Rust & WASM</a>
</p>

## 全体像

背景説明はいつもの Markdown のまま。自然言語だけでは見落としやすい業務ルール（状態遷移・判定表・権限・受入基準・API・DB）だけを **` ```jiku `** フェンスまたは独立 `.jiku` で記述し、**0 トークンの決定論的検証**・**PR 行動差分**・**Zero-React SVG/HTML ビジュアル差分**を自動生成します。

```mermaid
flowchart LR
  IN1["Markdown 仕様書<br/>(```jiku フェンス埋込)"] --> IR
  IN2["独立 .jiku ファイル<br/>(標準6ブロック + x- パック)"] --> IR
  IN3["OpenAPI / SQL DDL"] --> IR
  IR["Jiku v2 エンジン<br/>TS (Node 22+/Bun) · 純 Rust · WASM"]
  IR --> OUT1["0-Token 検証<br/>BFSモデル検査・区間判定・ドリフト"]
  IR --> OUT2["PR 行動差分<br/>GitHub Action + Zero-React SVG/HTML"]
  IR --> OUT3["テストオラクル出力<br/>決定論的 JSON テストケース"]
```

## 標準 6 ブロック + プラグインパック構成

| パック | ブロック種別 | Jiku の機械検証・差分機能 |
| --- | --- | --- |
| **`core`**（振る舞い 4 種） | `state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria` | BFS モデル検査（`set_flags`・`sync`・`[invariant]`・デッドロック）、区間判定表の衝突/網羅検査（`<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b`）、権限マトリクス差分、受入ケースのクロス実行 |
| **`contracts`**（契約 2 種） | `api_operation`, `data_model` | パス変数整合、JSON Schema `example` 検証、PK/FK/索引整合、OpenAPI / SQL DDL の双方向変換＆ドリフト検知 |
| **拡張機構** | `x-<org>.<name>` / `JikuBlockPack` | コアを肥大化させずに `@jiku-lang/jiku/plugin` で製品固有ブロック群を外部パック化 |

## 1 コマンドで試す

`git clone` 不要で、手元の環境に合わせて 1 コマンドから試せます。

| 導入経路 | 必要環境 | 1 コマンド実行例 |
| --- | --- | --- |
| **純 Rust ネイティブ CLI** | Linux / macOS（Node・Bun・Rust 不要） | `curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh \| sh` |
| **Node.js 22+（Release tarball）** | Node.js 22+（`curl` + `npm`・npm 12 対応） | `curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-lang-jiku.tgz -o /tmp/jiku.tgz && npm install -D /tmp/jiku.tgz && npx jiku lint docs/order-spec.md` |
| **npm / Bun** | Node.js 22+ または Bun 1.4+ | `npm install -D @jiku-lang/jiku`（または `npx --yes @jiku-lang/jiku@2 lint docs/`） |
| **GitHub Action（PR 差分）** | GitHub Actions | `uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2` |
| **ブラウザ Playground** | ブラウザのみ（WASM 駆動） | [jiku-lang.com](https://jiku-lang.com) |

> Windows 向けバイナリ（`jiku-x86_64-pc-windows-msvc.zip`）・単体 `jiku_wasm.wasm`・`SHA256SUMS.txt` も [GitHub Releases](https://github.com/Accel-Hack/jiku/releases/latest) から取得できます。

### よく使うコマンド（Node.js 22+ / Bun / 純 Rust）

| 目的 | コマンド |
| --- | --- |
| `.jiku` および Markdown 埋め込み仕様を検証 | `jiku lint docs/order-spec.md specs/` |
| CLI 出力言語を切り替え（既定 `en` / `ja`） | `jiku lint --locale ja specs/` |
| Zero-React ビジュアル差分 HTML を出力 | `jiku diff --git main..HEAD --format html -o diff.html specs/` |
| GitHub Action で PR 行動差分を自動コメント | `uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2` |
| OpenAPI / SQL DDL との契約ドリフト検知 | `jiku drift --openapi openapi.json specs/` |
| 決定論的 JSON テストオラクルを出力 | `jiku export-cases specs/order.jiku` |

## 30 秒で試す：0 トークン検証・テストオラクル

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
| ロジック検証・行動差分・テストオラクル | `@jiku-lang/jiku/logic`, `@jiku-lang/jiku/oracle` | `analyzeStateMachine`, `detectDecisionTableConflicts`, `diffSpecBehavior`, `extractSpecTestOracle` |
| 純 Rust エンジン & WASM | `native/jiku-engine`, `native/jiku-wasm` | QuickJS 不使用の検証・BFS モデル検査・区間判定・SVG・C-ABI WASM（[ネイティブ版 README](native/README.jp.md)） |
| Zero-React ビジュアル差分・SVG | `@jiku-lang/jiku/visual`, `@jiku-lang/jiku/diff-report` | `renderStateMachineSvg`, `renderDecisionTableSvg`, `renderVisualDiffHtml` |
| CLI・i18n・LSP・GitHub Action | `jiku` CLI（`--locale en\|ja`）, `.github/actions/jiku-diff` | [ツール連携仕様](spec/tooling.jp.md)・[CI 連携ガイド](docs/ci-integration.jp.md)・[VS Code / Neovim](editors/README.jp.md) |
| AI エージェント & MCP | `jiku mcp`, `skills/jiku-spec-verification/SKILL.md` | ゼロ依存 stdio MCP（5 ツール）＆ 公式ポータブルスキル（[AI エージェントガイド](docs/ai-agents.jp.md)） |

## 開発

開発規約・ドキュメント記述規則は [AGENTS.md](AGENTS.md)、実装の層構成は [ARCHITECTURE.jp.md](ARCHITECTURE.jp.md)、4 層の規範は [spec/layers.jp.md](spec/layers.jp.md)、PR レビューは [docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md) を参照してください。

```sh
bun run typecheck
bun run build
bun run test
cargo test --workspace --manifest-path native/Cargo.toml
```
