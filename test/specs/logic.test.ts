import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BlockOf } from "@jiku-lang/jiku/document";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import {
  analyzeStateMachine,
  applyStateTransition,
  buildStateMachineModel,
  collectConditionChoices,
  declaredStateMachineInvariants,
  detectDecisionTableConflicts,
  detectDecisionTableGaps,
  diffDecisionTableBehavior,
  diffPermissionMatrixBehavior,
  diffSpecBehavior,
  diffStateMachineBehavior,
  evaluateDecisionTable,
  evaluateStateMachine,
  extractSpecTestOracle,
  formatStateTransitionKey,
  initialStateMachineSnapshot,
  isDecisionWildcard,
  verifyAcceptanceAgainstDecisionTables,
} from "@jiku-lang/jiku/logic";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { validateJsonSchemaExample } from "../../src/specs/json-schema-check";

const EXAMPLES_DIR = resolve(import.meta.dir, "../../examples");

describe("Layer 3 declarative logic engine: state machines", () => {
  test("analyzes multi-axis reachability, deadlocks, fixedFlags, truncation, and forbidden-state counterexamples", () => {
    const doc = parseSpecJiku(`[spec ST-1] "注文ライフサイクル"
version = 1

[[state_transitions #lifecycle]] "注文と決済"
mode = multi

[flag #fraud_ok] "与信審査OK"
default = false

[axis #order] "注文"
initial = draft
terminal = [completed, cancelled]
* -> draft : "作成"
draft -> confirmed : "確定" { requires.flags.fraud_ok = true }
confirmed -> completed : "完了" { requires.axes.payment = [captured] }
confirmed -> cancelled : "キャンセル"

[axis #payment] "決済"
initial = unpaid
terminal = [refunded]
unpaid -> captured : "課金" { requires.axes.order = [confirmed] }
captured -> refunded : "返金"
`);
    const block = doc.blocks[0] as BlockOf<"state_transitions">;
    const model = buildStateMachineModel(block);
    expect(model.multiAxis).toBe(true);
    expect(model.axes).toHaveLength(2);
    expect(formatStateTransitionKey("order", null, "draft", "作成")).toBe(
      "order:*->draft:作成",
    );

    // Unconstrained flags: every transition fires and no unreachable transitions exist.
    const full = analyzeStateMachine(block);
    expect(full.truncated).toBe(false);
    expect(full.unreachableTransitions).toEqual([]);
    expect(full.reachableByAxis.order).toEqual([
      "draft",
      "confirmed",
      "completed",
      "cancelled",
    ]);
    expect(full.reachableByAxis.payment).toEqual([
      "unpaid",
      "captured",
      "refunded",
    ]);

    // Fixed flag fraud_ok = false blocks draft -> confirmed and everything downstream.
    const blocked = analyzeStateMachine(block, {
      fixedFlags: { fraud_ok: false },
    });
    expect(blocked.reachableByAxis.order).toEqual(["draft"]);
    expect(blocked.unreachableTransitions.map((t) => t.key)).toContain(
      "order:draft->confirmed:確定",
    );
    expect(blocked.deadlockSnapshots).toEqual([
      { order: "draft", payment: "unpaid" },
    ]);

    // Invariant violation: order cancelled while payment is still captured (not yet refunded).
    const withInvariant = analyzeStateMachine(block, {
      invariants: [
        {
          id: "no-captured-after-cancel",
          description: "キャンセル済みなのに課金済みのまま",
          forbid: {
            axes: { order: ["cancelled"], payment: ["captured"] },
          },
        },
      ],
    });
    expect(withInvariant.invariantViolations).toHaveLength(1);
    const violation = withInvariant.invariantViolations[0]!;
    expect(violation.invariantId).toBe("no-captured-after-cancel");
    expect(violation.snapshot).toEqual({
      order: "cancelled",
      payment: "captured",
    });
    expect(violation.trace.length).toBeGreaterThanOrEqual(3);

    // Truncation guard respects maxStates.
    const truncated = analyzeStateMachine(block, { maxStates: 2 });
    expect(truncated.truncated).toBe(true);
    expect(truncated.reachableStateCount).toBe(2);

    // Simulator helpers remain callable from @jiku-lang/jiku/logic.
    const snap = initialStateMachineSnapshot(block);
    const evaluated = evaluateStateMachine(block, snap);
    expect(evaluated.axes).toHaveLength(2);
    const applied = applyStateTransition(
      block,
      { ...snap, flags: { fraud_ok: true } },
      "order",
      "確定",
    );
    expect(applied.applied).toBe(true);
    expect(applied.next.currentByAxis.order).toBe("confirmed");
  });
});

