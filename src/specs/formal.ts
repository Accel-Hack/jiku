/**
 * Thin TypeScript wrapper for Jiku Formal Verification APIs
 * (symbolic decision-table proofs, equivalence checking, etc.)
 * backed by Pure Rust + WASM (`native/jiku-engine`).
 */
import { invokeWasmJson } from "../core/wasm-runtime";
import type { BlockOf } from "./document";

type DecisionTableBlock = BlockOf<"decision_table">;

export type SymbolicDecisionOptions = {
  maxNodes?: number;
};

export type SymbolicRegion = {
  constraints: Record<string, string>;
  witness: string[];
  cardinality: number;
};

export type SubsumedRuleFinding = {
  ruleIndex: number;
  subsumedBy: number[];
  reason: "subsumed_by_earlier_rules" | "empty_predicate";
};

export type RedundantRuleFinding = {
  ruleIndex: number;
  reason: "subsumed" | "same_outcome_as_fallback" | "duplicate_outcome_under_any";
};

export type DecisionTableSymbolicAnalysis = {
  blockId: string;
  hitPolicy: string;
  method: "symbolic_partition";
  checked: boolean;
  complete: boolean;
  truncated: boolean;
  domainSize: number;
  regionsExplored: number;
  uncoveredCount: number;
  uncoveredRegions: SymbolicRegion[];
  subsumedRules: SubsumedRuleFinding[];
  redundantRules: RedundantRuleFinding[];
};

export type SymbolicDecisionDiffRegion = {
  kind: "changed" | "newly_covered" | "newly_uncovered";
  region: Record<string, string>;
  witness: string[];
  cardinality: number;
  beforeOutcomes: string[][];
  afterOutcomes: string[][];
};

export type DecisionTableEquivalenceResult = {
  blockId: string;
  comparable: boolean;
  reason?: string;
  equivalent: boolean;
  complete: boolean;
  truncated: boolean;
  domainSize: number;
  regionsExplored: number;
  changedRegions: SymbolicDecisionDiffRegion[];
};

/**
 * Symbolically analyzes a decision table using exact elementary domain
 * partitioning and disjoint sharp-product decomposition (no Cartesian blowup).
 */
export function analyzeDecisionTableSymbolic(
  block: DecisionTableBlock,
  options: SymbolicDecisionOptions = {},
): DecisionTableSymbolicAnalysis {
  return invokeWasmJson<DecisionTableSymbolicAnalysis>(
    "logic.analyze_decision_table_symbolic",
    { block, options },
  );
}

/**
 * Mathematically proves whether two decision tables are semantically equivalent
 * across their entire input domain, or returns exact symbolic diff regions.
 */
export function checkDecisionTableEquivalence(
  before: DecisionTableBlock,
  after: DecisionTableBlock,
  options: SymbolicDecisionOptions = {},
): DecisionTableEquivalenceResult {
  return invokeWasmJson<DecisionTableEquivalenceResult>(
    "logic.check_decision_table_equivalence",
    { before, after, options },
  );
}

export type SymbolicStateOptions = {
  maxNodes?: number;
  maxSteps?: number;
  fixedFlags?: Record<string, boolean>;
  invariants?: readonly import("./logic").StateMachineInvariant[];
};

export type StateMachineSymbolicAnalysis = {
  blockId: string;
  method: "symbolic_bdd";
  complete: boolean;
  truncated: boolean;
  reachableStateCount: number;
  bddNodes: number;
  diameterSteps: number;
  invariantsProved: string[];
  analysis: import("./logic").StateMachineAnalysis;
};

/**
 * Verifies a state machine using the Pure Rust ROBDD symbolic model checker
 * (supporting safety, precedence, liveness/eventually, and irreversibility
 * without explicit state-space enumeration limits).
 */
export function analyzeStateMachineSymbolic(
  block: BlockOf<"state_transitions">,
  options: SymbolicStateOptions = {},
): StateMachineSymbolicAnalysis {
  return invokeWasmJson<StateMachineSymbolicAnalysis>(
    "logic.analyze_state_machine_symbolic",
    { block, options },
  );
}

export type CrossBlockRule =
  | "cross_block_unsatisfiable_guard"
  | "cross_block_permission_dead_transition"
  | "cross_block_sod_violation"
  | "cross_block_state_enum_mismatch";

export type CrossBlockFinding = {
  rule: CrossBlockRule;
  blockId: string;
  blockType: "state_transitions" | "data_model";
  targetId: string;
  relatedBlockId?: string;
  relatedSpecKey?: string;
  detail: string;
  detailJa: string;
  roleId?: string;
  trace?: import("./logic").StateMachineTraceStep[];
  missingValues?: string[];
};

