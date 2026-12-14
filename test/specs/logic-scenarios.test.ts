import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  analyzeStateMachine,
  diffSpecBehavior,
  extractSpecTestOracle,
  verifyAcceptanceAgainstDecisionTables,
} from "@jiku-lang/jiku/logic";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import {
  exportCases,
  formatTestOracleJson,
  type SpecTestOracleBundle,
} from "@jiku-lang/jiku/tools/export-cases";
import { lintSpecs } from "@jiku-lang/jiku/tools/lint";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-logic-scenario-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("Scenario 1: Order & Payment multi-page spec lifecycle (buggy v1 -> fixed v2 -> executable oracle)", () => {
  const orderV1 = `[spec ORDER-001] "注文・決済ライフサイクル"
version = 1

[[state_transitions #lifecycle]] "注文と決済の遷移"
mode = multi

[flag #fraud_ok] "与信審査OK"
default = false

[axis #order] "注文"
initial = draft
terminal = [completed, cancelled]
* -> draft : "注文作成"
draft -> confirmed : "注文確定" { requires.flags.fraud_ok = true }
confirmed -> completed : "完了"
confirmed -> cancelled : "キャンセル"

[axis #payment] "決済"
initial = unpaid
terminal = [refunded]
unpaid -> captured : "課金確定" { requires.axes.order = [confirmed] }
captured -> refunded : "返金完了" { requires.axes.order = [cancelled] }

[axis #invoice] "請求"
initial = pending
terminal = [issued]
pending -> issued : "請求書発行" { requires.axes.shipment = [shipped] }

[axis #shipment] "出荷"
initial = waiting
terminal = [shipped]
waiting -> shipped : "出荷実行" { requires.axes.invoice = [issued] }
`;

  const orderV2 = `[spec ORDER-001] "注文・決済ライフサイクル"
version = 1

[[state_transitions #lifecycle]] "注文と決済の遷移"
mode = multi

[flag #fraud_ok] "与信審査OK"
default = false

[axis #order] "注文"
initial = draft
terminal = [completed, cancelled]
* -> draft : "注文作成"
draft -> confirmed : "注文確定" { requires.flags.fraud_ok = true }
confirmed -> completed : "完了" { requires.axes.payment = [captured] }
confirmed -> cancelled : "キャンセル"

[axis #payment] "決済"
initial = unpaid
terminal = [refunded]
unpaid -> captured : "課金確定" { requires.axes.order = [confirmed] }
captured -> refunded : "返金完了" { requires.axes.order = [cancelled] }

[axis #invoice] "請求"
initial = pending
terminal = [issued]
pending -> issued : "請求書発行" { requires.axes.payment = [captured] }

[axis #shipment] "出荷"
initial = waiting
terminal = [shipped]
waiting -> shipped : "出荷実行" { requires.axes.invoice = [issued] }
`;

  const ruleV1 = `[spec RULE-001] "送料と権限ルール"
version = 1

[[decision_table #shipping]] "送料判定"
hit_policy = unique
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料会員" | "*" => "無料" |
| "*" | "5000円以上" => "無料" |
| "無料会員" | "5000円未満" => "550円" |

[[permission_matrix #acl]] "注文操作権限"
[role #staff] "担当者"
[role #manager] "管理者"
[action] "強制キャンセル" { permissions.staff = allow, permissions.manager = allow }
`;

  const ruleV2 = `[spec RULE-001] "送料と権限ルール"
version = 1

[[decision_table #shipping]] "送料判定"
hit_policy = unique
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料会員" | "*" => "無料" |
| "無料会員" | "5000円以上" => "無料" |
| "無料会員" | "5000円未満" => "550円" |

[[permission_matrix #acl]] "注文操作権限"
[role #staff] "担当者"
[role #manager] "管理者"
[action] "強制キャンセル" { permissions.staff = conditional, permissions.manager = allow, condition = "出荷前のみ" }
`;

  const testV1 = `[spec TEST-001] "受け入れ基準"
version = 1

[[acceptance_criteria #shipping_cases]] "送料受け入れテスト"
[scenario] "会員区分と金額に応じた送料計算"
given = "注文カートが確定している"
when = "送料計算を実行する"
then = "送料ルールに一致する"
ref = &RULE-001#shipping

[case #paid-low]
input."会員区分" = "有料会員"
input."注文金額" = "5000円未満"
expected = "無料"

[case #free-low-stale]
input."会員区分" = "無料会員"
input."注文金額" = "5000円未満"
expected = "無料"
`;

  const testV2 = testV1.replace(
    '[case #free-low-stale]\ninput."会員区分" = "無料会員"\ninput."注文金額" = "5000円未満"\nexpected = "無料"',
    '[case #free-low]\ninput."会員区分" = "無料会員"\ninput."注文金額" = "5000円未満"\nexpected = "550円"',
  );

  test("catches deadlock, forbidden state, rule conflict, and stale test in v1; verifies fixes via behavioral diff and replays v2 oracle against an implementation", async () => {
    // --- Stage 1: Buggy v1 ---
    await writeFile(join(dir, "ORDER-001.jiku"), orderV1);
    await writeFile(join(dir, "RULE-001.jiku"), ruleV1);
    await writeFile(join(dir, "TEST-001.jiku"), testV1);

    const lintV1 = await lintSpecs(dir);
    expect(lintV1.errors).toEqual([]);
    const v1Codes = lintV1.diagnostics.map((d) => d.code);
    expect(v1Codes).toContain("JIKU_LINT_STATE_UNREACHABLE_TRANSITION");
    expect(v1Codes).toContain("JIKU_LINT_DECISION_TABLE_CONFLICT");

    // Model checking detects forbidden unpaid completion with shortest counterexample trace.
    const orderDocV1 = parseSpecJiku(orderV1);
    const stV1 = orderDocV1.blocks[0] as BlockOf<"state_transitions">;
    const invariant = {
      id: "no-unpaid-completion",
      description: "未決済のまま注文完了になってはならない",
      forbid: { axes: { order: ["completed"], payment: ["unpaid"] } },
    };
    const checkV1 = analyzeStateMachine(stV1, { invariants: [invariant] });
    expect(checkV1.invariantViolations).toHaveLength(1);
    expect(checkV1.invariantViolations[0]!.trace.map((s) => s.event)).toEqual([
      "注文作成",
      "注文確定",
      "完了",
    ]);

    // Cross-page export detects stale acceptance case in TEST-001 against RULE-001.
    const bundleV1 = await exportCases(dir);
    expect(bundleV1.diagnostics).toEqual([]);
    expect(bundleV1.crossChecks[0]!.report.failedCount).toBe(1);
    expect(
      bundleV1.crossChecks[0]!.report.results.find(
        (r) => r.caseId === "free-low-stale",
      )?.status,
    ).toBe("mismatch");

    // --- Stage 2: Fixed v2 ---
    await writeFile(join(dir, "ORDER-001.jiku"), orderV2);
    await writeFile(join(dir, "RULE-001.jiku"), ruleV2);
    await writeFile(join(dir, "TEST-001.jiku"), testV2);

    const lintV2 = await lintSpecs(dir);
    expect(lintV2.errors).toEqual([]);
    expect(
      lintV2.diagnostics.filter((d) =>
        [
          "JIKU_LINT_STATE_UNREACHABLE_TRANSITION",
          "JIKU_LINT_DECISION_TABLE_CONFLICT",
          "JIKU_LINT_ACCEPTANCE_CASE_MISMATCH",
        ].includes(d.code),
      ),
    ).toEqual([]);

    const orderDocV2 = parseSpecJiku(orderV2);
    const stV2 = orderDocV2.blocks[0] as BlockOf<"state_transitions">;
    const checkV2 = analyzeStateMachine(stV2, { invariants: [invariant] });
    expect(checkV2.invariantViolations).toEqual([]);
    expect(checkV2.unreachableTransitions).toEqual([]);

    // Behavioral diff between v1 and v2 summarizes every semantic change deterministically.
    const orderDiff = diffSpecBehavior(orderDocV1, orderDocV2);
    expect(
      orderDiff.stateMachines[0]!.resolvedUnreachableTransitions.map(
        (t) => t.key,
      ),
    ).toEqual([
      "invoice:pending->issued:請求書発行",
      "shipment:waiting->shipped:出荷実行",
    ]);

    const ruleDiff = diffSpecBehavior(parseSpecJiku(ruleV1), parseSpecJiku(ruleV2));
    expect(ruleDiff.decisionTables[0]!.removedConflicts).toHaveLength(1);
    expect(ruleDiff.decisionTables[0]!.addedConflicts).toEqual([]);
    expect(ruleDiff.permissionMatrices[0]!.changes).toEqual([
      {
        action: "強制キャンセル",
        roleId: "staff",
        kind: "changed",
        beforeLevel: "allow",
        afterLevel: "conditional",
      },
    ]);

    // --- Stage 3: Export JSON oracle & execute a real implementation against it ---
    const bundleV2 = await exportCases(dir);
    expect(bundleV2.diagnostics).toEqual([]);
    expect(bundleV2.crossChecks[0]!.report.failedCount).toBe(0);
    expect(bundleV2.crossChecks[0]!.report.passedCount).toBe(2);

    const parsedOracle = JSON.parse(
      formatTestOracleJson(bundleV2, true),
    ) as SpecTestOracleBundle;

    // Mock implementation under test for RULE-001#shipping
    function implShippingFee(memberType: string, amount: string): string {
      if (memberType === "有料会員") return "無料";
      if (amount === "5000円以上") return "無料";
      return "550円";
    }

    const ruleOracle = parsedOracle.pages.find((p) => p.specKey === "RULE-001")!;
    const shippingOracle = ruleOracle.decisionTables[0]!;
    expect(shippingOracle.conflicts).toEqual([]);
    expect(shippingOracle.gaps.uncoveredCount).toBe(0);
    for (const rule of shippingOracle.rules) {
      const sampleInputs = rule.values.map((v, idx) =>
        v === "*"
          ? idx === 1
            ? "5000円未満"
            : "有料会員"
          : Array.isArray(v)
            ? v[0]!
            : v,
      );
      expect(implShippingFee(sampleInputs[0]!, sampleInputs[1]!)).toBe(
        rule.outcomes[0]!,
      );
    }

    // Mock implementation under test for ORDER-001#lifecycle
    function implCanTransition(
      axes: Record<string, string | null>,
      flags: Record<string, boolean>,
      axisId: string,
      from: string | null,
      event: string,
    ): boolean {
      if (axes[axisId] !== from) return false;
      if (axisId === "order" && event === "注文確定") return Boolean(flags.fraud_ok);
      if (axisId === "order" && event === "完了") return axes.payment === "captured";
      if (axisId === "payment" && event === "課金確定") return axes.order === "confirmed";
      if (axisId === "payment" && event === "返金完了") return axes.order === "cancelled";
      if (axisId === "invoice" && event === "請求書発行") return axes.payment === "captured";
      if (axisId === "shipment" && event === "出荷実行") return axes.invoice === "issued";
      return true;
    }

    const orderOracle = parsedOracle.pages.find(
      (p) => p.specKey === "ORDER-001",
    )!.stateMachines[0]!;
    expect(orderOracle.coveringTraces.length).toBeGreaterThanOrEqual(8);
    expect(orderOracle.negativeCases.length).toBeGreaterThanOrEqual(5);

    for (const { target, trace } of orderOracle.coveringTraces) {
      const axes = { ...orderOracle.initialSnapshot.currentByAxis };
      const flags = { fraud_ok: true };
      for (const step of trace) {
        expect(
          implCanTransition(axes, flags, step.axisId, step.from, step.event),
          `covering trace ${target} blocked at ${step.event}`,
        ).toBe(true);
        axes[step.axisId] = step.to;
      }
    }

    for (const neg of orderOracle.negativeCases) {
      expect(
        implCanTransition(
          neg.snapshot.currentByAxis,
          neg.snapshot.flags,
          neg.axisId,
          neg.from,
          neg.event,
        ),
        `negative case ${neg.axisId}:${neg.event} was unexpectedly allowed`,
      ).toBe(false);
    }
  });

  test("canonical formatting round-trip preserves identical logic analysis and test oracle outputs", () => {
    const docs = [orderV2, ruleV2, testV2].map((src) => parseSpecJiku(src));
    const roundTripped = docs.map((doc) => parseSpecJiku(formatSpecJiku(doc)));

    for (let i = 0; i < docs.length; i += 1) {
      expect(extractSpecTestOracle(roundTripped[i]!)).toEqual(
        extractSpecTestOracle(docs[i]!),
      );
      expect(
        verifyAcceptanceAgainstDecisionTables(roundTripped[i]!, roundTripped),
      ).toEqual(verifyAcceptanceAgainstDecisionTables(docs[i]!, docs));
    }
  });
});

