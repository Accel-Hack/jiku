/**
 * Thin TypeScript wrapper for Jiku Layer 3 Declarative Verification, Behavioral Diff,
 * Acceptance Cross-Execution, and Test Oracle Extraction — backed by Rust+WASM
 * (`native/jiku-engine`).
 */
import { invokeWasmJson } from "../core/wasm-runtime";
import type { BlockOf, SpecDocument } from "./document";

type StateTransitionsBlock = BlockOf<"state_transitions">;
type DecisionTableBlock = BlockOf<"decision_table">;
type PermissionMatrixBlock = BlockOf<"permission_matrix">;

type TransitionRequires = {
  axes?: Record<string, string[]>;
  flags?: Record<string, boolean>;
};

type StateMachineTransitionEdge = {
  from: string | null;
  to: string;
  event: string;
  guard?: string;
  requires?: TransitionRequires;
  setFlags?: Record<string, boolean>;
  sync?: string;
  decisionRef?: string;
  decisionOutcome?: string;
  allowedRoles?: string[];
  ref?: string;
};

export type StateMachineAxisModel = {
  id: string;
  title: string;
  description?: string;
  initial: string | null;
  terminal: string[];
  states: { name: string; description?: string; attributes?: string[] }[];
  creations: StateMachineTransitionEdge[];
  transitions: StateMachineTransitionEdge[];
};

export type StateMachineFlagModel = {
  id: string;
  label: string;
  defaultValue: boolean;
  description?: string;
  setWhen?: string;
  clearWhen?: string;
  impact?: string;
};

export type StateMachineModel = {
  multiAxis: boolean;
  axes: StateMachineAxisModel[];
  flags: StateMachineFlagModel[];
};

export type StateMachineSnapshot = {
  currentByAxis: Record<string, string | null>;
  flags: Record<string, boolean>;
};

export type StateTransitionAction = {
  axisId: string;
  axisTitle: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
  guard?: string;
  setFlags?: Record<string, boolean>;
  sync?: string;
  ref?: string;
  allowed: boolean;
  blockedReasons: string[];
};

export type StateMachineAxisEvaluation = {
  id: string;
  title: string;
  current: string | null;
  isTerminal: boolean;
  actions: StateTransitionAction[];
};

export type StateMachineEvaluation = {
  axes: StateMachineAxisEvaluation[];
  allowedCount: number;
  blockedCount: number;
};

export type StateMachineInvariantCondition = {
  axes?: Record<string, readonly (string | null)[]>;
  flags?: Record<string, boolean>;
};

export type StateMachineInvariant = {
  id: string;
  description?: string;
  forbid?: StateMachineInvariantCondition;
  precedence?: {
    target: StateMachineInvariantCondition;
    requires: StateMachineInvariantCondition;
  };
  eventually?: {
    from: StateMachineInvariantCondition;
    target: StateMachineInvariantCondition;
  };
  irreversible?: {
    when: StateMachineInvariantCondition;
    forbid_after?: StateMachineInvariantCondition;
  };
};

export type StateMachineTraceStep = {
  axisId: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
  sync?: string;
};

export type StateMachineTransitionKey = {
  key: string;
  axisId: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
};

export type StateMachineInvariantViolation = {
  invariantId: string;
  description?: string;
  kind?: "precedence" | "eventually" | "irreversible";
  snapshot: Record<string, string | null>;
  trace: StateMachineTraceStep[];
};

export type StateMachineDeadlockWitness = {
  snapshot: Record<string, string | null>;
  trace: StateMachineTraceStep[];
};

export type StateMachineAnalysisOptions = {
  maxStates?: number;
  fixedFlags?: Record<string, boolean>;
  invariants?: readonly StateMachineInvariant[];
};

export type StateMachineAnalysis = {
  reachableStateCount: number;
  truncated: boolean;
  reachableByAxis: Record<string, string[]>;
  unreachableByAxis: Record<string, string[]>;
  reachableTransitions: StateMachineTransitionKey[];
  unreachableTransitions: StateMachineTransitionKey[];
  deadlockSnapshots: Record<string, string | null>[];
  deadlockTraces: StateMachineDeadlockWitness[];
  invariantViolations: StateMachineInvariantViolation[];
  coveringTraces: Record<string, StateMachineTraceStep[]>;
};

