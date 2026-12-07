import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
const pkg = JSON.parse(read("package.json")) as { exports: Record<string, string> };
const entryFiles = new Set(Object.values(pkg.exports).map((p) => p.replace(/^\.\//, "")));

const sourceFiles = [...new Bun.Glob("src/**/*.{ts,tsx}").scanSync(root)].sort();
const allCode = [
  ...sourceFiles,
  ...new Bun.Glob("test/**/*.{ts,tsx}").scanSync(root),
  ...new Bun.Glob("native/test/**/*.ts").scanSync(root),
  ...new Bun.Glob("src/**/*.js").scanSync(root),
  "native/build.rs",
].map((file) => [file, read(file)] as const);

function exportedNames(text: string): string[] {
  const names = [
    ...text.matchAll(
      /^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm,
    ),
  ].map((m) => m[1]!);
  for (const m of text.matchAll(/^export\s*\{([^}]*)\}\s*;?$/gm)) {
    for (const part of m[1]!.split(",")) {
      const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop();
      if (name) names.push(name);
    }
  }
  return names;
}

// Internal modules export only what another module uses. Public entry points
// (package.json "exports") are the package API and are checked separately.
test("internal modules export nothing that only their own file uses", () => {
  const needless: string[] = [];
  for (const file of sourceFiles) {
    if (entryFiles.has(file)) continue;
    const text = read(file);
    for (const name of exportedNames(text)) {
      const word = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`);
      if (!allCode.some(([other, code]) => other !== file && word.test(code))) {
        needless.push(`${file}: ${name}`);
      }
    }
  }
  expect(needless).toEqual([]);
});
