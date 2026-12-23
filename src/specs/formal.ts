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
