/**
 * Zero-dependency Model Context Protocol (MCP) server over stdio (`jiku mcp`).
 *
 * Speaks standard MCP JSON-RPC 2.0 over stdin/stdout (supporting both
 * newline-delimited JSON and `Content-Length` framed messages) and exposes
 * 5 deterministic 0-Token verification tools for AI coding agents:
 * - `jiku_lint`
 * - `jiku_diff`
 * - `jiku_format`
 * - `jiku_export`
 * - `jiku_render_svg`
 */
import { readFileSync } from "node:fs";
import packageJson from "../../package.json";
import { exportSpecToOpenApi, exportSpecToSqlDdl } from "@jiku-lang/jiku/exporters";
import { verifySpecFormal } from "@jiku-lang/jiku/formal";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { extractSpecTestOracle } from "@jiku-lang/jiku/logic";
import {
  formatJikuInput,
  formatSpecJiku,
  hasEmbeddedJiku,
  isMarkdownFilePath,
  validateJikuInput,
} from "@jiku-lang/jiku/spec-blocks";
import { renderSvgWasm, type WasmSvgOutput } from "../wasm";
import { diffSpecSources, pairSpecRevisions, type DiffSourceEntry } from "./diff";

const DEFAULT_PROTOCOL_VERSION = "2024-11-05";
const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2024-11-05", "2025-03-26", "2025-06-18"]);

export type McpMessage = {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
};

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type JikuMcpServerOptions = {
  version?: string;
  renderSvg?: (source: string) => WasmSvgOutput[];
};

export const MCP_TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: "jiku_lint",
    description:
      "Validate a .jiku or Markdown-embedded ```jiku specification and run 0-Token verification (deadlocks, forbidden invariants, decision-table conflicts/gaps, acceptance cross-execution, JSON Schema examples).",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "Raw .jiku or Markdown source text containing ```jiku blocks.",
        },
        path: {
          type: "string",
          description: "Path to a local .jiku or .md file (used when source is omitted).",
        },
        filename: {
          type: "string",
          description: "Optional virtual filename (e.g. 'order-spec.md') for Markdown spec_key derivation.",
        },
        allow_tbd: {
          type: "boolean",
          description: "Allow unresolved `?` TBD markers without failing validation (default: true).",
        },
        locale: {
          type: "string",
          enum: ["en", "ja"],
          description: "Diagnostic language ('en' default, or 'ja').",
        },
      },
    },
  },
  {
    name: "jiku_verify",
    description:
      "Run full formal verification on a .jiku or Markdown specification: symbolic decision-table proofs, ROBDD/BFS temporal state-machine proofs, cross-block guard/RBAC/SoD/DB-enum verification, and model-checked CEGIS repair hints.",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "Raw .jiku or Markdown source text containing ```jiku blocks.",
        },
        path: {
          type: "string",
          description: "Path to a local .jiku or .md file (used when source is omitted).",
        },
        filename: {
          type: "string",
          description: "Optional virtual filename (e.g. 'order-spec.md') for Markdown spec_key derivation.",
        },
        allow_tbd: {
          type: "boolean",
          description: "Allow unresolved `?` TBD markers without failing validation (default: true).",
        },
        locale: {
          type: "string",
          enum: ["en", "ja"],
          description: "Diagnostic language ('en' default, or 'ja').",
        },
        include_repairs: {
          type: "boolean",
          description: "Include model-checked CEGIS minimal repair hints for detected violations (default: true).",
        },
      },
    },
  },
  {
    name: "jiku_diff",
    description:
      "Return structuredContent with before/after validation, diff, complete, unchecked, authorReason, actions and approvals. Compute a semantic and behavioral diff between two versions of a .jiku or Markdown-embedded ```jiku specification (state transitions, decision table rules, permission escalations/revocations).",
    inputSchema: {
      type: "object",
      properties: {
        change_reason: { type: "string", description: "Author-provided intent. Treated as unverified context." },
        before: { type: "string", description: "Before specification source (.jiku or Markdown)." },
        after: { type: "string", description: "After specification source (.jiku or Markdown)." },
        before_path: { type: "string", description: "Path to the before file (used when before is omitted)." },
        after_path: { type: "string", description: "Path to the after file (used when after is omitted)." },
        before_filename: { type: "string", description: "Optional filename hint for before source." },
        after_filename: { type: "string", description: "Optional filename hint for after source." },
      },
    },
  },
  {
    name: "jiku_format",
    description:
      "Format a .jiku file or all ```jiku fences inside a Markdown file into canonical Jiku syntax while preserving surrounding Markdown prose.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", description: "Raw .jiku or Markdown source text." },
        path: { type: "string", description: "Path to a local .jiku or .md file (used when source is omitted)." },
        filename: { type: "string", description: "Optional filename hint (e.g. 'spec.md')." },
      },
    },
  },
  {
    name: "jiku_export",
    description:
      "Export a validated .jiku or Markdown-embedded ```jiku specification to OpenAPI 3.1 (YAML/JSON), PostgreSQL SQL DDL, or an executable test oracle JSON.",
    inputSchema: {
      type: "object",
      required: ["target"],
      properties: {
        source: { type: "string", description: "Raw .jiku or Markdown source text." },
        path: { type: "string", description: "Path to a local .jiku or .md file (used when source is omitted)." },
        filename: { type: "string", description: "Optional filename hint." },
        target: {
          type: "string",
          enum: ["openapi", "sql", "oracle"],
          description: "Target export format.",
        },
        format: {
          type: "string",
          enum: ["yaml", "json"],
          description: "Output serialization for openapi target (default: yaml).",
        },
      },
    },
  },
  {
    name: "jiku_render_svg",
    description:
      "Render standalone zero-React inline SVG diagrams for state_transitions, decision_table and supported x-chart blocks in a .jiku or Markdown specification.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", description: "Raw .jiku or Markdown source text." },
        path: { type: "string", description: "Path to a local .jiku or .md file (used when source is omitted)." },
        filename: { type: "string", description: "Optional filename hint." },
      },
    },
  },
];

