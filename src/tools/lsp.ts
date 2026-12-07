/**
 * A minimal Language Server Protocol server for `.jiku` files (tooling.md 7):
 * diagnostics while editing and whole-document formatting.
 *
 *   bun src/tools/lsp.ts      # speaks LSP over stdin/stdout
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatSpecJikuSource } from "@jiku-lang/jiku/spec-blocks";
import type { JikuSpan } from "../core/types";
import type { JikuToolDiagnostic } from "./diagnostics";
import { type LintPageInspector, type LintSource, lintSources } from "./lint";
import { inspectLintPageDiagnostics } from "./lint-page";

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

type SavedFile = { mtimeMs: number; size: number; entry: LintSource };

/**
 * Saved files, re-read only when their modification time or size changes, so
 * an edit does not read every page of the directory again.
 */
class SavedFiles {
  private readonly cache = new Map<string, SavedFile>();

  read(file: string): LintSource {
    let stat: { mtimeMs: number; size: number };
    try {
      stat = statSync(file);
    } catch {
      this.cache.delete(file);
      return { file, readError: new Error("ファイルを読み取れません。") };
    }
    const cached = this.cache.get(file);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.entry;
    let entry: LintSource;
    try {
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
      entry = { file, source: text };
    } catch {
      entry = { file, readError: new Error("UTF-8 として読み取れません。") };
    }
    this.cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, entry });
    return entry;
  }

  /** Drops a file after the editor saved it, even within one timestamp tick. */
  forget(file: string): void {
    this.cache.delete(file);
  }
}

/**
 * Page checks remembered per file while the text is unchanged: an edit then
 * parses only the edited page, not its saved neighbours.
 */
function memoizedInspector(): LintPageInspector {
  const results = new Map<string, ReturnType<LintPageInspector>>();
  return (source) => {
    const hit = results.get(source);
    if (hit) return hit;
    const result = inspectLintPageDiagnostics(source);
    // Keep the cache bounded: forget the oldest text once it grows large.
    if (results.size >= 512) results.delete(results.keys().next().value!);
    results.set(source, result);
    return result;
  };
}

/** Direct `.jiku` files of a directory in UTF-16 order (tooling.md 4.1). */
function directoryInputs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".jiku"))
      .map((entry) => join(dir, entry.name))
      .sort();
  } catch {
    return [];
  }
}

function filePath(uri: string): string | undefined {
  return uri.startsWith("file:") ? fileURLToPath(uri) : undefined;
}

export class JikuLanguageServer {
  private readonly open = new Map<string, string>();
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly saved = new SavedFiles();
  private readonly inspect = memoizedInspector();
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
        const dir = dirname(savedPath ?? "");
        for (const uri of this.open.keys()) {
          const path = filePath(uri);
          if (uri === params.textDocument.uri || (path && dirname(path) === dir)) this.publish(uri);
        }
        return;
      }
      case "textDocument/didClose":
        this.cancel(params.textDocument.uri);
        this.open.delete(params.textDocument.uri);
        return this.send({
          jsonrpc: "2.0",
          method: "textDocument/publishDiagnostics",
          params: { uri: params.textDocument.uri, diagnostics: [] },
        });
      case "textDocument/formatting":
        return reply(this.format(params.textDocument.uri));
      default:
        if (id !== undefined)
          this.send({ jsonrpc: "2.0", id, error: { code: -32601, message: `unsupported method ${method}` } });
    }
  }

  /** Diagnostics for an open document, using the unsaved text (tooling.md 7). */
  diagnostics(uri: string): LspDiagnostic[] {
    const text = this.open.get(uri);
    if (text === undefined) return [];
    const path = filePath(uri);
    let sources: LintSource[];
    let partial = false;
    if (path) {
      // The input set is the page's directory; other files are read as saved.
      const inputs = directoryInputs(dirname(path));
      if (!inputs.includes(path)) inputs.push(path);
      sources = inputs.map((file) => (file === path ? { file, source: text } : this.saved.read(file)));
    } else {
      // An unsaved buffer has no project: check the page alone (references.md 7 rule 4).
      sources = [{ file: uri, source: text }];
      partial = true;
    }
    const self = path ?? uri;
    const bomInText = text.startsWith("﻿");
    return lintSources(sources, { partial }, this.inspect)
      .diagnostics.filter((d) => d.file === self)
      .map((d) => toLspDiagnostic(d, { bomInText }));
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

  private publish(uri: string) {
    this.cancel(uri);
    this.send({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri, diagnostics: this.diagnostics(uri) },
    });
  }

  /** One edit replacing the document with its canonical form, or none (tooling.md 7). */
  private format(uri: string) {
    const text = this.open.get(uri);
    if (text === undefined) return [];
    let formatted: string;
    try {
      formatted = formatSpecJikuSource(text);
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

if (import.meta.main) runLanguageServer();
