import { expect, test } from "bun:test";
import * as baseBlocks from "@jiku-lang/jiku/base-blocks";
import * as patterns from "@jiku-lang/jiku/patterns";

// "@jiku-lang/jiku/patterns" keeps the public names it had in v0.2.0, even
// though checklist / compare / code_tabs now live in the base pack.
test("the patterns entry point keeps every v0.2.0 export", () => {
  expect(Object.keys(patterns).sort()).toEqual(
    [
      "checklist",
      "checklistKinds",
      "codeTabs",
      "compare",
      "configDefinitions",
      "decisionRecord",
      "permissionMatrix",
    ].sort(),
  );
  expect(patterns.checklist).toBe(baseBlocks.checklist);
  expect(patterns.compare).toBe(baseBlocks.compare);
  expect(patterns.codeTabs).toBe(baseBlocks.codeTabs);
  expect(patterns.checklistKinds).toBe(baseBlocks.checklistKinds);
  const kind: patterns.ChecklistKind = "todo";
  expect(patterns.checklistKinds).toContain(kind);
});
