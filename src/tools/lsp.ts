/**
 * A minimal Language Server Protocol server for `.jiku` files (tooling.md 7):
 * diagnostics while editing and whole-document formatting.
 *
 *   bun src/tools/lsp.ts      # speaks LSP over stdin/stdout
 */
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  formatJikuInput,
  hasEmbeddedJiku,
  isMarkdownFilePath,
} from "@jiku-lang/jiku/spec-blocks";
import type { JikuSpan } from "../core/types";
import { resolveProjectInputPaths } from "./config";
import type { JikuToolDiagnostic } from "./diagnostics";
import { type LintPageInspector, type LintSource, lintSources } from "./lint";
import { inspectLintPageDiagnostics, type LintPageResult } from "./lint-page";
import {
  buildWorkspaceIndex,
  lspCodeActions,
  lspCompletions,
  lspDefinition,
  lspDocumentSymbols,
  lspHover,
  lspPrepareRename,
  lspReferences,
  lspRename,
  type WorkspaceSourceEntry,
} from "./lsp-intelligence";

type Position = { line: number; character: number };
type Range = { start: Position; end: Position };

export type LspDiagnostic = {
  range: Range;
  severity: 1 | 2 | 3;
  code: string;
  source: "jiku";
  message: string;
};

export type LspServerOptions = {
  /**
   * How long to wait after the last edit before checking the document again,
   * so a burst of keystrokes costs one check. 0 checks on every edit.
   */
  debounceMs?: number;
};

export type LspMessage = {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: any;
  result?: unknown;
  error?: { code: number; message: string };
};

const severities = { error: 1, warning: 2, info: 3 } as const;
const startOfFile: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
const utf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * Maps a tool diagnostic to an LSP diagnostic (tooling.md 7). Spans count
 * UTF-16 code units from 1 and skip a leading BOM; when the editor's text keeps
 * the BOM as a character, positions on the first line move right by one.
 */
export function toLspDiagnostic(
  diagnostic: Pick<JikuToolDiagnostic, "code" | "message" | "span"> & {
    severity: keyof typeof severities;
  },
  options: { bomInText?: boolean } = {},
): LspDiagnostic {
  const position = (p: JikuSpan["start"]): Position => ({
    line: p.line - 1,
    character: p.col - 1 + (options.bomInText && p.line === 1 ? 1 : 0),
  });
  return {
    range: diagnostic.span
      ? { start: position(diagnostic.span.start), end: position(diagnostic.span.end) }
      : startOfFile,
    severity: severities[diagnostic.severity],
    code: diagnostic.code,
    source: "jiku",
    message: diagnostic.message,
  };
}

/** The range covering the whole text, in UTF-16 code units. */
function wholeDocument(text: string): Range {
  const lines = text.split("\n");
  return {
    start: { line: 0, character: 0 },
    end: { line: lines.length - 1, character: lines.at(-1)!.length },
  };
}

type SavedFile = {
  mtimeMs: number;
  size: number;
  entry: LintSource;
  inspected?: LintPageResult;
};

type PreloadedDirectory = {
  dir: string;
  inputs: readonly string[];
  savedEntries: ReadonlyMap<string, LintSource>;
};

/**
 * Saved files and their parsed lint metadata, scoped per directory and
 * validated against `(mtimeMs, size)` so edits to an open buffer never evict
 * saved neighbours and closing a directory releases its cached entries.
 */
class SavedFiles {
  private readonly byDir = new Map<string, Map<string, SavedFile>>();

  private dirMap(dir: string): Map<string, SavedFile> {
    let entries = this.byDir.get(dir);
    if (!entries) {
      entries = new Map();
      this.byDir.set(dir, entries);
    }
    return entries;
  }

