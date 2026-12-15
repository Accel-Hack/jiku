import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSpecDiffHtml, writeSpecDiffHtml } from "@jiku-lang/jiku/diff-report";
import { diffSpecSources } from "@jiku-lang/jiku/tools/diff";

const BEFORE_SPEC = `[spec ORDER] "注文・決済仕様"
version = 1

[[state_transitions #wf]] "承認フロー"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "提出"
"申請中" -> "承認済み" : "承認"
"申請中" -> "差し戻し" : "差し戻す"

[[state_transitions #guard]] "注文と決済"
mode = multi
[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "確定"
confirmed -> shipped : "出荷"
[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定" { requires.axes.order = [confirmed] }
[invariant #no_unpaid_ship] "未決済出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]

[[decision_table #shipping]] "送料判定"
hit_policy = unique
condition_domains."会員" = ["有料", "無料"]
condition_domains."金額" = ["5000円以上", "5000円未満"]
| "会員" | "金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |

[[permission_matrix #perms]] "承認権限"
[role #member] "一般"
[role #approver] "承認者"
[action] "再提出" { resource = "claim", permissions.member = deny, permissions.approver = allow }
[action] "承認" { resource = "claim", permissions.member = deny, permissions.approver = allow }
`;

const AFTER_SPEC = `[spec ORDER] "注文・決済仕様（改訂）"
version = 1

[[state_transitions #wf]] "承認フロー"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "提出"
"申請中" -> "承認済み" : "承認"
"申請中" -> "差し戻し" : "差し戻す"
"差し戻し" -> "申請中" : "再提出"

[[state_transitions #guard]] "注文と決済"
mode = multi
[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "確定"
confirmed -> shipped : "出荷" { requires.axes.payment = [captured] }
[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定" { requires.axes.order = [confirmed] }
[invariant #no_unpaid_ship] "未決済出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]

[[decision_table #shipping]] "送料判定"
hit_policy = unique
condition_domains."会員" = ["有料", "無料"]
condition_domains."金額" = ["5000円以上", "5000円未満"]
| "会員" | "金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "700円" |

[[permission_matrix #perms]] "承認権限"
[role #member] "一般"
[role #approver] "承認者"
[action] "再提出" { resource = "claim", permissions.member = allow, permissions.approver = allow }
[action] "承認" { resource = "claim", permissions.member = deny, permissions.approver = allow }
`;

describe("zero-React visual diff HTML report", () => {
  test("buildSpecDiffHtml emits standalone offline HTML with inline SVG state diffs, concrete inputs, and permissions", async () => {
    const before = [{ file: "ORDER.jiku", source: BEFORE_SPEC }];
    const after = [{ file: "ORDER.jiku", source: AFTER_SPEC }];
    const diff = diffSpecSources(before, after);
    const built = await buildSpecDiffHtml(diff, before, after, {
      title: "ORDER Behavioral Diff",
      subtitle: "v1 -> v2",
    });

    expect(built.html).toContain("<!doctype html>");
    expect(built.html).toContain("ORDER Behavioral Diff");
    expect(built.html).toContain("<svg");
    expect(built.html).toContain("550円");
    expect(built.html).toContain("700円");
    expect(built.html).toContain("再提出");
    expect(built.policy).toContain("default-src 'none'");
    expect(built.html.length).toBeGreaterThan(1000);
  });

  test("writeSpecDiffHtml writes the standalone HTML file to disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jiku-diff-report-"));
    try {
      const before = [{ file: "ORDER.jiku", source: BEFORE_SPEC }];
      const after = [{ file: "ORDER.jiku", source: AFTER_SPEC }];
      const diff = diffSpecSources(before, after);
      const outPath = join(dir, "report.html");
      const written = await writeSpecDiffHtml(outPath, diff, before, after);
      expect(existsSync(outPath)).toBe(true);
      expect(written.html).toContain("<!doctype html>");
      const disk = readFileSync(outPath, "utf8");
      expect(disk).toContain("<!doctype html>");
      expect(disk).toContain("<svg");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