describe("Layer 3 declarative logic engine: decision tables & acceptance cross-execution", () => {
  test("detects wildcard-aware conflicts in unique and any policies, ignores first/collect", () => {
    expect(isDecisionWildcard(" * ")).toBe(true);
    expect(isDecisionWildcard("A")).toBe(false);

    const uniqueDoc = parseSpecJiku(`[spec DT-1] "判定"
version = 1

[[decision_table #dt]] "重複"
hit_policy = unique
| "A" | "B" => "結果" |
| --- | --- => --- |
| "1" | "*" => "X" |
| "*" | "2" => "Y" |
| "3" | "4" => "Z" |
`);
    const dt = uniqueDoc.blocks[0] as BlockOf<"decision_table">;
    expect(collectConditionChoices(dt).map((c) => c.choices)).toEqual([
      ["1", "3"],
      ["2", "4"],
    ]);
    expect(evaluateDecisionTable(dt, ["1", "2"]).matchedIndices).toEqual([0, 1]);
    expect(detectDecisionTableGaps(dt).uncoveredCount).toBe(0);

    const conflicts = detectDecisionTableConflicts(dt);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      rowA: 0,
      rowB: 1,
      targetId: "1-2",
      policy: "unique",
      witness: ["1", "2"],
      outcomesA: ["X"],
      outcomesB: ["Y"],
    });

    const firstDoc = parseSpecJiku(`[spec DT-2] "判定"
version = 1

[[decision_table #dt]] "優先"
hit_policy = first
| "A" | "B" => "結果" |
| --- | --- => --- |
| "1" | "*" => "X" |
| "*" | "2" => "Y" |
`);
    expect(
      detectDecisionTableConflicts(
        firstDoc.blocks[0] as BlockOf<"decision_table">,
      ),
    ).toEqual([]);
  });

  test("cross-executes acceptance_criteria across pages and falls back from requirement_ref to scenario.ref", () => {
    const rulesDoc = parseSpecJiku(`[spec RULE-1] "ルール"
version = 1

[[decision_table #approval]] "承認"
hit_policy = first
| "ロール" | "金額" => "可否" |
| --- | --- => --- |
| "上長" | "10万円以下" => "承認可" |
| "一般" | "*" => "承認不可" |
`);
    const reqDoc = parseSpecJiku(`[spec REQ-1] "要件API"
version = 1

[[api_operation #reqs]] "承認API"
method = POST
path = "/approve"
[response "200"] "成功"
`);
    const testDoc = parseSpecJiku(`[spec TEST-1] "受け入れ"
version = 1

[[acceptance_criteria #ac]] "承認テスト"
[scenario] "承認判定"
given = "申請がある"
when = "判定する"
then = "ルール通りになる"
ref = &RULE-1#approval

[case #ok]
input."ロール" = "上長"
input."金額" = "10万円以下"
expected = "承認可"
requirement_ref = &REQ-1#reqs.r1

[case #ng]
input."ロール" = "一般"
input."金額" = "10万円以下"
expected = "承認可"
`);

    const report = verifyAcceptanceAgainstDecisionTables(testDoc, [
      rulesDoc,
      reqDoc,
    ]);
    expect(report.checkedCases).toBe(2);
    expect(report.passedCount).toBe(1);
    expect(report.failedCount).toBe(1);
    expect(report.skippedCount).toBe(0);
    expect(report.results.map((r) => [r.caseId, r.status])).toEqual([
      ["ok", "pass"],
      ["ng", "mismatch"],
    ]);
  });
});

