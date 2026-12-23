import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  applyStateTransition,
  evaluateStateMachine,
  initialStateMachineSnapshot,
  matchesDecisionConditionCell,
  type AcceptanceCaseOracle,
  type DecisionConditionCell,
  type DecisionTableOracle,
  type PermissionCheckOracle,
  type SpecTestOracle,
  type StateMachineOracle,
  type StateMachineSnapshot,
} from "@jiku-lang/jiku/logic";

export type OracleFailure = {
  kind: "decision_table" | "state_machine" | "permission_matrix" | "acceptance_case";
  blockId: string;
  caseLabel: string;
  expected: string;
  actual: string;
};

export type OracleCheckReport = {
  total: number;
  passed: number;
  failed: number;
  failures: OracleFailure[];
  /** Blocks without a bound adapter or executable cases, and unknown adapter IDs. */
  unchecked?: string[];
};

export type DecisionTableImplementation = (
  inputs: Record<string, string>,
) => string | readonly string[] | undefined;

export type StateMachineImplementation<S = unknown> = {
  /** Creates a fresh state matching `oracle.initialSnapshot`. */
  init: (initialSnapshot: StateMachineOracle["initialSnapshot"]) => S;
  /**
   * Attempts one transition on `state` under `flags`.
   * Return `{ ok: true, state: nextState }` if allowed, or `{ ok: false }` if rejected.
   */
  step: (
    state: S,
    event: {
      axisId: string;
      kind: "create" | "transition";
      from: string | null;
      to: string;
      event: string;
      flags: Record<string, boolean>;
    },
  ) => { ok: true; state: S } | { ok: false };
};

export type PermissionImplementation = (request: {
  roleId: string;
  action: string;
  resource?: string;
}) => string;

export type AcceptanceImplementation = (
  testCase: AcceptanceCaseOracle,
) => string | readonly string[] | undefined;

export type SpecOracleAdapters = {
  decisionTables?: Readonly<Record<string, DecisionTableImplementation>>;
  stateMachines?: Readonly<Record<string, StateMachineImplementation<any>>>;
  permissionMatrices?: Readonly<Record<string, PermissionImplementation>>;
  acceptanceCases?: Readonly<Record<string, AcceptanceImplementation>>;
};

const ORACLE_RANGE_RE = /^(-?\d+(?:\.\d+)?)(\.\.<?)(-?\d+(?:\.\d+)?)$/;
const ORACLE_NUM_PRED_RE = /^(<=|>=|<|>|!=)\s*(-?\d+(?:\.\d+)?)$/;
const ORACLE_STR_NEQ_RE = /^!=\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_][A-Za-z0-9_.-]*))$/;

function expandAtomBoundarySamples(
  raw: string,
  fallbackDomain: readonly string[],
): string[] {
  const trimmed = raw.trim();
  if (trimmed === "*") {
    return fallbackDomain.length > 0 ? [fallbackDomain[0]!] : ["*"];
  }
  const rangeMatch = ORACLE_RANGE_RE.exec(trimmed);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[3]);
    const exclusive = rangeMatch[2] === "..<";
    if (exclusive) {
      const upper =
        max - min >= 1 && Number.isInteger(min) && Number.isInteger(max)
          ? max - 1
          : (min + max) / 2;
      return min === upper ? [String(min)] : [String(min), String(upper)];
    }
    return min === max ? [String(min)] : [String(min), String(max)];
  }
  const predMatch = ORACLE_NUM_PRED_RE.exec(trimmed);
  if (predMatch) {
    const op = predMatch[1]!;
    const num = Number(predMatch[2]);
    switch (op) {
      case ">=":
        return [String(num), String(num + 1)];
      case ">":
        return [String(num + 1)];
      case "<=":
        return [String(num), String(num - 1)];
      case "<":
        return [String(num - 1)];
      case "!=":
        return [String(num - 1), String(num + 1)];
    }
  }
  const neqMatch = ORACLE_STR_NEQ_RE.exec(trimmed);
  if (neqMatch) {
    const target =
      neqMatch[1] !== undefined
        ? (JSON.parse(`"${neqMatch[1]}"`) as string)
        : neqMatch[2]!;
    const other = fallbackDomain.find((v) => v !== target);
    return [other ?? "__other__"];
  }
  return [trimmed];
}