export type RoleReachabilitySummary = {
  stateBlockId: string;
  permissionBlockId: string;
  roleId: string;
  reachableStateCount: number;
  reachableStates: string[];
  reachableTerminals: string[];
  canReachTerminal: boolean;
  truncated: boolean;
};

export type CrossBlockVerificationReport = {
  specKey: string;
  findings: CrossBlockFinding[];
  roleReachability: RoleReachabilitySummary[];
  checkedGuards: number;
  checkedPermissions: number;
  checkedEnums: number;
};

/**
 * Formally verifies cross-block consistency across `state_transitions`,
 * `decision_table`, `permission_matrix`, and physical `data_model` blocks
 * (including cross-page references when `relatedDocs` are supplied).
 */
export function verifyCrossBlock(
  doc: Pick<import("./document").SpecDocument, "blocks"> & {
    spec_key?: string;
    title?: string;
  },
  relatedDocs: readonly (Pick<import("./document").SpecDocument, "spec_key" | "blocks"> & {
    title?: string;
  })[] = [],
): CrossBlockVerificationReport {
  return invokeWasmJson<CrossBlockVerificationReport>(
    "logic.verify_cross_block",
    {
      doc: {
        spec_key: doc.spec_key ?? "__page__",
        title: doc.title ?? "",
        blocks: doc.blocks,
      },
      relatedDocs: relatedDocs.map((d) => ({
        spec_key: d.spec_key,
        title: d.title ?? "",
        blocks: d.blocks,
      })),
    },
  );
}

export type RepairActionKind =
  | "add_transition_guard"
  | "add_escape_transition"
  | "remove_transition"
  | "add_decision_rule"
  | "narrow_decision_rule"
  | "remove_subsumed_rule"
  | "add_enum_values"
  | "revoke_role_permission"
  | "grant_role_permission"
  | "fix_decision_guard";

export type RepairHint = {
  id: string;
  rule: string;
  blockId: string;
  blockType: string;
  targetId: string;
  action: RepairActionKind;
  summary: string;
  summaryJa: string;
  snippet: string;
  verified: boolean;
  sideEffects?: string[];
};

export type SpecRepairReport = {
  specKey: string;
  repairs: RepairHint[];
  verifiedCount: number;
};

/**
 * Synthesizes minimal, model-checker-verified (CEGIS) repair hints for
 * state-machine invariant violations, decision-table defects, and cross-block issues.
 */
export function suggestSpecRepairs(
  doc: Pick<import("./document").SpecDocument, "blocks"> & {
    spec_key?: string;
    title?: string;
  },
  relatedDocs: readonly (Pick<import("./document").SpecDocument, "spec_key" | "blocks"> & {
    title?: string;
  })[] = [],
): SpecRepairReport {
  return invokeWasmJson<SpecRepairReport>("logic.suggest_spec_repairs", {
    doc: {
      spec_key: doc.spec_key ?? "__page__",
      title: doc.title ?? "",
      blocks: doc.blocks,
    },
    relatedDocs: relatedDocs.map((d) => ({
      spec_key: d.spec_key,
      title: d.title ?? "",
      blocks: d.blocks,
    })),
  });
}

export type SynthesizedDecisionBoundaryTest = {
  blockId: string;
  label: string;
  kind: "changed" | "newly_covered" | "newly_uncovered" | "boundary_unchanged";
  inputs: Record<string, string>;
  beforeOutcomes: string[][];
  afterOutcomes: string[][];
};

export type SynthesizedStateRegressionTest = {
  blockId: string;
  label: string;
  kind:
    | "introduced_violation"
    | "resolved_violation"
    | "introduced_deadlock"
    | "transition_added"
    | "transition_removed";
  trace: import("./logic").StateMachineTraceStep[];
};

export type DiffSynthesizedTests = {
  decisionBoundaryTests: SynthesizedDecisionBoundaryTest[];
  stateRegressionTests: SynthesizedStateRegressionTest[];
};

/**
 * Synthesizes boundary-pair decision tests and replayable state regression traces
 * directly from the semantic diff between `before` and `after`.
 */
export function synthesizeDiffTests(
  before: Pick<import("./document").SpecDocument, "blocks"> & {
    spec_key?: string;
    title?: string;
  },
  after: Pick<import("./document").SpecDocument, "blocks"> & {
    spec_key?: string;
    title?: string;
  },
): DiffSynthesizedTests {
  return invokeWasmJson<DiffSynthesizedTests>("logic.synthesize_diff_tests", {
    before: {
      spec_key: before.spec_key ?? "__before__",
      title: before.title ?? "",
      blocks: before.blocks,
    },
    after: {
      spec_key: after.spec_key ?? "__after__",
      title: after.title ?? "",
      blocks: after.blocks,
    },
  });
}