  read(file: string): LintSource {
    const dir = dirname(file);
    let stat: { mtimeMs: number; size: number };
    try {
      stat = statSync(file);
    } catch {
      this.byDir.get(dir)?.delete(file);
      return { file, readError: new Error("ファイルを読み取れません。") };
    }
    const entries = this.dirMap(dir);
    const cached = entries.get(file);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.entry;
    let entry: LintSource;
    try {
      const text = utf8Decoder.decode(readFileSync(file));
      entry = { file, source: text };
    } catch {
      entry = { file, readError: new Error("UTF-8 として読み取れません。") };
    }
    entries.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, entry });
    return entry;
  }

  inspect(file: string, source: string): LintPageResult {
    const cached = this.byDir.get(dirname(file))?.get(file);
    if (cached && "source" in cached.entry && cached.entry.source === source) {
      if (!cached.inspected) {
        cached.inspected = inspectLintPageDiagnostics(source, file);
      }
      return cached.inspected;
    }
    return inspectLintPageDiagnostics(source, file);
  }

  /** Removes entries for files that no longer exist in `dir`. */
  pruneDirectory(dir: string, present: ReadonlySet<string>): void {
    const entries = this.byDir.get(dir);
    if (!entries) return;
    for (const key of entries.keys()) {
      if (!present.has(key)) {
        entries.delete(key);
      }
    }
    if (entries.size === 0) this.byDir.delete(dir);
  }

  /** Drops all cached files for a directory once no open documents remain in it. */
  dropDirectory(dir: string): void {
    this.byDir.delete(dir);
  }

  /** Drops a file after the editor saved it, even within one timestamp tick. */
  forget(file: string): void {
    const dir = dirname(file);
    const entries = this.byDir.get(dir);
    if (!entries) return;
    entries.delete(file);
    if (entries.size === 0) this.byDir.delete(dir);
  }
}

/** Direct `.jiku` and Jiku-embedded `.md` files of a directory in UTF-16 order (tooling.md 4.1). */
function directoryInputs(dir: string): string[] {
  try {
    const matched: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const full = join(dir, entry.name);
      if (entry.name.endsWith(".jiku")) {
        matched.push(full);
        continue;
      }
      if (isMarkdownFilePath(entry.name)) {
        try {
          const text = utf8Decoder.decode(readFileSync(full));
          if (hasEmbeddedJiku(text)) matched.push(full);
        } catch {
          // Skip non-UTF-8 or unreadable Markdown files.
        }
      }
    }
    return matched.sort();
  } catch {
    return [];
  }
}

/** Expands explicit project roots (directories non-recursively + direct files) with deduplication. */
function expandProjectRoots(roots: readonly string[]): string[] {
  const files: string[] = [];
  const seen = new Set<string>();
  const add = (file: string) => {
    let real = file;
    try {
      real = realpathSync(file);
    } catch {
      // Keep original path if unsaved or unavailable.
    }
    if (!seen.has(real)) {
      seen.add(real);
      files.push(file);
    }
  };
  for (const root of roots) {
    try {
      const st = statSync(root);
      if (st.isDirectory()) {
        for (const f of directoryInputs(root)) add(f);
      } else if (st.isFile()) {
        add(root);
      }
    } catch {
      // Missing root ignored gracefully in LSP context.
    }
  }
  return files;
}

function filePath(uri: string): string | undefined {
  return uri.startsWith("file:") ? fileURLToPath(uri) : undefined;
}

export class JikuLanguageServer {
  private readonly open = new Map<string, string>();
  private readonly openInspected = new Map<string, { text: string; result: LintPageResult }>();
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly saved = new SavedFiles();
  private readonly debounceMs: number;
  private shutdownRequested = false;

  constructor(
    private readonly send: (message: LspMessage) => void,
    options: LspServerOptions = {},
  ) {
    this.debounceMs = options.debounceMs ?? 200;
  }

  /** Exit status for the `exit` notification: 0 only after `shutdown`. */
  get exitCode(): number {
    return this.shutdownRequested ? 0 : 1;
  }

