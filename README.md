<a href="examples/hello-jiku.jiku">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/adoption-mobile.png">
    <img src="assets/adoption.png" width="1000" alt="Jiku、導入してる？ してる → 最高。まだ → 導入してください。導入した → 最高。">
  </picture>
</a>

# Jiku

文章も、判定表も、状態遷移も、ひとつの `.jiku` ファイルに書けます。Git で原稿をレビューし、そのまま図表つきの HTML として読める仕様書フォーマットです。

[言語仕様](spec/grammar.md) ・ [ブロックの書き方](spec/blocks.md) ・ [作例集](examples/spec-catalog/README.md)

## Jiku、導入してる？

**してる → 最高。**　**まだ → 導入してください。**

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

ブロックの ID は見出しを変えたり並べ替えたりしても参照に使えます。各ブロックの記述例は [38 種の作例](examples/authoring-catalog.jiku)、変換と互換性の規則は [Layer 2 変換仕様](spec/lowering.md) と [適合性・運用仕様](spec/governance.md) を参照してください。

| やりたいこと | パッケージの入口 |
| --- | --- |
| 構文を解析し、整形や変更箇所の比較をする | `@jiku-lang/jiku/core` の `parseJikuCore`、`formatJikuCore`、`diffJikuAst`。[構文と EBNF](spec/grammar.md)・[適合テストデータ](spec/conformance/) |
| 仕様ページを検証し、原稿に戻す | `@jiku-lang/jiku/spec-blocks` の `validateSpecJiku`、`formatSpecJiku`（静的 [JSON Schema](spec/document.schema.json)）。共通の祖先を持つ 2 つの版のマージには `@jiku-lang/jiku/merge` |
| React で仕様ページを表示する | `@jiku-lang/jiku/renderer` の `DocumentView` にページと画像・リンクの解決関数を渡す |
| ファイルを一括で検査・整形・変換する | `@jiku-lang/jiku/tools/lint` の `lintSpecs`、同じ `tools/` 配下の `fmt` の `formatSpecs` と `convert` の `convertSpec`。単体で実行できる [ネイティブ lint](native/README.md) も利用可能 |

## 開発

リポジトリのルートで依存をインストールしたあと、型検査とテストを実行します。

```sh
bun run typecheck
bun run test
```
