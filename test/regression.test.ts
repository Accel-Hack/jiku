import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { diffSpecSources, formatRegressionTests, regressionCases } from "@jiku-lang/jiku/tools/diff";
import { runCli } from "../src/cli";

const sample = (side: string, file: string) =>
  readFileSync(new URL(`../examples/review/${side}/${file}.md`, import.meta.url), "utf8");
const input = (source: string) => [{ source, file: "test.md" }];
const report = (name: string) => diffSpecSources(input(sample("approved", name)), input(sample("proposed", name)));

test("an executable regression suite uses the approved value for each changed input", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "jiku-suite-"));
  try {
    writeFileSync(join(cwd,"before.md"), sample("approved", "shipping"));
    writeFileSync(join(cwd,"after.md"), sample("proposed", "shipping"));
    const errors: string[] = [];
    const code = await runCli(["diff","before.md","after.md","--format","test","-o","review.test.mjs"], {
      cwd, stdout: () => {}, stderr: s => errors.push(s),
    });
    expect(errors).toEqual([]);
    expect(code).toBe(0);
    const run = (threshold: number) => {
      writeFileSync(join(cwd,"adapter.mjs"), `export function evaluate({ inputs }) {
        return [[Number(inputs.total) >= ${threshold} ? "free" : "$5"]];
      }`);
      return spawnSync("node", ["--test", "review.test.mjs"], { cwd, encoding: "utf8",
        env: { ...process.env, JIKU_ADAPTER: "./adapter.mjs" } });
    };
    expect(run(50).status).toBe(0);
    expect(run(60).status).toBe(1);
    const fixture = regressionCases(report("shipping")).find(c => c.kind === "decision" && c.inputs.total === "55");
    expect(fixture?.expected).toEqual([["free"]]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("counterexamples replay the structured events, empty and incomplete reports refuse generation", () => {
  const trace = regressionCases(report("payment"))[0];
  expect(trace?.kind).toBe("trace");
  if (trace?.kind === "trace") {
    expect(trace.steps.map(s => s.event)).toEqual(["confirm","ship"]);
    expect(trace.expected).toBe(false);
  }
  const old = input(sample("approved","shipping"));
  expect(() => formatRegressionTests(diffSpecSources(old,old))).toThrow();
  const r = report("shipping");
  r.review.complete = false;
  expect(() => formatRegressionTests(r)).toThrow();
});

test("a passing shipping test cannot conceal missing API coverage", () => {
  const api = readFileSync(new URL("../examples/spec-catalog/API-001.jiku", import.meta.url), "utf8");
  const mixed = diffSpecSources(
    [...input(sample("approved", "shipping")), { file: "api.jiku", source: api }],
    [...input(sample("proposed", "shipping")), { file: "api.jiku", source: api.replace("minimum = 1", "minimum = 2") }],
  );
  expect(formatRegressionTests(mixed, "ja")).toContain("api.jiku · request · api_schema_incompatible");
  expect(formatRegressionTests(mixed, "en")).toContain("test.skip");
  expect(() => formatRegressionTests(mixed, "ja", true)).toThrow("テスト未生成");
  expect(() => formatRegressionTests(report("shipping"), "en", true)).not.toThrow();
});
