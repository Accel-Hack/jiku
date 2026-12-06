import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

test("the language core imports only modules in the core directory", () => {
  const root = resolve(import.meta.dir, "../src/core");
  const parser = new Bun.Transpiler({ loader: "ts" });
  for (const file of new Bun.Glob("**/*.ts").scanSync(root)) {
    const path = resolve(root, file);
    const text = readFileSync(path, "utf8");
    const imports = parser.scanImports(text).map((entry) => entry.path);
    for (const match of text.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*)["']([^"']+)["']/g)) {
      imports.push(match[1]!);
    }
    for (const specifier of imports) {
      expect(specifier.startsWith(".")).toBe(true);
      expect(Bun.resolveSync(specifier, dirname(path)).startsWith(root + sep)).toBe(true);
    }
  }
});
