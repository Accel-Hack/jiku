import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { parseSpecJiku } from "../src/specs/jiku";
import { parseSpecDocument, type BlockOf } from "../src/specs/document";
import { documentJsonSchema } from "../src/specs/document-json-schema";
import { collectSpecReferences } from "../src/specs/references";
import { hasReferenceTarget } from "../src/specs/spec-link";

const directory = new URL("../examples/spec-catalog/", import.meta.url);
async function sample(key: string) {
  return parseSpecJiku(
    await readFile(new URL(key + ".jiku", directory), "utf8"),
  );
}
test("the catalog links to all twelve templates and each published anchor resolves", async () => {
  const pages = new Map();
  for (const filename of await readdir(directory)) {
    if (!filename.endsWith(".jiku")) continue;
    const page = await sample(filename.slice(0, -5));
    expect(filename).toBe(page.spec_key + ".jiku");
    pages.set(page.spec_key, page);
  }
  const entries = collectSpecReferences(pages.get("CATALOG")).map(
    (ref) => ref.key,
  );
  expect(entries.length).toBe(12);
  expect(new Set(entries)).toEqual(
    new Set([...pages.keys()].filter((k) => k !== "CATALOG")),
  );
  for (const page of pages.values())
    for (const ref of collectSpecReferences(page))
      expect(hasReferenceTarget(ref, pages.get(ref.key))).toBe(true);
});
test("API error links participate in the same reference check as authored links", async () => {
  const page = await sample("API-001");
  const block = page.blocks.find((b) => b.type === "api_operation")!;
  expect(
    collectSpecReferences({ blocks: [block] }).map((r) => r.anchor),
  ).toEqual(["EXP_FORBIDDEN", "EXP_CONFLICT"]);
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

test("references in workflow disclosures are available for navigation and review", async () => {
  const page = await sample("WF-001");
  const block = page.blocks.find((b) => b.type === "disclosure")!;
  expect(collectSpecReferences({ blocks: [block] }).map((r) => r.href)).toEqual(
    ["spec://RULE-001#approval", "spec://OPS-001#replay"],
  );
  const item = block.items[1]!;
  expect(
    collectSpecReferences({
      blocks: [
        { id: "note", title: "note", type: "disclosure", items: [item] },
      ],
    }).map((r) => r.href),
  ).toEqual(["spec://RULE-001#approval"]);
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
  const [parent, child] = structuredClone(model.tables);
  parent!.primary_key = ["id", "version"];
  child!.foreign_keys = [
    {
      columns: ["reminder_date", "expense_id"],
      table: "expense",
      references: ["version", "id"],
    },
  ];
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...model, tables: [parent, child] }],
    }),
  ).not.toThrow();
});

test("catalog blocks collect spec:// references for review and bundle checks", async () => {
  const expected: [string, string[]][] = [
    ["EVT-001", ["spec://OPS-001#dispatch"]],
    [
      "JOB-001",
      ["spec://ERR-001#REMINDER_WRITE_FAILED", "spec://OPS-001#replay"],
    ],
    ["OPS-001", ["spec://ERR-001#REMINDER_WRITE_FAILED"]],
    ["UC-001", ["spec://ERR-001#EXP_CONFLICT", "spec://ERR-001#EXP_FORBIDDEN"]],
    ["NFR-001", ["spec://OPS-001#triage"]],
  ];
  for (const [key, refs] of expected) {
    const page = await sample(key);
    const primary = page.blocks.filter(
      (b) =>
        b.type === "event_contract" ||
        b.type === "job_flow" ||
        b.type === "runbook" ||
        b.type === "use_case" ||
        b.type === "slo_targets",
    );
    expect(primary.length).toBeGreaterThan(0);
    expect(
      collectSpecReferences({ blocks: primary }).map((r) => r.href),
    ).toEqual(refs);
  }
});

