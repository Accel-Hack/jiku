import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { maxSpecJikuLength } from "@jiku-lang/jiku/document";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { formatSpecs } from "@jiku-lang/jiku/tools/fmt";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-fmt-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test.each([
  { name: "isolated high surrogate", body: "\ud800" },
  { name: "isolated low surrogate in multiline text", body: "first\n\udfff" },
  { name: "valid pair and isolated surrogate", body: "😀\n\ud800" },
])("formatSpecs preserves $name across UTF-8 writes", async ({ body }) => {
  const file = join(dir, "UTF8.jiku");
  const source = `[spec A] "A"\n[[decision_table #m]] "Body"\ndescription = ${JSON.stringify(body)}\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n`;
  await writeFile(file, source, "utf8");

  const result = await formatSpecs(file);
  expect(result.errors).toEqual([]);
  expect(result.changed).toEqual([file]);
  const saved = await readFile(file, "utf8");
  expect(saved).toContain(`description = ${JSON.stringify(body)}\n`);
  expect(parseSpecJiku(saved)).toEqual(parseSpecJiku(source));
  expect((await formatSpecs(file, { check: true })).unchanged).toBe(1);
});

test("formatSpecs rejects an empty directory and excludes non-.jiku files", async () => {
  await writeFile(join(dir, "README.md"), "notes");
  await expect(formatSpecs(dir)).rejects.toThrow(".jiku ファイルがありません");
});

const indexedTable = `[spec DB] "DB"
[[data_model #db]] "Tables"
[table #audit]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | int | false | null |
`;

test("formatSpecs saves an index title as its description", async () => {
  const file = join(dir, "index.jiku");
  await writeFile(file, indexedTable + '[index #idx] "監査用" { columns = [id] }\n');
  const formatted = await formatSpecs(file);
  expect(formatted.errors).toEqual([]);
  expect(formatted.changed).toEqual([file]);
  const saved = await readFile(file, "utf8");
  expect(saved).toContain('description = "監査用"');
  expect(parseSpecJiku(saved).blocks[0]).toMatchObject({
    tables: [{ indexes: [{ name: "idx", columns: ["id"], description: "監査用" }] }],
  });
  expect((await formatSpecs(file, { check: true })).unchanged).toBe(1);
});

test.each([
  '[index "idx"] "監査用" { columns = [id], description = "別の説明" }',
  '[index #idx] "監査用" { columns = [id] }\ndescription = "別の説明"',
])("formatSpecs retains the source when the index description is defined twice: %s", async (index) => {
  const file = join(dir, "duplicate.jiku");
  const source = indexedTable + index + "\n";
  await writeFile(file, source);
  const result = await formatSpecs(file);
  expect(result.diagnostics.map((d) => d.code)).toEqual(["JIKU_DUPLICATE_KEY"]);
  expect(result.changed).toEqual([]);
  expect(await readFile(file, "utf8")).toBe(source);
});

test("formatSpecs formats unaligned pipe tables and BOM/CRLF inputs to canonical LF pipe syntax and is idempotent under --check", async () => {
  const file = join(dir, "REQ.jiku");
  const unformattedSource =
    '\ufeff[spec REQ] "要件"\r\n[[decision_table #roles]] "ロール"\r\n|"立場"=>"権限"|\r\n|-----=>----|\r\n|  "Admin"  =>"承認可"|\r\n';
  await writeFile(file, unformattedSource, "utf8");

  const checkBefore = await formatSpecs(dir, { check: true });
  expect(checkBefore).toEqual({
    files: 1,
    changed: [],
    unformatted: [file],
    unchanged: 0,
    errors: [],
    diagnostics: [
      {
        file,
        code: "JIKU_FMT_UNFORMATTED",
        severity: "error",
        message: "正規形ではありません。",
      },
    ],
  });
  expect(await readFile(file, "utf8")).toBe(unformattedSource);

  const formatted = await formatSpecs(dir);
  expect(formatted).toEqual({
    files: 1,
    changed: [file],
    unformatted: [],
    unchanged: 0,
    errors: [],
    diagnostics: [],
  });
  const rewritten = await readFile(file, "utf8");
  expect(rewritten.startsWith("\ufeff")).toBe(false);
  expect(rewritten.includes("\r")).toBe(false);
  expect(rewritten).toContain('| "立場" => "権限" |\n| --- => --- |\n');
  expect(rewritten).toContain('| "Admin" => "承認可" |\n');

  const checkAfter = await formatSpecs(file, { check: true });
  expect(checkAfter).toEqual({
    files: 1,
    changed: [],
    unformatted: [],
    unchanged: 1,
    errors: [],
    diagnostics: [],
  });
});

