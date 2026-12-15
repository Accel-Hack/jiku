import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  exportCases,
  exportCasesFromSources,
  formatTestOracleJson,
} from "@jiku-lang/jiku/tools/export-cases";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-export-cases-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const rulesPage = `[spec RULE-100] "送料ルール"
version = 1

[[decision_table #fee]] "送料判定"
hit_policy = unique
| "会員" | "金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |
`;

const testPage = `[spec TEST-100] "送料受け入れ"
version = 1

[[acceptance_criteria #ac]] "受け入れテスト"
[scenario] "送料計算"
given = "カートに商品がある"
when = "送料を計算する"
then = "送料ルールに一致する"
ref = &RULE-100#fee

[case #paid-small]
input."会員" = "有料"
input."金額" = "5000円未満"
expected = "無料"

[case #free-small-wrong]
input."会員" = "無料"
input."金額" = "5000円未満"
expected = "無料"
`;

test("exportCases loads a directory, extracts oracles, and cross-checks acceptance cases across pages", async () => {
  await writeFile(join(dir, "RULE-100.jiku"), rulesPage);
  await writeFile(join(dir, "TEST-100.jiku"), testPage);

  const bundle = await exportCases(dir);
  expect(bundle.version).toBe(1);
  expect(bundle.files).toBe(2);
  expect(bundle.diagnostics).toEqual([]);
  expect(bundle.pages.map((p) => p.specKey)).toEqual(["RULE-100", "TEST-100"]);
  expect(bundle.pages[0]!.decisionTables).toHaveLength(1);
  expect(bundle.pages[1]!.acceptanceCases).toHaveLength(2);

  expect(bundle.crossChecks).toHaveLength(1);
  const check = bundle.crossChecks[0]!;
  expect(check.specKey).toBe("TEST-100");
  expect(check.report.checkedCases).toBe(2);
  expect(check.report.passedCount).toBe(1);
  expect(check.report.failedCount).toBe(1);
  expect(check.report.results.map((r) => [r.caseId, r.status])).toEqual([
    ["paid-small", "pass"],
    ["free-small-wrong", "mismatch"],
  ]);

  const pretty = formatTestOracleJson(bundle, true);
  expect(pretty.endsWith("\n")).toBe(true);
  expect(JSON.parse(pretty)).toEqual(bundle);

  const compact = formatTestOracleJson(bundle, false);
  expect(compact.trim().includes("\n")).toBe(false);
});

test("exportCasesFromSources reports read errors, parse errors, and duplicate spec keys", () => {
  const bundle = exportCasesFromSources([
    { file: "broken-read.jiku", readError: new Error("EACCES") },
    { file: "broken-parse.jiku", source: "[spec BAD] \"broken\"\n[[unknown #x]] \"x\"\n" },
    { file: "a.jiku", source: rulesPage },
    { file: "dup.jiku", source: rulesPage },
  ]);

  expect(bundle.files).toBe(4);
  expect(bundle.pages.map((p) => p.specKey)).toEqual(["RULE-100"]);
  expect(bundle.diagnostics.map((d) => [d.file, d.code])).toEqual([
    ["broken-read.jiku", "JIKU_INPUT_READ"],
    ["broken-parse.jiku", expect.stringMatching(/^JIKU_/)],
    ["dup.jiku", "JIKU_DUPLICATE_SPEC_KEY"],
  ]);
});

test("formatTestOracleJson replaces unpaired UTF-16 surrogates with U+FFFD", () => {
  const bundle = exportCasesFromSources([
    {
      file: "surrogate.jiku",
      source: `[spec SUR-1] "title"\nversion = 1\n\n[[decision_table #r]] "x"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n`,
    },
  ]);
  expect(bundle.diagnostics).toEqual([]);
  bundle.pages[0]!.title = "a\ud800b \ud83d\ude00 \udc00";
  const text = formatTestOracleJson(bundle, false);
  expect(text).not.toContain("\\ud");
  expect(JSON.parse(text).pages[0].title).toBe("a\uFFFDb \u{1F600} \uFFFD");
});

test("exportCases forwards stateMachine options and deduplicates overlapping file and directory inputs", async () => {
  const stPage = `[spec ST-200] "出荷フロー"
version = 1

[[state_transitions #ship]] "出荷"
mode = single
initial = waiting
terminal = [shipped]

[flag #verified] "住所確認済み"
default = false

[transitions]
waiting -> shipped : "出荷開始" { requires.flags.verified = true }
`;
  const file = join(dir, "ST-200.jiku");
  await writeFile(file, stPage);

  const bundleBlocked = await exportCases([dir, file], {
    stateMachine: { fixedFlags: { verified: false } },
  });
  expect(bundleBlocked.files).toBe(1);
  expect(bundleBlocked.diagnostics).toEqual([]);
  expect(
    bundleBlocked.pages[0]!.stateMachines[0]!.unreachableTransitions.map(
      (t) => t.key,
    ),
  ).toEqual(["main:waiting->shipped:出荷開始"]);

  const bundleOpen = await exportCases([file], {
    stateMachine: { fixedFlags: { verified: true } },
  });
  expect(bundleOpen.pages[0]!.stateMachines[0]!.unreachableTransitions).toEqual(
    [],
  );
  expect(
    bundleOpen.pages[0]!.stateMachines[0]!.coveringTraces.map((t) => t.target),
  ).toEqual(["main:waiting->shipped:出荷開始"]);
});

