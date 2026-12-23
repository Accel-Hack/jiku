// @ts-check
/**
 * VS Code extension for `.jiku` files and Markdown-embedded ```jiku blocks:
 * diagnostics, formatting, completion, hover, go-to-definition, references,
 * rename, document symbols, and live Webview preview (spec/tooling.en.md 7).
 */
"use strict";
const { pathToFileURL } = require("node:url");
const vscode = require("vscode");
const {
  JikuClient,
  findRenderer,
  hasEmbeddedJikuFence,
  renderNativePreviewHtml,
  renderPreviewHtml,
  resolveServerLaunch,
} = require("./client");

/** @type {JikuClient | undefined} */
let client;

/** @param {string} text */
function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/** @param {string} message */
function previewErrorHtml(message) {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>
    body{font-family:system-ui,sans-serif;padding:24px;color:#1f2937;background:#fff}
    .err{background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:16px}
    pre{white-space:pre-wrap;font-size:13px;line-height:1.5;margin:8px 0 0}
  </style></head><body><div class="err"><strong>Jiku プレビューエラー</strong><pre>${escapeHtml(message)}</pre></div></body></html>`;
}

/** @param {vscode.TextDocument} doc */
function isJikuDocument(doc) {
  if (doc.languageId === "jiku") return true;
  if (doc.languageId === "markdown") return hasEmbeddedJikuFence(doc.getText());
  return false;
}

const JIKU_SELECTOR = [{ language: "jiku" }, { language: "markdown" }];

/** @param {vscode.ExtensionContext} context */
async function activate(context) {
  const output = vscode.window.createOutputChannel("Jiku");
  const collection = vscode.languages.createDiagnosticCollection("jiku");
  context.subscriptions.push(output, collection);

  const config = vscode.workspace.getConfiguration("jiku.server");
  const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  const launch = resolveServerLaunch(
    folders,
    config.get("path") || undefined,
    config.get("runtime") || undefined,
  );
  if (!launch) {
    vscode.window.showWarningMessage(
      "Jiku: language server not found. Install @jiku-lang/jiku, install the native `jiku` binary, or set jiku.server.path.",
    );
    return;
  }
  const rendererScript = launch.serverPath && !launch.isNative ? findRenderer(launch.serverPath) : undefined;
  const rootUri = folders[0] ? pathToFileURL(folders[0]).href : null;
  output.appendLine(`starting ${launch.command} ${launch.args.join(" ")}`);
  client = new JikuClient(launch.command, launch.args, {
    onDiagnostics: (uri, diagnostics) =>
      collection.set(
        vscode.Uri.parse(uri),
        diagnostics.map((d) => {
          const item = new vscode.Diagnostic(toRange(d.range), d.message, d.severity - 1);
          item.code = d.code;
          item.source = d.source;
          return item;
        }),
      ),
    onLog: (text) => output.appendLine(text.trimEnd()),
    onExit: (code) => output.appendLine(`language server exited (${code})`),
  });
  try {
    await client.start(rootUri);
  } catch (error) {
    vscode.window.showErrorMessage(`Jiku: cannot start the language server: ${error}`);
    client = undefined;
    return;
  }

  /** @type {Map<string, { panel: vscode.WebviewPanel, timer?: ReturnType<typeof setTimeout> }>} */
  const previews = new Map();
  /** @type {Set<string>} */
  const trackedUris = new Set();

  /** @param {vscode.TextDocument} doc */
  async function updatePreview(doc) {
    const entry = previews.get(doc.uri.toString());
    if (!entry) return;
    try {
      let html;
      if (launch.isNative) {
        html = await renderNativePreviewHtml(launch.command, doc.uri.fsPath, doc.getText());
      } else if (rendererScript) {
        html = await renderPreviewHtml(launch.command, rendererScript, doc.uri.fsPath, doc.getText());
      } else {
        entry.panel.webview.html = previewErrorHtml("src/visual/preview.ts が見つかりません。");
        return;
      }
      if (previews.has(doc.uri.toString())) {
        entry.panel.webview.html = html;
      }
    } catch (error) {
      if (previews.has(doc.uri.toString())) {
        entry.panel.webview.html = previewErrorHtml(error instanceof Error ? error.message : String(error));
      }
    }
  }

  /** @param {vscode.TextDocument} doc */
  function schedulePreview(doc) {
    const entry = previews.get(doc.uri.toString());
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      void updatePreview(doc);
    }, 300);
  }

  /** @param {vscode.TextDocument} doc */
  const open = (doc) => {
    if (!isJikuDocument(doc)) return;
    const uriStr = doc.uri.toString();
    trackedUris.add(uriStr);
    client?.notify("textDocument/didOpen", {
      textDocument: {
        uri: uriStr,
        languageId: doc.languageId,
        version: doc.version,
        text: doc.getText(),
      },
    });
  };

  vscode.workspace.textDocuments.forEach(open);
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(open),
    vscode.workspace.onDidChangeTextDocument(({ document: doc }) => {
      const uriStr = doc.uri.toString();
      const active = isJikuDocument(doc);
      if (!active) {
        if (trackedUris.has(uriStr)) {
          trackedUris.delete(uriStr);
          client?.notify("textDocument/didClose", { textDocument: { uri: uriStr } });
          collection.delete(doc.uri);
        }
        return;
      }
      if (!trackedUris.has(uriStr)) {
        open(doc);
      } else {
        client?.notify("textDocument/didChange", {
          textDocument: { uri: uriStr, version: doc.version },
          contentChanges: [{ text: doc.getText() }],
        });
      }
      schedulePreview(doc);
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const uriStr = doc.uri.toString();
      if (!trackedUris.has(uriStr)) return;
      client?.notify("textDocument/didSave", { textDocument: { uri: uriStr } });
      void updatePreview(doc);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      const uriStr = doc.uri.toString();
      if (!trackedUris.has(uriStr)) return;
      trackedUris.delete(uriStr);
      client?.notify("textDocument/didClose", { textDocument: { uri: uriStr } });
      collection.delete(doc.uri);
    }),
    vscode.languages.registerDocumentFormattingEditProvider(JIKU_SELECTOR, {
      async provideDocumentFormattingEdits(doc, options) {
        if (!client || !isJikuDocument(doc)) return [];
        /** @type {{ range: any, newText: string }[]} */
        const edits = await client.request("textDocument/formatting", {
          textDocument: { uri: doc.uri.toString() },
          options: { tabSize: options.tabSize, insertSpaces: options.insertSpaces },
        });
        return (edits ?? []).map((edit) => vscode.TextEdit.replace(toRange(edit.range), edit.newText));
      },
    }),
  );

  if (typeof vscode.languages.registerCompletionItemProvider === "function") {
    context.subscriptions.push(
      vscode.languages.registerCompletionItemProvider(
        JIKU_SELECTOR,
        {
          async provideCompletionItems(doc, position) {
            if (!client || !isJikuDocument(doc)) return [];
            /** @type {Array<{ label: string, kind?: number, detail?: string, documentation?: { value: string } }>} */
            const items = await client.request("textDocument/completion", {
              textDocument: { uri: doc.uri.toString() },
              position: { line: position.line, character: position.character },
            });
            return (items ?? []).map((item) => {
              const ci = new vscode.CompletionItem(item.label, item.kind);
              if (item.detail) ci.detail = item.detail;
              if (item.documentation?.value) {
                ci.documentation = new vscode.MarkdownString(item.documentation.value);
              }
              return ci;
            });
          },
        },
        "[",
        "#",
        "&",
        ".",
        ":",
        '"',
        "/",
      ),
    );
  }

  if (typeof vscode.languages.registerHoverProvider === "function") {
    context.subscriptions.push(
      vscode.languages.registerHoverProvider(JIKU_SELECTOR, {
        async provideHover(doc, position) {
          if (!client || !isJikuDocument(doc)) return null;
          const hover = await client.request("textDocument/hover", {
            textDocument: { uri: doc.uri.toString() },
            position: { line: position.line, character: position.character },
          });
          if (!hover?.contents?.value) return null;
          return new vscode.Hover(
            new vscode.MarkdownString(hover.contents.value),
            hover.range ? toRange(hover.range) : undefined,
          );
        },
      }),
    );
  }

  if (typeof vscode.languages.registerDefinitionProvider === "function") {
    context.subscriptions.push(
      vscode.languages.registerDefinitionProvider(JIKU_SELECTOR, {
        async provideDefinition(doc, position) {
          if (!client || !isJikuDocument(doc)) return null;
          const loc = await client.request("textDocument/definition", {
            textDocument: { uri: doc.uri.toString() },
            position: { line: position.line, character: position.character },
          });
          if (!loc?.uri || !loc?.range) return null;
          return new vscode.Location(vscode.Uri.parse(loc.uri), toRange(loc.range));
        },
      }),
    );
  }

  if (typeof vscode.languages.registerReferenceProvider === "function") {
    context.subscriptions.push(
      vscode.languages.registerReferenceProvider(JIKU_SELECTOR, {
        async provideReferences(doc, position, refContext) {
          if (!client || !isJikuDocument(doc)) return [];
          /** @type {Array<{ uri: string, range: any }>} */
          const locs = await client.request("textDocument/references", {
            textDocument: { uri: doc.uri.toString() },
            position: { line: position.line, character: position.character },
            context: { includeDeclaration: refContext?.includeDeclaration !== false },
          });
          return (locs ?? []).map((loc) => new vscode.Location(vscode.Uri.parse(loc.uri), toRange(loc.range)));
        },
      }),
    );
  }

  if (typeof vscode.languages.registerRenameProvider === "function") {
    context.subscriptions.push(
      vscode.languages.registerRenameProvider(JIKU_SELECTOR, {
        async prepareRename(doc, position) {
          if (!client || !isJikuDocument(doc)) throw new Error("language server is not running");
          const prepared = await client.request("textDocument/prepareRename", {
            textDocument: { uri: doc.uri.toString() },
            position: { line: position.line, character: position.character },
          });
          if (!prepared) throw new Error("この位置はリネームできません。");
          return { range: toRange(prepared.range), placeholder: prepared.placeholder };
        },
        async provideRenameEdits(doc, position, newName) {
          if (!client || !isJikuDocument(doc)) return null;
          /** @type {{ changes?: Record<string, Array<{ range: any, newText: string }>> } | null} */
          const edit = await client.request("textDocument/rename", {
            textDocument: { uri: doc.uri.toString() },
            position: { line: position.line, character: position.character },
            newName,
          });
          if (!edit?.changes) return null;
          const wsEdit = new vscode.WorkspaceEdit();
          for (const [uri, textEdits] of Object.entries(edit.changes)) {
            const parsedUri = vscode.Uri.parse(uri);
            for (const te of textEdits) {
              wsEdit.replace(parsedUri, toRange(te.range), te.newText);
            }
          }
          return wsEdit;
        },
      }),
    );
  }

  if (typeof vscode.languages.registerDocumentSymbolProvider === "function") {
    context.subscriptions.push(
      vscode.languages.registerDocumentSymbolProvider(JIKU_SELECTOR, {
        async provideDocumentSymbols(doc) {
          if (!client || !isJikuDocument(doc)) return [];
          /** @type {any[]} */
          const raw = await client.request("textDocument/documentSymbol", {
            textDocument: { uri: doc.uri.toString() },
          });
          return (raw ?? []).map(toDocumentSymbol);
        },
      }),
    );
  }

  if (typeof vscode.languages.registerCodeActionsProvider === "function") {
    context.subscriptions.push(
      vscode.languages.registerCodeActionsProvider(JIKU_SELECTOR, {
        async provideCodeActions(doc, range, codeActionContext) {
          if (!client || !isJikuDocument(doc)) return [];
          /** @type {Array<{ title: string, kind?: string, isPreferred?: boolean, edit?: { changes?: Record<string, Array<{ range: any, newText: string }>> } }>} */
          const actions = await client.request("textDocument/codeAction", {
            textDocument: { uri: doc.uri.toString() },
            range: {
              start: { line: range.start.line, character: range.start.character },
              end: { line: range.end.line, character: range.end.character },
            },
            context: {
              diagnostics: [],
              ...(codeActionContext?.only ? { only: [String(codeActionContext.only.value ?? codeActionContext.only)] } : {}),
            },
          });
          return (actions ?? []).map((act) => {
            const ca = new vscode.CodeAction(act.title, vscode.CodeActionKind?.QuickFix ?? act.kind ?? "quickfix");
            if (act.isPreferred) ca.isPreferred = true;
            if (act.edit?.changes) {
              const wsEdit = new vscode.WorkspaceEdit();
              for (const [uri, textEdits] of Object.entries(act.edit.changes)) {
                const parsedUri = vscode.Uri.parse(uri);
                for (const te of textEdits) {
                  wsEdit.replace(parsedUri, toRange(te.range), te.newText);
                }
              }
              ca.edit = wsEdit;
            }
            return ca;
          });
        },
      }),
    );
  }

  if (typeof vscode.commands?.registerCommand === "function") {
    context.subscriptions.push(
      vscode.commands.registerCommand("jiku.preview", async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || !isJikuDocument(editor.document)) {
          vscode.window.showWarningMessage(
            "Jiku: .jiku ファイル、または ```jiku ブロックを含む .md ファイルを開いてからプレビューを実行してください。",
          );
          return;
        }
        const doc = editor.document;
        const key = doc.uri.toString();
        let entry = previews.get(key);
        if (!entry) {
          const panel = vscode.window.createWebviewPanel(
            "jikuPreview",
            `Jiku Preview: ${doc.fileName ?? key}`,
            vscode.ViewColumn?.Beside ?? 2,
            { enableScripts: true },
          );
          entry = { panel };
          previews.set(key, entry);
          panel.onDidDispose(() => {
            const cur = previews.get(key);
            if (cur?.timer) clearTimeout(cur.timer);
            previews.delete(key);
          });
        } else if (typeof entry.panel.reveal === "function") {
          entry.panel.reveal(vscode.ViewColumn?.Beside ?? 2, true);
        }
        await updatePreview(doc);
      }),
    );
  }
}

/** @param {any} sym */
function toDocumentSymbol(sym) {
  const ds = new vscode.DocumentSymbol(
    sym.name,
    sym.detail ?? "",
    sym.kind ?? 5,
    toRange(sym.range),
    toRange(sym.selectionRange),
  );
  if (Array.isArray(sym.children)) {
    ds.children = sym.children.map(toDocumentSymbol);
  }
  return ds;
}

/** @param {{ start: { line: number, character: number }, end: { line: number, character: number } }} range */
function toRange(range) {
  return new vscode.Range(range.start.line, range.start.character, range.end.line, range.end.character);
}

async function deactivate() {
  await client?.stop();
  client = undefined;
}

module.exports = { activate, deactivate };
