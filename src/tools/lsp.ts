/**
 * A minimal Language Server Protocol server for `.jiku` files (tooling.md 7):
 * diagnostics while editing and whole-document formatting.
 *
 *   bun src/tools/lsp.ts      # speaks LSP over stdin/stdout
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatSpecJikuSource } from "@jiku-lang/jiku/spec-blocks";
import type { JikuSpan } from "../core/types";
import type { JikuToolDiagnostic } from "./diagnostics";
import { type LintSource, lintSources } from "./lint";

type Position = { line: number; character: number };
type Range = { start: Position; end: Position };

export type LspDiagnostic = {
  range: Range;
  severity: 1 | 2 | 3;
  code: string;
  source: "jiku";
  message: string;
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

function readSaved(file: string): LintSource {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
    return { file, source: text };
  } catch {
    return { file, readError: new Error("UTF-8 として読み取れません。") };
  }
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
  private shutdownRequested = false;

  constructor(private readonly send: (message: LspMessage) => void) {}

  /** Exit status for the `exit` notification: 0 only after `shutdown`. */
  get exitCode(): number {
    return this.shutdownRequested ? 0 : 1;
  }

  handle(message: LspMessage): void {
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
      case "textDocument/didOpen":
        this.open.set(params.textDocument.uri, params.textDocument.text);
        return this.publish(params.textDocument.uri);
      case "textDocument/didChange": {
        const text = params.contentChanges.at(-1)?.text;
        if (typeof text === "string") this.open.set(params.textDocument.uri, text);
        return this.publish(params.textDocument.uri);
      }
      case "textDocument/didSave": {
        // Other open pages read this file's saved content for reference checks.
        const dir = dirname(filePath(params.textDocument.uri) ?? "");
        for (const uri of this.open.keys()) {
          const path = filePath(uri);
          if (uri === params.textDocument.uri || (path && dirname(path) === dir)) this.publish(uri);
        }
        return;
      }
      case "textDocument/didClose":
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
      sources = inputs.map((file) => (file === path ? { file, source: text } : readSaved(file)));
    } else {
      // An unsaved buffer has no project: check the page alone (references.md 7 rule 4).
      sources = [{ file: uri, source: text }];
      partial = true;
    }
    const self = path ?? uri;
    const bomInText = text.startsWith("﻿");
    return lintSources(sources, { partial })
      .diagnostics.filter((d) => d.file === self)
      .map((d) => toLspDiagnostic(d, { bomInText }));
  }

  private publish(uri: string) {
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
  const server = new JikuLanguageServer((message) => {
    const body = Buffer.from(JSON.stringify(message), "utf8");
    output.write(`Content-Length: ${body.length}\r\n\r\n`);
    output.write(body);
  });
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
      const message = JSON.parse(buffer.subarray(start, start + length).toString("utf8")) as LspMessage;
      buffer = buffer.subarray(start + length);
      if (message.method === "exit") return exit(server.exitCode);
      server.handle(message);
    }
  });
  input.on("end", () => exit(server.exitCode));
}

if (import.meta.main) runLanguageServer();