test.each([
  {
    block:
      '[[acceptance_criteria #accept]] "Acceptance"\nscenarios = "keep this note"\n[scenario] "Review"\ngiven = "draft"\nwhen = "review"\nthen = "approved"\n',
    code: "JIKU_INVALID_TYPE",
    line: 3,
  },
  {
    block:
      '[[api_operation #api]] "API"\nmethod = GET\npath = "/x"\n[response "200"] "OK"\n[response "200"] "Dup"\n',
    code: "JIKU_DUPLICATE_KEY",
    line: 6,
  },
])("formatSpecs keeps the original on $code", async ({ block, code, line }) => {
  const file = join(dir, "invalid.jiku");
  const source = '[spec A] "A"\n' + block;
  await writeFile(file, source);
  const result = await formatSpecs(file);
  expect(result.changed).toEqual([]);
  expect(result.diagnostics.map((d) => [d.code, d.span?.start.line])).toEqual([
    [code, line],
  ]);
  expect(await readFile(file, "utf8")).toBe(source);
});

test("formatSpecs reports syntax errors without overwriting invalid files and processes valid siblings", async () => {
  const bad = join(dir, "BAD.jiku");
  const good = join(dir, "GOOD.jiku");
  const badSource = '[spec BAD] "壊れた"\nversion = 01\n';
  const goodSource =
    '[spec GOOD] "正常"\n[[decision_table #m]] "M"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |';
  await writeFile(bad, badSource, "utf8");
  await writeFile(good, goodSource, "utf8");
  const result = await formatSpecs(dir);
  expect(result.files).toBe(2);
  expect(result.changed).toEqual([good]);
  expect(result.errors).toHaveLength(1);
  expect(result.errors[0]).toContain("BAD.jiku");
  expect(result.diagnostics.map((d) => [d.file, d.code])).toEqual([
    [bad, "JIKU_LEX_LEADING_ZERO"],
  ]);
  expect(await readFile(bad, "utf8")).toBe(badSource);
  expect(await readFile(good, "utf8")).toContain("version = 1\n");
});

test.skipIf(process.platform === "win32")(
  "formatSpecs reports explicit symlinks separately from their targets",
  async () => {
    const good = join(dir, "GOOD.jiku");
    const linkPath = join(dir, "LINK.jiku");
    await writeFile(
      good,
      '[spec GOOD] "正常"\n[[decision_table #m]] "M"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |',
    );
    await symlink(good, linkPath);

    expect(await formatSpecs(dir, { check: true })).toMatchObject({
      files: 1,
      unformatted: [good],
      errors: [],
    });
    const linkRes = await formatSpecs(linkPath);
    expect(linkRes.errors).toHaveLength(1);
    expect(linkRes.errors[0]).toContain("通常ファイル以外");

    for (const paths of [
      [linkPath, good],
      [good, linkPath],
    ]) {
      expect(await formatSpecs(paths, { check: true })).toMatchObject({
        files: 2,
        unformatted: [good],
        errors: linkRes.errors,
      });
    }
  },
);

