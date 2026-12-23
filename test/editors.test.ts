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
const {
  JikuClient,
  createReader,
  findRenderer,
  findServer,
  frame,
  renderNativePreviewHtml,
  renderPreviewHtml,
  resolveServerLaunch,
} = require("../editors/vscode/client.js");

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "jiku-editors-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const brokenRef = `[spec A] "頁"\nversion = 1\n\n[[acceptance_criteria #body]] "本文"\n[scenario] "S"\ngiven = "g"\nwhen = "w"\nthen = "t"\nref = &A#none\n`;
const unformatted = `[spec A]   "頁"\nversion=1\n\n[[decision_table #body]] "本文"\n|"k"=>"v"|\n|---=>---|\n|"a"=>"b"|\n`;

test("the client finds the server in the jiku repository, an installed package, or the setting", () => {
  expect(findServer([root], undefined)).toBe(server);
  expect(findRenderer(server)).toBe(join(root, "src/visual/preview.ts"));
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

test("TextMate grammar, VS Code snippets, and pure Layer 1 Tree-sitter grammar are valid and layer-pure", async () => {
  const { blockManifest } = await import("@jiku-lang/jiku/block-manifest");
  const { validateSpecJiku } = await import("@jiku-lang/jiku/spec-blocks");
  const l3BlockTypes = blockManifest.map((b) => b.type);

  // 1. TextMate grammar: valid JSON, valid regexes, embedded fences, no hardcoded L3 block types.
  const tmText = readFileSync(join(root, "editors/vscode/syntaxes/jiku.tmLanguage.json"), "utf8");
  const tm = JSON.parse(tmText);
  expect(tm.scopeName).toBe("source.jiku");
  const checkRegexes = (obj: any) => {
    if (!obj || typeof obj !== "object") return;
    for (const key of ["match", "begin", "end"]) {
      if (typeof obj[key] === "string") {
        expect(() => new RegExp(obj[key])).not.toThrow();
      }
    }
    for (const val of Object.values(obj)) checkRegexes(val);
  };
  checkRegexes(tm);
  expect(tmText).toContain("text.html.markdown");
  expect(tmText).toContain("source.mermaid");
  expect(tmText).toContain("source.sql");
  for (const type of ["decision_table", "state_transitions", "api_operation", "screen_layout"]) {
    expect(tmText).not.toContain(type);
  }

  // 2. VS Code snippets: expanding defaults produces valid Layer 2 Jiku documents!
  const snippets = JSON.parse(readFileSync(join(root, "editors/vscode/snippets/jiku.json"), "utf8"));
  const expandSnippet = (lines: string[]) =>
    lines
      .join("\n")
      .replace(/\$\{\d+\|([^,|]+)[^}]*\}/g, "$1")
      .replace(/\$\{\d+:([^}]+)\}/g, "$1")
      .replace(/\$\d+/g, "");
  for (const [name, def] of Object.entries<any>(snippets)) {
    const expanded = expandSnippet(def.body);
    const fullDoc = expanded.trimStart().startsWith("[spec ")
      ? `${expanded}\n[[decision_table #m]] "本文"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n`
      : `[spec SNIP-1] "スニペット検証"\nversion = 1\n\n${expanded}\n`;
    const validated = validateSpecJiku(fullDoc, { allowTbd: false });
    expect(
      validated.valid,
      `snippet "${name}" failed validation: ${validated.diagnostics.map((d) => d.message).join("; ")}`,
    ).toBe(true);
  }

  // 3. Tree-sitter grammar: pure Layer 1 (zero L3 block names) and loads cleanly with DSL stubs.
  const tsGrammarSrc = readFileSync(join(root, "editors/tree-sitter-jiku/grammar.js"), "utf8");
  for (const type of l3BlockTypes) {
    expect(tsGrammarSrc, `tree-sitter grammar.js must stay pure Layer 1 (found ${type})`).not.toContain(type);
  }
  const dslStub: Record<string, any> = {
    grammar: (spec: any) => spec,
    seq: (...args: any[]) => ({ kind: "seq", args }),
    choice: (...args: any[]) => ({ kind: "choice", args }),
    optional: (arg: any) => ({ kind: "optional", arg }),
    repeat: (arg: any) => ({ kind: "repeat", arg }),
    repeat1: (arg: any) => ({ kind: "repeat1", arg }),
    field: (name: string, rule: any) => ({ kind: "field", name, rule }),
    token: (rule: any) => ({ kind: "token", rule }),
    prec: Object.assign((n: number, r: any) => ({ kind: "prec", n, r }), {
      left: (n: number, r: any) => ({ kind: "prec.left", n, r }),
      right: (n: number, r: any) => ({ kind: "prec.right", n, r }),
    }),
  };
  const fn = new Function(...Object.keys(dslStub), "module", tsGrammarSrc);
  const mod = { exports: null as any };
  fn(...Object.values(dslStub), mod);
  expect(mod.exports.name).toBe("jiku");
  for (const ruleName of [
    "source_file",
    "document_header",
    "block_header",
    "section_header",
    "property_statement",
    "edge_statement",
    "pipe_row",
    "pipe_separator",
    "fenced_string",
    "tbd",
    "reference",
  ]) {
    expect(typeof mod.exports.rules[ruleName]).toBe("function");
  }

  // Highlights & Markdown injection queries stay synced between tree-sitter-jiku and Neovim.
  const tsHighlights = readFileSync(join(root, "editors/tree-sitter-jiku/queries/highlights.scm"), "utf8");
  const nvimHighlights = readFileSync(join(root, "editors/neovim/queries/jiku/highlights.scm"), "utf8");
  expect(nvimHighlights).toBe(tsHighlights);

  const tsMdInject = readFileSync(join(root, "editors/tree-sitter-jiku/queries/markdown-injections.scm"), "utf8");
  const nvimMdInject = readFileSync(join(root, "editors/neovim/queries/markdown/injections.scm"), "utf8");
  expect(nvimMdInject).toBe(tsMdInject);
  expect(tsMdInject).toContain('injection.language "jiku"');

  // 4. VS Code Markdown injection grammar & Markdown snippets are valid.
  const vscodePkg = JSON.parse(readFileSync(join(root, "editors/vscode/package.json"), "utf8"));
  const mdGrammarEntry = vscodePkg.contributes.grammars.find(
    (g: any) => g.scopeName === "markdown.jiku.codeblock",
  );
  expect(mdGrammarEntry).toBeDefined();
  expect(mdGrammarEntry.injectTo).toContain("text.html.markdown");

  const mdInjText = readFileSync(
    join(root, "editors/vscode/syntaxes/jiku.markdown.injection.json"),
    "utf8",
  );
  const mdInj = JSON.parse(mdInjText);
  expect(mdInj.scopeName).toBe("markdown.jiku.codeblock");
  expect(mdInj.injectionSelector).toContain("text.html.markdown");
  expect(mdInjText).toContain("source.jiku");
  checkRegexes(mdInj);

  const { validateJikuInput } = await import("@jiku-lang/jiku/spec-blocks");
  const mdSnippets = JSON.parse(
    readFileSync(join(root, "editors/vscode/snippets/markdown.json"), "utf8"),
  );
  for (const [name, def] of Object.entries<any>(mdSnippets)) {
    const expanded = `# Markdown Snippet\n\n${expandSnippet(def.body)}\n`;
    const validated = validateJikuInput(expanded, { filePath: "snippet.md", allowTbd: false });
    expect(
      validated.valid,
      `markdown snippet "${name}" failed validation: ${validated.diagnostics.map((d) => d.message).join("; ")}`,
    ).toBe(true);
  }
});

