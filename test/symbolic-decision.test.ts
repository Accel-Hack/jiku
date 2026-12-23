import { describe, expect, test } from "bun:test";
import {
  analyzeDecisionTableSymbolic,
  checkDecisionTableEquivalence,
} from "@jiku-lang/jiku/formal";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { diffDecisionTableBehavior } from "@jiku-lang/jiku/logic";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { validateJikuWasm } from "@jiku-lang/jiku/wasm";

describe("PR 1: symbolic decision-table verification", () => {
  test("verifies a 1,000,000-combination domain completely via symbolic region partitioning", () => {
    const vals = ["v0", "v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9"];
    const doc = parseSpecJiku(`[spec SYM-1] "大規模ルール"
version = 1

[[decision_table #big]] "6軸配送ルール"
hit_policy = first
condition_domains.c1 = ${JSON.stringify(vals)}
condition_domains.c2 = ${JSON.stringify(vals)}
condition_domains.c3 = ${JSON.stringify(vals)}
condition_domains.c4 = ${JSON.stringify(vals)}
condition_domains.c5 = ${JSON.stringify(vals)}
condition_domains.c6 = ${JSON.stringify(vals)}
| "c1" | "c2" | "c3" | "c4" | "c5" | "c6" => "result" |
| --- | --- | --- | --- | --- | --- => --- |
| "v0" | "*" | "*" | "*" | "*" | "*" => "A" |
| "*" | "v0" | "*" | "*" | "*" | "*" => "B" |
`);
    const table = doc.blocks[0]!;
    expect(table.type).toBe("decision_table");
    if (table.type !== "decision_table") return;

    const sym = analyzeDecisionTableSymbolic(table);
    expect(sym.method).toBe("symbolic_partition");
    expect(sym.checked).toBe(true);
    expect(sym.complete).toBe(true);
    expect(sym.truncated).toBe(false);
    expect(sym.domainSize).toBe(1_000_000);
    expect(sym.uncoveredCount).toBe(810_000);
    expect(sym.uncoveredRegions.length).toBeGreaterThan(0);
    expect(sym.regionsExplored).toBeLessThan(20);
  });

  test("detects subsumed dead rules and fallback-redundant rules and emits bilingual lint warnings", () => {
    const source = `[spec SYM-2] "包含と冗長"
version = 1

[[decision_table #shipping]] "送料判定"
hit_policy = first
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "pro" | ">= 100" => "vip" |
| "free" | "0..<20" => "5" |
| "free" | "< 50" => "5" |
| "free" | ">= 50" => "0" |
`;
    const doc = parseSpecJiku(source);
    const table = doc.blocks[0]!;
    if (table.type !== "decision_table") throw new Error("expected decision_table");

    const sym = analyzeDecisionTableSymbolic(table);
    expect(sym.subsumedRules).toEqual([
      {
        ruleIndex: 1,
        subsumedBy: [0],
        reason: "subsumed_by_earlier_rules",
      },
    ]);
    expect(sym.redundantRules).toContainEqual({
      ruleIndex: 2,
      reason: "same_outcome_as_fallback",
    });

    const warningsEn = collectSpecLintWarnings(doc, { locale: "en" });
    const warningsJa = collectSpecLintWarnings(doc, { locale: "ja" });
    expect(warningsEn.filter((w) => w.rule === "decision_table_subsumed_rule")).toHaveLength(1);
    expect(warningsEn.find((w) => w.rule === "decision_table_subsumed_rule")?.targetId).toBe("2");
    expect(warningsJa.find((w) => w.rule === "decision_table_subsumed_rule")?.message).toContain("#1");

    // WASM native lint agrees on the subsumed rule rule-name & targetId.
    const wasmRes = validateJikuWasm(source, false, "en");
    expect(wasmRes.warnings.filter((w) => w.rule === "decision_table_subsumed_rule")).toHaveLength(1);
  });

  test("proves semantic equivalence across refactored tables and yields exact symbolic diff regions", () => {
    const beforeDoc = parseSpecJiku(`[spec SYM-3] "Before"
version = 1

[[decision_table #fee]] "送料"
hit_policy = first
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | "< 50" => "$5" |
| "free" | ">= 50" => "free" |
`);
    const refactoredDoc = parseSpecJiku(`[spec SYM-3] "Refactored"
version = 1

[[decision_table #fee]] "送料"
hit_policy = unique
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | "< 25" => "$5" |
| "free" | "25..<50" => "$5" |
| "free" | ">= 50" => "free" |
`);
    const changedDoc = parseSpecJiku(`[spec SYM-3] "Changed"
version = 1

[[decision_table #fee]] "送料"
hit_policy = first
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | "< 60" => "$5" |
| "free" | ">= 60" => "free" |
`);

    const before = beforeDoc.blocks[0]!;
    const refactored = refactoredDoc.blocks[0]!;
    const changed = changedDoc.blocks[0]!;
    if (
      before.type !== "decision_table" ||
      refactored.type !== "decision_table" ||
      changed.type !== "decision_table"
    ) {
      throw new Error("expected decision_table");
    }

    const eq = checkDecisionTableEquivalence(before, refactored);
    expect(eq.comparable).toBe(true);
    expect(eq.complete).toBe(true);
    expect(eq.equivalent).toBe(true);
    expect(eq.changedRegions).toEqual([]);

    const diffEq = checkDecisionTableEquivalence(before, changed);
    expect(diffEq.comparable).toBe(true);
    expect(diffEq.equivalent).toBe(false);
    expect(diffEq.changedRegions).toHaveLength(1);
    expect(diffEq.changedRegions[0]).toMatchObject({
      kind: "changed",
      region: { tier: "free", amount: "50..<60" },
      beforeOutcomes: [["free"]],
      afterOutcomes: [["$5"]],
    });

    // Behavioral diff also exposes equivalent & changedRegions.
    const bdiff = diffDecisionTableBehavior(before, changed);
    expect(bdiff.equivalent).toBe(false);
    expect(bdiff.changedRegions?.[0]?.region.amount).toBe("50..<60");
  });

  test("diffDecisionTableBehavior scales beyond 256 combinations via symbolic fallback when no explicit cap is set", () => {
    const vals = ["a", "b", "c", "d", "e"];
    const mk = (fee: string) =>
      parseSpecJiku(`[spec SYM-4] "Large Diff"
version = 1

[[decision_table #big]] "大規模差分"
hit_policy = first
condition_domains.c1 = ${JSON.stringify(vals)}
condition_domains.c2 = ${JSON.stringify(vals)}
condition_domains.c3 = ${JSON.stringify(vals)}
condition_domains.c4 = ${JSON.stringify(vals)}
| "c1" | "c2" | "c3" | "c4" => "fee" |
| --- | --- | --- | --- => --- |
| "a" | "a" | "*" | "*" => "${fee}" |
| "*" | "*" | "*" | "*" => "std" |
`).blocks[0]!;

    const b = mk("10");
    const a = mk("20");
    if (b.type !== "decision_table" || a.type !== "decision_table") {
      throw new Error("expected decision_table");
    }

    // 5^4 = 625 > 256: solved symbolically without combination_limit_exceeded!
    const diff = diffDecisionTableBehavior(b, a);
    expect(diff.comparable).toBe(true);
    expect(diff.equivalent).toBe(false);
    expect(diff.totalCombinations).toBe(625);
    expect(diff.changedRegions).toHaveLength(1);
    expect(diff.changedRegions?.[0]).toMatchObject({
      kind: "changed",
      region: { c1: "a", c2: "a", c3: "*", c4: "*" },
      cardinality: 25,
      beforeOutcomes: [["10"]],
      afterOutcomes: [["20"]],
    });

    // Explicit maxCombinations cap is still respected.
    const capped = diffDecisionTableBehavior(b, a, { maxCombinations: 100 });
    expect(capped.comparable).toBe(false);
    expect(capped.reason).toBe("combination_limit_exceeded");
  });
});