function expandCellSampleValues(
  cell: DecisionConditionCell,
  fallbackDomain: readonly string[],
): string[] {
  if (Array.isArray(cell)) {
    return cell.flatMap((c) => expandAtomBoundarySamples(c, fallbackDomain));
  }
  return expandAtomBoundarySamples(cell, fallbackDomain);
}

function normalizeOutcomeList(
  value: string | readonly string[] | undefined,
): string[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string") return [value.trim()];
  return value.map((v) => v.trim());
}

function sameStringArray(a: readonly string[] | undefined, b: readonly string[]): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function cellMatchesValue(cell: DecisionConditionCell, val: string): boolean {
  return matchesDecisionConditionCell(cell, val);
}

function evaluateOracleRules(
  oracle: DecisionTableOracle,
  values: readonly string[],
): string[] | undefined {
  const matched = oracle.rules.filter((rule) =>
    rule.values.every((cell, i) => cellMatchesValue(cell, values[i] ?? "")),
  );
  if (matched.length === 0) return undefined;
  if (oracle.hitPolicy === "collect") {
    return matched.flatMap((r) => r.outcomes.map((o) => o.trim()));
  }
  return matched[0]!.outcomes.map((o) => o.trim());
}

/**
 * Verifies a TypeScript/JS implementation function against a `DecisionTableOracle`.
 * Expands multi-value list cells, numeric predicate/range boundary values, and
 * declared `conditionDomains` (up to 64 combinations) and checks every input
 * vector against the oracle's hit policy.
 */
export function verifyDecisionTableImplementation(
  oracle: DecisionTableOracle,
  impl: DecisionTableImplementation,
): OracleCheckReport {
  const failures: OracleFailure[] = [];
  let total = 0;

  const domains = oracle.conditions.map((col, idx) => {
    const declared = oracle.conditionDomains?.[col];
    const hasNumericRule = oracle.rules.some((rule) => {
      const cell = rule.values[idx];
      const items = Array.isArray(cell) ? cell : cell ? [cell] : [];
      return items.some(
        (v) => ORACLE_RANGE_RE.test(v.trim()) || ORACLE_NUM_PRED_RE.test(v.trim()),
      );
    });
    if (declared && declared.length > 0 && !hasNumericRule) return declared;
    const seen = new Set<string>();
    const baseDiscrete = declared ?? [];
    for (const rule of oracle.rules) {
      const cell = rule.values[idx];
      if (cell === undefined) continue;
      if (!Array.isArray(cell) && cell.trim() === "*") continue;
      for (const sample of expandCellSampleValues(cell, baseDiscrete)) {
        if (sample !== "*") seen.add(sample);
      }
    }
    return [...seen];
  });

  const testVectors: string[][] = [];
  const totalCombos = domains.reduce((acc, d) => acc * Math.max(d.length, 1), 1);
  if (domains.every((d) => d.length > 0) && totalCombos <= 64) {
    const walk = (colIdx: number, acc: string[]) => {
      if (colIdx === domains.length) {
        testVectors.push([...acc]);
        return;
      }
      for (const val of domains[colIdx]!) {
        acc.push(val);
        walk(colIdx + 1, acc);
        acc.pop();
      }
    };
    walk(0, []);
  } else {
    const seenKeys = new Set<string>();
    for (const rule of oracle.rules) {
      const choices = rule.values.map((cell, idx) =>
        expandCellSampleValues(cell, domains[idx] ?? []),
      );
      const vector = choices.map((c) => c[0] ?? "*");
      const key = JSON.stringify(vector);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        testVectors.push(vector);
      }
    }
  }

  for (const vector of testVectors) {
    const expected = evaluateOracleRules(oracle, vector);
    if (expected === undefined) continue;
    total += 1;
    const inputMap: Record<string, string> = {};
    oracle.conditions.forEach((col, i) => {
      inputMap[col] = vector[i]!;
    });
    const actual = normalizeOutcomeList(impl(inputMap));
    if (!sameStringArray(actual, expected)) {
      failures.push({
        kind: "decision_table",
        blockId: oracle.blockId,
        caseLabel: JSON.stringify(inputMap),
        expected: JSON.stringify(expected),
        actual: JSON.stringify(actual ?? null),
      });
    }
  }

  return {
    total,
    passed: total - failures.length,
    failed: failures.length,
    failures,
  };
}