test("renderPreviewHtml renders valid Jiku and Markdown-embedded Jiku into standalone HTML", async () => {
  const renderer = findRenderer(server)!;
  const html = await renderPreviewHtml(
    "bun",
    renderer,
    join(dir, "P.jiku"),
    '[spec PREV-1] "ライブプレビュー"\nversion = 1\n\n[[decision_table #intro]] "概要"\n| "条件" => "結果" |\n| --- => --- |\n| "A" => "プレビュー本文" |\n',
  );
  expect(html).toContain("<!doctype html>");
  expect(html).toContain("ライブプレビュー");
  expect(html).toContain("プレビュー本文");

  const mdHtml = await renderPreviewHtml(
    "bun",
    renderer,
    join(dir, "P.md"),
    '# Markdown Preview\n\n```jiku\n[[decision_table #fee]] "送料"\nhit_policy = unique\n| "会員" => "送料" |\n| --- => --- |\n| "有料" => "無料" |\n```\n',
  );
  expect(mdHtml).toContain("<!doctype html>");
  expect(mdHtml).toContain("Markdown Preview");
  expect(mdHtml).toContain("送料");
});

test("resolveServerLaunch detects native binaries and renderNativePreviewHtml invokes `jiku preview`", async () => {
  const { chmodSync } = await import("node:fs");
  const fakeBin = join(dir, "jiku-native-stub");
  writeFileSync(
    fakeBin,
    `#!/bin/sh\nif [ "$1" = "preview" ]; then\n  printf '<!doctype html><html><body>native-ok:%s</body></html>' "$(basename "$2")" > "$3"\n  exit 0\nfi\nexit 1\n`,
    "utf8",
  );
  chmodSync(fakeBin, 0o755);

  const launch = resolveServerLaunch([], fakeBin, undefined);
  expect(launch).toEqual({ command: fakeBin, args: ["lsp"], serverPath: fakeBin, isNative: true });

  const jikuHtml = await renderNativePreviewHtml(fakeBin, join(dir, "demo.jiku"), '[spec A] "A"\nversion = 1\n');
  expect(jikuHtml).toContain("native-ok:preview.jiku");

  const mdHtml = await renderNativePreviewHtml(fakeBin, join(dir, "demo.md"), "# Doc\n\n```jiku\n```\n");
  expect(mdHtml).toContain("native-ok:preview.md");
});

