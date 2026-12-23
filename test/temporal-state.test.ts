import { describe, expect, test } from "bun:test";
import { analyzeStateMachineSymbolic } from "@jiku-lang/jiku/formal";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { analyzeStateMachine } from "@jiku-lang/jiku/logic";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { diffSpecSources } from "@jiku-lang/jiku/tools/diff";
import { validateJikuWasm } from "@jiku-lang/jiku/wasm";

describe("PR 2: temporal state-machine properties and ROBDD symbolic verification", () => {
  test("verifies precedence, eventually, and irreversible invariants with shortest counterexamples and round-trip formatting", () => {
    const buggy = `[spec TEMP-1] "時相不変条件テスト"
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

[invariant #paid_before_ship] "出荷前に必ず決済確定を経ている"
precedence.target.axes.order = [shipped]
precedence.requires.axes.payment = [captured]

[invariant #confirmed_resolves] "審査中は必ず完了に到達できる"
eventually.from.axes.order = [review]
eventually.target.axes.order = [completed]

[invariant #cancelled_final] "一度キャンセルしたら確定に戻らない"
irreversible.when.axes.order = [cancelled]
irreversible.forbid_after.axes.order = [confirmed]
`;
    const doc = parseSpecJiku(buggy);
    // Canonical round-trip preserves all 3 temporal invariant shapes idempotently.
    const formatted = formatSpecJiku(doc);
    expect(parseSpecJiku(formatted)).toEqual(doc);

    const block = doc.blocks[0]!;
    if (block.type !== "state_transitions") throw new Error("expected state_transitions");

    const analysis = analyzeStateMachine(block);
    const byId = new Map(analysis.invariantViolations.map((v) => [v.invariantId, v]));

    expect(byId.get("paid_before_ship")?.kind).toBe("precedence");
    expect(byId.get("paid_before_ship")?.trace.map((s) => s.event)).toEqual(["confirm", "ship"]);

    expect(byId.get("confirmed_resolves")?.kind).toBe("eventually");
    expect(byId.get("confirmed_resolves")?.trace.map((s) => s.event)).toEqual([
      "confirm",
      "escalate",
    ]);

    expect(byId.get("cancelled_final")?.kind).toBe("irreversible");
    expect(byId.get("cancelled_final")?.trace.map((s) => s.event)).toEqual([
      "confirm",
      "cancel",
      "reopen",
    ]);

    // Native WASM lint and TS lint agree on all 3 temporal violations.
    const tsRules = collectSpecLintWarnings(doc, { locale: "en" })
      .filter((w) => w.rule === "state_invariant_violation")
      .map((w) => w.targetId)
      .sort();
    const wasmRules = validateJikuWasm(buggy, false, "en")
      .warnings.filter((w) => w.rule === "state_invariant_violation")
      .map((w) => w.target_id)
      .sort();
    expect(tsRules).toEqual(["cancelled_final", "confirmed_resolves", "paid_before_ship"]);
    expect(wasmRules).toEqual(tsRules);

    // Fixed version satisfies all 3 temporal properties!
    const fixed = `[spec TEMP-1] "時相不変条件テスト"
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
confirmed -> review : "escalate"
review -> completed : "resolve"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #paid_before_ship] "出荷前に必ず決済確定を経ている"
precedence.target.axes.order = [shipped]
precedence.requires.axes.payment = [captured]

[invariant #confirmed_resolves] "審査中は必ず完了に到達できる"
eventually.from.axes.order = [review]
eventually.target.axes.order = [completed]

[invariant #cancelled_final] "一度キャンセルしたら確定に戻らない"
irreversible.when.axes.order = [cancelled]
irreversible.forbid_after.axes.order = [confirmed]
`;
    const fixedDoc = parseSpecJiku(fixed);
    const fixedBlock = fixedDoc.blocks[0]!;
    if (fixedBlock.type !== "state_transitions") throw new Error("expected state_transitions");
    expect(analyzeStateMachine(fixedBlock).invariantViolations).toEqual([]);

    // Deleting a temporal invariant in a PR still triggers baseline invariant protection!
    const weakened = fixed
      .replace(' { requires.axes.payment = [captured] }', "")
      .replace(/\[invariant #paid_before_ship\][\s\S]*?precedence\.requires\.axes\.payment = \[captured\]\n\n/, "");
    const review = diffSpecSources(
      [{ file: "order.jiku", source: fixed }],
      [{ file: "order.jiku", source: weakened }],
    ).review;
    expect(review.impact).toBe("breaking");
    expect(review.approvals).toContain("invariant_removed");
    expect(
      review.findings.some(
        (f) => f.reason === "baseline_invariant_violated" && f.example.includes("paid_before_ship"),
      ),
    ).toBe(true);
  });

  test("ROBDD symbolic engine verifies 4,096-state and 65,536-state multi-axis machines without truncation", () => {
    const mkAxes = (count: number) =>
      Array.from(
        { length: count },
        (_, i) => `[axis #a${i + 1}] "A${i + 1}"
initial = s0
terminal = [s3]
s0 -> s1 : "e1"
s1 -> s2 : "e2"
s2 -> s3 : "e3"`,
      ).join("\n\n");

    // 4^6 = 4,096 states (> 2,048 explicit BFS cap!) -> automatically promoted to ROBDD!
    const sixAxis = parseSpecJiku(`[spec BDD-6] "6軸4096状態"
version = 1

[[state_transitions #m6]] "6軸"
mode = multi

${mkAxes(6)}

[invariant #reach_end] "全軸で終端に到達可能"
eventually.from.axes.a1 = [s1]
eventually.target.axes.a1 = [s3]
`).blocks[0]!;
    if (sixAxis.type !== "state_transitions") throw new Error("expected state_transitions");

    const res6 = analyzeStateMachine(sixAxis);
    expect(res6.truncated).toBe(false);
    expect(res6.reachableStateCount).toBe(4096);
    expect(res6.invariantViolations).toEqual([]);
    expect(res6.deadlockSnapshots).toEqual([]);

    // 4^8 = 65,536 states via direct symbolic API — proves invariants & catches violation with exact trace!
    const eightAxis = parseSpecJiku(`[spec BDD-8] "8軸65536状態"
version = 1

[[state_transitions #m8]] "8軸"
mode = multi

${mkAxes(8)}

[invariant #forbid_corner] "a1=s3 かつ a8=s0 を禁止"
forbid.axes.a1 = [s3]
forbid.axes.a8 = [s0]

[invariant #ok_precedence] "s3 前に s2 を通過"
precedence.target.axes.a1 = [s3]
precedence.requires.axes.a1 = [s2]
`).blocks[0]!;
    if (eightAxis.type !== "state_transitions") throw new Error("expected state_transitions");

    const sym8 = analyzeStateMachineSymbolic(eightAxis);
    expect(sym8.method).toBe("symbolic_bdd");
    expect(sym8.complete).toBe(true);
    expect(sym8.truncated).toBe(false);
    expect(sym8.reachableStateCount).toBe(65_536);
    expect(sym8.diameterSteps).toBe(24);
    expect(sym8.invariantsProved).toEqual(["ok_precedence"]);
    expect(sym8.analysis.invariantViolations).toHaveLength(1);
    expect(sym8.analysis.invariantViolations[0]?.invariantId).toBe("forbid_corner");
    expect(sym8.analysis.invariantViolations[0]?.trace).toHaveLength(3);
  });
});
