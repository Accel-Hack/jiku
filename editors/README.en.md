# Editor integration for Jiku

[English](README.en.md) · [日本語](README.jp.md)

VS Code, Neovim, and Tree-sitter integrations support both standalone `.jiku` files and **Markdown-embedded (` ```jiku `)** specifications with syntax highlighting, live diagnostics, formatting, completion, hover, go-to-definition, references, rename, and outline symbols.

| Editor | `.jiku` Highlighting | Markdown ` ```jiku ` Injection | Language Server | Live Preview |
| --- | --- | --- | --- | --- |
| **VS Code** (`editors/vscode`) | TextMate (`source.jiku`) | Injection Grammar (`text.html.markdown`) | Auto-detect (`dist/tools/lsp.js` / `src/tools/lsp.ts` / native `jiku lsp`) | ✅ `.jiku` & `.md` |
| **Neovim** (`editors/neovim`) | Vim syntax + Tree-sitter | `queries/markdown/injections.scm` | Built-in LSP (`.jiku` & `.md` with ` ```jiku `) | — |
| **Zed / Helix / etc.** (`editors/tree-sitter-jiku`) | Layer 1 Tree-sitter | `queries/markdown-injections.scm` | `jiku lsp` / `bun src/tools/lsp.ts` | — |
| **Chrome** (`editors/chrome`) | GitHub Code / Blame | — | — | Jiku tab, PR preview and diff |

## Chrome · Jiku for GitHub

| Step | Action |
| --- | --- |
| Build from the repository root | `bun install --frozen-lockfile` then `bun run pack:chrome` |
| Install | In `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `.work/release/jiku-chrome` or the extracted `jiku-chrome.zip` folder. |
| View a file | Open [a .jiku file on GitHub](https://github.com/Accel-Hack/jiku/blob/v2/examples/verify-quickstart.en.jiku). Choose **Jiku** to preview, then **Code** or **Blame** to return. |
| Review a PR | In **Changes** or **Files changed**, choose **Jiku preview** by a `.jiku` file to read the full revision, or **Jiku diff** to compare. Press Escape to close. |
| Read a report | For `x-ah.divisions` and `x-ah.engineers` with a `列` field, select a division or expand the sales details below the table. |
| Test | `bun run test:chrome` uses headless Chrome (or Chromium via `CHROME_PATH`) and simulates the extension message channel. |
| Publish | [Chrome Web Store submissions, updates, listing assets, disclosures and reviewer notes](chrome/store/README.en.md) |

The bundled Jiku engine runs locally. The extension reads the open file on github.com. For a new or deleted file, it can also use a complete, single-sided diff directly from the PR.

If the diff omits lines, clicking a PR button fetches full revisions from github.com using your existing access. No tab opens. Check the displayed commit IDs when reviewing a subset of changes, as the comparison can fall back to the PR base and head.

## VS Code

`editors/vscode` has zero runtime dependencies. Install directly from GitHub Releases in 1 command:

```sh
curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-vscode.vsix -o /tmp/jiku-vscode.vsix
code --install-extension /tmp/jiku-vscode.vsix
```

To build locally from this repository, run `bun run pack:vsix` (outputs `.work/release/jiku-vscode.vsix`) or link `editors/vscode` into `~/.vscode/extensions/jiku-vscode`.

| Setting | Default | Meaning |
| --- | --- | --- |
| `jiku.server.path` | empty (auto-detect) | Path to `dist/tools/lsp.js`, `src/tools/lsp.ts`, or native `jiku` binary |
| `jiku.server.runtime` | `bun` | Runtime for TS scripts (`node` is selected automatically for `dist/tools/lsp.js`) |

When no workspace `@jiku-lang/jiku` package is present, the extension automatically falls back to the native `jiku lsp` binary on `PATH`. The extension stays off in [Restricted Mode](https://code.visualstudio.com/docs/editor/workspace-trust).

## Neovim

`editors/neovim` uses Neovim 0.9+'s built-in LSP client alongside `syntax/jiku.vim`, `queries/jiku/highlights.scm`, and `queries/markdown/injections.scm`.

```lua
vim.opt.runtimepath:append("/path/to/jiku/editors/neovim")
require("jiku").setup()
-- Or specify the server explicitly:
-- require("jiku").setup({ cmd = { "jiku", "lsp" } })
```

Without `cmd`, `setup()` searches upward for workspace `@jiku-lang/jiku` and falls back to native `jiku lsp` on `PATH`. Markdown buffers attach LSP only when a fenced ` ```jiku ` block is present.

## Tree-sitter grammar (Zed, Helix, Neovim, GitHub)

`editors/tree-sitter-jiku` ships a pure Layer 1 grammar (`grammar.js`) with `queries/highlights.scm`, `queries/outline.scm`, `queries/injections.scm`, and `queries/markdown-injections.scm`. Because no Layer 3 block names are hardcoded, `x-*` extensions highlight without grammar updates.

## Tests

- `bun run test` runs `test/editors.test.ts`, verifying TextMate & Markdown injection grammars, Tree-sitter queries, snippets, VS Code extension (`.jiku` & `.md`), `.vsix` packaging, and headless Neovim.
- `bun scripts/vscode-e2e.ts` runs end-to-end checks in a real VS Code instance (downloads into `.work/vscode` unless `VSCODE_PATH` is set).