describe("Scenario 2: multi-page spec quality lifecycle (invariants, closed domains, API schemas, glossary)", () => {
  const glossaryPage = `[spec S2-GLOSS] "決済用語集"
version = 1

[[glossary_items #terms]] "基本用語"
[term #subscriber] "契約者"
definition = "有料プランを契約している組織"
avoid = ["クライアント"]
`;

  const brokenStateAndApi = `[spec S2-CORE] "契約ライフサイクルとAPI"
version = 1

[[state_transitions #sub]] "契約と請求"
mode = multi

[axis #plan] "契約"
initial = trial
terminal = [active, cancelled]
trial -> active : "本契約"
trial -> cancelled : "解約"

[axis #billing] "請求"
initial = unverified
terminal = [verified]
unverified -> verified : "カード認証"

[invariant #no-unverified-active] "カード未認証で本契約になってはならない"
forbid.axes.plan = [active]
forbid.axes.billing = [unverified]

[[api_operation #activate]] "本契約API"
method = POST
path = "/subscriptions/activate"
authentication = "Bearer JWT"
[request_body] "リクエスト"
content."application/json".schema = { type = "object", required = ["plan_code"], properties = { plan_code = { enum = ["pro", "enterprise"] } } }
content."application/json".example = { plan_code = "free" }
[response "200"] "成功"
content."application/json".schema = { type = "object", required = ["status"], properties = { status = { type = "string" } } }
content."application/json".example = { status = "active" }
`;

  const brokenDecisionAndAc = `[spec S2-RULES] "割引判定と受け入れ"
version = 1

[[markdown #overview]] "概要"
body = "クライアントの契約種別に応じて割引率を決める。"

[[decision_table #discount]] "割引表"
hit_policy = unique
condition_domains."プラン" = ["pro", "enterprise", "starter"]
| "プラン" => "割引" |
| --- => --- |
| ["pro", "enterprise"] => "20%" |

[[acceptance_criteria #ac]] "受け入れ条件"
[scenario] "法人プラン割引"
given = "pro契約者"
when = "請求計算"
then = "20%割引"
ref = &S2-RULES#discount

[case #c1]
input."プラン" = "pro"
expected = "10%"
`;

  test("lintSources catches all 5 quality defects in v1 and passes cleanly after v2 fixes", async () => {
    const { lintSources } = await import("@jiku-lang/jiku/tools/lint");
    const v1 = lintSources([
      { file: "S2-GLOSS.jiku", source: glossaryPage },
      { file: "S2-CORE.jiku", source: brokenStateAndApi },
      { file: "S2-RULES.jiku", source: brokenDecisionAndAc },
    ]);
    expect(v1.errors).toEqual([]);
    const v1Codes = new Set(v1.diagnostics.map((d) => d.code));
    expect(v1Codes.has("JIKU_LINT_STATE_INVARIANT_VIOLATION")).toBe(true);
    expect(v1Codes.has("JIKU_LINT_API_EXAMPLE_INVALID")).toBe(true);
    expect(v1Codes.has("JIKU_LINT_DECISION_TABLE_GAP")).toBe(true);
    expect(v1Codes.has("JIKU_LINT_GLOSSARY_AVOID_TERM")).toBe(true);
    expect(v1Codes.has("JIKU_LINT_ACCEPTANCE_CASE_MISMATCH")).toBe(true);

    // Fix all 5 defects in v2
    const fixedStateAndApi = brokenStateAndApi
      .replace(
        'trial -> active : "本契約"',
        'trial -> active : "本契約" { requires.axes.billing = [verified] }',
      )
      .replace('example = { plan_code = "free" }', 'example = { plan_code = "pro" }');
    const fixedDecisionAndAc = brokenDecisionAndAc
      .replace("クライアントの契約種別", "契約者の契約種別")
      .replace(
        '| ["pro", "enterprise"] => "20%" |',
        '| ["pro", "enterprise"] => "20%" |\n| "starter" => "0%" |',
      )
      .replace('expected = "10%"', 'expected = "20%"');

    const v2 = lintSources([
      { file: "S2-GLOSS.jiku", source: glossaryPage },
      { file: "S2-CORE.jiku", source: fixedStateAndApi },
      { file: "S2-RULES.jiku", source: fixedDecisionAndAc },
    ]);
    expect(v2.errors).toEqual([]);
    expect(v2.warnings).toEqual([]);

    // Canonical formatting round-trip preserves zero warnings
    const roundTripped = [glossaryPage, fixedStateAndApi, fixedDecisionAndAc].map(
      (src, idx) => ({
        file: `RT-${idx}.jiku`,
        source: formatSpecJiku(parseSpecJiku(src)),
      }),
    );
    const rtLint = lintSources(roundTripped);
    expect(rtLint.errors).toEqual([]);
    expect(rtLint.warnings).toEqual([]);
  });
});
