import type { SpecDocument } from "@jiku-lang/jiku/document";
import { contractChanges, type SpecBehaviorDiff, type StateMachineTraceStep } from "@jiku-lang/jiku/logic";
import type { JikuValidationResult } from "@jiku-lang/jiku/spec-blocks";

type Impact = "breaking" | "impact" | "incomplete" | "unchanged";
export type Finding = {
  impact: Exclude<Impact, "unchanged">;
  reason: string;
  blockId?: string;
  file: string;
  side: "before" | "after";
  line?: number;
  example: string;
  test: string;
  trace?: StateMachineTraceStep[];
};
export type Review = {
  policyVersion?: 1;
  impact: Impact;
  complete: boolean;
  findings: Finding[];
  approvals: string[];
  unchecked: string[];
};
type ReviewInput = { file: string; validation: JikuValidationResult };
type Block = SpecDocument["blocks"][number];

export function summarizeReview(findings: Finding[]): Review {
  const incomplete = findings.some(f => f.impact === "incomplete");
  return {
    impact: findings.some(f => f.impact === "breaking") ? "breaking"
      : incomplete ? "incomplete" : findings.length ? "impact" : "unchanged",
    complete: !incomplete,
    policyVersion: 1,
    findings,
    approvals: [...new Set(findings.filter(f => ["invariant_removed", "invariant_changed", "permission_escalated", "permission_grant_added", "permission_condition_changed"].includes(f.reason)).map(f => f.reason))],
    unchecked: ["markdown_prose", "implementation", "full_schema_compatibility", ...new Set(
      findings.filter(f => f.impact === "incomplete").map(f => f.reason),
    )],
  };
}

/** Only a demonstrated loss or new violation is breaking. Keep uncertainty
 * independent so a known break cannot hide another unfinished comparison. */
