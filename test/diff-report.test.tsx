import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSpecDiffHtml, writeSpecDiffHtml } from "@jiku-lang/jiku/diff-report";
import {
  renderStateTransitionDiffToSvgTemplate,
  SpecVisualDiffView,
  type StateTransitionDiffSvgHighlights,
} from "@jiku-lang/jiku/renderer";
import { diffSpecSources } from "@jiku-lang/jiku/tools/diff";

const BEFORE_SPEC = `[spec ORDER] "注文・決済仕様"
version = 1

[[markdown #overview]] "概要"
body = """markdown
旧バージョンの概要説明です。
"""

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

[[screen_flow #flow]] "申請画面フロー"
[screen #list] "一覧"
[screen #edit] "編集"
list -> edit : "編集を開く"
`;

const AFTER_SPEC = `[spec ORDER] "注文・決済仕様（改訂）"
version = 1

[[markdown #overview]] "概要"
body = """markdown
新バージョンの概要説明です。
"""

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

[[screen_flow #flow]] "申請画面フロー"
[screen #list] "一覧"
[screen #edit] "編集"
[screen #confirm] "確認"
list -> edit : "編集を開く"
edit -> confirm : "確認へ進む"
`;

describe("Layer 4 visual diff renderer and standalone HTML report", () => {
  test("renderStateTransitionDiffToSvgTemplate marks added, removed, guard-modified edges and deadlock/invariant states", () => {
    const highlights: StateTransitionDiffSvgHighlights = {
      resolvedDeadlockStates: new Set(["差し戻し"]),
      newlyViolatedStates: new Set(["承認済み"]),
      uidSalt: "unit_test",
    };
    const svg = renderStateTransitionDiffToSvgTemplate(
      {
        initial: "下書き",
        terminal: ["承認済み"],
        transitions: [
          { from: "下書き", event: "提出", to: "申請中" },
          { from: "申請中", event: "承認", to: "承認済み" },
          { from: "申請中", event: "却下", to: "却下済" },
          { from: "申請中", event: "差し戻す", to: "差し戻し" },
        ],
      },
      {
        initial: "下書き",
        terminal: ["承認済み"],
        transitions: [
          { from: "下書き", event: "提出", to: "申請中" },
          {
            from: "申請中",
            event: "承認",
            to: "承認済み",
            requires: { axes: { payment: ["captured"] } },
          },
          { from: "申請中", event: "差し戻す", to: "差し戻し" },
          { from: "差し戻し", event: "再提出", to: "申請中" },
        ],
      },
      highlights,
      "editorial",
    );
    expect(svg).toBeDefined();
    expect(svg).toContain("<svg");
    expect(svg).toContain('data-diff-status="added"');
    expect(svg).toContain('data-diff-status="removed"');
    expect(svg).toContain('data-diff-status="modified"');
    expect(svg).toContain('data-diff-status="deadlock-resolved"');
    expect(svg).toContain('data-diff-status="invariant-new"');
    expect(svg).toContain("unit_test");
  });

  test("buildSpecDiffHtml renders highlighted SVG diffs, concrete decision table, permission matrix, screen flow, and strict CSP", async () => {
    const before = [{ file: "ORDER.jiku", source: BEFORE_SPEC }];
    const after = [{ file: "ORDER.jiku", source: AFTER_SPEC }];
    const diff = diffSpecSources(before, after);

    const built = await buildSpecDiffHtml(diff, before, after, {
      title: 'Release <script>alert("xss")</script> Diff',
      subtitle: "main..HEAD",
    });

    // Strict CSP & exact SHA-256 script hash
    expect(built.policy).toContain("default-src 'none'");
    expect(built.policy).toContain(`script-src 'sha256-${built.scriptSha256}'`);
    expect(built.html).toContain(
      '<title>Release &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; Diff</title>',
    );
    expect(built.html).not.toContain("<title>Release <script");

    // Visual state-transition SVG diff + deadlock resolved + invariant fixed
    expect(built.html).toContain('data-vdiff-kind="state_transitions"');
    expect(built.html).toContain('data-diff-status="added"');
    expect(built.html).toContain('data-diff-status="deadlock-resolved"');
    expect(built.html).toContain('data-diff-status="modified"');
    expect(built.html).toContain('data-diff-status="invariant-resolved"');

    // Visual decision table affected input diff
    expect(built.html).toContain('data-vdiff-kind="decision_table"');
    expect(built.html).toContain("550円");
    expect(built.html).toContain("700円");

    // Visual Role × Action permission matrix diff cell
    expect(built.html).toContain('data-vdiff-kind="permission_matrix"');
    expect(built.html).toContain('data-diff-cell="changed"');

    // Visual screen flow diff
    expect(built.html).toContain('data-vdiff-kind="screen_flow"');
    expect(built.html).toContain("#confirm");

    // Rendered Markdown block diff card
    expect(built.html).toContain("新バージョンの概要説明です。");

    // Filter bar & page attributes
    expect(built.html).toContain('data-vdiff-filter-bar=""');
    expect(built.html).toContain('data-vdiff-has-behavior="true"');
  });

  test("SpecVisualDiffView renders empty state cleanly in both ja and en", () => {
    const jaHtml = renderToStaticMarkup(
      <SpecVisualDiffView pages={[]} locale="ja" />,
    );
    expect(jaHtml).toContain("意味・振る舞い差分なし");

    const enHtml = renderToStaticMarkup(
      <SpecVisualDiffView pages={[]} locale="en" />,
    );
    expect(enHtml).toContain("No Semantic Diff");
  });

  test("writeSpecDiffHtml creates nested parent directories and writes UTF-8 HTML", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jiku-vdiff-"));
    try {
      const before = [{ file: "ORDER.jiku", source: BEFORE_SPEC }];
      const after = [{ file: "ORDER.jiku", source: AFTER_SPEC }];
      const diff = diffSpecSources(before, after);
      const outPath = join(dir, "nested", "diff.html");
      const written = await writeSpecDiffHtml(outPath, diff, before, after, {
        locale: "en",
      });
      expect(existsSync(outPath)).toBe(true);
      expect(written.policy).toContain("default-src 'none'");
      const content = readFileSync(outPath, "utf8");
      expect(content.startsWith("<!doctype html>")).toBe(true);
      expect(content).toContain('<html lang="en">');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
