// @ts-check
/**
 * The part of the VS Code extension that does not depend on VS Code: finding
 * the language server, starting it, and speaking LSP to it over stdio
 * (Content-Length framing). Kept free of dependencies so the extension needs
 * no install or build step.
 */
"use strict";
const { spawn } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

/** Where the server entry point can live, relative to a workspace folder. */
const serverCandidates = [
  ["node_modules", "@jiku-lang", "jiku", "src", "tools", "lsp.ts"],
  ["src", "tools", "lsp.ts"],
];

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

  /** Starts the server and completes the initialize handshake. */
  async start() {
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
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    const result = await this.request("initialize", { processId: process.pid, rootUri: null, capabilities: {} });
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
    return new Promise((resolve, reject) => {
      if (!this.child) return reject(new Error("jiku language server is not running"));
      this.pending.set(id, { resolve, reject });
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
    const exited = new Promise((resolve) => child.once("exit", resolve));
    try {
      await this.request("shutdown", null);
      this.notify("exit", null);
    } catch {
      child.kill();
    }
    await exited;
  }
}

module.exports = { JikuClient, createReader, findServer, frame };
