import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateDecisionTable } from "@jiku-lang/jiku/logic";
import { diffSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { convertSpec, convertSpecFile } from "@jiku-lang/jiku/tools/convert";
import { formatSpecs } from "@jiku-lang/jiku/tools/fmt";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-convert-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("a JSON page becomes canonical Jiku and converts back to the same JSON", async () => {
  const page = {
    version: 1,
    spec_key: "REQ",
    title: "要件",
    blocks: [
      {
        type: "decision_table",
        id: "rules",
        title: "判定ルール",
        conditions: ["区分"],
        rules: [{ values: ["A"], outcomes: ["許可"] }],
      },
    ],
  };
  const json = join(dir, "REQ.json");
  const jiku = join(dir, "REQ.jiku");
  await writeFile(json, "\uFEFF" + JSON.stringify(page));
  await convertSpecFile(json, jiku);
  expect(await readFile(jiku, "utf8")).toContain('[spec REQ] "要件"');
  expect(await formatSpecs(jiku, { check: true })).toMatchObject({
    unformatted: [],
    unchanged: 1,
    errors: [],
  });
  expect(JSON.parse(await convertSpec(jiku))).toEqual(page);
});

test("invalid input is rejected with the file name and no other extension is accepted", async () => {
  const broken = join(dir, "broken.json");
  await writeFile(broken, "{");
  await expect(convertSpec(broken)).rejects.toThrow("broken.json: JSON");
  const invalid = join(dir, "invalid.json");
  await writeFile(
    invalid,
    JSON.stringify({ version: 1, spec_key: "1REQ", title: "要件", blocks: [] }),
  );
  await expect(convertSpec(invalid)).rejects.toThrow("invalid.json: ");
  const unformatted = join(dir, "bad.jiku");
  await writeFile(unformatted, '[spec REQ] "要件"\n[[decision_table #rules]] "ルール"');
  await expect(convertSpec(unformatted)).rejects.toThrow("bad.jiku: ");
  const notes = join(dir, "notes.txt");
  await writeFile(notes, "notes");
  await expect(convertSpec(notes)).rejects.toThrow(".jiku または .json");
});

test("conversion errors preserve an existing output for invalid UTF-8 and legacy page types", async () => {
  const output = join(dir, "converted");
  await writeFile(output, "original");
  for (const [name, text] of [
    [
      "bad.jiku",
      '[spec REQ] "Page"\n[[decision_table #rules]] "Summary"\n| "k" => "v" |\n| --- => --- |\n| "CONTENT" => "ok" |',
    ],
    [
      "bad.json",
      JSON.stringify({
        version: 1,
        spec_key: "REQ",
        title: "Page",
        blocks: [
          {
            type: "decision_table",
            id: "rules",
            title: "Summary",
            conditions: ["k"],
            rules: [{ values: ["CONTENT"], outcomes: ["ok"] }],
          },
        ],
      }),
    ],
  ] as const) {
    const bytes = Buffer.from(text);
    bytes[bytes.indexOf("CONTENT")] = 0xff;
    const file = join(dir, name);
    await writeFile(file, bytes);
    await expect(convertSpecFile(file, output)).rejects.toThrow(
      name + ": UTF-8",
    );
    expect(await readFile(output, "utf8")).toBe("original");
  }
  const legacy = join(dir, "legacy.json");
  await writeFile(
    legacy,
    JSON.stringify({
      version: 1,
      spec_key: "REQ",
      type: "x".repeat(101),
      title: "Page",
      blocks: [
        {
          type: "decision_table",
          id: "rules",
          title: "Summary",
          conditions: ["k"],
          rules: [{ values: ["a"], outcomes: ["b"] }],
        },
      ],
    }),
  );
  await expect(convertSpecFile(legacy, output)).rejects.toThrow("legacy.json:");
  expect(await readFile(output, "utf8")).toBe("original");
});

test("converting and formatting a reviewed first-match table preserves the new priority", async () => {
  const source =
    '[spec A] "Access" { doc_status = draft }\n' +
    '[[decision_table #access]] "Access"\nhit_policy = first\n' +
    '| "Role" => |\n| --- => --- |\n';
  const rules = ['| "guest" => "allow" |', '| "guest" => "deny" |'];
  const before = source + rules.join("\n");
  const edited =
    source.replace("draft", "active") + [...rules].reverse().join("\n");
  const diff = diffSpecJiku(before, edited);
  expect(diff.headerChanged).toBe(true);
  expect(diff.blockChanges.map((change) => change.id)).toEqual(["access"]);

  const file = join(dir, "access.jiku");
  const json = join(dir, "access.json");
  const restored = join(dir, "restored.jiku");
  await writeFile(file, edited);
  await convertSpecFile(file, json);
  await convertSpecFile(json, restored);
  expect((await formatSpecs(restored, { check: true })).unchanged).toBe(1);

  for (const [page, outcome] of [
    [before, "allow"],
    [await readFile(restored, "utf8"), "deny"],
  ] as const) {
    const block = parseSpecJiku(page).blocks[0];
    if (block?.type !== "decision_table")
      throw new Error("missing decision table");
    expect(evaluateDecisionTable(block, ["guest"]).outcomes).toEqual([[outcome]]);
  }
});
