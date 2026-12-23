/**
 * Local loopback HTTP server for `jiku studio [dir] [--port 4310] [--no-open]`.
 * Serves the zero-React `<jiku-spec-editor>` Studio UI over `127.0.0.1` with
 * per-session CSRF protection, canonical path traversal guards, Git HEAD
 * behavioral diff baselines, and atomic disk writes.
 */
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { hasEmbeddedJiku } from "@jiku-lang/jiku/core";
import type { JikuLocale } from "../i18n";

type StudioFileEntry = {
  path: string;
  kind: "jiku" | "markdown";
};

type StudioServerOptions = {
  rootDir: string;
  port?: number;
  locale?: JikuLocale;
  noOpen?: boolean;
};

type StudioServerHandle = {
  url: string;
  port: number;
  token: string;
  rootDir: string;
  filesCount: number;
  close: () => Promise<void>;
};

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "target",
  "dist",
  ".work",
  ".next",
  "vendor",
  "build",
]);

const MAX_BODY_BYTES = 5 * 1024 * 1024;

function escAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function normalizeRelPosix(relPath: string): string {
  return relPath.split(sep).join("/");
}

function isAllowedSpecExtension(filePath: string): boolean {
  const ext = extname(filePath).toLowerCase();
  return ext === ".jiku" || ext === ".md" || ext === ".markdown";
}

/**
 * Validates and resolves a user-supplied relative path strictly inside
 * `canonicalRoot`, rejecting traversal (`..`), absolute paths, symlink escapes,
 * and non-spec file extensions.
 */
export function resolveWorkspacePath(
  canonicalRoot: string,
  relPath: string,
  opts?: { mustExist?: boolean },
): { absPath: string; relPosix: string } | null {
  if (!relPath || relPath.includes("\0")) return null;
  const cleaned = relPath.replaceAll("\\", "/").replace(/^\/+/, "");
  if (
    relPath.startsWith("/") ||
    relPath.startsWith("\\") ||
    /^[A-Za-z]:/.test(relPath) ||
    !cleaned
  ) {
    return null;
  }
  const segments = cleaned.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) {
    return null;
  }
  if (!isAllowedSpecExtension(cleaned)) return null;

  const candidate = resolve(canonicalRoot, ...segments);
  const rootPrefix = canonicalRoot.endsWith(sep) ? canonicalRoot : `${canonicalRoot}${sep}`;

  if (existsSync(candidate)) {
    let realTarget: string;
    try {
      realTarget = realpathSync(candidate);
    } catch {
      return null;
    }
    if (!realTarget.startsWith(rootPrefix)) return null;
    return { absPath: realTarget, relPosix: normalizeRelPosix(relative(canonicalRoot, realTarget)) };
  }

  if (opts?.mustExist) return null;

  // Verify the nearest existing ancestor resides inside canonicalRoot (prevents symlink escape).
  let ancestor = dirname(candidate);
  while (!existsSync(ancestor)) {
    const parent = dirname(ancestor);
    if (parent === ancestor) return null;
    ancestor = parent;
  }
  let realAncestor: string;
  try {
    realAncestor = realpathSync(ancestor);
  } catch {
    return null;
  }
  if (realAncestor !== canonicalRoot && !realAncestor.startsWith(rootPrefix)) {
    return null;
  }
  return { absPath: candidate, relPosix: cleaned };
}

function scanWorkspaceSpecs(canonicalRoot: string): StudioFileEntry[] {
  const entries: StudioFileEntry[] = [];
  const walk = (dir: string) => {
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (item.name.startsWith(".") || SKIP_DIRS.has(item.name)) continue;
      const full = join(dir, item.name);
      if (item.isDirectory()) {
        walk(full);
      } else if (item.isFile()) {
        const ext = extname(item.name).toLowerCase();
        if (ext === ".jiku") {
          entries.push({ path: normalizeRelPosix(relative(canonicalRoot, full)), kind: "jiku" });
        } else if (ext === ".md" || ext === ".markdown") {
          try {
            const text = readFileSync(full, "utf8");
            if (hasEmbeddedJiku(text)) {
              entries.push({
                path: normalizeRelPosix(relative(canonicalRoot, full)),
                kind: "markdown",
              });
            }
          } catch {
            // Skip unreadable files
          }
        }
      }
    }
  };
  walk(canonicalRoot);
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return entries;
}

function findGitRoot(dir: string): string | null {
  try {
    const out = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out ? realpathSync(out) : null;
  } catch {
    return null;
  }
}

