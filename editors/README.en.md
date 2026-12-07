# Editor integration for Jiku

[English](README.en.md) · [日本語](README.jp.md)

Both integrations start the jiku language server (`src/tools/lsp.ts`, [tooling section 7](../spec/tooling.en.md#7-editors-and-lsp)) with Bun. You get diagnostics while you type and whole-page formatting. Bun must be on `PATH`.

The server checks the edited page together with the saved `.jiku` files in the same directory, so references to neighbouring pages are resolved.

## VS Code

`editors/vscode` is an extension with no dependencies and no build step.

1. Install it from this checkout: copy or link `editors/vscode` into `~/.vscode/extensions/jiku-vscode`, then reload VS Code.
2. Open a folder that has `@jiku-lang/jiku` in `node_modules`, or the jiku repository itself. The extension finds the server there. For any other folder, set `jiku.server.path` to the server script in your user settings.

| Setting | Default | Meaning |
| --- | --- | --- |
| `jiku.server.path` | empty (search the workspace) | Path to `src/tools/lsp.ts` |
| `jiku.server.runtime` | `bun` | Command that runs the script |

Both settings can be set only in user (machine) settings, not in a workspace. The extension stays off in [Restricted Mode](https://code.visualstudio.com/docs/editor/workspace-trust): it runs the server installed in the workspace, so a folder you have not trusted cannot choose the code that runs.

## Neovim

`editors/neovim` uses the built-in LSP client (Neovim 0.9 or later); no plugin manager is needed.

```lua
vim.opt.runtimepath:append("/path/to/jiku/editors/neovim")
require("jiku").setup()
-- or name the server explicitly:
-- require("jiku").setup({ cmd = { "bun", "/path/to/jiku/src/tools/lsp.ts" } })
```

Without `cmd`, the setup looks upward from the edited file for `node_modules/@jiku-lang/jiku` or the jiku repository and runs the server found there. Pass `cmd` when you open pages in repositories you do not trust. Format with `:lua vim.lsp.buf.format()`.

## Tests

- `bun run test` runs `test/editors.test.ts`. It checks the VS Code client against the real server, the extension against a stand-in VS Code API, and the Neovim setup in a headless Neovim. CI installs Neovim; locally that test is skipped when `nvim` is missing.
- `bun scripts/vscode-e2e.ts` runs the extension in a real VS Code with a throwaway profile. It downloads VS Code into `.work/vscode` unless `VSCODE_PATH` is set. It is not part of CI because of the download size.