describe("Layer 3 declarative logic engine: behavioral diff & test oracle", () => {
  test("reports behavioral diffs for decision_table edge cases, state_transitions, and permission_matrix", () => {
    const dtBefore = parseSpecJiku(`[spec D-1] "前"
version = 1

[[decision_table #dt]] "判定"
hit_policy = unique
| "A" => "結果" |
| --- => --- |
| "1" => "X" |
`).blocks[0] as BlockOf<"decision_table">;
    const dtDifferentCols = parseSpecJiku(`[spec D-1] "後"
version = 1

[[decision_table #dt]] "判定"
hit_policy = unique
| "A" | "B" => "結果" |
| --- | --- => --- |
| "1" | "2" => "X" |
`).blocks[0] as BlockOf<"decision_table">;
    expect(diffDecisionTableBehavior(dtBefore, dtDifferentCols)).toMatchObject({
      comparable: false,
      reason: "condition_count_changed",
    });

    const dtWildcardOnly = parseSpecJiku(`[spec D-1] "後"
version = 1

[[decision_table #dt]] "判定"
hit_policy = first
| "A" => "結果" |
| --- => --- |
| "*" => "X" |
`).blocks[0] as BlockOf<"decision_table">;
    expect(
      diffDecisionTableBehavior(dtWildcardOnly, dtWildcardOnly),
    ).toMatchObject({
      comparable: false,
      reason: "no_concrete_choices",
    });

    const dtLimit = diffDecisionTableBehavior(dtBefore, dtBefore, {
      maxCombinations: 1,
    });
    expect(dtLimit.comparable).toBe(true);

    const beforeDoc = parseSpecJiku(`[spec DIFF-1] "仕様"
version = 1

[[decision_table #dt]] "判定"
hit_policy = unique
| "A" => "結果" |
| --- => --- |
| "1" => "X" |
| "2" => "Y" |

[[state_transitions #st]] "状態"
mode = single
initial = a
terminal = [b]
a -> b : "進む"

[[permission_matrix #pm]] "権限"
[role #admin] "管理者"
[role #guest] "ゲスト"
[action] "削除" { permissions.admin = allow, permissions.guest = deny }
[action] "閲覧" { permissions.admin = allow, permissions.guest = allow }
`);
    const afterDoc = parseSpecJiku(`[spec DIFF-1] "仕様"
version = 1

[[decision_table #dt]] "判定"
hit_policy = unique
| "A" => "結果" |
| --- => --- |
| "1" => "Z" |
| "2" => "Y" |

[[state_transitions #st]] "状態"
mode = single
initial = a
terminal = [b, c]
a -> b : "進む"
a -> c : "中止"

[[permission_matrix #pm]] "権限"
[role #admin] "管理者"
[role #guest] "ゲスト"
[action] "削除" { permissions.admin = allow, permissions.guest = conditional, condition = "本人のみ" }
[action] "作成" { permissions.admin = allow, permissions.guest = deny }
`);

    const stDiff = diffStateMachineBehavior(
      beforeDoc.blocks[1] as BlockOf<"state_transitions">,
      afterDoc.blocks[1] as BlockOf<"state_transitions">,
    );
    expect(stDiff.addedReachableStates.main).toEqual(["c"]);
    expect(stDiff.addedTransitions.map((t) => t.key)).toEqual([
      "main:a->c:中止",
    ]);

    const pmDiff = diffPermissionMatrixBehavior(
      beforeDoc.blocks[2] as BlockOf<"permission_matrix">,
      afterDoc.blocks[2] as BlockOf<"permission_matrix">,
    );
    expect(pmDiff.changes.map((c) => `${c.kind}:${c.action}:${c.roleId}`).sort()).toEqual([
      "added:作成:admin",
      "added:作成:guest",
      "changed:削除:guest",
      "removed:閲覧:admin",
      "removed:閲覧:guest",
    ]);

    const specDiff = diffSpecBehavior(beforeDoc, afterDoc);
    expect(specDiff.specKey).toBe("DIFF-1");
    expect(specDiff.decisionTables).toHaveLength(1);
    expect(specDiff.stateMachines).toHaveLength(1);
    expect(specDiff.permissionMatrices).toHaveLength(1);
  });

  test("extracts replayable state-machine covering traces and reachable negative cases from examples/jiku-showcase.jiku", () => {
    const showcase = parseSpecJiku(
      readFileSync(resolve(EXAMPLES_DIR, "jiku-showcase.jiku"), "utf8"),
    );
    const oracle = extractSpecTestOracle(showcase);
    expect(oracle.stateMachines).toHaveLength(1);
    const sm = oracle.stateMachines[0]!;
    expect(sm.unreachableTransitions).toEqual([]);
    expect(sm.coveringTraces.length).toBeGreaterThanOrEqual(8);
    expect(sm.negativeCases.length).toBeGreaterThanOrEqual(3);

    // Every covering trace is replayable from initialSnapshot (enabling flags as needed).
    const stBlock = showcase.blocks.find(
      (b): b is BlockOf<"state_transitions"> => b.type === "state_transitions",
    )!;
    for (const entry of sm.coveringTraces) {
      let snap = {
        currentByAxis: { ...sm.initialSnapshot.currentByAxis },
        flags: Object.fromEntries(
          Object.keys(sm.initialSnapshot.flags).map((k) => [k, true]),
        ),
      };
      for (const step of entry.trace) {
        const res = applyStateTransition(
          stBlock,
          snap,
          step.axisId,
          step.event,
          step.to,
        );
        expect(res.applied, `${entry.target} failed at ${step.event}`).toBe(
          true,
        );
        snap = res.next;
      }
    }

    // Every negative case is actually rejected by applyStateTransition at its recorded snapshot.
    for (const neg of sm.negativeCases) {
      const res = applyStateTransition(
        stBlock,
        neg.snapshot,
        neg.axisId,
        neg.event,
        neg.to,
      );
      expect(res.applied).toBe(false);
    }
  });
});

describe("zero false positives on repository examples", () => {
  const newRules = new Set([
    "decision_table_conflict",
    "state_unreachable_transition",
    "acceptance_case_mismatch",
  ]);

  test("all examples/**/*.jiku emit zero warnings from the 3 new logic lint rules", () => {
    const exampleFiles = [
      ...new Bun.Glob("**/*.jiku").scanSync(EXAMPLES_DIR),
    ].sort();
    expect(exampleFiles.length).toBeGreaterThan(5);
    const unexpected: string[] = [];
    for (const rel of exampleFiles) {
      const doc = parseSpecJiku(
        readFileSync(resolve(EXAMPLES_DIR, rel), "utf8"),
      );
      for (const warning of collectSpecLintWarnings(doc)) {
        if (newRules.has(warning.rule)) {
          unexpected.push(
            `${rel}: ${warning.rule} (${warning.blockId}/${warning.targetId ?? ""})`,
          );
        }
      }
    }
    expect(unexpected).toEqual([]);
  });
});