export type DecisionConditionCell = string | string[];

export type DecisionConditionChoice = {
  index: number;
  label: string;
  choices: string[];
};

export type DecisionTableEvaluation = {
  matchedIndices: number[];
  activeIndices: number[];
  outcomes: string[][];
  reasons: string[];
  warnings: string[];
  uncovered: boolean;
  hitPolicy: NonNullable<DecisionTableBlock["hit_policy"]>;
};

export type DecisionTableGapSummary = {
  checked: boolean;
  totalCombinations: number;
  uncoveredCount: number;
  sampleUncovered: string[][];
  uncoveredRegions?: import("./formal").SymbolicRegion[];
};

export type DecisionTableConflict = {
  rowA: number;
  rowB: number;
  targetId: string;
  policy: "unique" | "any";
  witness: string[];
  outcomesA: string[];
  outcomesB: string[];
};

export type AcceptanceDecisionCheckStatus =
  | "pass"
  | "uncovered"
  | "conflict"
  | "mismatch"
  | "skipped";

export type AcceptanceDecisionCheckResult = {
  blockId: string;
  blockTitle: string;
  scenarioTitle: string;
  caseId: string;
  targetSpecKey: string;
  targetBlockId: string;
  status: AcceptanceDecisionCheckStatus;
  selection?: string[];
  matchedIndices?: number[];
  actualOutcomes?: string[][];
  expected: string;
  message: string;
};

export type AcceptanceDecisionReport = {
  checkedCases: number;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  results: AcceptanceDecisionCheckResult[];
};

export type DecisionTableBehaviorDiffOptions = {
  maxCombinations?: number;
};

export type DecisionTableBehaviorDiff = {
  blockId: string;
  blockTitle: string;
  conditionLabels: string[];
  outcomeLabels: string[];
  comparable: boolean;
  reason?: "condition_count_changed" | "condition_columns_changed" | "no_concrete_choices" | "combination_limit_exceeded";
  equivalent?: boolean;
  totalCombinations: number;
  changedOutcomes: {
    inputs: string[];
    beforeOutcomes: string[][];
    afterOutcomes: string[][];
  }[];
  newlyCovered: {
    inputs: string[];
    afterOutcomes: string[][];
  }[];
  newlyUncovered: {
    inputs: string[];
    beforeOutcomes: string[][];
  }[];
  changedRegions?: import("./formal").SymbolicDecisionDiffRegion[];
  addedConflicts: DecisionTableConflict[];
  removedConflicts: DecisionTableConflict[];
};

export type StateMachineBehaviorDiff = {
  blockId: string;
  blockTitle: string;
  truncated: boolean;
  addedReachableStates: Record<string, string[]>;
  removedReachableStates: Record<string, string[]>;
  addedTransitions: StateMachineTransitionKey[];
  removedTransitions: StateMachineTransitionKey[];
  newlyUnreachableTransitions: StateMachineTransitionKey[];
  resolvedUnreachableTransitions: StateMachineTransitionKey[];
  newlyDeadlocked: Record<string, string | null>[];
  resolvedDeadlocks: Record<string, string | null>[];
  newlyViolatedInvariants: StateMachineInvariantViolation[];
  resolvedInvariantViolations: StateMachineInvariantViolation[];
};

export type PermissionMatrixBehaviorChange = {
  action: string;
  resource?: string;
  roleId: string;
  kind: "added" | "removed" | "changed";
  beforeLevel?: string;
  afterLevel?: string;
};

export type PermissionMatrixBehaviorDiff = {
  blockId: string;
  blockTitle: string;
  changes: PermissionMatrixBehaviorChange[];
};

export type SpecBehaviorDiff = {
  specKey: string;
  decisionTables: DecisionTableBehaviorDiff[];
  stateMachines: StateMachineBehaviorDiff[];
  permissionMatrices: PermissionMatrixBehaviorDiff[];
};

export type DecisionTableOracle = {
  blockId: string;
  title: string;
  hitPolicy: NonNullable<DecisionTableBlock["hit_policy"]>;
  conditions: string[];
  conditionDomains?: Record<string, string[]>;
  outcomeColumns?: string[];
  rules: {
    index: number;
    values: DecisionConditionCell[];
    outcomes: string[];
    reason?: string;
  }[];
  conflicts: DecisionTableConflict[];
  gaps: DecisionTableGapSummary;
};

