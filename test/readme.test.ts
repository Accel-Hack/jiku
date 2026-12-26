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

for (const docName of ["layer-review-guide", "ci-integration", "ai-agents", "embedding-editor", "charts"]) {
  test(`docs/${docName}.md matches the English edition`, async () => {
    const docs = join(import.meta.dir, "..", "docs");
    const [entry, english] = await Promise.all(
      [`${docName}.md`, `${docName}.en.md`].map((file) =>
        readFile(join(docs, file), "utf8"),
      ),
    );
    expect(entry).toBe(english);
  });
}

for (const [edition, example] of [
  ["jp", "verify-quickstart.jiku"],
  ["en", "verify-quickstart.en.jiku"],
] as const) {
  test(`the ${edition} README shows the runnable verification quickstart`, async () => {
    const root = join(import.meta.dir, "..");
    const [readme, source] = await Promise.all([
      readFile(join(root, `README.${edition}.md`), "utf8"),
      readFile(join(root, "examples", example), "utf8"),
    ]);
    const sample = /```jiku\n([\s\S]*?)```/.exec(readme);
    expect(sample?.[1]).toBe(source);
  });

  test(`the ${edition} README TypeScript oracle snippet executes without errors`, async () => {
    const root = join(import.meta.dir, "..");
    const readme = await readFile(join(root, `README.${edition}.md`), "utf8");
    const tsBlock = /```ts\n([\s\S]*?)```/.exec(readme)?.[1];
    expect(tsBlock).toBeDefined();
    // Execute the exact README snippet inside a temporary module next to the repo root.
    const body = tsBlock!
      .replace(/^import\s+[\s\S]*?;\n/gm, "")
      .replace(/Bun\.file\("([^"]+)"\)/g, (_, p: string) => `Bun.file(${JSON.stringify(join(root, p))})`);
    const { extractSpecTestOracle } = await import("@jiku-lang/jiku/logic");
    const { parseSpecJiku } = await import("@jiku-lang/jiku/spec-blocks");
    const { assertSpecOraclePassed, runSpecOracleSuite } = await import(
      "@jiku-lang/jiku/tools/oracle-runner"
    );
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
      ...args: string[]
    ) => (...vals: unknown[]) => Promise<void>;
    const runner = new AsyncFunction(
      "extractSpecTestOracle",
      "parseSpecJiku",
      "assertSpecOraclePassed",
      "runSpecOracleSuite",
      body,
    );
    await runner(
      extractSpecTestOracle,
      parseSpecJiku,
      assertSpecOraclePassed,
      runSpecOracleSuite,
    );
  });
}

test("the bilingual review example changes the shipping fee only for free members", async () => {
  const { diffSpecSources } = await import("@jiku-lang/jiku/tools/diff");
  const file = "shipping.md";
  const entries = await Promise.all(["approved", "proposed"].map(async (version) => ({
    file,
    source: await readFile(join(import.meta.dir, "../examples/review", version, file), "utf8"),
  })));
  const diff = diffSpecSources([entries[0]!], [entries[1]!]);
  const changes = diff.pages[0]?.behavior?.decisionTables[0]?.changedOutcomes ?? [];
  expect(changes.every((c) => c.inputs[0] === "free")).toBe(true);
  expect(changes.find((c) => c.inputs[1] === "55")).toMatchObject({
    beforeOutcomes: [["free"]], afterOutcomes: [["$5"]],
  });
});