test("event_contract, job_flow, runbook, use_case, and slo_targets reject invalid inputs", async () => {
  const evtPage = await sample("EVT-001");
  const evt = evtPage.blocks[0] as BlockOf<"event_contract">;
  expect(() =>
    parseSpecDocument({
      ...evtPage,
      blocks: [{ ...evt, delivery_guarantee: "best_effort" }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...evtPage,
      blocks: [
        { ...evt, payload: { schema: {}, example: { count: Infinity } } },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...evtPage,
      blocks: [{ ...evt, recovery_ref: "file:///tmp/ops" }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...evtPage,
      blocks: [{ ...evt, recovery_ref: "https://example.test/ops" }],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...evtPage,
      blocks: [{ ...evt, recovery_ref: "code://ops/recover.sh#L1-L20" }],
    }),
  ).not.toThrow();

  const jobPage = await sample("JOB-001");
  const jobBlock = jobPage.blocks[0] as BlockOf<"job_flow">;
  const firstJob = jobBlock.jobs[0]!;
  expect(() =>
    parseSpecDocument({
      ...jobPage,
      blocks: [{ ...jobBlock, jobs: [{ ...firstJob, timezone: "   " }] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...jobPage,
      blocks: [{ ...jobBlock, jobs: [{ ...firstJob, dependencies: [] }] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...jobPage,
      blocks: [{ ...jobBlock, jobs: [{ ...firstJob, monitoring: [] }] }],
    }),
  ).toThrow();

  const opsPage = await sample("OPS-001");
  const rb = opsPage.blocks.find((b) => b.type === "runbook");
  const firstStep = rb?.steps[0];
  if (!rb || !firstStep) throw new Error("Missing runbook sample");
  const makeSteps = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `step-${i}`,
      title: `手順${i}`,
      action: `操作${i}`,
    }));
  expect(() =>
    parseSpecDocument({
      ...opsPage,
      blocks: [{ ...rb, steps: [] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...opsPage,
      blocks: [{ ...rb, prerequisites: [] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...opsPage,
      blocks: [{ ...rb, steps: makeSteps(50) }],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...opsPage,
      blocks: [{ ...rb, steps: makeSteps(51) }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...opsPage,
      blocks: [{ ...rb, steps: [firstStep, firstStep] }],
    }),
  ).toThrow("重複");
  expect(() =>
    parseSpecDocument({
      ...opsPage,
      blocks: [
        { ...rb, steps: [{ ...firstStep, on_fail_step: firstStep.id }] },
      ],
    }),
  ).toThrow("別の手順 ID");
  expect(() =>
    parseSpecDocument({
      ...opsPage,
      blocks: [{ ...rb, steps: [{ ...firstStep, on_fail_step: "missing" }] }],
    }),
  ).toThrow("別の手順 ID");

  const ucPage = await sample("UC-001");
  const uc = ucPage.blocks[0] as BlockOf<"use_case">;
  const firstExt = uc.extensions?.[0];
  const firstMain = uc.main_flow[0];
  if (!firstExt || !firstMain) throw new Error("Missing use_case sample");
  const makeFlow = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `flow-${i}`,
      actor: `操作${i}`,
    }));
  const makeExts = (count: number, atStep: string) =>
    Array.from({ length: count }, (_, i) => ({
      id: `ext-${i}`,
      at_step: atStep,
      condition: `条件${i}`,
      outcome: `結果${i}`,
    }));
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [{ ...uc, preconditions: [] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [{ ...uc, postconditions: [] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [{ ...uc, main_flow: [], extensions: undefined }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [{ ...uc, main_flow: [{ id: "empty" }] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [
        { ...uc, main_flow: [firstMain, firstMain], extensions: undefined },
      ],
    }),
  ).toThrow("重複");
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [
        { ...uc, main_flow: makeFlow(50), extensions: makeExts(50, "flow-0") },
      ],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [{ ...uc, main_flow: makeFlow(51), extensions: undefined }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [{ ...uc, extensions: [] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [{ ...uc, extensions: makeExts(51, firstMain.id) }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [{ ...uc, extensions: [firstExt, firstExt] }],
    }),
  ).toThrow("重複");
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [
        {
          ...uc,
          extensions: [{ ...firstExt, at_step: "missing" }],
        },
      ],
    }),
  ).toThrow("at_step");
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [
        {
          ...uc,
          extensions: [{ ...firstExt, id: firstMain.id }],
        },
      ],
    }),
  ).toThrow("重複");
  expect(() =>
    parseSpecDocument({
      ...ucPage,
      blocks: [
        {
          ...uc,
          main_flow: [
            { id: "only-actor", actor: "承認する" },
            { id: "only-system", system: "完了を表示" },
          ],
          extensions: undefined,
        },
      ],
    }),
  ).not.toThrow();

  const nfrPage = await sample("NFR-001");
  const slo = nfrPage.blocks[0] as BlockOf<"slo_targets">;
  const firstTarget = slo.targets[0];
  if (!firstTarget) throw new Error("Missing slo_targets sample");
  expect(() =>
    parseSpecDocument({
      ...nfrPage,
      blocks: [{ ...slo, targets: [{ ...firstTarget, category: "speed" }] }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...nfrPage,
      blocks: [{ ...slo, targets: [] }],
    }),
  ).toThrow();
});

test("documentJsonSchema exposes all five catalog block types and use_case main_flow anyOf", () => {
  const schema = documentJsonSchema as {
    properties: {
      blocks: {
        items: {
          oneOf: Array<{
            properties?: {
              type?: { const?: string };
              main_flow?: { items?: { anyOf?: unknown[] } };
            };
          }>;
        };
      };
    };
  };
  const types = new Set(
    schema.properties.blocks.items.oneOf.map(
      (entry) => entry.properties?.type?.const,
    ),
  );
  for (const name of [
    "event_contract",
    "job_flow",
    "runbook",
    "use_case",
    "slo_targets",
  ])
    expect(types.has(name)).toBe(true);
  const ucEntry = schema.properties.blocks.items.oneOf.find(
    (entry) => entry.properties?.type?.const === "use_case",
  );
  expect(ucEntry?.properties?.main_flow?.items?.anyOf).toEqual([
    { required: ["actor"] },
    { required: ["system"] },
  ]);
});