export type StateMachineNegativeCase = {
  snapshot: StateMachineSnapshot;
  axisId: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
  blockedReasons: string[];
};

export type StateMachineOracle = {
  blockId: string;
  title: string;
  mode: StateTransitionsBlock["mode"];
  initialSnapshot: StateMachineSnapshot;
  coveringTraces: {
    target: string;
    trace: StateMachineTraceStep[];
  }[];
  negativeCases: StateMachineNegativeCase[];
  unreachableTransitions: StateMachineTransitionKey[];
};

export type AcceptanceCaseOracle = {
  blockId: string;
  title: string;
  scenarioTitle: string;
  caseId: string;
  inputs: Record<string, unknown>;
  expected: string;
  ref?: string;
  requirementRef?: string;
};

export type PermissionCheckOracle = {
  blockId: string;
  title: string;
  roleId: string;
  roleTitle: string;
  action: string;
  resource?: string;
  expectedLevel: string;
  condition?: string;
};

export type SpecTestOracle = {
  specKey: string;
  title: string;
  decisionTables: DecisionTableOracle[];
  stateMachines: StateMachineOracle[];
  acceptanceCases: AcceptanceCaseOracle[];
  permissionChecks: PermissionCheckOracle[];
};

// ============================================================================
// State Machine APIs (delegated to Rust+WASM)
// ============================================================================

export function buildStateMachineModel(
  block: StateTransitionsBlock,
): StateMachineModel {
  return invokeWasmJson<StateMachineModel>("logic.build_state_machine_model", block);
}

export function initialStateMachineSnapshot(
  block: StateTransitionsBlock,
): StateMachineSnapshot {
  return invokeWasmJson<StateMachineSnapshot>("logic.initial_state_machine_snapshot", block);
}

export function evaluateStateMachine(
  block: StateTransitionsBlock,
  snapshot: StateMachineSnapshot,
): StateMachineEvaluation {
  return invokeWasmJson<StateMachineEvaluation>("logic.evaluate_state_machine", {
    block,
    snapshot,
  });
}

export function applyStateTransition(
  block: StateTransitionsBlock,
  snapshot: StateMachineSnapshot,
  axisId: string,
  event: string,
  to?: string,
): {
  applied: boolean;
  next: StateMachineSnapshot;
  action?: StateTransitionAction;
  reason?: string;
} {
  return invokeWasmJson("logic.apply_state_transition", {
    block,
    snapshot,
    axisId,
    event,
    ...(to !== undefined ? { to } : {}),
  });
}

export function formatStateTransitionKey(
  axisId: string,
  from: string | null,
  to: string,
  event: string,
): string {
  return invokeWasmJson<string>("logic.format_state_transition_key", {
    axisId,
    from,
    to,
    event,
  });
}

export function declaredStateMachineInvariants(
  block: StateTransitionsBlock,
): StateMachineInvariant[] {
  return invokeWasmJson<StateMachineInvariant[]>(
    "logic.declared_state_machine_invariants",
    block,
  );
}

export function analyzeStateMachine(
  block: StateTransitionsBlock,
  options: StateMachineAnalysisOptions = {},
): StateMachineAnalysis {
  return invokeWasmJson<StateMachineAnalysis>("logic.analyze_state_machine", {
    block,
    options,
  });
}

// ============================================================================
// Decision Table APIs (delegated to Rust+WASM)
// ============================================================================

export function isDecisionWildcard(value: DecisionConditionCell): boolean {
  return invokeWasmJson<boolean>("logic.is_decision_wildcard", value);
}

export function matchesDecisionConditionCell(
  cell: DecisionConditionCell | undefined,
  selectedValue: string,
): boolean {
  return invokeWasmJson<boolean>("logic.matches_decision_condition_cell", {
    cell: cell ?? null,
    selectedValue,
  });
}

export function collectConditionChoices(
  block: DecisionTableBlock,
): DecisionConditionChoice[] {
  return invokeWasmJson<DecisionConditionChoice[]>("logic.collect_condition_choices", block);
}

export function evaluateDecisionTable(
  block: DecisionTableBlock,
  selectedValues: readonly (string | null | undefined)[],
): DecisionTableEvaluation {
  return invokeWasmJson<DecisionTableEvaluation>("logic.evaluate_decision_table", {
    block,
    selectedValues: selectedValues.map((v) => v ?? null),
  });
}

