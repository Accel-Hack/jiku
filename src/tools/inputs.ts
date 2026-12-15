import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { hasEmbeddedJiku, isMarkdownFilePath } from "@jiku-lang/jiku/core";

export async function readUtf8File(file: string): Promise<string> {
  const bytes = await readFile(file);
  try {
    // Preserve the BOM for push and fmt; each parser handles it at its boundary.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new Error("UTF-8 として読み取れません。");
  }
}

async function listJikuInput(path: string) {
  const input = await stat(path);
  if (input.isFile()) return [path];
  if (!input.isDirectory())
    throw new Error(`${path}: ファイルまたはディレクトリを指定してください。`);
  const entries = await readdir(path, { withFileTypes: true });
  const matched: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const full = join(path, entry.name);
    if (entry.name.endsWith(".jiku")) {
      matched.push(full);
      continue;
    }
    if (isMarkdownFilePath(entry.name)) {
      try {
        const text = await readUtf8File(full);
        if (hasEmbeddedJiku(text)) matched.push(full);
      } catch {
        // Ignore unreadable or non-UTF-8 Markdown files during directory discovery.
      }
    }
  }
  return matched.sort();
}

/**
 * Expands one or more files/directories into a single input set. A file that
 * is reachable through several arguments is listed once. For fmt, keep a
 * symlink entry distinct so it can be reported without writing through it.
 */
export async function listJikuInputs(
  paths: string | readonly string[],
  options: { preserveFileSymlinks?: boolean } = {},
) {
  const files: string[] = [];
  const seen = new Set<string>();
  for (const path of typeof paths === "string" ? [paths] : paths) {
    const found = await listJikuInput(path);
    if (!found.length) throw new Error(`${path}: .jiku ファイルがありません。`);
    for (const file of found) {
      // fmt reports explicit symlinks separately from their regular targets.
      const real = options.preserveFileSymlinks
        ? join(await realpath(dirname(file)), basename(file))
        : await realpath(file);
      if (seen.has(real)) continue;
      seen.add(real);
      files.push(file);
    }
  }
  return files;
}
