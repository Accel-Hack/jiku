import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSite } from "./build";

const SITE_ROOT = resolve(import.meta.dir, "..");
const DIST_DIR = join(SITE_ROOT, "dist");
const PORT = Number(process.env.PORT ?? "4321");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".jiku": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
};

function contentTypeFor(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  if (dot === -1) return "application/octet-stream";
  return MIME_TYPES[filePath.slice(dot).toLowerCase()] ?? "application/octet-stream";
}

function resolveStaticFile(pathname: string): { filePath: string; status: number } | { redirect: string } {
  const decoded = decodeURIComponent(pathname);
  if (decoded === "/ja" || decoded === "/ja/") return { redirect: "/" };
  if (decoded === "/spec" || decoded === "/spec/") return { redirect: "/docs/" };
  if (decoded === "/en/spec" || decoded === "/en/spec/") return { redirect: "/en/docs/" };

  const safePath = resolve(DIST_DIR, `.${decoded}`);
  if (!safePath.startsWith(DIST_DIR)) {
    return { filePath: join(DIST_DIR, "404.html"), status: 404 };
  }

  if (existsSync(safePath)) {
    const st = statSync(safePath);
    if (st.isFile()) {
      return { filePath: safePath, status: 200 };
    }
    if (st.isDirectory()) {
      if (!decoded.endsWith("/")) {
        return { redirect: `${decoded}/` };
      }
      const indexFile = join(safePath, "index.html");
      if (existsSync(indexFile)) {
        return { filePath: indexFile, status: 200 };
      }
    }
  }

  const htmlFallback = `${safePath}.html`;
  if (existsSync(htmlFallback)) {
    return { filePath: htmlFallback, status: 200 };
  }

  return { filePath: join(DIST_DIR, "404.html"), status: 404 };
}

if (!existsSync(join(DIST_DIR, "index.html")) || process.env.SKIP_BUILD !== "1") {
  await buildSite(DIST_DIR);
}

const server = Bun.serve({
  port: PORT,
  fetch(req) {
    const url = new URL(req.url);
    const resolved = resolveStaticFile(url.pathname);
    if ("redirect" in resolved) {
      return Response.redirect(new URL(resolved.redirect, url), 301);
    }
    const file = Bun.file(resolved.filePath);
    return new Response(file, {
      status: resolved.status,
      headers: {
        "Content-Type": contentTypeFor(resolved.filePath),
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
});

console.log(`[jiku-site] Preview server running at http://localhost:${server.port}`);