export type DecisionTableProofSummary = {
  blockId: string;
  method: string;
  complete: boolean;
  truncated: boolean;
  domainSize: number;
  conflictCount: number;
  uncoveredCount: number;
  subsumedRuleCount: number;
};

export type StateMachineProofSummary = {
  blockId: string;
  method: string;
  complete: boolean;
  truncated: boolean;
  reachableStateCount: number;
  invariantsProved: string[];
  violationCount: number;
  deadlockCount: number;
  unreachableTransitionCount: number;
};

export type FormalVerificationSummary = {
  specKey: string;
  verdict: "verified" | "failed" | "incomplete";
  complete: boolean;
  decisionTables: DecisionTableProofSummary[];
  stateMachines: StateMachineProofSummary[];
  crossBlock: CrossBlockVerificationReport;
  repairs: RepairHint[];
  unchecked: string[];
};

/**
 * Produces a unified formal verification summary combining symbolic decision-table
 * proofs, ROBDD/BFS state-machine proofs, cross-block verification, and CEGIS repairs.
 */
export function verifySpecFormal(
  doc: Pick<import("./document").SpecDocument, "blocks"> & {
    spec_key?: string;
    title?: string;
  },
  options: {
    relatedDocs?: readonly (Pick<import("./document").SpecDocument, "spec_key" | "blocks"> & {
      title?: string;
    })[];
    includeRepairs?: boolean;
  } = {},
): FormalVerificationSummary {
  return invokeWasmJson<FormalVerificationSummary>("logic.verify_spec_formal", {
    doc: {
      spec_key: doc.spec_key ?? "__page__",
      title: doc.title ?? "",
      blocks: doc.blocks,
    },
    relatedDocs: (options.relatedDocs ?? []).map((d) => ({
      spec_key: d.spec_key,
      title: d.title ?? "",
      blocks: d.blocks,
    })),
    includeRepairs: options.includeRepairs ?? true,
  });
}

export type CertificateSolverInfo = {
  decision_engine: string;
  state_engine: string;
  cross_block_engine: string;
};

export type CertificateDecisionTableProof = {
  block_id: string;
  method: string;
  complete: boolean;
  truncated: boolean;
  domain_size: number;
  conflict_count: number;
  uncovered_count: number;
  subsumed_rule_count: number;
};

export type CertificateStateMachineProof = {
  block_id: string;
  method: string;
  complete: boolean;
  truncated: boolean;
  reachable_state_count: number;
  invariants_proved: string[];
  violation_count: number;
  deadlock_count: number;
  unreachable_transition_count: number;
};

export type VerificationCertificate = {
  certificate_version: number;
  jiku_version: string;
  spec_key?: string;
  source_sha256: string;
  verdict: "verified" | "failed" | "incomplete";
  complete: boolean;
  valid: boolean;
  solver: CertificateSolverInfo;
  diagnostics_count: number;
  warning_count: number;
  decision_tables: CertificateDecisionTableProof[];
  state_machines: CertificateStateMachineProof[];
  cross_block_findings: number;
  checked_guards: number;
  checked_permissions: number;
  checked_enums: number;
  unchecked: string[];
  certificate_sha256: string;
};

/**
 * Verifies a standalone `.jiku` or Markdown-embedded Jiku source and emits a
 * deterministic SHA-256 verification certificate (identical across Native Rust & WASM).
 */
export function verifySpecCertificate(
  source: string,
  options: { filename?: string; allowTbd?: boolean } = {},
): VerificationCertificate {
  return invokeWasmJson<VerificationCertificate>("engine.verify_certificate", {
    source,
    ...(options.filename ? { filename: options.filename } : {}),
    allowTbd: options.allowTbd ?? false,
  });
}

/**
 * Verifies a multi-file project with cross-page formal verification (`decision_ref`,
 * `permission_matrix`, and `data_model` column `ref` resolved across all peer documents)
 * and emits deterministic SHA-256 certificates matching Native Rust bit-for-bit.
 */
export function verifySpecProjectCertificates(
  inputs: readonly { source: string; filename?: string }[],
  options: { allowTbd?: boolean } = {},
): VerificationCertificate[] {
  return invokeWasmJson<VerificationCertificate[]>("engine.verify_certificates_project", {
    inputs: inputs.map((item) => ({
      source: item.source,
      ...(item.filename ? { filename: item.filename } : {}),
    })),
    allowTbd: options.allowTbd ?? false,
  });
}

/**
 * Recomputes the canonical SHA-256 digest of a verification certificate and returns
 * `true` if and only if its contents have not been tampered with.
 */
export function verifyCertificateIntegrity(
  certificate: VerificationCertificate,
): boolean {
  return invokeWasmJson<boolean>("engine.verify_certificate_integrity", certificate);
}

