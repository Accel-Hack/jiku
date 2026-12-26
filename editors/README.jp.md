# Jiku のエディタ連携

[English](README.en.md) · [日本語](README.jp.md)

VS Code・Neovim・Tree-sitter のいずれでも、単体 `.jiku` ファイルと **Markdown 埋め込み（` ```jiku `）** の両方でシンタックスハイライト・リアルタイム診断・整形・補完・ホバー・定義ジャンプ・参照検索・リネーム・アウトラインが使えます。

| エディタ | ハイライト（`.jiku`） | Markdown 内 ` ```jiku ` | LSP サーバー | ライブプレビュー |
| --- | --- | --- | --- | --- |
| **VS Code** (`editors/vscode`) | TextMate (`source.jiku`) | Injection Grammar (`text.html.markdown`) | 自動検出（`dist/tools/lsp.js` / `src/tools/lsp.ts` / ネイティブ `jiku lsp`） | ✅ `.jiku` / `.md` 対応 |
| **Neovim** (`editors/neovim`) | Vim syntax + Tree-sitter | `queries/markdown/injections.scm` | 組み込み LSP（`.jiku` & ` ```jiku ` を含む `.md`） | — |
| **Zed / Helix 等** (`editors/tree-sitter-jiku`) | Layer 1 Tree-sitter | `queries/markdown-injections.scm` | `jiku lsp` / `bun src/tools/lsp.ts` | — |
| **Chrome** (`editors/chrome`) | GitHub の Code / Blame | — | — | Jiku タブ、PR のプレビューと差分 |

## Chrome · Jiku for GitHub

| 手順 | 操作 |
| --- | --- |
| ビルド | リポジトリ直下で `bun install --frozen-lockfile` → `bun run pack:chrome` |
| 導入 | `chrome://extensions` で「デベロッパー モード」を有効化し、「パッケージ化されていない拡張機能を読み込む」で `.work/release/jiku-chrome` または `jiku-chrome.zip` の展開先を選択 |
| ファイル | [GitHub の .jiku ファイル](https://github.com/Accel-Hack/jiku/blob/v2/examples/verify-quickstart.jiku)を開き、**Jiku** でプレビュー、**Code** または **Blame** で元の表示に切り替え |
| PR | **Changes** または **Files changed** で、`.jiku` ファイル横の **Jiku で表示** で全文、**Jiku 差分** で変更点を確認。Esc で閉じる |
| 収支表 | `列` を持つ `x-ah.divisions` と `x-ah.engineers` は表形式で表示。事業部名や **売上明細** を選ぶと内訳を展開 |
| テスト | `bun run test:chrome` で Chrome 上の拡張機能のメッセージ通信を模擬して動作確認。Chromium は `CHROME_PATH` で指定 |
| ストア申請 | [初回申請・更新手順、掲載素材、プライバシー申告と審査用の説明](chrome/store/README.jp.md) |

解析はブラウザ内の Jiku エンジンで行います。ファイル表示では今開いているページを読み取ります。PR で新規追加または削除されたファイルの全行が差分にそろっている場合は、表示中の差分をそのまま使います。

全行がそろわない場合は、ボタンを押したときに現在の閲覧権限で github.com から全文を取得します。新しいタブは開きません。比較範囲が不明な場合は PR の base と head を使うため、一部の変更だけをレビューするときは表示されたコミット ID を確認してください。

## VS Code

`editors/vscode` は依存ゼロの拡張機能です。GitHub Releases の `.vsix` から 1 コマンドで導入できます。

```sh
curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-vscode.vsix -o /tmp/jiku-vscode.vsix
code --install-extension /tmp/jiku-vscode.vsix
```

リポジトリからローカルビルドする場合は `bun run pack:vsix` で `.work/release/jiku-vscode.vsix` を生成するか、`editors/vscode` を `~/.vscode/extensions/jiku-vscode` へリンクします。

| 設定 | 既定値 | 意味 |
| --- | --- | --- |
| `jiku.server.path` | 空（自動検出） | `dist/tools/lsp.js` / `src/tools/lsp.ts` / ネイティブ `jiku` バイナリのパス |
| `jiku.server.runtime` | `bun` | スクリプト実行コマンド（`dist/tools/lsp.js` は自動で `node` を選択） |

ワークスペース内に `@jiku-lang/jiku` が無い場合は、`PATH` 上のネイティブ `jiku` バイナリ（`jiku lsp`）へ自動フォールバックします。[制限モード](https://code.visualstudio.com/docs/editor/workspace-trust)では拡張機能は無効になります。

## Neovim

`editors/neovim` は Neovim 0.9 以降の組み込み LSP に加え、`syntax/jiku.vim`・`queries/jiku/highlights.scm`・`queries/markdown/injections.scm` を同梱しています。

```lua
vim.opt.runtimepath:append("/path/to/jiku/editors/neovim")
require("jiku").setup()
-- サーバーを明示する場合:
-- require("jiku").setup({ cmd = { "jiku", "lsp" } })
```

`cmd` 省略時はワークスペースの `@jiku-lang/jiku` → `PATH` 上のネイティブ `jiku lsp` の順に自動検出します。Markdown バッファでは ` ```jiku ` フェンスを含む場合のみ LSP がアタッチされます。

## Tree-sitter 文法（Zed / Helix / Neovim / GitHub 向け）

`editors/tree-sitter-jiku` は Layer 1 構文のみを記述した文法定義（`grammar.js`）と、`queries/highlights.scm`・`queries/outline.scm`・`queries/injections.scm`・`queries/markdown-injections.scm` を提供します。Layer 3 ブロック名をハードコードしないため、`x-*` 拡張ブロックも文法更新なしでハイライトされます。

## テスト

- `bun run test` が `test/editors.test.ts` を実行し、TextMate / Markdown Injection / Tree-sitter / スニペット / VS Code 拡張（`.jiku`・`.md`）/ `.vsix` パッケージ生成 / ヘッドレス Neovim を検証します。
- `bun scripts/vscode-e2e.ts` で実 VS Code 上の E2E 検証も行えます（`VSCODE_PATH` 省略時は `.work/vscode` へ取得）。
