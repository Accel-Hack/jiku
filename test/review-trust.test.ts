import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../src/cli";
import { extractSpecTestOracle } from "@jiku-lang/jiku/logic";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { assertSpecOraclePassed, runSpecOracleSuite } from "@jiku-lang/jiku/tools/oracle-runner";
import { diffSpecSources, formatSpecDiffMarkdown, formatSpecDiffText, loadGitDiffSources } from "@jiku-lang/jiku/tools/diff";
import { renderVisualDiffHtml } from "@jiku-lang/jiku/visual";

const example = (name: string) => readFileSync(join(import.meta.dir, "../examples", name), "utf8");

test("a changed input shape is not reported as zero affected customers", () => {
  const file = "plan.jiku";
  const source = `[spec PLAN] "Plan"
version = 1

[[decision_table #limit]] "Limit"
| "plan" => "limit" |
| --- => --- |
| "light" => "2" |
`;
  const before = [{ file, source }];
  const after = [{ file, source: source.replace('"plan" =>', '"plan" | "region" =>')
    .replace('--- =>', '--- | --- =>').replace('"light" => "2"', '"light" | "*" => "3"') }];
  const diff = diffSpecSources(before, after);
  expect(diff.pages[0]?.behavior?.decisionTables[0]?.reason).toBe("condition_count_changed");
  for (const output of [formatSpecDiffMarkdown(diff), formatSpecDiffText(diff)]) {
    expect(output).toContain("比較不能");
    expect(output).not.toContain("結果変更 0");
  }
  expect(renderVisualDiffHtml(before, after)).toContain("Not comparable");
});

test("an empty suite cannot pass and partial coverage can be rejected", () => {
  const oracle = extractSpecTestOracle(parseSpecJiku(example("verify-quickstart.jiku")));
  const empty = runSpecOracleSuite(oracle, { decisionTables: { typo: () => "無料" } });
  expect(empty.unchecked).toContain("decisionTables#typo (unknown ID)");
  expect(() => assertSpecOraclePassed(empty)).toThrow("zero checks");
  const partial = runSpecOracleSuite(oracle, { decisionTables: {
    shipping: (i) => i["会員区分"] === "有料" || i["注文金額"] === "5000円以上" ? "無料" : "550円",
  } });
  expect(() => assertSpecOraclePassed(partial)).not.toThrow();
  expect(() => assertSpecOraclePassed(partial, { requireAll: true })).toThrow("stateMachines#lifecycle");
});

test("PR checks can reject unpaid shipping while keeping the default lint contract", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "jiku-review-"));
  try {
    writeFileSync(join(cwd, "order.md"), example("order-spec.md").replace(" { requires.axes.payment = [captured] }", ""));
    const io = { cwd, stdout: () => {}, stderr: () => {} };
    expect(await runCli(["lint", "order.md"], io)).toBe(0);
    expect(await runCli(["lint", "--fail-on-warnings", "order.md"], io)).toBe(1);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("missing git baselines cannot silently produce an empty diff", () => {
  expect(() => loadGitDiffSources("missing-jiku-ref..HEAD", ["examples"])).toThrow();
});
