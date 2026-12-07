/**
 * Editor integrations in editors/: the VS Code extension (its client against
 * the real server, and its glue against a stand-in VS Code API) and the
 * Neovim setup in a headless Neovim.
 */
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dir, "..");
const server = join(root, "src/tools/lsp.ts");
const { JikuClient, createReader, findServer, frame } = require("../editors/vscode/client.js");

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "jiku-editors-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const brokenRef = `[spec A] "頁"\nversion = 1\n\n[[markdown #body]] "本文"\nbody = "[欠](spec://A#none)"\n`;
const unformatted = `[spec A]   "頁"\nversion=1\n\n[[markdown #body]] "本文"\nbody = "x"\n`;

test("the client finds the server in the jiku repository, an installed package, or the setting", () => {
  expect(findServer([root], undefined)).toBe(server);
  const project = join(dir, "project");
  const installed = join(project, "node_modules/@jiku-lang/jiku/src/tools/lsp.ts");
  mkdirSync(join(installed, ".."), { recursive: true });
  writeFileSync(installed, "");
  expect(findServer([join(dir, "none"), project], undefined)).toBe(installed);
  // A src/tools/lsp.ts that belongs to another package is not the server.
  const other = join(dir, "other");
  mkdirSync(join(other, "src/tools"), { recursive: true });
  writeFileSync(join(other, "src/tools/lsp.ts"), "");
  writeFileSync(join(other, "package.json"), '{"name":"other"}');
  expect(findServer([other], undefined)).toBeUndefined();
  expect(findServer([root], "/custom/lsp.ts")).toBe("/custom/lsp.ts");
});

test("the client reader splits frames and skips a body that is not JSON", () => {
  const got: unknown[] = [];
  const read = createReader((m: unknown) => got.push(m));
  const bytes = Buffer.concat([frame({ a: 1 }), Buffer.from("Content-Length: 3\r\n\r\n{x}"), frame({ b: "字" })]);
  for (let i = 0; i < bytes.length; i += 5) read(bytes.subarray(i, i + 5));
  expect(got).toEqual([{ a: 1 }, { b: "字" }]);
});

test("the client talks to the real server: diagnostics, formatting, shutdown", async () => {
  const published = new Map<string, any[]>();
  let exitCode: number | null | undefined;
  const client = new JikuClient("bun", [server], {
    onDiagnostics: (uri: string, list: any[]) => published.set(uri, list),
    onExit: (code: number | null) => (exitCode = code),
  });
  const init = await client.start();
  expect(init.capabilities.documentFormattingProvider).toBe(true);
  const uri = pathToFileURL(join(dir, "A.jiku")).href;
  client.notify("textDocument/didOpen", { textDocument: { uri, languageId: "jiku", version: 1, text: brokenRef } });
  for (let i = 0; i < 100 && !published.has(uri); i++) await Bun.sleep(20);
  expect(published.get(uri)!.map((d) => [d.severity, d.code])).toEqual([[1, "JIKU_REF_NOT_FOUND"]]);
  client.notify("textDocument/didChange", { textDocument: { uri, version: 2 }, contentChanges: [{ text: unformatted }] });
  const edits = await client.request("textDocument/formatting", { textDocument: { uri }, options: {} });
  expect(edits).toHaveLength(1);
  expect(edits[0].newText).toStartWith('[spec A] "頁"\nversion = 1\n');
  await client.stop();
  expect(exitCode).toBe(0);
  await expect(client.request("shutdown", null)).rejects.toThrow("not running");
});

test("the VS Code extension wires documents, diagnostics and formatting to the server", async () => {
  // A stand-in for the parts of the VS Code API the extension uses.
  const listeners: Record<string, (value: any) => void> = {};
  const collection = new Map<string, any[]>();
  let formatter: any;
  class Range {
    constructor(
      public sl: number,
      public sc: number,
      public el: number,
      public ec: number,
    ) {}
  }
  const vscode = {
    Range,
    Diagnostic: class {
      code?: string;
      source?: string;
      constructor(
        public range: Range,
        public message: string,
        public severity: number,
      ) {}
    },
    TextEdit: { replace: (range: Range, newText: string) => ({ range, newText }) },
    Uri: { parse: (uri: string) => ({ toString: () => uri }) },
    window: {
      createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
      showWarningMessage: (m: string) => {
        throw new Error(m);
      },
      showErrorMessage: (m: string) => {
        throw new Error(m);
      },
    },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: root } }],
      textDocuments: [] as any[],
      getConfiguration: () => ({ get: () => undefined }),
      ...Object.fromEntries(
        ["onDidOpenTextDocument", "onDidChangeTextDocument", "onDidSaveTextDocument", "onDidCloseTextDocument"].map(
          (name) => [name, (f: (v: any) => void) => ((listeners[name] = f), { dispose() {} })],
        ),
      ),
    },
    languages: {
      createDiagnosticCollection: () => ({
        set: (uri: { toString(): string }, list: any[]) => collection.set(uri.toString(), list),
        delete: (uri: { toString(): string }) => collection.delete(uri.toString()),
        dispose() {},
      }),
      registerDocumentFormattingEditProvider: (_selector: string, provider: any) => ((formatter = provider), { dispose() {} }),
    },
  };
  mock.module("vscode", () => vscode);
  const extension = require("../editors/vscode/extension.js");
  await extension.activate({ subscriptions: [] });

  const uri = pathToFileURL(join(dir, "V.jiku")).href;
  let text = brokenRef;
  let version = 1;
  const doc = { languageId: "jiku", uri: { toString: () => uri }, getText: () => text, get version() { return version; } };
  listeners.onDidOpenTextDocument!(doc);
  for (let i = 0; i < 100 && !collection.has(uri); i++) await Bun.sleep(20);
  const [diagnostic] = collection.get(uri)!;
  expect([diagnostic.severity, diagnostic.code, diagnostic.source]).toEqual([0, "JIKU_REF_NOT_FOUND", "jiku"]);

  text = unformatted;
  version = 2;
  listeners.onDidChangeTextDocument!({ document: doc });
  const edits = await formatter.provideDocumentFormattingEdits(doc, { tabSize: 2, insertSpaces: true });
  expect(edits).toHaveLength(1);
  expect(edits[0].range).toBeInstanceOf(Range);
  expect(edits[0].newText).toStartWith('[spec A] "頁"\nversion = 1\n');

  listeners.onDidCloseTextDocument!(doc);
  expect(collection.has(uri)).toBe(false);
  await extension.deactivate();
});

