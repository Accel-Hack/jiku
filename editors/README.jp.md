# Jiku のエディタ連携

[English](README.en.md) · [日本語](README.jp.md)

どちらの連携も、jiku の言語サーバー（`src/tools/lsp.ts`、[tooling 第 7 節](../spec/tooling.jp.md#7-エディタと-lsp)）を Bun で起動します。入力中の診断・全体整形・補完・ホバー・定義ジャンプ・参照検索・クロスファイルのリネーム・アウトラインに加え、シンタックスハイライトが使えます。`PATH` に Bun が必要です。

サーバーは上位ディレクトリに `jiku.json`（`inputs` による非再帰の明示列挙）があればその入力集合、なければ編集中のページと同じディレクトリにある保存済みの `.jiku` ファイルをまとめて検査します。

## VS Code

`editors/vscode` は依存もビルドも不要な拡張機能です。TextMate シンタックスハイライト（`"""markdown` / `"""html` / `"""mermaid` / `"""sql` / `"""json` / `"""ts` / `"""bash` 埋め込み言語対応）、主要ブロックスニペット、全 LSP 機能、およびサイドバイサイドのライブプレビューコマンド（`Jiku: Open Live Preview` / `jiku.preview`）を含みます。

1. このリポジトリから入れます。`editors/vscode` を `~/.vscode/extensions/jiku-vscode` にコピーするかリンクを張り、VS Code を再読み込みします。
2. `node_modules` に `@jiku-lang/jiku` があるフォルダ、または jiku リポジトリそのものを開くと、拡張機能がそこからサーバーを見つけます。それ以外のフォルダでは、ユーザー設定の `jiku.server.path` にサーバーのスクリプトを指定します。

| 設定 | 既定値 | 意味 |
| --- | --- | --- |
| `jiku.server.path` | 空（ワークスペースから探す） | `src/tools/lsp.ts` のパス |
| `jiku.server.runtime` | `bun` | スクリプトを実行するコマンド |

どちらの設定も、ユーザー（マシン）設定でだけ指定でき、ワークスペースでは指定できません。また、[制限モード](https://code.visualstudio.com/docs/editor/workspace-trust)では拡張機能は動きません。ワークスペースに入っているサーバーを実行するので、信頼していないフォルダに実行するコードを選ばせないためです。

## Neovim

`editors/neovim` は Neovim（0.9 以降）の組み込み LSP クライアントに加え、標準 Vim シンタックスファイル（`syntax/jiku.vim`・`ftdetect/jiku.vim`）と Tree-sitter クエリ（`queries/jiku/highlights.scm`）を含みます。プラグインマネージャーは不要です。

```lua
vim.opt.runtimepath:append("/path/to/jiku/editors/neovim")
require("jiku").setup()
-- サーバーを明示する場合:
-- require("jiku").setup({ cmd = { "bun", "/path/to/jiku/src/tools/lsp.ts" } })
```

`cmd` を指定しない場合は、編集中のファイルから上のディレクトリへ `node_modules/@jiku-lang/jiku` または jiku リポジトリを探し、見つかったサーバーを実行します。信頼していないリポジトリのページを開くときは `cmd` を指定してください。整形は `:lua vim.lsp.buf.format()` です。

## Tree-sitter 文法（Zed / Helix / Neovim / GitHub 向け）

`editors/tree-sitter-jiku` は Layer 1 構文のみを記述した純粋な Tree-sitter 文法定義（`grammar.js`）と、ハイライト（`queries/highlights.scm`）・アウトライン（`queries/outline.scm`）・埋め込み言語注入（`queries/injections.scm`）・コーパステスト（`test/corpus/basics.txt`）を提供します。Layer 3 ブロック名をハードコードしないため、将来のブロック追加や `x-*` 拡張ブロックでも文法更新は不要です。

## テスト

- `bun run test` で `test/editors.test.ts` が実行されます。次の 4 つを確かめます。
  - VS Code 用クライアントと本物のサーバーとのやりとり・プレビュー HTML 生成
  - 拡張機能と VS Code API 代役との接続（診断・整形・補完・ホバー・定義ジャンプ・参照検索・リネーム・アウトライン・ライブプレビュー）
  - TextMate / Tree-sitter / スニペットの構文整合性検証
  - ヘッドレスの Neovim でのシンタックス・LSP 診断・整形動作

  CI では Neovim をインストールします。ローカルで `nvim` がないときは、Neovim のテストは飛ばします。
- `bun scripts/vscode-e2e.ts` は、使い捨てのプロファイルで本物の VS Code に拡張機能を入れて確かめます。`VSCODE_PATH` を指定しなければ VS Code を `.work/vscode` にダウンロードします。ダウンロードが大きいため、CI には含めていません。