  /**
   * Handles one message. A message the server cannot use never stops it: a
   * request gets an error response, a notification is reported in the log.
   */
  handle(message: LspMessage): void {
    if (typeof message !== "object" || message === null || Array.isArray(message)) {
      return this.send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } });
    }
    try {
      this.dispatch(message);
    } catch (error) {
      const text = `${message.method ?? "message"}: ${error instanceof Error ? error.message : String(error)}`;
      if (message.id !== undefined && message.method !== undefined)
        this.send({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: text } });
      else this.send({ jsonrpc: "2.0", method: "window/logMessage", params: { type: 1, message: text } });
    }
  }

  private dispatch(message: LspMessage): void {
    const { id, method, params } = message;
    if (method === undefined) return;
    const reply = (result: unknown) => this.send({ jsonrpc: "2.0", id: id ?? null, result });
    switch (method) {
      case "initialize":
        return reply({
          capabilities: {
            positionEncoding: "utf-16",
            textDocumentSync: { openClose: true, change: 1, save: { includeText: false } },
            documentFormattingProvider: true,
            codeActionProvider: { codeActionKinds: ["quickfix"] },
            completionProvider: {
              triggerCharacters: ["[", "#", "&", ".", ":", '"', "/"],
            },
            hoverProvider: true,
            definitionProvider: true,
            referencesProvider: true,
            renameProvider: { prepareProvider: true },
            documentSymbolProvider: true,
          },
          serverInfo: { name: "jiku" },
        });
      case "shutdown":
        this.shutdownRequested = true;
        return reply(null);
      case "textDocument/didOpen": {
        const { uri, text } = params.textDocument;
        if (typeof uri !== "string" || typeof text !== "string") throw new Error("textDocument.uri and text are required");
        this.open.set(uri, text);
        return this.publish(uri);
      }
      case "textDocument/didChange": {
        const uri = params.textDocument.uri;
        if (!this.open.has(uri)) throw new Error(`document is not open: ${uri}`);
        const text = params.contentChanges.at(-1)?.text;
        if (typeof text === "string") this.open.set(uri, text);
        return this.schedule(uri);
      }
      case "textDocument/didSave": {
        // Other open pages read this file's saved content for reference checks.
        const savedPath = filePath(params.textDocument.uri);
        if (savedPath) this.saved.forget(savedPath);
        const savedProject = savedPath ? resolveProjectInputPaths(savedPath) : undefined;
        const dir = savedPath ? dirname(savedPath) : undefined;
        const targets: string[] = [];
        for (const uri of this.open.keys()) {
          const path = filePath(uri);
          if (uri === params.textDocument.uri) {
            targets.push(uri);
            continue;
          }
          if (!path) continue;
          if (savedProject?.configPath) {
            const otherProject = resolveProjectInputPaths(path);
            if (otherProject.configPath === savedProject.configPath) {
              targets.push(uri);
              continue;
            }
          }
          if (dir && dirname(path) === dir) {
            targets.push(uri);
          }
        }
        if (targets.length === 0) return;
        const preloaded =
          dir && !savedProject?.configPath ? this.preloadDirectory(dir) : undefined;
        for (const uri of targets) {
          this.publish(uri, preloaded);
        }
        return;
      }
      case "textDocument/didClose": {
        const closedUri = params.textDocument.uri;
        this.cancel(closedUri);
        this.open.delete(closedUri);
        this.openInspected.delete(closedUri);
        const closedPath = filePath(closedUri);
        if (closedPath) {
          const dir = dirname(closedPath);
          let hasSiblingOpen = false;
          for (const uri of this.open.keys()) {
            const p = filePath(uri);
            if (p && dirname(p) === dir) {
              hasSiblingOpen = true;
              break;
            }
          }
          if (!hasSiblingOpen) this.saved.dropDirectory(dir);
        }
        return this.send({
          jsonrpc: "2.0",
          method: "textDocument/publishDiagnostics",
          params: { uri: closedUri, diagnostics: [] },
        });
      }
      case "textDocument/formatting":
        return reply(this.format(params.textDocument.uri));
      case "textDocument/codeAction": {
        const uri = params?.textDocument?.uri;
        if (typeof uri !== "string") throw new Error("textDocument.uri is required");
        const index = this.workspaceIndexFor(uri);
        const range = params?.range;
        const only = Array.isArray(params?.context?.only)
          ? (params.context.only as string[])
          : undefined;
        return reply(lspCodeActions(index, uri, range, only));
      }
      case "textDocument/completion": {
        const uri = params?.textDocument?.uri;
        const pos = params?.position;
        if (typeof uri !== "string" || !pos) throw new Error("textDocument.uri and position are required");
        const index = this.workspaceIndexFor(uri);
        return reply(lspCompletions(index, uri, pos));
      }
      case "textDocument/hover": {
        const uri = params?.textDocument?.uri;
        const pos = params?.position;
        if (typeof uri !== "string" || !pos) throw new Error("textDocument.uri and position are required");
        const index = this.workspaceIndexFor(uri);
        return reply(lspHover(index, uri, pos));
      }
      case "textDocument/definition": {
        const uri = params?.textDocument?.uri;
        const pos = params?.position;
        if (typeof uri !== "string" || !pos) throw new Error("textDocument.uri and position are required");
        const index = this.workspaceIndexFor(uri);
        return reply(lspDefinition(index, uri, pos));
      }
      case "textDocument/references": {
        const uri = params?.textDocument?.uri;
        const pos = params?.position;
        if (typeof uri !== "string" || !pos) throw new Error("textDocument.uri and position are required");
        const index = this.workspaceIndexFor(uri);
        const includeDeclaration = params?.context?.includeDeclaration !== false;
        return reply(lspReferences(index, uri, pos, includeDeclaration));
      }
      case "textDocument/prepareRename": {
        const uri = params?.textDocument?.uri;
        const pos = params?.position;
        if (typeof uri !== "string" || !pos) throw new Error("textDocument.uri and position are required");
        const index = this.workspaceIndexFor(uri);
        return reply(lspPrepareRename(index, uri, pos));
      }
      case "textDocument/rename": {
        const uri = params?.textDocument?.uri;
        const pos = params?.position;
        const newName = params?.newName;
        if (typeof uri !== "string" || !pos || typeof newName !== "string") {
          throw new Error("textDocument.uri, position, and newName are required");
        }
        const index = this.workspaceIndexFor(uri);
        return reply(lspRename(index, uri, pos, newName));
      }
      case "textDocument/documentSymbol": {
        const uri = params?.textDocument?.uri;
        if (typeof uri !== "string") throw new Error("textDocument.uri is required");
        const index = this.workspaceIndexFor(uri);
        return reply(lspDocumentSymbols(index, uri));
      }
      default:
        if (id !== undefined)
          this.send({ jsonrpc: "2.0", id, error: { code: -32601, message: `unsupported method ${method}` } });
    }
  }

  private workspaceIndexFor(uri: string) {
    const text = this.open.get(uri);
    const path = filePath(uri);
    const entries: WorkspaceSourceEntry[] = [];
    if (path) {
      const project = resolveProjectInputPaths(path);
      const inputs = expandProjectRoots(project.inputRoots);
      if (!inputs.includes(path)) inputs.push(path);
      for (const file of inputs) {
        const fileUri = file === path ? uri : pathToFileURL(file).href;
        const openText = this.open.get(fileUri);
        if (openText !== undefined) {
          entries.push({ uri: fileUri, path: file, text: openText });
          continue;
        }
        const saved = this.saved.read(file);
        if ("source" in saved) {
          entries.push({ uri: fileUri, path: file, text: saved.source });
        }
      }
    } else if (text !== undefined) {
      entries.push({ uri, path: uri, text });
    }
    return buildWorkspaceIndex(entries);
  }

  private preloadDirectory(dir: string): PreloadedDirectory {
    const inputs = directoryInputs(dir);
    this.saved.pruneDirectory(dir, new Set(inputs));
    const savedEntries = new Map<string, LintSource>();
    for (const file of inputs) {
      savedEntries.set(file, this.saved.read(file));
    }
    return { dir, inputs, savedEntries };
  }

  private inspectFor(self: string, uri: string, text: string): LintPageInspector {
    return (source, file) => {
      if (file === self && source === text) {
        const cached = this.openInspected.get(uri);
        if (cached && cached.text === source) return cached.result;
        const result = inspectLintPageDiagnostics(source, file);
        this.openInspected.set(uri, { text: source, result });
        return result;
      }
      if (file) return this.saved.inspect(file, source);
      return inspectLintPageDiagnostics(source, file);
    };
  }

  /** Diagnostics for an open document, using the unsaved text (tooling.md 7). */
  diagnostics(uri: string): LspDiagnostic[] {
    return this.computeDiagnostics(uri);
  }

  private computeDiagnostics(uri: string, preloaded?: PreloadedDirectory): LspDiagnostic[] {
    const text = this.open.get(uri);
    if (text === undefined) return [];
    const path = filePath(uri);
    let sources: LintSource[];
    let partial = false;
    if (path) {
      // Resolve jiku.json manifest if it covers this file; otherwise use its directory.
      const project = resolveProjectInputPaths(path);
      const dir = dirname(path);
      if (!project.configPath && preloaded && preloaded.dir === dir) {
        const inputs = preloaded.inputs.includes(path)
          ? preloaded.inputs
          : [...preloaded.inputs, path];
        sources = inputs.map((file) =>
          file === path ? { file, source: text } : (preloaded.savedEntries.get(file) ?? this.saved.read(file)),
        );
      } else if (!project.configPath) {
        const inputs = directoryInputs(dir);
        this.saved.pruneDirectory(dir, new Set(inputs));
        if (!inputs.includes(path)) inputs.push(path);
        sources = inputs.map((file) => (file === path ? { file, source: text } : this.saved.read(file)));
      } else {
        const inputs = expandProjectRoots(project.inputRoots);
        if (!inputs.includes(path)) inputs.push(path);
        sources = inputs.map((file) => (file === path ? { file, source: text } : this.saved.read(file)));
      }
    } else {
      // An unsaved buffer has no project: check the page alone (references.md 7 rule 4).
      sources = [{ file: uri, source: text }];
      partial = true;
    }
    const self = path ?? uri;
    const bomInText = text.startsWith("﻿");
    return lintSources(sources, { partial, targetFiles: new Set([self]) }, this.inspectFor(self, uri, text))
      .diagnostics.map((d) => toLspDiagnostic(d, { bomInText }));
  }

  /** Checks the document once the edits pause (debounceMs). */
  private schedule(uri: string) {
    if (this.debounceMs <= 0) return this.publish(uri);
    this.cancel(uri);
    this.pending.set(
      uri,
      setTimeout(() => {
        this.pending.delete(uri);
        if (this.open.has(uri)) this.publish(uri);
      }, this.debounceMs),
    );
  }

  private cancel(uri: string) {
    clearTimeout(this.pending.get(uri));
    this.pending.delete(uri);
  }

  /** Stops pending checks, so the process can exit. */
  dispose(): void {
    for (const uri of [...this.pending.keys()]) this.cancel(uri);
  }

  private publish(uri: string, preloaded?: PreloadedDirectory) {
    this.cancel(uri);
    this.send({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri, diagnostics: this.computeDiagnostics(uri, preloaded) },
    });
  }

  /** One edit replacing the document with its canonical form, or none (tooling.md 7). */
  private format(uri: string) {
    const text = this.open.get(uri);
    if (text === undefined) return [];
    const targetPath = filePath(uri) ?? uri;
    let formatted: string;
    try {
      formatted = formatJikuInput(text, { filePath: targetPath });
    } catch {
      return [];
    }
    return formatted === text ? [] : [{ range: wholeDocument(text), newText: formatted }];
  }
}

