# Jiku（軸）

<img src="assets/jiku-logo.svg" alt="jiku" width="230">

Jiku は仕様書をテキストで書き、ブロック ID を使って変更箇所を追跡できるファイル形式です。1 個の `.jiku` ファイルが 1 ページに対応します。

## 言語コア

`@jiku-lang/jiku/core` は字句解析、AST への変換、正規形への整形、2 つの AST の差分を提供します。TypeScript を扱える Bun またはバンドラーで利用できます。

```ts
import { formatJikuCore, parseJikuCore } from "@jiku-lang/jiku/core";

const source = '[spec HELLO] "Hello"\nversion = 1\n';
const { ast, diagnostics } = parseJikuCore(source);
if (diagnostics.length === 0) console.log(formatJikuCore(ast));
```

[構文と EBNF](spec/grammar.md) · [言語非依存の適合テストデータ](spec/conformance/)

## 開発

```sh
bun install --frozen-lockfile
bun run typecheck
bun run test
```