test("pack:vsix produces a valid Open Packaging Conventions .vsix archive with Markdown injection", async () => {
  const { buildVsix } = await import("../scripts/build-vsix");
  const vsixOut = join(dir, "vsix-out");
  const built = buildVsix(vsixOut);
  const bytes = readFileSync(built.versionedPath);
  // PKZIP local file header magic
  expect(bytes.subarray(0, 4).toString("binary")).toBe("PK\x03\x04");
  expect(built.entryNames).toContain("[Content_Types].xml");
  expect(built.entryNames).toContain("extension.vsixmanifest");
  expect(built.entryNames).toContain("extension/package.json");
  expect(built.entryNames).toContain("extension/extension.js");
  expect(built.entryNames).toContain("extension/client.js");
  expect(built.entryNames).toContain("extension/syntaxes/jiku.tmLanguage.json");
  expect(built.entryNames).toContain("extension/syntaxes/jiku.markdown.injection.json");
  expect(built.entryNames).toContain("extension/snippets/jiku.json");
  expect(built.entryNames).toContain("extension/snippets/markdown.json");
});

test("the VS Code extension wires documents, diagnostics, formatting, LSP intelligence, and live preview", async () => {
  // A stand-in for the parts of the VS Code API the extension uses.
  const listeners: Record<string, (value: any) => void> = {};
  const commands: Record<string, () => Promise<void>> = {};
  const collection = new Map<string, any[]>();
  const providers: Record<string, any> = {};
  let previewPanel: { webview: { html: string }; onDidDispose: (cb: () => void) => void; reveal: () => void } | undefined;
  let activeDoc: any;
  class Range {
    constructor(
      public sl: number,
      public sc: number,
      public el: number,
      public ec: number,
    ) {}
  }
  class MarkdownString {
    constructor(public value: string) {}
  }
  class CompletionItem {
    detail?: string;
    documentation?: MarkdownString;
    constructor(
      public label: string,
      public kind?: number,
    ) {}
  }
  class Hover {
    constructor(
      public contents: MarkdownString,
      public range?: Range,
    ) {}
  }
  class Location {
    constructor(
      public uri: any,
      public range: Range,
    ) {}
  }
  class WorkspaceEdit {
    edits: Array<{ uri: any; range: Range; newText: string }> = [];
    replace(uri: any, range: Range, newText: string) {
      this.edits.push({ uri, range, newText });
    }
  }
  class DocumentSymbol {
    children: DocumentSymbol[] = [];
    constructor(
      public name: string,
      public detail: string,
      public kind: number,
      public range: Range,
      public selectionRange: Range,
    ) {}
  }
  class CodeAction {
    isPreferred?: boolean;
    edit?: WorkspaceEdit;
    constructor(
      public title: string,
      public kind?: string,
    ) {}
  }
  const vscode = {
    Range,
    MarkdownString,
    CompletionItem,
    Hover,
    Location,
    WorkspaceEdit,
    DocumentSymbol,
    CodeAction,
    CodeActionKind: { QuickFix: "quickfix" },
    ViewColumn: { Beside: 2 },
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
    commands: {
      registerCommand: (id: string, cb: () => Promise<void>) => ((commands[id] = cb), { dispose() {} }),
    },
    window: {
      get activeTextEditor() {
        return activeDoc ? { document: activeDoc } : undefined;
      },
      createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
      createWebviewPanel: () => {
        previewPanel = {
          webview: { html: "" },
          onDidDispose() {},
          reveal() {},
        };
        return previewPanel;
      },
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
      registerDocumentFormattingEditProvider: (_s: string, p: any) => ((providers.format = p), { dispose() {} }),
      registerCompletionItemProvider: (_s: string, p: any) => ((providers.completion = p), { dispose() {} }),
      registerHoverProvider: (_s: string, p: any) => ((providers.hover = p), { dispose() {} }),
      registerDefinitionProvider: (_s: string, p: any) => ((providers.definition = p), { dispose() {} }),
      registerReferenceProvider: (_s: string, p: any) => ((providers.references = p), { dispose() {} }),
      registerRenameProvider: (_s: string, p: any) => ((providers.rename = p), { dispose() {} }),
      registerDocumentSymbolProvider: (_s: string, p: any) => ((providers.symbols = p), { dispose() {} }),
      registerCodeActionsProvider: (_s: string, p: any) => ((providers.codeActions = p), { dispose() {} }),
    },
  };
  mock.module("vscode", () => vscode);
  const extension = require("../editors/vscode/extension.js");
  await extension.activate({ subscriptions: [] });

  const filePath = join(dir, "V.jiku");
  const uri = pathToFileURL(filePath).href;
  let text = brokenRef;
  let version = 1;
  const doc = {
    languageId: "jiku",
    fileName: filePath,
    uri: { fsPath: filePath, toString: () => uri },
    getText: () => text,
    get version() {
      return version;
    },
  };
  activeDoc = doc;
  listeners.onDidOpenTextDocument!(doc);
  for (let i = 0; i < 100 && !collection.has(uri); i++) await Bun.sleep(20);
  const [diagnostic] = collection.get(uri)!;
  expect([diagnostic.severity, diagnostic.code, diagnostic.source]).toEqual([0, "JIKU_REF_NOT_FOUND", "jiku"]);

  // Document symbols & hover & rename through VS Code providers
  const syms = await providers.symbols.provideDocumentSymbols(doc);
  expect(syms).toHaveLength(1);
  expect(syms[0].children[0].name).toBe("本文");

  const hover = await providers.hover.provideHover(doc, { line: 3, character: 4 });
  expect(hover.contents.value).toContain("acceptance_criteria");

  const renameEdit = await providers.rename.provideRenameEdits(doc, { line: 3, character: 23 }, "intro");
  expect(renameEdit.edits[0].newText).toBe("intro");

  // CEGIS Quick Fix code actions through VS Code provider
  text = `[spec V-FIX] "Quick Fix"
version = 1

[[state_transitions #flow]] "Order"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #no-unpaid-ship] "No ship before payment"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`;
  version = 2;
  listeners.onDidChangeTextDocument!({ document: doc });
  const quickFixes = await providers.codeActions.provideCodeActions(
    doc,
    { start: { line: 3, character: 0 }, end: { line: 20, character: 0 } },
    {},
  );
  expect(quickFixes.length).toBeGreaterThanOrEqual(1);
  expect(quickFixes[0].isPreferred).toBe(true);
  expect(quickFixes[0].edit.edits[0].newText).toContain("requires.axes.payment = [captured]");

  // Formatting
  text = unformatted;
  version = 3;
  listeners.onDidChangeTextDocument!({ document: doc });
  const edits = await providers.format.provideDocumentFormattingEdits(doc, { tabSize: 2, insertSpaces: true });
  expect(edits).toHaveLength(1);
  expect(edits[0].range).toBeInstanceOf(Range);
  expect(edits[0].newText).toStartWith('[spec A] "頁"\nversion = 1\n');

  // Live preview command renders standalone HTML and handles broken syntax gracefully
  await commands["jiku.preview"]!();
  expect(previewPanel?.webview.html).toContain("<!doctype html>");
  expect(previewPanel?.webview.html).toContain("頁");

  text = '[spec A] "壊れ"\n[[markdown\n';
  version = 3;
  await commands["jiku.preview"]!();
  expect(previewPanel?.webview.html).toContain("Jiku プレビューエラー");
  expect(previewPanel?.webview.html).not.toContain("<script>alert");

  listeners.onDidCloseTextDocument!(doc);
  expect(collection.has(uri)).toBe(false);

  // Markdown-embedded ```jiku document receives diagnostics & live preview; plain Markdown is ignored.
  const plainMdPath = join(dir, "PLAIN.md");
  const plainMdUri = pathToFileURL(plainMdPath).href;
  const plainMdDoc = {
    languageId: "markdown",
    fileName: plainMdPath,
    uri: { fsPath: plainMdPath, toString: () => plainMdUri },
    getText: () => "# Just Markdown\n\nNo jiku fences here.\n",
    version: 1,
  };
  listeners.onDidOpenTextDocument!(plainMdDoc);
  await Bun.sleep(60);
  expect(collection.has(plainMdUri)).toBe(false);

  const mdPath = join(dir, "EMBED.md");
  const mdUri = pathToFileURL(mdPath).href;
  const mdDoc = {
    languageId: "markdown",
    fileName: mdPath,
    uri: { fsPath: mdPath, toString: () => mdUri },
    getText: () =>
      '# Embedded Spec\n\n```jiku\n[[acceptance_criteria #ac]] "AC"\n[scenario] "S"\ngiven = "g"\nwhen = "w"\nthen = "t"\nref = &EMBED#missing\n```\n',
    version: 1,
  };
  activeDoc = mdDoc;
  listeners.onDidOpenTextDocument!(mdDoc);
  for (let i = 0; i < 100 && !collection.has(mdUri); i++) await Bun.sleep(20);
  expect(collection.get(mdUri)!.map((d) => d.code)).toContain("JIKU_REF_NOT_FOUND");
  listeners.onDidCloseTextDocument!(mdDoc);
  expect(collection.has(mdUri)).toBe(false);

  await extension.deactivate();
});

const nvim = Bun.which("nvim");

// CI installs Neovim; locally the test is skipped when it is missing.
test.skipIf(!nvim && !process.env.CI)("Neovim loads syntax, shows diagnostics, and formats through the server", () => {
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
vim.cmd("syntax on")
require("jiku").setup({ cmd = { "bun", ${JSON.stringify(server)} } })
vim.cmd.edit(${JSON.stringify(page)})
out.filetype = vim.bo.filetype
out.syntax = vim.b.current_syntax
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
  expect(out.syntax).toBe("jiku");
  expect(out.diagnostics).toEqual([{ lnum: 8, severity: 1, code: "JIKU_REF_NOT_FOUND", source: "jiku" }]);
  expect(out.formatted.slice(0, 2)).toEqual(['[spec A] "頁"', "version = 1"]);
}, 60_000);
