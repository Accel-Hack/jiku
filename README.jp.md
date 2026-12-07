[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="170">
  </picture>
</p>

<p align="center">Jiku は、文章・判定表・状態遷移をテキストで書ける仕様書フォーマットです。<br>
ひとつの <code>.jiku</code> ファイルから、図表を含む HTML を生成できます。</p>

<p align="center">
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

<p align="center">
  <a href="examples/hello-jiku.jiku">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/adoption-dark.svg">
      <img src="assets/adoption.svg" width="312" alt="Jiku、導入してる？ してる → 最高。まだ → 導入してください。導入した → 最高。">
    </picture>
  </a>
</p>

## なぜ Jiku を作ったのか

仕様を変えたとき、レビューで知りたいのは「これから何ができるようになるのか」です。たとえば、経費申請を差し戻したあと、申請者が修正して再提出できるようにするとします。Jiku の状態遷移ブロックなら、変更はこの1行です。

```diff
+ "差し戻し" -> "申請中" : "申請者が修正して再提出"
```

書く人は「どこから、どこへ、何をきっかけに」を1行に記録します。レビューする人は Git でその行を読み、業務の流れを確認したい人は同じ原稿から生成した状態遷移図で矢印をたどれます。この例の前後の状態や承認条件も、ひとつのページに書いてあります。[経費申請の作例](examples/spec-catalog/WF-001.jiku)

- **理由とルールを一緒に読む。** 背景や例外の理由は Markdown の文章で、条件ごとの結果は判定表で、操作による状態の変化は矢印で書きます。読み手は同じページで「なぜ」と「どう動くか」を行き来できます。
- **編集を重ねても同じ項目を追える。** ブロックには見出しとは別に `#states` のような ID を付けます。見出しを直したり掲載順を変えたりしても、同じ ID を指すリンクは保たれ、差分ツールは改題や移動を識別できます。
- **下書きからレビューに渡せる。** 人や AI が原稿を編集し、未決の値には `? "再提出の期限を確認"` のように理由を添えられます。フォーマッターで書式を揃え、同じプロジェクトの原稿をまとめて lint にかけると、未決の値や参照先の誤りをレビュー前に見つけられます。[言語仕様](spec/grammar.jp.md)・[参照と未決値の扱い](spec/lowering.jp.md)

### JSON・Markdown・YAML・TOML との使い分け

「差し戻しから再提出できる」という同じ仕様も、誰がどう使うかで書きやすい形は変わります。

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-formats-mobile.png">
  <img src="assets/readme-formats.png" width="736" alt="形式ごとの再提出ルール">
</picture>

<details>
<summary>各形式の記述例・用途・仕様リンク</summary>

- **JSON**<br>
  `{"from":"差し戻し","to":"申請中","event":"再提出"}` のようなオブジェクトを配列に加える。キーの意味はアプリのスキーマで定める。API や別のツールに、決めた構造でデータを渡す。[JSON 仕様](https://www.rfc-editor.org/rfc/rfc8259)
- **Markdown**<br>
  「申請者は、差し戻された申請を修正して再提出できる」と書き、その下に理由や例を続ける。背景や判断の経緯を文章の流れで読んでもらう。[CommonMark 仕様](https://spec.commonmark.org/0.31.2/)
- **YAML**<br>
  遷移のリストに項目を足し、`from`、`to`、`event` をインデントでひとまとまりにする。CI の定義など、受け取るツールが定めた構造を人が編集する。[YAML 仕様](https://yaml.org/spec/1.2.2/)
- **TOML**<br>
  `[[transitions]]` で遷移を1件追加し、その下に `from`、`to`、`event` をキーと値で並べる。アプリや開発ツールの設定を項目ごとに整理する。[TOML 仕様](https://toml.io/en/v1.1.0)
- **Jiku**<br>
  状態遷移ブロックに上の矢印を1行加える。遷移元・遷移先・イベントの意味はブロックの仕様で決まっている。業務ルールを Git でレビューし、同じ原稿を図表として共有する。[ブロック仕様](spec/blocks.jp.md)

</details>

[Jiku 原稿](examples/readme-tables.jiku)

## インストール

```sh
bun add github:Accel-Hack/jiku
```

特定の版を使うには `github:Accel-Hack/jiku#<commit-sha>` を指定します。

## この図を手元で描く

冒頭の図は [hello-jiku.jiku](examples/hello-jiku.jiku) から生成しました。矢印の先やセリフを変えると、そのまま図に反映されます。

```jiku
[spec HELLO] "Jiku、導入してる？"
version = 1

[[diagram #adoption]] "Jiku 導入フロー"
source = """mermaid
flowchart TD
  ask{"Jiku、導入してる？"}
  ask -->|してる| great["最高。"]
  ask -->|まだ| install["導入してください。"]
  install -->|導入した| great
"""
```

Bun 1.4.3 で次のコマンドを実行し、生成された `hello-jiku.html` をブラウザーで開いてください。原稿も一緒に表示され、オフラインで読めます。

```sh
git clone https://github.com/Accel-Hack/jiku.git
cd jiku
bun install --frozen-lockfile
bun run render:spec examples/hello-jiku.jiku hello-jiku.html --show-source
```

## コードから読む

```ts
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";

const source = await Bun.file("examples/hello-jiku.jiku").text();
const page = parseSpecJiku(source);
console.log(page.blocks[0]?.id); // adoption
```

ブロックの ID は見出しを変えたり並べ替えたりしても参照に使えます。各ブロックの記述例は [39 種の作例](examples/authoring-catalog.jiku)、変換と互換性の規則は [Layer 2 変換仕様](spec/lowering.jp.md) と [適合性・運用仕様](spec/governance.jp.md) を参照してください。

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-packages-mobile.png">
  <img src="assets/readme-packages.png" width="736" alt="用途別のパッケージ入口">
</picture>

<details>
<summary>パッケージ名・API・設定例</summary>

- **構文を解析し、整形や変更箇所の比較をする**<br>
  `@jiku-lang/jiku/core` の `parseJikuCore`、`formatJikuCore`、`diffJikuAst`。[構文と EBNF](spec/grammar.jp.md)・[適合テストデータ](spec/conformance/)
- **仕様ページを検証し、原稿に戻す**<br>
  `@jiku-lang/jiku/spec-blocks` の `validateSpecJiku`、`formatSpecJiku`（静的 [JSON Schema](spec/document.schema.json)）。共通の祖先を持つ 2 つの版のマージには `@jiku-lang/jiku/merge`
- **React で仕様ページを表示する**<br>
  `@jiku-lang/jiku/renderer` の `DocumentView` にページと画像・リンクの解決関数を渡す
- **ファイルを一括で検査・整形・変換する**<br>
  `@jiku-lang/jiku/tools/lint` の `lintSpecs`、同じ `tools/` 配下の `fmt` の `formatSpecs` と `convert` の `convertSpec`。単体で実行できる [ネイティブ lint](native/README.jp.md) も利用可能
- **エディタで診断と整形を使う**<br>
  `bun run lsp` を言語サーバーとして起動する（標準入出力で通信）。入力中に診断を表示し、要求に応じてページ全体を整形する。VS Code と Neovim の設定は [editors/](editors/README.jp.md)

</details>

[Jiku 原稿](examples/readme-tables.jiku)

## 開発

リポジトリのルートで依存をインストールしたあと、型検査とテストを実行します。参照実装の層と依存の規則は [ARCHITECTURE.jp.md](ARCHITECTURE.jp.md)、4 層の規範は [spec/layers.jp.md](spec/layers.jp.md)、PR レビュー時の実践ガイドは [docs/layer-review-guide.jp.md](docs/layer-review-guide.jp.md) にあります。

```sh
bun run typecheck
bun run test
```