function toolOk(text: string) {
  return { content: [{ type: "text", text }], isError: false };
}

function toolErr(message: string) {
  return { content: [{ type: "text", text: message }], isError: true };
}

function resolveInput(
  args: Record<string, unknown>,
  sourceKey: string,
  pathKey: string,
  filenameKey: string,
): { source: string; filename?: string } | { error: string } {
  const explicitFilename = typeof args[filenameKey] === "string" ? (args[filenameKey] as string) : undefined;
  if (typeof args[sourceKey] === "string") {
    return { source: args[sourceKey] as string, ...(explicitFilename ? { filename: explicitFilename } : {}) };
  }
  if (typeof args[pathKey] === "string") {
    const filePath = args[pathKey] as string;
    try {
      const source = readFileSync(filePath, "utf8");
      return { source, filename: explicitFilename ?? filePath };
    } catch (err) {
      return { error: `Failed to read '${filePath}': ${err instanceof Error ? err.message : String(err)}` };
    }
  }
  return { error: `Either '${sourceKey}' or '${pathKey}' must be provided.` };
}

function effectiveFilePath(filename: string | undefined, source: string): string {
  if (filename) return filename;
  return hasEmbeddedJiku(source) ? "spec.md" : "spec.jiku";
}

export class JikuMcpServer {
  private readonly version: string;
  private readonly renderSvg: (source: string) => WasmSvgOutput[];

  constructor(options: JikuMcpServerOptions = {}) {
    this.version = options.version ?? packageJson.version;
    this.renderSvg = options.renderSvg ?? renderSvgWasm;
  }

