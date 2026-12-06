<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="170">
  </picture>
</p>

<p align="center">Jiku は、文章・判定表・状態遷移をテキストで書ける仕様書フォーマットです。<br>
ひとつの <code>.jiku</code> ファイルから、図表を含む HTML を生成できます。</p>

<p align="center">
  <a href="spec/grammar.md">言語仕様</a> ·
  <a href="spec/blocks.md">ブロックの書き方</a> ·
  <a href="spec/lowering.md">Layer 2 変換仕様</a> ·
  <a href="spec/governance.md">適合性・運用仕様</a> ·
  <a href="examples/spec-catalog/README.md">作例集</a>
</p>

<a href="examples/invitations.jiku">
  <picture>
    <source media="(max-width: 640px)" srcset="assets/invitation-preview-mobile.png">
    <img src="assets/invitation-preview.png" width="936" alt="メンバー招待の作例の原稿と生成した状態遷移図。招待中から、宛先本人が承諾すると参加済みに、有効期限を過ぎると期限切れに移る。">
  </picture>
</a>

## 作例をブラウザーで読む

リポジトリを取得し、Bun 1.4.3 でメンバー招待の仕様書を HTML に変換します。

```sh
git clone https://github.com/Accel-Hack/jiku.git
cd jiku
bun install --frozen-lockfile
bun run render:spec examples/invitations.jiku invitations.html --show-source
```

`invitations.html` をブラウザーで開くと、判定表や状態遷移図と、そのもとになった原稿をオフラインで読めます。ほかの書き方は [38 種のブロックを使った原稿](examples/authoring-catalog.jiku) と [経費精算の仕様書カタログ](examples/spec-catalog/README.md) で見比べられます。

## Bun から仕様書を扱う

```sh
bun add github:Accel-Hack/jiku
```

特定の版を使うには、依存先を `github:Accel-Hack/jiku#<commit-sha>` で指定します。

1 ファイルが 1 ページに対応し、各ブロックには ID が付きます。見出しを変えたりブロックを並べ替えたりしても、同じ ID で参照できます。

```ts
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";

const page = parseSpecJiku(`[spec INV] "メンバー招待"
version = 1

[[markdown #expiry]] "有効期限"
body = "招待リンクは発行から7日間有効です。"
`);

console.log(page.blocks[0]?.id); // expiry
```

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
