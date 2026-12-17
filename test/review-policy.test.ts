import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { runCli } from "../src/cli";
import { loadJikuConfig } from "../src/tools/config";
import { blockedRules } from "../src/tools/review-policy.mjs";
import { summarizeReview } from "../src/tools/review";

test("review starter preserves files, validates policy and enforces checks after printing evidence", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "review-policy-"));
  const read = (file: string) => readFileSync(join(cwd, file), "utf8");
  const results: string[] = [];
  const run = (...args: string[]) => runCli(args, { cwd, stdout: s => results.push(s), stderr: s => results.push(s) });
  try {
    writeFileSync(join(cwd, "AGENTS.md"), "project rules");
    expect(await run("init", "--review")).toBe(0);
    expect(read("AGENTS.md")).toBe("project rules");
    const workflow = parse(read(".github/workflows/jiku-review.yml"));
    expect(workflow.jobs.review.steps[0].with["fetch-depth"]).toBe(0);
    expect(workflow.jobs.review.steps[1].with.paths).toBe("specs/");
    expect(JSON.parse(read(".mcp.json")).mcpServers.jiku.args).toEqual(["mcp"]);
    for (const side of ["approved", "proposed"]) {
      writeFileSync(join(cwd, side + ".md"), readFileSync(new URL("../examples/review/" + side + "/payment.md", import.meta.url)));
    }
    expect(await run("diff", "approved.md", "proposed.md")).toBe(0);
    results.length = 0;
    expect(await run("diff", "approved.md", "proposed.md", "--policy")).toBe(1);
    expect(results.join("")).toContain("confirm → ship");
    expect(results.join("")).toContain("failOnProtectionChange");
    expect(await run("diff", "approved.md", "approved.md", "--policy")).toBe(0);
    for (const reviewPolicy of [{ failOnBreak: true }, { failOnBreaking: "false" }, null]) {
      const path = join(cwd, "jiku.json");
      writeFileSync(path, JSON.stringify({ inputs: ["specs"], reviewPolicy }));
      expect(() => loadJikuConfig(path)).toThrow("reviewPolicy");
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("policy gates are independent, including permission conditions", () => {
  const review = { ...summarizeReview([]), approvals: ["permission_condition_changed"] };
  expect(blockedRules(review, { failOnConditionChange: true })).toEqual(["failOnConditionChange"]);
  expect(blockedRules(review, { failOnEscalation: true })).toEqual([]);
  expect(blockedRules({ ...review, complete: false }, { requireComparable: true })).toEqual(["requireComparable"]);
});