/** Runs the server over stdin/stdout with LSP's Content-Length framing. */
export function runLanguageServer(
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  const write = (message: LspMessage) => {
    const body = Buffer.from(JSON.stringify(message), "utf8");
    output.write(`Content-Length: ${body.length}\r\n\r\n`);
    output.write(body);
  };
  const server = new JikuLanguageServer(write);
  let buffer = Buffer.alloc(0);
  input.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;
      const length = Number(/Content-Length: *(\d+)/i.exec(buffer.subarray(0, headerEnd).toString("ascii"))?.[1]);
      if (!Number.isSafeInteger(length)) {
        buffer = buffer.subarray(headerEnd + 4);
        continue;
      }
      const start = headerEnd + 4;
      if (buffer.length < start + length) return;
      const body = buffer.subarray(start, start + length).toString("utf8");
      buffer = buffer.subarray(start + length);
      let message: LspMessage;
      try {
        message = JSON.parse(body) as LspMessage;
      } catch {
        // JSON-RPC parse error: answer it and keep reading the next message.
        write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
        continue;
      }
      if (message?.method === "exit") {
        server.dispose();
        return exit(server.exitCode);
      }
      server.handle(message);
    }
  });
  input.on("end", () => {
    server.dispose();
    exit(server.exitCode);
  });
}

function isDirectEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(entry));
  } catch {
    return fileURLToPath(import.meta.url) === resolve(entry);
  }
}

if (isDirectEntry()) runLanguageServer();
