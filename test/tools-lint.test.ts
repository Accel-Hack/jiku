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