const nvim = Bun.which("nvim");

// CI installs Neovim; locally the test is skipped when it is missing.
test.skipIf(!nvim && !process.env.CI)("Neovim shows diagnostics and formats through the server", () => {
  const page = join(dir, "N.jiku");
  writeFileSync(page, brokenRef);
  const result = join(dir, "nvim-result.json");
  const script = join(dir, "nvim-check.lua");
  writeFileSync(
    script,
    `
local out = {}
local ok, err = pcall(function()
vim.opt.runtimepath:append(${JSON.stringify(join(root, "editors/neovim"))})
require("jiku").setup({ cmd = { "bun", ${JSON.stringify(server)} } })
vim.cmd.edit(${JSON.stringify(page)})
out.filetype = vim.bo.filetype
vim.wait(15000, function() return #vim.diagnostic.get(0) > 0 end, 50)
out.diagnostics = vim.tbl_map(function(d)
  return { lnum = d.lnum, severity = d.severity, code = d.code, source = d.source }
end, vim.diagnostic.get(0))
vim.api.nvim_buf_set_lines(0, 0, -1, false, vim.split(${JSON.stringify(unformatted.trimEnd())}, "\\n"))
vim.lsp.buf.format({ timeout_ms = 10000 })
out.formatted = vim.api.nvim_buf_get_lines(0, 0, -1, false)
end)
if not ok then out.error = tostring(err) end
local file = io.open(${JSON.stringify(result)}, "w")
file:write(vim.json.encode(out))
file:close()
vim.cmd("qa!")
`,
  );
  const run = spawnSync(nvim ?? "nvim", ["--clean", "-n", "-i", "NONE", "-l", script], {
    cwd: dir, // Neovim may leave a .nvimlog in its working directory.
    encoding: "utf8",
    timeout: 60_000,
  });
  expect(run.status).toBe(0);
  const out = JSON.parse(readFileSync(result, "utf8"));
  expect(out.error).toBeUndefined();
  expect(out.filetype).toBe("jiku");
  expect(out.diagnostics).toEqual([{ lnum: 0, severity: 1, code: "JIKU_REF_NOT_FOUND", source: "jiku" }]);
  expect(out.formatted.slice(0, 2)).toEqual(['[spec A] "頁"', "version = 1"]);
}, 60_000);