export function reviewFindings(before?: ReviewInput, after?: ReviewInput, behavior?: SpecBehaviorDiff): Finding[] {
  const findings: Finding[] = [];
  const indices = (doc?: SpecDocument) => new Map(doc?.blocks.map((b, i) => [b.id, { block: b, index: i }]));
  const prev = indices(before?.validation.document);
  const next = indices(after?.validation.document);
  function add(impact: Finding["impact"], reason: string, blockId: string | undefined,
    example: string, test: string, side: Finding["side"] = after ? "after" : "before", line?: number, trace?: StateMachineTraceStep[]) {
    const input = side === "after" ? after : before;
    const location = blockId && (side === "after" ? next : prev).get(blockId);
    const span = location && input?.validation.spanMap?.get(`blocks.${location.index}`);
    findings.push({ ...(trace ? { trace } : {}), impact, reason, blockId, example, test, side, file: input?.file ?? "",
      line: line ?? (span ? span.start.line : undefined) });
  }
  for (const [side, input] of [["before", before], ["after", after]] as const) {
    if (!input) continue;
    const v = input.validation;
    if (!v.valid || !v.document) {
      const diagnostic = v.diagnostics[0];
      add("incomplete", "invalid_source", undefined, diagnostic?.code ?? side,
        "Fix the source and repeat the comparison", side, diagnostic?.span?.start.line);
    }
    if (v.tbdItems.length) add("incomplete", "unresolved_tbd", undefined, v.tbdItems[0]!.path,
      "Resolve the unknown value and rerun", side, v.tbdItems[0]?.span?.start.line);
  }
  if (findings.some(f => f.reason === "invalid_source")) return findings;
  for (const [id, { block }] of prev) {
    const replacement = next.get(id)?.block;
    if (!replacement || replacement.type !== block.type) {
      add("breaking", "block_removed", id, block.type, "Verify existing references and callers", "before");
      if (block.type === "state_transitions" || block.type === "permission_matrix") {
        for (const c of contractChanges(block, null)) {
          add(c.impact, c.reason, id, c.example, "Verify the replacement for the approved rule", "before");
        }
      }
    }
  }
  for (const [id, { block }] of next) {
    const old = prev.get(id)?.block;
    if (!old || old.type !== block.type) {
      add("impact", "block_added", id, block.type, "Exercise the new contract");
      if (block.type === "permission_matrix") {
        for (const c of contractChanges(null, block)) {
          add(c.impact, c.reason, id, c.example, "Confirm the new grant with the owner of the resource");
        }
      }
      continue;
    }
    if (old.type === "state_transitions" || old.type === "api_operation" || old.type === "permission_matrix") {
      for (const c of contractChanges(old, block)) {
        const test = old.type === "permission_matrix" ? "Review both conditions and test permitted and rejected users"
          : old.type === "api_operation" ? "Replay the old request and validate the new response against the previous schema"
          : "Restore the approved protection or obtain approval for changing it";
        add(c.impact, c.reason, id, c.example, test, "after", undefined, c.trace);
      }
    }
    if (old.type === "api_operation" && block.type === "api_operation") {
      for (const loss of apiLosses(old, block)) {
        add("breaking", "api_contract_removed", id, loss, "Replay the previous request and assert its response");
      }
    }
  }
  for (const d of behavior?.decisionTables ?? []) {
    const id = d.blockId;
    const sample = (inputs: string[]) => inputs.map((value, i) => `${d.conditionLabels[i]}=${value}`).join(", ");
    if (!d.comparable) add("incomplete", d.reason ?? "uncomparable", id, d.conditionLabels.join(", "),
      "Check the column mapping and the input domain");
    for (const row of d.newlyUncovered) add("breaking", "coverage_lost", id, sample(row.inputs),
      "Assert a result for this input");
    for (const c of d.addedConflicts) add("breaking", "conflicting_rules", id, sample(c.witness),
      "Check the hit policy for overlapping rows");
    for (const r of d.changedOutcomes) add("impact", "outcome_changed", id,
      `${sample(r.inputs)} · ${r.beforeOutcomes.join(", ")} → ${r.afterOutcomes.join(", ")}`,
      "Test this input and both sides of the boundary");
    for (const r of d.newlyCovered) add("impact", "coverage_added", id, sample(r.inputs),
      "Verify that the newly covered input is intended");
  }
  for (const s of behavior?.stateMachines ?? []) {
    const id = s.blockId;
    if (s.truncated) add("incomplete", "state_space_truncated", id, s.blockTitle, "Increase the state limit and repeat");
    for (const v of s.newlyViolatedInvariants) add("breaking", "invariant_violated", id,
      `${v.invariantId} · ${v.trace.map(step => step.event).join(" → ")}`, "Replay the trace and reject the forbidden state", "after", undefined, v.trace);
    for (const snapshot of s.newlyDeadlocked) add("breaking", "deadlock", id, JSON.stringify(snapshot),
      "Verify that an exit is reachable");
    for (const step of [...s.removedTransitions, ...s.newlyUnreachableTransitions]) {
      add("breaking", "transition_lost", id, step.key, "Replay the previous transition");
    }
  }
  for (const matrix of behavior?.permissionMatrices ?? []) {
    for (const c of matrix.changes) {
      const revoked = c.beforeLevel === "allow" && c.afterLevel !== "allow";
      const grant = c.afterLevel === "allow" && c.beforeLevel !== "allow"
        || c.afterLevel === "conditional" && (c.beforeLevel === "deny" || c.beforeLevel == null);
      add(revoked ? "breaking" : "impact", revoked ? "permission_revoked" : grant ? "permission_escalated" : "permission_changed",
        matrix.blockId, `${c.roleId} · ${c.action} · ${c.beforeLevel ?? "—"} → ${c.afterLevel ?? "—"}`,
        "Test authorized and denied roles");
    }
  }
  const covered = new Set(findings.map(f => f.blockId));
  for (const [id, { block }] of next) {
    const old = prev.get(id)?.block;
    if (!covered.has(id) && JSON.stringify(old) !== JSON.stringify(block)) {
      add("impact", "definition_changed", id, block.type, "Review the changed definition and its consumers");
    }
  }
  return findings;
}

type Operation = Extract<Block, { type: "api_operation" }>;
function apiLosses(old: Operation, next: Operation): string[] {
  const losses: string[] = [];
  if (old.method !== next.method || old.path !== next.path) losses.push(`${old.method} ${old.path} → ${next.method} ${next.path}`);
  for (const status of Object.keys(old.responses)) {
    if (!Object.hasOwn(next.responses, status)) losses.push(`Removed response ${status}`);
  }
  for (const p of next.parameters ?? []) {
    if (p.required && !old.parameters?.some(o => o.name === p.name && o.in === p.in && o.required)) {
      losses.push(`Required ${p.in} parameter ${p.name}`);
    }
  }
  if (next.request_body?.required && !old.request_body?.required) losses.push("Required request body");
  return losses;
}
