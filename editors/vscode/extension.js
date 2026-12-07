// @ts-check
/**
 * VS Code extension for .jiku files: diagnostics while typing and "Format
 * Document", both from the jiku language server (spec/tooling.en.md 7).
 */
"use strict";
const vscode = require("vscode");
const { JikuClient, findServer } = require("./client");

/** @type {JikuClient | undefined} */
let client;

/** @param {vscode.ExtensionContext} context */
async function activate(context) {
  const output = vscode.window.createOutputChannel("Jiku");
  const collection = vscode.languages.createDiagnosticCollection("jiku");
  context.subscriptions.push(output, collection);

  const config = vscode.workspace.getConfiguration("jiku.server");
  const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  const server = findServer(folders, config.get("path") || undefined);
  if (!server) {
    vscode.window.showWarningMessage(
      "Jiku: language server not found. Install @jiku-lang/jiku in the workspace or set jiku.server.path.",
    );
    return;
  }
  const runtime = config.get("runtime") || "bun";
  output.appendLine(`starting ${runtime} ${server}`);
  client = new JikuClient(String(runtime), [server], {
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
    await client.start();
  } catch (error) {
    vscode.window.showErrorMessage(`Jiku: cannot start the language server: ${error}`);
    client = undefined;
    return;
  }

  const isJiku = (/** @type {vscode.TextDocument} */ doc) => doc.languageId === "jiku";
  const open = (/** @type {vscode.TextDocument} */ doc) => {
    if (!isJiku(doc)) return;
    client?.notify("textDocument/didOpen", {
      textDocument: { uri: doc.uri.toString(), languageId: "jiku", version: doc.version, text: doc.getText() },
    });
  };
  vscode.workspace.textDocuments.forEach(open);
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(open),
    vscode.workspace.onDidChangeTextDocument(({ document: doc }) => {
      if (!isJiku(doc)) return;
      client?.notify("textDocument/didChange", {
        textDocument: { uri: doc.uri.toString(), version: doc.version },
        contentChanges: [{ text: doc.getText() }],
      });
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (isJiku(doc)) client?.notify("textDocument/didSave", { textDocument: { uri: doc.uri.toString() } });
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      if (!isJiku(doc)) return;
      client?.notify("textDocument/didClose", { textDocument: { uri: doc.uri.toString() } });
      collection.delete(doc.uri);
    }),
    vscode.languages.registerDocumentFormattingEditProvider("jiku", {
      async provideDocumentFormattingEdits(doc, options) {
        if (!client) return [];
        /** @type {{ range: any, newText: string }[]} */
        const edits = await client.request("textDocument/formatting", {
          textDocument: { uri: doc.uri.toString() },
          options: { tabSize: options.tabSize, insertSpaces: options.insertSpaces },
        });
        return (edits ?? []).map((edit) => vscode.TextEdit.replace(toRange(edit.range), edit.newText));
      },
    }),
  );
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