/**
 * Replays every covering trace (must succeed) and every negative blocked transition
 * case (must be rejected) from a `StateMachineOracle` against a live implementation.
 */
export function verifyStateMachineImplementation<S>(
  oracle: StateMachineOracle,
  impl: StateMachineImplementation<S>,
): OracleCheckReport {
  const failures: OracleFailure[] = [];
  let total = 0;

  for (const { target, trace } of oracle.coveringTraces) {
    total += 1;
    let state = impl.init(oracle.initialSnapshot);
    const flags = { ...oracle.initialSnapshot.flags };
    let failedStep: string | undefined;
    for (const step of trace) {
      const res = impl.step(state, {
        axisId: step.axisId,
        kind: step.kind,
        from: step.from,
        to: step.to,
        event: step.event,
        flags,
      });
      if (!res.ok) {
        failedStep = `${step.axisId}:${step.from ?? "*"}->${step.to}:${step.event}`;
        break;
      }
      state = res.state;
    }
    if (failedStep) {
      failures.push({
        kind: "state_machine",
        blockId: oracle.blockId,
        caseLabel: `covering trace ${target}`,
        expected: "trace allowed",
        actual: `rejected at ${failedStep}`,
      });
    }
  }

  for (const neg of oracle.negativeCases) {
    total += 1;
    const state = impl.init(neg.snapshot);
    const res = impl.step(state, {
      axisId: neg.axisId,
      kind: neg.kind,
      from: neg.from,
      to: neg.to,
      event: neg.event,
      flags: neg.snapshot.flags,
    });
    if (res.ok) {
      failures.push({
        kind: "state_machine",
        blockId: oracle.blockId,
        caseLabel: `negative ${neg.axisId}:${neg.from ?? "*"}->${neg.to}:${neg.event}`,
        expected: "transition rejected",
        actual: "transition allowed",
      });
    }
  }

  return {
    total,
    passed: total - failures.length,
    failed: failures.length,
    failures,
  };
}

/** Verifies a permission/authorization implementation against `PermissionCheckOracle[]`. */
export function verifyPermissionMatrixImplementation(
  checks: readonly PermissionCheckOracle[],
  impl: PermissionImplementation,
): OracleCheckReport {
  const failures: OracleFailure[] = [];
  for (const check of checks) {
    const actual = impl({
      roleId: check.roleId,
      action: check.action,
      ...(check.resource ? { resource: check.resource } : {}),
    });
    if (actual !== check.expectedLevel) {
      failures.push({
        kind: "permission_matrix",
        blockId: check.blockId,
        caseLabel: `${check.roleId}:${check.resource ? `${check.resource}/` : ""}${check.action}`,
        expected: check.expectedLevel,
        actual,
      });
    }
  }
  return {
    total: checks.length,
    passed: checks.length - failures.length,
    failed: failures.length,
    failures,
  };
}

/** Verifies structured `acceptance_criteria` cases against an implementation adapter. */
export function verifyAcceptanceCasesImplementation(
  cases: readonly AcceptanceCaseOracle[],
  impl: AcceptanceImplementation,
): OracleCheckReport {
  const failures: OracleFailure[] = [];
  for (const c of cases) {
    const actualRaw = impl(c);
    const actual = Array.isArray(actualRaw)
      ? actualRaw.join(" / ")
      : actualRaw === undefined
        ? ""
        : String(actualRaw);
    if (actual.trim() !== c.expected.trim()) {
      failures.push({
        kind: "acceptance_case",
        blockId: c.blockId,
        caseLabel: `${c.scenarioTitle} / #${c.caseId}`,
        expected: c.expected,
        actual,
      });
    }
  }
  return {
    total: cases.length,
    passed: cases.length - failures.length,
    failed: failures.length,
    failures,
  };
}

