import type {
  AcceptanceCaseOracle,
  DecisionConditionCell,
  DecisionTableOracle,
  PermissionCheckOracle,
  SpecTestOracle,
  StateMachineOracle,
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

function expandCellSampleValues(
  cell: DecisionConditionCell,
  fallbackDomain: readonly string[],
): string[] {
  if (Array.isArray(cell)) return [...cell];
  const trimmed = cell.trim();
  if (trimmed === "*") {
    return fallbackDomain.length > 0 ? [fallbackDomain[0]!] : ["*"];
  }
  return [trimmed];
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
  if (Array.isArray(cell)) return cell.some((c) => c.trim() === val);
  const trimmed = cell.trim();
  return trimmed === "*" || trimmed === val;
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
 * Expands multi-value list cells and declared `conditionDomains` (up to 64 combinations)
 * and checks every input vector against the oracle's hit policy.
 */
export function verifyDecisionTableImplementation(
  oracle: DecisionTableOracle,
  impl: DecisionTableImplementation,
): OracleCheckReport {
  const failures: OracleFailure[] = [];
  let total = 0;

  const domains = oracle.conditions.map((col, idx) => {
    const declared = oracle.conditionDomains?.[col];
    if (declared && declared.length > 0) return declared;
    const seen = new Set<string>();
    for (const rule of oracle.rules) {
      const cell = rule.values[idx];
      if (cell === undefined) continue;
      if (Array.isArray(cell)) {
        for (const v of cell) seen.add(v.trim());
      } else if (cell.trim() !== "*") {
        seen.add(cell.trim());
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

  if (adapters.decisionTables) {
    for (const dt of oracle.decisionTables) {
      const impl = adapters.decisionTables[dt.blockId];
      if (!impl) continue;
      const r = verifyDecisionTableImplementation(dt, impl);
      total += r.total;
      failures.push(...r.failures);
    }
  }
  if (adapters.stateMachines) {
    for (const st of oracle.stateMachines) {
      const impl = adapters.stateMachines[st.blockId];
      if (!impl) continue;
      const r = verifyStateMachineImplementation(st, impl);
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
      const impl = adapters.permissionMatrices[blockId];
      if (!impl) continue;
      const r = verifyPermissionMatrixImplementation(checks, impl);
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
      const impl = adapters.acceptanceCases[blockId];
      if (!impl) continue;
      const r = verifyAcceptanceCasesImplementation(cases, impl);
      total += r.total;
      failures.push(...r.failures);
    }
  }

  return {
    total,
    passed: total - failures.length,
    failed: failures.length,
    failures,
  };
}

/** Throws a formatted AssertionError-style Error if any oracle check failed. */
export function assertSpecOraclePassed(report: OracleCheckReport): void {
  if (report.failed === 0) return;
  const lines = report.failures.map(
    (f) =>
      `  - [${f.kind}] #${f.blockId} (${f.caseLabel}): expected ${f.expected}, got ${f.actual}`,
  );
  throw new Error(
    `Jiku oracle verification failed (${report.failed}/${report.total} failed):\n${lines.join("\n")}`,
  );
}
