import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import invalidSyntax from "../../spec/conformance/core/invalid.json";
import invalidPages from "../../spec/conformance/catalog/invalid.json";
import lintPages from "../../spec/conformance/catalog/lint.json";
import { formatToolReportJson } from "../../src/tools/diagnostics";
import { lintSpecs } from "../../src/tools/lint";

const binary = resolve(process.argv[2] ?? "");
const work = resolve(".work");
mkdirSync(work, { recursive: true });
const dir = mkdtempSync(join(work, "lint-parity-"));
const cache = join(dir, "cache");
const options = {
  cwd: dir,
  encoding: "utf8",
  env: { ...process.env, PATH: "", JIKU_LINT_CACHE_DIR: cache },
} as const;

async function compare(paths: string[], flags: string[] = []) {
  const { files, errors, warnings, diagnostics } = await lintSpecs(paths, {
    partial: flags.includes("--partial"),
  });
  const result = spawnSync(binary, [...flags, ...paths], options);
  assert.ifError(result.error);
  const expectedStderr = [
    ...warnings.map((w) => `警告: ${w}\n`),
    ...errors.map((e) => `エラー: ${e}\n`),
  ].join("");
  assert.equal(
    result.stderr,
    Buffer.from(expectedStderr, "utf8").toString("utf8"),
  );
  assert.equal(result.status, errors.length ? 1 : 0);
  assert.equal(
    result.stdout,
    `${files} ファイル、エラー ${errors.length} 件、警告 ${warnings.length} 件\n`,
  );
  // tooling.md 3.3: one JSON line on stdout, nothing on stderr, same exit status.
  const json = spawnSync(binary, [...flags, "--format", "json", ...paths], options);
  assert.ifError(json.error);
  assert.equal(json.stderr, "");
  assert.equal(json.status, errors.length ? 1 : 0);
  assert.equal(json.stdout.split("\n").length, 2);
  assert.deepEqual(
    JSON.parse(json.stdout),
    JSON.parse(formatToolReportJson({ version: 1, files, diagnostics })),
  );
}

try {
  await compare(
    [resolve(import.meta.dir, "../../examples"), resolve(import.meta.dir, "../../examples/spec-catalog")],
    ["--no-cache"],
  );
  const invalidDir = join(dir, "invalid");
  mkdirSync(invalidDir);
  for (const fixture of [...invalidSyntax.cases, ...invalidPages.cases]) {
    writeFileSync(join(invalidDir, `${fixture.id}.jiku`), fixture.input);
  }
  await compare([invalidDir]);
  const lintDir = join(dir, "lint");
  mkdirSync(lintDir);
  for (const fixture of lintPages.cases) {
    writeFileSync(join(lintDir, `${fixture.id}.jiku`), fixture.input);
  }
  await compare([lintDir]);
  const crossDir = join(dir, "cross");
  mkdirSync(crossDir);
  writeFileSync(
    join(crossDir, "G.jiku"),
    '[spec G] "用語"\n[[glossary_items #g]] "用語集"\n[term #member] "会員"\ndefinition = "利用者"\navoid = ["顧客"]\n',
  );
  writeFileSync(
    join(crossDir, "R.jiku"),
    '[spec R] "判定"\n[[decision_table #fee]] "送料"\nhit_policy = unique\ncondition_domains."会員" = ["有料", "無料"]\n| "会員" => "送料" |\n| --- => --- |\n| "有料" => "無料" |\n',
  );
  writeFileSync(
    join(crossDir, "T.jiku"),
    '[spec T] "検証"\n[[markdown #m]] "本文"\nbody = "顧客に適用"\n[[acceptance_criteria #ac]] "受入"\n[scenario] "確認"\ngiven = "有料"\nwhen = "計算"\nthen = "結果"\nref = &R#fee\n[case #c1]\ninput."会員" = "有料"\nexpected = "550円"\n',
  );
  await compare([crossDir]); // cold cache cross-page lint parity
  await compare([crossDir]); // warm cache cross-page lint parity
  const a = join(dir, "A.jiku");
  const b = join(dir, "B.jiku");
  writeFileSync(
    a,
    '[spec A] "参照"\n[[markdown #body]] "本文"\nbody = "[本文](spec://B#body) [別ページ](spec://Missing) [欠落](spec://A#missing)"',
  );
  const page = '[spec B] "対象"\n[[markdown #body]] "本文"\nbody = "内容"';
  writeFileSync(b, page);
  await compare([dir, a, b]); // overlapping directory and explicit inputs
  await compare([dir]); // every page cached
  await compare([a], ["--partial"]); // pages outside the input are skipped, A#missing is not
  await compare([a, b], ["--partial"]); // missing anchors on present pages still warn
  const relative = spawnSync(binary, ["."], options);
  const explicit = spawnSync(binary, ["A.jiku", "B.jiku"], options);
  assert.equal(relative.stderr, explicit.stderr);
  const parent = spawnSync(binary, ["invalid/.."], options);
  assert.equal(parent.stderr, explicit.stderr);
  assert.equal(parent.stdout, explicit.stdout);
  assert.equal(parent.status, explicit.status);
  // Invalid UTF-8 inside a string must not be silently accepted as U+FFFD.
  writeFileSync(
    b,
    Buffer.concat([Buffer.from(page.slice(0, -1)), Buffer.from([0xff, 0x22])]),
  );
  await compare([dir]);
  writeFileSync(b, page.replace("#body", "#gone"));
  await compare([dir]); // an unchanged page's reference became a warning
  for (const slot of readdirSync(cache))
    writeFileSync(join(cache, slot), "truncated");
  await compare([dir]); // corrupt cache is a miss
  writeFileSync(b, page.replace("spec B", "spec A"));
  await compare([dir]); // duplicate key suppresses diagnostics from the second copy
  writeFileSync(b, '[spec B] "仕様違反"\n[[markdown #body]] "本文"\nbody = 42');
  await compare([dir]);
  writeFileSync(b, '[spec B] "構文違反"\n[[markdown');
  await compare([dir]);
  writeFileSync(
    b,
    '[spec B] "推奨項目"\n[[api_operation #list]] "一覧"\nmethod = GET\npath = "/items"\n[response "200"] "成功"',
  );
  await compare([b]); // warnings alone exit successfully
  writeFileSync(
    b,
    page.replace('"本文"', '"\\ud800"').replace("内容", "文".repeat(8001)),
  );
  await compare([b]); // include thousands separators without relying on host locales
  rmSync(b);
  await compare([dir]); // removed target, original page still cached
  const empty = join(dir, "empty");
  mkdirSync(empty);
  const invalid = spawnSync(binary, [a, empty], options);
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, "");
  assert.ok(invalid.stderr.includes(".jiku ファイルがありません"));
  const usage = spawnSync(binary, [], options);
  assert.equal(usage.status, 2);
  assert.equal(usage.stdout, "");
  const unknownOption = spawnSync(binary, ["--unknown", a], options);
  assert.equal(unknownOption.status, 2);
  for (const format of [["--format"], ["--format", "xml"]]) {
    const badFormat = spawnSync(binary, [...format, a], options);
    assert.equal(badFormat.status, 2);
    assert.equal(badFormat.stdout, "");
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
