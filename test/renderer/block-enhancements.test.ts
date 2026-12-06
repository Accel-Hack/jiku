import { describe, expect, test } from "bun:test";
import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  buildAdrLifecycleSteps,
  buildConfigEnvMatrix,
  buildReportCsvPreview,
  computePermissionRoleDiff,
  computeWeightedCompareScore,
  evaluateFieldValue,
  extractRunbookVariables,
  formatQaMarkdownReport,
  generateDotEnvSnippet,
  isSafeRegex,
  parseFieldValidationRule,
  parseSloErrorBudget,
  simulateSloOutage,
  substituteRunbookCommand,
} from "../../src/renderer/block-enhancements";

describe("block-enhancements", () => {
  test("extractRunbookVariables finds unique ${VAR} and <VAR> tokens and substitutes safely", () => {
    const cmd = "adetx deploy --tenant ${TENANT_ID} --tag <RELEASE_TAG>";
    const steps = [
      { command: cmd },
      { command: "adetx verify --tenant ${TENANT_ID} --env <ENV_NAME>" },
      { command: undefined },
    ];
    const vars = extractRunbookVariables(steps);
    expect(vars.map((v) => v.name)).toEqual([
      "TENANT_ID",
      "RELEASE_TAG",
      "ENV_NAME",
    ]);

    expect(
      substituteRunbookCommand(cmd, {
        TENANT_ID: "ws_42",
        RELEASE_TAG: "v2.1.0",
      }),
    ).toBe("adetx deploy --tenant ws_42 --tag v2.1.0");

    // Blank value keeps original placeholder intact
    expect(
      substituteRunbookCommand(cmd, {
        TENANT_ID: "  ",
        RELEASE_TAG: "v2.1.0",
      }),
    ).toBe("adetx deploy --tenant ${TENANT_ID} --tag v2.1.0");
  });

  test("parseFieldValidationRule & evaluateFieldValue check email, length, regex, integer range, and required", () => {
    const emailRule = parseFieldValidationRule(
      {
        id: "email",
        name: "メールアドレス",
        type: "email",
        required: true,
        constraint: "最大120文字",
        error: "有効なメールアドレスを入力してください",
      },
      0,
    );
    expect(emailRule.inputKind).toBe("email");
    expect(emailRule.maxLength).toBe(120);
    expect(evaluateFieldValue(emailRule, "").valid).toBe(false);
    expect(evaluateFieldValue(emailRule, "not-an-email").valid).toBe(false);
    expect(evaluateFieldValue(emailRule, "alice@example.com").valid).toBe(true);

    const slugRule = parseFieldValidationRule(
      {
        id: "slug",
        name: "ワークスペースID",
        type: "string",
        required: true,
        constraint: "形式 /^[a-z0-9-]{3,24}$/（3〜24文字）",
        error: "小文字英数字とハイフンのみ使用可能です",
      },
      1,
    );
    expect(slugRule.pattern).toBe("^[a-z0-9-]{3,24}$");
    expect(slugRule.minLength).toBe(3);
    expect(slugRule.maxLength).toBe(24);
    expect(evaluateFieldValue(slugRule, "ab").valid).toBe(false);
    expect(evaluateFieldValue(slugRule, "Bad_Slug").valid).toBe(false);
    expect(evaluateFieldValue(slugRule, "accel-hack").valid).toBe(true);

    const seatRule = parseFieldValidationRule(
      {
        id: "seats",
        name: "招待上限人数",
        type: "integer",
        required: false,
        constraint: "1〜50",
      },
      2,
    );
    expect(seatRule.inputKind).toBe("number");
    expect(seatRule.min).toBe(1);
    expect(seatRule.max).toBe(50);
    expect(evaluateFieldValue(seatRule, "").valid).toBe(true);
    expect(evaluateFieldValue(seatRule, "0").valid).toBe(false);
    expect(evaluateFieldValue(seatRule, "51").valid).toBe(false);
    expect(evaluateFieldValue(seatRule, "12.5").valid).toBe(false);
    expect(evaluateFieldValue(seatRule, "1").valid).toBe(true);
    expect(evaluateFieldValue(seatRule, "50").valid).toBe(true);
  });

  test("isSafeRegex and isSafeRegexClient stay in parity and block exponential/polynomial ReDoS bypasses", async () => {
    const clientSource = await Bun.file(
      new URL("../../src/renderer/interactive-blocks.js", import.meta.url),
    ).text();
    const fnStart = clientSource.indexOf("function isSafeRegexClient(");
    const fnEnd = clientSource.indexOf("function evaluateFieldRuleClient(");
    expect(fnStart).toBeGreaterThan(0);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const isSafeRegexClient = new Function(
      `${clientSource.slice(fnStart, fnEnd)}; return isSafeRegexClient;`,
    )() as (pattern: string) => boolean;

    const safePatterns = [
      "^[a-z0-9-]{3,24}$",
      "^\\d{3}-\\d{4}$",
      "^(draft|active|closed)$",
      "^(foo|bar)?$",
      "^[A-Z]{2,4}-\\d{1,6}$",
      "^\\+?[0-9-]{7,15}$",
      "^([0-9a-f]{2}:){5}[0-9a-f]{2}$",
      "^(?<prefix>[A-Z]{2,4})-(?<num>\\d{1,6})$",
      "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$",
    ];
    for (const safe of safePatterns) {
      expect(isSafeRegex(safe)).toBe(true);
      expect(isSafeRegexClient(safe)).toBe(true);
    }

    const unsafePatterns = [
      "",
      `^${"a".repeat(121)}$`,
      "^(a+)+$",
      "^((a)+)+$",
      "^((a+)?)+$",
      "^((a+){0,1})+$",
      "^((a+){1})+$",
      "^(?:a+){2,}$",
      "^(a{1,5}){1,5}$",
      "^(a|a)+$",
      "^((a|a))+$",
      "^((a|ab))+$",
      "^((a|a)?)+$",
      "^(a|ab)*$",
      "^(aa?)+$",
      "^(a?a)+$",
      "^(a{0,1}a)+$",
      "^(a?){25}a{25}$",
      "^(a+)\\1+$",
      "^(?=a+)+$",
      "^(?<=a+)+$",
      "^.*.*$",
      "^\\s+\\s+$",
      "^[\\s\\S]*[\\s\\S]*$",
      "^(.*)(.*)$",
      "^(?:.*)(?:.*)$",
      "^.*a.*a.*a.*a.*$",
      "^\\s+\\s+\\s+\\s+$",
      "^((((([a-z])))))$",
      "^[a-z]{1,200}$",
    ];
    for (const unsafe of unsafePatterns) {
      expect(isSafeRegex(unsafe)).toBe(false);
      expect(isSafeRegexClient(unsafe)).toBe(false);
    }

    const redosField = parseFieldValidationRule(
      {
        id: "evil",
        name: "危険パターン",
        type: "string",
        required: false,
        constraint: "形式 /^((a+)?)+$/",
      },
      0,
    );
    expect(redosField.pattern).toBeUndefined();

    // Input length cap prevents slow evaluation on huge pasted strings
    const patternRule = parseFieldValidationRule(
      {
        id: "code",
        name: "コード",
        type: "string",
        required: false,
        constraint: "形式 /^[a-z]+-[a-z]+$/",
      },
      1,
    );
    expect(evaluateFieldValue(patternRule, "a".repeat(501)).valid).toBe(false);
    expect(evaluateFieldValue(patternRule, "a".repeat(501)).message).toContain(
      "500 文字",
    );

    // Duplicate enum choices are deduplicated cleanly
    const dupEnumRule = parseFieldValidationRule(
      {
        id: "tier",
        name: "区分",
        type: "enum",
        required: true,
        constraint: "light / pro / pro / premium",
      },
      2,
    );
    expect(dupEnumRule.inputKind).toBe("select");
    expect(dupEnumRule.options).toEqual(["light", "pro", "premium"]);
  });

  test("computePermissionRoleDiff counts differing actions between two roles", () => {
    const block: BlockOf<"permission_matrix"> = {
      id: "rbac",
      type: "permission_matrix",
      title: "権限表",
      roles: [
        { id: "admin", title: "管理者" },
        { id: "member", title: "一般" },
      ],
      actions: [
        {
          action: "閲覧",
          permissions: { admin: "allow", member: "allow" },
        },
        {
          action: "削除",
          permissions: { admin: "allow", member: "deny" },
        },
        {
          action: "承認",
          permissions: { admin: "allow", member: "conditional" },
        },
      ],
    };
    const diff = computePermissionRoleDiff(block, "admin", "member");
    expect(diff.diffCount).toBe(2);
    expect(diff.rows.map((r) => r.isDiff)).toEqual([false, true, true]);
  });

  test("parseSloErrorBudget & simulateSloOutage handle availability and percentile SLOs", () => {
    const avail = parseSloErrorBudget("月間稼働率 99.9% 以上", "30日間集計");
    expect(avail?.kind).toBe("availability");
    if (avail?.kind === "availability") {
      expect(avail.budgetMinutes).toBeCloseTo(43.2, 1);
      const ok = simulateSloOutage(avail, 10);
      expect(ok.status).toBe("ok");
      expect(ok.remaining).toBeCloseTo(33.2, 1);
      const exhausted = simulateSloOutage(avail, 50);
      expect(exhausted.status).toBe("exhausted");
      expect(exhausted.remaining).toBe(0);
    }

    const p95 = parseSloErrorBudget("月間の95パーセンタイルが500ms以内");
    expect(p95?.kind).toBe("percentile");
    if (p95?.kind === "percentile") {
      expect(p95.allowedExceedPct).toBe(5);
      expect(p95.budgetRequests).toBe(500);
      const warn = simulateSloOutage(p95, 400);
      expect(warn.status).toBe("warn");
      expect(warn.remaining).toBe(100);
    }

    expect(parseSloErrorBudget("管理画面の操作性を維持")).toBeNull();
  });

  test("buildConfigEnvMatrix & generateDotEnvSnippet compare envs and mask secrets", () => {
    const items: BlockOf<"config_definitions">["items"] = [
      {
        key: "INVITATION_TTL_HOURS",
        kind: "env",
        type: "integer",
        required: true,
        default: "48",
        values: { dev: "1", prod: "48" },
        description: "有効期限（時間）",
      },
      {
        key: "SIGNING_SECRET",
        kind: "env",
        type: "string",
        required: true,
        secret: true,
        values: { dev: "dev-only", prod: "vault://prod" },
        description: "署名キー",
      },
      {
        key: "FEATURE_BANNER",
        kind: "flag",
        type: "boolean",
        required: false,
        default: "false",
      },
    ];
    const matrix = buildConfigEnvMatrix(items);
    expect(matrix.environments).toEqual(["dev", "prod"]);
    expect(matrix.rows[0]?.differsAcrossEnvs).toBe(true);
    expect(matrix.rows[2]?.differsAcrossEnvs).toBe(false);

    const dotenv = generateDotEnvSnippet(items, "prod");
    expect(dotenv).toContain("# Environment: prod");
    expect(dotenv).toContain("INVITATION_TTL_HOURS=48");
    expect(dotenv).toContain("SIGNING_SECRET=<SECRET_REQUIRED>");
    expect(dotenv).not.toContain("vault://prod");
    expect(dotenv).toContain("FEATURE_BANNER=false");
  });

  test("buildAdrLifecycleSteps maps all ADR statuses cleanly", () => {
    expect(
      buildAdrLifecycleSteps("accepted", "2026-11-01").map((s) => s.state),
    ).toEqual(["done", "current"]);
    expect(
      buildAdrLifecycleSteps("superseded", undefined, "spec://ADR-2").map(
        (s) => s.state,
      ),
    ).toEqual(["done", "done", "terminal"]);
  });

  test("computeWeightedCompareScore computes weighted totals and winner", () => {
    const res = computeWeightedCompareScore([
      { label: "実装コスト", weight: 3, left: 4, right: 2 },
      { label: "保守性", weight: 5, left: 3, right: 5 },
    ]);
    expect(res.leftTotal).toBe(27);
    expect(res.rightTotal).toBe(31);
    expect(res.maxTotal).toBe(40);
    expect(res.winner).toBe("right");
  });

  test("formatQaMarkdownReport escapes pipes and summarizes Pass/Fail/Blocked", () => {
    const md = formatQaMarkdownReport("公開前確認", [
      { id: "q1", label: "期限|境界値チェック", status: "pass" },
      { id: "q2", label: "案内文確認", status: "fail", note: "文言要修正" },
      { id: "q3", label: "負荷確認", status: "blocked" },
    ]);
    expect(md).toContain("Pass: 1 / Fail: 1 / Blocked: 1 / 未確認: 0");
    expect(md).toContain("期限\\|境界値チェック");
    expect(md).toContain("✅ Pass");
    expect(md).toContain("❌ Fail");
    expect(md).toContain("⏸ Blocked");
  });

  test("buildReportCsvPreview escapes RFC-4180 CSV cells", () => {
    const block: BlockOf<"report_layout"> = {
      id: "rep",
      type: "report_layout",
      title: "日報",
      sections: [
        {
          title: "見出し",
          kind: "header",
          fields: [
            { id: "p", title: "対象,ID", source: "project_id", example: 'P"1' },
            { id: "c", title: "件数", source: "count", example: "3件" },
          ],
        },
      ],
    };
    const preview = buildReportCsvPreview(block);
    expect(preview.headers).toEqual(["対象,ID", "件数"]);
    expect(preview.csvText).toBe('"対象,ID",件数\n"P""1",3件');
  });
});
