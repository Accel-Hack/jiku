import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const specDir = resolve(import.meta.dir, "../spec");

function proseLines(file: string): Array<{ line: number; text: string }> {
  const lines = readFileSync(resolve(specDir, file), "utf8").split("\n");
  const result: Array<{ line: number; text: string }> = [];
  let fence: string | null = null;
  lines.forEach((text, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    if (marker) {
      if (fence === null) fence = marker;
      else if (marker.startsWith(fence)) fence = null;
      return;
    }
    if (fence === null) result.push({ line: index + 1, text });
  });
  return result;
}

const specFiles = [...new Bun.Glob("*.md").scanSync(specDir)].sort();
const libraryTerms = /Valibot|strictObject|TextDecoder|Array\.prototype|Object\.defineProperty|Object\.hasOwn/;
const sourcePath = /(?<![:/\w])(?:\.\.\/)?src\/[\w./-]+\.(?:ts|tsx|js)\b/;

test("normative prose does not depend on library-specific terms", () => {
  const hits = specFiles.flatMap((file) =>
    proseLines(file)
      .filter(({ text }) => libraryTerms.test(text))
      .map(({ line, text }) => `${file}:${line}: ${text.slice(0, 120)}`),
  );
  expect(hits).toEqual([]);
});

test("source paths appear only in reference-implementation notes", () => {
  const hits = specFiles.flatMap((file) =>
    proseLines(file)
      .filter(({ text }) => sourcePath.test(text) && !/参照実装|[Rr]eference implementation/.test(text))
      .map(({ line, text }) => `${file}:${line}: ${text.slice(0, 120)}`),
  );
  expect(hits).toEqual([]);
});

test("each spec entry page lists the headings of its Japanese edition", async () => {
  const { buildSpecIndex, specDocumentNames } = await import("../scripts/spec-index");
  for (const name of specDocumentNames()) {
    expect([name, readFileSync(resolve(specDir, `${name}.md`), "utf8")]).toEqual([
      name,
      buildSpecIndex(name),
    ]);
    expect(existsSync(resolve(specDir, `${name}.en.md`))).toBe(true);
  }
});