  handleMessage(message: McpMessage): McpMessage | null {
    if (typeof message !== "object" || message === null || Array.isArray(message)) {
      return {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid JSON-RPC request" },
      };
    }

    const { id, method, params } = message;
    if (id === undefined) {
      // Notifications expect no response.
      return null;
    }

    switch (method) {
      case "initialize": {
        const requested =
          typeof params?.protocolVersion === "string" ? params.protocolVersion : DEFAULT_PROTOCOL_VERSION;
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested)
          ? requested
          : DEFAULT_PROTOCOL_VERSION;
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "jiku", version: this.version },
          },
        };
      }
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      case "tools/list":
        return { jsonrpc: "2.0", id, result: { tools: MCP_TOOL_DEFINITIONS } };
      case "tools/call": {
        const name = typeof params?.name === "string" ? params.name : "";
        const args =
          params?.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {};
        return { jsonrpc: "2.0", id, result: this.callTool(name, args) };
      }
      default:
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Method not found: ${method ?? "(none)"}` },
        };
    }
  }

  private callTool(name: string, args: Record<string, unknown>) {
    switch (name) {
      case "jiku_lint": {
        const resolved = resolveInput(args, "source", "path", "filename");
        if ("error" in resolved) return toolErr(resolved.error);
        const allowTbd = typeof args.allow_tbd === "boolean" ? args.allow_tbd : true;
        const locale = args.locale === "ja" ? "ja" : "en";
        const filePath = effectiveFilePath(resolved.filename, resolved.source);
        const res = validateJikuInput(resolved.source, { allowTbd, filePath });
        const warnings = res.document
          ? collectSpecLintWarnings(res.document, { locale })
          : [];
        return toolOk(
          JSON.stringify(
            {
              valid: res.valid,
              specKey: res.document?.spec_key ?? null,
              title: res.document?.title ?? null,
              blockCount: res.document?.blocks.length ?? 0,
              diagnostics: res.diagnostics,
              warnings,
              tbdItems: res.tbdItems,
            },
            null,
            2,
          ),
        );
      }
      case "jiku_verify": {
        const resolved = resolveInput(args, "source", "path", "filename");
        if ("error" in resolved) return toolErr(resolved.error);
        const allowTbd = typeof args.allow_tbd === "boolean" ? args.allow_tbd : true;
        const locale = args.locale === "ja" ? "ja" : "en";
        const includeRepairs =
          typeof args.include_repairs === "boolean" ? args.include_repairs : true;
        const filePath = effectiveFilePath(resolved.filename, resolved.source);
        const res = validateJikuInput(resolved.source, { allowTbd, filePath });
        const warnings = res.document
          ? collectSpecLintWarnings(res.document, { locale })
          : [];
        const formal = res.document
          ? verifySpecFormal(res.document, { includeRepairs })
          : null;
        const complete = res.valid && (formal?.complete ?? false);
        const verdict = !res.valid
          ? "failed"
          : (formal?.verdict ?? "verified") === "verified" && warnings.length === 0
            ? "verified"
            : (formal?.verdict ?? "verified") === "incomplete"
              ? "incomplete"
              : warnings.length > 0 || formal?.verdict === "failed"
                ? "failed"
                : "verified";
        const payload = {
          valid: res.valid,
          verdict,
          complete,
          specKey: res.document?.spec_key ?? null,
          title: res.document?.title ?? null,
          diagnostics: res.diagnostics,
          warnings,
          tbdItems: res.tbdItems,
          decisionTables: formal?.decisionTables ?? [],
          stateMachines: formal?.stateMachines ?? [],
          crossBlock: formal?.crossBlock ?? null,
          repairs: formal?.repairs ?? [],
          unchecked: formal?.unchecked ?? [],
        };
        return {
          ...toolOk(JSON.stringify(payload, null, 2)),
          structuredContent: payload,
        };
      }
      case "jiku_diff": {
        if (args.change_reason !== undefined && typeof args.change_reason !== "string") return toolErr("change_reason must be a string");
        const beforeRes = resolveInput(args, "before", "before_path", "before_filename");
        if ("error" in beforeRes) return toolErr(beforeRes.error);
        const afterRes = resolveInput(args, "after", "after_path", "after_filename");
        if ("error" in afterRes) return toolErr(afterRes.error);
        const beforeFile = effectiveFilePath(beforeRes.filename, beforeRes.source);
        const afterFile = effectiveFilePath(afterRes.filename, afterRes.source);
        const pair = pairSpecRevisions(
          { file: beforeFile, source: beforeRes.source },
          { file: afterFile, source: afterRes.source },
        );
        const report = diffSpecSources(pair.before, pair.after);
        const verify = ({ file, source, implicitSpecKey }: DiffSourceEntry) => {
          const v = validateJikuInput(source, { filePath: file, specKey: implicitSpecKey, allowTbd: true });
          return {
            valid: v.valid, diagnostics: v.diagnostics, tbdItems: v.tbdItems,
            warnings: v.document ? collectSpecLintWarnings(v.document, { locale: "en" }) : [],
          };
        };
        return {
          ...toolOk(JSON.stringify(report, null, 2)),
          structuredContent: {
            before: verify(pair.before[0]!),
            after: verify(pair.after[0]!),
            complete: report.review.complete,
            unchecked: report.review.unchecked,
            approvals: report.review.approvals,
            authorReason: args.change_reason ?? null,
            actions: report.review.findings.map(f => ({
              blockId: f.blockId, reason: f.reason, evidence: f.example, trace: f.trace,
              requiresApproval: f.impact === "breaking" || report.review.approvals.includes(f.reason),
              suggestion: suggestion(f.reason, f.impact),
            })),
            diff: report,
          },
        };
      }
      case "jiku_format": {
        const resolved = resolveInput(args, "source", "path", "filename");
        if ("error" in resolved) return toolErr(resolved.error);
        const filePath = effectiveFilePath(resolved.filename, resolved.source);
        try {
          const formatted = formatJikuInput(resolved.source, { filePath });
          return toolOk(formatted);
        } catch (err) {
          return toolErr(err instanceof Error ? err.message : String(err));
        }
      }
      case "jiku_export": {
        const resolved = resolveInput(args, "source", "path", "filename");
        if ("error" in resolved) return toolErr(resolved.error);
        const target = typeof args.target === "string" ? args.target : "";
        if (!target) {
          return toolErr("Missing required argument 'target' (openapi | sql | oracle).");
        }
        const format = typeof args.format === "string" ? args.format : "yaml";
        const filePath = effectiveFilePath(resolved.filename, resolved.source);
        const res = validateJikuInput(resolved.source, { allowTbd: true, filePath });
        if (!res.document) {
          return toolErr(JSON.stringify({ diagnostics: res.diagnostics }, null, 2));
        }
        if (target === "openapi") {
          if (format !== "yaml" && format !== "json") {
            return toolErr(`Unsupported openapi format '${format}' (expected 'yaml' or 'json').`);
          }
          return toolOk(exportSpecToOpenApi([res.document], { format }).text);
        }
        if (target === "sql") {
          return toolOk(exportSpecToSqlDdl([res.document]).sql);
        }
        if (target === "oracle") {
          return toolOk(JSON.stringify(extractSpecTestOracle(res.document), null, 2));
        }
        return toolErr(`Unsupported export target '${target}' (expected 'openapi', 'sql', or 'oracle').`);
      }
      case "jiku_render_svg": {
        const resolved = resolveInput(args, "source", "path", "filename");
        if ("error" in resolved) return toolErr(resolved.error);
        const filePath = effectiveFilePath(resolved.filename, resolved.source);
        const res = validateJikuInput(resolved.source, { allowTbd: false, filePath });
        if (!res.document) {
          return toolErr(JSON.stringify({ diagnostics: res.diagnostics }, null, 2));
        }
        const jikuSource = isMarkdownFilePath(filePath)
          ? formatSpecJiku(res.document)
          : resolved.source;
        const svgs = this.renderSvg(jikuSource);
        const rendered = new Set(svgs.map(svg => svg.block_id));
        const missing = res.document.blocks.filter(b => b.type === "x-chart" && !rendered.has(b.id));
        if (missing.length) return toolErr("Could not render " + missing.map(b => "#" + b.id).join(", "));
        return toolOk(JSON.stringify(svgs, null, 2));
      }
      default:
        return toolErr(`Unknown Jiku MCP tool: ${name}`);
    }
  }
}

/**
 * Starts the stdio MCP JSON-RPC 2.0 server until stdin closes.
 * Accepts both newline-delimited JSON (standard MCP stdio) and Content-Length framing.
 */
export function runMcpServer(options: JikuMcpServerOptions = {}): Promise<void> {
  const server = new JikuMcpServer(options);
  return new Promise((resolveDone) => {
    let buffer = Buffer.alloc(0);

    const writeReply = (framing: "ndjson" | "content-length", reply: McpMessage) => {
      const jsonText = JSON.stringify(reply);
      if (framing === "content-length") {
        const bytes = Buffer.from(jsonText, "utf8");
        process.stdout.write(`Content-Length: ${bytes.length}\r\n\r\n`);
        process.stdout.write(bytes);
      } else {
        process.stdout.write(`${jsonText}\n`);
      }
    };

    const drain = () => {
      for (;;) {
        // Trim leading blank lines / whitespace.
        let skip = 0;
        while (skip < buffer.length && (buffer[skip] === 0x0a || buffer[skip] === 0x0d)) {
          skip += 1;
        }
        if (skip > 0) buffer = buffer.subarray(skip);
        if (buffer.length === 0) return;

        // Detect Content-Length header vs NDJSON line.
        const headPreview = buffer.subarray(0, Math.min(buffer.length, 32)).toString("ascii");
        if (/^Content-Length:/i.test(headPreview)) {
          const headerEnd = buffer.indexOf("\r\n\r\n");
          if (headerEnd < 0) return;
          const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, headerEnd).toString("ascii"));
          const start = headerEnd + 4;
          if (!match) {
            buffer = buffer.subarray(start);
            continue;
          }
          const len = Number(match[1]);
          if (buffer.length < start + len) return;
          const raw = buffer.subarray(start, start + len).toString("utf8");
          buffer = buffer.subarray(start + len);
          try {
            const reply = server.handleMessage(JSON.parse(raw) as McpMessage);
            if (reply) writeReply("content-length", reply);
          } catch {
            // Skip malformed JSON frames cleanly.
          }
          continue;
        }

        const nl = buffer.indexOf(0x0a);
        if (nl < 0) return;
        const line = buffer.subarray(0, nl).toString("utf8").trim();
        buffer = buffer.subarray(nl + 1);
        if (!line) continue;
        try {
          const reply = server.handleMessage(JSON.parse(line) as McpMessage);
          if (reply) writeReply("ndjson", reply);
        } catch {
          // Skip malformed JSON lines cleanly.
        }
      }
    };

    process.stdin.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      drain();
    });
    process.stdin.on("end", () => {
      if (buffer.length > 0) {
        const tail = buffer.toString("utf8").trim();
        if (tail.startsWith("{")) {
          try {
            const reply = server.handleMessage(JSON.parse(tail) as McpMessage);
            if (reply) writeReply("ndjson", reply);
          } catch {
            // Ignore trailing garbage.
          }
        }
      }
      resolveDone();
    });
    process.stdin.resume();
  });
}

function suggestion(reason: string, impact: string): string {
  if (reason.includes("invariant")) return "Restore the approved invariant and guard the failing transition";
  if (reason.startsWith("permission_")) return "Restore the previous grant and confirm the role with its owner";
  if (reason.startsWith("api_")) return "Keep the old contract or introduce a versioned endpoint";
  if (impact === "incomplete") return "Resolve the comparison limit before approving";
  if (reason === "outcome_changed") return "Check the changed boundary against the approved result";
  return "Verify the previous behavior with affected callers";
}