/** Runs all configured implementation adapters against a `SpecTestOracle`. */
export function runSpecOracleSuite(
  oracle: SpecTestOracle,
  adapters: SpecOracleAdapters,
): OracleCheckReport {
  const failures: OracleFailure[] = [];
  let total = 0;

  const unchecked = new Set<string>();
  const groups = {
    decisionTables: oracle.decisionTables,
    stateMachines: oracle.stateMachines,
    permissionMatrices: oracle.permissionChecks,
    acceptanceCases: oracle.acceptanceCases,
  };
  for (const group of Object.keys(groups) as (keyof SpecOracleAdapters)[]) {
    const ids = new Set(groups[group].map((entry) => entry.blockId));
    for (const id of ids) {
      if (!Object.hasOwn(adapters[group] ?? {}, id) || !adapters[group]?.[id]) unchecked.add(`${group}#${id}`);
    }
    for (const id of Object.keys(adapters[group] ?? {})) {
      if (!ids.has(id)) unchecked.add(`${group}#${id} (unknown ID)`);
    }
  }

  if (adapters.decisionTables) {
    for (const dt of oracle.decisionTables) {
      if (!Object.hasOwn(adapters.decisionTables, dt.blockId)) continue;
      const impl = adapters.decisionTables[dt.blockId];
      if (!impl) continue;
      const r = verifyDecisionTableImplementation(dt, impl);
      if (!r.total) unchecked.add(`decisionTables#${dt.blockId}`);
      total += r.total;
      failures.push(...r.failures);
    }
  }
  if (adapters.stateMachines) {
    for (const st of oracle.stateMachines) {
      if (!Object.hasOwn(adapters.stateMachines, st.blockId)) continue;
      const impl = adapters.stateMachines[st.blockId];
      if (!impl) continue;
      const r = verifyStateMachineImplementation(st, impl);
      if (!r.total) unchecked.add(`stateMachines#${st.blockId}`);
      total += r.total;
      failures.push(...r.failures);
    }
  }
  if (adapters.permissionMatrices) {
    const byBlock = new Map<string, PermissionCheckOracle[]>();
    for (const check of oracle.permissionChecks) {
      const list = byBlock.get(check.blockId);
      if (list) list.push(check);
      else byBlock.set(check.blockId, [check]);
    }
    for (const [blockId, checks] of byBlock.entries()) {
      if (!Object.hasOwn(adapters.permissionMatrices, blockId)) continue;
      const impl = adapters.permissionMatrices[blockId];
      if (!impl) continue;
      const r = verifyPermissionMatrixImplementation(checks, impl);
      if (!r.total) unchecked.add(`permissionMatrices#${blockId}`);
      total += r.total;
      failures.push(...r.failures);
    }
  }
  if (adapters.acceptanceCases) {
    const byBlock = new Map<string, AcceptanceCaseOracle[]>();
    for (const c of oracle.acceptanceCases) {
      const list = byBlock.get(c.blockId);
      if (list) list.push(c);
      else byBlock.set(c.blockId, [c]);
    }
    for (const [blockId, cases] of byBlock.entries()) {
      if (!Object.hasOwn(adapters.acceptanceCases, blockId)) continue;
      const impl = adapters.acceptanceCases[blockId];
      if (!impl) continue;
      const r = verifyAcceptanceCasesImplementation(cases, impl);
      if (!r.total) unchecked.add(`acceptanceCases#${blockId}`);
      total += r.total;
      failures.push(...r.failures);
    }
  }

  return {
    total,
    passed: total - failures.length,
    failed: failures.length,
    failures,
    unchecked: [...unchecked],
  };
}

