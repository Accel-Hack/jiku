import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  formatToolDiagnosticText,
  formatToolReportJson,
} from "@jiku-lang/jiku/tools/diagnostics";
import { lintSpecs } from "@jiku-lang/jiku/tools/lint";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-lint-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const rulePage = (key: string, refLine = "", desc = "説明") =>
  `[spec ${key}] "頁"
version = 1

[[acceptance_criteria #ac]] "${desc}"
[scenario] "確認"
given = "条件"
when = "実行"
then = "結果"
${refLine}
`;

test("lintSpecs reports each finding with a stable code", async () => {
  const a = join(dir, "A.jiku");
  const b = join(dir, "B.jiku");
  const c = join(dir, "C.jiku");
  const d = join(dir, "D.jiku");
  await writeFile(
    a,
    `[spec A] "頁"
version = 1

[[acceptance_criteria #ac]] "確認"
[scenario] "自分欠落"
given = "g"
when = "w"
then = "t"
ref = &A#missing

[case #c1]
input.k = "v"
expected = "ok"
requirement_ref = &Z
`,
  );
  await writeFile(b, rulePage("A"));
  await writeFile(
    c,
    '[spec C] "壊れ"\nversion = 1\n\n[[decision_table #r]] "表"\nhit_policy = invalid_policy\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n',
  );
  await writeFile(d, Buffer.from([0xff]));
  const result = await lintSpecs(dir);
  expect(result.files).toBe(4);
  expect(
    result.diagnostics.map((x) => [x.file, x.severity, x.code]),
  ).toEqual([
    [a, "warning", "JIKU_REF_NOT_FOUND"],
    [b, "error", "JIKU_DUPLICATE_SPEC_KEY"],
    [c, "error", "JIKU_SCHEMA_INVALID"],
    [d, "error", "JIKU_INPUT_READ"],
    [a, "error", "JIKU_REF_NOT_FOUND"],
  ]);
  const schema = result.diagnostics.find((x) => x.file === c);
  expect(schema?.span?.start.line).toBe(5);
  expect(result.errors).toHaveLength(4);
  expect(result.warnings).toEqual([
    `${a}: 入力内に参照先が見つかりません（spec://Z）。`,
  ]);
  expect(formatToolDiagnosticText(result.diagnostics[0]!)).toBe(
    `警告: ${a}: 入力内に参照先が見つかりません（spec://Z）。`,
  );
  const report = JSON.parse(
    formatToolReportJson({
      version: 1,
      files: result.files,
      diagnostics: result.diagnostics,
    }),
  );
  expect(report.version).toBe(1);
  expect(report.diagnostics).toHaveLength(5);
});

test("the JSON report writes unpaired surrogates as U+FFFD", () => {
  const line = formatToolReportJson({
    version: 1,
    files: 1,
    diagnostics: [
      {
        file: "A.jiku",
        code: "JIKU_X",
        severity: "warning",
        message: "a\ud800b \ud83d\ude00 \udc00",
      },
    ],
  });
  expect(line).not.toContain("\\ud");
  expect(JSON.parse(line).diagnostics[0].message).toBe("a\uFFFDb \u{1F600} \uFFFD");
});

test("lint warnings carry the rule as JIKU_LINT_<RULE>", async () => {
  const file = join(dir, "W.jiku");
  await writeFile(file, rulePage("W", "", "a\u200bb"));
  const { diagnostics } = await lintSpecs(file);
  expect(diagnostics.map((x) => x.code)).toContain(
    "JIKU_LINT_INVISIBLE_CHARACTER",
  );
});

test("partial input skips absent pages but still checks anchors on present pages", async () => {
  const a = join(dir, "A.jiku");
  const b = join(dir, "B.jiku");
  await writeFile(
    a,
    `[spec A] "頁"
version = 1

[[acceptance_criteria #ac]] "確認"
[scenario] "欠落"
given = "g"
when = "w"
then = "t"
ref = &B#missing

[case #c1]
input.k = "v"
expected = "ok"
requirement_ref = &Z

[case #c2]
input.k = "v"
expected = "ok"
requirement_ref = &B#ac
`,
  );
  await writeFile(b, rulePage("B"));
  const { warnings, errors } = await lintSpecs([a, b], { partial: true });
  expect(errors).toEqual([]);
  expect(warnings).toEqual([
    `${a}: 入力内に参照先が見つかりません（spec://B#missing）。`,
  ]);
});

test("lintSpecs checks cross-page acceptance_case_mismatch and decision_table_gap", async () => {
  const rulesFile = join(dir, "RULES.jiku");
  const testFile = join(dir, "TEST.jiku");
  await writeFile(
    rulesFile,
    `[spec RULES] "ルール"
version = 1

[[decision_table #fee]] "送料"
hit_policy = unique
condition_domains."会員" = ["有料", "無料"]
| "会員" => "送料" |
| --- => --- |
| "有料" => "無料" |
`,
  );
  await writeFile(
    testFile,
    `[spec TEST] "検証"
version = 1

[[acceptance_criteria #ac]] "受け入れ"
[scenario] "別ページ参照"
given = "有料会員"
when = "送料確認"
then = "誤期待"
ref = &RULES#fee

[case #c1]
input."会員" = "有料"
expected = "550円"
`,
  );
  const res = await lintSpecs([rulesFile, testFile]);
  expect(res.errors).toEqual([]);
  const codes = res.diagnostics.map((d) => [d.file, d.code]);
  expect(codes).toContainEqual([rulesFile, "JIKU_LINT_DECISION_TABLE_GAP"]);
  expect(codes).toContainEqual([testFile, "JIKU_LINT_ACCEPTANCE_CASE_MISMATCH"]);
});

test("diagnostics carry accurate source spans across refs, duplicate keys, and lint rules", async () => {
  const a = join(dir, "A.jiku");
  const dup = join(dir, "DUP.jiku");
  await writeFile(
    a,
    `[spec A] "検証"
version = 1

[[acceptance_criteria #ac]] "確認"
[scenario] "欠落リンク"
given = "g"
when = "w"
then = "t"
ref = &A#missing

[[state_transitions #st]] "状態"
initial = open
terminal = [closed]
open -> closed : "閉じる"

[invariant #no-close] "禁止"
forbid.states = [closed]
`,
  );
  await writeFile(dup, rulePage("A"));
  const res = await lintSpecs([a, dup]);

  const refErr = res.diagnostics.find((d) => d.code === "JIKU_REF_NOT_FOUND");
  expect(refErr?.span?.start.line).toBe(9);

  const dupErr = res.diagnostics.find((d) => d.code === "JIKU_DUPLICATE_SPEC_KEY");
  expect(dupErr?.span?.start.line).toBe(1);

  const invWarn = res.diagnostics.find(
    (d) => d.code === "JIKU_LINT_STATE_INVARIANT_VIOLATION",
  );
  expect(invWarn?.span?.start.line).toBe(16);
});
