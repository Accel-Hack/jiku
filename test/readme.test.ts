import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

for (const directory of [".", "editors", "examples/spec-catalog", "native"]) {
  test(`the default README in ${directory} matches the English edition`, async () => {
    const base = join(import.meta.dir, "..", directory);
    const [entry, english] = await Promise.all(
      ["README.md", "README.en.md"].map((file) => readFile(join(base, file), "utf8")),
    );
    expect(entry).toBe(english);
  });
}

test("ARCHITECTURE.md matches the English edition", async () => {
  const root = join(import.meta.dir, "..");
  const [entry, english] = await Promise.all(
    ["ARCHITECTURE.md", "ARCHITECTURE.en.md"].map((file) => readFile(join(root, file), "utf8")),
  );
  expect(entry).toBe(english);
});

test("docs/layer-review-guide.md matches the English edition", async () => {
  const docs = join(import.meta.dir, "..", "docs");
  const [entry, english] = await Promise.all(
    ["layer-review-guide.md", "layer-review-guide.en.md"].map((file) =>
      readFile(join(docs, file), "utf8"),
    ),
  );
  expect(entry).toBe(english);
});
