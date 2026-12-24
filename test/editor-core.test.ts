import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  applyBlockEditOp,
  applyCegisRepairToBlock,
  applyCegisRepairToSource,
  createBlockEditorSession,
  createSpecEditorSession,
  evaluateBlockState,
  evaluateSourceState,
  parseEditableBlockFromText,
  replaceBlockInSource,
} from "@jiku-lang/jiku/editor";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";

const root = resolve(import.meta.dir, "..");

const SAMPLE_JIKU = `// Leading file comment preserved across visual edits
[spec SHOP] "Shop Rules"
version = 1

// Shipping decision comment
[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [< 50, >= 50]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | >= 50 => "free" |
| "free" | < 50 => "$5" |

[[state_transitions #order]] "Order Lifecycle"
mode = single
initial = draft
terminal = [shipped]
draft -> reviewed : "review" { allowed_roles = [reviewer] }
draft -> shipped : "fast_ship"
reviewed -> shipped : "ship"

[invariant #must_review] "Review before shipping"
precedence.target.states = [shipped]
precedence.requires.states = [reviewed]

[[permission_matrix #rbac]] "Permissions"
[role #applicant] "Applicant"
[role #reviewer] "Reviewer"
[action] "submit"
permissions.applicant = allow
permissions.reviewer = deny
[action] "review"
permissions.applicant = deny
permissions.reviewer = allow

[[acceptance_criteria #ac]] "Shipping Acceptance"
[scenario] "Free member threshold"
given = "A free member checks out"
when = "Fee is evaluated"
then = "Matches decision table"
ref = &SHOP#shipping
[case #AC-1]
input.tier = "free"
input.total = 30
expected = "$5"
`;

const SAMPLE_MD = `# Order Policy

Design rationale prose that MUST stay completely untouched.

\`\`\`jiku
[[decision_table #shipping]] "Shipping Fee"
hit_policy = first
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "pro" | >= 100 => "vip_free" |
| "free" | "*" => "$5" |
\`\`\`

Middle prose paragraph with **Markdown** formatting.

\`\`\`jiku
[[state_transitions #lifecycle]] "Order Flow"
mode = single
initial = draft
terminal = [done]
draft -> done : "finish"
\`\`\`

Footer notes stay byte-for-byte intact.
`;

