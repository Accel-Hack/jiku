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

const page = (key: string, body: string) =>
  `[spec ${key}] "頁"\nversion = 1\n\n[[markdown #body]] "本文"\nbody = "${body}"\n`;

test("lintSpecs reports each finding with a stable code", async () => {
  const a = join(dir, "A.jiku");
  const b = join(dir, "B.jiku");
  const c = join(dir, "C.jiku");
  const d = join(dir, "D.jiku");
  await writeFile(a, page("A", "[自分](spec://A#missing) [他](spec://Z)"));
  await writeFile(b, page("A", "重複"));
  await writeFile(c, '[spec C] "壊れ"\nversion = 1\n\n[[markdown #body]] "本文"\nbody = 42\n');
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
  // The text lines carry the same findings for people and for native parity.
  expect(result.errors).toHaveLength(4);
  expect(result.warnings).toEqual([
    `${a}: 入力内に参照先が見つかりません（spec://Z）。`,
  ]);
  expect(formatToolDiagnosticText(result.diagnostics[0]!)).toBe(
    `警告: ${a}: 入力内に参照先が見つかりません（spec://Z）。`,
  );
  const report = JSON.parse(
    formatToolReportJson({ version: 1, files: result.files, diagnostics: result.diagnostics }),
  );
  expect(report.version).toBe(1);
  expect(report.diagnostics).toHaveLength(5);
});

test("the JSON report writes unpaired surrogates as U+FFFD", () => {
  const line = formatToolReportJson({
    version: 1,
    files: 1,
    diagnostics: [
      { file: "A.jiku", code: "JIKU_X", severity: "warning", message: "a\ud800b \ud83d\ude00 \udc00" },
    ],
  });
  expect(line).not.toContain("\\ud");
  expect(JSON.parse(line).diagnostics[0].message).toBe("a\uFFFDb \u{1F600} \uFFFD");
});

test("lint warnings carry the rule as JIKU_LINT_<RULE>", async () => {
  const file = join(dir, "W.jiku");
  await writeFile(file, page("W", "a​b"));
  const { diagnostics } = await lintSpecs(file);
  expect(diagnostics.map((x) => x.code)).toContain(
    "JIKU_LINT_INVISIBLE_CHARACTER",
  );
});

test("partial input skips absent pages but still checks anchors on present pages", async () => {
  const a = join(dir, "A.jiku");
  const b = join(dir, "B.jiku");
  await writeFile(a, page("A", "[他](spec://Z) [欠落](spec://B#missing) [有](spec://B#body)"));
  await writeFile(b, page("B", "対象"));
  const { warnings, errors } = await lintSpecs([a, b], { partial: true });
  expect(errors).toEqual([]);
  expect(warnings).toEqual([`${a}: 入力内に参照先が見つかりません（spec://B#missing）。`]);
});

test("lintSpecs checks cross-page acceptance_case_mismatch and glossary_avoid_term", async () => {
  const glossaryFile = join(dir, "GLOSS.jiku");
  const rulesFile = join(dir, "RULES.jiku");
  const testFile = join(dir, "TEST.jiku");
  await writeFile(
    glossaryFile,
    `[spec GLOSS] "用語"
version = 1

[[glossary_items #terms]] "用語集"
[term #member] "会員"
definition = "登録済み利用者"
avoid = ["顧客", "user"]
`,
  );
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

[[markdown #note]] "補足"
body = """markdown
顧客には無料配送する。\`user\` や userId は除外、user は検出。
"""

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
  const res = await lintSpecs([glossaryFile, rulesFile, testFile]);
  expect(res.errors).toEqual([]);
  const codes = res.diagnostics.map((d) => [d.file, d.code]);
  expect(codes).toContainEqual([rulesFile, "JIKU_LINT_DECISION_TABLE_GAP"]);
  expect(codes).toContainEqual([testFile, "JIKU_LINT_ACCEPTANCE_CASE_MISMATCH"]);
  expect(codes).toContainEqual([testFile, "JIKU_LINT_GLOSSARY_AVOID_TERM"]);
  const glossaryWarnings = res.diagnostics.filter(
    (d) => d.file === testFile && d.code === "JIKU_LINT_GLOSSARY_AVOID_TERM",
  );
  // Detects "顧客" and standalone "user", ignoring inline code `user` and substring "userId"
  expect(glossaryWarnings).toHaveLength(2);

  // Target-file filtering omits diagnostics from non-target files
  const { inspectCrossPageLintDiagnostics } = await import(
    "@jiku-lang/jiku/tools/lint-page"
  );
  const direct = inspectCrossPageLintDiagnostics([
    {
      spec_key: "GLOSS",
      decisionTables: [],
      acceptanceBlocks: [],
      glossaryAvoids: [{ term: "会員", avoid: "顧客" }],
      proseBlocks: [],
    },
    {
      spec_key: "TEST",
      decisionTables: [],
      acceptanceBlocks: [],
      glossaryAvoids: [],
      proseBlocks: [
        { id: "note", title: "補足", type: "markdown", text: "顧客へ通知" },
      ],
    },
  ]);
  expect(direct.TEST).toHaveLength(1);
  expect(direct.TEST?.[0]?.code).toBe("JIKU_LINT_GLOSSARY_AVOID_TERM");
});

test("diagnostics carry accurate source spans across refs, duplicate keys, missing fields, and lint rules", async () => {
  const a = join(dir, "A.jiku");
  const dup = join(dir, "DUP.jiku");
  await writeFile(
    a,
    `[spec A] "検証"
version = 1

[[markdown #m]] "本文"
body = "リンク [欠落](spec://A#missing) を確認"

[[api_operation #api]] "API"
method = GET
path = "/items"
[response "200"] "成功"

[[state_transitions #st]] "状態"
initial = open
terminal = [closed]
open -> closed : "閉じる"

[invariant #no-close] "禁止"
forbid.states = [closed]
`,
  );
  await writeFile(
    dup,
    '[spec A] "重複"\nversion = 1\n\n[[markdown #dup]] "重複本文"\nbody = "x"\n',
  );
  const res = await lintSpecs([a, dup]);

  const refErr = res.diagnostics.find((d) => d.code === "JIKU_REF_NOT_FOUND");
  expect(refErr?.span?.start.line).toBe(5);

  const dupErr = res.diagnostics.find((d) => d.code === "JIKU_DUPLICATE_SPEC_KEY");
  expect(dupErr?.span?.start.line).toBe(1);

  const missingWarn = res.diagnostics.find((d) => d.code === "JIKU_MISSING_FIELDS");
  expect(missingWarn?.span?.start.line).toBe(7);

  const invWarn = res.diagnostics.find(
    (d) => d.code === "JIKU_LINT_STATE_INVARIANT_VIOLATION",
  );
  expect(invWarn?.span?.start.line).toBe(17);
});
