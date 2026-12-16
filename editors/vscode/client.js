// @ts-check
/**
 * The part of the VS Code extension that does not depend on VS Code: finding
 * the language server (workspace TS/JS or native `jiku lsp`), starting it, and
 * speaking LSP over stdio (Content-Length framing). Kept free of dependencies
 * so the extension needs no install or build step.
 */
"use strict";
const { execFile, spawn } = require("node:child_process");
const { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { dirname, join, resolve } = require("node:path");

/** Where the JS/TS server entry point can live, relative to a workspace folder. */
const serverCandidates = [
  ["node_modules", "@jiku-lang", "jiku", "dist", "tools", "lsp.js"],
  ["node_modules", "@jiku-lang", "jiku", "src", "tools", "lsp.ts"],
  ["src", "tools", "lsp.ts"],
];

/**
 * Returns true when Markdown text contains at least one fenced ```jiku or ~~~jiku block.
 * @param {string} text
 * @returns {boolean}
 */
function hasEmbeddedJikuFence(text) {
  return /(?:^|\r?\n)\s{0,3}(?:`{3,}|~{3,})\s*jiku\b/i.test(text);
}

/**
 * The server script to run: the configured path, else the first workspace
 * folder that has @jiku-lang/jiku installed or is the jiku repository.
 * @param {readonly string[]} folders
 * @param {string | undefined} configured
 * @returns {string | undefined}
 */
function findServer(folders, configured) {
  if (configured) return configured;
  for (const folder of folders) {
    for (const parts of serverCandidates) {
      const path = join(folder, ...parts);
      if (!existsSync(path)) continue;
      if (parts[0] === "src" && !isJikuPackage(folder)) continue;
      return path;
    }
  }
  return undefined;
}

/**
 * Locates a native `jiku` executable on PATH (for zero-runtime `jiku lsp`).
 * @param {string | undefined} pathEnv
 * @returns {string | undefined}
 */
function findNativeBinary(pathEnv = process.env.PATH) {
  if (!pathEnv) return undefined;
  const sep = process.platform === "win32" ? ";" : ":";
  const names = process.platform === "win32" ? ["jiku.exe", "jiku.cmd", "jiku"] : ["jiku"];
  for (const dir of pathEnv.split(sep)) {
    if (!dir) continue;
    for (const name of names) {
      const full = join(dir, name);
      if (existsSync(full)) return full;
    }
  }
  return undefined;
}

/**
 * Resolves the command and arguments used to launch the Jiku language server.
 * Supports:
 * 1. Configured script (`.ts` / `.js`) or native binary (`jiku`)
 * 2. Workspace `node_modules/@jiku-lang/jiku` (`dist/tools/lsp.js` or `src/tools/lsp.ts`)
 * 3. Native `jiku lsp` executable on PATH (zero Node/Bun dependency)
 * @param {readonly string[]} folders
 * @param {string | undefined} configuredPath
 * @param {string | undefined} configuredRuntime
 * @returns {{ command: string, args: string[], serverPath?: string, isNative: boolean } | undefined}
 */
function resolveServerLaunch(folders, configuredPath, configuredRuntime) {
  const server = findServer(folders, configuredPath);
  if (server) {
    if (!/\.(?:[cm]?[jt]s)$/i.test(server)) {
      return { command: server, args: ["lsp"], serverPath: server, isNative: true };
    }
    const isJs = /\.(?:[cm]?js)$/i.test(server);
    const runtime = configuredRuntime || (isJs ? "node" : "bun");
    return { command: runtime, args: [server], serverPath: server, isNative: false };
  }
  const nativeBin = findNativeBinary();
  if (nativeBin) {
    return { command: nativeBin, args: ["lsp"], serverPath: undefined, isNative: true };
  }
  return undefined;
}

/**
 * Locates `visual/preview.ts` or `visual/preview.js` adjacent to a resolved LSP script path.
 * @param {string} serverPath
 * @returns {string | undefined}
 */
function findRenderer(serverPath) {
  const candidate = resolve(dirname(serverPath), "..", "visual", "preview.ts");
  if (existsSync(candidate)) return candidate;
  const jsCandidate = resolve(dirname(serverPath), "..", "visual", "preview.js");
  return existsSync(jsCandidate) ? jsCandidate : undefined;
}

/**
 * Renders unsaved `.jiku` or Markdown-embedded `.md` source text into standalone HTML
 * via `src/visual/preview.ts` (or `dist/visual/preview.js`) for VS Code's live preview panel,
 * preserving sibling `assets/` if present.
 * @param {string} runtime
 * @param {string} rendererScript
 * @param {string | undefined} sourceFilePath
 * @param {string} text
 * @returns {Promise<string>}
 */
function renderPreviewHtml(runtime, rendererScript, sourceFilePath, text) {
  return new Promise((resolveHtml, rejectHtml) => {
    const dir = mkdtempSync(join(tmpdir(), "jiku-preview-"));
    const isMarkdown =
      (sourceFilePath ? /\.(?:md|markdown)$/i.test(sourceFilePath) : false) ||
      hasEmbeddedJikuFence(text);
    const inputPath = join(dir, isMarkdown ? "preview.md" : "preview.jiku");
    const outputPath = join(dir, "preview.html");
    const cleanup = () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors on temp directories.
      }
    };
    try {
      writeFileSync(inputPath, text, "utf8");
      if (sourceFilePath) {
        const assetsDir = join(dirname(sourceFilePath), "assets");
        if (existsSync(assetsDir)) {
          try {
            symlinkSync(assetsDir, join(dir, "assets"), "dir");
          } catch {
            // Optional asset symlink failed; render continues without assets.
          }
        }
      }
    } catch (error) {
      cleanup();
      return rejectHtml(error);
    }
    execFile(runtime, [rendererScript, inputPath, outputPath], { maxBuffer: 16 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (error) {
        cleanup();
        return rejectHtml(new Error((stderr || error.message).trim()));
      }
      try {
        const html = readFileSync(outputPath, "utf8");
        cleanup();
        resolveHtml(html);
      } catch (readErr) {
        cleanup();
        rejectHtml(readErr);
      }
    });
  });
}

/**
 * Renders unsaved `.jiku` or Markdown-embedded `.md` source text into standalone HTML
 * directly via the Pure Rust native `jiku preview <in> <out>` binary (zero Node/Bun runtime).
 * @param {string} jikuBinary
 * @param {string | undefined} sourceFilePath
 * @param {string} text
 * @returns {Promise<string>}
 */
function renderNativePreviewHtml(jikuBinary, sourceFilePath, text) {
  return new Promise((resolveHtml, rejectHtml) => {
    const dir = mkdtempSync(join(tmpdir(), "jiku-native-preview-"));
    const isMarkdown =
      (sourceFilePath ? /\.(?:md|markdown)$/i.test(sourceFilePath) : false) ||
      hasEmbeddedJikuFence(text);
    const inputPath = join(dir, isMarkdown ? "preview.md" : "preview.jiku");
    const outputPath = join(dir, "preview.html");
    const cleanup = () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors on temp directories.
      }
    };
    try {
      writeFileSync(inputPath, text, "utf8");
    } catch (error) {
      cleanup();
      return rejectHtml(error);
    }
    execFile(jikuBinary, ["preview", inputPath, outputPath], { maxBuffer: 16 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (error) {
        cleanup();
        return rejectHtml(new Error((stderr || error.message).trim()));
      }
      try {
        const html = readFileSync(outputPath, "utf8");
        cleanup();
        resolveHtml(html);
      } catch (readErr) {
        cleanup();
        rejectHtml(readErr);
      }
    });
  });
}

/** @param {string} folder */
function isJikuPackage(folder) {
  try {
    return JSON.parse(readFileSync(join(folder, "package.json"), "utf8")).name === "@jiku-lang/jiku";
  } catch {
    return false;
  }
}

/** @param {object} message */
function frame(message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"), body]);
}

/**
 * Splits a byte stream into LSP messages.
 * @param {(message: any) => void} onMessage
 */
function createReader(onMessage) {
  let buffer = Buffer.alloc(0);
  /** @param {Buffer} chunk */
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;
      const match = /Content-Length: *(\d+)/i.exec(buffer.subarray(0, headerEnd).toString("ascii"));
      const start = headerEnd + 4;
      if (!match) {
        buffer = buffer.subarray(start);
        continue;
      }
      const length = Number(match[1]);
      if (buffer.length < start + length) return;
      const body = buffer.subarray(start, start + length).toString("utf8");
      buffer = buffer.subarray(start + length);
      try {
        onMessage(JSON.parse(body));
      } catch {
        // A body that is not JSON is skipped; the next message is still read.
      }
    }
  };
}

/**
 * @typedef {{ range: { start: { line: number, character: number }, end: { line: number, character: number } }, severity: 1 | 2 | 3, code: string, source: string, message: string }} LspDiagnostic
 * @typedef {{
 *   onDiagnostics: (uri: string, diagnostics: LspDiagnostic[]) => void,
 *   onLog?: (text: string) => void,
 *   onExit?: (code: number | null) => void,
 * }} ClientEvents
 */

class JikuClient {
  /**
   * @param {string} command
   * @param {readonly string[]} args
   * @param {ClientEvents} events
   */
  constructor(command, args, events) {
    this.command = command;
    this.args = args;
    this.events = events;
    this.next = 1;
    /** @type {Map<number, { resolve: (value: any) => void, reject: (error: Error) => void }>} */
    this.pending = new Map();
    /** @type {import("node:child_process").ChildProcessWithoutNullStreams | undefined} */
    this.child = undefined;
  }

  /**
   * Starts the server and completes the initialize handshake.
   * @param {string | null} [rootUri]
   */
  async start(rootUri = null) {
    const child = spawn(this.command, [...this.args], { stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    child.stdout.on("data", createReader((message) => this.receive(message)));
    child.stderr.on("data", (chunk) => this.events.onLog?.(String(chunk)));
    child.on("exit", (code) => {
      for (const waiter of this.pending.values()) waiter.reject(new Error("jiku language server exited"));
      this.pending.clear();
      this.child = undefined;
      this.events.onExit?.(code);
    });
    await new Promise((resolveSpawn, rejectSpawn) => {
      child.once("spawn", resolveSpawn);
      child.once("error", rejectSpawn);
    });
    const result = await this.request("initialize", { processId: process.pid, rootUri, capabilities: {} });
    this.notify("initialized", {});
    return result;
  }

  /**
   * @param {string} method
   * @param {unknown} params
   * @returns {Promise<any>}
   */
  request(method, params) {
    const id = this.next++;
    return new Promise((resolveReq, rejectReq) => {
      if (!this.child) return rejectReq(new Error("jiku language server is not running"));
      this.pending.set(id, { resolve: resolveReq, reject: rejectReq });
      this.child.stdin.write(frame({ jsonrpc: "2.0", id, method, params }));
    });
  }

  /**
   * @param {string} method
   * @param {unknown} params
   */
  notify(method, params) {
    this.child?.stdin.write(frame({ jsonrpc: "2.0", method, params }));
  }

  /** @param {any} message */
  receive(message) {
    if (message.id !== undefined && message.method === undefined) {
      const waiter = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) waiter?.reject(new Error(message.error.message));
      else waiter?.resolve(message.result);
    } else if (message.method === "textDocument/publishDiagnostics") {
      this.events.onDiagnostics(message.params.uri, message.params.diagnostics);
    } else if (message.method === "window/logMessage") {
      this.events.onLog?.(message.params.message);
    }
  }

  /** Asks the server to shut down and waits for it to exit. */
  async stop() {
    const child = this.child;
    if (!child) return;
    const exited = new Promise((resolveExit) => child.once("exit", resolveExit));
    try {
      await this.request("shutdown", null);
      this.notify("exit", null);
    } catch {
      child.kill();
    }
    await exited;
  }
}

module.exports = {
  JikuClient,
  createReader,
  findNativeBinary,
  findRenderer,
  findServer,
  frame,
  hasEmbeddedJikuFence,
  renderNativePreviewHtml,
  renderPreviewHtml,
  resolveServerLaunch,
};
