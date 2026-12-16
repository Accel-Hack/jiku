import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "@jiku-lang/jiku/cli";
import {
  diffGitRevisionRange,
  diffSpecPaths,
  diffSpecSources,
  formatSpecDiffJson,
  formatSpecDiffMarkdown,
  formatSpecDiffText,
} from "@jiku-lang/jiku/tools/diff";
import {
  collectProjectTbds,
  collectProjectTbdsFromSources,
  formatTbdReportJson,
  formatTbdReportText,
} from "@jiku-lang/jiku/tools/tbd";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-cli-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function invokeCli(argv: readonly string[], cwd = dir) {
  let stdout = "";
  let stderr = "";
  const code = await runCli(argv, {
    cwd,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { code, stdout, stderr };
}

describe("diff, tbd, import/export, and unified jiku CLI", () => {
  test("diffSpecSources ignores comments/formatting, reports behavioral diffs and impacted cross-page references", () => {
    const rulesV1 = `[spec RULES] "送料ルール"
version = 1

[[decision_table #fee]] "送料"
hit_policy = unique
| "会員" => "送料" |
| --- => --- |
| "有料" => "無料" |
| "無料" => "550円" |
`;
    const rulesFormattingOnly = `// コメント追加のみ
[spec RULES]   "送料ルール"
version=1

[[decision_table #fee]] "送料"
hit_policy = unique
| "会員" => "送料" |
| --- => --- |
| "有料" => "無料" |
| "無料" => "550円" |
`;
    const noChange = diffSpecSources(
      [{ file: "RULES.jiku", source: rulesV1 }],
      [{ file: "RULES.jiku", source: rulesFormattingOnly }],
    );
    expect(noChange.hasChanges).toBe(false);
    expect(formatSpecDiffText(noChange)).toContain("意味的な変更はありません");

    const rulesV2 = rulesV1.replace('"550円"', '"700円"');
    const consumer = `[spec CHECKOUT] "注文確認"
version = 1

[[acceptance_criteria #ac]] "確認"
[scenario] "送料チェック"
given = "会員"
when = "確認"
then = "送料"
ref = &RULES#fee
`;
    const changed = diffSpecSources(
      [
        { file: "RULES.jiku", source: rulesV1 },
        { file: "CHECKOUT.jiku", source: consumer },
      ],
      [
        { file: "RULES.jiku", source: rulesV2 },
        { file: "CHECKOUT.jiku", source: consumer },
      ],
    );
    expect(changed.hasChanges).toBe(true);
    expect(changed.pages).toHaveLength(1);
    expect(changed.pages[0]?.behavior?.decisionTables[0]?.changedOutcomes).toHaveLength(1);
    expect(changed.impactedReferences).toEqual([
      {
        fromFile: "CHECKOUT.jiku",
        fromSpecKey: "CHECKOUT",
        href: "spec://RULES#fee",
        targetSpecKey: "RULES",
        targetAnchor: "fee",
      },
    ]);
    expect(formatSpecDiffMarkdown(changed)).toContain("### 行動差分");
    expect(formatSpecDiffMarkdown(changed)).toContain("spec://RULES#fee");
    expect(JSON.parse(formatSpecDiffJson(changed)).version).toBe(1);
  });

  test("diffSpecPaths and diffGitRevisionRange compare files, directories, and git commits", async () => {
    const specsDir = join(dir, "specs");
    await mkdir(specsDir, { recursive: true });
    const aPath = join(specsDir, "A.jiku");
    const v1 = `[spec A] "仕様A"\nversion = 1\n\n[[decision_table #r]] "判定"\n| "k" => "v" |\n| --- => --- |\n| "a" => "初版" |\n`;
    const v2 = `[spec A] "仕様A"\nversion = 1\n\n[[decision_table #r]] "判定"\n| "k" => "v" |\n| --- => --- |\n| "a" => "改訂版" |\n`;
    await writeFile(aPath, v1);

    execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "ci@example.com"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["config", "user.name", "CI"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "v1"], { cwd: dir, stdio: "ignore" });

    await writeFile(aPath, v2);
    execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "v2"], { cwd: dir, stdio: "ignore" });

    const gitDiff = diffGitRevisionRange("HEAD~1..HEAD", [specsDir], dir);
    expect(gitDiff.hasChanges).toBe(true);
    expect(gitDiff.pages[0]?.specKey).toBe("A");

    const fileA = join(dir, "before.jiku");
    const fileB = join(dir, "after.jiku");
    await writeFile(fileA, v1);
    await writeFile(fileB, v2);
    const pathDiff = await diffSpecPaths(fileA, fileB);
    expect(pathDiff.hasChanges).toBe(true);
  });

  test("collectProjectTbds collects ? literals across spec files", async () => {
    const src = `[spec TBD-1] "未決確認"
version = 1

[[decision_table #rules]] "ルール"
| "条件" => "結果" |
| --- => --- |
| "a" => ? "担当チームと確認中" |
`;
    const mem = collectProjectTbdsFromSources([{ file: "TBD-1.jiku", source: src }]);
    expect(mem.totalCount).toBe(1);
    expect(mem.tbdLiterals[0]?.note).toBe("担当チームと確認中");
    expect(formatTbdReportText(mem)).toContain("担当チームと確認中");
    expect(JSON.parse(formatTbdReportJson(mem)).totalCount).toBe(1);

    const file = join(dir, "TBD-1.jiku");
    await writeFile(file, src);
    const disk = await collectProjectTbds(file);
    expect(disk.totalCount).toBe(1);
  });

  test("unified jiku CLI scenario: init -> fmt -> lint -> tbd --strict -> export-cases -> block -> convert", async () => {
    const help = await invokeCli(["--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("jiku");

    const ver = await invokeCli(["--version"]);
    expect(ver.code).toBe(0);
    expect(ver.stdout).toMatch(/^jiku \d+\.\d+\.\d+\n$/);

    const bad = await invokeCli(["unknown-subcmd"]);
    expect(bad.code).toBe(2);
    expect(bad.stdout).toBe("");

    const initRes = await invokeCli(["init"]);
    expect(initRes.code).toBe(0);
    expect(existsSync(join(dir, "jiku.json"))).toBe(true);
    expect(existsSync(join(dir, "specs/SPEC-001.jiku"))).toBe(true);

    expect((await invokeCli(["fmt"])).code).toBe(0);
    expect((await invokeCli(["fmt", "--check"])).code).toBe(0);

    const lintRes = await invokeCli(["lint", "--format", "json"]);
    expect(lintRes.code).toBe(0);
    expect(JSON.parse(lintRes.stdout).files).toBe(1);

    expect((await invokeCli(["tbd", "--strict"])).code).toBe(0);
    const draftPath = join(dir, "specs/DRAFT.jiku");
    await writeFile(
      draftPath,
      '[spec DRAFT] "下書き"\nversion = 1\n\n[[decision_table #r]] "ルール"\n| "k" => "v" |\n| --- => --- |\n| "a" => ? "あとで書く" |\n',
    );
    const strictFail = await invokeCli(["tbd", "--strict", draftPath]);
    expect(strictFail.code).toBe(1);
    const tbdNonStrict = await invokeCli(["tbd", "--format", "json", draftPath]);
    expect(tbdNonStrict.code).toBe(0);
    expect(JSON.parse(tbdNonStrict.stdout).totalCount).toBe(1);
    await rm(draftPath);

    const casesRes = await invokeCli(["export-cases"]);
    expect(casesRes.code).toBe(0);
    expect(JSON.parse(casesRes.stdout).pages).toHaveLength(1);

    const convRes = await invokeCli(["convert", "specs/SPEC-001.jiku"]);
    expect(convRes.code).toBe(0);
    expect(JSON.parse(convRes.stdout).spec_key).toBe("SPEC-001");

    const blockList = await invokeCli(["block", "list", "specs/SPEC-001.jiku"]);
    expect(blockList.code).toBe(0);
    expect(JSON.parse(blockList.stdout).length).toBe(2);

    const blockGet = await invokeCli(["block", "get", "specs/SPEC-001.jiku", "rules"]);
    expect(blockGet.code).toBe(0);
    expect(blockGet.stdout).toContain("decision_table");
  });

  test("formatSpecDiffMarkdown & formatSpecDiffText print concrete affected inputs, transitions, deadlock deltas, and permission changes", () => {
    const before = `[spec CHECK] "承認と送料"
version = 1

[[decision_table #fee]] "送料"
hit_policy = unique
| "会員" => "送料" |
| --- => --- |
| "無料" => "550円" |

[[state_transitions #wf]] "状態"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "提出"
"申請中" -> "承認済み" : "承認"
"申請中" -> "差し戻し" : "差し戻す"

[[permission_matrix #perm]] "権限"
[role #member] "一般"
[action] "承認" { resource = "claim", permissions.member = deny }
`;
    const after = before
      .replace('"550円"', '"700円"')
      .replace(
        '"申請中" -> "差し戻し" : "差し戻す"',
        '"申請中" -> "差し戻し" : "差し戻す"\n"差し戻し" -> "申請中" : "再提出"',
      )
      .replace("permissions.member = deny", "permissions.member = allow");

    const diff = diffSpecSources(
      [{ file: "CHECK.jiku", source: before }],
      [{ file: "CHECK.jiku", source: after }],
    );
    const md = formatSpecDiffMarkdown(diff);
    expect(md).toContain("| 影響を受ける具体入力 | 変更前 | 変更後 |");
    expect(md).toContain("| 会員=無料 | 550円 | **700円** |");
    expect(md).toContain("差し戻し —(再提出)→ 申請中");
    expect(md).toContain("デッドロック解消: `差し戻し`");
    expect(md).toContain("| `member` | 承認 (claim) | deny | **allow** |");

    const text = formatSpecDiffText(diff);
    expect(text).toContain("会員=無料 => 550円 -> 700円");
    expect(text).toContain("遷移追加: 差し戻し —(再提出)→ 申請中");
    expect(text).toContain("デッドロック解消: 差し戻し");
    expect(text).toContain("member / 承認 (claim): deny -> allow");
  });

  test("jiku import bridges OpenAPI and SQL DDL via CLI", async () => {
    const sqlPath = join(dir, "schema.sql");
    await writeFile(
      sqlPath,
      "CREATE TABLE items (id uuid PRIMARY KEY, name text NOT NULL);\n",
    );
    const importedSql = await invokeCli(["import", sqlPath, "--spec-key", "DB-ITEMS"]);
    expect(importedSql.code).toBe(0);
    expect(importedSql.stdout).toContain("[spec DB-ITEMS]");
    expect(importedSql.stdout).toContain("[[data_model #");

    const openapiPath = join(dir, "orders-api.yaml");
    await writeFile(
      openapiPath,
      [
        "openapi: 3.1.0",
        "info:",
        "  title: Orders API",
        "  version: 1.0.0",
        "paths:",
        "  /v1/orders:",
        "    get:",
        "      operationId: listOrders",
        "      summary: List orders",
        "      responses:",
        '        "200":',
        "          description: OK",
      ].join("\n"),
    );
    const importedOpenApi = await invokeCli(["import", openapiPath]);
    expect(importedOpenApi.code).toBe(0);
    expect(importedOpenApi.stdout).toContain("[spec ORDERS-API]");
    expect(importedOpenApi.stdout).toContain("[[api_operation #");

    const badKey = await invokeCli(["import", sqlPath, "--spec-key", "123invalid"]);
    expect(badKey.code).toBe(2);
    expect(badKey.stdout).toBe("");

    const badImport = await invokeCli(["import"]);
    expect(badImport.code).toBe(2);
    expect(badImport.stdout).toBe("");
  });

  test("formatSpecDiffMarkdown & formatSpecDiffText report invariant violation deltas", () => {
    const broken = `[spec GUARD] "注文安全性"
version = 1

[[state_transitions #lifecycle]] "注文・決済"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "確定"
confirmed -> shipped : "出荷"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "未決済出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`;
    const fixed = broken.replace(
      'confirmed -> shipped : "出荷"',
      'confirmed -> shipped : "出荷" { requires.axes.payment = [captured] }',
    );
    const fixDiff = diffSpecSources(
      [{ file: "GUARD.jiku", source: broken }],
      [{ file: "GUARD.jiku", source: fixed }],
    );
    expect(formatSpecDiffMarkdown(fixDiff)).toContain("不変条件違反解消 `#no_unpaid_ship`");
    expect(formatSpecDiffText(fixDiff)).toContain("不変条件違反解消 #no_unpaid_ship");

    const regDiff = diffSpecSources(
      [{ file: "GUARD.jiku", source: fixed }],
      [{ file: "GUARD.jiku", source: broken }],
    );
    expect(formatSpecDiffMarkdown(regDiff)).toContain("新規不変条件違反 `#no_unpaid_ship`");
    expect(formatSpecDiffText(regDiff)).toContain("新規不変条件違反 #no_unpaid_ship");
  });

  test("jiku diff --format html renders standalone visual diff HTML to stdout or -o file", async () => {
    const beforePath = join(dir, "v1.jiku");
    const afterPath = join(dir, "v2.jiku");
    const before = `[spec CHECK] "承認と送料"
version = 1

[[state_transitions #wf]] "状態"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "提出"
"申請中" -> "承認済み" : "承認"
"申請中" -> "差し戻し" : "差し戻す"

[[decision_table #fee]] "送料"
hit_policy = unique
| "会員" => "送料" |
| --- => --- |
| "無料" => "550円" |
`;
    const after = before
      .replace('"550円"', '"700円"')
      .replace(
        '"申請中" -> "差し戻し" : "差し戻す"',
        '"申請中" -> "差し戻し" : "差し戻す"\n"差し戻し" -> "申請中" : "再提出"',
      );
    await writeFile(beforePath, before);
    await writeFile(afterPath, after);

    const stdoutRes = await invokeCli(["diff", beforePath, afterPath, "--format", "html"]);
    expect(stdoutRes.code).toBe(0);
    expect(stdoutRes.stdout.startsWith("<!doctype html>")).toBe(true);
    expect(stdoutRes.stdout).toContain("<svg");
    expect(stdoutRes.stdout).toContain("700円");

    const fileRes = await invokeCli([
      "diff",
      beforePath,
      afterPath,
      "--format",
      "html",
      "--title",
      "PR Visual Diff",
      "-o",
      "reports/diff.html",
    ]);
    expect(fileRes.code).toBe(0);
    expect(fileRes.stdout).toContain("Wrote html diff report");
    const htmlPath = join(dir, "reports/diff.html");
    expect(existsSync(htmlPath)).toBe(true);
    const html = readFileSync(htmlPath, "utf8");
    expect(html).toContain("<title>PR Visual Diff</title>");
    expect(html).toContain("Content-Security-Policy");

    const jaFileRes = await invokeCli([
      "diff",
      "--locale",
      "ja",
      beforePath,
      afterPath,
      "--format",
      "html",
      "-o",
      "reports/diff-ja.html",
    ]);
    expect(jaFileRes.code).toBe(0);
    expect(jaFileRes.stdout).toContain("差分レポート（html）");
  });

  test("CLI defaults to English (--locale en) and supports --locale ja", async () => {
    const enHelp = await invokeCli(["--help"]);
    expect(enHelp.code).toBe(0);
    expect(enHelp.stdout).toContain("Usage:");
    expect(enHelp.stdout).toContain("--locale <en|ja>");

    const jaHelp = await invokeCli(["--help", "--locale", "ja"]);
    expect(jaHelp.code).toBe(0);
    expect(jaHelp.stdout).toContain("使い方:");

    const invalid = await invokeCli(["--locale=fr", "--help"]);
    expect(invalid.code).toBe(2);
    expect(invalid.stdout).toBe("");
    expect(invalid.stderr).toContain("Invalid --locale value");

    const badFile = join(dir, "broken.jiku");
    await writeFile(badFile, '[[state_transitions #s]] "States"\ndraft -> done : "go"\n');
    const enLint = await invokeCli(["lint", badFile]);
    expect(enLint.code).toBe(1);
    expect(enLint.stderr).toContain("Missing [spec KEY]");
    expect(enLint.stdout).toContain("Checked 1 file(s)");

    const jaLint = await invokeCli(["lint", "--locale=ja", badFile]);
    expect(jaLint.code).toBe(1);
    expect(jaLint.stdout).toContain("1 ファイル、エラー");
  });
});
