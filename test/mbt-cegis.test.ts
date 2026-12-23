import { describe, expect, test } from "bun:test";
import {
  suggestSpecRepairs,
  synthesizeDiffTests,
  verifySpecFormal,
} from "@jiku-lang/jiku/formal";
import {
  runStateMachineModelBasedTest,
  type StateMachineImplementation,
} from "@jiku-lang/jiku/oracle";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { JikuMcpServer } from "../src/tools/mcp";

describe("PR 4: stateful MBT with trace shrinking, CEGIS repair hints, diff boundary test synthesis, and jiku_verify MCP", () => {
  test("runStateMachineModelBasedTest passes on compliant impl and shrinks a subtle multi-axis bug to minimal trace", () => {
    const doc = parseSpecJiku(`[spec MBT-1] "注文・決済"
version = 1

[[state_transitions #lifecycle]] "注文・決済"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [completed, cancelled]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship" { requires.axes.payment = [captured] }
shipped -> completed : "complete"
confirmed -> cancelled : "cancel"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> authorized : "authorize"
authorized -> captured : "capture"
`);
    const block = doc.blocks[0]!;
    if (block.type !== "state_transitions") throw new Error("expected state_transitions");

    type State = { order: string; payment: string };
    const makeImpl = (enforcePaidBeforeShip: boolean): StateMachineImplementation<State> => ({
      init: (snap) => ({
        order: snap.currentByAxis.order ?? "draft",
        payment: snap.currentByAxis.payment ?? "unpaid",
      }),
      step: (s, ev) => {
        if (ev.axisId === "order") {
          if (s.order === "draft" && ev.event === "confirm" && ev.to === "confirmed") {
            return { ok: true, state: { ...s, order: "confirmed" } };
          }
          if (s.order === "confirmed" && ev.event === "ship" && ev.to === "shipped") {
            if (enforcePaidBeforeShip && s.payment !== "captured") return { ok: false };
            return { ok: true, state: { ...s, order: "shipped" } };
          }
          if (s.order === "shipped" && ev.event === "complete" && ev.to === "completed") {
            return { ok: true, state: { ...s, order: "completed" } };
          }
          if (s.order === "confirmed" && ev.event === "cancel" && ev.to === "cancelled") {
            return { ok: true, state: { ...s, order: "cancelled" } };
          }
          return { ok: false };
        }
        if (ev.axisId === "payment") {
          if (s.payment === "unpaid" && ev.event === "authorize" && ev.to === "authorized") {
            return { ok: true, state: { ...s, payment: "authorized" } };
          }
          if (s.payment === "authorized" && ev.event === "capture" && ev.to === "captured") {
            return { ok: true, state: { ...s, payment: "captured" } };
          }
          return { ok: false };
        }
        return { ok: false };
      },
    });

    // Compliant implementation passes all randomized valid + invalid trials deterministically!
    const okReport = runStateMachineModelBasedTest(block, makeImpl(true), {
      seed: 42,
      trials: 50,
      maxSteps: 16,
    });
    expect(okReport.passed).toBe(true);
    expect(okReport.trialsRun).toBe(50);
    expect(okReport.stepsExecuted).toBeGreaterThan(100);

    // Buggy implementation forgets `payment == captured` guard on `ship` -> caught & shrunk to 2 steps (`confirm` -> `ship`)!
    const failReport = runStateMachineModelBasedTest(block, makeImpl(false), {
      seed: 42,
      trials: 50,
      maxSteps: 16,
    });
    expect(failReport.passed).toBe(false);
    expect(failReport.failure).toBeDefined();
    expect(failReport.failure!.shrunkTrace.map((s) => s.event)).toEqual(["confirm", "ship"]);
    expect(failReport.failure!.divergingStep.expectedAllowed).toBe(false);
    expect(failReport.failure!.divergingStep.actualAllowed).toBe(true);
  });

  test("CEGIS suggestSpecRepairs emits model-checker-verified minimal repairs for temporal/safety invariants, decision tables, and cross-block issues", () => {
    const buggy = parseSpecJiku(`[spec CEGIS-1] "修復対象仕様"
version = 1

[[state_transitions #lifecycle]] "注文・決済"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [completed]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"
shipped -> completed : "complete"
confirmed -> cancelled : "cancel"
cancelled -> confirmed : "reopen"
confirmed -> review : "escalate"
review -> review : "ping"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #paid_before_ship] "出荷前に決済完了が必要"
precedence.target.axes.order = [shipped]
precedence.requires.axes.payment = [captured]

[invariant #no_reopen] "キャンセル後に確定へ戻せない"
irreversible.when.axes.order = [cancelled]
irreversible.forbid_after.axes.order = [confirmed]

[invariant #review_resolves] "審査中は完了に到達できる"
eventually.from.axes.order = [review]
eventually.target.axes.order = [completed]

[[decision_table #shipping]] "送料"
hit_policy = first
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= 50", "< 50"]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "pro" | ">= 50" => "0" |
| "free" | ">= 50" => "0" |

[[data_model #er]] "ER"
mode = physical
[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "ID" |
| status | "varchar(32)" | false | "状態" | { enum = ["draft", "confirmed", "shipped", "completed", "cancelled"], ref = &CEGIS-1#lifecycle.order }
`);

    const report = suggestSpecRepairs(buggy);
    expect(report.verifiedCount).toBeGreaterThanOrEqual(3);

    const precRepair = report.repairs.find((r) => r.targetId === "paid_before_ship");
    expect(precRepair?.action).toBe("add_transition_guard");
    expect(precRepair?.verified).toBe(true);
    expect(precRepair?.snippet).toContain("requires.axes.payment = [captured]");

    const irrevRepair = report.repairs.find((r) => r.targetId === "no_reopen");
    expect(irrevRepair?.action).toBe("remove_transition");
    expect(irrevRepair?.verified).toBe(true);

    const evRepair = report.repairs.find((r) => r.targetId === "review_resolves");
    expect(evRepair?.action).toBe("add_escape_transition");
    expect(evRepair?.verified).toBe(true);
    expect(evRepair?.snippet).toContain("review -> completed");

    expect(report.repairs.some((r) => r.action === "add_decision_rule")).toBe(true);
    expect(report.repairs.some((r) => r.action === "remove_subsumed_rule")).toBe(true);
    expect(report.repairs.some((r) => r.action === "add_enum_values" && r.snippet.includes("review"))).toBe(true);
  });

  test("synthesizeDiffTests generates exact boundary-pair decision tests and state regression traces", () => {
    const before = parseSpecJiku(`[spec DIFF-1] "変更前"
version = 1

[[decision_table #shipping]] "送料"
hit_policy = unique
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "free" | ">= 50" => "0" |
| "free" | "< 50" => "5" |

[[state_transitions #order]] "注文"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> shipped : "ship" { requires.axes.payment = [paid] }

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "pay"

[invariant #no_unpaid_ship] "未決済出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`);

    const after = parseSpecJiku(`[spec DIFF-1] "変更後"
version = 1

[[decision_table #shipping]] "送料"
hit_policy = unique
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "free" | ">= 60" => "0" |
| "free" | "< 60" => "5" |

[[state_transitions #order]] "注文"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> shipped : "ship"

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "pay"

[invariant #no_unpaid_ship] "未決済出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`);

    const synth = synthesizeDiffTests(before, after);
    // Boundary probes cover both sides of 50 and 60 (49, 50, 51, 59, 60, 61)!
    const totals = new Set(synth.decisionBoundaryTests.map((t) => t.inputs.total));
    expect(totals.has("49")).toBe(true);
    expect(totals.has("50")).toBe(true);
    expect(totals.has("59")).toBe(true);
    expect(totals.has("60")).toBe(true);
    expect(synth.decisionBoundaryTests.some((t) => t.kind === "changed")).toBe(true);
    expect(synth.decisionBoundaryTests.some((t) => t.kind === "boundary_unchanged")).toBe(true);

    // State regression test captures the newly introduced violation trace!
    const violTest = synth.stateRegressionTests.find((t) => t.kind === "introduced_violation");
    expect(violTest).toBeDefined();
    expect(violTest?.trace.map((s) => s.event)).toEqual(["ship"]);
  });

  test("verifySpecFormal and MCP jiku_verify produce complete verdict and proof summaries", () => {
    const cleanSource = `[spec FORMAL-OK] "形式検証済み仕様"
version = 1

[[decision_table #shipping]] "送料"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
| "tier" => "fee" |
| --- => --- |
| "pro" => "0" |
| "free" => "5" |

[[state_transitions #order]] "注文"
mode = multi
[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> shipped : "ship" { requires.axes.payment = [paid] }
[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "pay"
[invariant #paid_before_ship] "出荷前に決済完了"
precedence.target.axes.order = [shipped]
precedence.requires.axes.payment = [paid]
`;
    const summary = verifySpecFormal(parseSpecJiku(cleanSource));
    expect(summary.verdict).toBe("verified");
    expect(summary.complete).toBe(true);
    expect(summary.stateMachines[0]?.invariantsProved).toEqual(["paid_before_ship"]);
    expect(summary.repairs).toEqual([]);

    const server = new JikuMcpServer();
    const res = server.handleMessage({
      jsonrpc: "2.0",
      id: 99,
      method: "tools/call",
      params: { name: "jiku_verify", arguments: { source: cleanSource } },
    }) as any;
    expect(res.result.isError).toBe(false);
    expect(res.result.structuredContent.verdict).toBe("verified");
    expect(res.result.structuredContent.stateMachines[0].invariantsProved).toEqual([
      "paid_before_ship",
    ]);
  });
});