export function detectDecisionTableGaps(
  block: DecisionTableBlock,
): DecisionTableGapSummary {
  return invokeWasmJson<DecisionTableGapSummary>("logic.detect_decision_table_gaps", block);
}

export function detectDecisionTableConflicts(
  block: DecisionTableBlock,
): DecisionTableConflict[] {
  return invokeWasmJson<DecisionTableConflict[]>("logic.detect_decision_table_conflicts", block);
}

// ============================================================================
// Cross-Execution, Behavioral Diff & Test Oracle APIs (delegated to Rust+WASM)
// ============================================================================

export function verifyAcceptanceAgainstDecisionTables(
  doc: Pick<SpecDocument, "spec_key" | "blocks">,
  relatedDocs?:
    | ReadonlyMap<string, Pick<SpecDocument, "spec_key" | "blocks">>
    | readonly Pick<SpecDocument, "spec_key" | "blocks">[],
): AcceptanceDecisionReport {
  const relatedList =
    relatedDocs instanceof Map
      ? [...relatedDocs.values()]
      : Array.isArray(relatedDocs)
        ? relatedDocs
        : [];
  return invokeWasmJson<AcceptanceDecisionReport>(
    "logic.verify_acceptance_against_decision_tables",
    {
      doc: { spec_key: doc.spec_key, blocks: doc.blocks },
      relatedDocs: relatedList.map((d) => ({ spec_key: d.spec_key, blocks: d.blocks })),
    },
  );
}

export function diffDecisionTableBehavior(
  before: DecisionTableBlock,
  after: DecisionTableBlock,
  options: DecisionTableBehaviorDiffOptions = {},
): DecisionTableBehaviorDiff {
  return invokeWasmJson<DecisionTableBehaviorDiff>("logic.diff_decision_table_behavior", {
    before,
    after,
    options,
  });
}

export function diffStateMachineBehavior(
  before: StateTransitionsBlock,
  after: StateTransitionsBlock,
  options: StateMachineAnalysisOptions = {},
): StateMachineBehaviorDiff {
  return invokeWasmJson<StateMachineBehaviorDiff>("logic.diff_state_machine_behavior", {
    before,
    after,
    options,
  });
}

export function diffPermissionMatrixBehavior(
  before: PermissionMatrixBlock,
  after: PermissionMatrixBlock,
): PermissionMatrixBehaviorDiff {
  return invokeWasmJson<PermissionMatrixBehaviorDiff>("logic.diff_permission_matrix_behavior", {
    before,
    after,
  });
}

export function diffSpecBehavior(
  beforeDoc: Pick<SpecDocument, "spec_key" | "blocks">,
  afterDoc: Pick<SpecDocument, "spec_key" | "blocks">,
  options: {
    decisionTable?: DecisionTableBehaviorDiffOptions;
    stateMachine?: StateMachineAnalysisOptions;
  } = {},
): SpecBehaviorDiff {
  return invokeWasmJson<SpecBehaviorDiff>("logic.diff_spec_behavior", {
    before: { spec_key: beforeDoc.spec_key, blocks: beforeDoc.blocks },
    after: { spec_key: afterDoc.spec_key, blocks: afterDoc.blocks },
    options,
  });
}

export function extractSpecTestOracle(
  doc: Pick<SpecDocument, "spec_key" | "title" | "blocks">,
  options: { stateMachine?: StateMachineAnalysisOptions } = {},
): SpecTestOracle {
  return invokeWasmJson<SpecTestOracle>("logic.extract_spec_test_oracle", {
    doc: { spec_key: doc.spec_key, title: doc.title, blocks: doc.blocks },
    stateMachine: options.stateMachine ?? {},
  });
}

/** Compare the approved predicates and API schemas with the proposed contract. */
export function contractChanges(before: SpecDocument["blocks"][number] | null, after: SpecDocument["blocks"][number] | null) {
  return invokeWasmJson<Array<{ impact: "impact" | "breaking" | "incomplete"; reason: string; example: string; trace?: StateMachineTraceStep[] }>>(
    "logic.contract_changes", [before, after],
  );
}

export * from "./formal";
