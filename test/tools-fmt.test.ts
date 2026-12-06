import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatSpecs } from "@jiku-lang/jiku/tools/fmt";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-fmt-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("formatSpecs rejects an empty directory and excludes non-.jiku files", async () => {
  await writeFile(join(dir, "README.md"), "notes");
  await expect(formatSpecs(dir)).rejects.toThrow(".jiku ファイルがありません");
});

test("formatSpecs formats legacy tables and BOM/CRLF inputs to canonical LF pipe syntax and is idempotent under --check", async () => {
  const file = join(dir, "REQ.jiku");
  const unformattedSource =
    '\ufeff[spec REQ] "要件"\r\n[[table #roles]] "ロール"\r\ncolumns = ["立場", "権限"]\r\nrow ["Admin", "承認可"]\r\n';
  await writeFile(file, unformattedSource, "utf8");

  // --check reports unformatted without mutating the file
  const checkBefore = await formatSpecs(dir, { check: true });
  expect(checkBefore).toEqual({
    files: 1,
    changed: [],
    unformatted: [file],
    unchanged: 0,
    errors: [],
  });
  expect(await readFile(file, "utf8")).toBe(unformattedSource);

  // format rewrites to canonical no-BOM LF pipe syntax
  const formatted = await formatSpecs(dir);
  expect(formatted).toEqual({
    files: 1,
    changed: [file],
    unformatted: [],
    unchanged: 0,
    errors: [],
  });
  const rewritten = await readFile(file, "utf8");
  expect(rewritten.startsWith("\ufeff")).toBe(false);
  expect(rewritten.includes("\r")).toBe(false);
  expect(rewritten).toContain('| "立場" | "権限" |\n| --- | --- |\n');
  expect(rewritten).toContain('| "Admin" | "承認可" |\n');

  // second --check passes with 0 unformatted
  const checkAfter = await formatSpecs(file, { check: true });
  expect(checkAfter).toEqual({
    files: 1,
    changed: [],
    unformatted: [],
    unchanged: 1,
    errors: [],
  });
});

test("formatSpecs reports syntax errors without overwriting invalid files and processes valid siblings", async () => {
  const bad = join(dir, "BAD.jiku");
  const good = join(dir, "GOOD.jiku");
  const badSource = '[spec BAD] "壊れた"\nversion = 01\n';
  const goodSource = '[spec GOOD] "正常"\n[[markdown #m]] "M"\nbody = "ok"';
  await writeFile(bad, badSource, "utf8");
  await writeFile(good, goodSource, "utf8");
  const result = await formatSpecs(dir);
  expect(result.files).toBe(2);
  expect(result.changed).toEqual([good]);
  expect(result.errors).toHaveLength(1);
  expect(result.errors[0]).toContain("BAD.jiku");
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
      '[spec GOOD] "正常"\n[[markdown #m]] "M"\nbody = "ok"',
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
    '[spec A] "設計"\r\n[[markdown #body]] "概要"\r\nbody = "内容"\r\n',
  );
  await writeFile(
    second,
    '[spec B] "要件"\r\n[[markdown #body]] "概要"\r\nbody = "内容"\r\n',
  );
  const result = await formatSpecs([first, dir]);
  expect(result.files).toBe(2);
  expect(result.changed.sort()).toEqual([first, second]);
  expect(result.errors).toEqual([]);
});
