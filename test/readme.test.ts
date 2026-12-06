import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

for (const directory of [".", "examples/spec-catalog", "native"]) {
  test(`the default README in ${directory} matches the English edition`, async () => {
    const base = join(import.meta.dir, "..", directory);
    const [entry, english] = await Promise.all(
      ["README.md", "README.en.md"].map((file) => readFile(join(base, file), "utf8")),
    );
    expect(entry).toBe(english);
  });
}
