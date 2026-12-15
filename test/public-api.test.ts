import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as baseBlocks from "@jiku-lang/jiku/base-blocks";
import * as patterns from "@jiku-lang/jiku/patterns";
import {
  formatSpecDocumentValidationError,
  specBlockStructuralIssues,
} from "@jiku-lang/jiku/document";
import { blockIdFromHeading } from "@jiku-lang/jiku/spec-uri";
import {
  getDocumentJsonSchema,
  isKnownSpecBlockType,
  listSpecBlockTypeSummaries,
  specBlockTypes,
} from "@jiku-lang/jiku/document-json-schema";
import {
  collectSpecReferencesByBlock,
  specReferences,
} from "@jiku-lang/jiku/references";
import { formatBlockItemTitle, referenceTitle } from "@jiku-lang/jiku/spec-link";
import { isDocStatus } from "@jiku-lang/jiku/spec-metadata";
import { collectProjectLintWarnings } from "@jiku-lang/jiku/lint";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { listBlocks } from "@jiku-lang/jiku/tools/block";

test("the base-blocks and patterns entry points export decision_table and permission_matrix", () => {
  expect(baseBlocks.decisionHitPolicies).toContain("unique");
  expect(baseBlocks.decisionTable).toBeDefined();
  expect(patterns.permissionMatrix).toBeDefined();
});

const page = parseSpecJiku(`[spec API-1] "公開 API"
version = 1

[[decision_table #rules]] "判定ルール"
hit_policy = unique
| "会員" => "送料" |
| --- => --- |
| "有料" => "無料" |

[[acceptance_criteria #ac]] "受入基準"

[scenario] "送料チェック"
given = "会員区分が確定"
when = "送料を判定"
then = "無料を返す"
ref = &API-1#rules

[case #c1]
input."会員" = "有料"
expected = "無料"
requirement_ref = &OTHER-1#rules
`);

test("block types: guard and summaries cover the 6 standard types", () => {
  expect(specBlockTypes).toHaveLength(6);
  expect(isKnownSpecBlockType("decision_table")).toBe(true);
  expect(isKnownSpecBlockType("state_transitions")).toBe(true);
  expect(isKnownSpecBlockType("x-acme.gantt")).toBe(false);
  const summaries = listSpecBlockTypeSummaries();
  expect(summaries.map((s) => s.type)).toEqual([...specBlockTypes]);
  expect(summaries.every((s) => s.label.length > 0)).toBe(true);
});

test("references: hrefs and per-block references", () => {
  expect(specReferences(page)).toEqual([
    "spec://API-1#rules",
    "spec://OTHER-1#rules",
  ]);
  expect(
    collectSpecReferencesByBlock(page).map((r) => [r.blockId, r.reference.key]),
  ).toEqual([
    ["ac", "API-1"],
    ["ac", "OTHER-1"],
  ]);
});

test("spec links: item titles resolve through block anchors", () => {
  expect(formatBlockItemTitle("受入基準", "c1")).toBe("受入基準 / c1");
  expect(referenceTitle(page, "ac")).toBe("受入基準");
  expect(referenceTitle(page, "ac.c1")).toContain("受入基準 / ");
  expect(referenceTitle(page, "missing")).toBeUndefined();
});

test("small guards and helpers", () => {
  expect(isDocStatus("active")).toBe(true);
  expect(isDocStatus("finished")).toBe(false);
  expect(blockIdFromHeading("Order Rules")).toBe("order-rules");
  expect(getDocumentJsonSchema().type).toBe("object");
  expect(specBlockStructuralIssues(page.blocks[0]!)).toEqual([]);
  expect(formatSpecDocumentValidationError([], page)).toBeTypeOf("string");
  expect(collectProjectLintWarnings([page]).size).toBe(0);
});

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-public-api-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("listBlocks outlines the blocks of a page file", async () => {
  const file = join(dir, "API-1.jiku");
  await writeFile(
    file,
    '[spec API-1] "公開 API"\nversion = 1\n\n[[decision_table #rules]] "ルール"\n| "a" => "b" |\n| --- => --- |\n| "1" => "2" |\n',
  );
  const outline = await listBlocks(file);
  expect(outline.map((entry) => entry.id)).toEqual(["rules"]);
});