/** Throws a formatted AssertionError-style Error if any oracle check failed. */
export function assertSpecOraclePassed(
  report: OracleCheckReport,
  options: { requireAll?: boolean } = {},
): void {
  if (report.total === 0) throw new Error("Jiku oracle verification ran zero checks");
  if (options.requireAll && report.unchecked?.length) {
    throw new Error(`Unchecked Jiku adapters: ${report.unchecked.join(", ")}`);
  }
  if (report.failed === 0) return;
  const lines = report.failures.map(
    (f) =>
      `  - [${f.kind}] #${f.blockId} (${f.caseLabel}): expected ${f.expected}, got ${f.actual}`,
  );
  throw new Error(
    `Jiku oracle verification failed (${report.failed}/${report.total} failed):\n${lines.join("\n")}`,
  );
}

export type StateMachineMbtOptions = {
  /** Deterministic PRNG seed (default: 0x5eed1234). */
  seed?: number;
  /** Number of randomized trace trials (default: 40). */
  trials?: number;
  /** Maximum transition attempts per trial (default: 24). */
  maxSteps?: number;
  /** Include disallowed/blocked transition attempts (default: true). */
  includeInvalid?: boolean;
};

export type StateMachineMbtStep = {
  axisId: string;
  kind: "create" | "transition";
  from: string | null;
  to: string;
  event: string;
  flags: Record<string, boolean>;
  expectedAllowed: boolean;
  actualAllowed: boolean;
};

export type StateMachineMbtFailure = {
  seed: number;
  trial: number;
  originalTrace: StateMachineMbtStep[];
  shrunkTrace: StateMachineMbtStep[];
  divergingStep: StateMachineMbtStep;
};

export type StateMachineMbtReport = {
  blockId: string;
  seed: number;
  trialsRun: number;
  stepsExecuted: number;
  passed: boolean;
  failure?: StateMachineMbtFailure;
};

