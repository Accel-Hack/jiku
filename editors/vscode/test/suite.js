// @ts-check
/**
 * Runs inside a real VS Code (scripts/vscode-e2e.ts): opens a .jiku page,
 * waits for the server's diagnostics, and formats the document.
 */
"use strict";
const assert = require("node:assert/strict");
const vscode = require("vscode");

/**
 * @template T
 * @param {() => T | undefined} probe
 * @returns {Promise<T>}
 */
async function waitFor(probe, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function run() {
  const page = process.env.JIKU_E2E_PAGE;
  const unformatted = process.env.JIKU_E2E_UNFORMATTED;
  assert.ok(page && unformatted, "JIKU_E2E_PAGE and JIKU_E2E_UNFORMATTED are required");
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(page));
  const editor = await vscode.window.showTextDocument(doc);
  assert.equal(doc.languageId, "jiku");

  const diagnostics = await waitFor(() => {
    const list = vscode.languages.getDiagnostics(doc.uri);
    return list.length ? list : undefined;
  });
  assert.deepEqual(
    diagnostics.map((d) => [d.severity, d.code, d.source, d.range.start.line, d.range.start.character]),
    [[vscode.DiagnosticSeverity.Error, "JIKU_REF_NOT_FOUND", "jiku", 8, 6]],
  );

  const edited = await editor.edit((edit) => edit.replace(new vscode.Range(0, 0, doc.lineCount, 0), unformatted));
  assert.ok(edited, "VS Code rejected the fixture edit");
  // Wait for didChange to reach the server before requesting edits. The active
  // editor can lose focus while the workbench starts, so address the URI directly.
  await waitFor(() => (vscode.languages.getDiagnostics(doc.uri).length === 0 ? true : undefined));
  assert.equal(doc.getText(), unformatted);
  const edits = await vscode.commands.executeCommand(
    "vscode.executeFormatDocumentProvider", doc.uri, { tabSize: 2, insertSpaces: true },
  );
  assert.ok(edits?.length, "Jiku returned no formatting edits");
  const change = new vscode.WorkspaceEdit();
  change.set(doc.uri, edits);
  assert.ok(await vscode.workspace.applyEdit(change), "VS Code rejected the formatting edits");
  const expected = unformatted
    .replace('A]   "', 'A] "')
    .replace("version=1", "version = 1")
    .replace("\n[scenario]", "\n\n[scenario]");
  await waitFor(() => doc.getText() !== unformatted ? true : undefined);
  assert.equal(doc.getText(), expected);
  assert.deepEqual(vscode.languages.getDiagnostics(doc.uri), []);
  console.log("jiku vscode e2e: diagnostics and formatting ok");
}

module.exports = { run };