describe("edge cases & boundary guarantees", () => {
  test("state machine: creation deadlock, flag invariants, empty forbid, parallel-event disambiguation, and applyStateTransition errors", () => {
    const doc = parseSpecJiku(`[spec EDGE-ST] "境界テスト"
version = 1

[[state_transitions #st]] "生成デッドロック"
mode = multi

[flag #strict] "厳格モード"
default = true

[axis #a] "軸A"
terminal = [done]
* -> init : "生成A" { requires.axes.b = [ready] }
init -> done : "完了A"

[axis #b] "軸B"
initial = wait
terminal = [done]
wait -> ready : "準備B" { requires.axes.a = [init] }
ready -> done : "完了B"
`);
    const st = doc.blocks[0] as BlockOf<"state_transitions">;
    const res = analyzeStateMachine(st, {
      fixedFlags: { strict: true },
      invariants: [
        { id: "empty-ignored", forbid: {} },
        {
          id: "pre-creation-strict",
          forbid: { axes: { a: [null], b: ["wait"] }, flags: { strict: true } },
        },
        {
          id: "wrong-flag-not-matched",
          forbid: { axes: { a: [null] }, flags: { strict: false } },
        },
      ],
    });
    expect(res.reachableStateCount).toBe(1);
    expect(res.unreachableTransitions.map((t) => t.key)).toEqual([
      "a:*->init:生成A",
      "a:init->done:完了A",
      "b:wait->ready:準備B",
      "b:ready->done:完了B",
    ]);
    expect(res.deadlockSnapshots).toEqual([{ a: null, b: "wait" }]);
    expect(res.invariantViolations.map((v) => v.invariantId)).toEqual([
      "pre-creation-strict",
    ]);
    expect(res.invariantViolations[0]!.trace).toEqual([]);

    // Invariant requiring flags fires even when fixedFlags is omitted if reachable under that flag assignment.
    const withoutFixedFlags = analyzeStateMachine(st, {
      invariants: [
        {
          id: "flag-only",
          forbid: { flags: { strict: true } },
        },
      ],
    });
    expect(withoutFixedFlags.invariantViolations.map((v) => v.invariantId)).toEqual([
      "flag-only",
    ]);

    // Lint reports creation transition with "*" in targetId.
    const lint = collectSpecLintWarnings(doc);
    expect(
      lint
        .filter((w) => w.rule === "state_unreachable_transition")
        .map((w) => w.targetId),
    ).toContain("a:*->init:生成A");

    // applyStateTransition error branches & explicit `to` target disambiguation.
    const parallelBlock: BlockOf<"state_transitions"> = {
      id: "par",
      title: "分岐",
      type: "state_transitions",
      mode: "single",
      initial: "open",
      terminal: ["approved", "rejected"],
      transitions: [
        { from: "open", event: "判定", to: "approved" },
        { from: "open", event: "判定", to: "rejected" },
      ],
    };
    const snap = initialStateMachineSnapshot(parallelBlock);
    expect(
      applyStateTransition(parallelBlock, snap, "unknown", "判定").applied,
    ).toBe(false);
    expect(
      applyStateTransition(parallelBlock, snap, "main", "存在しない").applied,
    ).toBe(false);
    const toRejected = applyStateTransition(
      parallelBlock,
      snap,
      "main",
      "判定",
      "rejected",
    );
    expect(toRejected.applied).toBe(true);
    expect(toRejected.next.currentByAxis.main).toBe("rejected");
  });

  test("decision table: trimming, case-sensitivity, multi-column any order, collect policy, and gap limits", () => {
    const anyMultiCol: BlockOf<"decision_table"> = {
      id: "multi-any",
      title: "複数出力any",
      type: "decision_table",
      hit_policy: "any",
      conditions: ["ロール", "区分"],
      outcome_columns: ["結果", "監査"],
      rules: [
        { values: [" Admin ", "*"], outcomes: ["許可", "記録"] },
        { values: ["*", "通常"], outcomes: ["許可", "記録"] },
        { values: ["Admin", "緊急"], outcomes: ["記録", "許可"] },
        { values: ["admin", "通常"], outcomes: ["拒否", "不要"] },
      ],
    };
    const conflicts = detectDecisionTableConflicts(anyMultiCol);
    // Row 0 & 1 share ["Admin", "通常"] with identical ordered outcomes -> OK.
    // Row 0 & 2 share ["Admin", "緊急"] with swapped outcome order -> CONFLICT!
    // Row 0 & 3 differ in case ("Admin" vs "admin") -> NO conflict!
    // Row 1 & 3 share ["admin", "通常"] with differing outcomes -> CONFLICT!
    expect(conflicts.map((c) => c.targetId)).toEqual(["1-3", "2-4"]);
    expect(conflicts[0]!.witness).toEqual(["Admin", "緊急"]);
    expect(conflicts[1]!.witness).toEqual(["admin", "通常"]);

    // collect preserves all matching outcomes in source order without reporting conflicts.
    const collectTable: BlockOf<"decision_table"> = {
      ...anyMultiCol,
      hit_policy: "collect",
    };
    expect(detectDecisionTableConflicts(collectTable)).toEqual([]);
    const evalCollect = evaluateDecisionTable(collectTable, ["Admin", null]);
    expect(evalCollect.activeIndices).toEqual([0, 1, 2]);
    expect(evalCollect.outcomes).toHaveLength(3);

    // Symbolic gap check solves >64 combinations accurately without brute-force truncation.
    const hugeTable: BlockOf<"decision_table"> = {
      id: "huge",
      title: "大規模",
      type: "decision_table",
      hit_policy: "first",
      conditions: ["c1", "c2", "c3"],
      rules: [
        { values: ["1", "a", "x"], outcomes: ["ok"] },
        { values: ["2", "b", "y"], outcomes: ["ok"] },
        { values: ["3", "c", "z"], outcomes: ["ok"] },
        { values: ["4", "d", "w"], outcomes: ["ok"] },
        { values: ["5", "e", "v"], outcomes: ["ok"] },
      ],
    };
    expect(detectDecisionTableGaps(hugeTable)).toMatchObject({
      checked: true,
      totalCombinations: 125,
      uncoveredCount: 120,
    });
    // Wildcard-only column without condition_domains reports checked: false.
    const wildcardOnly: BlockOf<"decision_table"> = {
      id: "wild",
      title: "ワイルドカード",
      type: "decision_table",
      hit_policy: "first",
      conditions: ["c1"],
      rules: [{ values: ["*"], outcomes: ["ok"] }],
    };
    expect(detectDecisionTableGaps(wildcardOnly)).toMatchObject({
      checked: false,
      uncoveredCount: 0,
    });
  });

  test("acceptance cross-execution: numeric/boolean inputs, multi-column matching formats, requirement_ref precedence, Map lookup, and missing spec_key", () => {
    const doc = parseSpecJiku(`[spec AC-EDGE] "受け入れ境界"
version = 1

[[decision_table #t1]] "表1"
hit_policy = first
| "上限" | "有効" => "判定" | "通知" |
| --- | --- => --- | --- |
| "100" | "true" => "許可" | "メール" |

[[decision_table #t2]] "表2"
hit_policy = first
| "上限" | "有効" => "判定" |
| --- | --- => --- |
| "100" | "true" => "却下" |

[[acceptance_criteria #ac]] "検証"
[scenario] "複数フォーマット"
given = "準備"
when = "実行"
then = "結果"
ref = &AC-EDGE#t1

[case #slash]
input."上限" = 100
input."有効" = true
expected = "許可 / メール"

[case #comma]
input."上限" = 100
input."有効" = true
expected = "許可, メール"

[case #negated-substring-rejected]
input."上限" = 100
input."有効" = true
expected = "許可ではない / メールしない"

[case #override-to-t2]
input."上限" = 100
input."有効" = true
expected = "却下"
requirement_ref = &AC-EDGE#t2

[case #non-primitive-skipped]
input."上限" = [100]
input."有効" = true
expected = "許可"
`);
    const report = verifyAcceptanceAgainstDecisionTables(
      doc,
      new Map([[doc.spec_key, doc]]),
    );
    expect(report.results.map((r) => [r.caseId, r.status])).toEqual([
      ["slash", "pass"],
      ["comma", "pass"],
      ["negated-substring-rejected", "mismatch"],
      ["override-to-t2", "pass"],
      ["non-primitive-skipped", "skipped"],
    ]);

    // collectSpecLintWarnings({ blocks }) without spec_key safely skips same-page acceptance checks.
    expect(collectSpecLintWarnings({ blocks: doc.blocks })).toEqual([]);
  });

  test("behavioral diff: combination_limit_exceeded, conflict add/remove, state regressions, permission resource distinction, and unchanged block omission", () => {
    const dtA: BlockOf<"decision_table"> = {
      id: "dt",
      title: "表",
      type: "decision_table",
      hit_policy: "unique",
      conditions: ["A", "B"],
      rules: [
        { values: ["1", "x"], outcomes: ["ok"] },
        { values: ["2", "y"], outcomes: ["ng"] },
      ],
    };
    const dtB: BlockOf<"decision_table"> = {
      ...dtA,
      rules: [
        { values: ["1", "*"], outcomes: ["ok"] },
        { values: ["*", "y"], outcomes: ["ng"] },
      ],
    };
    const limitExceeded = diffDecisionTableBehavior(dtA, dtB, {
      maxCombinations: 2,
    });
    expect(limitExceeded.comparable).toBe(false);
    expect(limitExceeded.reason).toBe("combination_limit_exceeded");
    expect(limitExceeded.addedConflicts).toHaveLength(1);
    expect(limitExceeded.removedConflicts).toEqual([]);

    const fixed = diffDecisionTableBehavior(dtB, dtA);
    expect(fixed.comparable).toBe(true);
    expect(fixed.removedConflicts).toHaveLength(1);
    expect(fixed.newlyUncovered.map((u) => u.inputs)).toEqual([["1", "y"]]);

    // State regression: removing an edge creates removedReachableStates, removedTransitions, newlyDeadlocked.
    const stGood: BlockOf<"state_transitions"> = {
      id: "st",
      title: "遷移",
      type: "state_transitions",
      mode: "multi",
      axes: [
        {
          id: "a",
          title: "A",
          initial: "s0",
          terminal: ["s1"],
          transitions: [{ from: "s0", event: "go", to: "s1" }],
        },
        {
          id: "b",
          title: "B",
          initial: "t0",
          terminal: ["t1"],
          transitions: [
            {
              from: "t0",
              event: "finish",
              to: "t1",
              requires: { axes: { a: ["s1"] } },
            },
          ],
        },
      ],
    };
    const stBroken: BlockOf<"state_transitions"> = {
      ...stGood,
      axes: [
        {
          id: "a",
          title: "A",
          initial: "s0",
          terminal: ["s1"],
          transitions: [
            {
              from: "s0",
              event: "go",
              to: "s1",
              requires: { axes: { b: ["t1"] } },
            },
          ],
        },
        stGood.axes[1]!,
      ],
    };
    const stReg = diffStateMachineBehavior(stGood, stBroken);
    expect(stReg.removedReachableStates).toEqual({ a: ["s1"], b: ["t1"] });
    expect(stReg.removedTransitions.map((t) => t.key)).toEqual([
      "a:s0->s1:go",
      "b:t0->t1:finish",
    ]);
    expect(stReg.newlyUnreachableTransitions.map((t) => t.key)).toEqual([
      "a:s0->s1:go",
      "b:t0->t1:finish",
    ]);
    expect(stReg.newlyDeadlocked).toEqual([{ a: "s0", b: "t0" }]);

    // Permission matrix distinguishes identical action names across different resources.
    const pmBefore: BlockOf<"permission_matrix"> = {
      id: "pm",
      title: "権限",
      type: "permission_matrix",
      roles: [{ id: "admin", title: "管理者" }],
      actions: [
        { action: "編集", resource: "注文", permissions: { admin: "allow" } },
        { action: "編集", resource: "請求", permissions: { admin: "deny" } },
      ],
    };
    const pmAfter: BlockOf<"permission_matrix"> = {
      ...pmBefore,
      actions: [
        { action: "編集", resource: "注文", permissions: { admin: "allow" } },
        { action: "編集", resource: "請求", permissions: { admin: "allow" } },
      ],
    };
    const pmDiff = diffPermissionMatrixBehavior(pmBefore, pmAfter);
    expect(pmDiff.changes).toEqual([
      {
        action: "編集",
        resource: "請求",
        roleId: "admin",
        kind: "changed",
        beforeLevel: "deny",
        afterLevel: "allow",
      },
    ]);

    // Unchanged blocks are omitted from diffSpecBehavior; type mismatches on reused ID are skipped.
    const sameDoc = {
      spec_key: "SAME",
      blocks: [dtA, stGood, pmBefore],
    };
    expect(diffSpecBehavior(sameDoc, sameDoc)).toEqual({
      specKey: "SAME",
      decisionTables: [],
      stateMachines: [],
      permissionMatrices: [],
    });
  });
});

