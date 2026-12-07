# Jiku のエディタ連携

[English](README.en.md) · [日本語](README.jp.md)

どちらの連携も、jiku の言語サーバー（`src/tools/lsp.ts`、[tooling 第 7 節](../spec/tooling.jp.md#7-エディタと-lsp)）を Bun で起動します。入力中の診断と、ページ全体の整形が使えます。`PATH` に Bun が必要です。

サーバーは、編集中のページと同じディレクトリにある保存済みの `.jiku` ファイルをまとめて検査します。そのため、隣のページへの参照も確かめられます。

## VS Code

`editors/vscode` は依存もビルドも不要な拡張機能です。

1. このリポジトリから入れます。`editors/vscode` を `~/.vscode/extensions/jiku-vscode` にコピーするかリンクを張り、VS Code を再読み込みします。
2. `node_modules` に `@jiku-lang/jiku` があるフォルダ、または jiku リポジトリそのものを開くと、拡張機能がそこからサーバーを見つけます。それ以外のフォルダでは、ユーザー設定の `jiku.server.path` にサーバーのスクリプトを指定します。

| 設定 | 既定値 | 意味 |
| --- | --- | --- |
| `jiku.server.path` | 空（ワークスペースから探す） | `src/tools/lsp.ts` のパス |
| `jiku.server.runtime` | `bun` | スクリプトを実行するコマンド |

どちらの設定も、ユーザー（マシン）設定でだけ指定でき、ワークスペースでは指定できません。また、[制限モード](https://code.visualstudio.com/docs/editor/workspace-trust)では拡張機能は動きません。ワークスペースに入っているサーバーを実行するので、信頼していないフォルダに実行するコードを選ばせないためです。

## Neovim

`editors/neovim` は Neovim（0.9 以降）の組み込み LSP クライアントを使います。プラグインマネージャーは不要です。

```lua
vim.opt.runtimepath:append("/path/to/jiku/editors/neovim")
require("jiku").setup()
-- サーバーを明示する場合:
-- require("jiku").setup({ cmd = { "bun", "/path/to/jiku/src/tools/lsp.ts" } })
```

`cmd` を指定しない場合は、編集中のファイルから上のディレクトリへ `node_modules/@jiku-lang/jiku` または jiku リポジトリを探し、見つかったサーバーを実行します。信頼していないリポジトリのページを開くときは `cmd` を指定してください。整形は `:lua vim.lsp.buf.format()` です。

## テスト

- `bun run test` で `test/editors.test.ts` が実行されます。次の 3 つを確かめます。
  - VS Code 用クライアントと本物のサーバーとのやりとり
  - 拡張機能と、VS Code API の代役とのつながり
  - ヘッドレスの Neovim での Neovim 設定の動作

  CI では Neovim をインストールします。ローカルで `nvim` がないときは、Neovim のテストは飛ばします。
- `bun scripts/vscode-e2e.ts` は、使い捨てのプロファイルで本物の VS Code に拡張機能を入れて確かめます。`VSCODE_PATH` を指定しなければ VS Code を `.work/vscode` にダウンロードします。ダウンロードが大きいため、CI には含めていません。