test("formatSpecs formats every file from several inputs once", async () => {
  const first = join(dir, "A.jiku");
  const second = join(dir, "B.jiku");
  await writeFile(
    first,
    '[spec A] "設計"\r\n[[decision_table #body]] "概要"\r\n| "k" => "v" |\r\n| --- => --- |\r\n| "a" => "b" |\r\n',
  );
  await writeFile(
    second,
    '[spec B] "要件"\r\n[[decision_table #body]] "概要"\r\n| "k" => "v" |\r\n| --- => --- |\r\n| "a" => "b" |\r\n',
  );
  const result = await formatSpecs([first, dir]);
  expect(result.files).toBe(2);
  expect(result.changed.sort()).toEqual([first, second]);
  expect(result.errors).toEqual([]);
});

test("formatSpecs only writes canonical documents that fit the input limit", async () => {
  const file = join(dir, "limit.jiku");
  const prefix =
    '[spec A] "A"\n[[decision_table #t]] "T"\n| "col" => "out" |\n| --- => --- |\n| "';
  const suffix = '" => "ok" |\n';
  const canonicalOverhead =
    formatSpecJiku(parseSpecJiku(prefix + "a" + suffix)).length -
    (prefix.length + 1 + suffix.length);
  expect(canonicalOverhead).toBeGreaterThan(0);
  const input = (length: number) =>
    prefix + "a".repeat(length - prefix.length - suffix.length) + suffix;

  const oversized = input(maxSpecJikuLength);
  await writeFile(file, oversized);
  for (const check of [true, false]) {
    const result = await formatSpecs(file, { check });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("100 万文字");
    expect(result.changed).toEqual([]);
    expect(await readFile(file, "utf8")).toBe(oversized);
  }

  await writeFile(file, input(maxSpecJikuLength - canonicalOverhead));
  expect((await formatSpecs(file)).changed).toEqual([file]);
  expect((await readFile(file, "utf8")).length).toBe(maxSpecJikuLength);
  expect((await formatSpecs(file, { check: true })).unchanged).toBe(1);
});

test("formatSpecs keeps // comments", async () => {
  const file = join(dir, "NOTE.jiku");
  await writeFile(
    file,
    '// owner: team-a\n[spec NOTE] "注記"\nversion=1 // bump on release\n\n[[decision_table #body]] "本文"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n',
    "utf8",
  );
  expect((await formatSpecs(dir)).changed).toEqual([file]);
  expect(await readFile(file, "utf8")).toBe(
    '// owner: team-a\n[spec NOTE] "注記"\nversion = 1 // bump on release\n\n[[decision_table #body]] "本文"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |\n',
  );
  expect((await formatSpecs(dir, { check: true })).unformatted).toEqual([]);
});

test.each([
  '[transitions] { guard = "管理者のみ" }',
  '[transitions] { guard = ? "承認者を確認" }',
  "[transitions #group]",
  '[transitions "group"]',
  '[transitions] "審査"',
])(
  "formatSpecs preserves the original source for an invalid edge section header %s",
  async (header) => {
    const file = join(dir, "states.jiku");
    const source = `[spec S] "S"\n[[state_transitions #states]] "States"\n${header}\ndraft -> approved : "承認"\n`;
    await writeFile(file, source);
    const result = await formatSpecs(file);
    expect(result.diagnostics.map((d) => d.code)).toContain(
      "JIKU_UNEXPECTED_SECTION",
    );
    expect(result.changed).toEqual([]);
    expect(await readFile(file, "utf8")).toBe(source);
  },
);

test("formatSpecs preserves an acceptance case with an unsupported title", async () => {
  const file = join(dir, "case.jiku");
  const source = `[spec A] "A"
[[acceptance_criteria #rules]] "受け入れ条件"
[scenario] "送金"
given = "申請がある"
when = "承認される"
then = "記録される"
[case #limit] "上限額ちょうど"
input.amount = 1000
expected = "成功"
`;
  await writeFile(file, source);
  const result = await formatSpecs(file);
  expect(result.diagnostics).toMatchObject([
    {
      code: "JIKU_UNEXPECTED_SECTION",
      path: "blocks.0.scenarios.0.cases.0",
    },
  ]);
  expect(result.changed).toEqual([]);
  expect(await readFile(file, "utf8")).toBe(source);
});