function makeXorShift32(seed: number): () => number {
  let state = (seed >>> 0) || 0x5eed1234;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

/**
 * Replays a candidate trace prefix + final step against both the formal Jiku
 * state-machine model and `impl`. Returns the replayed `StateMachineMbtStep[]`
 * if the trace stays model-valid on every prefix step AND reproduces a
 * divergence on the final step; otherwise returns `null`.
 */
function replayCandidateForShrink<S>(
  block: BlockOf<"state_transitions">,
  impl: StateMachineImplementation<S>,
  steps: readonly StateMachineMbtStep[],
): StateMachineMbtStep[] | null {
  if (steps.length === 0) return null;
  let snap: StateMachineSnapshot = initialStateMachineSnapshot(block);
  let implState = impl.init(snap);
  const replayed: StateMachineMbtStep[] = [];

  for (let i = 0; i < steps.length; i += 1) {
    const cand = steps[i]!;
    const evalRes = evaluateStateMachine(block, snap);
    const axisEval = evalRes.axes.find((a) => a.id === cand.axisId);
    const matchingAction = axisEval?.actions.find(
      (a) =>
        a.kind === cand.kind &&
        a.from === cand.from &&
        a.to === cand.to &&
        a.event === cand.event,
    );
    const expectedAllowed = matchingAction?.allowed ?? false;
    const isLast = i === steps.length - 1;

    if (!isLast && !expectedAllowed) {
      return null;
    }

    const res = impl.step(implState, {
      axisId: cand.axisId,
      kind: cand.kind,
      from: cand.from,
      to: cand.to,
      event: cand.event,
      flags: { ...snap.flags },
    });
    const actualAllowed = res.ok;
    const recorded: StateMachineMbtStep = {
      axisId: cand.axisId,
      kind: cand.kind,
      from: cand.from,
      to: cand.to,
      event: cand.event,
      flags: { ...snap.flags },
      expectedAllowed,
      actualAllowed,
    };
    replayed.push(recorded);

    if (actualAllowed !== expectedAllowed) {
      return replayed;
    }

    if (expectedAllowed) {
      const applied = applyStateTransition(block, snap, cand.axisId, cand.event, cand.to);
      if (!applied.applied) return null;
      snap = applied.next;
      if (res.ok) implState = res.state;
    }
  }
  return null;
}

function shrinkDivergingTrace<S>(
  block: BlockOf<"state_transitions">,
  impl: StateMachineImplementation<S>,
  original: readonly StateMachineMbtStep[],
): StateMachineMbtStep[] {
  let best = [...original];

  // 1. Try empty prefix + final step directly (length 1).
  if (best.length > 1) {
    const direct = replayCandidateForShrink(block, impl, [best[best.length - 1]!]);
    if (direct) return direct;
  }

  // 2. Delta-debugging 1-minimal subsequence shrinking.
  let improved = true;
  while (improved && best.length > 1) {
    improved = false;
    for (let removeIdx = 0; removeIdx < best.length - 1; removeIdx += 1) {
      const candidate = [
        ...best.slice(0, removeIdx),
        ...best.slice(removeIdx + 1),
      ];
      const shrunk = replayCandidateForShrink(block, impl, candidate);
      if (shrunk && shrunk.length < best.length) {
        best = shrunk;
        improved = true;
        break;
      }
    }
  }

  return best;
}

/**
 * Stateful Model-Based Testing (MBT) for a `state_transitions` block:
 * uses a deterministic seeded PRNG to drive randomized valid and invalid
 * transition sequences against `impl`, checking agreement with Jiku's formal
 * state-machine semantics at every step and automatically shrinking the first
 * diverging trace to a minimal counterexample.
 */
export function runStateMachineModelBasedTest<S>(
  block: BlockOf<"state_transitions">,
  impl: StateMachineImplementation<S>,
  options: StateMachineMbtOptions = {},
): StateMachineMbtReport {
  const seed = options.seed ?? 0x5eed1234;
  const trials = options.trials ?? 40;
  const maxSteps = options.maxSteps ?? 24;
  const includeInvalid = options.includeInvalid ?? true;
  const rand = makeXorShift32(seed);

  let stepsExecuted = 0;
  let trialsRun = 0;

  for (let trial = 0; trial < trials; trial += 1) {
    trialsRun += 1;
    let snap: StateMachineSnapshot = initialStateMachineSnapshot(block);
    let implState = impl.init(snap);
    const trace: StateMachineMbtStep[] = [];

    for (let stepIdx = 0; stepIdx < maxSteps; stepIdx += 1) {
      const evalRes = evaluateStateMachine(block, snap);
      const allowed = evalRes.axes.flatMap((a) =>
        a.actions.filter((act) => act.allowed),
      );
      const blocked = includeInvalid
        ? evalRes.axes.flatMap((a) => a.actions.filter((act) => !act.allowed))
        : [];

      const chooseBlocked =
        blocked.length > 0 && (allowed.length === 0 || rand() < 0.3);
      const pool = chooseBlocked ? blocked : allowed;
      if (pool.length === 0) break;

      const pick = pool[Math.floor(rand() * pool.length)]!;
      const expectedAllowed = pick.allowed;
      const res = impl.step(implState, {
        axisId: pick.axisId,
        kind: pick.kind,
        from: pick.from,
        to: pick.to,
        event: pick.event,
        flags: { ...snap.flags },
      });
      stepsExecuted += 1;
      const actualAllowed = res.ok;
      const recorded: StateMachineMbtStep = {
        axisId: pick.axisId,
        kind: pick.kind,
        from: pick.from,
        to: pick.to,
        event: pick.event,
        flags: { ...snap.flags },
        expectedAllowed,
        actualAllowed,
      };
      trace.push(recorded);

      if (actualAllowed !== expectedAllowed) {
        const shrunkTrace = shrinkDivergingTrace(block, impl, trace);
        const divergingStep = shrunkTrace[shrunkTrace.length - 1] ?? recorded;
        return {
          blockId: block.id,
          seed,
          trialsRun,
          stepsExecuted,
          passed: false,
          failure: {
            seed,
            trial,
            originalTrace: trace,
            shrunkTrace,
            divergingStep,
          },
        };
      }

      if (expectedAllowed && res.ok) {
        const applied = applyStateTransition(
          block,
          snap,
          pick.axisId,
          pick.event,
          pick.to,
        );
        if (!applied.applied) break;
        snap = applied.next;
        implState = res.state;
      }
    }
  }

  return {
    blockId: block.id,
    seed,
    trialsRun,
    stepsExecuted,
    passed: true,
  };
}
