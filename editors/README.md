# Editor integration for Jiku

[English](README.en.md) · [日本語](README.jp.md)

Both integrations start the jiku language server (`src/tools/lsp.ts`, [tooling section 7](../spec/tooling.en.md#7-editors-and-lsp)) with Bun. You get syntax highlighting, live diagnostics, whole-page formatting, completion, hover, go-to-definition, references, cross-file rename, and outline symbols. Bun must be on `PATH`.

When an ancestor `jiku.json` explicitly lists the edited file's directory in `inputs` (non-recursive), the server checks that full project input set; otherwise it checks the saved `.jiku` files in the same directory.

## VS Code

`editors/vscode` is an extension with no dependencies and no build step. It includes a TextMate grammar (with embedded `markdown`, `html`, `mermaid`, `sql`, `json`, `ts`, and `bash` fenced string scopes), block snippets, full LSP provider bindings, and a side-by-side live preview command (`Jiku: Open Live Preview` / `jiku.preview`).

1. Install it from this checkout: copy or link `editors/vscode` into `~/.vscode/extensions/jiku-vscode`, then reload VS Code.
2. Open a folder that has `@jiku-lang/jiku` in `node_modules`, or the jiku repository itself. The extension finds the server there. For any other folder, set `jiku.server.path` to the server script in your user settings.

| Setting | Default | Meaning |
| --- | --- | --- |
| `jiku.server.path` | empty (search the workspace) | Path to `src/tools/lsp.ts` |
| `jiku.server.runtime` | `bun` | Command that runs the script |

Both settings can be set only in user (machine) settings, not in a workspace. The extension stays off in [Restricted Mode](https://code.visualstudio.com/docs/editor/workspace-trust): it runs the server installed in the workspace, so a folder you have not trusted cannot choose the code that runs.

## Neovim

`editors/neovim` uses the built-in LSP client (Neovim 0.9 or later) and ships Vim syntax files (`syntax/jiku.vim`, `ftdetect/jiku.vim`) plus Tree-sitter highlight queries (`queries/jiku/highlights.scm`); no plugin manager is needed.

```lua
vim.opt.runtimepath:append("/path/to/jiku/editors/neovim")
require("jiku").setup()
-- or name the server explicitly:
-- require("jiku").setup({ cmd = { "bun", "/path/to/jiku/src/tools/lsp.ts" } })
```

Without `cmd`, the setup looks upward from the edited file for `node_modules/@jiku-lang/jiku` or the jiku repository and runs the server found there. Pass `cmd` when you open pages in repositories you do not trust. Format with `:lua vim.lsp.buf.format()`.

## Tree-sitter grammar (Zed, Helix, Neovim, GitHub)

`editors/tree-sitter-jiku` provides a pure Layer 1 Tree-sitter grammar (`grammar.js`) with highlight (`queries/highlights.scm`), outline (`queries/outline.scm`), and fenced-string language injection (`queries/injections.scm`) queries plus a corpus test (`test/corpus/basics.txt`). Because it encodes zero Layer 3 block names, new standard blocks and `x-*` extensions highlight without grammar changes.

## Tests

- `bun run test` runs `test/editors.test.ts`. It checks the VS Code client and live preview renderer against the real server, the extension's full provider wiring against a stand-in VS Code API, grammar/snippet validity, and the Neovim syntax + LSP setup in a headless Neovim. CI installs Neovim; locally that test is skipped when `nvim` is missing.
- `bun scripts/vscode-e2e.ts` runs the extension in a real VS Code with a throwaway profile. It downloads VS Code into `.work/vscode` unless `VSCODE_PATH` is set. It is not part of CI because of the download size.
