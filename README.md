# Jiku（軸）

<img src="assets/jiku-logo.svg" alt="jiku" width="230">

Jiku は仕様書をテキストで書き、ブロック ID を使って変更箇所を追跡できるファイル形式です。1 個の `.jiku` ファイルが 1 ページに対応します。

## Bun プロジェクトへの導入

```sh
bun add "github:Accel-Hack/jiku#<commit-sha>"
```

`<commit-sha>` には利用する版のコミット SHA を指定します。

## 言語コア

`@jiku-lang/jiku/core` は字句解析、AST への変換、正規形への整形、2 つの AST の差分を提供します。TypeScript を扱える Bun またはバンドラーで利用できます。

```ts
import { formatJikuCore, parseJikuCore } from "@jiku-lang/jiku/core";

const source = '[spec HELLO] "Hello"\nversion = 1\n';
const { ast, diagnostics } = parseJikuCore(source);
if (diagnostics.length === 0) console.log(formatJikuCore(ast));
```

[構文と EBNF](spec/grammar.md) · [言語非依存の適合テストデータ](spec/conformance/)

## 仕様ページ

`@jiku-lang/jiku/spec-blocks` の `parseSpecJiku` と `formatSpecJiku` は原稿と検証済みの仕様ページを相互変換します。`validateSpecJiku` は診断位置と未決項目を返します。`@jiku-lang/jiku/merge` は共通の祖先を持つ 2 つの版をマージします。

[ブロックの書き方と診断](spec/blocks.md) · [38 種の作例](examples/authoring-catalog.jiku) · [経費精算の仕様書カタログ](examples/spec-catalog/README.md)

## HTML 出力

```sh
bun run render:spec examples/jiku-showcase.jiku showcase.html --show-source
```

生成した HTML はブラウザーで直接開けます。React アプリに組み込むときは `@jiku-lang/jiku/renderer` の `DocumentView` に仕様ページと画像・リンクの解決関数を渡します。

## オフラインツール

複数ファイルの診断には [ネイティブ lint](native/README.md) を使えます。Bun や Node 向けのバンドラーでは `@jiku-lang/jiku/tools/lint` の `lintSpecs`、`tools/fmt` の `formatSpecs`、`tools/convert` の `convertSpec` を利用できます。

## 開発

```sh
bun install --frozen-lockfile
bun run typecheck
bun run test
```