function readGitHeadBaseline(gitRoot: string | null, absPath: string): string | null {
  if (!gitRoot) return null;
  const rootPrefix = gitRoot.endsWith(sep) ? gitRoot : `${gitRoot}${sep}`;
  if (!absPath.startsWith(rootPrefix)) return null;
  const gitRel = normalizeRelPosix(relative(gitRoot, absPath));
  try {
    return execFileSync("git", ["show", `HEAD:${gitRel}`], {
      cwd: gitRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

function writeFileAtomic(absPath: string, content: string): void {
  const dir = dirname(absPath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = join(dir, `.jiku-studio-tmp-${process.pid}-${randomBytes(6).toString("hex")}`);
  try {
    writeFileSync(tmpPath, content, "utf8");
    renameSync(tmpPath, absPath);
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

function starterSpecTemplate(relPosix: string, template: string | undefined): string {
  const stem = basename(relPosix, extname(relPosix))
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toUpperCase() || "SPEC";
  const key = /^[A-Z]/.test(stem) ? stem : `SPEC-${stem}`;
  const isMd = extname(relPosix).toLowerCase() !== ".jiku";

  let body: string;
  if (template === "state_transitions") {
    body = `[spec ${key}] "Workflow Lifecycle"
version = 1

[[state_transitions #lifecycle]] "Order Lifecycle"
mode = single
initial = draft
terminal = [completed, cancelled]
draft -> review : "submit"
review -> completed : "approve"
review -> cancelled : "reject"
`;
  } else if (template === "permission_matrix") {
    body = `[spec ${key}] "Access Control"
version = 1

[[permission_matrix #rbac]] "Role Permissions"
[role #admin] "Admin"
[role #member] "Member"
[action] "publish"
resource = "spec"
permissions.admin = allow
permissions.member = deny
[action] "edit"
resource = "draft"
permissions.admin = allow
permissions.member = allow
`;
  } else {
    body = `[spec ${key}] "Decision Rules"
version = 1

[[decision_table #rules]] "Pricing Rules"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [< 50, >= 50]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | >= 50 => "free" |
| "free" | < 50 => "$5" |
`;
  }

  return isMd ? `# ${key}\n\n\`\`\`jiku\n${body}\`\`\`\n` : body;
}

function locateStudioBundle(): Buffer {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../studio/studio.js"), // dist/tools/studio.js -> dist/studio/studio.js
    resolve(here, "studio/studio.js"), // dist/cli.js -> dist/studio/studio.js
    resolve(here, "../../assets/studio/studio.js"), // src/tools/studio.ts -> assets/studio/studio.js
    resolve(here, "../assets/studio/studio.js"), // src/cli.ts -> assets/studio/studio.js
  ];
  for (const p of candidates) {
    if (existsSync(p)) return readFileSync(p);
  }
  throw new Error(
    'Missing Jiku Studio bundle (studio.js). Run "bun run build:studio" or "bun run build".',
  );
}

function locateWasmBytes(): Buffer {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../jiku_wasm.wasm"), // dist/tools/studio.js -> dist/jiku_wasm.wasm
    resolve(here, "jiku_wasm.wasm"), // dist/cli.js -> dist/jiku_wasm.wasm
    resolve(here, "../../wasm/jiku_wasm.wasm"), // src/tools/studio.ts -> wasm/jiku_wasm.wasm
    resolve(here, "../wasm/jiku_wasm.wasm"), // src/cli.ts -> wasm/jiku_wasm.wasm
  ];
  for (const p of candidates) {
    if (existsSync(p)) return readFileSync(p);
  }
  throw new Error('Missing jiku_wasm.wasm. Run "bun run build:wasm".');
}

function tokensEqual(expected: string, provided: string | undefined): boolean {
  if (!provided) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolvePromise(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

export function renderStudioHtml(token: string, locale: JikuLocale): string {
  return `<!doctype html>
<html lang="${escAttr(locale)}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="jiku-studio-token" content="${escAttr(token)}"/>
<meta name="jiku-studio-locale" content="${escAttr(locale)}"/>
<title>Jiku Studio</title>
<style>
:root {
  --st-bg: #f4f7fb;
  --st-surface: #ffffff;
  --st-surface-2: #f8fafc;
  --st-border: #dce4f0;
  --st-ink: #0f172a;
  --st-muted: #475569;
  --st-brand: #2449b9;
  --st-brand-soft: #eff4ff;
  --st-ok: #059669;
  --st-err: #dc2626;
}
:root[data-theme="dark"] {
  --st-bg: #0b1220;
  --st-surface: #0f172a;
  --st-surface-2: #172033;
  --st-border: #263449;
  --st-ink: #f8fafc;
  --st-muted: #94a3b8;
  --st-brand: #60a5fa;
  --st-brand-soft: #172a4a;
}
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--st-bg); color: var(--st-ink); font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
#jiku-studio-app { display: flex; flex-direction: column; min-height: 100vh; }
.st-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 18px; background: var(--st-surface); border-bottom: 1px solid var(--st-border); }
.st-brand { display: flex; align-items: center; gap: 8px; }
.st-logo { font-weight: 800; font-size: 16px; color: var(--st-brand); letter-spacing: -0.02em; }
.st-sub { font-weight: 600; font-size: 13px; color: var(--st-muted); }
.st-root-pill { padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-family: ui-monospace, Menlo, monospace; background: var(--st-brand-soft); color: var(--st-brand); border: 1px solid var(--st-border); }
.st-header-actions { display: flex; align-items: center; gap: 6px; }
.st-btn { padding: 5px 11px; border-radius: 6px; border: 1px solid var(--st-border); background: var(--st-surface); color: var(--st-ink); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
.st-btn:hover { border-color: var(--st-brand); color: var(--st-brand); }
.st-btn.is-primary { background: var(--st-brand); border-color: var(--st-brand); color: #ffffff; }
.st-new-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 18px; background: var(--st-surface-2); border-bottom: 1px solid var(--st-border); }
.st-input { padding: 6px 10px; border-radius: 6px; border: 1px solid var(--st-border); background: var(--st-surface); color: var(--st-ink); font: inherit; font-size: 12.5px; min-width: 0; }
.st-layout { flex: 1; display: grid; grid-template-columns: 270px minmax(0, 1fr); min-height: 0; }
@media (max-width: 860px) { .st-layout { grid-template-columns: minmax(0, 1fr); } .st-sidebar { max-height: 220px; border-right: 0; border-bottom: 1px solid var(--st-border); } }
.st-sidebar { display: flex; flex-direction: column; background: var(--st-surface); border-right: 1px solid var(--st-border); overflow: hidden; }
.st-sidebar-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--st-border); }
.st-sidebar-head .st-input { flex: 1; }
.st-count { font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: var(--st-surface-2); color: var(--st-muted); border: 1px solid var(--st-border); }
.st-file-list { flex: 1; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; }
.st-file-item { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; border-radius: 7px; border: 1px solid transparent; background: transparent; color: var(--st-ink); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
.st-file-item:hover { background: var(--st-surface-2); }
.st-file-item.is-active { background: var(--st-brand-soft); border-color: var(--st-brand); color: var(--st-brand); font-weight: 600; }
.st-file-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
.st-file-meta { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }
.st-kind { font-size: 10.5px; color: var(--st-muted); font-family: ui-monospace, Menlo, monospace; }
.st-dirty-dot { color: #d97706; font-size: 11px; }
.st-empty-list { padding: 14px; font-size: 12.5px; color: var(--st-muted); }
.st-main { padding: 18px; overflow-y: auto; min-width: 0; }
.st-placeholder { padding: 48px 20px; text-align: center; color: var(--st-muted); font-size: 14px; }
.st-toast { position: fixed; right: 20px; bottom: 20px; padding: 10px 16px; border-radius: 8px; background: var(--st-ink); color: #fff; font-size: 13px; font-weight: 600; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.2); z-index: 100; }
.st-toast[data-tone="ok"] { background: var(--st-ok); }
.st-toast[data-tone="error"] { background: var(--st-err); }
</style>
</head>
<body>
<div id="jiku-studio-app"><div id="studio-status" class="st-placeholder">Loading Jiku Studio...</div></div>
<script type="module" src="/assets/studio.js"></script>
</body>
</html>`;
}

function tryOpenBrowser(url: string): void {
  if (process.env.CI) return;
  try {
    const cmd =
      process.platform === "darwin"
        ? ["open", url]
        : process.platform === "win32"
          ? ["cmd", "/c", "start", "", url]
          : ["xdg-open", url];
    const child = spawn(cmd[0]!, cmd.slice(1), {
      stdio: "ignore",
      detached: true,
    });
    child.unref();
  } catch {
    // Best-effort browser launch only
  }
}

export async function startStudioServer(options: StudioServerOptions): Promise<StudioServerHandle> {
  const absInput = resolve(options.rootDir);
  if (!existsSync(absInput) || !statSync(absInput).isDirectory()) {
    throw new Error(`Studio workspace directory does not exist: ${absInput}`);
  }
  const canonicalRoot = realpathSync(absInput);
  const rootName = basename(canonicalRoot) || "workspace";
  const gitRoot = findGitRoot(canonicalRoot);
  const token = randomBytes(16).toString("hex");
  const locale = options.locale ?? "en";
  const studioJs = locateStudioBundle();
  const wasmBytes = locateWasmBytes();
  const indexHtml = renderStudioHtml(token, locale);

  const server = createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = req.method ?? "GET";
      const pathname = urlObj.pathname;

      if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(indexHtml);
        return;
      }

      if (method === "GET" && pathname === "/assets/studio.js") {
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-cache",
        });
        res.end(studioJs);
        return;
      }

      if (method === "GET" && pathname === "/assets/jiku_wasm.wasm") {
        res.writeHead(200, {
          "Content-Type": "application/wasm",
          "Cache-Control": "no-cache",
        });
        res.end(wasmBytes);
        return;
      }

      if (method === "GET" && pathname === "/api/files") {
        const files = scanWorkspaceSpecs(canonicalRoot);
        sendJson(res, 200, { rootName, files });
        return;
      }

      if (method === "GET" && pathname === "/api/file") {
        const relParam = urlObj.searchParams.get("path") ?? "";
        const resolvedPath = resolveWorkspacePath(canonicalRoot, relParam, { mustExist: true });
        if (!resolvedPath) {
          sendJson(res, 403, { error: "Forbidden or invalid workspace path" });
          return;
        }
        const source = readFileSync(resolvedPath.absPath, "utf8");
        const baselineSource = readGitHeadBaseline(gitRoot, resolvedPath.absPath);
        sendJson(res, 200, {
          path: resolvedPath.relPosix,
          source,
          baselineSource,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/file") {
        const headerToken = req.headers["x-jiku-studio-token"];
        const provided = Array.isArray(headerToken) ? headerToken[0] : headerToken;
        if (!tokensEqual(token, provided)) {
          sendJson(res, 403, { error: "Invalid or missing studio token" });
          return;
        }
        const body = (await readJsonBody(req)) as { path?: unknown; source?: unknown };
        if (typeof body.path !== "string" || typeof body.source !== "string") {
          sendJson(res, 400, { error: "Expected string fields 'path' and 'source'" });
          return;
        }
        const resolvedPath = resolveWorkspacePath(canonicalRoot, body.path);
        if (!resolvedPath) {
          sendJson(res, 403, { error: "Forbidden or invalid workspace path" });
          return;
        }
        writeFileAtomic(resolvedPath.absPath, body.source);
        sendJson(res, 200, {
          ok: true,
          path: resolvedPath.relPosix,
          bytes: Buffer.byteLength(body.source, "utf8"),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/new") {
        const headerToken = req.headers["x-jiku-studio-token"];
        const provided = Array.isArray(headerToken) ? headerToken[0] : headerToken;
        if (!tokensEqual(token, provided)) {
          sendJson(res, 403, { error: "Invalid or missing studio token" });
          return;
        }
        const body = (await readJsonBody(req)) as { path?: unknown; template?: unknown };
        if (typeof body.path !== "string") {
          sendJson(res, 400, { error: "Expected string field 'path'" });
          return;
        }
        const resolvedPath = resolveWorkspacePath(canonicalRoot, body.path);
        if (!resolvedPath) {
          sendJson(res, 403, { error: "Forbidden path or unsupported extension (.jiku / .md)" });
          return;
        }
        if (existsSync(resolvedPath.absPath)) {
          sendJson(res, 409, { error: `File already exists: ${resolvedPath.relPosix}` });
          return;
        }
        const source = starterSpecTemplate(
          resolvedPath.relPosix,
          typeof body.template === "string" ? body.template : undefined,
        );
        writeFileAtomic(resolvedPath.absPath, source);
        sendJson(res, 201, { ok: true, path: resolvedPath.relPosix, source });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    }
  });

  const requestedPort = options.port ?? 4310;
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(requestedPort, "127.0.0.1", () => {
      server.off("error", rejectListen);
      resolveListen();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : requestedPort;
  const url = `http://127.0.0.1:${actualPort}`;
  const filesCount = scanWorkspaceSpecs(canonicalRoot).length;

  if (!options.noOpen) {
    tryOpenBrowser(url);
  }

  return {
    url,
    port: actualPort,
    token,
    rootDir: canonicalRoot,
    filesCount,
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      }),
  };
}