describe("@jiku-lang/jiku/editor headless editing engine", () => {
  test("decision_table ops edit cells, headers, domains, rules, and order immutably", () => {
    const doc = parseSpecJiku(SAMPLE_JIKU);
    const dt = doc.blocks[0] as BlockOf<"decision_table">;

    let next = applyBlockEditOp(dt, { type: "set_title", title: "Updated Shipping" });
    next = applyBlockEditOp(next, { type: "dt_set_hit_policy", hitPolicy: "first" });
    next = applyBlockEditOp(next, { type: "dt_set_condition_header", colIndex: 0, header: "plan" });
    next = applyBlockEditOp(next, { type: "dt_set_outcome_header", colIndex: 0, header: "cost" });
    next = applyBlockEditOp(next, { type: "dt_set_cell", rowIndex: 2, colIndex: 1, value: "< 60" });
    next = applyBlockEditOp(next, { type: "dt_set_outcome", rowIndex: 2, colIndex: 0, value: "$7" });
    next = applyBlockEditOp(next, { type: "dt_set_rule_reason", rowIndex: 2, reason: "Small cart" });
    next = applyBlockEditOp(next, { type: "dt_add_condition_column", header: "region", defaultValue: "*" });
    next = applyBlockEditOp(next, { type: "dt_set_condition_domain", column: "region", values: ["US", "JP"] });
    next = applyBlockEditOp(next, { type: "dt_add_outcome_column", header: "sla", defaultValue: "2d" });
    next = applyBlockEditOp(next, { type: "dt_add_rule", values: ["free", ">= 60", "JP"], outcomes: ["free", "1d"] });
    next = applyBlockEditOp(next, { type: "dt_move_rule", fromIndex: 3, toIndex: 1 });
    next = applyBlockEditOp(next, { type: "dt_remove_rule", rowIndex: 1 });
    next = applyBlockEditOp(next, { type: "dt_remove_outcome_column", colIndex: 1 });
    next = applyBlockEditOp(next, { type: "dt_remove_condition_column", colIndex: 2 });

    const out = next as BlockOf<"decision_table">;
    expect(dt.title).toBe("Shipping Fee"); // original never mutated
    expect(out.title).toBe("Updated Shipping");
    expect(out.hit_policy).toBe("first");
    expect(out.conditions).toEqual(["plan", "total"]);
    expect(out.condition_domains?.plan).toEqual(["pro", "free"]);
    expect(out.outcome_columns).toEqual(["cost"]);
    expect(out.rules[2]?.outcomes).toEqual(["$7"]);
    expect(out.rules[2]?.reason).toBe("Small cart");
  });

  test("state_transitions ops edit transitions, guards, cross-block attrs, flags, and temporal invariants", () => {
    const doc = parseSpecJiku(SAMPLE_JIKU);
    const st = doc.blocks[1] as BlockOf<"state_transitions">;

    let next = applyBlockEditOp(st, { type: "st_add_flag", id: "audited", label: "Audited", defaultValue: false });
    next = applyBlockEditOp(next, {
      type: "st_update_transition",
      index: 0,
      patch: {
        setFlags: { audited: true },
        decisionRef: "&SHOP#shipping",
        decisionOutcome: "free",
        allowedRoles: ["reviewer", "admin"],
      },
    });
    next = applyBlockEditOp(next, { type: "st_remove_transition", index: 1 });
    next = applyBlockEditOp(next, {
      type: "st_add_transition",
      from: "reviewed",
      to: "cancelled",
      event: "cancel",
    });
    next = applyBlockEditOp(next, { type: "st_toggle_terminal", state: "cancelled" });
    next = applyBlockEditOp(next, {
      type: "st_upsert_invariant",
      invariant: {
        id: "no_unship",
        description: "Shipped is irreversible",
        kind: "irreversible",
        irreversible: { when: { states: ["shipped"] }, forbid_after: { states: ["draft", "reviewed"] } },
      },
    });
    next = applyBlockEditOp(next, { type: "st_remove_invariant", invariantId: "must_review" });
    next = applyBlockEditOp(next, { type: "st_set_initial", state: "draft" });

    const evaluated = evaluateBlockState(next, {
      specKey: "SHOP",
      locale: "en",
      siblingBlocks: [doc.blocks[0]!],
    });
    expect(evaluated.valid).toBe(true);
    expect(evaluated.certificate.verdict).toBe("verified");
    expect(evaluated.blockSource).toContain("irreversible.when.states = [shipped]");
    expect(evaluated.blockSource).toContain("allowed_roles = [reviewer, admin]");
  });

  test("permission_matrix and acceptance_criteria ops round-trip cleanly", () => {
    const doc = parseSpecJiku(SAMPLE_JIKU);
    const pm = doc.blocks[2] as BlockOf<"permission_matrix">;
    const ac = doc.blocks[3] as BlockOf<"acceptance_criteria">;

    let nextPm = applyBlockEditOp(pm, { type: "pm_add_role", id: "auditor", title: "Auditor" });
    nextPm = applyBlockEditOp(nextPm, { type: "pm_update_role", roleId: "auditor", title: "External Auditor" });
    nextPm = applyBlockEditOp(nextPm, {
      type: "pm_set_permission",
      actionIndex: 1,
      roleId: "auditor",
      level: "conditional",
      condition: "Read-only audit window",
    });
    nextPm = applyBlockEditOp(nextPm, { type: "pm_add_action", action: "export", resource: "report", defaultLevel: "deny" });
    nextPm = applyBlockEditOp(nextPm, { type: "pm_update_action", actionIndex: 2, patch: { resource: "audit_log" } });
    nextPm = applyBlockEditOp(nextPm, { type: "pm_remove_action", actionIndex: 2 });
    nextPm = applyBlockEditOp(nextPm, { type: "pm_remove_role", roleId: "auditor" });
    expect(evaluateBlockState(nextPm).valid).toBe(true);

    let nextAc = applyBlockEditOp(ac, {
      type: "ac_add_case",
      scenarioIndex: 0,
      id: "AC-2",
      inputs: [{ name: "tier", value: "pro" }, { name: "total", value: 10 }],
      expected: "free",
    });
    nextAc = applyBlockEditOp(nextAc, {
      type: "ac_update_case",
      scenarioIndex: 0,
      caseIndex: 1,
      patch: { expected: "free" },
    });
    nextAc = applyBlockEditOp(nextAc, {
      type: "ac_add_scenario",
      title: "Pro member",
      given: "Pro tier",
      when: "Evaluated",
      then: "Always free",
    });
    nextAc = applyBlockEditOp(nextAc, {
      type: "ac_update_scenario",
      scenarioIndex: 1,
      patch: { then: "Zero shipping cost" },
    });
    nextAc = applyBlockEditOp(nextAc, { type: "ac_remove_scenario", scenarioIndex: 1 });
    nextAc = applyBlockEditOp(nextAc, { type: "ac_remove_case", scenarioIndex: 0, caseIndex: 1 });
    expect(evaluateBlockState(nextAc).valid).toBe(true);
  });

  test("replaceBlockInSource preserves // comments in .jiku and surrounding prose & sibling fences in .md", () => {
    const doc = parseSpecJiku(SAMPLE_JIKU);
    const dt = doc.blocks[0] as BlockOf<"decision_table">;
    const updatedDt = applyBlockEditOp(dt, { type: "dt_set_outcome", rowIndex: 2, colIndex: 0, value: "$8" });

    const updatedJiku = replaceBlockInSource(SAMPLE_JIKU, "shipping", updatedDt);
    expect(updatedJiku).toContain("// Leading file comment preserved across visual edits");
    expect(updatedJiku).toContain("// Shipping decision comment");
    expect(updatedJiku).toContain('"$8"');

    // Markdown multi-fence preservation
    const mdEval = evaluateSourceState(SAMPLE_MD, { filePath: "policy.md", locale: "en" });
    expect(mdEval.valid).toBe(true);
    expect(mdEval.warnings.some((w) => w.rule === "decision_table_subsumed_rule")).toBe(true);
    const mdDt = mdEval.document!.blocks[0] as BlockOf<"decision_table">;
    const editedMdDt = applyBlockEditOp(mdDt, { type: "dt_remove_rule", rowIndex: 1 });
    const updatedMd = replaceBlockInSource(SAMPLE_MD, "shipping", editedMdDt, { filePath: "policy.md" });

    expect(updatedMd).toContain("Design rationale prose that MUST stay completely untouched.");
    expect(updatedMd).toContain("Middle prose paragraph with **Markdown** formatting.");
    expect(updatedMd).toContain("Footer notes stay byte-for-byte intact.");
    expect(updatedMd).toContain('[[state_transitions #lifecycle]] "Order Flow"');
    expect(updatedMd).not.toContain("vip_free");
    expect(evaluateSourceState(updatedMd, { filePath: "policy.md" }).certificate.verdict).toBe("verified");
  });

  test("createBlockEditorSession supports standalone JSON editing, undo/redo, CEGIS 1-click repair, and raw text fallback", () => {
    const multiBuggyDoc = parseSpecJiku(`[spec SHOP] "Order"
version = 1

[[state_transitions #order]] "Order Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #no_unpaid_ship] "Never ship unpaid"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
`);
    const st = multiBuggyDoc.blocks[0] as BlockOf<"state_transitions">;
    const session = createBlockEditorSession(st, { specKey: "SHOP", locale: "en" });

    const seen: boolean[] = [];
    const unsubscribe = session.subscribe((s) => seen.push(s.dirty));

    expect(session.getState().certificate.verdict).toBe("failed");
    expect(session.getState().repairs.length).toBeGreaterThan(0);

    // 1-click CEGIS repair directly on standalone block!
    const repair = session.getState().repairs.find((r) => r.verified) ?? session.getState().repairs[0]!;
    expect(applyCegisRepairToBlock(st, repair, { specKey: "SHOP" })).not.toBeNull();
    const afterRepair = session.applyRepair(repair.id);
    expect(afterRepair.dirty).toBe(true);
    expect(afterRepair.canUndo).toBe(true);
    expect(afterRepair.certificate.verdict).toBe("verified");
    expect(afterRepair.behaviorDiff?.hasChanges).toBe(true);

    // Undo / Redo / MarkSaved / Reset
    expect(session.undo().certificate.verdict).toBe("failed");
    expect(session.getState().canRedo).toBe(true);
    expect(session.redo().certificate.verdict).toBe("verified");
    expect(session.markSaved().dirty).toBe(false);
    session.dispatch({ type: "set_title", title: "Temp Title" });
    expect(session.getState().dirty).toBe(true);
    expect(session.reset().block.title).toBe("Order Lifecycle");

    // Raw block text fallback editing
    const parsed = parseEditableBlockFromText(session.getState().blockSource, { specKey: "SHOP" });
    expect(parsed.block?.id).toBe("order");
    const replaced = session.replaceFromText(
      session.getState().blockSource.replace('"Order Lifecycle"', '"Edited via Text"'),
    );
    expect(replaced.block.title).toBe("Edited via Text");

    unsubscribe();
    expect(seen.length).toBeGreaterThanOrEqual(4);
  });

  test("createSpecEditorSession supports multi-block Markdown editing, CEGIS repair, format, and behavioral diff", () => {
    const session = createSpecEditorSession(SAMPLE_MD, { filePath: "policy.md", locale: "en" });
    expect(session.getState().selectedBlockId).toBe("shipping");
    expect(session.getState().certificate.verdict).toBe("failed");
    const repair = session.getState().repairs.find((r) => r.action === "remove_subsumed_rule");
    expect(repair).toBeDefined();

    // Direct helper check
    const directPatched = applyCegisRepairToSource(SAMPLE_MD, repair!, { filePath: "policy.md" });
    expect(directPatched).not.toBeNull();

    // Session applyRepair clears subsumed warning & keeps all Markdown prose!
    const repaired = session.applyRepair(repair!.id);
    expect(repaired.certificate.verdict).toBe("verified");
    expect(repaired.source).toContain("Design rationale prose that MUST stay completely untouched.");
    expect(repaired.dirty).toBe(true);

    session.selectBlock("lifecycle");
    expect(session.getState().selectedBlockId).toBe("lifecycle");
    session.dispatchBlockOp("lifecycle", {
      type: "st_add_transition",
      from: "draft",
      to: "cancelled",
      event: "cancel",
    });
    expect(session.getState().source).toContain('draft -> cancelled : "cancel"');

    session.format();
    expect(session.undo().canRedo).toBe(true);
    session.redo();
    session.setSource(session.getState().source);
    expect(session.markSaved().dirty).toBe(false);
    expect(session.reset().dirty).toBe(false);
  });

  test("createSpecEditorSession preserves draftDocument across temporary mid-typing empty cell and domain mismatches", () => {
    const md = `# Shipping\n\n\`\`\`jiku\n[[decision_table #shipping]] "Shipping"\nhit_policy = unique\ncondition_domains.tier = ["pro", "free"]\ncondition_domains.total = ["< 60", ">= 60"]\n| "tier" | "total" => "fee" |\n| --- | --- => --- |\n| "pro" | "*" => "free" |\n| "free" | >= 60 => "free" |\n| "free" | < 60 => "$5" |\n\`\`\`\n`;
    const session = createSpecEditorSession(md, { filePath: "shipping.md" });

    // Clearing an outcome mid-typing temporarily fails schema validation, but keeps draftDocument editable
    const emptyState = session.dispatchBlockOp("shipping", {
      type: "dt_set_outcome",
      rowIndex: 2,
      colIndex: 0,
      value: "",
    });
    expect(emptyState.valid).toBe(false);
    expect(emptyState.draftDocument?.blocks[0]?.id).toBe("shipping");

    // Completing the edit recovers cleanly to valid verified state
    const recovered = session.dispatchBlockOp("shipping", {
      type: "dt_set_outcome",
      rowIndex: 2,
      colIndex: 0,
      value: "$9",
    });
    expect(recovered.valid).toBe(true);
    expect(recovered.source).toContain('"$9"');

    // Editing an enum cell outside condition_domains stays editable via draftDocument and recovers once domain matches
    session.dispatchBlockOp("shipping", { type: "dt_set_cell", rowIndex: 0, colIndex: 0, value: "vip" });
    expect(session.getState().valid).toBe(false);
    expect(session.getState().draftDocument).toBeDefined();

    const fixedDomain = session.dispatchBlockOp("shipping", {
      type: "dt_set_condition_domain",
      column: "tier",
      values: ["vip", "pro", "free"],
    });
    expect(fixedDomain.valid).toBe(true);
    expect(fixedDomain.source).toContain('"vip"');
  });

  test("src/editor/ has zero React or DOM coupling in headless core", () => {
    for (const rel of ["src/editor/index.ts", "src/editor/ops.ts", "src/editor/source.ts"]) {
      const text = readFileSync(resolve(root, rel), "utf8");
      expect(text).not.toMatch(/from\s+["']react/);
      expect(text).not.toMatch(/(?<!\.)\b(window\.|document\.|HTMLElement|customElements)\b/);
    }
  });
});