describe("Layer 3 declarative logic extensions: invariants, domains, multi-value cells, and quality lints", () => {
  test("declaredStateMachineInvariants extracts single- and multi-axis invariants and checks reachability", () => {
    const multiDoc = parseSpecJiku(`[spec INV-M] "多軸不変条件"
version = 1

[[state_transitions #order]] "注文と決済"
mode = multi

[flag #manual_override] "手動承認"
default = false

[axis #order] "注文"
initial = draft
terminal = [completed]
draft -> completed : "完了"

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "決済"

[invariant #no-unpaid-complete] "未決済で完了してはならない"
forbid.axes.order = [completed]
forbid.axes.payment = [unpaid]

[invariant #no-override-complete] "手動承認フラグONのまま完了不可"
forbid.axes.order = [completed]
forbid.flags.manual_override = true
`);
    const st = multiDoc.blocks[0] as BlockOf<"state_transitions">;
    expect(declaredStateMachineInvariants(st).map((i) => i.id)).toEqual([
      "no-unpaid-complete",
      "no-override-complete",
    ]);
    // Even without fixedFlags, both the state-only and unguarded flag-constrained invariants fire
    const analysis = analyzeStateMachine(st);
    expect(analysis.invariantViolations.map((v) => v.invariantId)).toEqual([
      "no-unpaid-complete",
      "no-override-complete",
    ]);
    // With fixedFlags matching the flag invariant, both invariants fire
    const flagged = analyzeStateMachine(st, {
      fixedFlags: { manual_override: true },
    });
    expect(flagged.invariantViolations.map((v) => v.invariantId)).toEqual([
      "no-unpaid-complete",
      "no-override-complete",
    ]);

    const lintWarnings = collectSpecLintWarnings(multiDoc);
    expect(
      lintWarnings
        .filter((w) => w.rule === "state_invariant_violation")
        .map((w) => w.targetId),
    ).toEqual(["no-unpaid-complete", "no-override-complete"]);

    // Guarding the transition with requires.flags.manual_override = false resolves the flag invariant.
    const guardedDoc = parseSpecJiku(`[spec INV-M2] "ガード済み"
version = 1

[[state_transitions #order]] "注文"
mode = multi

[flag #manual_override] "手動承認"
default = false

[axis #order] "注文"
initial = draft
terminal = [completed]
draft -> completed : "完了" { requires.flags.manual_override = false }

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "決済"

[invariant #no-override-complete] "手動承認フラグONのまま完了不可"
forbid.axes.order = [completed]
forbid.flags.manual_override = true
`);
    expect(
      collectSpecLintWarnings(guardedDoc).filter(
        (w) => w.rule === "state_invariant_violation",
      ),
    ).toEqual([]);

    // Single-axis declared invariant
    const singleDoc = parseSpecJiku(`[spec INV-S] "単軸不変条件"
version = 1

[[state_transitions #job]] "ジョブ"
initial = queued
terminal = [failed, succeeded]
queued -> failed : "失敗"
queued -> succeeded : "成功"

[invariant #never-fail] "失敗状態へ到達してはならない"
forbid.states = [failed]
`);
    const singleSt = singleDoc.blocks[0] as BlockOf<"state_transitions">;
    expect(declaredStateMachineInvariants(singleSt)).toEqual([
      {
        id: "never-fail",
        description: "失敗状態へ到達してはならない",
        forbid: { axes: { main: ["failed"] } },
      },
    ]);
    const singleWarnings = collectSpecLintWarnings(singleDoc);
    expect(
      singleWarnings.map((w) => [w.rule, w.targetId]),
    ).toContainEqual(["state_invariant_violation", "never-fail"]);
  });

  test("decision_table supports condition_domains, multi-value list cells, conflict/gap detection, and oracle export", () => {
    const doc = parseSpecJiku(`[spec DT-EXT] "会員別送料"
version = 1

[[decision_table #shipping]] "送料判定"
hit_policy = unique
condition_domains."会員" = ["ゴールド", "シルバー", "一般"]
condition_domains."金額" = ["5000円以上", "5000円未満"]
| "会員" | "金額" => "送料" |
| --- | --- => --- |
| ["ゴールド", "シルバー"] | "*" => "無料" |
| "一般" | "5000円以上" => "無料" |
`);
    const dt = doc.blocks[0] as BlockOf<"decision_table">;
    expect(collectConditionChoices(dt).map((c) => c.choices)).toEqual([
      ["ゴールド", "シルバー", "一般"],
      ["5000円以上", "5000円未満"],
    ]);
    expect(evaluateDecisionTable(dt, ["シルバー", "5000円未満"]).outcomes).toEqual([
      ["無料"],
    ]);
    expect(evaluateDecisionTable(dt, ["一般", "5000円未満"]).matchedIndices).toEqual([]);
    expect(detectDecisionTableConflicts(dt)).toEqual([]);
    expect(detectDecisionTableGaps(dt).sampleUncovered).toEqual([
      ["一般", "5000円未満"],
    ]);

    const warnings = collectSpecLintWarnings(doc);
    expect(warnings.map((w) => [w.rule, w.targetId])).toContainEqual([
      "decision_table_gap",
      "gap",
    ]);

    // Multi-value overlap triggers decision_table_conflict
    const conflictDoc = parseSpecJiku(`[spec DT-CONF] "競合"
version = 1

[[decision_table #conf]] "競合表"
hit_policy = unique
| "会員" => "割引" |
| --- => --- |
| ["ゴールド", "シルバー"] => "20%" |
| ["シルバー", "ブロンズ"] => "10%" |
`);
    const conflictWarnings = collectSpecLintWarnings(conflictDoc);
    expect(conflictWarnings.map((w) => [w.rule, w.targetId])).toContainEqual([
      "decision_table_conflict",
      "1-2",
    ]);

    // Oracle export includes declared condition_domains and multi-value rules
    const oracle = extractSpecTestOracle(doc);
    expect(oracle.decisionTables[0]?.conditionDomains).toEqual({
      会員: ["ゴールド", "シルバー", "一般"],
      金額: ["5000円以上", "5000円未満"],
    });
    expect(oracle.decisionTables[0]?.rules[0]?.values).toEqual([
      ["ゴールド", "シルバー"],
      "*",
    ]);
  });

  test("validateJsonSchemaExample checks JSON Schema constraints and lints api_operation & event_contract", () => {
    expect(
      validateJsonSchemaExample(
        {
          type: "object",
          required: ["id", "count", "tags", "mode"],
          additionalProperties: false,
          properties: {
            id: { type: "string", minLength: 2, maxLength: 10 },
            count: { type: "integer", minimum: 1, maximum: 5 },
            ratio: { type: ["number", "null"], exclusiveMinimum: 0, exclusiveMaximum: 1 },
            tags: { type: "array", minItems: 1, maxItems: 3, uniqueItems: true, items: { type: "string" } },
            mode: { enum: ["fast", "safe"] },
            ver: { const: 1 },
          },
        },
        { id: "ok", count: 3, ratio: null, tags: ["a", "b"], mode: "fast", ver: 1 },
      ),
    ).toEqual([]);

    const issues = validateJsonSchemaExample(
      {
        type: "object",
        required: ["id"],
        additionalProperties: false,
        properties: {
          id: { type: "string", minLength: 5 },
          count: { type: "integer", minimum: 1 },
          tags: { type: "array", uniqueItems: true, items: { type: "string" } },
        },
      },
      { id: "ab", count: 1.5, tags: ["x", "x"], extra: true },
    );
    expect(issues.length).toBeGreaterThanOrEqual(4);

    // Combinators: allOf, anyOf, oneOf
    expect(
      validateJsonSchemaExample(
        { oneOf: [{ type: "string" }, { type: "number" }] },
        "hi",
      ),
    ).toEqual([]);
    expect(
      validateJsonSchemaExample(
        { anyOf: [{ type: "string" }, { type: "number" }] },
        true,
      ).length,
    ).toBeGreaterThan(0);

    const apiDoc = parseSpecJiku(`[spec API-EX] "API"
version = 1

[[api_operation #create_order]] "注文作成"
method = POST
path = "/orders"
[request_body] "注文リクエスト"
content."application/json".schema = { type = "object", required = ["amount"], properties = { amount = { type = "integer", minimum = 1 } } }
content."application/json".example = { amount = 0 }
[response "201"] "作成成功"
content."application/json".schema = { type = "object", required = ["order_id"], properties = { order_id = { type = "string" } } }
content."application/json".example = { order_id = 999 }
`);
    const lintWarnings = collectSpecLintWarnings(apiDoc).filter(
      (w) => w.rule === "api_example_invalid",
    );
    expect(lintWarnings.map((w) => [w.blockId, w.targetId])).toEqual([
      ["create_order", "request_body:application/json"],
      ["create_order", "response:201:application/json"],
    ]);
  });

  test("analyzeStateMachine records shortest BFS counterexample traces in deadlockTraces and DecisionTableBehaviorDiff preserves column labels", () => {
    const doc = parseSpecJiku(`[spec DL-1] "デッドロック反例"
version = 1

[[state_transitions #wf]] "承認フロー"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "申請者が提出"
"申請中" -> "承認済み" : "承認"
"申請中" -> "差し戻し" : "差し戻す"
`);
    const st = doc.blocks[0] as BlockOf<"state_transitions">;
    const analysis = analyzeStateMachine(st);
    expect(analysis.deadlockSnapshots).toEqual([{ main: "差し戻し" }]);
    expect(analysis.deadlockTraces).toHaveLength(1);
    expect(analysis.deadlockTraces[0]!.snapshot).toEqual({ main: "差し戻し" });
    expect(analysis.deadlockTraces[0]!.trace.map((s) => `${s.from}->${s.to}:${s.event}`)).toEqual([
      "下書き->申請中:申請者が提出",
      "申請中->差し戻し:差し戻す",
    ]);

    const dtBefore = parseSpecJiku(`[spec DT-L] "送料"
version = 1
[[decision_table #fee]] "送料"
hit_policy = unique
| "会員区分" => "送料" |
| --- => --- |
| "無料" => "550円" |
`).blocks[0] as BlockOf<"decision_table">;
    const dtAfter = parseSpecJiku(`[spec DT-L] "送料"
version = 1
[[decision_table #fee]] "送料"
hit_policy = unique
| "会員区分" => "送料" |
| --- => --- |
| "無料" => "700円" |
`).blocks[0] as BlockOf<"decision_table">;
    const diff = diffDecisionTableBehavior(dtBefore, dtAfter);
    expect(diff.conditionLabels).toEqual(["会員区分"]);
    expect(diff.outcomeLabels).toEqual(["送料"]);
    expect(diff.changedOutcomes).toEqual([
      { inputs: ["無料"], beforeOutcomes: [["550円"]], afterOutcomes: [["700円"]] },
    ]);
  });

  test("diffStateMachineBehavior and diffSpecBehavior detect introduced and resolved invariant violations", () => {
    const brokenDoc = parseSpecJiku(`[spec INV-DIFF] "注文と決済"
version = 1

[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "注文確定"
confirmed -> shipped : "出荷確定"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "未決済出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`);
    const fixedDoc = parseSpecJiku(`[spec INV-DIFF] "注文と決済"
version = 1

[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "注文確定"
confirmed -> shipped : "出荷確定" { requires.axes.payment = [captured] }

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "未決済出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`);

    const fixDiff = diffSpecBehavior(brokenDoc, fixedDoc);
    expect(fixDiff.stateMachines).toHaveLength(1);
    expect(
      fixDiff.stateMachines[0]!.resolvedInvariantViolations.map((v) => v.invariantId),
    ).toEqual(["no_unpaid_ship"]);
    expect(fixDiff.stateMachines[0]!.newlyViolatedInvariants).toEqual([]);

    const regDiff = diffSpecBehavior(fixedDoc, brokenDoc);
    expect(regDiff.stateMachines).toHaveLength(1);
    expect(
      regDiff.stateMachines[0]!.newlyViolatedInvariants.map((v) => v.invariantId),
    ).toEqual(["no_unpaid_ship"]);
    expect(regDiff.stateMachines[0]!.resolvedInvariantViolations).toEqual([]);
  });
});




test("generated numeric partitions round-trip and agree with arithmetic at both endpoints", () => {
  for (const threshold of [-10, -1, 0, 0.5, 1, 2, 50, 60, 10000]) {
    for (const closed of [false, true]) {
      const source = `[spec PRICE] "Shipping"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = unique
| "amount" => "fee" |
| --- => --- |
| ${closed ? "<=" : "<"} ${threshold} => "paid" |
| ${closed ? ">" : ">="} ${threshold} => "free" |
`;
      const doc = parseSpecJiku(source);
      const roundTrip = parseSpecJiku(formatSpecJiku(doc));
      expect(roundTrip).toEqual(doc);
      const table = roundTrip.blocks[0] as BlockOf<"decision_table">;
      expect(detectDecisionTableConflicts(table)).toEqual([]);
      for (const x of [threshold - 1, threshold - 0.25, threshold, threshold + 0.25, threshold + 1]) {
        const paid = closed ? x <= threshold : x < threshold;
        const actual = evaluateDecisionTable(table, [String(x)]);
        expect(actual.matchedIndices).toEqual([paid ? 0 : 1]);
        expect(actual.outcomes).toEqual([[paid ? "paid" : "free"]]);
      }
    }
  }
});
