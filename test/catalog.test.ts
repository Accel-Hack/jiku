import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { parseSpecJiku } from "../src/specs/jiku";
import { parseSpecDocument, type BlockOf } from "../src/specs/document";
import { collectSpecReferences } from "../src/specs/references";
import { hasReferenceTarget } from "../src/specs/spec-link";

const directory = new URL("../examples/spec-catalog/", import.meta.url);
async function sample(key: string) {
  return parseSpecJiku(
    await readFile(new URL(key + ".jiku", directory), "utf8"),
  );
}

test("the v2 spec catalog pages cover all 6 standard blocks and every published anchor resolves", async () => {
  const pages = new Map();
  const seenTypes = new Set<string>();
  for (const filename of await readdir(directory)) {
    if (!filename.endsWith(".jiku")) continue;
    const page = await sample(filename.slice(0, -5));
    expect(filename).toBe(page.spec_key + ".jiku");
    pages.set(page.spec_key, page);
    for (const block of page.blocks) seenTypes.add(block.type);
  }
  expect(pages.size).toBe(3);
  expect([...seenTypes].sort()).toEqual([
    "acceptance_criteria",
    "api_operation",
    "data_model",
    "decision_table",
    "permission_matrix",
    "state_transitions",
  ]);
  for (const page of pages.values()) {
    for (const ref of collectSpecReferences(page)) {
      expect(hasReferenceTarget(ref, pages.get(ref.key))).toBe(true);
    }
  }
});

test("API error links participate in the same reference check as authored links", async () => {
  const page = await sample("API-001");
  const block = page.blocks.find((b) => b.type === "api_operation")!;
  expect(
    collectSpecReferences({ blocks: [block] }).map((r) => r.anchor),
  ).toEqual(["approval"]);
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...block, responses: { "600": { description: "invalid" } } }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...block, responses: {} }] }),
  ).toThrow();
});

test("data dictionaries reject missing and non-unique FK targets and nullable primary keys", async () => {
  const page = await sample("DB-001");
  const model = page.blocks[0] as Extract<
    BlockOf<"data_model">,
    { mode: "physical" }
  >;
  for (const references of [["missing"], ["status"], ["id", "status"]]) {
    const tables = structuredClone(model.tables);
    tables[1]!.foreign_keys![0]!.references = references;
    expect(() =>
      parseSpecDocument({ ...page, blocks: [{ ...model, tables }] }),
    ).toThrow();
  }
  const tables = structuredClone(model.tables);
  tables[0]!.columns[0]!.nullable = true;
  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...model, tables }] }),
  ).toThrow();
});

test("JSON Schema accepts boolean roots and preserves JSON property names and examples", async () => {
  const page = await sample("API-001");
  const block = page.blocks.find((b) => b.type === "api_operation")!;
  function parseMedia(schema: unknown, example: unknown) {
    const result = parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          request_body: {
            content: { "application/json": { schema, example } },
          },
        },
      ],
    });
    return (result.blocks[0] as BlockOf<"api_operation">).request_body!.content[
      "application/json"
    ];
  }
  for (const schema of [
    true,
    false,
    { properties: { constructor: { type: "string" } } },
  ]) {
    expect(parseMedia(schema, [null, 42, false])).toEqual({
      schema,
      example: [null, 42, false],
    });
  }
  expect(() => parseMedia({ maximum: Infinity }, null)).toThrow();
  expect(() => parseMedia({}, [NaN])).toThrow();
});

test("foreign keys may reference a composite unique key in a different column order", async () => {
  const page = await sample("DB-001");
  const model = page.blocks[0] as Extract<
    BlockOf<"data_model">,
    { mode: "physical" }
  >;
  const tables = structuredClone(model.tables);
  tables[0]!.indexes = [
    { name: "idx_pair", columns: ["applicant_id", "amount_yen"], unique: true },
  ];
  tables[1]!.columns.push(
    { name: "ref_amount", type: "integer", nullable: false },
    { name: "ref_applicant", type: "UUID", nullable: false },
  );
  tables[1]!.foreign_keys!.push({
    columns: ["ref_amount", "ref_applicant"],
    table: "expense",
    references: ["amount_yen", "applicant_id"],
  });
  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...model, tables }] }),
  ).not.toThrow();
});
